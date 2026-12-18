import type { Layout } from "./LibraryShelves";

type CatalogIds = { has(id: string): boolean };
type Section = Layout["books"][number]["sections"][number];

export function availableOnly(layout: Layout, rooms: CatalogIds): Layout {
  return {
    ...layout,
    books: layout.books.map((book) => ({
      ...book,
      sections: book.sections.map((section) => ({
        ...section,
        links: section.links.filter((link) => rooms.has(link.id)),
      })),
    })),
  };
}

// Keep only inaccessible shortcuts, not the titles of their target rooms.
export function reserveLinks(
  layout: Layout,
  rooms: CatalogIds,
  previous: Layout | null,
): Layout {
  const pending = new Map<string, Section>();
  for (const source of [previous, layout]) {
    for (const book of source?.books ?? [])
      for (const section of book.sections) {
        const links = new Map(
          pending.get(section.id)?.links.map((link) => [link.id, link]),
        );
        for (const link of section.links)
          if (source === previous || !rooms.has(link.id))
            links.set(link.id, link);
        if (links.size)
          pending.set(section.id, {
            id: section.id,
            label: "Atalhos",
            links: [...links.values()],
          });
      }
  }
  return {
    active: "home",
    compact: false,
    books: [{ id: "home", label: "Atalhos", sections: [...pending.values()] }],
  };
}

export function restoreLinks(
  layout: Layout,
  pending: Layout,
  rooms: CatalogIds,
) {
  const restored = structuredClone(layout);
  const sections = new Map(
    restored.books.flatMap((b) => b.sections).map((s) => [s.id, s]),
  );
  const active = restored.books.find((b) => b.id === restored.active)!;
  for (const saved of pending.books[0].sections) {
    if (!saved.links.every((link) => rooms.has(link.id))) return null;
    let target = sections.get(saved.id);
    if (!target) {
      target = { id: saved.id, label: "Atalhos recuperados", links: [] };
      active.sections.push(target);
    }
    for (const link of saved.links)
      if (!target.links.some((other) => other.id === link.id))
        target.links.push(link);
  }
  return restored;
}
