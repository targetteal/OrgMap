import * as Y from "yjs";
import { readCards, W, H } from "./boardModel";
export function boardFrames(doc: Y.Doc) {
  const frames = doc.getMap<string>("frames"),
    cards = readCards(doc.getMap<Y.Map<unknown>>("cards"));
  return [...frames].flatMap(([id, name]) => {
    if (typeof name !== "string" || !name.trim()) return [];
    const members = cards.filter((c) => c.map.get("frameId") === id);
    if (!members.length) return [];
    const x = Math.min(...members.map((c) => c.x)) - 16,
      y = Math.min(...members.map((c) => c.y)) - 16;
    return [
      {
        id,
        name,
        members,
        x,
        y,
        width: Math.max(...members.map((c) => c.x)) + W + 16 - x,
        height: Math.max(...members.map((c) => c.y)) + H + 16 - y,
      },
    ];
  });
}
export function pruneEmptyFrames(doc: Y.Doc, candidates?: string[]) {
  const cards = doc.getMap<Y.Map<unknown>>("cards"),
    frames = doc.getMap<string>("frames");
  const used = new Set([...cards.values()].map((c) => c.get("frameId")));
  for (const id of candidates ?? frames.keys())
    if (!used.has(id)) frames.delete(id);
}
export function nameFrame(
  doc: Y.Doc,
  ids: string[],
  name: string,
  existing?: string,
) {
  const label = name.trim(),
    frames = doc.getMap<string>("frames"),
    cards = doc.getMap<Y.Map<unknown>>("cards");
  if (!label || label.length > 80)
    return "Use um nome entre 1 e 80 caracteres.";
  const members = ids.filter((id) => cards.has(id));
  if (!members.length) return "Selecione ao menos um cartão.";
  if (existing && !frames.has(existing))
    return "A moldura foi removida. Selecione os cartões novamente.";
  if (!existing && frames.size >= 100)
    return "O quadro atingiu o limite de 100 molduras.";
  const previous = members.flatMap((member) => {
    const frameId = cards.get(member)?.get("frameId");
    return typeof frameId === "string" ? [frameId] : [];
  });
  const id = existing ?? crypto.randomUUID();
  frames.set(id, label);
  if (!existing)
    for (const member of members) cards.get(member)!.set("frameId", id);
  pruneEmptyFrames(doc, previous);
  return undefined;
}
export function dissolveFrame(doc: Y.Doc, id: string) {
  for (const card of doc.getMap<Y.Map<unknown>>("cards").values())
    if (card.get("frameId") === id) card.delete("frameId");
  doc.getMap("frames").delete(id);
}
export type BoardFrame = ReturnType<typeof boardFrames>[number];
export function selectedFrame(
  doc: Y.Doc,
  ids: string[],
): BoardFrame | undefined {
  return boardFrames(doc).find(
    (f) =>
      ids.length > 0 && ids.every((id) => f.members.some((c) => c.id === id)),
  );
}
