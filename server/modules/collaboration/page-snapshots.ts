import type { Ctx } from "../../src/runtime.js";

// Bound snapshot bytes materialized by Node after tenant RLS filters the batch.
const snapshotBudget = 4_000_000;

export async function readPageSnapshots(ctx: Ctx, pageIds: string[]) {
  const { rows } = await ctx.c.query<{
    id: string;
    snapshot: Buffer | null;
    deferred: boolean;
  }>(
    `
    SELECT id, size_so_far>$3 AS deferred,
      CASE WHEN size_so_far<=$3 THEN snapshot END AS snapshot
    FROM (
      SELECT id, snapshot, SUM(COALESCE(octet_length(snapshot),0)) OVER (ORDER BY id) AS size_so_far
      FROM collaboration_rooms WHERE organization_id=$1 AND kind='page'
        AND NOT archived AND id=ANY($2::uuid[])
    ) pages
    ORDER BY id`,
    [ctx.org.id, pageIds, snapshotBudget],
  );
  return rows;
}
