type Target = {
  id: string;
  title: string;
  kind: string;
  parentId?: string | null;
};
const aliases: Record<string, string> = {
  pagina: "page",
  paginas: "page",
  quadro: "board",
  quadros: "board",
  canal: "channel",
  canais: "channel",
  papel: "role",
  papeis: "role",
  role: "role",
  circulo: "circle",
  circulos: "circle",
  restricao: "restriction",
  restricoes: "restriction",
  politica: "restriction",
  politicas: "restriction",
  acordo: "restriction",
  acordos: "restriction",
};
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
const kinds = new Set(Object.values(aliases));

// Only walk the caller's readable catalog. An absent ancestor ends the path.
export function lookupObjects(
  query: string,
  targets: readonly Target[],
  parentId?: string,
) {
  const visible = targets.filter((t) => kinds.has(t.kind));
  const rooms = new Map(
    visible
      .filter((t) => ["page", "channel", "board"].includes(t.kind))
      .map((t) => [t.id, t]),
  );
  if (parentId && !rooms.has(parentId)) return [];
  const parents = new Set([...rooms.values()].map((t) => t.parentId));
  const input = fold(query);
  const [first, ...rest] = input.split(/\s+/);
  const kind = Object.hasOwn(aliases, first) ? aliases[first] : undefined;
  const segments = (kind ? rest.join(" ") : input).split("/").map(fold);
  const leaf = segments.pop()!;
  return visible
    .flatMap((t) => {
      if (kind && kind !== t.kind) return [];
      if (parentId && t.parentId !== parentId) return [];
      const path: string[] = [];
      const seen = new Set([t.id]);
      let parent = t.parentId;
      while (parent && !seen.has(parent) && path.length < 3) {
        seen.add(parent);
        const ancestor = rooms.get(parent);
        if (!ancestor) break;
        path.unshift(ancestor.title);
        parent = ancestor.parentId;
      }
      const title = fold(t.title);
      if (
        !title.includes(leaf) ||
        segments.length > path.length ||
        segments.some(
          (part, i) =>
            !fold(path[path.length - segments.length + i]).includes(part),
        )
      )
        return [];
      return [
        {
          target: t,
          hasChildren: rooms.get(t.id) === t && parents.has(t.id),
          path,
          score: title === leaf ? 0 : title.startsWith(leaf) ? 1 : 2,
        },
      ];
    })
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.target.title.localeCompare(b.target.title, "pt-BR"),
    )
    .slice(0, 24);
}
