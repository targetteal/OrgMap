import {
  displayComputed,
  evaluateExpression,
  mapExpression,
  systemRefs,
  type Computed,
} from "../contracts/property-expression.js";
import {
  statusValue,
  statusChoices,
  type Field,
  type Row,
  type CollectionData,
} from "./collection-data.js";

const normalized = (name: string) => name.trim().toLocaleLowerCase("pt-BR");
export function expressionFields(fields: Field[]) {
  return [
    ...Object.entries(systemRefs).map(([id, label]) => ({ id, label })),
    ...fields
      .filter(
        (field) =>
          ![
            "button",
            "files",
            "createdAt",
            "createdBy",
            "editedAt",
            "editedBy",
            "sequence",
          ].includes(field.spec?.kind ?? ""),
      )
      .map(({ id, label }) => ({ id, label: label || "Sem nome" })),
  ];
}
export function compileRowExpression(
  source: string,
  fields: Field[],
  variables: string[] = [],
) {
  const entries = expressionFields(fields);
  return mapExpression(source, (name) => {
    if (variables.includes(name)) return name;
    const matches = entries.filter(
      (f) => normalized(f.label) === normalized(name) || f.id === name,
    );
    if (matches.length > 1)
      throw Error(
        "Há mais de uma propriedade chamada " + name + ". Escolha na lista.",
      );
    if (!matches.length) throw Error("Propriedade desconhecida: " + name);
    return matches[0].id;
  });
}
export function editExpression(source: string, fields: Field[]) {
  const entries = expressionFields(fields);
  return mapExpression(source, (id) => {
    const label = entries.find((f) => f.id === id)?.label;
    return label &&
      !label.includes("]") &&
      entries.filter((f) => normalized(f.label) === normalized(label))
        .length === 1
      ? label
      : id;
  });
}
export function expressionText(value: Computed) {
  return typeof value === "number"
    ? value.toLocaleString("pt-BR", { maximumFractionDigits: 8 })
    : displayComputed(value);
}
export function rowExpression(
  expression: string,
  row: Row,
  data: CollectionData,
  options: {
    variables?: Map<string, Computed>;
    now?: Date;
    resolve?: (field: Field) => Computed | undefined;
  } = {},
): Computed {
  const cache = new Map<string, Computed>(),
    busy = new Set<string>();
  function resolve(id: string): Computed {
    if (id === "name") return row.name;
    if (id === "status")
      return (
        statusChoices(data.statusOptions).find(
          (s) => s.id === statusValue(row, data.statusOptions),
        )?.label ?? ""
      );
    if (id === "period") return row.period?.split("/")[0] ?? null;
    if (id === "location") return row.location ?? null;
    if (id.startsWith("$")) {
      if (!options.variables?.has(id))
        throw Error("Variável indisponível: " + id);
      return options.variables.get(id)!;
    }
    if (cache.has(id)) return cache.get(id)!;
    if (busy.has(id) || busy.size > 16)
      throw Error("Fórmula circular ou com dependências demais.");
    const field = data.fields.find((f) => f.id === id);
    if (!field) throw Error("Propriedade indisponível.");
    busy.add(id);
    const value = read(field);
    cache.set(id, value);
    busy.delete(id);
    return value;
  }
  function read(field: Field): Computed {
    const spec = field.spec;
    const val = row.cells[field.id] ?? "";
    switch (spec?.kind) {
      case "formula": {
        if ("expression" in spec)
          return evaluateExpression(spec.expression, resolve, options.now);
        return evaluateExpression(
          "[" + spec.left + "] " + spec.operator + " [" + spec.right + "]",
          resolve,
          options.now,
        );
      }
      case "number":
        return val ? Number(val) : null;
      case "checkbox":
        return val === "true";
      case "select":
        return val ? spec.options[Number(val)] : null;
      case "multiSelect":
        return val ? val.split(",").map((i) => spec.options[Number(i)]) : [];
      case "status":
        return (
          statusChoices(data.statusOptions).find((s) => s.id === val)?.label ??
          null
        );
      case "date":
        return val ? val.split("/")[0] : null;
      case "duration": {
        if (!row.period) return null;
        const [a, b = a] = row.period.split("/");
        return (Date.parse(b) - Date.parse(a)) / 86400000 + 1;
      }
      case "person":
      case "relation":
      case "rollup":
      case "lookup": {
        const value = options.resolve?.(field);
        if (value === undefined)
          throw Error("Dados indisponíveis para " + field.label + ".");
        return value;
      }
      case "email":
      case "url":
      case "phone":
      case undefined:
        return val;
      default:
        throw Error("Propriedade incompatível: " + field.label);
    }
  }
  return evaluateExpression(expression, resolve, options.now);
}
