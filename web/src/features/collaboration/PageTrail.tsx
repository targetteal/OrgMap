import type { ReactNode } from "react";
import type { Room } from "./model";
import { Fragment } from "react";
import { ChevronDown } from "lucide-react";

export function pageAncestors(room: Room, rooms: Room[]) {
  const pages = new Map(
    rooms.filter((p) => p.kind === "page").map((p) => [p.id, p]),
  );
  const trail: Room[] = [];
  pages.delete(room.id);
  let parent = room.parentId;
  while (parent) {
    const page = pages.get(parent);
    if (!page) break;
    trail.push(page);
    pages.delete(parent);
    parent = page.parentId;
  }
  return trail.reverse();
}

export function PageTrail({
  room,
  rooms,
  open,
  home,
  children,
}: {
  room: Room;
  rooms: Room[];
  open: (id: string) => void;
  home: () => void;
  children: ReactNode;
}) {
  const steps = [
    { id: "", title: "Biblioteca" },
    ...pageAncestors(room, rooms),
  ];
  const button = (p: (typeof steps)[number]) => (
    <button
      key={p.id}
      title={p.title}
      aria-label={
        p.id ? "Abrir página superior · " + p.title : "Abrir biblioteca"
      }
      onClick={(e) => {
        e.currentTarget.closest("details")?.removeAttribute("open");
        p.id ? open(p.id) : home();
      }}
    >
      {p.title}
    </button>
  );
  return (
    <nav aria-label="Caminho da página" className="page-trail">
      <details
        data-long={steps.length > 3 || undefined}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget))
            e.currentTarget.open = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.currentTarget.open = false;
            e.currentTarget.querySelector("summary")?.focus();
          }
        }}
      >
        <summary aria-label="Mostrar caminho completo">
          <ChevronDown size={16} />
        </summary>
        <div>{steps.map(button)}</div>
      </details>
      {steps.slice(steps.length > 3 ? -2 : 0).map((p) => (
        <Fragment key={p.id}>
          {button(p)}
          <span aria-hidden>/</span>
        </Fragment>
      ))}
      {children}
    </nav>
  );
}
