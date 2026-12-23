import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import * as Y from "yjs";
import { headingAnchor } from "../../../../packages/content/page-preview";

// Anchor the element itself, independently of edits to its first character.
export function blockAnchor(node: Y.XmlElement) {
  const position = Y.createRelativePositionFromTypeIndex(node, node.length);
  return Array.from(Y.encodeRelativePosition(position), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export function usePageHeadingJump(
  editor: Editor | null,
  doc: Y.Doc,
  roomId?: string,
) {
  useEffect(() => {
    if (!editor || !roomId) return;
    let last = "";
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function reveal() {
      const block = /^#block-([a-f0-9]{4,64})$/.exec(window.location.hash)?.[1];
      const anchor =
        block || /^#sec-([a-f0-9]{4,64})$/.exec(window.location.hash)?.[1];
      if (!anchor) last = "";
      if (
        !anchor ||
        anchor === last ||
        !editor ||
        editor.isDestroyed ||
        !window.location.pathname.endsWith("/" + roomId)
      )
        return;
      if (block) {
        const i = doc
          .getXmlFragment("default")
          .toArray()
          .findIndex(
            (n) => n instanceof Y.XmlElement && blockAnchor(n) === block,
          );
        if (i < 0 || i >= editor.state.doc.childCount) return;
        const el = editor.view.nodeDOM(
          editor.state.doc.resolve(0).posAtIndex(i),
        );
        if (!(el instanceof HTMLElement) || !el.isConnected) return;
        last = anchor;
        el.scrollIntoView({ block: "center" });
        el.animate?.(
          [
            { backgroundColor: "#f6c93152" },
            { backgroundColor: "transparent" },
          ],
          1600,
        );
        return;
      }
      let index = 0;
      let match = -1;
      function visit(container: Y.XmlFragment) {
        for (const child of container.toArray()) {
          if (!(child instanceof Y.XmlElement)) continue;
          if (child.nodeName === "heading") {
            if (anchor === headingAnchor(child)) match = index;
            index++;
          }
          visit(child);
        }
      }
      visit(doc.getXmlFragment("default"));
      let heading: HTMLElement | undefined;
      let cursor = 0;
      let current = 0;
      editor.state.doc.descendants((node, position) => {
        if (node.type.name === "heading" && current++ === match) {
          const element = editor.view.nodeDOM(position);
          if (element instanceof HTMLElement) {
            heading = element;
            cursor = position + 1;
          }
        }
      });
      if (!heading?.isConnected || !heading.getClientRects().length) {
        if (retries++ < 30 && !timer) {
          schedule();
        }
        return;
      }
      last = anchor;
      editor.commands.setTextSelection(cursor);
      editor.view.focus();
      heading.scrollIntoView({ block: "center" });
    }
    function schedule() {
      if (!/^#(sec|block)-/.test(window.location.hash)) {
        last = "";
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        reveal();
      }, 220);
    }
    schedule();
    window.addEventListener("hashchange", schedule);
    editor.on("transaction", schedule);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", schedule);
      editor.off("transaction", schedule);
    };
  }, [editor, doc, roomId]);
}
