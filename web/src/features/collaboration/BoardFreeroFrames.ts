import { dissolveFrame } from "./BoardFramesData";
import * as Y from "yjs";
import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import { W, H, editText, colors, type Color, type Card } from "./boardModel";

export function captureLayout(doc: Y.Doc, cards: Card[]) {
  return {
    names: new Map(doc.getMap<string>("frames")),
    cards: new Map(
      cards.map(({ id, x, y, pageId, map, body, color }) => [
        id,
        {
          x,
          y,
          pageId,
          body,
          color,
          frameId: map.get("frameId") as string | undefined,
        },
      ]),
    ),
  };
}
type Layout = ReturnType<typeof captureLayout>;
export type LayoutChange = {
  notes: Map<string, { body?: string; color?: Color; create?: boolean }>;
  cardIds: Map<string, string>;
  dissolve: Set<string>;
  names: Map<string, string>;
  moves: Map<string, { x: number; y: number; frameId?: string }>;
};
export function planLayout(
  doc: Y.Doc,
  base: Layout,
  items: unknown,
  frames: unknown,
  removed: unknown = [],
): LayoutChange | string {
  const invalid =
    "Mantenha os cartões originais, sem excluir, girar ou redimensionar.";
  const stale = "Os cartões ou a moldura mudaram no quadro. Reabra o diagrama.";
  const cards = doc.getMap<Y.Map<unknown>>("cards"),
    titles = doc.getMap<string>("frames");
  if (
    !Array.isArray(items) ||
    items.length < base.cards.size ||
    items.length > 1000 ||
    !Array.isArray(frames) ||
    frames.length > 100
  )
    return invalid;
  if (cards.size + items.length - base.cards.size > 1000)
    return "O quadro comporta até 1.000 cartões.";
  const notes: LayoutChange["notes"] = new Map(),
    cardIds = new Map<string, string>();
  let written = 0;
  const ids = new Map<string, string>(),
    names = new Map<string, string>(),
    moves: LayoutChange["moves"] = new Map();
  const fresh = new Set<string>();
  for (const frame of frames) {
    if (
      !frame ||
      typeof frame.id !== "string" ||
      !frame.id ||
      frame.id.length > 128 ||
      ids.has(frame.id) ||
      typeof frame.title !== "string" ||
      !frame.title.trim() ||
      frame.title.trim().length > 80
    )
      return "Cada moldura precisa de um nome com até 80 caracteres.";
    const title = frame.title.trim();
    if (base.names.has(frame.id)) {
      ids.set(frame.id, frame.id);
      if (frame.title !== base.names.get(frame.id)) {
        if (titles.get(frame.id) !== base.names.get(frame.id)) return stale;
        names.set(frame.id, title);
      }
    } else {
      const id = crypto.randomUUID();
      ids.set(frame.id, id);
      fresh.add(id);
      names.set(id, title);
    }
  }
  if (!Array.isArray(removed) || removed.length > 100) return invalid;
  const dissolve = new Set<string>();
  const members = new Set([...base.cards.values()].map((c) => c.frameId));
  for (const id of removed) {
    if (
      typeof id !== "string" ||
      ids.has(id) ||
      dissolve.has(id) ||
      !base.names.has(id) ||
      !members.has(id)
    )
      return invalid;
    if (titles.get(id) !== base.names.get(id)) return stale;
    if (
      doc.getMap("workshop").get("presenting") === true &&
      doc.getMap("workshop").get("activeFrame") === id
    )
      return "Encerre a apresentação antes de desfazer a moldura ativa.";
    dissolve.add(id);
  }
  if (titles.size + fresh.size - dissolve.size > 100)
    return "O quadro comporta até 100 molduras.";
  const seen = new Set<string>(),
    used = new Set<string>(),
    affected = new Set<string>();
  for (const item of items) {
    const before = base.cards.get(item?.id);
    if (
      !item ||
      typeof item.id !== "string" ||
      !item.id ||
      item.id.length > 128 ||
      seen.has(item.id) ||
      item.w !== W ||
      item.h !== H ||
      item.rotation !== 0
    )
      return invalid;
    seen.add(item.id);
    const { x, y } = item;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      y < 0 ||
      x > MAX_BOARD_X ||
      y > MAX_BOARD_Y
    )
      return "Mantenha os cartões dentro dos limites do quadro.";
    // An unrelated edit must leave a dangling membership untouched.
    const orphan = before?.frameId && !base.names.has(before.frameId);
    const frameId =
      item.frameId == null
        ? orphan
          ? before.frameId
          : undefined
        : ids.get(item.frameId);
    if (item.frameId != null && !frameId) return invalid;
    if (item.note !== undefined) {
      const { body, color } = item.note ?? {};
      if (
        before?.pageId !== undefined ||
        typeof body !== "string" ||
        !colors.includes(color)
      )
        return invalid;
      if (body.length > 1200) return "Cada nota aceita até 1.200 caracteres.";
      const textChanged = !before || body !== before.body;
      const colorChanged = !before || color !== before.color;
      if (textChanged) written += body.length;
      if (written > 150000) return "Aplique as notas em lotes menores.";
      if (!before) {
        if (frameId && !fresh.has(frameId))
          return "Crie a nota fora da moldura existente.";
        const id = crypto.randomUUID();
        notes.set(id, { create: true, body, color });
        cardIds.set(item.id, id);
        moves.set(id, { x, y, frameId });
        if (frameId) used.add(frameId);
        continue;
      }
      if (textChanged || colorChanged) {
        const current = cards.get(item.id);
        if (!current || current.has("pageId")) return stale;
        if (textChanged && current.get("body")?.toString() !== before.body)
          return "O texto da nota mudou no quadro. Reabra o diagrama.";
        if (colorChanged && (current.get("color") ?? "lemon") !== before.color)
          return "A cor da nota mudou no quadro. Reabra o diagrama.";
        notes.set(item.id, {
          ...(textChanged ? { body } : {}),
          ...(colorChanged ? { color } : {}),
        });
      }
    }
    if (!before) return invalid;
    const live = cards.get(item.id);
    if (live && live.get("pageId") === before.pageId)
      cardIds.set(item.id, item.id);
    if (before.frameId !== frameId) {
      const leaving = before.frameId && !dissolve.has(before.frameId);
      const joining = frameId && !fresh.has(frameId);
      if (leaving || joining)
        return "Desfaça a moldura anterior e crie outra com a seleção desejada.";
    }
    if (frameId) used.add(frameId);
    if (before.x === x && before.y === y && before.frameId === frameId)
      continue;
    const current = cards.get(item.id);
    if (
      !current ||
      current.get("pageId") !== before.pageId ||
      current.get("frameId") !== before.frameId ||
      current.get("x") !== before.x ||
      current.get("y") !== before.y
    )
      return stale;
    if (before.frameId && !orphan) affected.add(before.frameId);
    moves.set(item.id, { x, y, frameId });
  }
  for (const id of base.cards.keys()) if (!seen.has(id)) return invalid;
  for (const id of fresh)
    if (!used.has(id)) return "Selecione ao menos um cartão por moldura.";
  // A frame drag must not leave behind a newly arrived or removed member.
  if (affected.size) {
    for (const id of affected) if (!titles.has(id)) return stale;
    for (const [id, card] of cards) {
      const f = card.get("frameId") as string | undefined;
      if (f && affected.has(f) && base.cards.get(id)?.frameId !== f)
        return stale;
    }
    for (const [id, card] of base.cards)
      if (
        card.frameId &&
        affected.has(card.frameId) &&
        cards.get(id)?.get("frameId") !== card.frameId
      )
        return stale;
  }
  return { names, moves, dissolve, notes, cardIds };
}
export function applyLayout(doc: Y.Doc, layout: LayoutChange) {
  const cards = doc.getMap<Y.Map<unknown>>("cards"),
    frames = doc.getMap<string>("frames");
  for (const id of layout.dissolve) dissolveFrame(doc, id);
  for (const [id, name] of layout.names) frames.set(id, name);
  for (const [id, note] of layout.notes) {
    if (note.create) cards.set(id, new Y.Map<unknown>());
    const card = cards.get(id)!;
    if (note.color !== undefined) card.set("color", note.color);
    if (note.body !== undefined) {
      const text = card.get("body");
      if (text instanceof Y.Text) editText(text, note.body);
      else card.set("body", new Y.Text(note.body));
    }
  }
  for (const [id, { x, y, frameId }] of layout.moves) {
    const card = cards.get(id)!;
    if (card.get("x") !== x) card.set("x", x);
    if (card.get("y") !== y) card.set("y", y);
    if (frameId && card.get("frameId") !== frameId)
      card.set("frameId", frameId);
  }
}
