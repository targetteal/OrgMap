// Only identity and scalar values travel in a page. Resolve referenced titles
// from the current reader's authorized catalogue, never from saved labels.
export const pagePropertiesRoot = "pageProperties";
export const propertyLimit = 24;
export const propertyKinds = [
  "text",
  "number",
  "date",
  "page",
  "member",
  "status",
  "checkbox",
] as const;
export const propertyModes = ["normal", "filled", "pinned", "hidden"] as const;
export type PageProperty = {
  label: string;
  kind: (typeof propertyKinds)[number];
  mode: (typeof propertyModes)[number];
  value: string;
};
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export function validPageProperty(input: unknown): input is PageProperty {
  if (
    !input ||
    typeof input !== "object" ||
    Object.getPrototypeOf(input) !== Object.prototype ||
    Reflect.ownKeys(input).length !== 4
  )
    return false;
  const { label, kind, value, mode } = input as PageProperty;
  if (
    typeof label !== "string" ||
    !label.trim() ||
    label.length > 60 ||
    !propertyKinds.includes(kind) ||
    !propertyModes.includes(mode) ||
    typeof value !== "string" ||
    value.length > 500 ||
    /[\0\r\n]/.test(label + value)
  )
    return false;
  if (!value) return true;
  if (kind === "page" || kind === "member") return uuid.test(value);
  if (kind === "status") return ["todo", "doing", "done"].includes(value);
  if (kind === "checkbox") return value === "true";
  if (kind === "number")
    return !!value.trim() && Number.isFinite(Number(value));
  if (kind === "date")
    return (
      /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value
    );
  return true;
}
