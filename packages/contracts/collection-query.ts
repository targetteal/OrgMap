export const operators = {
  is: "É",
  not: "Não é",
  contains: "Contém",
  excludes: "Não contém",
  starts: "Começa com",
  ends: "Termina com",
  empty: "Está vazio",
  filled: "Está preenchido",
  gt: "Maior que",
  lt: "Menor que",
  gte: "Pelo menos",
  lte: "No máximo",
  before: "Antes de",
  after: "Depois de",
  today: "Hoje",
  next: "Próximos dias",
  last: "Últimos dias",
  me: "Sou eu",
} as const;
export type Condition = {
  field: string;
  op: keyof typeof operators;
  value: string;
};
export type Group = { join: "all" | "any"; rules: (Condition | Group)[] };
export type Ordering = { field: string; desc: boolean };
export type Query = {
  chart?: "horizontal" | "vertical" | "line" | "number" | "donut";
  filter?: Group;
  order?: Ordering[];
  group?: string;
  subgroup?: string;
  groups?: string[];
  hideEmpty?: boolean;
  date?: string;
  metric?: string;
  measure?: "count" | "sum" | "avg" | "min" | "max";
  dimension?: string;
  series?: string;
  cards?: string[];
  hidden?: string[];
  size?: "small" | "medium" | "large";
  ratio?: "wide" | "square" | "classic";
  fit?: boolean;
  tint?: string;
  cover?: string;
  opening?: "side" | "page";
  search?: string;
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
const field = (v: unknown) =>
  typeof v === "string" &&
  /^(?:[a-zA-Z]+|[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(v) &&
  v.length <= 40;
export function readQuery(raw: unknown): Query | undefined {
  if (typeof raw !== "string" || raw.length > 32000) return;
  try {
    const v: unknown = JSON.parse(raw);
    if (!object(v)) return;
    let count = 0;
    function group(g: unknown, depth = 1): boolean {
      return (
        depth <= 3 &&
        object(g) &&
        Object.keys(g).length === 2 &&
        (g.join === "all" || g.join === "any") &&
        Array.isArray(g.rules) &&
        g.rules.every(
          (r) =>
            ++count <= 50 &&
            object(r) &&
            ("join" in r
              ? group(r, depth + 1)
              : Object.keys(r).length === 3 &&
                field(r.field) &&
                typeof r.op === "string" &&
                Object.hasOwn(operators, r.op) &&
                typeof r.value === "string" &&
                r.value.length <= 500),
        )
      );
    }
    for (const [key, val] of Object.entries(v)) {
      if (key === "filter") {
        if (!group(val)) return;
      } else if (key === "order") {
        if (
          !Array.isArray(val) ||
          val.length > 12 ||
          !val.every(
            (o) =>
              object(o) &&
              Object.keys(o).length === 2 &&
              field(o.field) &&
              typeof o.desc === "boolean",
          )
        )
          return;
      } else if (["groups", "cards", "hidden"].includes(key)) {
        if (
          !Array.isArray(val) ||
          val.length > 150 ||
          new Set(val).size !== val.length ||
          !val.every((x) => typeof x === "string" && x.length <= 100)
        )
          return;
      } else if (key === "hideEmpty" || key === "fit") {
        if (typeof val !== "boolean") return;
      } else if (key === "search") {
        if (typeof val !== "string" || val.length > 500) return;
      } else if (
        [
          "group",
          "subgroup",
          "date",
          "metric",
          "dimension",
          "series",
          "tint",
          "cover",
        ].includes(key)
      ) {
        if (!field(val)) return;
      } else if (key === "chart") {
        if (
          typeof val !== "string" ||
          !["horizontal", "vertical", "line", "number", "donut"].includes(val)
        )
          return;
      } else if (
        key === "size" ||
        key === "ratio" ||
        key === "measure" ||
        key === "opening"
      ) {
        const choices = {
          size: ["small", "medium", "large"],
          ratio: ["wide", "square", "classic"],
          measure: ["count", "sum", "avg", "min", "max"],
          opening: ["side", "page"],
        };
        if (typeof val !== "string" || !choices[key].includes(val)) return;
      } else return;
    }
    return v as Query;
  } catch {
    return;
  }
}
