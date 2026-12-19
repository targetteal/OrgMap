import { useLayoutEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, ChevronRight, Sigma, X, Plus } from "lucide-react";
import type { RollupSpec, RollupSource } from "../../../../packages/contracts/collection-property";
import {
  calculations,
  calculateRollup,
  displayNumber,
  needsField,
  resolveSource,
  rollupLabel,
  sources,
  type Calculation,
} from "./CollectionRollup";
import { collectionLimits, statuses } from "./CollectionData";
import { useRelations } from "./CollectionRelations";
import "./rollup.css";

function SourceName({ spec }: { spec: RollupSpec }) {
  const { collections, id } = useRelations();
  return (
    <>
      {sources(collections, id).find(
        (o) =>
          o.collectionId === spec.collectionId &&
          o.relationId === spec.relationId,
      )?.label ?? "Origem indisponível"}
    </>
  );
}
export function RollupDescription({ spec }: { spec: RollupSpec }) {
  const { collections, id } = useRelations();
  const source = resolveSource(spec, collections, id);
  return (
    <small className="cv-expression">
      {source ? (
        <>
          <SourceName spec={spec} /> ·{" "}
          {[source.field?.label, calculations[spec.operation]]
            .filter(Boolean)
            .join(" · ")}
        </>
      ) : (
        "Origem indisponível"
      )}
    </small>
  );
}
export function RollupSettings({
  add,
  initial,
}: {
  initial?: RollupSpec;
  add: (name: string, spec: RollupSpec) => void;
}) {
  const { collections, id } = useRelations();
  const options = sources(collections, id);
  const [key, pick] = useState(
    initial ? initial.collectionId + "/" + initial.relationId : "",
  );
  const [operation, choose] = useState<Calculation>(
    initial?.operation ?? "count",
  );
  const [fieldId, select] = useState(
    initial && "fieldId" in initial ? initial.fieldId : "",
  );
  const [extra, chooseExtra] = useState<RollupSource[]>(initial?.additional ?? []);
  const extras = options.filter(o => o.collectionId !== key.split("/")[0]);
  const entry = options.find(
    (o) => o.collectionId + "/" + o.relationId === key,
  );
  const numbers =
    entry?.data.fields.filter((f) => f.spec?.kind === "number") ?? [];
  const spec: RollupSpec | undefined = entry
    ? {
        kind: "rollup",
        collectionId: entry.collectionId,
        relationId: entry.relationId,
        ...(needsField(operation) ? { operation, fieldId } : { operation }),
        ...(extra.length ? { additional: extra } : {}),
      }
    : undefined;
  const complete = extra.every(source => !needsField(operation) || !!source.fieldId);
  const ready = spec && complete && resolveSource(spec, collections, id);
  const sample =
    ready && spec
      ? collections
          .get(id)
          ?.rows.find(
            (row) =>
              calculateRollup(spec, collections, id, row.id)?.rows.length,
          )
      : undefined;
  const result =
    sample && spec
      ? calculateRollup(spec, collections, id, sample.id)
      : undefined;
  return (
    <section className="ru-settings" aria-label="Configurar agregação">
      {options.length === 0 ? (
        <p>
          Crie uma propriedade de relação que aponte para esta base de dados. Depois,
          use os itens vinculados para calcular um resultado.
        </p>
      ) : (
        <>
          <label>
            Relação recebida
            <select
              value={key}
              onChange={(e) => {
                pick(e.target.value);
                select("");
                choose("count");
                chooseExtra([]);
              }}
            >
              <option value="">Escolha a origem</option>
              {key && !entry && (
                <option value={key} disabled>
                  Origem indisponível
                </option>
              )}
              {options.map((o) => (
                <option
                  key={o.collectionId + o.relationId}
                  value={o.collectionId + "/" + o.relationId}
                >
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {entry && (
            <>
              <label>
                Cálculo
                <select
                  value={operation}
                  onChange={(e) => { choose(e.target.value as Calculation); chooseExtra([]); }}
                >
                  {(Object.keys(calculations) as Calculation[]).map((op) => (
                    <option
                      key={op}
                      value={op}
                      disabled={needsField(op) && !numbers.length}
                    >
                      {calculations[op]}
                    </option>
                  ))}
                </select>
              </label>
              {!numbers.length && (
                <small>
                  Adicione uma propriedade numérica na origem para somar ou
                  calcular a média.
                </small>
              )}
              {needsField(operation) && (
                <label>
                  Propriedade numérica
                  <select
                    value={fieldId}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">Escolha uma propriedade</option>
                    {numbers.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label || "Sem nome"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!!extras.length && <fieldset>
                <legend>Outras origens autorizadas</legend>
                {extras.map(option => {
                  const value = option.collectionId + "/" + option.relationId;
                  const selected = extra.find(source => source.collectionId + "/" + source.relationId === value);
                  const fields = option.data.fields.filter(field => field.spec?.kind === "number");
                  return <div key={value}>
                    <label>
                      <input type="checkbox" checked={!!selected}
                        disabled={(!selected && (extra.length >= 8 || extra.some(source => source.collectionId === option.collectionId))) ||
                          (needsField(operation) && !fields.length)}
                        onChange={event => {
                          chooseExtra(event.target.checked
                            ? [...extra, { collectionId: option.collectionId, relationId: option.relationId,
                              ...(needsField(operation) && fields.length === 1 ? { fieldId: fields[0].id } : {}) }]
                            : extra.filter(source => source !== selected));
                        }} />
                      {option.label}
                    </label>
                    {selected && needsField(operation) && <label>
                      Valor em {option.label}
                      <select value={selected.fieldId ?? ""}
                        onChange={event => chooseExtra(extra.map(source => source === selected
                          ? { ...source, fieldId: event.target.value } : source))}>
                        <option value="">Escolha a propriedade</option>
                        {fields.map(field => <option key={field.id} value={field.id}>{field.label}</option>)}
                      </select>
                    </label>}
                  </div>;
                })}
              </fieldset>}
              {ready && (
                <div className="ru-sample" role="status">
                  {sample && result ? (
                    <>
                      <span>{sample.name || "Item sem nome"}</span>
                      <strong>{result.text}</strong>
                    </>
                  ) : (
                    "Ainda não há itens vinculados."
                  )}
                </div>
              )}
            </>
          )}
          <button
            type="button"
            disabled={!ready}
            onClick={() => {
              if (ready && spec)
                add(
                  rollupLabel(spec, ready.data).slice(
                    0,
                    collectionLimits.label,
                  ),
                  spec,
                );
            }}
          >
            {initial ? (
              "Salvar cálculo"
            ) : (
              <>
                <Plus size={15} />
                Adicionar agregação
              </>
            )}
          </button>
        </>
      )}
    </section>
  );
}
export function RollupCell({
  spec,
  rowId,
  label,
}: {
  spec: RollupSpec;
  rowId: string;
  label: string;
}) {
  const { id, collections, open } = useRelations();
  const result = calculateRollup(spec, collections, id, rowId);
  const panel = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [expanded, show] = useState(false);
  const valid = !!result;
  useLayoutEffect(() => {
    if (!valid) show(false);
    else if (expanded) panel.current?.showModal();
  }, [expanded, valid]);
  if (!result) return <output aria-label={label}>Origem indisponível</output>;
  const { rows, field, text, done, used } = result;
  const progress = spec.operation === "percent" && rows.length > 0;
  return (
    <>
      <button
        type="button"
        className="ru-value"
        aria-haspopup="dialog"
        aria-label={label + " · " + text + " · Ver cálculo"}
        onClick={() => {
          show(true);
        }}
      >
        {progress && (
          <span className="ru-track" aria-hidden>
            <span style={{ width: (100 * done) / rows.length + "%" }} />
          </span>
        )}
        <span>{text}</span>
        <ChevronRight size={14} />
      </button>
      {expanded && (
        <dialog
          className="ru-detail"
          ref={panel}
          aria-labelledby={title}
          onClose={() => show(false)}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <header>
            <Sigma size={18} />
            <h3 id={title}>
              {calculations[spec.operation]}
              {field ? " · " + field.label : ""}
            </h3>
            <button
              type="button"
              aria-label="Fechar cálculo"
              onClick={() => panel.current?.close()}
            >
              <X size={17} />
            </button>
          </header>
          <div className="ru-total">
            <div>
              <strong>{text}</strong>
              <small>
                {field
                  ? used + " de " + rows.length + " com valor"
                  : done + " de " + rows.length + " concluídos"}
              </small>
            </div>
            <div>
              <SourceName spec={spec} />
            </div>
          </div>
          <div className="ru-list">
            {!rows.length && <p>Nenhum item vinculado.</p>}
            {result.contributions.map(({ row: r, collectionId, fieldId }, index) => (
              <button
                key={collectionId + "/" + r.id + "/" + index}
                type="button"
                onClick={() => {
                  panel.current?.close();
                  open?.({ collectionId, rowId: r.id });
                }}
              >
                <i data-stage={r.status} />
                <span>{r.name || "Item sem nome"}</span>
                <small>
                  {field
                    ? r.cells[fieldId ?? field.id]
                      ? displayNumber(+r.cells[fieldId ?? field.id])
                      : "Sem valor"
                    : statuses.find((s) => s.id === r.status)?.label}
                </small>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        </dialog>
      )}
    </>
  );
}
