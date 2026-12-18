import { MAX_BOARD_X, MAX_BOARD_Y } from "../../../../packages/contracts/board-bounds";
import * as Y from "yjs";
import { readCards, W, H, WIDTH, HEIGHT, type Point } from "./boardModel";
import { boardFrames } from "./BoardFramesData";
export function agendaQuestions(text: string): string[] {
  return [
    ...new Set(
      text.split(/\r?\n/).flatMap((line) => {
        const match = line.match(/^\s*\d+[.)]\s+(.+\?.*)$/);
        return match ? [match[1].trim()] : [];
      }),
    ),
  ].slice(0, 12);
}
export function agendaPosition(
  doc: Y.Doc,
  count: number,
  near?: string[],
): Point | undefined {
  const columns = Math.min(3, count),
    rows = Math.ceil(count / columns),
    width = (columns - 1) * 264 + W,
    height = (rows - 1) * 174 + H;
  const cards = readCards(doc.getMap<Y.Map<unknown>>("cards"));
  const obstacles = [
    ...cards.map((c) => ({
      ...c,
      width: W,
      height: H,
    })),
    ...Array.from(
      doc
        .getMap<{ x: number; y: number; width: number; height: number }>(
          "shapes",
        )
        .values(),
    ),
    ...boardFrames(doc),
  ];
  const fits = ({ x, y }: Point) =>
    x >= 0 &&
    y >= 0 &&
    x + width <= MAX_BOARD_X + W &&
    y + height <= MAX_BOARD_Y + H &&
    obstacles.every(
      (o) =>
        x + width + 32 <= o.x ||
        o.x + o.width + 32 <= x ||
        y + height + 48 <= o.y ||
        o.y + o.height + 48 <= y,
    );
  if (near?.length) {
    const selected = cards.filter((c) => near.includes(c.id));
    if (selected.length) {
      const xs = selected.map((c) => c.x),
        ys = selected.map((c) => c.y);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2;
      const y = (Math.min(...ys) + Math.max(...ys)) / 2;
      const candidate = [
        { x, y: Math.max(...ys) + H + 48 },
        { x: Math.max(...xs) + W + 32, y },
        { x, y: Math.min(...ys) - height - 48 },
        { x: Math.min(...xs) - width - 32, y },
      ].find(fits);
      if (candidate) return candidate;
    }
  }
  for (let y = 48; y + height <= Math.min(HEIGHT - 32, MAX_BOARD_Y + H); y += 24)
    for (let x = 32; x + width <= Math.min(WIDTH - 32, MAX_BOARD_X + W); x += 24)
      if (fits({ x, y })) return { x, y };
}
// Call within the board's single tracked transaction, only after source revalidation.
export function insertAgenda(
  doc: Y.Doc,
  pageId: string,
  name: string,
  questions: string[],
): string {
  const label = name.trim(),
    notes = questions.map((q) => q.trim());
  if (!label || label.length > 80)
    throw new Error("Use um nome de moldura entre 1 e 80 caracteres.");
  if (
    !notes.length ||
    notes.length > 12 ||
    notes.some((q) => !q.includes("?") || q.length > 1200)
  )
    throw new Error(
      "Revise de 1 a 12 perguntas com até 1.200 caracteres cada.",
    );
  const cards = doc.getMap<Y.Map<unknown>>("cards"),
    frames = doc.getMap<string>("frames");
  if (cards.size + notes.length + 1 > 1000 || frames.size >= 100)
    throw new Error("O quadro atingiu seu limite de cartões ou molduras.");
  const position = agendaPosition(doc, notes.length + 1);
  if (!position)
    throw new Error(
      "Não há uma área livre para esta pauta. Libere espaço e tente novamente.",
    );
  const frameId = crypto.randomUUID();
  frames.set(frameId, label);
  for (const [i, body] of [null, ...notes].entries()) {
    const card = new Y.Map<unknown>();
    card.set("x", position.x + (i % Math.min(3, notes.length + 1)) * 264);
    card.set(
      "y",
      position.y + Math.floor(i / Math.min(3, notes.length + 1)) * 174,
    );
    card.set("frameId", frameId);
    card.set("color", i ? "lemon" : "sky");
    if (body === null) card.set("pageId", pageId);
    else card.set("body", new Y.Text(body));
    cards.set(crypto.randomUUID(), card);
  }
  return frameId;
}
