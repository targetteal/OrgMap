import { colors, palette, type Shape, type Connection } from "./boardModel";
import { validBox } from "./BoardFreeroChanges";

export type InkChanges = { writes: Map<string, Shape>; removed: Set<string> };
export function planInk(
  original: ReadonlyMap<string, Shape>,
  live: Pick<ReadonlyMap<string, Shape>, "get" | "size">,
  edges: Iterable<Connection>,
  input: unknown,
  extraShapes: number,
  erased: unknown,
): InkChanges | string {
  const invalid = "Traço incompatível. Mantenha a caneta em 4 px, sem rotação.";
  const stale = "Um traço mudou no quadro. Reabra o diagrama.";
  if (
    !Array.isArray(input) ||
    input.length > 1000 ||
    !Array.isArray(erased) ||
    erased.length > 1000
  )
    return invalid;
  const removed = new Set(original.keys()),
    seen = new Set<string>(),
    writes = new Map<string, Shape>();
  let added = 0,
    pointCount = 0;
  for (const row of input) {
    if (
      !row ||
      typeof row.id !== "string" ||
      !row.id ||
      row.id.length > 128 ||
      seen.has(row.id)
    )
      return invalid;
    seen.add(row.id);
    const {
      id,
      x,
      y,
      w: width,
      h: height,
      baseW,
      baseH,
      points,
      rotation,
      stroke,
      strokeWidth,
      highlighter,
    } = row;
    const color = colors.find((c) => palette[c] === stroke);
    if (
      !color ||
      rotation !== 0 ||
      strokeWidth !== 4 ||
      highlighter !== false ||
      !Number.isFinite(baseW) ||
      !Number.isFinite(baseH) ||
      baseW <= 0 ||
      baseH <= 0
    )
      return invalid;
    if (!validBox(x, y, width, height))
      return "Mantenha os traços dentro dos limites do quadro.";
    if (
      !Array.isArray(points) ||
      !points.length ||
      points.length % 3 ||
      points.length > 6000
    )
      return "Cada traço pode ter até 2.000 pontos.";
    const before = original.get(id);
    removed.delete(id);
    const path: [number, number][] = [];
    for (let i = 0; i < points.length; i += 3) {
      const px = points[i],
        py = points[i + 1],
        pressure = points[i + 2];
      if (
        !Number.isFinite(px) ||
        !Number.isFinite(py) ||
        !Number.isFinite(pressure) ||
        px < 0 ||
        px > baseW ||
        py < 0 ||
        py > baseH ||
        pressure < 0 ||
        pressure > 1
      )
        return invalid;
      if (
        before &&
        (before.points?.[i / 3]?.[0] !== px ||
          before.points?.[i / 3]?.[1] !== py)
      )
        return invalid;
      path.push([
        width === baseW ? px : (px / baseW) * width,
        height === baseH ? py : (py / baseH) * height,
      ]);
    }
    if (before) {
      if (
        before.points?.length !== path.length ||
        before.width !== baseW ||
        before.height !== baseH
      )
        return invalid;
      if (
        before.x === x &&
        before.y === y &&
        before.width === width &&
        before.height === height &&
        before.color === color
      )
        continue;
      if (live.get(id) !== before) return stale;
    } else added++;
    pointCount += path.length;
    if (pointCount > 25000) return "Aplique o desenho em partes menores.";
    // A tap is a dot. SVG polyline needs a segment for a round cap.
    if (path.length === 1) path.push([...path[0]]);
    writes.set(before ? id : crypto.randomUUID(), {
      kind: "stroke",
      x,
      y,
      width,
      height,
      color,
      points: path,
    });
  }
  if (
    erased.length !== removed.size ||
    new Set(erased).size !== removed.size ||
    erased.some((id) => !removed.has(id))
  )
    return "Use a borracha para remover traços existentes.";
  for (const id of removed) if (live.get(id) !== original.get(id)) return stale;
  if (removed.size)
    for (const edge of edges)
      if (removed.has(edge.from) || removed.has(edge.to))
        return "Desconecte o traço antes de apagá-lo.";
  if (live.size + extraShapes + added - removed.size > 1000)
    return "O quadro comporta até 1.000 formas.";
  return { writes, removed };
}
