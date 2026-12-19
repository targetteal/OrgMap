import { useRef, useState, type DragEvent } from "react";
import { dropShelf, type DropPosition } from "./LibraryTree";
import type { Layout } from "./LibraryShelves";

type Shelf = Layout["books"][number]["sections"][number];
const mime = "application/x-orgmap-shelf";
type Target = { id: string; position: DropPosition };

export function useShelfDrag(
  sections: Shelf[],
  replace: (sections: Shelf[]) => void,
  link: (s: Shelf, urls: string) => void,
) {
  const gesture = useRef<{
    source: Shelf;
    token: string;
    sections: Shelf[];
  } | null>(null);
  const [over, show] = useState<Target | null>(null);
  function finish() {
    gesture.current = null;
    show(null);
  }
  function candidate(e: DragEvent<HTMLButtonElement>, target: Shelf) {
    const current = gesture.current;
    if (
      !current ||
      current.sections !== sections ||
      !e.dataTransfer.types.includes(mime)
    )
      return;
    const box = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - box.top) / box.height;
    const position: DropPosition =
      y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
    const next = dropShelf(sections, current.source, target, position);
    if (next === sections) return;
    return { position, next };
  }
  return (s: Shelf) => ({
    draggable: true,
    "data-drop": over?.id === s.id ? over.position : undefined,
    onDragStart(e: DragEvent<HTMLButtonElement>) {
      e.stopPropagation();
      const token = crypto.randomUUID();
      gesture.current = { source: s, token, sections };
      e.dataTransfer.clearData();
      e.dataTransfer.setData(mime, token);
      e.dataTransfer.effectAllowed = "move";
    },
    onDragOver(e: DragEvent<HTMLButtonElement>) {
      if (e.dataTransfer.types.includes("text/uri-list")) {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "link";
        if (over?.id !== s.id || over.position !== "inside")
          show({ id: s.id, position: "inside" });
        return;
      }
      const result = candidate(e, s);
      if (!result) {
        if (over) show(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (over?.id !== s.id || over.position !== result.position)
        show({ id: s.id, position: result.position });
    },
    onDragLeave(e: DragEvent<HTMLButtonElement>) {
      if (
        over?.id === s.id &&
        !(
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        )
      )
        show(null);
    },
    onDrop(e: DragEvent<HTMLButtonElement>) {
      if (e.dataTransfer.types.includes("text/uri-list")) {
        e.preventDefault();
        e.stopPropagation();
        link(s, e.dataTransfer.getData("text/uri-list"));
        finish();
        return;
      }
      const next = candidate(e, s)?.next;
      if (next && e.dataTransfer.getData(mime) === gesture.current?.token) {
        e.preventDefault();
        e.stopPropagation();
        replace(next);
      }
      finish();
    },
    onDragEnd: finish,
  });
}
