import { useRef, useState } from "react";
import { expressionFunctions } from "../../../../packages/contracts/property-expression";
import {
  expressionFields,
  compileRowExpression,
  editExpression,
} from "../../../../packages/content/row-expression";
import { type Field } from "./CollectionData";
import "./expressions.css";

const hints: Record<string, string> = {
  if: "if(condição, se verdadeiro, se falso)",
  dateAdd: 'dateAdd(data, quantidade, "days")',
  dateBetween: 'dateBetween(fim, início, "days")',
  formatDate: 'formatDate(data, "DD/MM/YYYY")',
  contains: "contains(texto ou lista, valor)",
  join: 'join(lista, ", ")',
  round: "round(número, casas decimais)",
  concat: 'concat("Texto", [Nome])',
  empty: "empty(valor)",
  sum: "sum(valores)",
  length: "length(texto ou lista)",
  and: "and(condição, condição)",
  or: "or(condição, condição)",
};
function completion(left: string) {
  const clean = left.replace(/"(?:[^"\\]|\\.)*"/g, " ");
  return clean.includes('"')
    ? ""
    : (clean.match(/(?:\[[^\]\n]*|[\p{L}_$][\p{L}\d_$]*)$/u)?.[0] ?? "");
}
export function ExpressionEditor({
  source,
  fields,
  variables = [],
  change,
  preview,
  label = "Expressão",
  placeholder = 'if(Status == "Concluído", "Pronto", "Revisar")',
}: {
  source: string;
  fields: Field[];
  variables?: string[];
  change: (expression: string) => void;
  preview?: (expression: string) => { name: string; value: string }[];
  label?: string;
  placeholder?: string;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(() =>
    source ? editExpression(source, fields) : "",
  );
  const [at, position] = useState(draft.length);
  const [selected, select] = useState(0);
  const [expanded, expand] = useState(false);
  const prefix = completion(draft.slice(0, at));
  const name = draft.slice(0, at).match(/([a-zA-Z]+)\([^()]*$/)?.[1] ?? "";
  const hint = Object.hasOwn(hints, name) ? hints[name] : "";
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "");
  const options = expressionFields(fields);
  const suggestions = [
    ...variables.map((v) => ({ label: v, insert: v, kind: "Variável" })),
    ...options.map((f) => ({
      label: f.label,
      insert:
        "[" +
        (f.label.includes("]") ||
        options.some(
          (other) =>
            other.id !== f.id && normalize(other.label) === normalize(f.label),
        )
          ? f.id
          : f.label) +
        "]",
      kind: "Propriedade",
    })),
    ...Object.keys(expressionFunctions).map((name) => ({
      label: name + "()",
      insert: name + "()",
      kind: "Função",
    })),
  ].filter((item) =>
    normalize(item.label).includes(normalize(prefix.replace(/^\[/, ""))),
  );
  const active = expanded;
  let result = "",
    error = "";
  if (draft.trim())
    try {
      result = compileRowExpression(draft, fields, variables);
      if (result.length > 2048) error = "Expressão longa demais.";
    } catch (e) {
      error = (e as Error).message;
    }
  function update(text: string, caret: number) {
    setDraft(text);
    position(caret);
    select(0);
    expand(!!completion(text.slice(0, caret)));
    try {
      change(compileRowExpression(text, fields, variables));
    } catch {
      change("");
    }
  }
  function insert(text: string) {
    const next =
      draft.slice(0, at - prefix.length) +
      text +
      draft.slice(input.current?.selectionEnd ?? at);
    const caret =
      at - prefix.length + text.length - Number(text.endsWith("()"));
    update(next, caret);
    expand(false);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(caret, caret);
    });
  }
  const rows = result && !error ? preview?.(result) : undefined;
  return (
    <div className="expr-editor">
      <textarea
        ref={input}
        aria-label={label}
        rows={3}
        spellCheck={false}
        maxLength={2048}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => update(e.target.value, e.target.selectionStart)}
        onSelect={(e) => position(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape" && expanded) {
            e.preventDefault();
            e.stopPropagation();
            expand(false);
            return;
          }
          if (!active || !suggestions.length) return;
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            const index =
              (selected +
                (e.key === "ArrowDown" ? 1 : -1) +
                suggestions.length) %
              suggestions.length;
            select(index);
            e.currentTarget.parentElement
              ?.querySelectorAll(".expr-suggestions button")
              [index]?.scrollIntoView({ block: "nearest" });
          }
          if (e.key === "Enter" && !e.shiftKey && suggestions[selected]) {
            e.preventDefault();
            e.stopPropagation();
            insert(suggestions[selected].insert);
          }
        }}
      />
      {hint && <small>{hint}</small>}
      <button
        type="button"
        aria-expanded={active}
        onClick={() => expand(!expanded)}
      >
        Propriedades e funções
      </button>
      {active && !!suggestions.length && (
        <div className="expr-suggestions">
          {suggestions.map((item, i) => (
            <button
              type="button"
              key={item.insert + i}
              aria-pressed={selected === i}
              onMouseDown={(e) => e.preventDefault()}
              title={
                item.kind === "Função"
                  ? hints[item.label.slice(0, -2)]
                  : undefined
              }
              onClick={() => insert(item.insert)}
            >
              {item.label}
              <small>{item.kind}</small>
            </button>
          ))}
        </div>
      )}
      {error && <small role="alert">{error}</small>}
      {!!rows?.length && (
        <output>
          <small>Prévia</small>
          {rows.map(({ name, value }, i) => (
            <div key={i}>
              <span>{name || "Item sem nome"}</span>
              <strong>{value || "—"}</strong>
            </div>
          ))}
        </output>
      )}
    </div>
  );
}
