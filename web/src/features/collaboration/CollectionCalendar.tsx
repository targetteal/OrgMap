import { useRef, useState } from "react";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Plus,
  Undo2,
} from "lucide-react";
import { CalendarMove } from "./CalendarMove";
import { calendarRange, includesDate } from "./calendarRange";
import { calendarWeeks } from "./calendarWeeks";
import { useCalendarDrag } from "./useCalendarDrag";
import { statusChoices, statusValue, type Row } from "./CollectionData";
import type { StatusOption } from "../../../../packages/contracts/collection-status";
import type { Reschedule } from "./CollectionTimeline";
import { adjustPeriod, periodLabel } from "./timelinePeriod";
import "./calendar.css";

type Props = {
  rows: Row[];
  statusOptions?: StatusOption[];
  edit: (id: string) => void;
  create: (day: string) => void;
  full: boolean;
  reschedule: Reschedule;
  today: string;
  anchor: string;
  move: (day: string) => void;
};
const title = (r: Row) => r.name || "Item sem nome";
const short = new Intl.DateTimeFormat("pt-BR", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const label = (iso: string) => short.format(new Date(iso));
const monthName = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
type Feedback = { text: string; undo?: { row: Row; previous?: string } };

export function CollectionCalendar({
  rows,
  statusOptions,
  edit,
  create,
  full,
  reschedule,
  today,
  anchor,
  move,
}: Props) {
  const choices = statusChoices(statusOptions);
  const describe = (row: Row) => [title(row), periodLabel(row.period),
    choices.find(option => option.id === statusValue(row, statusOptions))?.label,
  ].join(" · ");
  const [weekly, week] = useState(false);
  const [changing, change] = useState<Row>();
  const [feedback, inform] = useState<Feedback>();
  const root = useRef<HTMLDivElement>(null);
  const { days, previous, next } = calendarRange(anchor, weekly);
  const weeks = calendarWeeks(days, rows);
  const visible = new Set(
    weeks.flatMap((w) => w.segments.map((s) => s.row.id)),
  );
  const outside = rows.filter((r) => r.period && !visible.has(r.id));
  const pending = rows.filter((r) => !r.period);
  const agenda = rows.filter((r) => includesDate(r.period, anchor));
  function go(day: string) {
    move(day);
  }
  function commit(row: Row, period?: string, undo = false) {
    change(undefined);
    if (period === row.period) return;
    if (!reschedule(row.id, row.period, period)) {
      inform({
        text: "Este item mudou em outra sessão ou foi removido. Confira a data atual.",
      });
      return;
    }
    const first = period?.slice(0, 10);
    if (first) {
      const preserve = days.find((day) => includesDate(period, day));
      move(preserve ?? first);
    }
    inform({
      text: undo
        ? "Alteração desfeita."
        : title(row) + " · " + periodLabel(period),
      undo: undo
        ? undefined
        : { row: { ...row, period }, previous: row.period },
    });
  }
  const { drag, start } = useCalendarDrag(commit);
  const pick = (r: Row) => (
    <button
      type="button"
      className="cc-pick"
      aria-label={"Reagendar " + title(r)}
      title="Reagendar (F2)"
      onClick={() => change(r)}
    >
      <CalendarClock size={15} />
    </button>
  );
  const entry = (r: Row) => (
    <div key={r.id} className="cc-item" data-stage={r.status}>
      <button
        type="button"
        className="cc-open"
        onClick={() => edit(r.id)}
        title={describe(r)}
        onPointerDown={(e) => start(e, r)}
      >
        <i />
        <span>{title(r)}</span>
      </button>
      {r.period && (
        <button
          type="button"
          className="cc-show"
          title="Mostrar no calendário"
          onClick={() => go(r.period!.slice(0, 10))}
        >
          {periodLabel(r.period)}
        </button>
      )}
      {pick(r)}
    </div>
  );
  return (
    <div className="cc-calendar" ref={root} data-dragging={!!drag || undefined}>
      <div className="cc-head">
        <strong>
          {weekly
            ? label(days[0]) +
              " – " +
              label(days.at(-1)!) +
              " · " +
              days.at(-1)!.slice(0, 4)
            : monthName.format(new Date(anchor))}
        </strong>
        <div
          className="cc-scale"
          role="group"
          aria-label="Período do calendário"
        >
          <button
            type="button"
            aria-pressed={!weekly}
            onClick={() => week(false)}
          >
            Mês
          </button>
          <button
            type="button"
            aria-pressed={weekly}
            onClick={() => week(true)}
          >
            Semana
          </button>
        </div>
        <div className="cc-nav">
          <button
            type="button"
            aria-label={weekly ? "Semana anterior" : "Mês anterior"}
            disabled={!previous}
            onClick={() => previous && go(previous)}
          >
            <ChevronLeft size={16} />
          </button>
          <button type="button" onClick={() => go(today)}>
            Hoje
          </button>
          <button
            type="button"
            aria-label={weekly ? "Próxima semana" : "Próximo mês"}
            disabled={!next}
            onClick={() => next && go(next)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      {feedback && (
        <div className="cc-feedback" role="status">
          <span>{feedback.text}</span>
          {feedback.undo && (
            <button
              type="button"
              onClick={() =>
                feedback.undo &&
                commit(feedback.undo.row, feedback.undo.previous, true)
              }
            >
              <Undo2 size={14} />
              Desfazer
            </button>
          )}
        </div>
      )}
      <div className="cc-grid">
        <div className="cc-labels">
          {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        {weeks.map((w) => (
          <div
            className="cc-week"
            style={{
              gridTemplateRows:
                "32px repeat(" +
                Math.max(2, ...w.segments.map((s) => s.lane + 1)) +
                ", 29px) 5px",
            }}
            key={w.days.find(Boolean)}
          >
            {w.days.map((day, i) => {
              const items = w.segments.filter(
                (s) => s.start <= i && s.end >= i,
              );
              return (
                <div
                  key={i}
                  className="cc-cell"
                  style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
                  data-calendar-day={day ?? undefined}
                  data-preview={
                    (day && includesDate(drag?.period, day)) || undefined
                  }
                  data-current={day === today || undefined}
                >
                  {day && (
                    <>
                      <button
                        type="button"
                        className="cc-add"
                        aria-label={"Novo item em " + day}
                        aria-current={day === today ? "date" : undefined}
                        disabled={full}
                        onClick={() => create(day)}
                      >
                        <span>{Number(day.slice(-2))}</span>
                        <Plus size={14} />
                      </button>
                      <button
                        type="button"
                        className="cc-dot-day"
                        aria-label={
                          label(day) + " · " + items.length + " itens"
                        }
                        aria-pressed={day === anchor}
                        aria-current={day === today ? "date" : undefined}
                        onClick={() => move(day)}
                      >
                        {Number(day.slice(-2))}
                        <span>
                          {items.slice(0, 3).map(({ row }) => (
                            <i key={row.id} data-stage={row.status} />
                          ))}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            {w.segments.map(
              ({
                row,
                start: col,
                end,
                lane,
                continuesBefore,
                continuesAfter,
              }) => (
                <div
                  key={row.id}
                  className="cc-segment"
                  data-stage={row.status}
                  data-before={continuesBefore || undefined}
                  data-after={continuesAfter || undefined}
                  data-row={row.id}
                  style={{
                    gridColumn: col + 1 + " / " + (end + 2),
                    gridRow: lane + 2,
                  }}
                >
                  <button
                    type="button"
                    className="cc-bar"
                    title={describe(row)}
                    aria-label={describe(row)}
                    onPointerDown={(e) => start(e, row)}
                    onClick={() => edit(row.id)}
                    onKeyDown={(e) => {
                      if (e.key === "F2") {
                        e.preventDefault();
                        change(row);
                        return;
                      }
                      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)
                        return;
                      const delta: Record<string, number> = {
                        ArrowLeft: -1,
                        ArrowRight: 1,
                        ArrowUp: -7,
                        ArrowDown: 7,
                      };
                      if (!delta[e.key]) return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.repeat) return;
                      commit(
                        row,
                        adjustPeriod(row.period!, "move", delta[e.key]),
                      );
                      requestAnimationFrame(() =>
                        root.current
                          ?.querySelector<HTMLButtonElement>(
                            '[data-row="' + row.id + '"] .cc-bar',
                          )
                          ?.focus({ preventScroll: true }),
                      );
                    }}
                  >
                    <i />
                    <span>{title(row)}</span>
                  </button>
                  {pick(row)}
                  {!continuesBefore && (
                    <span
                      className="cc-edge cc-start"
                      aria-hidden
                      onPointerDown={(e) => start(e, row, "start")}
                    />
                  )}
                  {!continuesAfter && (
                    <span
                      className="cc-edge cc-end"
                      aria-hidden
                      onPointerDown={(e) => start(e, row, "end")}
                    />
                  )}
                </div>
              ),
            )}
          </div>
        ))}
      </div>
      {drag && (
        <div className="cc-hint" role="status">
          {drag.target ? periodLabel(drag.period) : "Solte sobre uma data"} ·
          Esc para cancelar
        </div>
      )}
      <div className="cc-agenda">
        <header>
          <strong>{label(anchor)}</strong>
          <button
            type="button"
            aria-label={"Novo item em " + anchor}
            disabled={full}
            onClick={() => create(anchor)}
          >
            <Plus size={15} />
            Novo item
          </button>
        </header>
        {agenda.length ? agenda.map(entry) : <p>Nenhum item para este dia.</p>}
      </div>
      {pending.length > 0 && (
        <details open>
          <summary>Sem data · {pending.length}</summary>
          {pending.map(entry)}
        </details>
      )}
      {outside.length > 0 && (
        <details>
          <summary>
            {weekly ? "Fora desta semana" : "Fora deste mês"} · {outside.length}
          </summary>
          {outside.map(entry)}
        </details>
      )}
      {changing && (
        <CalendarMove
          row={changing}
          initialDate={changing.period?.slice(0, 10) ?? anchor}
          apply={(period) => commit(changing, period)}
          close={() => change(undefined)}
        />
      )}
    </div>
  );
}
