import { formulaOperand } from "./CollectionRollup";
import { parseRelationAddress } from "../../../../packages/contracts/collection-property";
import { useDirectoryStatus } from "./RelationLibrary";
import { Fragment, useState } from "react";
import {
  ArrowUpRight,
  Sigma,
  Plus,
  Type,
  Hash,
  SquareCheck,
  Link2,
  CalendarDays,
  FunctionSquare,
} from "lucide-react";
import type {
  RollupSpec,
  PropertySpec,
} from "../../../../packages/contracts/collection-property";
import { collectionLimits, type Row, type Field } from "./CollectionData";
import { useRelations, relationRows } from "./CollectionRelations";
import {
  RollupSettings,
  RollupDescription,
  RollupCell,
} from "./RollupControls";
import { calculateRollup, type CollectionIndex } from "./CollectionRollup";
import { RelationPicker } from "./RelationPicker";
const labels = {
  text: "Texto",
  number: "Número",
  checkbox: "Caixa de seleção",
  relation: "Relação com item",
  duration: "Duração em dias",
  formula: "Fórmula",
  rollup: "Agregação",
};
const icons = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  relation: Link2,
  duration: CalendarDays,
  formula: FunctionSquare,
  rollup: Sigma,
};
const operators = ["+", "-", "*", "/"] as const;
export function fieldValue(
  field: Field,
  row: Row,
  rows: Row[],
  collections: CollectionIndex,
  id: string,
) {
  const value = row.cells[field.id] ?? "",
    spec = field.spec;
  if (!spec) return value;
  switch (spec.kind) {
    case "rollup":
      return (
        calculateRollup(spec, collections, id, row.id)?.text ??
        "Origem indisponível"
      );
    case "relation":
      return !value
        ? ""
        : (rows.find((r) => r.id === value)?.name ?? "Item indisponível");
    case "checkbox":
      return value === "true" ? "Sim" : "Não";
    case "duration": {
      if (!row.period) return "";
      const [from, to = from] = row.period.split("/");
      return String((Date.parse(to) - Date.parse(from)) / 86400000 + 1);
    }
    case "number":
      return value;
    case "formula": {
      const a = formulaOperand(collections, id, row, spec.left);
      const b = formulaOperand(collections, id, row, spec.right);
      if (typeof a === "string") return a;
      if (typeof b === "string") return b;
      if (a === undefined || b === undefined) return "";
      const result =
        spec.operator === "+"
          ? +a + +b
          : spec.operator === "-"
            ? +a - +b
            : spec.operator === "*"
              ? +a * +b
              : +a / +b;
      return Number.isFinite(result)
        ? result.toLocaleString("pt-BR", { maximumFractionDigits: 6 })
        : "Indefinido";
    }
  }
}
export function PropertyCell({
  field,
  rows,
  row,
  label,
  value,
  save,
}: {
  field: Field;
  rows: Row[];
  row?: Row;
  label: string;
  value: string;
  save: (v: string) => void;
}) {
  const { id, collections, open } = useRelations();
  switch (field.spec?.kind) {
    case "rollup":
      return row ? (
        <RollupCell spec={field.spec} rowId={row.id} label={label} />
      ) : null;
    case "formula":
    case "duration":
      return row ? (
        <output aria-label={label}>
          {fieldValue(field, row, rows, collections, id) || "—"}
        </output>
      ) : null;
    case "checkbox":
      return (
        <input
          type="checkbox"
          aria-label={label}
          checked={value === "true"}
          onChange={(e) => save(String(e.target.checked))}
        />
      );
    case "relation": {
      const collectionId = field.spec.collectionId ?? id;
      const options = relationRows(field, rows, collections);
      const target = options.find((r) => r.id === value);
      const external =
        field.spec.collectionId && field.spec.collectionId !== id;
      const title = external
        ? (collections.get(collectionId)?.title ?? "Base de dados indisponível")
        : "";
      return (
        <span className="cr-cell" title={title}>
          <RelationPicker
            {...{ label, value, save }}
            rows={options}
            selfId={external ? undefined : row?.id}
          />
          {open && target && row && (
            <button
              type="button"
              className="cr-open"
              title="Abrir item relacionado"
              aria-label={
                "Abrir item relacionado · " + (target.name || "Item sem nome")
              }
              onClick={() => open({ collectionId, rowId: value })}
            >
              <ArrowUpRight size={16} />
            </button>
          )}
        </span>
      );
    }
    case "number":
      return (
        <input
          aria-label={label}
          type="number"
          step="any"
          value={value}
          placeholder="—"
          onChange={(e) => {
            if (!e.target.validity.badInput) save(e.target.value);
          }}
        />
      );
    default:
      return (
        <input
          aria-label={label}
          maxLength={collectionLimits.value}
          value={value}
          placeholder="—"
          onChange={(e) => save(e.target.value)}
        />
      );
  }
}
export function PropertySettings({
  fields,
  rename,
  revise,
  add,
}: {
  fields: Field[];
  revise: (id: string, prev: RollupSpec, next: RollupSpec | null) => boolean;
  rename: (id: string, name: string) => void;
  add: (name: string, spec?: PropertySpec) => void;
}) {
  const { collections, id: source } = useRelations();
  const directory = useDirectoryStatus();
  const local = [...collections].filter(
    ([id]) => id !== source && !parseRelationAddress(id),
  );
  const remote = [...collections].filter(([id]) => parseRelationAddress(id));
  const [editing, setEditing] = useState<{ id: string; spec: RollupSpec }>();
  const [confirming, confirmRemoval] = useState(false);
  const [target, link] = useState("");
  const [kind, choose] = useState<keyof typeof labels>("text");
  const [left, setLeft] = useState(""),
    [right, setRight] = useState(""),
    [operator, op] = useState<(typeof operators)[number]>("+");
  const numeric = fields.filter(({ spec }) =>
    spec?.kind === "number" || (spec?.kind === "rollup" && spec.operation !== "percent")
  );
  const operand = (side: string, value: string, set: (v: string) => void) => (
    <select
      aria-label={side}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">Escolha o número</option>
      {numeric.map((f) => (
        <option key={f.id} value={f.id}>
          {f.label}
        </option>
      ))}
    </select>
  );
  return (
    <section className="cv-properties" aria-label="Propriedades da base de dados">
      {fields.map((field, index) => {
        const spec = field.spec;
        const operandName = (id: string) =>
          fields.find((f) => f.id === id)?.label || "Indisponível";
        const type = field.spec?.kind ?? "text",
          Icon = icons[type];
        return (
          <Fragment key={field.id}>
            <label>
              <Icon size={15} />
              <input
                aria-label={"Nome da propriedade " + (index + 1)}
                placeholder="Propriedade sem nome"
                value={field.label}
                maxLength={collectionLimits.label}
                onChange={(event) => rename(field.id, event.target.value)}
              />
              <small>{labels[type]}</small>
              {spec?.kind === "rollup" && <RollupDescription spec={spec} />}
              {spec?.kind === "relation" && spec.collectionId && (
                <small className="cv-expression">
                  ↗{" "}
                  {collections.get(spec.collectionId)?.title ??
                    "Base de dados indisponível"}
                </small>
              )}
              {spec?.kind === "formula" && (
                <small className="cv-expression">
                  {operandName(spec.left)}{" "}
                  {spec.operator === "*" ? "×" : spec.operator}{" "}
                  {operandName(spec.right)}
                </small>
              )}
            </label>
            {spec?.kind === "rollup" && (
              <section className="ru-edit">
                {editing?.id === field.id ? (
                  <>
                    {JSON.stringify(editing.spec) !== JSON.stringify(spec) ? (
                      <p role="alert">
                        O cálculo mudou em outra sessão. Feche e abra de novo
                        para revisar.
                      </p>
                    ) : confirming ? (
                      <>
                        <p>
                          Remover esta coluna calculada? Os itens de origem
                          serão mantidos.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            if (revise(field.id, editing.spec, null))
                              setEditing(undefined);
                          }}
                        >
                          Confirmar remoção
                        </button>
                      </>
                    ) : (
                      <>
                        <RollupSettings
                          initial={editing.spec}
                          add={(_, next) => {
                            if (revise(field.id, editing.spec, next))
                              setEditing(undefined);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => confirmRemoval(true)}
                        >
                          Remover agregação
                        </button>
                      </>
                    )}
                    <button type="button" onClick={() => setEditing(undefined)}>
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={"Editar cálculo de " + field.label}
                    onClick={() => {
                      confirmRemoval(false);
                      setEditing({ id: field.id, spec });
                    }}
                  >
                    Editar cálculo
                  </button>
                )}
              </section>
            )}
          </Fragment>
        );
      })}
      {editing &&
      fields.some((f) => f.id === editing.id) ? null : fields.length <
        collectionLimits.fields ? (
        <div>
          <select
            aria-label="Tipo da propriedade"
            value={kind}
            onChange={(e) => choose(e.target.value as keyof typeof labels)}
          >
            {Object.entries(labels).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {kind === "relation" && (
            <label className="cr-target">
              Base de dados relacionada
              <select value={target} onChange={(e) => link(e.target.value)}>
                <option value="">Esta base de dados</option>
                {target && !collections.has(target) && (
                  <option disabled value={target}>
                    Base de dados indisponível
                  </option>
                )}
                {!!local.length && (
                  <optgroup label="Nesta página">
                    {local.map(([id, data]) => (
                      <option key={id} value={id}>
                        {data.title || "Base de dados sem título"} ·{" "}
                        {[...collections.keys()].indexOf(id) + 1}
                      </option>
                    ))}
                  </optgroup>
                )}
                {!!remote.length && (
                  <optgroup label="Outras páginas">
                    {remote.map(([id, data]) => (
                      <option key={id} value={id}>
                        {data.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
          )}
          {(kind === "relation" || kind === "rollup") &&
            directory === "loading" && (
              <small role="status">Buscando bases de dados em outras páginas…</small>
            )}
          {(kind === "relation" || kind === "rollup") &&
            directory === "error" && (
              <small role="status">
                Outras páginas indisponíveis. Tentaremos de novo ao reconectar.
              </small>
            )}
          {kind === "relation" && parseRelationAddress(target) && (
            <small>
              Somente quem tem acesso à outra página pode ver os itens
              vinculados.
            </small>
          )}
          {kind === "formula" &&
            (numeric.length ? (
              <>
                {operand("Primeiro valor", left, setLeft)}
                <select
                  aria-label="Operação"
                  value={operator}
                  onChange={(e) => op(e.target.value as typeof operator)}
                >
                  {operators.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
                {operand("Segundo valor", right, setRight)}
              </>
            ) : (
              <small>Adicione uma propriedade numérica para calcular.</small>
            ))}
          {kind === "rollup" ? (
            <RollupSettings add={add} />
          ) : (
            <button
              type="button"
              disabled={
                (kind === "relation" && !!target && !collections.has(target)) ||
                (kind === "formula" &&
                  (!numeric.some((f) => f.id === left) ||
                    !numeric.some((f) => f.id === right)))
              }
              onClick={() => {
                const spec =
                  kind === "text"
                    ? undefined
                    : kind === "formula"
                      ? { kind, left, right, operator }
                      : kind === "relation" && target
                        ? { kind, collectionId: target }
                        : { kind };
                const title =
                  kind === "relation" && target
                    ? collections.get(target)?.title
                    : "";
                add(
                  title?.slice(0, collectionLimits.label) ||
                    labels[kind] + " " + (fields.length + 1),
                  spec,
                );
              }}
            >
              <Plus size={14} />
              Adicionar propriedade
            </button>
          )}
        </div>
      ) : (
        <small>Limite de {collectionLimits.fields} propriedades.</small>
      )}
    </section>
  );
}
