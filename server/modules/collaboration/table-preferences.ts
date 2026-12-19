import * as Y from "yjs";
import { fail, id } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import {
  changedSettings,
  emptyPreferences,
  maxWidth,
  minimumWidth,
  validCalculation,
  type TableChange,
  type TableSettings,
} from "../../../packages/contracts/table-preferences.js";

type Scope = { roomId: string; collectionId: string; viewKey: string };
export function tableScope(params: unknown): Scope {
  const { roomId, collectionId, viewKey } = params as Scope;
  return {
    roomId: id(roomId),
    collectionId: id(collectionId),
    viewKey: viewKey === "default" ? viewKey : id(viewKey).toLowerCase(),
  };
}
const keys = (ctx: Ctx, s: Scope) => [
  ctx.org.id,
  s.roomId,
  ctx.member.id,
  s.collectionId,
  s.viewKey,
];
export async function readPreferences(ctx: Ctx, s: Scope) {
  const { rows } = await ctx.c.query<{
    version: number;
    settings: TableSettings;
  }>(
    `
 SELECT version,settings FROM collaboration_table_preferences
 WHERE organization_id=$1 AND room_id=$2 AND member_id=$3 AND collection_id=$4 AND view_key=$5`,
    keys(ctx, s),
  );
  return rows.length
    ? { ...rows[0].settings, version: rows[0].version }
    : emptyPreferences();
}
function validate(
  doc: Y.Doc,
  s: Scope,
  input: Record<string, unknown>,
): TableChange {
  const collection = doc.getMap("collections").get(s.collectionId);
  if (!(collection instanceof Y.Map)) return fail(404, "RESOURCE_NOT_FOUND");
  if (s.viewKey !== "default") {
    const view = doc.getMap("collectionViews").get(s.viewKey);
    if (
      !(view instanceof Y.Map) ||
      view.get("collectionId") !== s.collectionId ||
      view.get("layout") !== "table"
    )
      return fail(404, "RESOURCE_NOT_FOUND");
  }
  const { column, value, kind } = input;
  if (typeof column !== "string") return fail(400, "INVALID_REQUEST");
  const builtin = ["name", "period", "status"].includes(column);
  const field = collection.get("fields")?.get(column);
  if (!builtin && !(field instanceof Y.Map))
    return fail(404, "RESOURCE_NOT_FOUND");
  if (
    kind === "width" &&
    (value === null ||
      (typeof value === "number" &&
        Number.isInteger(value) &&
        value >= minimumWidth(column) &&
        value <= maxWidth))
  )
    return { kind, column, value };
  if (
    kind === "calculation" &&
    !builtin &&
    (value === null || validCalculation(value, field.get("spec")?.kind))
  )
    return { kind, column, value };
  return fail(400, "INVALID_REQUEST");
}
export async function updatePreferences(
  ctx: Ctx,
  s: Scope,
  input: Record<string, unknown>,
) {
  // Lock the page while checking its Yjs schema. Never accept arbitrary IDs, user text or formulas as settings.
  const result = await ctx.c.query<{ snapshot: Buffer | null }>(
    "SELECT snapshot FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 FOR UPDATE",
    [ctx.org.id, s.roomId],
  );
  const snapshot = result.rows[0]?.snapshot;
  if (!snapshot) return fail(404, "RESOURCE_NOT_FOUND");
  const doc = new Y.Doc();
  let change: TableChange;
  try {
    Y.applyUpdate(doc, snapshot);
    change = validate(doc, s, input);
  } finally {
    doc.destroy();
  }
  // Merge one field at a time, so a second device resizing a different column cannot replace this layout.
  const current = await readPreferences(ctx, s);
  const settings = changedSettings(current, change);
  if (!current.version) {
    await ctx.c.query(
      `INSERT INTO collaboration_table_preferences
 (organization_id,room_id,member_id,collection_id,view_key,settings,version)
 VALUES ($1,$2,$3,$4,$5,$6,1)`,
      [...keys(ctx, s), settings],
    );
  } else {
    await ctx.c.query(
      `UPDATE collaboration_table_preferences SET settings=$6,version=version+1
 WHERE organization_id=$1 AND room_id=$2 AND member_id=$3 AND collection_id=$4 AND view_key=$5`,
      [...keys(ctx, s), settings],
    );
  }
  return { ...settings, version: current.version + 1 };
}
