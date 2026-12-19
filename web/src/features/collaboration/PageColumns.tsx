import { Node, type Editor, type Range } from "@tiptap/core";
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  columnShares,
  moveDivider,
  readShares,
} from "../../../../packages/contracts/page-columns";
import { ArrowLeft, ArrowRight, GripVertical } from "lucide-react";
import { activeColumnBlock, moveToColumn } from "./PageColumnMove";
import "./PageColumns.css";

export function addColumns(editor: Editor, range: Range, count: number) {
  const pos = editor.state.doc.resolve(range.from);
  if (
    pos.depth !== 1 ||
    range.from !== pos.start() ||
    pos.parent.type.name !== "paragraph" ||
    range.to !== pos.end()
  )
    return false;
  const columns = Array.from({ length: count }, () => ({
    type: "pageColumn",
    content: [{ type: "paragraph" }],
  }));
  return editor
    .chain()
    .focus()
    .insertContentAt({ from: pos.before(), to: pos.after() }, [
      { type: "pageColumns", content: columns },
      { type: "paragraph" },
    ])
    .setTextSelection(pos.before() + 3)
    .run();
}
function Grid({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const [parallel, setParallel] = useState(false);
  const [active, select] = useState<number>();
  const [drop, highlight] = useState<number>();
  const [announcement, announce] = useState("");
  const moving = useRef<typeof editor.state | undefined>(undefined);
  useEffect(() => {
    function sync() {
      const block = activeColumnBlock(editor.state);
      select(block && block.grid === getPos() ? block.column : undefined);
    }
    sync();
    editor.on("transaction", sync);
    return () => {
      editor.off("transaction", sync);
    };
  }, [editor, getPos]);
  function move(target: number) {
    const block = activeColumnBlock(editor.state);
    if (block && block.grid === getPos() && moveToColumn(editor, target))
      announce("Bloco movido para a coluna " + (target + 1));
  }
  function destination(e: React.PointerEvent<HTMLButtonElement>) {
    const inner = e.currentTarget
      .closest(".page-grid")
      ?.querySelector(".pc-inner");
    if (!inner) return;
    const boxes = Array.from(
      inner.querySelectorAll("[data-page-column]"),
    ).filter((el) => el.closest(".pc-inner") === inner);
    const index = boxes.findIndex((el) => {
      const rect = el.getBoundingClientRect();
      return (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      );
    });
    if (index >= 0 && index !== active) return index;
  }
  const count = node.childCount;
  const saved = readShares(node.attrs.widths, count) ?? columnShares(count);
  const drag = useRef<{
    start: number;
    initial: number[];
    width: number;
    next: number[];
  } | null>(null);
  const [preview, show] = useState<number[]>();
  const parts = preview ?? saved;
  function save(values: number[]) {
    if (readShares(values.join(","), count))
      updateAttributes({ widths: values.join(",") });
  }
  return (
    <NodeViewWrapper className="page-grid" data-parallel={parallel || undefined}>
      <button className="pc-layout" type="button" contentEditable={false}
        aria-pressed={parallel} onClick={() => setParallel(!parallel)}>
        {parallel ? "Empilhar colunas" : "Ver lado a lado"}
      </button>
      <div
        className="pc-tools"
        contentEditable={false}
        role="group"
        aria-label="Mover bloco entre colunas"
        onMouseDown={(e) => e.preventDefault()}
      >
        {active !== undefined && (
          <>
            <button
              type="button"
              disabled={active === 0}
              aria-label="Mover bloco para a coluna anterior"
              onClick={() => move(active - 1)}
            >
              <ArrowLeft size={16} />
            </button>
            <button
              type="button"
              className="pc-drag"
              tabIndex={-1}
              title="Arraste o bloco para outra coluna ou use Alt + Shift + seta"
              aria-label="Arrastar bloco entre colunas"
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button) return;
                e.preventDefault();
                e.stopPropagation();
                moving.current = editor.state;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (moving.current) highlight(destination(e));
              }}
              onPointerUp={(e) => {
                const target = destination(e);
                const prior = moving.current;
                if (
                  prior &&
                  target !== undefined &&
                  prior.doc === editor.state.doc &&
                  prior.selection.eq(editor.state.selection)
                )
                  move(target);
                highlight(undefined);
                moving.current = undefined;
              }}
              onLostPointerCapture={() => {
                highlight(undefined);
                moving.current = undefined;
              }}
            >
              <GripVertical size={15} />
              Coluna {active + 1}
            </button>
            <button
              type="button"
              disabled={active === count - 1}
              aria-label="Mover bloco para a próxima coluna"
              onClick={() => move(active + 1)}
            >
              <ArrowRight size={16} />
            </button>
          </>
        )}
        <span role="status" className="pg-announce">
          {announcement}
        </span>
      </div>
      <div
        className="pc-inner"
        style={
          {
            "--pc-widths": parts.map((n) => n + "fr").join(" "),
            "--pc-min": Math.max(1, count * 120) + "px",
          } as CSSProperties
        }
      >
        <NodeViewContent className="pc-content" />
        {drop !== undefined && (
          <div
            contentEditable={false}
            className="pc-drop"
            style={{
              left: parts.slice(0, drop).reduce((a, b) => a + b, 0) / 100 + "%",
              width: parts[drop] / 100 + "%",
            }}
          />
        )}
        {parts.slice(0, -1).map((_, i) => {
          const at = parts.slice(0, i + 1).reduce((a, b) => a + b, 0);
          return (
            <div
              key={i}
              className="pc-divider"
              style={{ left: at / 100 + "%" }}
              tabIndex={0}
              role="separator"
              aria-orientation="vertical"
              aria-label={"Largura da coluna " + (i + 1)}
              aria-valuenow={parts[i] / 100}
              aria-valuemin={8}
              aria-valuemax={(parts[i] + parts[i + 1] - 800) / 100}
              title="Arraste ou use as setas. Clique duas vezes para igualar."
              contentEditable={false}
              onPointerDown={(e) => {
                if (e.button || !e.isPrimary) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = {
                  start: e.clientX,
                  width: e.currentTarget.parentElement!.clientWidth,
                  initial: saved,
                  next: saved,
                };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || !e.currentTarget.hasPointerCapture(e.pointerId))
                  return;
                d.next = moveDivider(
                  d.initial,
                  i,
                  ((e.clientX - d.start) * 10000) / d.width,
                );
                show(d.next);
              }}
              onPointerUp={() => {
                const d = drag.current;
                if (
                  d &&
                  saved.join() === d.initial.join() &&
                  d.initial !== d.next
                )
                  save(d.next);
                drag.current = null;
                show(undefined);
              }}
              onLostPointerCapture={() => {
                drag.current = null;
                show(undefined);
              }}
              onDoubleClick={() => save(columnShares(count))}
              onKeyDown={(e) => {
                if (!["ArrowLeft", "ArrowRight", "Enter"].includes(e.key))
                  return;
                e.preventDefault();
                e.stopPropagation();
                save(
                  e.key === "Enter"
                    ? columnShares(count)
                    : moveDivider(
                        saved,
                        i,
                        (e.key === "ArrowLeft" ? -1 : 1) *
                          (e.shiftKey ? 500 : 100),
                      ),
                );
              }}
            />
          );
        })}
      </div>
    </NodeViewWrapper>
  );
}
export const PageColumns = Node.create({
  name: "pageColumns",
  addKeyboardShortcuts() {
    const move = (offset: number) => {
      const block = activeColumnBlock(this.editor.state);
      return !!block && moveToColumn(this.editor, block.column + offset);
    };
    return {
      "Alt-Shift-ArrowLeft": () => move(-1),
      "Alt-Shift-ArrowRight": () => move(1),
    };
  },
  group: "block",
  content: "pageColumn{2,6}",
  isolating: true,
  addAttributes: () => ({ widths: { default: null } }),
  parseHTML() {
    return [{ tag: "div[data-page-columns]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { "data-page-columns": "", ...HTMLAttributes }, 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(Grid);
  },
});
export const PageColumn = Node.create({
  name: "pageColumn",
  content: "block+",
  isolating: true,
  parseHTML() {
    return [{ tag: "div[data-page-column]" }];
  },
  renderHTML() {
    return ["div", { "data-page-column": "" }, 0];
  },
});
