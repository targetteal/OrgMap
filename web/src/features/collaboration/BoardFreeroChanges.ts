import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import {
  WIDTH,
  HEIGHT,
  colors,
  palette,
  type Connection,
  type Shape,
} from "./boardModel";

const boundsError = "Mantenha as formas dentro dos limites do quadro.";
export function validBox(x: number, y: number, width: number, height: number) {
  return (
    [x, y, width, height].every(Number.isFinite) &&
    x >= 0 &&
    y >= 0 &&
    x <= MAX_BOARD_X &&
    y <= MAX_BOARD_Y &&
    width >= 1 &&
    height >= 1 &&
    width <= 2400 &&
    x + width <= WIDTH &&
    y + height <= HEIGHT
  );
}
// Freero works on an isolated draft. Only allow the four geometry fields of
// pre-existing shapes through and reject the whole operation on conflict.
export function planGeometry(
  original: ReadonlyMap<string, Shape>,
  read: (id: string) => Shape | undefined,
  input: unknown,
) {
  const invalid =
    "Não foi possível aplicar. Mantenha as formas originais sem girar nem excluir.";
  const conflict =
    "Uma forma mudou no quadro. Reabra a prévia para ajustar a versão atual.";
  const changes = new Map<string, Shape>();
  if (!Array.isArray(input) || input.length !== original.size) return invalid;
  const seen = new Set<string>();
  for (const row of input) {
    if (!row || typeof row.id !== "string" || seen.has(row.id)) return invalid;
    const source = original.get(row.id);
    if (
      !source ||
      !["rect", "ellipse"].includes(source.kind) ||
      row.kind !== source.kind ||
      row.rotation !== 0
    )
      return invalid;
    seen.add(row.id);
    const { x, y, w: width, h: height } = row;
    if (!validBox(x, y, width, height)) return boundsError;
    if (
      source.x === x &&
      source.y === y &&
      source.width === width &&
      source.height === height
    )
      continue;
    const current = read(row.id);
    if (
      !current ||
      current.kind !== source.kind ||
      current.x !== source.x ||
      current.y !== source.y ||
      current.width !== source.width ||
      current.height !== source.height
    )
      return conflict;
    changes.set(row.id, { ...current, x, y, width, height });
  }
  return changes;
}

export type DiagramChanges = {
  erased?: Set<string>;
  shapes: Map<string, Shape>;
  edges: Map<string, Connection>;
};
type ReadMap<T> = Pick<ReadonlyMap<string, T>, "get" | "size" | "values">;

// Temporary editor IDs never become document keys. Resolve both ends only
// after all new shapes have been validated and assigned persistent IDs.
export function planDiagram(
  original: ReadonlyMap<string, Shape>,
  shapes: ReadMap<Shape>,
  edges: ReadMap<Connection>,
  input: unknown,
  links: unknown,
  allocate: () => string = () => crypto.randomUUID(),
  cards: ReadonlyMap<string, string> = new Map(),
): DiagramChanges | string {
  const invalid = "O rascunho contém formas ou conexões incompatíveis.";
  if (
    !Array.isArray(input) ||
    !Array.isArray(links) ||
    input.length > 1000 ||
    links.length > 2000
  )
    return invalid;
  const ids = new Map(cards);
  const cardKeys = new Set(cards.values());
  const additions = new Map<string, Shape>();
  const existing = [];
  for (const item of input) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !item.id ||
      ids.has(item.id) ||
      item.id.length > 128
    )
      return invalid;
    const color = colors.find((c) => palette[c] === item.fill);
    if (!color) return "Escolha uma das cores da paleta do quadro.";
    const before = original.get(item.id);
    if (before) {
      ids.set(item.id, item.id);
      existing.push(item);
      continue;
    }
    if (
      (item.kind !== "ellipse" && item.kind !== "rect") ||
      item.rotation !== 0
    )
      return invalid;
    const { x, y, w: width, h: height } = item;
    if (!validBox(x, y, width, height)) return boundsError;
    const id = allocate();
    ids.set(item.id, id);
    additions.set(id, { kind: item.kind, x, y, width, height, color });
  }
  if (additions.size + shapes.size > 1000 || edges.size + links.length > 2000)
    return "O quadro comporta até 1.000 formas e 2.000 conexões.";
  const updates = planGeometry(original, (id) => shapes.get(id), existing);
  if (typeof updates === "string") return updates;
  for (const item of existing) {
    const before = original.get(item.id)!;
    const color = colors.find((c) => palette[c] === item.fill)!;
    if (before.color === color) continue;
    const current = updates.get(item.id) ?? shapes.get(item.id);
    if (
      !current ||
      current.kind !== before.kind ||
      current.color !== before.color
    )
      return "A cor mudou no quadro. Reabra a prévia.";
    updates.set(item.id, { ...current, color });
  }
  for (const [id, shape] of additions) updates.set(id, shape);
  const pairs = new Set(
    Array.from(edges.values(), (edge) => JSON.stringify([edge.from, edge.to])),
  );
  const connections = new Map<string, Connection>();
  for (const link of links) {
    const from = ids.get(link?.from),
      to = ids.get(link?.to);
    if (!from || !to || from === to) return "Conecte duas formas diferentes.";
    for (const id of [from, to]) {
      if (
        !cardKeys.has(id) &&
        !additions.has(id) &&
        shapes.get(id)?.kind !== original.get(id)?.kind
      )
        return "Uma ponta mudou no quadro. Reabra a prévia.";
    }
    const key = JSON.stringify([from, to]);
    if (pairs.has(key)) return "Essa conexão já existe.";
    pairs.add(key);
    connections.set(allocate(), { from, to });
  }
  return { shapes: updates, edges: connections };
}
