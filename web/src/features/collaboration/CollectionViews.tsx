import { LayoutChoice } from "./LayoutChoice";
import { CollectionChart } from "./CollectionChart";
import "./collection-surfaces.css";
import { CollectionTimeline, type Reschedule } from "./CollectionTimeline";
import { periodLabel, span } from "./timelinePeriod";
export { periodLabel, span } from "./timelinePeriod";
import { CollectionGallery } from "./CollectionGallery";
import { useState } from "react";
import {
  FileText,
  MapPinned,
  ClipboardList,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  Columns3,
  GanttChart,
  LayoutGrid,
  List,
  Table2,
} from "lucide-react";
import { statusChoices, statusValue, type Field, type Row } from "./CollectionData";
import type { StatusOption } from "../../../../packages/contracts/collection-status";
import type { CollectionChartFormat, ViewConfig } from "../../../../packages/contracts/collection-views";
import { civilDate } from "../../../../packages/contracts/collection-period";
import "./collection-views.css";

export const layouts = [
  ["table", "Tabela", Table2],
  ["board", "Kanban", Columns3],
  ["gallery", "Galeria", LayoutGrid],
  ["list", "Lista", List],
  ["calendar", "Calendário", CalendarDays],
  ["timeline", "Timeline", GanttChart],
  ["chart", "Gráfico", ChartNoAxesColumn],
  ["map", "Mapa", MapPinned],
  ["form", "Formulário", ClipboardList],
] as const;

const day = 86400000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const short = (date: string) =>
  new Date(date).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
export function PeriodEditor({
  row,
  save,
}: {
  row: Row;
  save: (period?: string) => void;
}) {
  const [start = "", end = ""] = row.period?.split("/") ?? [];
  return (
    <div className="cv-period">
      <label>
        Início
        <input
          type="date"
          min="1000-01-01"
          max="9999-12-31"
          value={start}
          onChange={(e) => {
            const s = e.target.value;
            if (!s) save();
            else if (civilDate(s)) save(end && end >= s ? s + "/" + end : s);
          }}
        />
      </label>
      <label>
        Fim
        <input
          type="date"
          min={start}
          max="9999-12-31"
          disabled={!start}
          value={end}
          onChange={(e) => {
            const d = e.target.value;
            if (!d) save(start);
            else if (civilDate(d) && d >= start) save(start + "/" + d);
          }}
        />
      </label>
    </div>
  );
}
type Props = {
  queryConfig?: import("../../../../packages/contracts/collection-query").Query;
  columns?:Map<string,import("./ViewEngine").Column>;
  cardHidden?:string[];
  recordMeta?:Map<string,import("./RecordProperties").RecordProperty>;
  selected?: string;
  layout: ViewConfig["layout"];
  rows: Row[];
  allRows?: Row[];
  preview: (row: Row, field: Field) => string;
  cover?: string;
  chartFormat: CollectionChartFormat;
  changeChartFormat: (format: CollectionChartFormat) => void;
  fields: Field[];
  edit: (id: string) => void;
  create: (date: string) => void;
  full: boolean;
  reschedule: Reschedule;
  statusControl: (r: Row) => React.ReactNode;
  content: (r: Row, f: Field) => React.ReactNode;
  statusOptions?: StatusOption[];
};
const name = (r: Row) => r.name || "Item sem nome";
export function CollectionViews({
  queryConfig,columns,cardHidden,recordMeta,
  selected,
  layout,
  rows,
  allRows = rows,
  preview,
  cover,
  chartFormat,
  changeChartFormat,
  fields,
  edit,
  create,
  full,
  reschedule,
  statusControl,
  content,
  statusOptions,
}: Props) {
  const choices = statusChoices(statusOptions);
  const now = new Date();
  const current = Date.UTC(now.getFullYear(), now.getMonth(), 1);
  const [anchor, move] = useState(() => {
    const first = rows
      .map((r) => r.period?.slice(0, 7))
      .filter(Boolean)
      .sort()[0];
    return first &&
      !rows.some((r) => r.period?.startsWith(iso(current).slice(0, 7)))
      ? Date.parse(first + "-01")
      : current;
  });
  const [scale, setScale] = useState("month");
  const compact = (r: Row) => (
    <button
      type="button"
      className="cv-entry"
      data-collection-row={r.id}
      aria-current={selected === r.id || undefined}
      data-stage={r.status}
      onClick={() => edit(r.id)}
      key={r.id}
    >
      <FileText size={16} aria-hidden />
      <strong>{name(r)}</strong>
      <span className="cv-list-stage"><i />{choices.find(option => option.id === statusValue(r, statusOptions))?.label}</span>
      {layout === "list" && <small>{periodLabel(r.period)}</small>}
    </button>
  );
  if (layout === "list")
    return <div className="cv-list">{rows.map(compact)}</div>;
  if (layout === "gallery")
    return (
      <CollectionGallery cardHidden={cardHidden} recordMeta={recordMeta} tint={columns?.get(queryConfig?.tint??"")}
        selected={selected}
        {...{
          fields,
          rows,
          preview,
          cover,
          edit,
          reschedule,
          statusControl,
          content,
        }}
      />
    );
  if (layout === "chart") return <CollectionChart config={queryConfig} columns={columns} rows={rows} edit={edit} mode={chartFormat} setMode={changeChartFormat} statusOptions={statusOptions} />;
  const today = iso(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const weekly = scale === "week";
  const lower = Date.UTC(1000, 0, 1),
    upper = Date.UTC(9999, 11, 31);
  const focus = new Date(anchor);
  const month = weekly
    ? Math.max(lower, anchor - ((focus.getUTCDay() + 6) % 7) * day)
    : Date.UTC(focus.getUTCFullYear(), focus.getUTCMonth(), 1);
  const d = new Date(month),
    step = (n: number) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
  const count = weekly
    ? Math.min(7, (upper - month) / day + 1)
    : (step(1) - month) / day;
  const advance = (n: number) => (weekly ? month + n * 7 * day : step(n));
  const days = Array.from({ length: count }, (_, i) => iso(month + i * day));
  const undated = rows.filter((r) => !r.period);
  const scheduled = rows.filter(
    (r) => r.period && span(r.period, month, count),
  );
  const outside = rows.length - undated.length - scheduled.length;
  return (
    <div className="cv-schedule">
      <div className="cv-month">
        <strong>
          {weekly
            ? short(days[0]) +
              " – " +
              short(days.at(-1)!) +
              " · " +
              days.at(-1)!.slice(0, 4)
            : d.toLocaleDateString("pt-BR", {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
        </strong>
        {layout === "timeline" && (
          <LayoutChoice label="Escala da timeline" selected={scale} options={[["week","Semana"],["month","Mês"]]}
            onChange={value=>{              if (value === "week" && anchor === month) {
                const first = scheduled
                  .map((r) => Date.parse(r.period!.slice(0, 10)))
                  .sort((a, b) => a - b)[0];
                move(
                  month === current
                    ? Date.parse(today)
                    : Math.max(month, first ?? month),
                );
              }
              setScale(value);
}}/>
        )}
        <button
          aria-label={weekly ? "Semana anterior" : "Mês anterior"}
          disabled={month <= lower}
          onClick={() => move(Math.max(lower, advance(-1)))}
        >
          <ChevronLeft size={15} />
        </button>
        <button onClick={() => move(Date.parse(today))}>Hoje</button>
        <button
          aria-label={weekly ? "Próxima semana" : "Próximo mês"}
          disabled={advance(1) > upper}
          onClick={() => move(advance(1))}
        >
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="cv-overflow" key={month + "-" + scale}>
        <CollectionTimeline
          allRows={allRows}
          reveal={move}
          statusOptions={statusOptions}
          {...{ days, today, weekly, edit, create, full, reschedule }}
          rows={scheduled}
        />
      </div>
      {!!outside && (
        <details>
          <summary>
            {outside} {weekly ? "fora desta semana" : "fora deste mês"}
          </summary>
          {rows.filter((r) => r.period && !scheduled.includes(r)).map(compact)}
        </details>
      )}
      {!!undated.length && (
        <details open>
          <summary>Sem data · {undated.length}</summary>
          {undated.map(compact)}
        </details>
      )}
    </div>
  );
}
