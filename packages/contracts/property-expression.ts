import { validDateProperty } from "./collection-period.js";
// The expression language is deliberately closed. Neither JS evaluation nor
// object traversal is available, even for expressions received through Yjs.
export type Scalar = string | number | boolean | null;
export type Computed = Scalar | Scalar[];
export const expressionFunctions = {
  if: [3, 3],
  and: [2, 32],
  or: [2, 32],
  not: [1, 1],
  empty: [1, 1],
  length: [1, 1],
  contains: [2, 2],
  first: [1, 1],
  last: [1, 1],
  join: [2, 2],
  list: [0, 32],
  sum: [1, 32],
  min: [1, 32],
  max: [1, 32],
  round: [1, 2],
  abs: [1, 1],
  format: [1, 1],
  concat: [1, 32],
  lower: [1, 1],
  upper: [1, 1],
  trim: [1, 1],
  now: [0, 0],
  today: [0, 0],
  dateAdd: [2, 3],
  dateBetween: [2, 3],
  formatDate: [1, 2],
} as const;
type Tree = { value: Scalar } | { ref: string } | { op: string; args: Tree[] };
const powers = new Map(
  Object.entries({
    "||": 1,
    "&&": 2,
    "==": 3,
    "!=": 3,
    ">": 4,
    "<": 4,
    ">=": 4,
    "<=": 4,
    "+": 5,
    "-": 5,
    "*": 6,
    "/": 6,
    "%": 6,
  }),
);
export const systemRefs = {
  name: "Nome",
  status: "Status",
  period: "Período",
  location: "Localização",
};
export const isRef = (id: string) =>
  Object.hasOwn(systemRefs, id) ||
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ||
  /^\$[\p{L}_][\p{L}\d_]{0,31}$/u.test(id);

function read(source: string, resolve: (ref: string) => string) {
  if (!source.trim()) throw Error("Digite uma expressão.");
  if (source.length > 2048) throw Error("Limite de 2.048 caracteres.");
  const tokens: { raw: string; at: number }[] = [];
  const lex =
    /\s+|"(?:[^"\\\n\r]|\\.)*"|\[[^\]\n\r]+\]|[\p{L}_$][\p{L}\d_$]*|\d+(?:\.\d+)?|==|!=|>=|<=|&&|\|\||[()+\-*/%,<>!]/uy;
  for (let at = 0; at < source.length;) {
    lex.lastIndex = at;
    const match = lex.exec(source);
    if (!match) throw Error("Confira o caractere na posição " + (at + 1) + ".");
    const raw = match[0];
    if (raw.trim()) tokens.push({ raw, at });
    if (tokens.length > 256)
      throw Error("Divida a expressão em fórmulas menores.");
    at = lex.lastIndex;
  }
  const refs = new Set<string>();
  let index = 0;
  const peek = () => tokens[index]?.raw ?? "";
  function take(token: string) {
    if (peek() !== token) return false;
    index++;
    return true;
  }
  function need(token: string) {
    if (!take(token))
      throw Error(
        "Esperava “" +
          token +
          "” na posição " +
          ((tokens[index]?.at ?? source.length) + 1) +
          ".",
      );
  }
  const replacements: { start: number; end: number; value: string }[] = [];
  function literal(token: string): string {
    try {
      if (!token.startsWith('"')) throw Error();
      return JSON.parse(token);
    } catch {
      throw Error("Texto inválido. Use aspas duplas.");
    }
  }
  function reference(name: string, start: number): Tree {
    const id = resolve(name);
    refs.add(id);
    const last = tokens[index - 1];
    replacements.push({
      start,
      end: last.at + last.raw.length,
      value: "[" + id + "]",
    });
    return { ref: id };
  }
  function parse(depth = 0, min = 0): Tree {
    if (depth > 24) throw Error("Muitos níveis de parênteses.");
    const token = tokens[index++];
    if (!token) throw Error("Falta um valor no final.");
    const t = token.raw;
    let left: Tree;
    if (t === "(") {
      left = parse(depth + 1);
      need(")");
    } else if (t === "-" || t === "!")
      left = { op: t === "-" ? "neg" : "not", args: [parse(depth + 1, 7)] };
    else if (t.startsWith('"')) left = { value: literal(t) };
    else if (t.startsWith("[")) left = reference(t.slice(1, -1), token.at);
    else if (/^\d/.test(t)) {
      const value = Number(t);
      if (!Number.isFinite(value)) throw Error("Número inválido.");
      left = { value };
    } else if (["true", "false", "null"].includes(t))
      left = { value: JSON.parse(t) };
    else if (take("(")) {
      if (t === "prop") {
        const name = literal(peek());
        index++;
        need(")");
        left = reference(name, token.at);
      } else {
        if (!Object.hasOwn(expressionFunctions, t))
          throw Error("Função desconhecida: " + t);
        const args: Tree[] = [];
        if (!take(")")) {
          do {
            args.push(parse(depth + 1));
          } while (take(","));
          need(")");
        }
        const [low, high] =
          expressionFunctions[t as keyof typeof expressionFunctions];
        if (args.length < low || args.length > high)
          throw Error(
            t +
              " espera " +
              (low === high ? low : low + " a " + high) +
              " argumentos.",
          );
        left = { op: t, args };
      }
    } else if (/^[\p{L}_$]/u.test(t)) left = reference(t, token.at);
    else throw Error("Falta um valor na posição " + (token.at + 1) + ".");
    while ((powers.get(peek()) ?? -1) >= min) {
      const op = peek();
      index++;
      left = { op, args: [left, parse(depth + 1, powers.get(op)! + 1)] };
    }
    return left;
  }
  const tree = parse();
  if (peek())
    throw Error(
      "Confira “" + peek() + "” na posição " + (tokens[index].at + 1) + ".",
    );
  for (const { start, end, value } of replacements.reverse())
    source = source.slice(0, start) + value + source.slice(end);
  return { tree, source, refs: [...refs] };
}
export function mapExpression(
  source: string,
  resolve: (name: string) => string,
) {
  return read(source, resolve).source;
}
export function parseExpression(source: string) {
  return read(source, (ref) => {
    if (!isRef(ref)) throw Error("Referência inválida: " + ref);
    return ref;
  });
}
export function validExpression(
  source: unknown,
  variables = false,
): source is string {
  if (typeof source !== "string") return false;
  try {
    const parsed = parseExpression(source);
    return (
      parsed.source === source &&
      (variables || parsed.refs.every((id) => !id.startsWith("$")))
    );
  } catch {
    return false;
  }
}
export function displayComputed(value: Computed): string {
  return Array.isArray(value)
    ? value.join(", ")
    : typeof value === "boolean"
      ? value
        ? "Sim"
        : "Não"
      : String(value ?? "");
}
function numeric(x: Computed) {
  if (typeof x === "number" && Number.isFinite(x)) return x;
  if (typeof x === "string" && x.trim() && Number.isFinite(Number(x)))
    return Number(x);
  throw Error("Esperava um número.");
}
function time(x: Computed) {
  if (typeof x !== "string" || x.includes("/") || !validDateProperty(x))
    throw Error("Esperava uma data.");
  const ms = Date.parse(x.length === 10 ? x + "T00:00:00Z" : x + ":00Z");
  if (!Number.isFinite(ms)) throw Error("Data inválida.");
  return ms;
}
function interval(unit: Computed | undefined) {
  if (unit === undefined || unit === "days") return 86400000;
  if (unit === "hours") return 3600000;
  if (unit === "minutes") return 60000;
  if (unit === "weeks") return 604800000;
  throw Error('Unidade esperada: "minutes", "hours", "days" ou "weeks".');
}
export function evaluateExpression(
  source: string,
  resolve: (ref: string) => Computed,
  now = new Date(),
): Computed {
  function visit(tree: Tree): Computed {
    const result = walk(tree);
    if (typeof result === "number" && !Number.isFinite(result))
      throw Error("Resultado numérico indefinido.");
    if (
      (Array.isArray(result) && result.length > 1024) ||
      displayComputed(result).length > 8192
    )
      throw Error("Resultado muito longo.");
    return result;
  }
  function walk(tree: Tree): Computed {
    if ("value" in tree) return tree.value;
    if ("ref" in tree) return resolve(tree.ref);
    const { args, op } = tree;
    if (op === "if") return visit(args[0]) ? visit(args[1]) : visit(args[2]);
    if (op === "&&" || op === "and") return args.every((a) => !!visit(a));
    if (op === "||" || op === "or") return args.some((a) => !!visit(a));
    const all = args.map(visit),
      [a, b, c] = all;
    const text = displayComputed;
    switch (op) {
      case "empty":
        return a === null || a === "" || (Array.isArray(a) && !a.length);
      case "not":
        return !a;
      case "neg":
        return -numeric(a);
      case "==":
        return a === b;
      case "!=":
        return a !== b;
      case ">":
      case "<":
      case ">=":
      case "<=": {
        if (a === null || b === null || a === "" || b === "") return false;
        const x =
          typeof a === "number" || typeof b === "number" ? numeric(a) : text(a);
        const y =
          typeof a === "number" || typeof b === "number" ? numeric(b) : text(b);
        return op === ">"
          ? x > y
          : op === "<"
            ? x < y
            : op === ">="
              ? x >= y
              : x <= y;
      }
      case "+":
        return typeof a === "string" || typeof b === "string"
          ? text(a) + text(b)
          : numeric(a) + numeric(b);
      case "-":
        return numeric(a) - numeric(b);
      case "*":
        return numeric(a) * numeric(b);
      case "/":
      case "%":
        if (!numeric(b)) throw Error("Divisão por zero.");
        return op === "/" ? numeric(a) / numeric(b) : numeric(a) % numeric(b);
      case "format":
        return text(a);
      case "concat":
        return all.map(text).join("");
      case "trim":
        return text(a).trim();
      case "upper":
        return text(a).toLocaleUpperCase("pt-BR");
      case "lower":
        return text(a).toLocaleLowerCase("pt-BR");
      case "first":
      case "last":
        return (
          (Array.isArray(a) ? a : text(a)).at(op === "first" ? 0 : -1) ?? null
        );
      case "length":
        return Array.isArray(a) ? a.length : Array.from(text(a)).length;
      case "contains":
        return Array.isArray(a)
          ? a.some((x) => x === b)
          : text(a).includes(text(b));
      case "list":
        return all.flat();
      case "join":
        if (!Array.isArray(a)) throw Error("join requer uma lista.");
        if ((a.length - 1) * text(b).length > 8192)
          throw Error("Resultado muito longo.");
        return a.join(text(b));
      case "sum":
      case "min":
      case "max": {
        const nums = all.flat().map(numeric);
        return op === "sum"
          ? nums.reduce((x, y) => x + y, 0)
          : nums.length
            ? op === "min"
              ? Math.min(...nums)
              : Math.max(...nums)
            : null;
      }
      case "abs":
        return Math.abs(numeric(a));
      case "round":
        return Number(
          numeric(a).toFixed(
            Math.max(0, Math.min(10, b === undefined ? 0 : numeric(b))),
          ),
        );
      case "today":
      case "now":
        return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, op === "today" ? 10 : 16);
      case "dateBetween":
        return Math.trunc((time(a) - time(b)) / interval(c));
      case "dateAdd": {
        const date = new Date(time(a) + numeric(b) * interval(c));
        if (
          !Number.isFinite(date.valueOf()) ||
          date.getUTCFullYear() < 1000 ||
          date.getUTCFullYear() > 9999
        )
          throw Error("Data fora do intervalo.");
        return date
          .toISOString()
          .slice(
            0,
            text(a).length === 10 && c !== "hours" && c !== "minutes" ? 10 : 16,
          );
      }
      case "formatDate": {
        const d = new Date(time(a)).toISOString();
        return (b === undefined ? "DD/MM/YYYY" : text(b)).replace(
          /YYYY|MM|DD|HH|mm/g,
          (k) =>
            ({
              YYYY: d.slice(0, 4),
              MM: d.slice(5, 7),
              DD: d.slice(8, 10),
              HH: d.slice(11, 13),
              mm: d.slice(14, 16),
            })[k]!,
        );
      }
    }
    throw Error("Operação inválida.");
  }
  return visit(parseExpression(source).tree);
}
