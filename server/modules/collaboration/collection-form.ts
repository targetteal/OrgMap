import { trackRecordProperties } from "./record-properties.js";
import type { EmitAutomation } from "./automations.js";
import * as Y from "yjs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { body, fail, id, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { collectionLimits, collectionNode, collectionStore, readCollection } from "../../../packages/content/collection-data.js";
import { validPropertyCell } from "../../../packages/contracts/collection-property.js";
import { mergeSnapshot } from "./documents.js";

type FormGrant = { collectionId: string; recipient: string; fields: { id: string; required: boolean }[] };
type FormAccess = { config: FormGrant; document: string };
const guestContext = "collaboration-form";
const guestAction = "submit";
const resource = (grantId: string) => ({ context: guestContext, kind: "form", id: grantId });
type Wake = (request: FastifyRequest) => void;

function documentOf(snapshot: string) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, Buffer.from(snapshot, "base64"));
    return doc;
  } catch (cause) {
    doc.destroy();
    throw cause;
  }
}

function formShape(doc: Y.Doc, config: FormGrant) {
  const live = Array.from(doc.getXmlFragment("default").createTreeWalker(node =>
    node instanceof Y.XmlElement && node.nodeName === collectionNode &&
    node.getAttribute("id") === config.collectionId));
  const data = live.length === 1 && readCollection(collectionStore(doc).get(config.collectionId));
  if (!data) return fail(404, "RESOURCE_NOT_FOUND");
  return config.fields.map(entry => {
    const field = data.fields.find(item => item.id === entry.id);
    if (!field || (field.spec && !["number", "checkbox"].includes(field.spec.kind)))
      return fail(409, "VERSION_CONFLICT");
    return { id: field.id, label: field.label, kind: field.spec?.kind ?? "text", required: entry.required };
  });
}

function identifiers(request: FastifyRequest) {
  const params = request.params as Record<string, unknown>;
  return [id(params.roomId), id(params.grantId)];
}

async function access(ctx: Ctx, keys: string[], lock = false) {
  const { rows } = await ctx.c.query<{ value: FormAccess | null }>(
    "SELECT orgmap_collection_form_access($1,$2,$3) AS value", [...keys, lock],
  );
  const value = rows[0]?.value;
  return value?.document ? value : fail(404, "RESOURCE_NOT_FOUND");
}

export function registerCollectionForm(
  app: FastifyInstance, core: ModuleRuntime, base: string,
  scope: (mode: TenantOptions["mode"]) => TenantOptions, wake: Wake, emitAutomation: EmitAutomation,
) {
  const form = base + "/forms/:roomId/:grantId";
  core.registerGuestAccessAdapter({
    context: guestContext,
    routes: (["GET", "POST"] as const).map(method => ({
      method, path: form, action: guestAction,
      resolve: async (_ctx, request) => resource(identifiers(request)[1]),
    })),
    async validateSharePlan(ctx, plan) {
      if (!plan.length || plan.some(item => item.resource.kind !== "form" ||
          item.actions.length !== 1 || item.actions[0] !== guestAction)) return false;
      const previous = await ctx.c.query<{ actor: string | null }>(
        "SELECT current_setting('orgmap.collaboration_member_id',true) AS actor",
      );
      await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
      try {
        for (const item of plan) {
          const allowed = await ctx.c.query(
            `SELECT 1 FROM collaboration_rooms WHERE organization_id=$1 AND kind='page' AND NOT archived
               AND form_grants ? $2 AND (personal_owner_id=$3 OR (personal_owner_id IS NULL AND $4)) LIMIT 1`,
            [ctx.org.id, item.resource.id, ctx.member.id, ctx.member.org_role === "OWNER"],
          );
          if (!allowed.rowCount) return false;
        }
        return true;
      } finally {
        await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [previous.rows[0]?.actor ?? ""]);
      }
    },
  });
  const respondent = (mode: TenantOptions["mode"]): TenantOptions => ({
    mode,
    authorize: async ctx => {
      await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
      return true;
    },
  });

  const admin = base + "/rooms/:roomId/response-grants";
  app.get(admin, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read"), async ctx => {
      const roomId = id((request.params as Record<string, unknown>).roomId);
      const { rows } = await ctx.c.query<{ form_grants: Record<string, FormGrant> }>(
        `SELECT r.form_grants FROM collaboration_rooms r
          JOIN collaboration_settings s ON s.organization_id=r.organization_id
         WHERE r.organization_id=$1 AND r.id=$2 AND r.kind='page' AND NOT r.archived
           AND 'pages'=ANY(s.enabled) AND (r.personal_owner_id=$3 OR (r.personal_owner_id IS NULL AND $4))`,
        [ctx.org.id,roomId,ctx.member.id,ctx.member.org_role === "OWNER"],
      );
      if (!rows[0]) return fail(404, "RESOURCE_NOT_FOUND");
      return { grants: Object.entries(rows[0].form_grants).map(([id, config]) => ({ id, ...config })) };
    });
  });
  app.post(admin, {bodyLimit: 4096}, (request, reply) =>
    core.tenant(request, scope("write"), async ctx => {
      const roomId = id((request.params as Record<string, unknown>).roomId);
      const input = body(request, ["collectionId", "recipient", "fields"]);
      if (!Array.isArray(input.fields) || input.fields.length > collectionLimits.fields)
        return fail(400, "INVALID_REQUEST");
      const fields = input.fields.map(field => {
        if (!field || typeof field !== "object" || Object.keys(field).length !== 2 ||
            typeof field.required !== "boolean") return fail(400, "INVALID_REQUEST");
        return { id: id(field.id), required: field.required };
      });
      if (new Set(fields.map(f => f.id)).size !== fields.length) return fail(400, "INVALID_REQUEST");
      const config: FormGrant = { collectionId: id(input.collectionId), recipient: id(input.recipient), fields };
      const grantId = uuid();
      const changed = await ctx.c.query<{ ok: boolean }>(
        "SELECT orgmap_configure_collection_form($1,$2,$3) AS ok", [roomId, grantId, JSON.stringify(config)],
      );
      if (!changed.rows[0]?.ok) return fail(404, "RESOURCE_NOT_FOUND");
      const current = await ctx.c.query<{ snapshot: Buffer | null }>(
        "SELECT snapshot FROM collaboration_rooms WHERE organization_id=$1 AND id=$2", [ctx.org.id, roomId],
      );
      if (!current.rows[0]?.snapshot) return fail(404, "RESOURCE_NOT_FOUND");
      const doc = documentOf(current.rows[0].snapshot.toString("base64"));
      try { formShape(doc, config); } finally { doc.destroy(); }
      const recipient = await ctx.c.query("SELECT member_type FROM members WHERE organization_id=$1 AND id=$2", [
        ctx.org.id, config.recipient,
      ]);
      if (recipient.rows[0]?.member_type === "GUEST")
        await core.applyGuestAccessPlan(ctx, config.recipient, [{ resource: resource(grantId), actions: [guestAction] }]);
      reply.code(201);
      return { id: grantId };
    }));

  app.post(admin + "/:grantId/revoke", (request) =>
    core.tenant(request, scope("write"), async ctx => {
      const keys = identifiers(request);
      const change = await ctx.c.query<{ ok: boolean }>(
        "SELECT orgmap_configure_collection_form($1,$2,NULL) AS ok", keys,
      );
      return change.rows[0]?.ok ? { id: keys[1] } : fail(404, "RESOURCE_NOT_FOUND");
    }));

  app.get(form, (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, respondent("read"), async ctx => {
      const current = await access(ctx, identifiers(request));
      const doc = documentOf(current.document);
      try { return { fields: formShape(doc, current.config) }; }
      finally { doc.destroy(); }
    });
  });

  app.post(form, {bodyLimit: 4096}, async (request, reply) => {
    const keys = identifiers(request);
    const guard = respondent("write");
    guard.beforeReplay = async ctx => { await access(ctx, keys); };
    const result = await core.tenant(request, guard, async ctx => {
      const current = await access(ctx, keys, true);
      const { name, cells } = body(request, ["name", "cells"]);
      if (typeof name !== "string" || !name.trim() || name.length > collectionLimits.value ||
          !cells || typeof cells !== "object" || Object.getPrototypeOf(cells) !== Object.prototype)
        return fail(400, "INVALID_REQUEST");
      const supplied = cells as Record<string, unknown>;
      const doc = documentOf(current.document);
      try {
        const shape = formShape(doc, current.config);
        const allowed = new Set(shape.map(field => field.id));
        if (Object.keys(supplied).some(key => !allowed.has(key))) return fail(400, "INVALID_REQUEST");
        const values: Record<string, string> = {};
        for (const field of shape) {
          const value = supplied[field.id];
          if (value === undefined && !field.required) continue;
          if (typeof value !== "string" || value.length > collectionLimits.value ||
              (field.required && !value.trim()) ||
              !validPropertyCell(field.kind === "number" ? {kind:"number"} :
                field.kind === "checkbox" ? {kind:"checkbox"} : undefined, value))
            return fail(400, "INVALID_REQUEST");
          values[field.id] = value;
        }
        const collection = collectionStore(doc).get(current.config.collectionId);
        const records = collection?.get("rows");
        if (!(records instanceof Y.Map) || records.size >= collectionLimits.rows)
          return fail(422, "DOMAIN_INVARIANT");
        const before = Y.encodeStateVector(doc);
        const rowId = uuid();
        records.set(rowId, new Y.Map(Object.entries({
          name: name.trim(), status: "todo", rank: Date.now(), ...values,
        })));
        const snapshot = mergeSnapshot("page", Buffer.from(current.document, "base64"),
          Buffer.from(Y.encodeStateAsUpdate(doc,before)).toString("base64"),ctx.member.id);
        const saved = await ctx.c.query<{ value: { saved: boolean } | null }>(
          "SELECT orgmap_collection_form_access($1,$2,true,$3) AS value", [...keys, snapshot],
        );
        if (!saved.rows[0]?.value?.saved) return fail(404, "RESOURCE_NOT_FOUND");
        const visible = await ctx.c.query(
          "SELECT 1 FROM collaboration_rooms WHERE organization_id=$1 AND id=$2",
          [ctx.org.id, keys[0]],
        );
        if (visible.rowCount) {
          await trackRecordProperties(ctx, { roomId: keys[0], path: "" }, Buffer.from(current.document, "base64"), snapshot);
        }
        await emitAutomation(ctx, keys[0], { before: Buffer.from(current.document, "base64"), after: snapshot });
        return { received: true };
      } finally { doc.destroy(); }
    });
    wake(request);
    return reply.code(201).send(result);
  });
}
