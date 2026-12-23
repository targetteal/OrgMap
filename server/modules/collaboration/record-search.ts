import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import * as Y from "yjs";
import { searchPage } from "../../../packages/content/page-search.js";
import { fail, id, text } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { activeRecord } from "./record-pages.js";

// Cursors contain no readable record addresses, including addresses of records
// skipped because they were detached or trashed. Access is rechecked every time.
const cursorSecret = process.env.ORGMAP_CURSOR_SECRET;
if (cursorSecret && Buffer.byteLength(cursorSecret) < 32)
  throw Error("RECORD_CURSOR_SECRET_TOO_SHORT");
const cursorKey = cursorSecret
  ? createHash("sha256")
      .update("collaboration-record-search-v1\0")
      .update(cursorSecret)
      .digest()
  : randomBytes(32);
const candidateLimit = 24;
const snapshotBudget = 24_000_000;
type Position = { room: string; path: string };
function encodeCursor(position: Position, scope: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cursorKey, nonce);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify({ ...position, scope })),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString(
    "base64url",
  );
}
function decodeCursor(value: unknown, scope: string): Position | undefined {
  if (value === undefined) return;
  if (
    typeof value !== "string" ||
    value.length > 2000 ||
    !/^[\w-]+$/.test(value)
  )
    return fail(400, "INVALID_REQUEST");
  try {
    const bytes = Buffer.from(value, "base64url");
    const cipher = createDecipheriv(
      "aes-256-gcm",
      cursorKey,
      bytes.subarray(0, 12),
    );
    cipher.setAuthTag(bytes.subarray(12, 28));
    const result = JSON.parse(
      Buffer.concat([
        cipher.update(bytes.subarray(28)),
        cipher.final(),
      ]).toString(),
    );
    if (
      result.scope !== scope ||
      typeof result.room !== "string" ||
      typeof result.path !== "string"
    )
      return fail(400, "INVALID_REQUEST");
    return { room: result.room, path: result.path };
  } catch {
    return fail(400, "INVALID_REQUEST");
  }
}

export async function recordSearch(ctx: Ctx, input: Record<string, unknown>) {
  if (
    !Array.isArray(input.pages) ||
    !input.pages.length ||
    input.pages.length > 24
  )
    return fail(400, "INVALID_REQUEST");
  const pages = input.pages.map((page) => id(page).toLowerCase()).sort();
  if (new Set(pages).size !== pages.length) return fail(400, "INVALID_REQUEST");
  const query = text(input.query, 160);
  if ([...query].length < 2) return fail(400, "INVALID_REQUEST");
  const scope = createHash("sha256")
    .update(JSON.stringify([ctx.org.id, ctx.member.id, pages, query]))
    .digest("hex");
  const after = decodeCursor(input.cursor, scope);
  // Only addresses, never unbounded body blobs, are materialized for this batch.
  const candidates = await ctx.c.query<{ room_id: string; path: string }>(
    `SELECT p.room_id,p.path FROM collaboration_record_pages p
     JOIN collaboration_rooms r ON r.organization_id=p.organization_id AND r.id=p.room_id
     WHERE p.organization_id=$1 AND p.room_id=ANY($2::uuid[]) AND r.kind='page' AND NOT r.archived
       AND ($3::uuid IS NULL OR (p.room_id,p.path)>($3::uuid,$4::text))
     ORDER BY p.room_id,p.path LIMIT 25`,
    [ctx.org.id, pages, after?.room ?? null, after?.path ?? ""],
  );
  const key = (room: string, path: string) => room + ":" + path;
  const refs = new Map<string, Position>();
  for (const candidate of candidates.rows.slice(0, candidateLimit)) {
    const ids = candidate.path.split("/");
    for (let depth = 0; depth <= ids.length; depth += 2) {
      const path = ids.slice(0, depth).join("/");
      refs.set(key(candidate.room_id, path), { room: candidate.room_id, path });
    }
  }
  // One metadata query for at most 216 unique roots/ancestor bodies. Blob
  // transfer is a separate query restricted to the prefix fitting the budget.
  const documentsSql = `WITH requested AS (
    SELECT * FROM jsonb_to_recordset($2::jsonb) AS ref(room uuid,path text)
  ) SELECT r.id AS room,r.path,r.snapshot FROM (
    SELECT id,'' AS path,snapshot FROM collaboration_rooms
    WHERE organization_id=$1 AND kind='page' AND NOT archived
  ) r JOIN requested ref ON ref.room=r.id AND ref.path=r.path
  UNION ALL SELECT p.room_id AS room,p.path,p.snapshot
  FROM collaboration_record_pages p JOIN requested ref ON ref.room=p.room_id AND ref.path=p.path
  WHERE p.organization_id=$1`;
  const sizes = await ctx.c.query<{ room: string; path: string; size: number }>(
    `SELECT room,path,COALESCE(octet_length(snapshot),0) AS size FROM (${documentsSql}) docs`,
    [ctx.org.id, JSON.stringify([...refs.values()])],
  );
  const lengths = new Map(
    sizes.rows.map((row) => [key(row.room, row.path), row.size]),
  );
  const selected = new Map<string, Position>();
  const batch: typeof candidates.rows = [];
  let remaining = snapshotBudget;
  for (const candidate of candidates.rows.slice(0, candidateLimit)) {
    const ids = candidate.path.split("/");
    const chain = Array.from({ length: ids.length / 2 + 1 }, (_, i) => ({
      room: candidate.room_id,
      path: ids.slice(0, i * 2).join("/"),
    }));
    // Decode each selected document once; searchPage decodes the matching body
    // once more. Even the largest eight-level chain fits in an empty budget.
    const additions = chain.filter(
      (ref) => !selected.has(key(ref.room, ref.path)),
    );
    const cost =
      additions.reduce(
        (sum, ref) => sum + (lengths.get(key(ref.room, ref.path)) ?? 0),
        0,
      ) + (lengths.get(key(candidate.room_id, candidate.path)) ?? 0);
    if (cost > remaining) break;
    remaining -= cost;
    for (const ref of additions) selected.set(key(ref.room, ref.path), ref);
    batch.push(candidate);
  }
  const documents = selected.size
    ? await ctx.c.query<{
        room: string;
        path: string;
        snapshot: Buffer | null;
      }>(documentsSql, [ctx.org.id, JSON.stringify([...selected.values()])])
    : { rows: [] };
  const snapshots = new Map(
    documents.rows.map((row) => [key(row.room, row.path), row.snapshot]),
  );
  const decoded = new Map<string, Y.Doc | null>();
  const read = (room: string, path: string) => {
    const ref = key(room, path);
    if (decoded.has(ref)) return decoded.get(ref)!;
    const bytes = snapshots.get(ref);
    const doc = new Y.Doc();
    try {
      if (!bytes) throw Error("missing");
      Y.applyUpdate(doc, bytes);
      if (
        doc.store.pendingStructs ||
        doc.store.pendingDs ||
        doc.getSubdocs().size
      )
        throw Error("incomplete");
      decoded.set(ref, doc);
      return doc;
    } catch {
      doc.destroy();
      decoded.set(ref, null);
      return null;
    }
  };
  const items: {
    id: string;
    path: string;
    name: string;
    collection: string;
    excerpt: string;
  }[] = [];
  let last = after;
  try {
    for (const candidate of batch) {
      const ids = candidate.path.split("/");
      let record: ReturnType<typeof activeRecord> = false;
      for (let depth = 0; depth < ids.length; depth += 2) {
        record = activeRecord(
          read(candidate.room_id, ids.slice(0, depth).join("/")),
          ids[depth],
          ids[depth + 1],
          false,
          true,
        );
        if (!record || record.pageId) {
          record = false;
          break;
        }
      }
      if (record) {
        const excerpt = searchPage(
          snapshots.get(key(candidate.room_id, candidate.path)) ?? null,
          query,
        );
        if (excerpt !== undefined)
          items.push({
            id: candidate.room_id,
            path: ids.join("."),
            ...record,
            excerpt,
          });
      }
      last = { room: candidate.room_id, path: candidate.path };
    }
  } finally {
    for (const doc of decoded.values()) doc?.destroy();
  }
  return {
    items,
    ...(last && batch.length < candidates.rows.length
      ? { cursor: encodeCursor(last, scope) }
      : {}),
  };
}
