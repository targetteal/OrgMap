import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import type { Doc } from "yjs";
import { matchingRow } from "../../../../packages/content/page-search";
import { collectionStore, readCollection } from "./CollectionData";
import { normalize } from "./searchText";

export type PageJump = { pageId: string; query: string; recordPath?: string };
export function usePageSearchJump(
  editor: Editor | null,
  doc: Doc,
  jump?: PageJump,
) {
  useEffect(() => {
    if (!editor || !jump) return;
    let highlighted: HTMLElement | undefined;
    const terms = normalize(jump.query).split(/\s+/).filter(Boolean);
    let frame = 0,
      attempts = 0;
    let release: (() => void) | undefined;
    function locate() {
      if (!editor || editor.isDestroyed || !jump) return;
      const root = editor.view.dom;
      const view = root.closest<HTMLElement>(
        jump.recordPath ? ".ci-record-panel" : ".co-scroll",
      );
      if (!view) return;
      highlighted = undefined;
      let best = 0,
        row: string | undefined;
      const blocks = root.querySelectorAll<HTMLElement>(
        "p,h1,h2,h3,h4,h5,h6,pre,.collab-collection[data-search-collection]",
      );
      for (const block of blocks) {
        const id = block.dataset.searchCollection;
        if (block.closest(".tiptap") !== root) continue;
        const owner = block.closest(".collab-collection");
        if (!id && owner && root.contains(owner)) continue;
        const data = id ? readCollection(collectionStore(doc).get(id)) : null;
        const match = data ? matchingRow(data, jump.query, true) : undefined;
        const value = normalize(
          data
            ? [data.title, ...data.fields.map((f) => f.label)].join(" ")
            : block.textContent || "",
        );
        const score = match
          ? terms.length
          : terms.filter((t) => value.includes(t)).length;
        if (score > best) {
          highlighted = block;
          best = score;
          row = match;
        }
        if (best === terms.length) break;
      }
      if (!highlighted) return;
      const block = highlighted;
      // A linked record can mount while its pane is still hidden.
      if (jump.recordPath && !view.getClientRects().length) {
        if (++attempts < 12) frame = requestAnimationFrame(locate);
        return;
      }
      for (
        let parent = block.parentElement;
        parent && parent !== root;
        parent = parent.parentElement
      ) {
        if (parent.matches('.co-fold-block[data-expanded="false"]'))
          parent
            .querySelector<HTMLButtonElement>('button[aria-expanded="false"]')
            ?.click();
      }
      frame = requestAnimationFrame(() => {
        if (!block.isConnected) return;
        const box = block.getBoundingClientRect(),
          area = view.getBoundingClientRect();
        view.scrollTop +=
          box.top -
          area.top -
          Math.max(26, (area.height - Math.min(box.height, area.height)) / 3);
        // Browser-only paint. Mutating ProseMirror nodes would trigger its DOM observer.
        if (
          !block.dataset.searchCollection &&
          typeof Highlight !== "undefined" &&
          CSS.highlights
        ) {
          const range = document.createRange();
          range.selectNodeContents(block);
          const key = "orgmap-page-match";
          const highlight = new Highlight(range);
          CSS.highlights.set(key, highlight);
          release = () => {
            if (CSS.highlights.get(key) === highlight)
              CSS.highlights.delete(key);
          };
        } else {
          const tint = block.animate?.(
            [
              { backgroundColor: "#f6c93152" },
              { backgroundColor: "#f6c93152" },
            ],
            6000,
          );
          release = () => tint?.cancel();
        }
        if (row)
          block.dispatchEvent(
            new CustomEvent("orgmap:locate-row", { detail: row }),
          );
      });
    }
    frame = requestAnimationFrame(locate);
    const clear = () => {
      release?.();
    };
    const timeout = setTimeout(clear, 6000);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      clear();
    };
  }, [editor, doc, jump]);
}
