import { Extension } from "@tiptap/core";

export const blockColors = {
  gray: "Cinza",
  brown: "Marrom",
  orange: "Laranja",
  yellow: "Amarelo",
  green: "Verde",
  blue: "Azul",
  purple: "Roxo",
  pink: "Rosa",
  red: "Vermelho",
};
export function validBlockColor(
  value: unknown,
): value is keyof typeof blockColors {
  return typeof value === "string" && Object.hasOwn(blockColors, value);
}
function attribute(key: string) {
  const name = "data-" + key;
  return {
    default: null,
    parseHTML: (el: HTMLElement) => {
      const value = el.getAttribute(name);
      return validBlockColor(value) ? value : null;
    },
    renderHTML: (attrs: Record<string, unknown>) =>
      validBlockColor(attrs[key]) ? { [name]: attrs[key] } : {},
  };
}
export const PageBlockColor = Extension.create({
  name: "pageBlockColor",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: { ink: attribute("ink"), paper: attribute("paper") },
      },
    ];
  },
});
