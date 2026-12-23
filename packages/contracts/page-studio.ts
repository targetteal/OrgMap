import { validItemLayout, type ItemLayout } from "./collection-layout.js";
export const styleRoot = "pageStyle";
export const htmlLimit = 60000;
export const covers = ["mar", "sol", "noite", "mata"] as const;
export type ItemPropertyLayout = ItemLayout;
export function readItemPropertyLayout(
  value: string | undefined,
): ItemPropertyLayout | undefined {
  if (!value || value.length > 24000) return;
  try {
    const layout: unknown = JSON.parse(value);
    if (validItemLayout(layout)) return layout;
  } catch {
    return;
  }
}
export function validStyle(key: string, value: unknown) {
  if (typeof value !== "string") return false;
  switch (key) {
    case "coverWidth":
      return value === "full" || value === "text";
    case "cover":
      return (
        (covers as readonly string[]).includes(value) ||
        (value.length <= 160000 &&
          /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(value))
      );
    case "position":
      return /^(?:100|[0-9]{1,2})$/.test(value);
    case "icon":
      return value.length <= 16 && !/[\r\n\x00]/.test(value);
    case "font":
      return ["sans", "serif", "mono"].includes(value);
    case "width":
      return ["normal", "wide", "full"].includes(value);
    case "size":
      return ["small", "medium", "large"].includes(value);
    case "format":
      return ["blocks", "html"].includes(value);
    case "code":
      return value.length <= htmlLimit;
    case "itemProperties":
      return readItemPropertyLayout(value) !== undefined;
    default:
      return false;
  }
}
