import type * as Y from "yjs";

export type BoardVote = { cardId: string; memberId: string };
export type Tally = Map<string, { count: number; mine: boolean }>;

export function tallyVotes(
  votes: Iterable<BoardVote>,
  memberId?: string,
): Tally {
  const byCard = new Map<string, Set<string>>();
  for (const vote of votes) {
    let voters = byCard.get(vote.cardId);
    if (!voters) byCard.set(vote.cardId, (voters = new Set()));
    voters.add(vote.memberId.toLowerCase());
  }
  return new Map(
    Array.from(byCard, ([id, voters]) => [
      id,
      {
        count: voters.size,
        mine: !!memberId && voters.has(memberId.toLowerCase()),
      },
    ]),
  );
}

// Two disconnected tabs may both have added the same choice. Undo it in one gesture.
export function toggleVote(
  votes: Y.Map<BoardVote>,
  cardId: string,
  memberId: string,
) {
  const mine = Array.from(votes).filter(
    ([, v]) =>
      v.cardId === cardId &&
      v.memberId.toLowerCase() === memberId.toLowerCase(),
  );
  if (mine.length) for (const [key] of mine) votes.delete(key);
  else votes.set(crypto.randomUUID(), { cardId, memberId });
}

export function voteRows<T extends { id: string; x: number; y: number }>(
  cards: T[],
  tally: Tally,
  ranked: boolean,
) {
  const rows = cards.map((card) => ({
    card,
    count: tally.get(card.id)?.count ?? 0,
    mine: tally.get(card.id)?.mine ?? false,
  }));
  rows.sort(
    (a, b) =>
      (ranked ? b.count - a.count : 0) ||
      a.card.y - b.card.y ||
      a.card.x - b.card.x ||
      a.card.id.localeCompare(b.card.id),
  );
  return rows;
}

export type VoteReport = {
  area: string;
  label: string;
  items: { id: string; count: number; body: string; pageId?: string }[];
  total: number;
};

// Derive this again under the board lock. Only source references and counts
// belong in a page, never the membership IDs or text from another page.
export function voteReport(doc: Y.Doc, area: string): VoteReport {
  const cards = doc.getMap<Y.Map<unknown>>("cards");
  const tally = tallyVotes(doc.getMap<BoardVote>("votes").values());
  const selected = Array.from(cards).flatMap(([id, card]) => {
    if (!tally.has(id) || (area && card.get("frameId") !== area)) return [];
    return [{ id, x: Number(card.get("x")), y: Number(card.get("y")) }];
  });
  const ranked = voteRows(selected, tally, true);
  return {
    area,
    label: area ? (doc.getMap<string>("frames").get(area) ?? "") : "",
    total: ranked.length,
    items: ranked.slice(0, 12).map(({ card: { id }, count }) => {
      const source = cards.get(id)!;
      const pageId = source.get("pageId");
      return typeof pageId === "string"
        ? { id, count, pageId, body: "" }
        : { id, count, body: String(source.get("body") ?? "") };
    }),
  };
}
