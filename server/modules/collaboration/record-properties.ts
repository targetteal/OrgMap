import { isDeepStrictEqual } from "node:util";
import type { Ctx } from "../../src/runtime.js";
import { visibleDatabases } from "./automation-events.js";

type Path = { roomId: string; path: string };

function editableValues({ rank, trashed, ...values }: Record<string, unknown>) {
  return values;
}

// Called inside the transaction that locked the root room and saved the document.
export async function trackRecordProperties(
  ctx: Ctx,
  { roomId, path }: Path,
  before: Buffer | null,
  after: Buffer,
) {
  if (before?.equals(after)) return;
  const previous = visibleDatabases(before, true);
  const current = visibleDatabases(after, true);
  for (const [collectionId, rows] of current) {
    if (!rows.size) continue;
    const old = previous.get(collectionId);
    const ordered = [...rows].sort(([a, value], [b, next]) =>
      Number(value.rank ?? 0) - Number(next.rank ?? 0) || a.localeCompare(b),
    );
    const changes = ordered.map(([recordId, value]) => {
      const prior = old?.get(recordId);
      return {
        recordId,
        created: !prior,
        edited: !prior || !isDeepStrictEqual(editableValues(prior), editableValues(value)),
      };
    });
    await ctx.c.query(
      `WITH input AS (
        SELECT record_id, created, edited, position
        FROM unnest($6::uuid[], $7::boolean[], $8::boolean[]) WITH ORDINALITY
          AS entries(record_id, created, edited, position)
      ), existing AS (
        SELECT record_id, sequence FROM collaboration_record_properties
        WHERE organization_id=$1 AND room_id=$2 AND parent_path=$3 AND collection_id=$4
      ), high AS (
        SELECT coalesce(max(sequence),0) AS last_sequence FROM existing
      ), missing AS (
        SELECT i.*, row_number() OVER (ORDER BY i.created, i.position) AS offset
        FROM input i WHERE NOT EXISTS (SELECT 1 FROM existing e WHERE e.record_id=i.record_id)
      ), added AS (
        INSERT INTO collaboration_record_properties
          (organization_id,room_id,parent_path,collection_id,record_id,sequence,created_at,created_by,edited_at,edited_by)
        SELECT $1,$2,$3,$4,m.record_id,high.last_sequence+m.offset,
          CASE WHEN m.created THEN transaction_timestamp() END, CASE WHEN m.created THEN $5::uuid END,
          CASE WHEN m.edited THEN transaction_timestamp() END, CASE WHEN m.edited THEN $5::uuid END
        FROM missing m CROSS JOIN high
      )
      UPDATE collaboration_record_properties p SET edited_at=transaction_timestamp(), edited_by=$5
        FROM input i JOIN existing e USING (record_id)
        WHERE p.organization_id=$1 AND p.room_id=$2 AND p.parent_path=$3 AND p.collection_id=$4
          AND p.record_id=i.record_id AND i.edited AND NOT i.created`,
      [ctx.org.id, roomId, path, collectionId, ctx.member.id,
        changes.map(row => row.recordId), changes.map(row => row.created), changes.map(row => row.edited)],
    );
  }
}

export async function touchRecordBody(ctx: Ctx, roomId: string, ids: string[]) {
  const [collectionId, recordId] = ids.slice(-2);
  await ctx.c.query(
    `UPDATE collaboration_record_properties SET edited_at=transaction_timestamp(), edited_by=$6
     WHERE organization_id=$1 AND room_id=$2 AND parent_path=$3 AND collection_id=$4 AND record_id=$5`,
    [ctx.org.id, roomId, ids.slice(0, -2).join("/"), collectionId, recordId, ctx.member.id],
  );
}

export async function listRecordProperties(ctx: Ctx, ref: Path, collectionId: string, snapshot: Buffer | null) {
  const rows = visibleDatabases(snapshot).get(collectionId);
  if (!rows?.size) return { records: [] };
  const { rows: records } = await ctx.c.query(
    `SELECT record_id AS "recordId", sequence::text AS sequence, asset_id AS "assetId",
       created_at AS "createdAt", created_by AS "createdBy", edited_at AS "editedAt", edited_by AS "editedBy"
     FROM collaboration_record_properties
     WHERE organization_id=$1 AND room_id=$2 AND parent_path=$3 AND collection_id=$4 AND record_id=ANY($5::uuid[])`,
    [ctx.org.id, ref.roomId, ref.path, collectionId, [...rows.keys()]],
  );
  return { records };
}

// Keep the source number reserved and move the attachment scope with its live record.
export async function relocateRecordProperties(ctx: Ctx, source: string, destination: string, collection: string, record: string) {
  const keys = [ctx.org.id, source, collection, record];
  const { rows: [row] } = await ctx.c.query(
    `SELECT asset_id, sequence, created_at, created_by, edited_at, edited_by FROM collaboration_record_properties
     WHERE organization_id=$1 AND room_id=$2 AND parent_path='' AND collection_id=$3 AND record_id=$4 FOR UPDATE`,
    keys,
  );
  if (row) {
    await ctx.c.query(
      `UPDATE collaboration_record_properties SET asset_id=gen_random_uuid()
       WHERE organization_id=$1 AND room_id=$2 AND parent_path='' AND collection_id=$3 AND record_id=$4`,
      keys,
    );
    await ctx.c.query(
      `INSERT INTO collaboration_record_properties
       (organization_id,room_id,parent_path,collection_id,record_id,asset_id,sequence,created_at,created_by,edited_at,edited_by)
       VALUES ($1,$2,'',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [ctx.org.id, destination, collection, record, row.asset_id, row.sequence, row.created_at, row.created_by, row.edited_at, row.edited_by],
    );
  }
  const prefix = collection + "/" + record;
  await ctx.c.query(
    `UPDATE collaboration_record_properties SET room_id=$3
     WHERE organization_id=$1 AND room_id=$2 AND (parent_path=$4 OR starts_with(parent_path,$4 || '/'))`,
    [ctx.org.id, source, destination, prefix],
  );
}
