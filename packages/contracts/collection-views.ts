export type ViewConfig = {
  cover?: string;
  layout:
    | "table"
    | "board"
    | "list"
    | "gallery"
    | "calendar"
    | "timeline"
    | "chart"
    | "map"
    | "form";
  status: "" | "todo" | "doing" | "done";
  sort: "rank" | "asc" | "desc" | "start";
};

export type SavedView = ViewConfig & { collectionId: string; name: string };

export const collectionViewsRoot = "collectionViews";
export const collectionViewLimits = {
  document: 80,
  collection: 12,
  name: 48,
} as const;

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const keys = ["collectionId", "name", "layout", "status", "sort"];
const layouts = [
  "table",
  "board",
  "list",
  "gallery",
  "calendar",
  "timeline",
  "chart",
  "map",
  "form",
];
const statuses = ["", "todo", "doing", "done"];
const sorts = ["rank", "asc", "desc", "start"];

export function validView(value: unknown): value is SavedView {
  if (
    !value ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Reflect.ownKeys(value).length !==
      keys.length + Number(Object.hasOwn(value, "cover")) ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    return false;

  const { collectionId, name, layout, status, sort, cover } = value as Record<
    string,
    unknown
  >;
  return (
    typeof collectionId === "string" &&
    uuid.test(collectionId) &&
    typeof name === "string" &&
    name.trim().length > 0 &&
    name.length <= collectionViewLimits.name &&
    typeof layout === "string" &&
    layouts.includes(layout) &&
    (!Object.hasOwn(value, "cover") ||
      (layout === "gallery" &&
        typeof cover === "string" &&
        (cover === "none" || cover === "period" || uuid.test(cover)))) &&
    typeof status === "string" &&
    statuses.includes(status) &&
    typeof sort === "string" &&
    sorts.includes(sort)
  );
}
