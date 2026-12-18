import { normalize } from "./searchText";
export type FindItem = {
  id: string;
  type: "text" | "sticky" | "frame" | "page" | "shape" | "connector" | "image";
  title: string;
  x: number;
  y: number;
  frameId?: string;
  from?: string;
  to?: string;
};
export type FindPage = {
  id: string;
  title: string;
  index: number;
  total?: number;
};
type PageSlot = { id: string; pageId?: string };
// Labels describe occurrences of one page. The card ID, never the visible
// ordinal, identifies the target when entries disappear or move.
export function pageOrdinals(
  placements: readonly PageSlot[],
  current: ReadonlyMap<string, string | undefined>,
) {
  const counts = new Map<string, number>();
  const indices = new Map<string, number>();
  for (const { id, pageId } of placements) {
    if (!pageId || current.get(id) !== pageId || indices.has(id)) continue;
    const index = (counts.get(pageId) ?? 0) + 1;
    indices.set(id, index);
    counts.set(pageId, index);
  }
  return { counts, indices };
}

export function readFindItems(
  data: unknown,
  limit: 2100 | 10000 = 2100,
): FindItem[] {
  if (!Array.isArray(data) || data.length > limit) return [];
  const result: FindItem[] = [],
    seen = new Set<string>();
  for (const row of data) {
    if (
      !row ||
      typeof row.id !== "string" ||
      row.id.length > 128 ||
      seen.has(row.id) ||
      ![
        "text",
        "sticky",
        "frame",
        "page",
        "shape",
        "connector",
        "image",
      ].includes(row.type) ||
      typeof row.title !== "string" ||
      !Number.isFinite(row.x) ||
      !Number.isFinite(row.y)
    )
      continue;
    seen.add(row.id);
    result.push({
      id: row.id,
      type: row.type,
      title: row.type === "page" ? "" : row.title.slice(0, 1200),
      x: row.x,
      y: row.y,
      ...(row.type === "connector" &&
      typeof row.from === "string" &&
      row.from.length <= 128 &&
      typeof row.to === "string" &&
      row.to.length <= 128
        ? { from: row.from, to: row.to }
        : {}),
      frameId: typeof row.frameId === "string" ? row.frameId : undefined,
    });
  }
  return result;
}
export function searchDiagram(
  items: FindItem[],
  allowed: ReadonlyMap<string, FindPage>,
  raw: string,
  hits?: ReadonlyMap<string, string>,
  neighbors?: ReadonlySet<string>,
) {
  const frames = new Map(
    items.filter((i) => i.type === "frame").map((i) => [i.id, i.title]),
  );
  const terms = normalize(raw).split(/\s+/).filter(Boolean);
  return items
    .flatMap((item) => {
      if (neighbors && !neighbors.has(item.id)) return [];
      if (
        !item.title.trim() &&
        (item.type === "connector" ||
          (!neighbors && item.type !== "frame" && item.type !== "page"))
      )
        return [];
      const page = item.type === "page" ? allowed.get(item.id) : undefined;
      if (item.type === "page" && !page) return [];
      const title = page?.title ?? item.title;
      const frame = item.frameId ? frames.get(item.frameId) : undefined;
      const name = normalize(title),
        scope = normalize(frame ?? "");
      const rank = terms.every((t) => name.includes(t))
        ? 0
        : terms.every((t) => name.includes(t) || scope.includes(t))
          ? 1
          : 2;
      const excerpt = rank === 2 && page ? hits?.get(page.id) : undefined;
      if (rank === 2 && !excerpt) return [];
      return [
        {
          ...item,
          title: title.trim() || "Sem título",
          frame,
          page,
          rank,
          excerpt,
        },
      ];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank || a.y - b.y || a.x - b.x || a.id.localeCompare(b.id),
    );
}

// The drawing knows only slot IDs. Recheck both ends against current
// page access before exposing even the number of neighboring objects.
export function diagramLinks(
  items: FindItem[],
  allowed: ReadonlyMap<string, FindPage>,
) {
  const visible = new Map(
    items
      .filter(
        (i) =>
          i.type !== "connector" && (i.type !== "page" || allowed.has(i.id)),
      )
      .map((i) => [i.id, i]),
  );
  const links = new Map<string, Set<string>>();
  for (const { type, from, to } of items) {
    if (
      type !== "connector" ||
      !from ||
      !to ||
      from === to ||
      !visible.has(from) ||
      !visible.has(to)
    )
      continue;
    for (const [a, b] of [
      [from, to],
      [to, from],
    ]) {
      const set = links.get(a) ?? new Set<string>();
      set.add(b);
      links.set(a, set);
    }
  }
  return { visible, links };
}

// Frame names may repeat. A removed frame or revoked page cannot leave a
// stale entry (or even a count) in the reading list.
export function frameCards(visible: ReadonlyMap<string, FindItem>, id: string) {
  const cards = new Set<string>();
  if (visible.get(id)?.type !== "frame") return cards;
  for (const item of visible.values()) {
    if (item.frameId === id && (item.type === "sticky" || item.type === "page"))
      cards.add(item.id);
  }
  return cards;
}
