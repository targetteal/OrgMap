import type { Room } from "./model";

export type Entry = Pick<Room, "id" | "kind" | "title" | "personal"> & {
  hits?: { cardId: string; frame?: string }[];
};
type Links = { sources: Entry[]; after?: string };
type Graph = Links & { center: Entry; outgoing: Entry[]; revision: string };
export type LoadedGraph = Graph & { depth: number };
type Unchanged = { unchanged: true; revision: string };
type Get = <T>(path: string, signal: AbortSignal) => Promise<T>;

// Revalidate the first batch before extending a search. If the frontier
// changed, rebuild to the same depth instead of appending to a stale cursor.
export async function readGraph(
  get: Get,
  id: string,
  signal: AbortSignal,
  previous?: LoadedGraph,
  extend = false,
) {
  const path = "/rooms/" + id + "/backlinks";
  const result = await get<Graph | Unchanged>(
    path + "?connections=1" + (previous ? "&known=" + previous.revision : ""),
    signal,
  );
  signal.throwIfAborted();
  const same = "unchanged" in result;
  if (same && (!previous || previous.revision !== result.revision))
    throw Error("Invalid graph revision");
  if (same && !extend) return previous!;
  const base = same ? previous! : result;
  const depth = (previous?.depth ?? 3) + (extend ? 3 : 0);
  const sources = new Map(base.sources.map((node) => [node.id, node]));
  let cursor = base.after;
  for (let i = same ? previous!.depth : 1; cursor && i < depth; i++) {
    const page = await get<Links>(
      path + "?after=" + encodeURIComponent(cursor),
      signal,
    );
    signal.throwIfAborted();
    for (const node of page.sources) sources.set(node.id, node);
    if (cursor === page.after) throw Error("Repeated graph cursor");
    cursor = page.after;
  }
  return { ...base, sources: [...sources.values()], after: cursor, depth };
}
