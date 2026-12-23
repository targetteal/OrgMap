import { LayoutChoice } from "./LayoutChoice";
import { useColumnLayout, useTableInteraction } from "./TableInteraction";
import { PropertyMenu } from "./PropertyEditor";
import { automaticProperties } from "../../../../packages/contracts/collection-property";
import { useTablePages } from "./TablePages";
import { usePreferences } from "./TablePreferences";
import { useColumnWidths } from "./TableWidths";
import { validCalculation } from "../../../../packages/contracts/table-preferences";
import {
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type KeyboardEvent,
} from "react";
import {
  CalendarDays,
  CircleDashed,
  Type,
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
import { type PastePlan } from "./TablePaste";
import { useRelations } from "./CollectionRelations";

import type { Reschedule } from "./CollectionTimeline";
import "./collection-table.css";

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
  if (
    kind === "duration" ||
    kind === "formula" ||
    kind === "rollup" ||
    kind === "lookup" ||
    kind === "files" ||
    kind === "sequence" ||
    kind === "button" ||
    automaticProperties.some((property) => property === kind)
  )
    return null;
  const op = validCalculation(choice, kind) ? choice : "";
  return (
    <div className="ct-summary">
      <LayoutChoice
        label={"Calcular " + field.label}
        selected={op}
        options={[
          ["", op ? "Sem cálculo" : "Calcular"],
          ...Object.entries(calculations)
            .filter(
              ([key]) =>
                field.spec?.kind === "number" ||
                ["count", "empty", "unique"].includes(key),
            )
            .map(([key, label]): [string, string] => [key, label]),
        ]}
        onChange={(v) => select(v as Calculation | "")}
      />
      {op && <output>{summarize(rows, field, op)}</output>}
    </div>
  );
}
export type CollectionTableActions = {
  append: (trigger: HTMLElement | null) => void;
};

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
  addColumn,
  columnButton,
  columnOpen,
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
  addColumn?: () => void;
  columnButton?: Ref<HTMLButtonElement>;
  columnOpen?: boolean;
  reschedule: Reschedule;
}) {
  const { collections } = useRelations();
  const full =
    (childMap(collection, "rows")?.size ?? data.rows.length) >=
    collectionLimits.rows;
  const [message, report] = useState(""),
    [review, setReview] = useState<PastePlan>(),
    [append, setAppend] = useState<string>();
  const table = useRef<HTMLTableElement>(null);
  const pages = useTablePages(rows, pageScope, table, pendingFocus);
  const source = useRef<HTMLElement | null>(null);
  useImperativeHandle(
    actions,
    () => ({
      append(trigger) {
        source.current = trigger;
        setAppend("");
      },
    }),
    [],
  );
  const prefs = usePreferences(collectionId, view);
  const layout = useColumnLayout(collectionId, view, data);
  const { widths, separator, total, available } = useColumnWidths(
    table,
    layout.fields,
    prefs.settings.widths,
    view,
    (column, value) => prefs.change({ kind: "width", column, value }),
    layout.hidden,
  );
  const { handle, edge } = useTableOrder(
    collection,
    data,
    rows,
    report,
    layout.fields,
  );
  function close() {
    setReview(undefined);
    setAppend(undefined);
    requestAnimationFrame(() => {
      if (source.current?.isConnected)
        source.current.focus({ preventScroll: true });
      else table.current?.focus();
    });
  }
  const grid = useTableInteraction({
    table,
    collection,
    data,
    rows,
    manual,
    status,
    enabled: !!addColumn,
    pageScope,
    pages,
    layout,
    widths,
    available,
    report,
    review: (plan, target) => {
      source.current = target;
      setReview(plan);
    },
  });
  function confirm() {
    if (!review) return;
    try {
      grid.apply(review);
    } catch (e) {
      report(
        e instanceof Error ? e.message : "Confira os dados e cole novamente.",
      );
    }
    close();
  }
  function navigate(e: KeyboardEvent<HTMLTableElement>) {
    if (grid.navigate(e)) return;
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
      addColumn &&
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
          {addColumn && manual && rows.length === data.rows.length ? (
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
      {grid.toolbar}
      {grid.popup}
      <div
        className="collab-collection-table"
        style={
          {
            "--ct-name-width": widths.name + "px",
            "--ct-frozen-width": grid.frozenWidth + "px",
          } as CSSProperties
        }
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
          {...grid.handlers}
        >
          <colgroup>
            {layout.columns.map((column) => (
              <col key={column} style={{ width: widths[column] }} />
            ))}
            <col style={{ width: 42 }} />
          </colgroup>
          <thead>
            <tr>
              <th {...grid.columnProps("name")} scope="col">
                <span>
                  <Type size={15} />
                  Nome
                </span>
                {grid.menuButton("name")}
                {separator("name", "Nome")}
              </th>
              {layout.columns.includes("status") && (
                <th {...grid.columnProps("status")} scope="col">
                  <span>
                    <CircleDashed size={14} />
                    Status
                  </span>
                  {grid.menuButton("status")}
                  {separator("status", "Status")}
                </th>
              )}
              {layout.columns.includes("period") && (
                <th {...grid.columnProps("period")} scope="col">
                  <span>
                    <CalendarDays size={14} />
                    Período
                  </span>
                  {grid.menuButton("period")}
                  {separator("period", "Período")}
                </th>
              )}
              {layout.fields.map((field) => {
                return (
                  <th
                    {...grid.columnProps(field.id)}
                    scope="col"
                    key={field.id}
                    data-table-field={field.id}
                    data-edge={edge(field.id)}
                  >
                    <span>
                      {addColumn && handle("fields", field.id, field.label)}
                      <PropertyMenu field={field} />
                    </span>
                    {grid.menuButton(field.id)}
                    {separator(field.id, field.label || "Sem nome")}
                  </th>
                );
              })}
              <th
                scope="col"
                aria-label="Ações"
                className={addColumn ? "ct-column-actions" : undefined}
              >
                {addColumn && (
                  <button
                    type="button"
                    className="ct-add-column"
                    ref={columnButton}
                    aria-label="Adicionar coluna"
                    title={
                      data.fields.length >= collectionLimits.fields
                        ? "Limite de colunas atingido"
                        : "Adicionar coluna"
                    }
                    aria-haspopup="dialog"
                    aria-expanded={columnOpen}
                    disabled={data.fields.length >= collectionLimits.fields}
                    onClick={addColumn}
                  >
                    <Plus size={16} aria-hidden="true" />
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {pages.pageRows.map((row, index) => (
              <tr
                key={row.id}
                data-collection-row={row.id}
                aria-current={selected === row.id || undefined}
                data-stage={row.status}
                data-edge={edge(row.id)}
              >
                <td {...grid.cellProps(row, "name", pages.start + index)}>
                  <div className="ct-name">
                    {manual && !!addColumn && handle("rows", row.id, name(row))}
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
                  {grid.fillHandle(pages.start + index, "name")}
                </td>
                {layout.columns.includes("status") && (
                  <td {...grid.cellProps(row, "status", pages.start + index)}>
                    <span className="cg-status">{statusControl(row)}</span>
                    {grid.fillHandle(pages.start + index, "status")}
                  </td>
                )}
                {layout.columns.includes("period") && (
                  <td {...grid.cellProps(row, "period", pages.start + index)}>
                    <InlinePeriod row={row} save={reschedule} />
                    {grid.fillHandle(pages.start + index, "period")}
                  </td>
                )}
                {layout.fields.map((field) => (
                  <td
                    {...grid.cellProps(row, field.id, pages.start + index)}
                    key={field.id}
                    data-table-field={field.id}
                    data-edge={edge(field.id)}
                  >
                    {!field.spec &&
                    layout.layout.wrap.includes(field.id) &&
                    row.cells[field.id] ? (
                      <span className="ct-edit-name ct-wrap-value">
                        <span aria-hidden="true">{row.cells[field.id]}</span>
                        {content(row, field)}
                      </span>
                    ) : (
                      content(row, field)
                    )}
                    {grid.fillHandle(pages.start + index, field.id)}
                  </td>
                ))}
                <td>{removeControl(row)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td {...grid.columnProps("name")}>
                <div className="ct-new">
                  <button
                    type="button"
                    className="ct-add"
                    disabled={full || !addColumn}
                    onClick={add}
                  >
                    <Plus size={15} />
                    Nova linha
                  </button>
                </div>
              </td>
              {layout.columns.includes("status") && (
                <td {...grid.columnProps("status")}>
                  {rows.length} {rows.length === 1 ? "item" : "itens"}
                </td>
              )}
              {layout.columns.includes("period") && (
                <td {...grid.columnProps("period")}>
                  {prefs.status === "saving" && (
                    <span role="status">Salvando ajustes…</span>
                  )}
                </td>
              )}
              {layout.fields.map((field) => (
                <td {...grid.columnProps(field.id)} key={field.id}>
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
      {(message || grid.history) && (
        <div className="ct-feedback">
          <span role="status">{message}</span>
          {grid.history && (
            <button type="button" onClick={grid.historyAction}>
              <Undo2 size={14} />
              {grid.undone ? "Refazer" : "Desfazer"} {grid.history.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dispensar aviso"
            onClick={() => {
              report("");
              grid.clearHistory();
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
