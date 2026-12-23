import { BlockPrompt } from "./BlockPrompt";
import { blockAnchor } from "./PageHeadingJump";
import * as Y from "yjs";
import { PageBlockActions, type BlockContext } from "./PageBlockActions";
import { transformBlocks } from "./PageTransform";
import type { Editor } from "@tiptap/core";
import { GripVertical, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { blockDrop, blockGap, scrollStep } from "./PageDrop";
import { duplicatePageBlocks, selectedBlocks, movePageBlock } from "./PageMove";
import "./PageGrip.css";

type Point = { x: number; y: number };
type Target = {
  panel?: string;
  hit: number;
  index: number;
  count: number;
  doc: Editor["state"]["doc"];
};

export function PageGrip({ editor, ...context }: BlockContext) {
  const applying = useRef(false);
  const grip = useRef<HTMLButtonElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [menu, show] = useState<Target>();
  const [prompt, ask] = useState<{
    source: string;
    image: boolean;
    instruction?: string;
  }>();
  const [slides, present] = useState<React.ReactNode[]>([]);
  const [slide, selectSlide] = useState(0);
  const screen = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (slides.length) screen.current?.showModal();
  }, [slides]);
  function startSlides(index: number) {
    const items: React.ReactNode[] = [];
    for (const node of editor.state.doc.content.content.slice(index)) {
      if (node.type.name === "pageImage") {
        const { crop, cropPng, src, alt, caption } = node.attrs;
        const visible = crop ? cropPng : src;
        if (visible)
          items.push(
            <figure>
              <img
                style={{
                  maxWidth: "100%",
                  maxHeight: "65vh",
                  objectFit: "contain",
                }}
                src={visible}
                alt={alt ?? ""}
              />
              {caption && <figcaption>{caption}</figcaption>}
            </figure>,
          );
        else items.push("Recorte indisponível.");
      } else {
        const text = node.textBetween(0, node.content.size, "\n");
        if (text.trim()) items.push(text);
      }
    }
    selectSlide(0);
    present(items);
  }
  function execute(target: Target, act: () => void) {
    show(undefined);
    if (
      editor.isDestroyed ||
      !editor.isEditable ||
      editor.state.doc !== target.doc
    ) {
      report("A página mudou. Escolha o bloco novamente.");
      return;
    }
    applying.current = true;
    try {
      act();
    } finally {
      applying.current = false;
    }
  }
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
    function position() {
      const origin = page.getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      const view = scroll.getBoundingClientRect();
      const toolbar = scroll
        .querySelector(".pd-format")
        ?.getBoundingClientRect();
      const top = Math.max(0, view.top, toolbar?.bottom ?? 0) + 6;
      const bottom = Math.min(window.innerHeight, view.bottom) - 6;
      box.style.maxHeight = Math.max(0, bottom - top) + "px";
      box.style.maxWidth = Math.max(0, view.width - 12) + "px";
      box.style.left =
        Math.max(
          view.left + 6,
          Math.min(view.right - box.offsetWidth - 6, rect.right + 4),
        ) -
        origin.left +
        "px";
      box.style.top =
        Math.max(top, Math.min(bottom - box.offsetHeight, rect.top)) -
        origin.top +
        "px";
    }
    position();
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(position)
        : undefined;
    observer?.observe(box);
    observer?.observe(scroll);
    window.addEventListener("resize", position);
    box.querySelector("input")?.focus({ preventScroll: true });
    function dismiss(e: Event) {
      if (!box.contains(e.target as Node) && e.target !== button)
        show(undefined);
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", position);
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
    function openTarget(item: Target) {
      const block = item.doc.child(item.index);
      if (item.count === 1 && block.type.name === "pageImage") {
        const pos = item.doc.resolve(0).posAtIndex(item.index);
        editor.view
          .nodeDOM(pos)
          ?.dispatchEvent(
            new window.CustomEvent("page-image-command", {
              bubbles: true,
              detail: { action: "menu" },
            }),
          );
        return;
      }
      show(item);
    }
    function finish(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId || !target) return;
      if (!drag.active) {
        drag = undefined;
        openTarget(target);
        return;
      }
      const result = drop({ x: e.clientX, y: e.clientY });
      const source = target;
      clear();
      if (result) move(source, result.destination);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && popup.current?.querySelector("[data-submenu]"))
        return;
      if (e.key === "Escape" && (drag || popup.current)) {
        e.preventDefault();
        e.stopPropagation();
        if (popup.current) editor.view.focus();
        clear();
        show(undefined);
      } else if (
        e.altKey &&
        e.shiftKey &&
        (e.code === "KeyM" || e.key.toLowerCase() === "m") &&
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
        if (target) openTarget(target);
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
  useLayoutEffect(() => {
    const dom = editor.view.dom;
    function command(event: Event) {
      if (!editor.isEditable || editor.isDestroyed) return;
      const { action, pos } = (event as CustomEvent).detail;
      const { doc } = editor.state;
      const image = doc.nodeAt(pos);
      if (!image || image.type.name !== "pageImage") return;
      event.stopPropagation();
      const index = doc.resolve(pos).index(0);
      const target = { doc, hit: index, index, count: 1 };
      if (action === "comment" || action === "suggest") {
        if (context.review) context.review(action, pos);
        else report("Revisão indisponível para esta página.");
        return;
      }
      if (action === "ai") {
        ask({
          image: true,
          source: [image.attrs.alt, image.attrs.caption]
            .filter(Boolean)
            .join("\n"),
        });
        return;
      }
      if (action === "present") {
        startSlides(index);
        return;
      }
      if (action === "delete") {
        execute(target, () => {
          editor.view.dispatch(
            editor.state.tr.delete(pos, pos + image.nodeSize),
          );
          editor.view.focus();
        });
        return;
      }
      if (action === "duplicate" && doc.resolve(pos).depth > 0) {
        execute(target, () =>
          editor.view.dispatch(
            editor.state.tr.insert(
              pos + image.nodeSize,
              image.type.create({
                ...image.attrs,
                imageId: crypto.randomUUID(),
              }),
            ),
          ),
        );
        return;
      }
      if (doc.resolve(pos).depth > 0) {
        report("Esta ação requer uma imagem fora de colunas ou listas.");
        return;
      }
      if (action === "duplicate") duplicate(target);
      if (action === "move") {
        if (doc.childCount < 2) return report("A imagem já é o único bloco.");
        const rect = (
          editor.view.nodeDOM(pos) as HTMLElement
        ).getBoundingClientRect();
        const origin = grip
          .current!.closest(".collab-page")!
          .getBoundingClientRect();
        grip.current!.hidden = false;
        grip.current!.style.left = rect.left - origin.left - 28 + "px";
        grip.current!.style.top = rect.top - origin.top + "px";
        show({ ...target, panel: "Mover para" });
      }
      if (action === "copy-link") {
        const source = context.doc.getXmlFragment("default").get(index);
        if (
          !context.roomId ||
          !(source instanceof Y.XmlElement) ||
          !navigator.clipboard
        )
          return report("Link indisponível para esta imagem.");
        const link = new URL(
          "/knowledge/" + context.roomId + "#block-" + blockAnchor(source),
          location.origin,
        );
        void navigator.clipboard.writeText(link.href).then(
          () => report("Link copiado."),
          () => report("Não foi possível copiar o link."),
        );
      }
    }
    dom.addEventListener("page-image-block", command);
    return () => dom.removeEventListener("page-image-block", command);
  });
  return (
    <>
      {prompt && <BlockPrompt {...prompt} close={() => ask(undefined)} />}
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
          aria-label="Ações do bloco"
          onMouseDownCapture={(event) => {
            // Safari moves focus outside the menu before a button's click.
            if (event.button !== 0 || !(event.target instanceof Element))
              return;
            const button = event.target.closest("button");
            if (!button) return;
            event.preventDefault();
            button.focus({ preventScroll: true });
          }}
        >
          <PageBlockActions
            {...context}
            editor={editor}
            target={menu}
            initialPanel={menu.panel}
            ask={(source, instruction) =>
              ask({ source, image: false, instruction })
            }
            transform={(kind) => transform(menu, kind)}
            duplicate={() => duplicate(menu)}
            move={(to) => move(menu, to)}
            execute={(act) => execute(menu, act)}
            notify={report}
            present={() => startSlides(menu.index)}
          />
        </div>
      )}
      {slides.length > 0 && (
        <dialog
          className="pg-screen"
          aria-label="Apresentação"
          ref={screen}
          onClose={() => {
            present([]);
            editor.view.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight")
              selectSlide((i) => Math.min(i + 1, slides.length - 1));
            if (e.key === "ArrowLeft") selectSlide((i) => Math.max(i - 1, 0));
          }}
        >
          <div key={slide}>{slides[slide]}</div>
          <nav>
            <button
              aria-label="Anterior"
              disabled={!slide}
              onClick={() => selectSlide(slide - 1)}
            >
              <ChevronLeft />
            </button>
            {slide + 1} / {slides.length}
            <button
              aria-label="Próximo"
              disabled={slide === slides.length - 1}
              onClick={() => selectSlide(slide + 1)}
            >
              <ChevronRight />
            </button>
            <button
              aria-label="Encerrar apresentação"
              onClick={() => screen.current?.close()}
            >
              <X />
            </button>
          </nav>
        </dialog>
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
