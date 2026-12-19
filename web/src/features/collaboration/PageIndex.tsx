import { useEffect, useRef, useState, useId } from "react";
import type { Editor } from "@tiptap/core";
import { ListTree } from "lucide-react";
import "./PageIndex.css";

type Entry = { pos: number; level: number; title: string };
export function PageIndex({ editor }: { editor: Editor }) {
  const [entries, update] = useState<Entry[]>([]);
  const [active, select] = useState(0);
  const [open, show] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLElement>(null);
  const id = useId();
  const pinned = useRef(false);
  function close() {
    pinned.current = false;
    show(false);
  }
  useEffect(() => {
    let frame = 0;
    function read() {
      if (editor.isDestroyed) return;
      const next: Entry[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading" && node.textContent.trim())
          next.push({
            pos,
            level: node.attrs.level,
            title: node.textContent.trim(),
          });
      });
      update(next);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    }
    read();
    editor.on("update", schedule);
    return () => {
      editor.off("update", schedule);
      cancelAnimationFrame(frame);
    };
  }, [editor]);
  useEffect(() => {
    const scroll = root.current?.closest(".co-scroll");
    if (!scroll || !entries.length) return;
    let frame = 0;
    function mark() {
      if (editor.isDestroyed || !scroll) return;
      const threshold =
        scroll.getBoundingClientRect().top + scroll.clientHeight * 0.28;
      let section = 0;
      for (let i = 0; i < entries.length; i++) {
        const item = editor.view.nodeDOM(entries[i].pos);
        if (!(item instanceof HTMLElement) || !item.getClientRects().length)
          continue;
        if (item.getBoundingClientRect().top > threshold) break;
        section = i;
      }
      select(section);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(mark);
    }
    mark();
    scroll.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      scroll.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [entries, editor]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as HTMLElement)) close();
    };
    const escape = (event:KeyboardEvent) => {
      if (event.key==="Escape") close();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  if (entries.length < 2) return null;
  const offset=Math.max(0,Math.min(active-6,entries.length-12));
  return (
    <nav
      ref={root}
      className="pi-index"
      aria-label="Navegar pelos títulos"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") show(true);
      }}
      onPointerLeave={(e) => {
        if (
          e.pointerType === "mouse" &&
          !pinned.current &&
          !root.current?.contains(document.activeElement)
        )
          close();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-label="Sumário da página"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          pinned.current = !pinned.current;
          show(pinned.current);
        }}
      >
        <ListTree size={17} />
        {entries.slice(offset, offset+12).map((entry, i) => (
          <i
            key={entry.pos}
            style={{ width: Math.max(8, 24 - 4 * entry.level) }}
            data-current={i + offset === active || undefined}
          />
        ))}
      </button>
      {open && (
        <div id={id} className="pi-pop">
          <strong>Nesta página</strong>
          {entries.map(({ title, pos, level }, i) => (
            <button
              key={pos}
              type="button"
              style={{ paddingInlineStart: 10 + (level - 1) * 12 }}
              aria-current={i === active ? "location" : undefined}
              onClick={() => {
                if (
                  editor.isDestroyed ||
                  editor.state.doc.nodeAt(pos)?.type.name !== "heading"
                )
                  return;
                close();
                editor
                  .chain()
                  .focus()
                  .setTextSelection(pos + 1)
                  .run();
                requestAnimationFrame(() => {
                  if (!editor.isDestroyed)
                    (
                      editor.view.nodeDOM(pos) as HTMLElement | null
                    )?.scrollIntoView?.({ block: "center" });
                });
              }}
            >
              {title}
            </button>
          ))}
        </div>
      )}
    </nav>
  );
}
