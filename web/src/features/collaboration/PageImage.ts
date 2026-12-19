import { Node, mergeAttributes } from "@tiptap/core";
import { readPagePng } from "../../../../packages/contracts/page-image";

export const PageImage = Node.create({
  name: "pageImage",
  group: "block",
  atom: true,
  addAttributes() {
    return { src: { default: "" }, alt: { default: "" } };
  },
  parseHTML() {
    return [{
      tag: "img[data-page-image]",
      getAttrs: element => {
        const src = element.getAttribute("src");
        const alt = element.getAttribute("alt") ?? "";
        return readPagePng(src) && alt.length <= 240 ? { src, alt } : false;
      },
    }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const image = readPagePng(node.attrs.src);
    if (!image) return ["span", "Imagem indisponível"];
    return ["img", mergeAttributes(HTMLAttributes, {
      "data-page-image": "",
      width: image.width,
      height: image.height,
    })];
  },
});
