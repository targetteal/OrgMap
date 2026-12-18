import type { Layout } from "./LibraryShelves";
type Shelf = Layout["books"][number]["sections"][number];

// Keep the flat wire format so older shelves retain their original order.
export function shelfTree(sections: Shelf[]) {
  const children = new Map<string, Shelf[]>();
  for (const s of sections) {
    const parent = s.parentId ?? "";
    const siblings = children.get(parent) ?? [];
    siblings.push(s);
    children.set(parent, siblings);
  }
  type Row = {
    s: Shelf;
    depth: number;
    hidden: boolean;
    path: string;
    end: number;
    siblings: Shelf[];
    index: number;
  };
  const rows: Row[] = [];
  const seen = new Set<string>();
  function visit(parent: string, depth: number, hidden: boolean, path: string) {
    const siblings = children.get(parent) ?? [];
    siblings.forEach((s, index) => {
      if (seen.has(s.id)) return;
      seen.add(s.id);
      const row = {
        s,
        depth,
        hidden,
        path: path + s.label,
        end: 0,
        siblings,
        index,
      };
      rows.push(row);
      visit(s.id, depth + 1, hidden || !!s.folded, row.path + " / ");
      row.end = rows.length;
    });
  }
  visit("", 0, false, "");
  return rows;
}

export function removeShelf(sections: Shelf[], target: Shelf) {
  return sections
    .filter((s) => s !== target)
    .map((s) =>
      s.parentId === target.id ? { ...s, parentId: target.parentId } : s,
    );
}
export function placeShelf(
  sections: Shelf[],
  target: Shelf,
  parentId?: string,
) {
  if (parentId === target.parentId) return sections;
  const next = sections.map((s) =>
    s === target
      ? { ...s, parentId }
      : s.id === parentId
        ? { ...s, folded: false }
        : s,
  );
  return shelfTree(next).length === sections.length ? next : sections;
}

export type DropPosition = "before" | "inside" | "after";
export function dropShelf(
  sections: Shelf[],
  source: Shelf,
  target: Shelf,
  position: DropPosition,
) {
  if (
    source === target ||
    !sections.includes(source) ||
    !sections.includes(target)
  )
    return sections;
  const parentId = position === "inside" ? target.id : target.parentId;
  const rest = sections.filter((s) => s !== source);
  const at =
    position === "inside"
      ? rest.length
      : rest.indexOf(target) + (position === "after" ? 1 : 0);
  const next = rest.map((s) =>
    s.id === parentId && s.folded ? { ...s, folded: false } : s,
  );
  next.splice(at, 0, { ...source, parentId });
  if (shelfTree(next).length !== sections.length) return sections;
  if (
    source.parentId === parentId &&
    next.every(
      (s, i) => s.id === sections[i].id && s.folded === sections[i].folded,
    )
  )
    return sections;
  return next;
}

export function keyboardShelf(sections: Shelf[], source: Shelf, key: string) {
  const row = shelfTree(sections).find((item) => item.s === source);
  if (!row) return sections;
  const { siblings, index } = row;
  const target =
    key === "ArrowLeft"
      ? sections.find((s) => s.id === source.parentId)
      : siblings[index + (key === "ArrowDown" ? 1 : -1)];
  if (!target) return sections;
  if (key === "ArrowRight")
    return dropShelf(sections, source, target, "inside");
  if (key === "ArrowUp") return dropShelf(sections, source, target, "before");
  if (key === "ArrowLeft" || key === "ArrowDown")
    return dropShelf(sections, source, target, "after");
  return sections;
}
