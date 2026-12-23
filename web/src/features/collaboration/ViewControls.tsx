import {useId} from "react";
import {LayoutChoice} from "./LayoutChoice";
import {
  Plus,
  X,
  ArrowDown,
  ArrowUp,
  GripVertical,
  Filter,
  ArrowDownUp,
  Layers,
  CalendarDays,
  ChartColumn,
  LayoutGrid,
} from "lucide-react";
import {
  operators,
  type Query,
  type Group,
  type Condition,
} from "../../../../packages/contracts/collection-query";
import { numeric, type Column } from "./ViewEngine";
import type { Field } from "./CollectionData";
import "./view-controls.css";

type Item = { id: string; label: string };
export function Pick({
  items,
  value,
  label,
  onPick,
}: {
  items: Item[];
  value: string;
  label: string;
  onPick: (id: string) => void;
}) {
  return <LayoutChoice label={label} selected={value} options={items.map(({id,label})=>[id,label])} placeholder="Indisponível" onChange={onPick}/>;
}
const menu = (items: Record<string, string>) =>
  Object.entries(items).map(([id, label]) => ({ id, label }));
const none = { id: "", label: "Nenhum" };
const noValue = ["empty", "filled", "today", "me"];
function ops(c: Column): (keyof typeof operators)[] {
  const list: (keyof typeof operators)[] = ["is", "not"];
  if (c.kind === "date") list.push("today", "next", "last", "before", "after");
  else if (numeric(c)) list.push("gt", "lt", "gte", "lte");
  else if (c.kind === "person") list.push("me");
  else if (!c.options) list.push("contains", "excludes", "starts", "ends");
  return [...list, "empty", "filled"];
}
export function FilterGroup({
  group,
  cols,
  update,
  depth = 1,
}: {
  group: Group;
  cols: Column[];
  update: (g: Group) => void;
  depth?: number;
}) {
  const { rules, join } = group;
  const change = (i: number, next?: Condition | Group) => {
    const list = [...rules];
    if (next) list[i] = next;
    else list.splice(i, 1);
    update({ ...group, rules: list });
  };
  const initial = (c: Column): Condition => ({
    field: c.id,
    op: c.options ? "is" : c.kind === "date" ? "today" : "filled",
    value: c.options?.[0]?.id ?? "",
  });
  return (
    <div className="vq-filter">
      {rules.length > 1 && (
        <div className="vq-line">
          <span>Corresponder a</span>
          <Pick
            label="Combinar condições"
            items={menu({ all: "Todas (E)", any: "Qualquer (OU)" })}
            value={join}
            onPick={(v) =>
              update({ ...group, join: v === "all" ? "all" : "any" })
            }
          />
        </div>
      )}
      {rules.map((r, i) => {
        const c = "field" in r ? cols.find((v) => v.id === r.field) : undefined;
        return (
          <div key={i} className="vq-condition">
            <button
              type="button"
              className="vq-remove"
              aria-label="Remover condição"
              onClick={() => change(i)}
            >
              <X size={14} />
            </button>
            {"join" in r ? (
              <FilterGroup
                group={r}
                cols={cols}
                depth={depth + 1}
                update={(g) => change(i, g)}
              />
            ) : (
              <>
                <div className="vq-line">
                  <Pick
                    label="Propriedade do filtro"
                    items={cols}
                    value={r.field}
                    onPick={(id) =>
                      change(i, initial(cols.find((k) => k.id === id)!))
                    }
                  />
                  {c && (
                    <Pick
                      label="Condição"
                      items={ops(c).map((id) => ({ id, label: operators[id] }))}
                      value={r.op}
                      onPick={(op) =>
                        change(i, {
                          ...r,
                          op: op as Condition["op"],
                          value: ["next", "last"].includes(op)
                            ? "7"
                            : (c.options?.[0]?.id ?? ""),
                        })
                      }
                    />
                  )}
                </div>
                {c &&
                  !noValue.includes(r.op) &&
                  (c.options ? (
                    <Pick
                      label="Valor do filtro"
                      items={c.options}
                      value={r.value}
                      onPick={(value) => change(i, { ...r, value })}
                    />
                  ) : (
                    <input
                      aria-label="Valor do filtro"
                      placeholder="Valor…"
                      type={
                        numeric(c) || ["next", "last"].includes(r.op)
                          ? "number"
                          : c.kind === "date"
                            ? "date"
                            : "text"
                      }
                      maxLength={500}
                      value={r.value}
                      onChange={(e) =>
                        change(i, { ...r, value: e.target.value })
                      }
                    />
                  ))}
              </>
            )}
          </div>
        );
      })}
      <div className="vq-line vq-add">
        <button
          type="button"
          onClick={() =>
            change(rules.length, initial(cols.find((c) => c.id === "status")!))
          }
        >
          <Plus size={14} />
          Condição
        </button>
        {depth < 3 && (
          <button
            type="button"
            onClick={() =>
              change(rules.length, {
                join: join === "all" ? "any" : "all",
                rules: [initial(cols[0])],
              })
            }
          >
            <Plus size={14} />
            Grupo
          </button>
        )}
      </div>
    </div>
  );
}
export function ViewControls({
  opening,
  view,
  cols,
  fields,
  q,
  patch,
  reset,
  share,
  personal,
  groupNames,
  results,
}: {
  opening?: React.ReactNode;
  view: string;
  cols: Column[];
  fields: Field[];
  q: Query;
  patch: (p: Query) => void;
  reset: () => void;
  share?(): void;
  personal: boolean;
  groupNames: Item[];
  results: number;
}) {
  const sections=useId();
  const order = q.order ?? [],
    dates = cols.filter((c) => c.kind === "date"),
    numbers = cols.filter(numeric);
  const dims = cols.filter((c) => c.kind !== "files"),
    board = view === "board",
    cards = board || view === "gallery";
  const groupable = board ? dims.filter((c) => c.options) : dims;
  const sorted = [...fields].sort(
    (a, b) => (q.cards?.indexOf(a.id) ?? -1) - (q.cards?.indexOf(b.id) ?? -1),
  );
  function move(ids: string[], i: number, to: number) {
    const next = [...ids];
    next.splice(i, 1);
    next.splice(to, 0, ids[i]);
    return next;
  }
  return (
    <div className="vq">
      <div className="vq-line vq-summary">
        <small>
          {results} {results === 1 ? "item" : "itens"} ·{" "}
          {personal ? "Só para mim" : "Nesta vista"}
        </small>
        {personal && (
          <button type="button" onClick={reset}>
            Restaurar
          </button>
        )}
      </div>
      {opening}
      <details name={sections}>
        <summary>
          <Filter size={15} />
          Filtros {!!q.filter?.rules.length && <small>{q.filter.rules.length}</small>}
        </summary>
        <FilterGroup
          cols={cols}
          group={q.filter ?? { join: "all", rules: [] }}
          update={(filter) => patch({ filter })}
        />
      </details>
      <details name={sections}>
        <summary>
          <ArrowDownUp size={15} />
          Ordenação {!!order.length && <small>{order.length}</small>}
        </summary>
        {order.map((o, i) => (
          <div key={i} className="vq-line">
            <Pick
              label="Ordenar por"
              items={cols}
              value={o.field}
              onPick={(field) =>
                patch({
                  order: order.map((v, j) => (i === j ? { ...o, field } : v)),
                })
              }
            />
            <button
              type="button"
              onClick={() =>
                patch({
                  order: order.map((v, j) =>
                    i === j ? { ...o, desc: !o.desc } : v,
                  ),
                })
              }
            >
              {o.desc ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
              {o.desc ? "Decrescente" : "Crescente"}
            </button>
            <button
              type="button"
              aria-label="Remover ordem"
              onClick={() => patch({ order: order.filter((_, j) => i !== j) })}
            >
              <X size={14} />
            </button>
          </div>
        ))}
        {order.length < 12 && (
          <button
            type="button"
            onClick={() =>
              patch({
                order: [
                  ...order,
                  {
                    field:
                      cols.find((c) => !order.some((o) => o.field === c.id))
                        ?.id ?? "name",
                    desc: false,
                  },
                ],
              })
            }
          >
            <Plus size={14} />
            Adicionar ordenação
          </button>
        )}
      </details>
      {["board", "list", "gallery", "table"].includes(view) && (
        <details name={sections}>
          <summary>
            <Layers size={15} />
            Agrupamento
          </summary>
          <div className="vq-line">
            <span>Agrupar por</span>
            <Pick
              label="Agrupar por"
              items={board ? groupable : [none, ...groupable]}
              value={q.group ?? (board ? "status" : "")}
              onPick={(v) =>
                patch({
                  group: v || undefined,
                  subgroup: undefined,
                  groups: undefined,
                })
              }
            />
          </div>
          {(q.group || board) && (
            <>
              <div className="vq-line">
                <span>Subgrupo</span>
                <Pick
                  label="Subgrupo"
                  items={[
                    none,
                    ...dims.filter((c) => c.id !== (q.group ?? "status")),
                  ]}
                  value={q.subgroup ?? ""}
                  onPick={(v) => patch({ subgroup: v || undefined })}
                />
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={!!q.hideEmpty}
                  onChange={(e) => patch({ hideEmpty: e.target.checked })}
                />
                Ocultar grupos vazios
              </label>
              {groupNames.length <= 100 &&
                groupNames.map((g, i) => (
                  <div className="vq-line" key={g.id}>
                    <span>{g.label}</span>
                    <button
                      type="button"
                      aria-label={"Subir " + g.label}
                      disabled={!i}
                      onClick={() =>
                        patch({
                          groups: move(
                            groupNames.map((g) => g.id),
                            i,
                            i - 1,
                          ),
                        })
                      }
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      disabled={i === groupNames.length - 1}
                      aria-label={"Descer " + g.label}
                      onClick={() =>
                        patch({
                          groups: move(
                            groupNames.map((g) => g.id),
                            i,
                            i + 1,
                          ),
                        })
                      }
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                ))}
            </>
          )}
        </details>
      )}
      {["calendar", "timeline"].includes(view) && (
        <div className="vq-line">
          <CalendarDays size={15} />
          <span>Data da vista</span>
          <Pick
            label="Data da vista"
            items={dates}
            value={q.date ?? "period"}
            onPick={(date) => patch({ date })}
          />
        </div>
      )}
      {view === "chart" && (
        <details name={sections} open>
          <summary>
            <ChartColumn size={15} />
            Dados do gráfico
          </summary>
          <div className="vq-line">
            <span>Dimensão</span>
            <Pick
              label="Dimensão"
              items={dims}
              value={q.dimension ?? "status"}
              onPick={(dimension) => patch({ dimension })}
            />
          </div>
          <div className="vq-line">
            <span>Série</span>
            <Pick
              label="Série"
              items={[none, ...dims]}
              value={q.series ?? ""}
              onPick={(series) => patch({ series: series || undefined })}
            />
          </div>
          <div className="vq-line">
            <span>Cálculo</span>
            <Pick
              label="Cálculo"
              items={menu(
                numbers.length
                  ? {
                      count: "Contagem",
                      avg: "Média",
                      sum: "Soma",
                      min: "Mínimo",
                      max: "Máximo",
                    }
                  : { count: "Contagem" },
              )}
              value={q.measure ?? "count"}
              onPick={(v) =>
                patch({
                  measure: v as Query["measure"],
                  metric: q.metric ?? numbers[0]?.id,
                })
              }
            />
          </div>
          {q.measure && q.measure !== "count" && (
            <Pick
              label="Métrica"
              items={numbers}
              value={q.metric ?? ""}
              onPick={(metric) => patch({ metric })}
            />
          )}
        </details>
      )}
      {cards && (
        <details name={sections}>
          <summary>
            <LayoutGrid size={15} />
            Cartões
          </summary>
          <div className="vq-line">
            <span>Prévia</span>
            <Pick
              label="Prévia"
              items={[
                ...menu({
                  page: "Capa da página",
                  content: "Conteúdo da página",
                  none: "Sem prévia",
                  period: "Período",
                }),
                ...fields.filter((f) => f.spec?.kind !== "button"),
              ]}
              value={q.cover ?? (board ? "none" : "page")}
              onPick={(cover) => patch({ cover })}
            />
          </div>
          <div className="vq-line">
            <span>Tamanho</span>
            <Pick
              label="Tamanho"
              items={menu({
                small: "Pequeno",
                medium: "Médio",
                large: "Grande",
              })}
              value={q.size ?? "medium"}
              onPick={(size) => patch({ size: size as Query["size"] })}
            />
          </div>
          <div className="vq-line">
            <span>Proporção</span>
            <Pick
              label="Proporção"
              items={menu({
                wide: "Panorâmica",
                classic: "4 × 3",
                square: "Quadrada",
              })}
              value={q.ratio ?? "wide"}
              onPick={(ratio) => patch({ ratio: ratio as Query["ratio"] })}
            />
          </div>
          <label>
            <input
              type="checkbox"
              checked={!!q.fit}
              onChange={(e) => patch({ fit: e.target.checked })}
            />
            Mostrar imagem inteira
          </label>
          <div className="vq-line">
            <span>Cor por</span>
            <Pick
              label="Cor por"
              items={[none, ...dims.filter((c) => c.options)]}
              value={q.tint ?? ""}
              onPick={(tint) => patch({ tint: tint || undefined })}
            />
          </div>
          <div className="vq-fields-title"><strong>Propriedades do cartão</strong><small>Arraste para reordenar</small></div>
          {sorted.map((f, i) => (
            <div
              key={f.id}
              className="vq-line"
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                e.dataTransfer.setData("text/x-field", f.id);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const from = sorted.findIndex(
                  (f) => f.id === e.dataTransfer.getData("text/x-field"),
                );
                if (from >= 0)
                  patch({
                    cards: move(
                      sorted.map((f) => f.id),
                      from,
                      i,
                    ),
                  });
              }}
            >
              <GripVertical size={14} />
              <label>
                <input
                  type="checkbox"
                  checked={
                    q.hidden
                      ? !q.hidden.includes(f.id)
                      : !!q.cards?.includes(f.id)
                  }
                  onChange={(e) =>
                    patch({
                      cards: sorted.map((f) => f.id),
                      hidden: e.target.checked
                        ? (q.hidden ?? fields.map((f) => f.id)).filter(
                            (k) => k !== f.id,
                          )
                        : [
                            ...new Set([
                              ...(q.hidden ?? fields.map((f) => f.id)),
                              f.id,
                            ]),
                          ],
                    })
                  }
                />
                {f.label}
              </label>
              <button
                type="button"
                disabled={!i}
                aria-label={"Subir " + f.label}
                onClick={() =>
                  patch({
                    cards: move(
                      sorted.map((f) => f.id),
                      i,
                      i - 1,
                    ),
                  })
                }
              >
                <ArrowUp size={14} />
              </button>
            </div>
          ))}
        </details>
      )}
      {share && personal && (
        <button className="vq-share" type="button" onClick={share}>
          Aplicar à vista compartilhada
        </button>
      )}
    </div>
  );
}
