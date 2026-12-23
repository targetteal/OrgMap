import { Node } from "@tiptap/core";
import { Plugin, NodeSelection } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import {
  pageImageAttrs,
  validPageImageAttrs,
} from "../../../../packages/contracts/page-image";
import { PageImageView } from "./PageImageView";
import { loadPageImage } from "./PageImageFile";

export const PageImage = Node.create<{ notify?: (text: string) => void }>({
  name: "pageImage",
  group: "block",
  atom: true,
  addOptions: () => ({}),
  addAttributes: () => pageImageAttrs,
  parseHTML() {
    return [
      {
        tag: "img[data-page-image]",
        getAttrs: (element) => {
          const attrs = {
            src: element.getAttribute("src"),
            alt: element.getAttribute("alt") ?? "",
            imageId: crypto.randomUUID(),
            widthPct: element.hasAttribute("data-width-pct")
              ? Number(element.getAttribute("data-width-pct"))
              : null,
            caption: element.getAttribute("data-caption"),
            align: element.getAttribute("data-align"),
            crop: element.getAttribute("data-crop"),
            href: element.getAttribute("data-href"),
          };
          return validPageImageAttrs(attrs) ? attrs : false;
        },
      },
    ];
  },
  renderHTML({ node }) {
    if (!validPageImageAttrs(node.attrs))
      return ["span", "Imagem indisponível"];
    const { src, alt, caption, align, widthPct, crop, href } = node.attrs;
    return [
      "img",
      {
        "data-page-image": "",
        src,
        alt,
        "data-caption": caption,
        "data-align": align,
        "data-width-pct": widthPct,
        "data-crop": crop,
        "data-href": href,
      },
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PageImageView);
  },
  addKeyboardShortcuts() {
    const command = (action: string) => {
      const { selection } = this.editor.state;
      if (
        !(selection instanceof NodeSelection) ||
        selection.node.type !== this.type
      )
        return false;
      const target = this.editor.view.nodeDOM(selection.from);
      if (!target) return false;
      target.dispatchEvent(
        new window.CustomEvent("page-image-command", {
          bubbles: true,
          detail: { action },
        }),
      );
      return true;
    };
    return {
      Space: () => command("zoom"),
      "Mod-k": () => command("link"),
      "Mod-Alt-m": () => command("caption"),
    };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        props: {
          handlePaste(view, event) {
            const file = event.clipboardData?.files[0];
            if (
              !file?.type.startsWith("image/") ||
              !view.editable ||
              event.clipboardData
                ?.getData("text/html")
                .includes("data-page-image")
            )
              return false;
            return loadPageImage(editor, view.state.selection, file);
          },
          handleDrop(view, event, _slice, moved) {
            if (moved || !view.editable) return false;
            const file = event.dataTransfer?.files[0];
            if (!file?.type.startsWith("image/")) return false;
            const at = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            if (!at) return false;
            return loadPageImage(editor, { from: at.pos, to: at.pos }, file);
          },
        },
      }),
    ];
  },
});
