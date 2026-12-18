import { parseRelationAddress } from "../../../packages/contracts/collection-property.js";
import type { Ctx } from "../../src/runtime.js";
import { automationDocument } from "./automation-document.js";

export function isComputedAutomationProperty(kind: string | undefined): boolean {
  return kind === "formula" || kind === "rollup";
}

type Source = { id: string; snapshot: Buffer | null; protected_rows: Record<string, string> };

const sharedPage = "r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived";
const computedRule = `EXISTS (
  SELECT 1 FROM collaboration_automation_rules a
  WHERE a.organization_id=r.organization_id AND a.room_id=r.id AND a.state='active'
    AND a.scope='database' AND a.event='property.changed'
    AND a.property_trigger->>'kind' IN ('formula','rollup')
)`;

async function storeDependencies(ctx: Ctx, source: Source) {
  const { collections } = automationDocument(source.snapshot, source.protected_rows);
  const dependencies = new Set<string>();
  for (const collection of collections.values()) {
    for (const { spec } of collection.fields) {
      if (spec?.kind !== "rollup") continue;
      for (const link of [spec, ...(spec.additional ?? [])]) {
        const address = parseRelationAddress(link.collectionId);
        if (address && address.roomId !== source.id) dependencies.add(address.roomId);
      }
    }
  }
  const pages = [...dependencies].sort();
  await ctx.c.query(
    `UPDATE collaboration_rooms r SET automation_dependency_pages=$3::uuid[]
      WHERE r.organization_id=$1 AND r.id=$2 AND ${sharedPage}
        AND r.automation_dependency_pages IS DISTINCT FROM $3::uuid[]`,
    [ctx.org.id, source.id, pages],
  );
  return dependencies;
}

// Index only pages with a computed trigger. On a write the new snapshot is
// already available, so fetching the index does not pull a second copy of it.
export async function refreshAutomationDependencies(ctx: Ctx, pageId: string, snapshot?: Buffer) {
  const { rows: [source] } = await ctx.c.query<Source>(
    `SELECT r.id, CASE WHEN $3::boolean THEN NULL ELSE r.snapshot END AS snapshot, r.protected_rows
       FROM collaboration_rooms r
      WHERE r.organization_id=$1 AND r.id=$2 AND ${sharedPage} AND ${computedRule}`,
    [ctx.org.id, pageId, snapshot !== undefined],
  );
  if (source) await storeDependencies(ctx, { ...source, snapshot: snapshot ?? source.snapshot });
}

export async function dependentAutomationPages(ctx: Ctx, pageId: string) {
  const { rows: [source] } = await ctx.c.query<{ protected_rows: Record<string, string> }>(
    `SELECT r.protected_rows FROM collaboration_rooms r
      WHERE r.organization_id=$1 AND r.id=$2 AND ${sharedPage}`, [ctx.org.id, pageId],
  );
  if (!source) return;
  const { rows: indexed } = await ctx.c.query<{ id: string }>(
    `SELECT r.id FROM collaboration_rooms r
      WHERE r.organization_id=$1 AND r.id<>$2 AND ${sharedPage}
        AND r.automation_dependency_pages @> ARRAY[$2::uuid] AND ${computedRule}
      ORDER BY r.id`, [ctx.org.id, pageId],
  );
  // Older installations have a null marker. Index existing computed-rule
  // targets once under the same tenant lock as the triggering write.
  const { rows: pending } = await ctx.c.query<Source>(
    `SELECT r.id,r.snapshot,r.protected_rows FROM collaboration_rooms r
      WHERE r.organization_id=$1 AND r.id<>$2 AND ${sharedPage}
        AND r.automation_dependency_pages IS NULL AND ${computedRule}
      ORDER BY r.id`, [ctx.org.id, pageId],
  );
  const pageIds = indexed.map(({ id }) => id);
  for (const target of pending)
    if ((await storeDependencies(ctx, target)).has(pageId)) pageIds.push(target.id);
  return { pageIds, protectedRows: source.protected_rows };
}
