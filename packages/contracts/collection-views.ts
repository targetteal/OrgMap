export const collectionChartFormats = ["horizontal", "vertical", "donut", "line", "number"] as const;
export type CollectionChartFormat = typeof collectionChartFormats[number];

import {readQuery} from "./collection-query.js";
export type ViewConfig = {
  queryConfig?:string;
  chartFormat?: CollectionChartFormat;
  cover?: string;
  itemOpening?: "side" | "page";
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
  status: string;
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
      keys.length + Number(Object.hasOwn(value, "queryConfig")) + Number(Object.hasOwn(value, "cover")) + Number(Object.hasOwn(value, "chartFormat")) + Number(Object.hasOwn(value, "itemOpening")) ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    return false;

  const { collectionId, name, layout, status, sort, cover, chartFormat, itemOpening } = value as Record<
    string,
    unknown
  >;
  return (
    (!("queryConfig" in value)||!!readQuery(value.queryConfig)) &&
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
        (cover === "page" || cover === "none" || cover === "period" || uuid.test(cover)))) &&
    (!Object.hasOwn(value, "chartFormat") ||
      (layout === "chart" && collectionChartFormats.includes(chartFormat as CollectionChartFormat))) &&
    (!Object.hasOwn(value, "itemOpening") || itemOpening === "side" || itemOpening === "page") &&
    typeof status === "string" &&
    (statuses.includes(status) || uuid.test(status)) &&
    typeof sort === "string" &&
    sorts.includes(sort)
  );
}
