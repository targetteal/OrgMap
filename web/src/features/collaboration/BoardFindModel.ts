import { normalize } from "./searchText";
import type { Card } from "./boardModel";
import type { Room } from "./model";

export function findCards(
  cards: Card[],
  pages: Pick<Room, "kind" | "id" | "title">[],
  frames: { get: (id: string) => string | undefined },
  query: string,
  hits?: ReadonlyMap<string, string>,
) {
  const titles = new Map(
    pages.filter((r) => r.kind === "page").map((r) => [r.id, r.title]),
  );
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return cards
    .flatMap((card) => {
      const title = card.pageId ? titles.get(card.pageId) : card.body;
      // Never use stored card text as a fallback for an inaccessible page.
      if (card.pageId && title === undefined) return [];
      const id = card.map.get("frameId");
      const frame = typeof id === "string" ? frames.get(id) : undefined;
      const text = normalize(title || "");
      const scope = normalize(frame || "");
      const local = terms.every(
        (term) => text.includes(term) || scope.includes(term),
      );
      const excerpt =
        card.pageId && !local ? hits?.get(card.pageId) : undefined;
      if (!local && !excerpt) return [];
      return [
        {
          card,
          title:
            title?.trim() ||
            (card.pageId ? "Página sem título" : "Nota sem texto"),
          frame,
          excerpt,
          rank: excerpt
            ? 2
            : terms.every((term) => text.includes(term))
              ? 0
              : 1,
        },
      ];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.card.y - b.card.y ||
        a.card.x - b.card.x ||
        a.card.id.localeCompare(b.card.id),
    );
}
