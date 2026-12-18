import { uuid } from "../../../packages/content/collection-data.js";
import type { AutomationScope } from "../../../packages/contracts/base-automation-data.js";
import type { Ctx } from "../../src/runtime.js";
import { automationPayloadData, createAutomationProjection } from "./automation-projection.js";

/** Expand configured webhook fields at delivery authorization. The queue holds only event metadata. */
export async function presentBaseAutomation(
  ctx: Ctx,
  input: { eventId: string; connectionId: string; payload: Record<string, unknown> },
): Promise<Record<string, unknown>> {
  const { eventId, connectionId, payload } = input;
  const { pageId, ruleId, runId, databaseId, recordId, event } = payload;
  if (!validId(pageId) || !validId(ruleId) || !validId(runId) ||
    ctx.member.member_type !== "MEMBER" || ctx.member.org_role !== "OWNER" ||
    eventId !== "base.automation:" + runId) return payload;
  await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
  const { rows: [source] } = await ctx.c.query<{
    scope: AutomationScope;
    payload_fields: string[];
  }>(
    `SELECT a.scope,a.payload_fields
       FROM collaboration_automation_rules a
       JOIN collaboration_rooms r ON r.organization_id=a.organization_id AND r.id=$5
       JOIN collaboration_settings s ON s.organization_id=a.organization_id AND 'pages'=ANY(s.enabled)
      WHERE a.organization_id=$1 AND a.id=$2 AND a.destination_id=$3 AND a.owner_id=$4
        AND r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived
        AND a.state='active' AND a.action='webhook' AND a.event=$6 AND cardinality(a.payload_fields)>0
        AND (a.scope='organization' OR (a.room_id=r.id AND
          (a.scope='page' OR (a.scope='database' AND a.target_id=$7))))`,
    [ctx.org.id, ruleId, connectionId, ctx.member.id, pageId, event, validId(databaseId) ? databaseId : null],
  );
  if (!source) return payload;

  const projection = await createAutomationProjection(ctx, {
    scope: source.scope,
    pageId,
    databaseId: validId(databaseId) ? databaseId : undefined,
    recordId: event !== "record.deleted" && validId(recordId) ? recordId : undefined,
  }, undefined, source.payload_fields);
  const data = automationPayloadData(projection);
  return data && Object.keys(data).length ? { ...payload, data } : payload;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value) && value === value.toLowerCase();
}
