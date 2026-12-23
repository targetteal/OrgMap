import type { FastifyInstance } from "fastify";
import { automationRuleEvents, type AutomationRuleEvent } from "../../../packages/contracts/base-automation.js";
import {
  maxAutomationPayloadFields,
  type AutomationSource,
} from "../../../packages/contracts/base-automation-data.js";
import { uuid as uuidPattern } from "../../../packages/content/collection-data.js";
import { body, fail, id, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";
import { automationPayloadData, createAutomationProjection } from "./automation-projection.js";



function parseSource(input: Record<string, unknown>): AutomationSource {
  const { scope, pageId, databaseId, recordId } = input;
  if (scope !== "organization" && scope !== "page" && scope !== "database")
    return fail(400, "INVALID_REQUEST");
  if (scope === "organization") {
    if (pageId != null || databaseId != null || recordId != null) return fail(400, "INVALID_REQUEST");
    return { scope };
  }
  if (scope === "page") {
    if (databaseId != null || recordId != null) return fail(400, "INVALID_REQUEST");
    return { scope, pageId: id(pageId).toLowerCase() };
  }
  return {
    scope,
    pageId: id(pageId).toLowerCase(),
    databaseId: id(databaseId).toLowerCase(),
    ...(recordId != null ? { recordId: id(recordId).toLowerCase() } : {}),
  };
}

async function requirePages(ctx: Ctx) {
  const enabled = await ctx.c.query(
    "SELECT 1 FROM collaboration_settings WHERE organization_id=$1 AND 'pages'=ANY(enabled)",
    [ctx.org.id],
  );
  if (!enabled.rowCount) fail(403, "MODULE_DISABLED");
}

export function registerAutomationDataRoutes(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: "read" | "write", owner: boolean) => TenantOptions,
) {
  const path = base + "/automations";
  app.get(path + "/properties", (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read", true), async ctx => {
      await requirePages(ctx);
      const source = parseSource(request.query as Record<string, unknown>);
      const data = await createAutomationProjection(ctx, { ...source, referenceOptions: true }, undefined, []);
      if (!data) return fail(404, "RESOURCE_NOT_FOUND");
      return { properties: data.properties, records: data.records };
    });
  });

  app.post(path + "/preview", (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return core.tenant(request, scope("read", true), async ctx => {
      await requirePages(ctx);
      const input = body(request, ["scope", "pageId", "databaseId", "recordId", "event", "payloadFields", "propertyId"]);
      const source = parseSource(input);
      const { event, payloadFields, propertyId } = input;
      if (
        !automationRuleEvents.includes(event as AutomationRuleEvent) ||
        (source.scope !== "database" && event === "button.clicked") ||
        (source.scope === "database" && event === "page.updated") ||
        (source.scope === "organization" && event === "property.changed") ||
        (propertyId != null && (event !== "property.changed" || typeof propertyId !== "string" ||
          !/^[a-zA-Z0-9-]{1,40}$/.test(propertyId))) ||
        !Array.isArray(payloadFields) || payloadFields.length > maxAutomationPayloadFields ||
        new Set(payloadFields).size !== payloadFields.length ||
        payloadFields.some(field => typeof field !== "string" || !/^[a-zA-Z0-9-]{1,40}$/.test(field))
      ) return fail(400, "INVALID_REQUEST");

      const deleted = event === "record.deleted";
      const data = await createAutomationProjection(ctx, { ...source, sampleRecord: true, omitRecordFields: deleted },
        undefined, payloadFields);
      if (!data || (source.recordId && !data.recordId)) return fail(404, "RESOURCE_NOT_FOUND");
      if (propertyId != null && !data.properties.some(property => property.id === propertyId))
        return fail(400, "INVALID_REQUEST");
      const known = new Set(data.properties.map(property => property.id));
      if (payloadFields.some(field => !known.has(field) && !uuidPattern.test(field))) return fail(400, "INVALID_REQUEST");
      const values = automationPayloadData(data);
      const recordEvent = source.scope === "database" || event.startsWith("record.");
      return {
        payload: {
          event,
          runId: uuid(),
          ruleId: uuid(),
          occurredAt: new Date().toISOString(),
          pageId: source.pageId ?? uuid(),
          ...(recordEvent ? { databaseId: source.databaseId ?? uuid(), recordId: data.recordId ?? uuid() } : {}),
          ...(propertyId ? { propertyId } : {}),
          ...(values && Object.keys(values).length ? { data: values } : {}),
        },
      };
    });
  });
}
