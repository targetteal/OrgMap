import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import * as Y from "yjs";
import { headingAnchor } from "../../../../packages/content/page-preview";

export function usePageHeadingJump(editor: Editor | null, doc: Y.Doc, roomId?: string) {
  useEffect(() => {
    if (!editor || !roomId) return;
    let last = "";
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function reveal() {
      const anchor = /^#sec-([a-f0-9]{4,64})$/.exec(window.location.hash)?.[1];
      if (!anchor) last = "";
      if (!anchor || anchor === last || !editor || editor.isDestroyed ||
        !window.location.pathname.endsWith("/" + roomId)) return;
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
      if (!window.location.hash.startsWith("#sec-")) return;
      clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; reveal(); }, 220);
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
