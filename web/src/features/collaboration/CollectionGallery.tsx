import { useState, useRef, type ReactNode } from "react";
import { CalendarDays, Check, X } from "lucide-react";
import { type Field, type Row } from "./CollectionData";
import { useRelations, relationRows } from "./CollectionRelations";
import { fieldValue } from "./CollectionProperty";
import { periodLabel } from "./timelinePeriod";
import type { Reschedule } from "./CollectionTimeline";
import { validPeriod } from "../../../../packages/contracts/collection-period";
import "./gallery.css";
const name = (row: Row) => row.name || "Item sem nome";
export function InlinePeriod({ row, save }: { row: Row; save: Reschedule }) {
  const [draft, set] = useState<{
    initial?: string;
    start: string;
    end: string;
  }>();
  const [error, report] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    set(undefined);
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  }
  if (!draft)
    return (
      <button
        type="button"
        ref={trigger}
        className="cg-dates"
        aria-label={"Período de " + name(row) + " · " + periodLabel(row.period)}
        onClick={() => {
          const [start = "", end = ""] = row.period?.split("/") ?? [];
          report("");
          set({ initial: row.period, start, end });
        }}
      >
        <CalendarDays size={13} />
        {row.period ? periodLabel(row.period) : "Definir data"}
      </button>
    );
  const changed = draft.initial !== row.period;
  function confirm() {
    if (!draft) return;
    const period = draft.end
      ? draft.start + "/" + draft.end
      : draft.start || undefined;
    if (period !== undefined && !validPeriod(period)) {
      report("Confira o início e o fim do período.");
      return;
    }
    if (!save(row.id, draft.initial, period)) {
      report("A data mudou. Feche para ver a atualização.");
      return;
    }
    close();
  }
  return (
    <div
      className="cg-period"
      role="group"
      aria-label={"Datas de " + name(row)}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" ||
          (e.key === "Enter" && e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") close();
          else if (!changed) confirm();
        }
      }}
    >
      <label>
        Início
        <input
          type="date"
          autoFocus
          min="1000-01-01"
          max="9999-12-31"
          value={draft.start}
          onChange={(e) => {
            report("");
            set({
              ...draft,
              start: e.target.value,
              end: e.target.value ? draft.end : "",
            });
          }}
        />
      </label>
      <label>
        Fim
        <input
          type="date"
          min={draft.start}
          max="9999-12-31"
          disabled={!draft.start}
          value={draft.end}
          onChange={(e) => {
            report("");
            set({ ...draft, end: e.target.value });
          }}
        />
      </label>
      {(changed || error) && (
        <p role="alert">
          {changed ? "A data mudou. Feche para ver a atualização." : error}
        </p>
      )}
      <div>
        <button type="button" onClick={close}>
          <X size={14} />
          Cancelar
        </button>
        <button type="button" disabled={changed} onClick={confirm}>
          <Check size={14} />
          Aplicar
        </button>
      </div>
    </div>
  );
}
export function CollectionGallery({
  selected,
  fields,
  rows,
  allRows,
  cover,
  edit,
  reschedule,
  statusControl,
  content,
}: {
  selected?: string;
  fields: Field[];
  rows: Row[];
  allRows: Row[];
  cover?: string;
  edit: (id: string) => void;
  reschedule: Reschedule;
  statusControl: (r: Row) => ReactNode;
  content: (r: Row, f: Field) => ReactNode;
}) {
  const { collections, id } = useRelations();
  const featured = fields.find((f) => f.id === cover);
  return (
    <div className="cv-gallery">
      {rows.map((r) => (
        <article
          key={r.id}
          data-collection-row={r.id}
          aria-current={selected === r.id || undefined}
          data-stage={r.status}
          aria-label={name(r)}
        >
          <button
            className="cg-open"
            type="button"
            aria-label={"Abrir " + name(r)}
            onClick={() => edit(r.id)}
          >
            {featured ? (
              <div className="cv-preview cv-prop-cover">
                <small>{featured.label}</small>
                <b>
                  {fieldValue(
                    featured,
                    r,
                    relationRows(featured, allRows, collections),
                    collections,
                    id,
                  ) || "—"}
                </b>
              </div>
            ) : cover === "none" || (!cover && !r.period) ? null : r.period ? (
              <div className="cv-preview">
                <span>
                  <b>{Number(r.period.slice(8, 10))}</b>
                  {new Date(r.period.slice(0, 10)).toLocaleDateString("pt-BR", {
                    month: "short",
                    timeZone: "UTC",
                  })}
                </span>
                <div aria-hidden="true">
                  {Array.from(
                    {
                      length: new Date(
                        Date.UTC(
                          +r.period!.slice(0, 4),
                          +r.period!.slice(5, 7),
                          0,
                        ),
                      ).getUTCDate(),
                    },
                    (_, i) => {
                      const date =
                        r.period!.slice(0, 8) + String(i + 1).padStart(2, "0");
                      const [from, to = from] = r.period!.split("/");
                      return (
                        <i
                          key={i}
                          style={
                            i
                              ? undefined
                              : {
                                  gridColumnStart:
                                    new Date(date).getUTCDay() + 1,
                                }
                          }
                          data-active={date >= from && date <= to}
                        />
                      );
                    },
                  )}
                </div>
              </div>
            ) : (
              <div className="cv-preview cv-undated">
                <CalendarDays size={24} />
                Sem data definida
              </div>
            )}

            <strong>{name(r)}</strong>
          </button>
          <div className="cg-meta">
            <div className="cg-status">{statusControl(r)}</div>
            <InlinePeriod row={r} save={reschedule} />
          </div>
          {fields
            .filter((f) => f.id !== cover)
            .map((f) => (
              <label className="cg-field" key={f.id}>
                <small>{f.label || "Sem nome"}</small>
                {content(r, f)}
              </label>
            ))}
        </article>
      ))}
    </div>
  );
}
