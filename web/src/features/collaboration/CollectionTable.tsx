import { useTablePages } from "./TablePages";
import { usePreferences } from "./TablePreferences";
import { useColumnWidths } from "./TableWidths";
import { validCalculation } from "../../../../packages/contracts/table-preferences";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type KeyboardEvent,
  type ClipboardEvent,
} from "react";
import {
  CalendarDays,
  CircleDashed,
  Type,
  Hash,
  SquareCheck,
  Link2,
  FunctionSquare,
  Sigma,
  ArrowUpRight,
  Plus,
  Undo2,
  X,
} from "lucide-react";
import type * as Y from "yjs";
import {
  childMap,
  collectionLimits,
  type CollectionData,
  type Field,
  type Row,
  type Status,
} from "./CollectionData";
import { PasteReview, AppendRows } from "./TableReview";
import { InlinePeriod } from "./CollectionGallery";
import { useTableOrder } from "./TableOrder";
import {
  ambiguousOrder,
  confirmOrder,
  calculations,
  summarize,
  type Calculation,
} from "./TableModel";
import {
  planPaste,
  applyPaste,
  type PastePlan,
  type PasteUndo,
} from "./TablePaste";
import { useRelations } from "./CollectionRelations";
import type { Reschedule } from "./CollectionTimeline";
import "./collection-table.css";

const icons = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  relation: Link2,
  duration: CalendarDays,
  formula: FunctionSquare,
  rollup: Sigma,
};
const name = (row: Row) => row.name || "Item sem nome";
function CalculationCell({
  rows,
  field,
  choice,
  select,
}: {
  rows: Row[];
  field: Field;
  choice?: Calculation;
  select: (value: Calculation | "") => void;
}) {
  const kind = field.spec?.kind;
  if (kind === "duration" || kind === "formula" || kind === "rollup")
    return null;
  const op = validCalculation(choice, kind) ? choice : "";
  return (
    <label className="ct-summary">
      <span>{op ? calculations[op] : "Calcular"}</span>
      {op && <output>{summarize(rows, field, op)}</output>}
      <select
        aria-label={"Calcular " + field.label}
        value={op}
        onChange={(e) => select(e.target.value as Calculation | "")}
      >
        <option value="">Sem cálculo</option>
        {Object.entries(calculations)
          .filter(
            ([key]) =>
              field.spec?.kind === "number" ||
              ["count", "empty", "unique"].includes(key),
          )
          .map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
      </select>
    </label>
  );
}
export type CollectionTableActions = { append: (trigger: HTMLElement | null) => void };

export function CollectionTable({
  actions,
  selected,
  data,
  collectionId,
  pageScope,
  pendingFocus,
  view,
  collection,
  rows,
  manual,
  status,
  content,
  statusControl,
  removeControl,
  edit,
  add,
  reschedule,
}: {
  actions?: Ref<CollectionTableActions>;
  selected?: string;
  data: CollectionData;
  collectionId: string;
  pageScope: string;
  pendingFocus?: string;
  view: string;
  collection: Y.Map<unknown>;
  rows: Row[];
  manual: boolean;
  status: Status;
  content: (row: Row, field?: Field) => ReactNode;
  statusControl: (row: Row) => ReactNode;
  removeControl: (row: Row) => ReactNode;
  edit: (id: string) => void;
  add: () => void;
  reschedule: Reschedule;
}) {
  const { collections } = useRelations();
  const full =
    (childMap(collection, "rows")?.size ?? data.rows.length) >=
    collectionLimits.rows;
  const [message, report] = useState(""),
    [review, setReview] = useState<PastePlan>(),
    [undo, remember] = useState<PasteUndo>(),
    [append, setAppend] = useState<string>();
  useEffect(() => () => undo?.dispose(), [undo]);
  const table = useRef<HTMLTableElement>(null);
  const pages = useTablePages(rows, pageScope, table, pendingFocus);
  const source = useRef<HTMLElement | null>(null);
  useImperativeHandle(actions, () => ({
    append(trigger) {
      source.current = trigger;
      setAppend("");
    },
  }), []);
  const prefs = usePreferences(collectionId, view);
  const { widths, separator, total } = useColumnWidths(
    table,
    data.fields,
    prefs.settings.widths,
    view,
    (column, value) => prefs.change({ kind: "width", column, value }),
  );
  const { handle, edge } = useTableOrder(collection, data, rows, report);
  function close() {
    setReview(undefined);
    setAppend(undefined);
    requestAnimationFrame(() => {
      if (source.current?.isConnected)
        source.current.focus({ preventScroll: true });
      else table.current?.focus();
    });
  }
  function paste(e: ClipboardEvent<HTMLTableElement>) {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n\r]/.test(text)) return;
    const target = e.target as HTMLElement;
    const td = target.closest("td"),
      id = td?.closest("tr")?.dataset.collectionRow;
    if (
      !td ||
      !id ||
      td.cellIndex >= data.fields.length + 3 ||
      target.closest(".cg-period")
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const plan = planPaste(
        data,
        rows,
        id,
        td.cellIndex,
        text,
        status,
        collections,
      );
      if (!plan.preview.length && !plan.created) {
        report("Os valores já estão na tabela.");
        return;
      }
      source.current = target;
      setReview(plan);
    } catch (e) {
      report(
        e instanceof Error ? e.message : "Não foi possível preparar a colagem.",
      );
    }
  }
  function confirm() {
    if (!review) return;
    try {
      const restore = applyPaste(collection, review, rows, collections);
      remember(() => restore);
      report("Colagem aplicada.");
    } catch (e) {
      report(
        e instanceof Error ? e.message : "Confira os dados e cole novamente.",
      );
    }
    close();
  }
  function navigate(e: KeyboardEvent<HTMLTableElement>) {
    if (
      e.nativeEvent.isComposing ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.defaultPrevented
    )
      return;
    const input = e.target;
    if (
      !(input instanceof HTMLInputElement) ||
      input.closest(".cg-period") ||
      input.type === "checkbox"
    )
      return;
    const delta =
      e.key === "Enter"
        ? e.shiftKey
          ? -1
          : 1
        : input.type === "number"
          ? 0
          : e.key === "ArrowDown"
            ? 1
            : e.key === "ArrowUp"
              ? -1
              : 0;
    if (!delta) return;
    const cell = input.closest("td"),
      row = cell?.closest("tr");
    if (!cell || !row) return;
    const next =
      table.current?.tBodies[0].rows[row.sectionRowIndex + delta]?.cells[
        cell.cellIndex
      ]?.querySelector("input");
    e.preventDefault();
    e.stopPropagation();
    const adjacent = rows[pages.start + row.sectionRowIndex + delta];
    if (
      !next &&
      adjacent &&
      (row.sectionRowIndex + delta < 0 ||
        pages.start + row.sectionRowIndex + delta >= pages.end)
    ) {
      pages.focusCell(adjacent, cell.cellIndex);
      return;
    }
    if (next) {
      next.focus();
      next.select();
    } else if (
      delta === 1 &&
      e.key === "Enter" &&
      cell.cellIndex === 0 &&
      input.value.trim() &&
      manual &&
      !full
    )
      add();
  }
  return (
    <div className="ct-grid" data-preferences={prefs.status}>
      {prefs.skipped && (
        <div className="ct-feedback">
          <span role="status">
            Uma coluna foi excluída. Os ajustes dela foram ignorados.
          </span>
          <button type="button" onClick={prefs.dismiss}>
            Entendi
          </button>
        </div>
      )}
      {prefs.status === "error" && (
        <div className="ct-feedback">
          <span role="alert">
            Não foi possível sincronizar suas preferências de tabela.
          </span>
          <button onClick={prefs.retry}>Tentar novamente</button>
          <button onClick={prefs.discard}>Usar versão salva</button>
        </div>
      )}
      {(ambiguousOrder(data.rows) || ambiguousOrder(data.fields)) && (
        <div className="ct-feedback">
          <span role="status">
            Há posições repetidas. Confira a ordem das linhas e colunas.
          </span>
          {manual && rows.length === data.rows.length ? (
            <button
              type="button"
              onClick={() =>
                report(
                  confirmOrder(collection, data)
                    ? "Ordem confirmada."
                    : "A ordem mudou. Confira de novo.",
                )
              }
            >
              Confirmar ordem atual
            </button>
          ) : (
            <span>Use a ordem manual sem filtros para revisar.</span>
          )}
        </div>
      )}
      {pages.controls}
      <div
        className="collab-collection-table"
        style={{ "--ct-name-width": widths.name + "px" } as CSSProperties}
      >
        <table
          style={{ width: total }}
          aria-label="Itens da base de dados"
          ref={table}
          tabIndex={-1}
          onFocusCapture={(e) => {
            pages.active.current = (
              e.target as HTMLElement
            ).closest<HTMLElement>("[data-collection-row]")?.dataset
              .collectionRow;
          }}
          onBlurCapture={() => {
            pages.active.current = undefined;
          }}
          onKeyDown={navigate}
          onPasteCapture={paste}
        >
          <colgroup>
            {Object.entries(widths).map(([column, width]) => (
              <col key={column} style={{ width }} />
            ))}
            <col style={{ width: 42 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <span>
                  <Type size={15} />
                  Nome
                </span>
                {separator("name", "Nome")}
              </th>
              <th scope="col">
                <span>
                  <CircleDashed size={14} />
                  Status
                </span>
                {separator("status", "Status")}
              </th>
              <th scope="col">
                <span>
                  <CalendarDays size={14} />
                  Período
                </span>
                {separator("period", "Período")}
              </th>
              {data.fields.map((field) => {
                const Icon = icons[field.spec?.kind ?? "text"];
                return (
                  <th
                    scope="col"
                    key={field.id}
                    data-table-field={field.id}
                    data-edge={edge(field.id)}
                  >
                    <span>
                      {handle("fields", field.id, field.label)}
                      <Icon size={14} />
                      <span className="ct-field-label" title={field.label}>
                        {field.label || "Sem nome"}
                      </span>
                    </span>
                    {separator(field.id, field.label || "Sem nome")}
                  </th>
                );
              })}
              <th scope="col" aria-label="Ações" />
            </tr>
          </thead>
          <tbody>
            {pages.pageRows.map((row) => (
              <tr
                key={row.id}
                data-collection-row={row.id}
                aria-current={selected === row.id || undefined}
                data-stage={row.status}
                data-edge={edge(row.id)}
              >
                <td>
                  <div className="ct-name">
                    {manual && handle("rows", row.id, name(row))}
                    <span className="ct-edit-name" title="Editar nome">
                      <span aria-hidden="true">{name(row)}</span>
                      {content(row)}
                    </span>
                    <button
                      type="button"
                      className="ct-open"
                      aria-label={"Abrir " + name(row)}
                      title="Abrir item"
                      onClick={() => edit(row.id)}
                    >
                      <ArrowUpRight size={16} aria-hidden />
                    </button>
                  </div>
                </td>
                <td>
                  <span className="cg-status">{statusControl(row)}</span>
                </td>
                <td>
                  <InlinePeriod row={row} save={reschedule} />
                </td>
                {data.fields.map((field) => (
                  <td
                    key={field.id}
                    data-table-field={field.id}
                    data-edge={edge(field.id)}
                  >
                    {content(row, field)}
                  </td>
                ))}
                <td>{removeControl(row)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>
                <div className="ct-new">
                  <button
                    type="button"
                    className="ct-add"
                    disabled={full}
                    onClick={add}
                  >
                    <Plus size={15} />
                    Nova linha
                  </button>
                </div>
              </td>
              <td>
                {rows.length} {rows.length === 1 ? "item" : "itens"}
              </td>
              <td>
                {prefs.status === "saving" && (
                  <span role="status">Salvando ajustes…</span>
                )}
              </td>
              {data.fields.map((field) => (
                <td key={field.id}>
                  <CalculationCell
                    rows={rows}
                    field={field}
                    choice={prefs.settings.calculations[field.id]}
                    select={(value) =>
                      prefs.change({
                        kind: "calculation",
                        column: field.id,
                        value: value || null,
                      })
                    }
                  />
                </td>
              ))}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {(message || undo) && (
        <div className="ct-feedback">
          <span role="status">{message}</span>
          {undo && (
            <button
              type="button"
              onClick={() => {
                report(
                  undo(collections)
                    ? "Colagem desfeita."
                    : "Um dos itens mudou. A colagem foi mantida.",
                );
                remember(undefined);
              }}
            >
              <Undo2 size={14} />
              Desfazer colagem
            </button>
          )}
          <button
            type="button"
            aria-label="Dispensar aviso"
            onClick={() => {
              report("");
              remember(undefined);
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {review ? (
        <PasteReview
          plan={review}
          close={close}
          confirm={confirm}
          back={append !== undefined ? () => setReview(undefined) : undefined}
        />
      ) : (
        append !== undefined && (
          <AppendRows
            data={data}
            collections={collections}
            text={append}
            change={setAppend}
            close={close}
            review={setReview}
            status={status}
          />
        )
      )}
    </div>
  );
}
