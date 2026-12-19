import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { useLayoutEffect, useRef, useState } from "react";

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

export function palettePosition(
  view: Box,
  target: Box,
  width: number,
  height: number,
) {
  const left = Math.max(
    view.left + 8,
    Math.min((target.left + target.right - width) / 2, view.right - width - 8),
  );
  const above = target.top - height - 8;
  const below = target.bottom + 8;
  const top =
    above >= view.top + 6
      ? above
      : below + height <= view.bottom - 6
        ? below
        : target.top - view.top > view.bottom - target.bottom
          ? view.top + 6
          : view.bottom - height - 6;
  return {
    left,
    top: Math.max(view.top + 6, Math.min(top, view.bottom - height - 6)),
  };
}

export function usePagePalette(
  editor: Editor,
  linking: boolean,
  cancelLink: () => void,
) {
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"closed" | "manual" | "selection">("closed");
  const open = linking || mode !== "closed";
  const keyboard = useRef(false);
  const focusFirst = useRef(false);
  const cancel = useRef(cancelLink);
  cancel.current = cancelLink;

  useLayoutEffect(() => {
    const dom = editor.view.dom;
    const doc = dom.ownerDocument;
    let dragging = false;
    const inspect = () => {
      if (dragging || editor.isDestroyed || !editor.view.hasFocus()) return;
      const s = editor.state.selection;
      setMode(
        s instanceof TextSelection &&
          !s.empty &&
          !!editor.state.doc.textBetween(s.from, s.to).trim()
          ? "selection"
          : "closed",
      );
    };
    function start() {
      dragging = true;
      cancel.current();
      setMode("closed");
    }
    function finish() {
      if (!dragging) return;
      dragging = false;
      inspect();
    }
    function outside(event: Event) {
      const node = event.target as Node;
      if (panel.current?.contains(node) || trigger.current?.contains(node))
        return;
      if (dom.contains(node) && event.type === "focusin") {
        if (editor.state.selection.empty) setMode("closed");
        return;
      }
      setMode("closed");
      cancel.current();
    }
    function shortcut(event: KeyboardEvent) {
      if (event.altKey && event.key === "F10") {
        event.preventDefault();
        keyboard.current = true;
        focusFirst.current = true;
        setMode("manual");
        if (panel.current?.offsetHeight) {
          focusFirst.current = false;
          panel.current.querySelector("button")?.focus();
        }
      } else if (event.key === "Escape" && !panel.current?.hidden) {
        event.preventDefault();
        event.stopPropagation();
        setMode("closed");
        cancel.current();
        editor.view.focus();
      }
    }
    const bar = panel.current;
    editor.on("selectionUpdate", inspect);
    dom.addEventListener("keydown", shortcut);
    bar?.addEventListener("keydown", shortcut);
    dom.addEventListener("pointerdown", start, true);
    doc.addEventListener("pointerup", finish, true);
    doc.addEventListener("pointercancel", finish, true);
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("focusin", outside, true);
    return () => {
      editor.off("selectionUpdate", inspect);
      dom.removeEventListener("keydown", shortcut);
      bar?.removeEventListener("keydown", shortcut);
      dom.removeEventListener("pointerdown", start, true);
      doc.removeEventListener("pointerup", finish, true);
      doc.removeEventListener("pointercancel", finish, true);
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("focusin", outside, true);
    };
  }, [editor]);

  useLayoutEffect(() => {
    const el = panel.current;
    const page = el?.closest<HTMLElement>(".collab-page");
    const scroll = page?.closest<HTMLElement>(".co-scroll");
    if (!open || !el || !page || !scroll) return;
    function place() {
      if (!el || !page || !scroll || editor.isDestroyed) return;
      const view = scroll.getBoundingClientRect();
      const origin = page.getBoundingClientRect();
      const s = editor.state.selection;
      const button =
        mode === "manual"
          ? trigger.current?.getBoundingClientRect()
          : undefined;
      const heading = page
        .querySelector(".co-doc-heading")
        ?.getBoundingClientRect();
      let anchor: Box;
      if (
        mode === "manual" &&
        !keyboard.current &&
        button &&
        !linking &&
        s.empty
      ) {
        anchor = {
          left: button.left,
          right: button.right,
          top: button.top,
          bottom: Math.max(button.bottom, heading?.bottom ?? 0),
        };
      } else {
        const first = editor.view.coordsAtPos(s.from, 1);
        const last = editor.view.coordsAtPos(s.to, -1);
        anchor = {
          left: first.left,
          right: last.right,
          top: first.top,
          bottom: last.bottom,
        };
      }
      const offscreen = anchor.bottom < view.top || anchor.top > view.bottom;
      el.style.visibility =
        offscreen &&
        mode !== "manual" &&
        !linking &&
        !el.contains(document.activeElement)
          ? "hidden"
          : "";
      el.style.maxWidth = Math.max(0, view.width - 16) + "px";
      el.style.maxHeight = Math.max(0, view.height - 12) + "px";
      const avoidHeading =
        heading &&
        heading.bottom < anchor.top &&
        anchor.bottom + el.offsetHeight + 14 <= view.bottom;
      const point = palettePosition(
        avoidHeading
          ? {
              left: view.left,
              right: view.right,
              bottom: view.bottom,
              top: Math.max(view.top, heading.bottom),
            }
          : view,
        anchor,
        el.offsetWidth,
        el.offsetHeight,
      );
      el.style.left = Math.round(point.left - origin.left) + "px";
      el.style.top = Math.round(point.top - origin.top) + "px";
    }
    place();
    if (focusFirst.current) {
      focusFirst.current = false;
      el.querySelector("button")?.focus({ preventScroll: true });
    }
    let frame: number | undefined;
    function schedule() {
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        place();
      });
    }
    const observer = new ResizeObserver(schedule);
    for (const node of [scroll, page, el]) observer.observe(node);
    scroll.addEventListener("scroll", schedule, true);
    editor.on("transaction", schedule);
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
      scroll.removeEventListener("scroll", schedule, true);
      editor.off("transaction", schedule);
    };
  }, [editor, open, mode, linking]);

  return {
    panel,
    trigger,
    open,
    manual: mode === "manual",
    toggle: () => {
      keyboard.current = false;
      cancel.current();
      setMode(open ? "closed" : "manual");
    },
  };
}
