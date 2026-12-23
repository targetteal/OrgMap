import {
  parseRelationAddress,
  relationAddress,
} from "../../../../packages/contracts/collection-property";
import type { CollectionData } from "./CollectionData";
import type { CollectionIndex } from "./CollectionRollup";

export type DirectoryPage = {
  id: string;
  collections: { id: string; data: CollectionData }[];
};
type Response = {
  revision: string;
  pages?: DirectoryPage[];
  deferred?: string[];
};
type Batch = { revision: string; pages: DirectoryPage[] };

// A cache belongs to a single reader, document and set of requested IDs.
// Never retain part of the previous response when a page disappears.
export async function readDirectory(
  ids: string[],
  prior: Map<string, Batch>,
  get: (path: string) => Promise<Response>,
  lookup?: string,
) {
  const next = new Map<string, Batch>();
  async function read(batch: string[]) {
    const key = batch.join(","),
      cached = prior.get(key);
    const answer = await get(
      "/relation-directory?pageIds=" +
        key +
        (lookup ? "&lookup=" + encodeURIComponent(lookup) : "") +
        (cached ? "&revision=" + encodeURIComponent(cached.revision) : ""),
    );
    if (!answer.pages) {
      if (!cached || cached.revision !== answer.revision)
        throw Error("Missing directory");
      next.set(key, cached);
      return;
    }
    const deferred = answer.deferred ?? [];
    if (
      deferred.some((id) => !batch.includes(id)) ||
      answer.pages.some((p) => !batch.includes(p.id))
    )
      throw Error("Unexpected page");
    if (deferred.length >= batch.length) throw Error("Directory too large");
    next.set(key, { revision: answer.revision, pages: answer.pages });
    if (deferred.length) await read(deferred);
  }
  for (let i = 0; i < ids.length; i += 24) await read(ids.slice(i, i + 24));
  return next;
}

export function joinDirectory(
  local: CollectionIndex,
  roomId: string,
  titles: Map<string, string>,
  pages: DirectoryPage[],
) {
  const index = new Map(local);
  for (const page of pages) {
    if (page.id === roomId) {
      for (const { id, data } of page.collections) {
        const current = index.get(id);
        const protectedRows = data.rows.filter(row => row.protectedRoomId);
        if (!current || !protectedRows.length) continue;
        const protectedIds = new Set(protectedRows.map(row => row.id));
        index.set(id, { ...current, rows: [...current.rows.filter(row => !protectedIds.has(row.id)), ...protectedRows] });
      }
      continue;
    }
    if (!titles.has(page.id)) continue;
    for (const { id, data } of page.collections) {
      const key = relationAddress(page.id, id);
      index.set(key, {
        ...data,
        title:
          (titles.get(page.id) || "Sem título") +
          " › " +
          (data.title || "Base de dados sem título"),
        fields: data.fields.map((field) => {
          const { spec } = field;
          if (spec?.kind !== "relation") return field;
          // Only an explicitly addressed edge may cross the page boundary.
          const target = spec.collectionId ?? id;
          const remote = parseRelationAddress(target);
          const collectionId = remote
            ? remote.roomId === roomId
              ? remote.collectionId
              : target
            : relationAddress(page.id, target);
          return { ...field, spec: { ...spec, collectionId } };
        }),
      });
    }
  }
  return index;
}

// A transient summary only combines explicitly selected, unambiguous numeric
// properties present in every visible source. Never persist foreign values.
export function sharedNumbers(
  index: CollectionIndex,
  links: { link: { collectionId: string; rowId: string } }[],
) {
  const sources = new Map<
    string,
    {
      columns: Map<string, string>;
      rows: Map<string, CollectionData["rows"][number]>;
    }
  >();
  for (const { link } of links) {
    if (sources.has(link.collectionId)) continue;
    const data = index.get(link.collectionId);
    if (!data) return [];
    const columns = new Map<string, string>();
    for (const field of data.fields) {
      if (field.spec?.kind !== "number") continue;
      const name = field.label.trim();
      if (name) columns.set(name, columns.has(name) ? "" : field.id);
    }
    sources.set(link.collectionId, {
      columns,
      rows: new Map(data.rows.map((row) => [row.id, row])),
    });
  }
  const first = sources.values().next().value;
  if (!first) return [];
  return [...first.columns.keys()].flatMap((label) => {
    const values: number[] = [];
    for (const { link } of links) {
      const src = sources.get(link.collectionId)!;
      const column = src.columns.get(label);
      const raw = column && src.rows.get(link.rowId)?.cells[column];
      if (!raw?.trim() || !Number.isFinite(+raw)) return [];
      values.push(+raw);
    }
    const total = values.reduce((sum, v) => sum + v, 0);
    if (!Number.isFinite(total)) return [];
    return [{ label, values, total }];
  });
}

export function incomingLinks(
  collections: CollectionIndex,
  target: { collectionId: string; rowId: string },
) {
  const found: {
    link: { collectionId: string; rowId: string };
    title: string;
    property: string;
    name: string;
  }[] = [];
  for (const [id, data] of collections) {
    const seen = new Set<string>();
    for (const f of data.fields) {
      if (
        f.spec?.kind !== "relation" ||
        (f.spec.collectionId ?? id) !== target.collectionId
      )
        continue;
      for (const row of data.rows) {
        if (row.cells[f.id]?.split(",").includes(target.rowId) && !seen.has(row.id)) {
          seen.add(row.id);
          found.push({
            link: { collectionId: id, rowId: row.id },
            title: data.title || "Base de dados sem título",
            property: f.label,
            name: row.name || "Item sem nome",
          });
        }
      }
    }
  }
  return found;
}
