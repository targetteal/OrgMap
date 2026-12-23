import {isDeepStrictEqual} from "node:util";
import type {Computed} from "../../../packages/contracts/property-expression.js";
import {applyButtonStep} from "./button-steps.js";
import {mergeSnapshot} from "./documents.js";
import {trackRecordProperties} from "./record-properties.js";
import {roomNotice} from "./room-notifications.js";
import * as Y from "yjs";
import { childMap, collectionStore } from "../../../packages/content/collection-data.js";
import { parseRelationAddress, validSpec } from "../../../packages/contracts/collection-property.js";
import { activeRecord } from "./record-pages.js";
import { visibleRoomAudience } from "./room-search.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { body, camel, fail, id, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { automationRuleEvents, type AutomationRuleEvent } from "../../../packages/contracts/base-automation.js";
import { maxAutomationPayloadFields } from "../../../packages/contracts/base-automation-data.js";
import { createAutomationProjection } from "./automation-projection.js";
import {
  parseAutomationPropertyRules, validateAutomationPropertyTargets, type AutomationPropertyRules,
} from "./automation-properties.js";
import { dependentAutomationPages, isComputedAutomationProperty, refreshAutomationDependencies } from "./automation-dependencies.js";
import { automationPropertyState, type AutomationChange, type AutomationPropertyEvent } from "./automation-property-events.js";
import {
  automationEvents,
  hasAutomationDatabase,
  type AutomationEvent,
  type AutomationButtonEvent,
} from "./automation-events.js";

export interface AutomationDeliveryPort {
  statuses?(ctx: Ctx, ids: string[]): Promise<Record<string, string>>;
  destinations(ctx: Ctx): Promise<Array<{ id: string; label: string }>>;
  enqueue(
    ctx: Ctx,
    input: {
      ownerId: string;
      connectionId: string;
      eventId: string;
      payload: Record<string, unknown>;
    },
  ): Promise<string | null>;
}

type RuleInput = AutomationPropertyRules & {
  scope: "organization" | "page" | "database";
  event: AutomationRuleEvent;
  condition: "any" | "self" | "others";
  action: "history" | "webhook";
  roomId: string | null;
  targetId: string | null;
  destinationId: string | null;
};
const fields =
  "id,name,group_id,owner_id,scope,event,condition,action,room_id,target_id,destination_id,state,payload_fields,property_trigger,property_conditions";

async function existingPayloadFields(
  ctx: Ctx, groupId: string, rule: RuleInput, destinations: Array<string | null>,
) {
  const { rows } = await ctx.c.query<{
    scope: string; room_id: string | null; target_id: string | null;
    destination_id: string | null; payload_fields: string[];
  }>(
    `SELECT scope,room_id,target_id,destination_id,payload_fields
       FROM collaboration_automation_rules
      WHERE organization_id=$1 AND coalesce(group_id,id)=$2 AND state<>'removed'`,
    [ctx.org.id, groupId],
  );
  const before = new Set(rows.map(row => row.destination_id));
  if (before.size !== destinations.length ||
    destinations.some(destination => !before.has(destination?.toLowerCase() ?? null)) ||
    rows.some(row => row.scope !== rule.scope || row.room_id !== rule.roomId || row.target_id !== rule.targetId))
    return [];
  return [...new Set(rows.flatMap(row => row.payload_fields))];
}

function parseRule(value: unknown): RuleInput {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          "scope",
          "event",
          "condition",
          "action",
          "roomId",
          "targetId",
          "destinationId",
          "propertyTrigger",
          "propertyConditions",
        ].includes(key),
    )
  )
    return fail(400, "INVALID_REQUEST");
  const input = value as RuleInput;
  const { scope, event, condition = "any", action } = input;
  if (
    !["organization", "page", "database"].includes(scope) ||
    !automationRuleEvents.includes(event) ||
    !["any", "self", "others"].includes(condition) ||
    !["history", "webhook"].includes(action) ||
    (scope === "database" && event === "page.updated") ||
    (scope !== "database" && event === "button.clicked")
  )
    return fail(400, "INVALID_REQUEST");
  const nullableId = (value: unknown) =>
    value == null ? null : id(value).toLowerCase();
  const roomId = nullableId(input.roomId);
  const targetId = nullableId(input.targetId);
  const destinationId = nullableId(input.destinationId);
  if (
    (scope === "organization" && (roomId || targetId)) ||
    (scope !== "organization" && (!roomId || !targetId)) ||
    (scope === "page" && roomId !== targetId) ||
    (action === "webhook") !== !!destinationId
  )
    return fail(400, "INVALID_REQUEST");
  const propertyRules = parseAutomationPropertyRules(input.propertyTrigger, input.propertyConditions);
  if (scope === "organization" && (event === "property.changed" || propertyRules.propertyTrigger || propertyRules.propertyConditions.length))
    return fail(400, "INVALID_REQUEST");
  return { scope, event, condition, action, roomId, targetId, destinationId, ...propertyRules };
}

async function validateTarget(
  ctx: Ctx,
  rule: Pick<RuleInput, "roomId" | "scope" | "targetId">,
) {
  if (!rule.roomId) return;
  const {
    rows: [page],
  } = await ctx.c.query<{ snapshot: Buffer | null }>(
    `SELECT snapshot FROM collaboration_rooms WHERE organization_id=$1 AND id=$2
       AND kind='page' AND personal_owner_id IS NULL AND NOT archived`,
    [ctx.org.id, rule.roomId],
  );
  if (
    !page ||
    (rule.scope === "database" &&
      !hasAutomationDatabase(page.snapshot, rule.targetId!))
  )
    fail(404, "RESOURCE_NOT_FOUND");
}

async function requirePages(ctx: Ctx) {
  if (
    !(
      await ctx.c.query(
        "SELECT 1 FROM collaboration_settings WHERE organization_id=$1 AND 'pages'=ANY(enabled)",
        [ctx.org.id],
      )
    ).rowCount
  )
    fail(403, "MODULE_DISABLED");
}

export type EmitAutomation = (
  ctx: Ctx,
  pageId: string,
  change: AutomationChange,
) => Promise<void>;

type RunRule = { id: string; owner_id: string; destination_id: string | null; action: string };

function buttonCollection(params: unknown) {
  const { roomId, collectionId } = params as { roomId: string; collectionId: string };
  return { roomId: id(roomId).toLowerCase(), collectionId: id(collectionId).toLowerCase() };
}

export function registerAutomations(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write", owner: boolean) => TenantOptions,
  delivery?: AutomationDeliveryPort,
  wake?:(request:FastifyRequest, full?: boolean, destination?:string)=>void,
) {
  const path = base + "/automations";
  app.get(path, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read", true), async (ctx) => {
      await requirePages(ctx);
      const result = await ctx.c.query(
        `SELECT ${fields} FROM collaboration_automation_rules a WHERE organization_id=$1 AND state<>'removed'
           AND (room_id IS NULL OR EXISTS (SELECT 1 FROM collaboration_rooms r
             WHERE r.organization_id=$1 AND r.id=a.room_id AND r.personal_owner_id IS NULL AND NOT r.archived))
         ORDER BY created_at DESC,id`,
        [ctx.org.id],
      );
      const runs = await ctx.c.query(
        `SELECT r.id,r.rule_id,r.event,r.occurred_at,r.status,r.delivery_id,a.destination_id,coalesce(a.group_id,a.id) AS group_id
           FROM collaboration_automation_runs r JOIN collaboration_automation_rules a
             ON a.organization_id=r.organization_id AND a.id=r.rule_id WHERE r.organization_id=$1
         ORDER BY r.occurred_at DESC,r.id DESC LIMIT 100`,
        [ctx.org.id],
      );
      const deliveryIds = runs.rows.flatMap((row) =>
        row.delivery_id ? [row.delivery_id as string] : [],
      );
      const statuses = deliveryIds.length
        ? await delivery?.statuses?.(ctx, deliveryIds)
        : undefined;
      return {
        rules: result.rows.map(camel),
        destinations: (await delivery?.destinations(ctx)) ?? [],
        runs: runs.rows.map((row) =>
          camel({ ...row, status: statuses?.[row.delivery_id] ?? row.status }),
        ),
      };
    });
  });
  app.post(path, { bodyLimit: 48 * 1024 }, (request) => {
    const input = body(request, [
      "action",
      "rule",
      "ruleId",
      "name",
      "events",
      "destinations",
      "payloadFields",
    ]);
    const { action } = input;
    const writing = action === "create" || action === "edit";
    if (!writing && !["pause", "resume", "remove"].includes(action))
      return fail(400, "INVALID_REQUEST");
    if (action === "create" && input.ruleId !== undefined)
      return fail(400, "INVALID_REQUEST");
    if (
      !writing &&
      Object.keys(input).some((key) => !["action", "ruleId"].includes(key))
    )
      return fail(400, "INVALID_REQUEST");
    const guard = scope("write", true);
    guard.beforeReplay = async (ctx, result) => {
      await requirePages(ctx);
      if (result.rule) await validateTarget(ctx, result.rule);
    };
    return core.tenant(request, guard, async (ctx) => {
      await requirePages(ctx);
      // All combinations belong to one automation. Replace them in one transaction
      // so that an invalid destination can never leave a partially edited rule.
      const previous =
        action === "create"
          ? null
          : (
              await ctx.c.query(
                "SELECT id,group_id,state FROM collaboration_automation_rules WHERE organization_id=$1 AND id=$2 AND state<>'removed' FOR UPDATE",
                [ctx.org.id, id(input.ruleId)],
              )
            ).rows[0];
      if (action !== "create" && !previous)
        return fail(404, "RESOURCE_NOT_FOUND");
      const groupId = previous?.group_id ?? previous?.id ?? uuid();
      if (writing) {
        const rule = parseRule(input.rule);
        const name = input.name ?? "";
        if (typeof name !== "string" || name.length > 100)
          return fail(400, "INVALID_REQUEST");
        const events = input.events ?? [rule.event];
        const destinations = input.destinations ?? [rule.destinationId];
        if (
          !Array.isArray(events) ||
          events.length < 1 ||
          events.length > automationRuleEvents.length ||
          events.includes("property.changed") !== !!rule.propertyTrigger ||
          !Array.isArray(destinations) ||
          destinations.length < 1 ||
          destinations.length > 6 ||
          events[0] !== rule.event ||
          destinations[0] !== rule.destinationId ||
          new Set(events).size !== events.length ||
          new Set(
            destinations.map((value) =>
              value === null ? null : id(value).toLowerCase(),
            ),
          ).size !== destinations.length
        )
          return fail(400, "INVALID_REQUEST");
        const payloadFields = input.payloadFields === undefined
          ? previous ? await existingPayloadFields(ctx, groupId, rule, destinations) : []
          : input.payloadFields;
        if (!Array.isArray(payloadFields) || payloadFields.length > maxAutomationPayloadFields ||
          new Set(payloadFields).size !== payloadFields.length || payloadFields.some(field => typeof field !== "string") ||
          (payloadFields.length > 0 && !destinations.some(Boolean)))
          return fail(400, "INVALID_REQUEST");
        await validateTarget(ctx, rule);
        if (payloadFields.length || rule.propertyTrigger || rule.propertyConditions.length) {
          const projection = await createAutomationProjection(ctx, {
            scope: rule.scope,
            pageId: rule.roomId ?? undefined,
            databaseId: rule.scope === "database" ? rule.targetId! : undefined,
          }, undefined, []);
          if (!projection) return fail(404, "RESOURCE_NOT_FOUND");
          validateAutomationPropertyTargets(projection.properties, rule);
          const permitted = new Set(projection.properties.map(property => property.id));
          if (input.payloadFields !== undefined && payloadFields.some(field => !permitted.has(field)))
            return fail(400, "INVALID_REQUEST");
        }
        const allowed = destinations.some(Boolean)
          ? ((await delivery?.destinations(ctx)) ?? [])
          : [];
        if (previous)
          await ctx.c.query(
            "UPDATE collaboration_automation_rules SET state='removed' WHERE organization_id=$1 AND coalesce(group_id,id)=$2 AND state<>'removed'",
            [ctx.org.id, groupId],
          );
        const inserted = [];
        for (const event of events)
          for (const destinationId of destinations) {
            const entry = parseRule({
              ...rule,
              event,
              propertyTrigger: event === "property.changed" ? rule.propertyTrigger : null,
              destinationId,
              action: destinationId === null ? "history" : "webhook",
            });
            if (
              entry.destinationId &&
              !allowed.some((item) => item.id === entry.destinationId)
            )
              return fail(404, "RESOURCE_NOT_FOUND");
            const {
              rows: [row],
            } = await ctx.c.query(
              `INSERT INTO collaboration_automation_rules
               (organization_id,id,owner_id,scope,event,condition,action,room_id,target_id,destination_id,group_id,name,state,payload_fields,property_trigger,property_conditions)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING ${fields}`,
              [
                ctx.org.id,
                uuid(),
                ctx.member.id,
                entry.scope,
                entry.event,
                entry.condition,
                entry.action,
                entry.roomId,
                entry.targetId,
                entry.destinationId,
                groupId,
                name.trim() || null,
                previous?.state ?? "active",
                entry.action === "webhook" ? payloadFields : [],
                entry.propertyTrigger && JSON.stringify(entry.propertyTrigger),
                JSON.stringify(entry.propertyConditions),
              ],
            );
            inserted.push(camel(row));
          }
        if (rule.roomId && isComputedAutomationProperty(rule.propertyTrigger?.kind))
          await refreshAutomationDependencies(ctx, rule.roomId);
        return { rule: { ...inserted[0], propertyTrigger: rule.propertyTrigger } };
      }
      const state =
        action === "pause"
          ? "paused"
          : action === "resume"
            ? "active"
            : "removed";
      const { rows } = await ctx.c.query(
        `UPDATE collaboration_automation_rules SET state=$3 WHERE organization_id=$1 AND coalesce(group_id,id)=$2
         AND state<>'removed' RETURNING ${fields}`,
        [ctx.org.id, groupId, state],
      );
      if (action === "resume") {
        await validateTarget(ctx, camel(rows[0]) as RuleInput);
        if (rows[0].room_id && rows.some(row => isComputedAutomationProperty(row.property_trigger?.kind)))
          await refreshAutomationDependencies(ctx, rows[0].room_id);
        const allowed = (await delivery?.destinations(ctx)) ?? [];
        if (
          rows.some(
            (row) =>
              row.destination_id &&
              !allowed.some((item) => item.id === row.destination_id),
          )
        )
          return fail(404, "RESOURCE_NOT_FOUND");
      }
      return {
        rule:
          action === "remove"
            ? null
            : camel(rows.find((row) => row.id === previous.id)),
      };
    });
  });

  async function recordRun(ctx: Ctx, target: string, event: AutomationEvent | AutomationPropertyEvent | AutomationButtonEvent,
    rule: RunRule, occurredAt: string, propertyId?: string) {
      const runId = uuid();
      const payload = {
        event: event.event,
        runId,
        ruleId: rule.id,
        occurredAt,
        pageId: target,
        ...(propertyId ? { propertyId } : {}),
        ...("databaseId" in event
          ? { databaseId: event.databaseId, recordId: event.recordId }
          : {}),
      };
      const deliveryId = rule.destination_id
        ? ((await delivery?.enqueue(ctx, {
            ownerId: rule.owner_id,
            connectionId: rule.destination_id,
            eventId: "base.automation:" + runId,
            payload,
          })) ?? null)
        : null;
      const status = deliveryId
        ? "pending"
        : rule.action === "history"
          ? "recorded"
          : "unavailable";
      await ctx.c.query(
        `INSERT INTO collaboration_automation_runs
           (organization_id,id,rule_id,event,occurred_at,status,delivery_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          ctx.org.id,
          runId,
          rule.id,
          event.event,
          occurredAt,
          status,
          deliveryId,
        ],
      );
      return status;
    }

  const buttonPath = base + "/rooms/:roomId/collections/:collectionId/button-automations";
  async function buttonPage(ctx: Ctx, roomId: string, lock: boolean|"write" = false) {
    await requirePages(ctx);
    const { rows: [page] } = await ctx.c.query<{ snapshot: Buffer | null }>(
      `SELECT r.snapshot FROM collaboration_rooms r WHERE r.organization_id=$1 AND r.id=$2
         AND r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived
         AND ${visibleRoomAudience}` + (lock==="write"?" AND NOT r.page_locked FOR UPDATE":lock ? " AND NOT r.page_locked FOR SHARE" : ""),
      [ctx.org.id, roomId],
    );
    if (!page?.snapshot) return fail(404, "RESOURCE_NOT_FOUND");
    return page.snapshot;
  }

  app.get(buttonPath, (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { roomId, collectionId } = buttonCollection(request.params);
    return core.tenant(request, scope("read", false), async ctx => {
      const snapshot = await buttonPage(ctx, roomId);
      if (!hasAutomationDatabase(snapshot, collectionId)) return fail(404, "RESOURCE_NOT_FOUND");
      const { rows: items } = await ctx.c.query<{ id: string; label: string }>(
        `SELECT coalesce(a.group_id,a.id) AS id, coalesce(nullif(max(a.name),''),'Automação sem nome') AS label
         FROM collaboration_automation_rules a
         JOIN members m ON m.organization_id=a.organization_id AND m.id=a.owner_id
         WHERE a.organization_id=$1 AND a.room_id=$2 AND a.target_id=$3 AND a.scope='database'
           AND a.event='button.clicked' AND a.state='active'
           AND m.status='ACTIVE' AND m.member_type='MEMBER' AND m.org_role='OWNER'
         GROUP BY coalesce(a.group_id,a.id) ORDER BY label,id`,
        [ctx.org.id, roomId, collectionId],
      );
      return { items };
    });
  });

  async function buttonRules(
    ctx: Ctx,
    roomId: string,
    collectionId: string,
    automationId: string,
  ) {
    const { rows: rules } = await ctx.c.query<
      RunRule & {
        scope: "database";
        target_id: string;
        property_trigger: null;
        property_conditions: RuleInput["propertyConditions"];
      }
    >(
      `SELECT a.id,a.owner_id,a.scope,a.target_id,a.action,a.destination_id,a.property_trigger,a.property_conditions
         FROM collaboration_automation_rules a
         JOIN members m ON m.organization_id=a.organization_id AND m.id=a.owner_id
         WHERE a.organization_id=$1 AND a.room_id=$2 AND a.target_id=$3 AND a.scope='database'
           AND coalesce(a.group_id,a.id)=$4 AND a.event='button.clicked' AND a.state='active'
           AND m.status='ACTIVE' AND m.member_type='MEMBER' AND m.org_role='OWNER'
           AND CASE a.condition WHEN 'self' THEN a.owner_id=$5 WHEN 'others' THEN a.owner_id<>$5 ELSE true END
         ORDER BY a.id`,
      [ctx.org.id, roomId, collectionId, automationId, ctx.member.id],
    );
    if (!rules.length) return fail(404, "RESOURCE_NOT_FOUND");
    return rules;
  }
  app.post(buttonPath + "/sequence", { bodyLimit: 65536 }, async (request) => {
    const { roomId, collectionId } = buttonCollection(request.params);
    const input = body(request, ["rowId", "fieldId", "expected"]);
    const rowId = id(input.rowId).toLowerCase(),
      fieldId = id(input.fieldId).toLowerCase();
    const expected = input.expected;
    if (
      !validSpec(expected) ||
      expected.kind !== "button" ||
      expected.action !== "sequence"
    )
      return fail(400, "INVALID_REQUEST");
    const changed = new Set<string>();
    async function execute(ctx: Ctx, replay = false) {
      const pages = new Map<
        string,
        { doc: Y.Doc; snapshot: Buffer; vector: Uint8Array }
      >();
      async function page(key: string) {
        const cached = pages.get(key);
        if (cached) return cached;
        const snapshot = await buttonPage(ctx, key, "write");
        const doc = new Y.Doc();
        Y.applyUpdate(doc, snapshot);
        const current = { doc, snapshot, vector: Y.encodeStateVector(doc) };
        pages.set(key, current);
        return current;
      }
      try {
        const root = await page(roomId);
        if (!activeRecord(root.doc, collectionId, rowId))
          return fail(404, "RESOURCE_NOT_FOUND");
        const store = collectionStore(root.doc);
        const source = store.get(
          [...store.keys()].find((key) => key.toLowerCase() === collectionId)!,
        );
        const fields = childMap(source, "fields");
        const matches = [...(fields?.keys() ?? [])].filter(
          (key) => key.toLowerCase() === fieldId,
        );
        const saved =
          matches.length === 1 && fields?.get(matches[0])?.get("spec");
        if (
          !source ||
          !validSpec(saved) ||
          saved.kind !== "button" ||
          saved.action !== "sequence" ||
          !isDeepStrictEqual(saved, expected)
        )
          return fail(404, "RESOURCE_NOT_FOUND");
        const now = new Date(),
          variables = new Map<string, Computed>(),
          statuses: string[] = [];
        for (const step of saved.steps) {
          if (step.action === "open") continue;
          if (step.action === "notify") {
            const recipient = await ctx.c.query(
              "SELECT id FROM members WHERE organization_id=$1 AND id=$2 AND status='ACTIVE' AND member_type='MEMBER'",
              [ctx.org.id, step.memberId],
            );
            if (!recipient.rowCount) return fail(404, "RESOURCE_NOT_FOUND");
            if (!replay)
              await core.publishNotification(ctx, {
                ...roomNotice(roomId, "page", ctx.member.id),
                eventId: uuid(),
                followers: false,
                recipients: [{ memberId: step.memberId, nominal: true }],
                includeActor: true,
              });
          } else if (step.action === "automation") {
            const rules = await buttonRules(
              ctx,
              roomId,
              collectionId,
              step.automationId,
            );
            if (replay) continue;
            const event: AutomationButtonEvent = {
              event: "button.clicked",
              databaseId: collectionId,
              recordId: rowId,
              nested: false,
            };
            const snapshot = Buffer.from(Y.encodeStateAsUpdate(root.doc));
            const state = automationPropertyState(
              ctx,
              roomId,
              { before: snapshot, after: snapshot },
              rules,
            );
            for (const rule of rules) {
              if (
                rule.property_conditions.length &&
                !(await state?.matchConditions(rule, event))
              )
                continue;
              statuses.push(
                await recordRun(ctx, roomId, event, rule, now.toISOString()),
              );
            }
          } else if (step.action === "create") {
            const address = parseRelationAddress(step.collectionId) ?? {
              roomId,
              collectionId: step.collectionId,
            };
            const destination = await page(address.roomId);
            const target = collectionStore(destination.doc).get(
              address.collectionId,
            );
            if (
              !target ||
              !hasAutomationDatabase(
                destination.snapshot,
                address.collectionId.toLowerCase(),
              )
            )
              return fail(404, "RESOURCE_NOT_FOUND");
            if (!replay) {
              applyButtonStep(source, rowId, step, variables, now, target);
              changed.add(address.roomId);
            }
          } else if (!replay) {
            applyButtonStep(source, rowId, step, variables, now);
            if (step.action === "set") changed.add(roomId);
          }
        }
        if (!replay)
          for (const key of changed) {
            const { snapshot, doc, vector } = pages.get(key)!;
            const next = mergeSnapshot(
              "page",
              snapshot,
              Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString(
                "base64",
              ),
              ctx.member.id,
            );
            await ctx.c.query(
              "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
              [ctx.org.id, key, next],
            );
            await trackRecordProperties(
              ctx,
              { roomId: key, path: "" },
              snapshot,
              next,
            );
            await emit(ctx, key, { before: snapshot, after: next });
          }
        return { statuses };
      } finally {
        for (const item of pages.values()) item.doc.destroy();
      }
    }
    const guard = scope("write", false);
    guard.beforeReplay = async (ctx) => {
      await execute(ctx, true);
    };
    const output = await core.tenant(request, guard, (ctx) => execute(ctx));
    for (const destination of changed) wake?.(request, false, destination);
    return output;
  });

  app.post(buttonPath + "/run", { bodyLimit: 1024 }, (request) => {
    const { roomId, collectionId } = buttonCollection(request.params);
    const input = body(request, ["rowId", "fieldId", "automationId"]);
    const rowId = id(input.rowId).toLowerCase();
    const fieldId = id(input.fieldId).toLowerCase();
    const automationId = id(input.automationId).toLowerCase();
    async function target(ctx: Ctx) {
      const snapshot = await buttonPage(ctx, roomId, true);
      const doc = new Y.Doc();
      try {
        Y.applyUpdate(doc, snapshot);
        if (!activeRecord(doc, collectionId, rowId)) return fail(404, "RESOURCE_NOT_FOUND");
        const key = [...collectionStore(doc).keys()].find(id => id.toLowerCase() === collectionId)!;
        const fields = childMap(collectionStore(doc).get(key), "fields");
        const matching = [...(fields?.keys() ?? [])].filter(id => id.toLowerCase() === fieldId);
        const spec = matching.length === 1 && fields?.get(matching[0])?.get("spec");
        if (!validSpec(spec) || spec.kind !== "button" || spec.action !== "automation" ||
            spec.automationId.toLowerCase() !== automationId) return fail(404, "RESOURCE_NOT_FOUND");
      } finally {
        doc.destroy();
      }
      const rules=await buttonRules(ctx,roomId,collectionId,automationId);
      return { snapshot, rules };
    }
    const guard = scope("write", false);
    guard.beforeReplay = async ctx => { await target(ctx); };
    return core.tenant(request, guard, async ctx => {
      const { snapshot, rules } = await target(ctx);
      const event: AutomationButtonEvent = { event: "button.clicked", databaseId: collectionId, recordId: rowId, nested: false };
      const state = automationPropertyState(ctx, roomId, { before: snapshot, after: snapshot }, rules);
      const occurredAt = new Date().toISOString();
      const statuses = [];
      for (const rule of rules) {
        if (rule.property_conditions.length && !await state?.matchConditions(rule, event)) continue;
        statuses.push(await recordRun(ctx, roomId, event, rule, occurredAt));
      }
      return { statuses };
    });
  });

  const emit: EmitAutomation = async (ctx, pageId, change) => {
    if (
      ctx.member.member_type !== "MEMBER" ||
      ("after" in change && change.before?.equals(change.after))
    )
      return;
    let dependents: Awaited<ReturnType<typeof dependentAutomationPages>>;
    if ("after" in change && !change.record) {
      await refreshAutomationDependencies(ctx, pageId, change.after);
      dependents = await dependentAutomationPages(ctx, pageId);
    }
    const roomIds = [pageId, ...(dependents?.pageIds ?? [])];
    const { rows: rules } = await ctx.c.query<{
      id: string;
      room_id: string | null;
      owner_id: string;
      target_id: string | null;
      event: AutomationRuleEvent;
      scope: RuleInput["scope"];
      property_trigger: RuleInput["propertyTrigger"];
      property_conditions: RuleInput["propertyConditions"];
      action: string;
      destination_id: string | null;
    }>(
      `SELECT a.id,a.owner_id,a.room_id,a.target_id,a.event,a.scope,a.action,a.destination_id,a.property_trigger,a.property_conditions
         FROM collaboration_automation_rules a
         JOIN members m ON m.organization_id=a.organization_id AND m.id=a.owner_id
         JOIN collaboration_rooms r ON r.organization_id=a.organization_id AND r.id=coalesce(a.room_id,$2)
        WHERE a.organization_id=$1 AND a.state='active' AND (a.room_id IS NULL OR a.room_id=ANY($4::uuid[]))
          AND (r.id=$2 OR (a.scope='database' AND a.event='property.changed'
            AND a.property_trigger->>'kind' IN ('formula','rollup')))
          AND r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived
          AND m.status='ACTIVE' AND m.member_type='MEMBER' AND m.org_role='OWNER'
          AND CASE a.condition WHEN 'self' THEN a.owner_id=$3 WHEN 'others' THEN a.owner_id<>$3 ELSE true END
        ORDER BY a.id`,
      [ctx.org.id, pageId, ctx.member.id, roomIds],
    );
    if (!rules.length) return;
    const byPage = new Map<string, typeof rules>();
    for (const rule of rules) {
      const target = rule.room_id ?? pageId;
      const grouped = byPage.get(target) ?? [];
      grouped.push(rule);
      byPage.set(target, grouped);
    }
    const occurredAt = new Date().toISOString();
    for (const [target, targetRules] of byPage) {
      const isSource = target === pageId;
      const events: AutomationEvent[] = !isSource ? [] : "title" in change
        ? [{ event: "page.updated" }]
        : automationEvents(change.before, change.after, change.record);
      const propertyState = automationPropertyState(ctx, target, change, targetRules,
        !isSource && dependents ? { pageId, protectedRows: dependents.protectedRows } : undefined);
      for (const event of events) {
        for (const rule of targetRules) {
          if (rule.event !== event.event ||
            (rule.scope === "database" && (!("databaseId" in event) || event.nested || event.databaseId !== rule.target_id)))
            continue;
          if (rule.property_conditions.length && !await propertyState?.matchConditions(rule, event)) continue;
          await recordRun(ctx, target, event, rule, occurredAt);
        }
      }
      if (propertyState) {
        for (const rule of targetRules) {
          if (!rule.property_trigger) continue;
          for (const event of await propertyState.matchChanges(rule, events))
            await recordRun(ctx, target, event, rule, occurredAt, rule.property_trigger.propertyId);
        }
      }
    }
  };
  return emit;
}
