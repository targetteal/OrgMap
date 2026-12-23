import { createHash } from "node:crypto";
import * as Y from "yjs";
import { maxSnapshotBytes } from "../../../packages/contracts/collaboration.js";
import {
  collectionNode,
  collectionLimits,
  collectionStore,
  readCollection,
  uuid,
  type CollectionData,
} from "../../../packages/content/collection-data.js";
import { previewBatchSize } from "../../../packages/content/page-preview.js";
import { fail, id } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { readPageSnapshots } from "./page-snapshots.js";

type Collection = { id: string; data: CollectionData };

// Only live blocks participate: detached maps are retained for undo, not discovery.
export function relationCollections(
  snapshot: Uint8Array | null,
  lookup?: ReadonlySet<string>,
): Collection[] {
  if (!snapshot?.byteLength) return [];
  if (snapshot.byteLength > maxSnapshotBytes) return [];
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    if (
      doc.store.pendingStructs ||
      doc.store.pendingDs ||
      doc.getSubdocs().size
    )
      return [];
    const store = collectionStore(doc);
    const collections: Collection[] = [];
    const seen = new Set<string>();
    let nodes = 0;
    for (const node of doc
      .getXmlFragment("default")
      .createTreeWalker(() => true)) {
      if (++nodes > 10_000) return [];
      if (!(node instanceof Y.XmlElement) || node.nodeName !== collectionNode)
        continue;
      const key = node.getAttribute("id");
      if (typeof key !== "string" || !uuid.test(key) || seen.has(key)) continue;
      seen.add(key);
      const data = readCollection(store.get(key));
      if (!data) continue;
      const existing = data.fields.filter(
        ({ spec, label }) => spec?.kind === "number" || spec?.kind === "relation" || spec?.kind === "rollup" ||
          (!spec && /^respons[aá]vel$/iu.test(label.trim())),
      );
      const allowed = new Set(existing.map(({ id }) => id));
      const fields = lookup
        ? data.fields.filter(field => {
            const scalar = !field.spec || ["checkbox", "date", "url", "email", "phone",
              "select", "multiSelect", "status", "place"].includes(field.spec.kind);
            if (scalar && lookup.has(field.id)) allowed.add(field.id);
            return scalar || allowed.has(field.id);
          })
        : existing;
      collections.push({
        id: key,
        data: {
          title: data.title,
          fields,
          ...(data.statusOptions?.length ? { statusOptions: data.statusOptions } : {}),
          rows: data.rows.map(({ id, name, rank, status, stage, period, cells }) => ({
            id,
            name,
            rank,
            status,
            ...(stage ? { stage } : {}),
            ...(period ? { period } : {}),
            cells: Object.fromEntries(
              Object.entries(cells).filter(([id]) => allowed.has(id)),
            ),
          })),
        },
      });
    }
    return collections;
  } catch {
    return [];
  } finally {
    doc.destroy();
  }
}

export async function relationDirectory(
  ctx: Ctx,
  input: unknown,
  known: unknown,
  lookup: unknown = undefined,
) {
  if (typeof input !== "string") return fail(400, "INVALID_REQUEST");
  const values = input.split(",");
  if (!values.length || values.length > previewBatchSize)
    return fail(400, "INVALID_REQUEST");
  const pageIds = values.map((value) => id(value).toLowerCase());
  if (
    new Set(pageIds).size !== pageIds.length ||
    (known !== undefined &&
      (typeof known !== "string" || !/^[a-f0-9]{64}$/.test(known)))
  )
    return fail(400, "INVALID_REQUEST");
  const lookupFields = typeof lookup === "string" ? lookup.split(",") : undefined;
  if (lookup !== undefined && (!lookupFields ||
      (lookup !== "fields" && (lookupFields.length > collectionLimits.collections * collectionLimits.fields ||
        lookupFields.some(value => !uuid.test(value))))))
    return fail(400, "INVALID_REQUEST");
  const lookupIds = lookupFields && new Set(lookup === "fields" ? [] : lookupFields);
  // This query runs inside the collaboration read scope and its tenant/member RLS.
  const rows = await readPageSnapshots(ctx, pageIds);
  const visible = rows.filter(row => !row.deferred).map(row => row.id);
  const links = visible.length ? (await ctx.c.query<{ source: string; path: string; destination: string }>(
    `SELECT src.id AS source, link.key AS path, target.id AS destination
       FROM collaboration_rooms src CROSS JOIN LATERAL jsonb_each_text(src.protected_rows) link
       JOIN collaboration_rooms target ON target.organization_id=src.organization_id
         AND target.id=link.value::uuid AND NOT target.archived
      WHERE src.organization_id=$1 AND src.id=ANY($2::uuid[])`,
    [ctx.org.id,visible],
  )).rows : [];
  const privateSnapshots = links.length
    ? await readPageSnapshots(ctx, [...new Set(links.map(link => link.destination))]) : [];
  const pieces = new Map(privateSnapshots.map(item => [item.id,item]));
  const hash = createHash("sha256");
  if (lookupIds) hash.update("lookup:" + [...lookupIds].sort().join(",") + ";");

  const deferred = new Set(links.filter(link => pieces.get(link.destination)?.deferred)
    .map(link => link.source));
  for (const row of rows) {
    hash.update(row.id).update(":");
    if (row.deferred || deferred.has(row.id)) {
      hash.update("deferred;");
      deferred.add(row.id);
      continue;
    }
    hash.update(String(row.snapshot?.byteLength ?? 0)).update(":");
    hash.update(row.snapshot ?? "").update(";");
  }
  for (const link of links.sort((a,b) => a.path.localeCompare(b.path))) {
    const piece = pieces.get(link.destination);
    hash.update(link.source).update(link.path).update(link.destination);
    hash.update(piece?.snapshot ?? "");
  }
  const revision = hash.digest("hex");
  // Retry a page if its authorized private input exceeded the snapshot budget.
  // Returning a subtotal would misrepresent the same aggregate to that reader.
  if (known === revision && !deferred.size) return { revision };
  const projected = new Map<string, Collection[]>();
  for (const row of rows) {
    if (deferred.has(row.id)) continue;
    const collections = relationCollections(row.snapshot, lookupIds);
    for (const link of links.filter(item => item.source === row.id)) {
      const [collectionId, rowId] = link.path.split("/");
      const collection = collections.find(item => item.id.toLowerCase() === collectionId);
      const privateSnapshot = pieces.get(link.destination);
      if (!collection || !privateSnapshot || privateSnapshot.deferred) continue;
      const value = relationCollections(privateSnapshot.snapshot, lookupIds)
        .find(item => item.id.toLowerCase() === collectionId)?.data.rows.find(item => item.id.toLowerCase() === rowId);
      if (value && !collection.data.rows.some(item => item.id.toLowerCase() === rowId))
        collection.data.rows.push({ ...value, protectedRoomId: link.destination });
    }
    projected.set(row.id,collections);
  }
  return {
    revision,
    pages: [...projected].map(([id, collections]) => ({ id, collections })),
    deferred: [...deferred],
  };
}
