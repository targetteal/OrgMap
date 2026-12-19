import {
  transformBlocks,
  transformOptions,
  transformRestriction,
} from "./PageTransform";
import type { Editor } from "@tiptap/core";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ArrowDownToLine,
  GripVertical,
  Copy,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { blockDrop, blockGap, scrollStep } from "./PageDrop";
import {
  canDuplicate,
  duplicatePageBlocks,
  selectedBlocks,
  movePageBlock,
} from "./PageMove";
import "./PageGrip.css";

type Point = { x: number; y: number };
type Target = {
  hit: number;
  index: number;
  count: number;
  doc: Editor["state"]["doc"];
};

export function PageGrip({ editor }: { editor: Editor }) {
  const applying = useRef(false);
  const grip = useRef<HTMLButtonElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [menu, show] = useState<Target>();
  const options = menu ? transformOptions(menu) : [];
  const restriction =
    menu && !options.length ? transformRestriction(menu) : undefined;
  const [notice, report] = useState("");
  const [announcement, announce] = useState("");
  function transform(target: Target, kind: string) {
    show(undefined);
    if (editor.isDestroyed || editor.state.doc !== target.doc) {
      report("A página mudou. Escolha o bloco novamente.");
      return;
    }
    applying.current = true;
    try {
      if (transformBlocks(editor, target, kind))
        announce(
          target.count === 1
            ? "Bloco transformado."
            : target.count + " blocos transformados.",
        );
      else report("Não foi possível transformar esta seleção.");
    } finally {
      applying.current = false;
    }
  }
  function duplicate(target: Target) {
    show(undefined);
    if (editor.isDestroyed) return;
    applying.current = true;
    try {
      if (editor.state.doc !== target.doc)
        report("A página mudou. Escolha os blocos novamente.");
      else if (!duplicatePageBlocks(editor, target.index, target.count))
        report("Não foi possível duplicar nesta seleção.");
      else
        announce(
          target.count === 1
            ? "Bloco duplicado."
            : target.count + " blocos duplicados.",
        );
    } finally {
      applying.current = false;
    }
  }
  function move(target: Target, to: number) {
    show(undefined);
    if (editor.isDestroyed) return;
    applying.current = true;
    try {
      if (
        editor.state.doc !== target.doc ||
        !movePageBlock(editor, target.index, to, target.count)
      ) {
        report("A página mudou. Escolha o bloco novamente.");
      } else
        announce(
          (target.count > 1
            ? target.count + " blocos movidos para a posição "
            : "Bloco movido para a posição ") +
            (to + 1) +
            " de " +
            target.doc.childCount +
            ".",
        );
    } finally {
      applying.current = false;
    }
  }

  useLayoutEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => report(""), 3800);
    return () => clearTimeout(id);
  }, [notice]);

  useLayoutEffect(() => {
    if (!menu) return;
    const box = popup.current!,
      button = grip.current!;
    const page = box.closest<HTMLElement>(".collab-page")!;
    const scroll = page.closest<HTMLElement>(".ci-record-panel, .co-scroll")!;
    const origin = page.getBoundingClientRect(),
      rect = button.getBoundingClientRect(),
      view = scroll.getBoundingClientRect();
    const nodes = editor.view.dom.children;
    const top = nodes[menu.index]?.getBoundingClientRect().top ?? rect.top;
    const bottom =
      nodes[menu.index + menu.count - 1]?.getBoundingClientRect().bottom ??
      rect.bottom;
    const preferred =
      bottom + box.offsetHeight + 12 <= view.bottom
        ? bottom + 6
        : top - box.offsetHeight - 12 >= view.top
          ? top - box.offsetHeight - 6
          : rect.top;
    box.style.left =
      Math.min(view.right - box.offsetWidth - 8, rect.right + 4) -
      origin.left +
      "px";
    box.style.top =
      Math.max(
        view.top + 6,
        Math.min(view.bottom - box.offsetHeight - 6, preferred),
      ) -
      origin.top +
      "px";
    box
      .querySelector<HTMLElement>("select,button:enabled")
      ?.focus({ preventScroll: true });
    function dismiss(e: Event) {
      if (!box.contains(e.target as Node) && e.target !== button)
        show(undefined);
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
    };
  }, [menu]);

  useLayoutEffect(() => {
    const button = grip.current!,
      line = marker.current!,
      dom = editor.view.dom;
    const page = button.closest<HTMLElement>(".collab-page")!;
    const scroll = page.closest<HTMLElement>(".ci-record-panel, .co-scroll");
    if (!scroll) return;
    const view = scroll;
    let target: Target | undefined;
    let drag:
      { start: Point; point: Point; id: number; active: boolean } | undefined;
    let frame = 0;
    const row = (index: number) => dom.children[index].getBoundingClientRect();
    function ready() {
      return (
        !editor.isDestroyed &&
        editor.isEditable &&
        !editor.view.composing &&
        editor.state.doc.childCount > 0 &&
        dom.children.length === editor.state.doc.childCount
      );
    }
    function clear() {
      const id = drag?.id;
      drag = undefined;
      cancelAnimationFrame(frame);
      frame = 0;
      if (id !== undefined && button.hasPointerCapture(id))
        button.releasePointerCapture(id);
      button.removeAttribute("data-moving");
      line.hidden = true;
      target = undefined;
      button.hidden = true;
    }
    function locate(index: number) {
      if (!ready() || index < 0 || index >= dom.children.length) return clear();
      const doc = editor.state.doc;
      if (
        editor.view.nodeDOM(doc.resolve(0).posAtIndex(index)) !==
        dom.children[index]
      )
        return clear();
      const box = row(index),
        origin = page.getBoundingClientRect(),
        area = view.getBoundingClientRect();
      if (box.left - area.left < 22) return clear();
      target = { ...selectedBlocks(editor.state, index), doc, hit: index };
      button.style.left =
        Math.max(area.left + 1, box.left - 28) - origin.left + "px";
      button.style.top =
        Math.max(box.top - 2, Math.min(area.top + 3, box.bottom - 24)) -
        origin.top +
        "px";
      button.hidden = false;
    }
    function hover(e: PointerEvent) {
      if (
        drag ||
        popup.current ||
        e.buttons ||
        e.pointerType === "touch" ||
        button.contains(e.target as Node)
      )
        return;
      if (
        !ready() ||
        !(e.target instanceof Element) ||
        e.target.closest("dialog") !== dom.closest("dialog") ||
        e.target.closest(".collab-page") !== dom.closest(".collab-page") ||
        e.target.closest(".collab-page-commandbar,.co-doc-top")
      )
        return clear();
      const box = dom.getBoundingClientRect();
      if (
        e.clientX < box.left - 32 ||
        e.clientX > box.right ||
        e.clientY < box.top - 5 ||
        e.clientY > box.bottom + 5
      )
        return clear();
      const gap = blockGap(dom.children.length, e.clientY, row);
      const index =
        gap === 0
          ? 0
          : gap === dom.children.length
            ? gap - 1
            : e.clientY < (row(gap - 1).bottom + row(gap).top) / 2
              ? gap - 1
              : gap;
      // Keyboard selections can change while the pointer stays on the same row.
      if (index !== target?.hit) locate(index);
    }
    function touch(e: PointerEvent) {
      if (e.pointerType !== "touch" || drag || popup.current || !ready())
        return;
      const element = Array.from(dom.children).findIndex((child) =>
        child.contains(e.target as Node),
      );
      if (element >= 0) locate(element);
    }
    function leave(e: PointerEvent) {
      if (e.pointerType !== "touch" && !drag && !popup.current) clear();
    }
    function start(e: PointerEvent) {
      if (!target || !e.isPrimary || e.button !== 0 || !ready()) return;
      e.preventDefault();
      report("");
      show(undefined);
      target = { ...target, ...selectedBlocks(editor.state, target.hit) };
      const point = { x: e.clientX, y: e.clientY };
      drag = { start: point, point, id: e.pointerId, active: false };
      button.setPointerCapture(e.pointerId);
    }
    function drop(point: Point) {
      if (!target || !ready() || target.doc !== editor.state.doc) return;
      const area = view.getBoundingClientRect();
      if (
        point.x < area.left ||
        point.x > area.right ||
        point.y < area.top ||
        point.y > area.bottom
      )
        return;
      return blockDrop(
        dom.children.length,
        target.index,
        point.y,
        row,
        target.count,
      );
    }
    function paint() {
      frame = 0;
      if (!drag?.active) return;
      const { point } = drag;
      const area = view.getBoundingClientRect();
      const step =
        point.x >= area.left && point.x <= area.right
          ? scrollStep(point.y, area.top, area.bottom)
          : 0;
      const before = view.scrollTop;
      if (step) view.scrollTop += step;
      const result = drop(point);
      line.hidden = !result;
      if (result) {
        const { index, count } = target!;
        line.dataset.position =
          count === 1
            ? index + 1 + " → " + (result.destination + 1)
            : index +
              1 +
              "–" +
              (index + count) +
              " → " +
              (result.destination + 1) +
              "–" +
              (result.destination + count);
        const origin = page.getBoundingClientRect(),
          content = dom.getBoundingClientRect();
        line.style.left = content.left - origin.left + "px";
        line.style.width = content.width + "px";
        line.style.top = result.line - origin.top + "px";
      }
      if (before !== view.scrollTop) frame = requestAnimationFrame(paint);
    }
    function update(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId) return;
      drag.point = { x: e.clientX, y: e.clientY };
      if (
        !drag.active &&
        Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) < 5
      )
        return;
      drag.active = true;
      button.dataset.moving = "true";
      if (!frame) frame = requestAnimationFrame(paint);
    }
    function finish(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId || !target) return;
      if (!drag.active) {
        drag = undefined;
        show(target);
        return;
      }
      const result = drop({ x: e.clientX, y: e.clientY });
      const source = target;
      clear();
      if (result) move(source, result.destination);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && (drag || popup.current)) {
        e.preventDefault();
        e.stopPropagation();
        if (popup.current) editor.view.focus();
        clear();
        show(undefined);
      } else if (
        e.altKey &&
        e.shiftKey &&
        e.key.toLowerCase() === "m" &&
        e.target === dom &&
        ready()
      ) {
        e.preventDefault();
        report("");
        // A native click can update the DOM caret just before ProseMirror syncs.
        const selection = dom.ownerDocument.getSelection();
        const node = selection?.anchorNode;
        const pos =
          selection?.isCollapsed && node && dom.contains(node)
            ? editor.view.posAtDOM(node, selection.anchorOffset)
            : -1;
        locate(
          pos >= 0 && pos <= editor.state.doc.content.size
            ? editor.state.doc.resolve(pos).index(0)
            : selectedBlocks(editor.state).index,
        );
        if (target) show(target);
      }
    }
    function changed() {
      if (!applying.current && (drag || popup.current)) {
        report("A página mudou. Escolha o bloco novamente.");
        show(undefined);
      }
      clear();
    }
    function cancel() {
      if (drag) clear();
    }
    function scrolled() {
      if (!drag) {
        clear();
        show(undefined);
      }
    }
    dom.addEventListener("pointerup", touch);
    page.addEventListener("pointermove", hover);
    page.addEventListener("pointerleave", leave);
    button.addEventListener("pointerdown", start);
    button.addEventListener("pointermove", update);
    button.addEventListener("pointerup", finish);
    button.addEventListener("lostpointercapture", cancel);
    window.addEventListener("blur", cancel);
    view.addEventListener("scroll", scrolled);
    document.addEventListener("keydown", key, true);
    editor.on("update", changed);
    return () => {
      clear();
      dom.removeEventListener("pointerup", touch);
      page.removeEventListener("pointermove", hover);
      page.removeEventListener("pointerleave", leave);
      button.removeEventListener("pointerdown", start);
      button.removeEventListener("pointermove", update);
      button.removeEventListener("pointerup", finish);
      button.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("blur", cancel);
      view.removeEventListener("scroll", scrolled);
      document.removeEventListener("keydown", key, true);
      editor.off("update", changed);
    };
  }, [editor]);
  return (
    <>
      <button
        type="button"
        ref={grip}
        tabIndex={-1}
        hidden
        className="pg-grip"
        aria-label="Mover bloco"
        title="Arraste para mover ou clique para transformar (Alt + Shift + M)"
        aria-keyshortcuts="Alt+Shift+M"
        aria-expanded={!!menu}
      >
        <GripVertical size={17} />
      </button>
      <div ref={marker} hidden className="pg-line" aria-hidden="true" />
      {menu && (
        <div
          className="pg-popup"
          ref={popup}
          role="group"
          aria-label="Posição do bloco"
        >
          {menu.count > 1 && (
            <div className="pg-range">{menu.count} blocos selecionados</div>
          )}
          {restriction && (
            <div className="pg-range pg-restriction">{restriction}</div>
          )}
          {options.length > 0 && (
            <label className="pg-convert">
              Transformar em
              <select
                aria-label="Transformar em"
                value=""
                onChange={(e) => transform(menu, e.target.value)}
              >
                <option disabled value="">
                  Escolha o tipo
                </option>
                {options.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {canDuplicate(menu.doc, menu.index, menu.count) ? (
            <button type="button" onClick={() => duplicate(menu)}>
              <Copy size={16} />
              {menu.count === 1 ? "Duplicar bloco" : "Duplicar seleção"}
            </button>
          ) : (
            <div className="pg-range">
              Para duplicar uma base, abra as opções da vista.
            </div>
          )}
          {(
            [
              [0, "Mover para o início", ArrowUpToLine],
              [menu.index - 1, "Subir um bloco", ArrowUp],
              [menu.index + 1, "Descer um bloco", ArrowDown],
              [
                menu.doc.childCount - menu.count,
                "Mover para o fim",
                ArrowDownToLine,
              ],
            ] as const
          ).map(([to, label, Icon]) => (
            <button
              type="button"
              key={label}
              disabled={
                to < 0 ||
                to === menu.index ||
                to + menu.count > menu.doc.childCount
              }
              onClick={() => move(menu, to)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="pg-feedback" role="status">
        {notice ? (
          <span>{notice}</span>
        ) : (
          <span className="pg-announce">{announcement}</span>
        )}
      </div>
    </>
  );
}
