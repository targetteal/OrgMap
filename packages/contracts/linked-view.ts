export const linkedLayouts = ["list", "board", "table", "agenda"] as const;
export type LinkedViewConfig = {
  collection: string | null;
  layout: (typeof linkedLayouts)[number];
  status: "" | "todo" | "doing" | "done";
  sort: "rank" | "asc" | "desc";
  person?: string;
  compact?: boolean;
  groupStatus?: boolean;
  hideStatus?: boolean;
  columns?: string[];
};
export const initialLink: LinkedViewConfig = {
  collection: null,
  layout: "list",
  status: "",
  sort: "rank",
};
export function readLinkedView(raw: unknown): LinkedViewConfig | undefined {
  if (typeof raw !== "string" || raw.length > 768) return;
  try {
    const v = JSON.parse(raw);
    if (
      !v ||
      Object.getPrototypeOf(v) !== Object.prototype ||
      Object.keys(v).some(
        (k) =>
          ![
            "layout",
            "collection",
            "sort",
            "status",
            "person",
            "compact",
            "groupStatus",
            "hideStatus",
            "columns",
          ].includes(k),
      ) ||
      ["compact", "groupStatus", "hideStatus"].some(
        (k) => k in v && typeof v[k] !== "boolean",
      ) ||
      ("person" in v && (typeof v.person !== "string" ||
        !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v.person))) ||
      ("columns" in v &&
        (!Array.isArray(v.columns) ||
          v.columns.length > 12 ||
          new Set(v.columns).size !== v.columns.length ||
          v.columns.some(
            (id: unknown) =>
              typeof id !== "string" ||
              !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id),
          ))) ||
      (v.collection !== null &&
        (typeof v.collection !== "string" ||
          !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v.collection))) ||
      !linkedLayouts.includes(v.layout) ||
      !["", "todo", "doing", "done"].includes(v.status) ||
      !["rank", "asc", "desc"].includes(v.sort)
    )
      return;
    return v;
  } catch {
    return;
  }
}
