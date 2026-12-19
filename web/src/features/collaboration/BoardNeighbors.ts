import * as Y from "yjs";
import { readCards, readConnections, type Connection } from "./boardModel";

export type Visit = { pageId: string; cardId?: string };
export type Neighbor = {
  cardId: string;
  pageId?: string;
  title: string;
  frame?: string;
  incoming: boolean;
  outgoing: boolean;
};
export function neighbors(
  doc: Y.Doc,
  visit: Visit,
  pages: { id: string; title: string; kind: string }[],
) {
  const cards = readCards(doc.getMap<Y.Map<unknown>>("cards"));
  const byId = new Map(cards.map((c) => [c.id, c]));
  // Without a specific occurrence (e.g. an inline reference), include every copy.
  const origins = new Set(
    cards
      .filter(
        (c) =>
          c.pageId === visit.pageId && (!visit.cardId || visit.cardId === c.id),
      )
      .map((c) => c.id),
  );
  const titles = new Map(
    pages.filter((p) => p.kind === "page").map((p) => [p.id, p.title]),
  );
  const frames = doc.getMap<string>("frames");
  const items = new Map<string, Neighbor>();
  for (const line of readConnections(doc.getMap<Connection>("edges"), cards)) {
    const outgoing = origins.has(line.from);
    if (!outgoing && !origins.has(line.to)) continue;
    const cardId = outgoing ? line.to : line.from;
    const card = byId.get(cardId);
    if (!card || origins.has(cardId)) continue;
    const title = card.pageId
      ? titles.get(card.pageId)
      : card.body.trim() || "Nota sem texto";
    if (!title) continue;
    const old = items.get(cardId);
    const frame = card.map.get("frameId");
    items.set(cardId, {
      frame: typeof frame === "string" ? frames.get(frame) : undefined,
      cardId,
      pageId: card.pageId,
      title,
      incoming: !outgoing || !!old?.incoming,
      outgoing: outgoing || !!old?.outgoing,
    });
  }
  return [...items.values()].sort(
    (a, b) =>
      Number(b.outgoing) - Number(a.outgoing) ||
      a.title.localeCompare(b.title, "pt-BR") ||
      a.cardId.localeCompare(b.cardId),
  );
}
