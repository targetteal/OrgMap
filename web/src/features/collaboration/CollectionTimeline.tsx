import {
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { ArrowLeftRight, Undo2, Check, MoveHorizontal } from "lucide-react";
import {
  adjustPeriod,
  periodLabel,
  span,
  type Adjustment,
} from "./timelinePeriod";
import { statusChoices, statusValue, type Row } from "./CollectionData";
import type { StatusOption } from "../../../../packages/contracts/collection-status";
import "./timeline.css";

export type Reschedule = (
  id: string,
  expected: string | undefined,
  period: string | undefined,
) => boolean;
type Gesture = {
  pointer: number;
  id: string;
  initial: string;
  action: Adjustment;
  x: number;
  scroll: number;
  unit: number;
  moved: boolean;
};
type Change = { id: string; before: string; after: string };
type Props = {
  days: string[];
  today: string;
  weekly: boolean;
  rows: Row[];
  statusOptions?: StatusOption[];
  allRows: Row[];
  reveal: (date: number) => void;
  edit: (id: string) => void;
  create: (date: string) => void;
  full: boolean;
  reschedule: Reschedule;
};
export function CollectionTimeline({
  days,
  today,
  weekly,
  rows,
  statusOptions,
  allRows,
  reveal,
  edit,
  create,
  full,
  reschedule,
}: Props) {
  const choices = statusChoices(statusOptions);
  const grid = useRef<HTMLDivElement>(null);
  const help = useId();
  const [windowDays, setWindowDays] = useState({ start: 0, end: 0 });
  function jump(index: number) {
    const el = grid.current,
      view = el?.parentElement;
    if (!el || !view) return;
    const rail = el.querySelector<HTMLElement>(".ct-axis")!.offsetWidth;
    const unit = (el.clientWidth - rail) / count;
    view.scrollLeft =
      Math.round(index + 0.5 - (view.clientWidth - rail) / unit / 2) * unit;
  }
  const [touchEditing, setTouchEditing] = useState(false);
  const drag = useRef<Gesture | null>(null);
  const [draft, preview] = useState<{ id: string; period: string }>();
  const [last, remember] = useState<Change>();
  const [notice, announce] = useState("");
  const first = days[0],
    count = days.length,
    base = Date.parse(first);
  const suppress = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const el = grid.current,
      view = el?.parentElement;
    if (!el || !view) return;
    const periods = rows.map((row) => span(row.period!, base, count)!);
    const firstEvent = periods[0];
    const selected = days.includes(today)
      ? days.indexOf(today)
      : firstEvent
        ? firstEvent.start - 1
        : 0;
    let size = -1;
    const align = () => {
      const rail = el.querySelector<HTMLElement>(".ct-axis")?.offsetWidth ?? 0;
      const width = Math.max(0, view.clientWidth - rail);
      if (width === size || !width) return;
      size = width;
      const unit = (el.clientWidth - rail) / count;
      if (el.clientWidth <= view.clientWidth) {
        view.scrollLeft = 0;
        return;
      }
      let center = (selected + 0.5) * unit;
      if (firstEvent && width < 490) {
        const start = (firstEvent.start - 1) * unit,
          end = (firstEvent.end - 1) * unit;
        center = start + Math.min(end - start, width - 20) / 2;
      }
      if (periods.length) {
        const from = Math.min(...periods.map((p) => p.start)) - 1;
        const to = Math.max(...periods.map((p) => p.end)) - 1;
        if ((to - from) * unit <= width) center = ((from + to) * unit) / 2;
      }
      view.scrollLeft = Math.max(
        0,
        Math.round((center - width / 2) / unit) * unit,
      );
    };
    const update = () => {
      const rail = el.querySelector<HTMLElement>(".ct-axis")!.offsetWidth;
      const unit = (el.clientWidth - rail) / count;
      if (!unit) return;
      const start = Math.round(view.scrollLeft / unit);
      const end = Math.min(
        count,
        Math.round((view.scrollLeft + view.clientWidth - rail) / unit),
      );
      setWindowDays((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end },
      );
    };
    align();
    update();
    view.addEventListener("scroll", update);
    if (typeof ResizeObserver === "undefined")
      return () => view.removeEventListener("scroll", update);
    const observer = new ResizeObserver(() => {
      align();
      update();
    });
    observer.observe(view);
    observer.observe(el);
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", update);
    };
  }, [first, count, rows.map((row) => row.id).join(",")]);
  useLayoutEffect(() => {
    if (drag.current && !rows.some((r) => r.id === drag.current?.id)) {
      cancel();
      remember(undefined);
      announce("O item saiu desta vista durante a edição.");
    }
  }, [rows]);
  function cancel() {
    drag.current = null;
    preview(undefined);
  }
  function apply(row: Row, before: string, after: string, undo = false) {
    if (before === after) return;
    if (!reschedule(row.id, before, after)) {
      remember(undefined);
      announce("O período mudou durante a edição. Confira as novas datas.");
      return;
    }
    remember(undo ? undefined : { id: row.id, before, after });
    announce(
      (undo ? "Restaurado · " : "") +
        (row.name || "Item sem nome") +
        " · " +
        periodLabel(after),
    );
  }
  function begin(e: PointerEvent<HTMLButtonElement>, row: Row) {
    suppress.current = undefined;
    if (e.pointerType === "touch" && !touchEditing) return;
    if (e.button !== 0 || !e.isPrimary || !grid.current || drag.current) return;
    const handle = (e.target as HTMLElement).dataset.edge;
    const action = handle === "start" || handle === "end" ? handle : "move";
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: row.id,
      pointer: e.pointerId,
      initial: row.period!,
      action,
      x: e.clientX,
      scroll: grid.current.parentElement!.scrollLeft,
      unit: grid.current
        .querySelector<HTMLElement>(".ct-column")!
        .getBoundingClientRect().width,
      moved: false,
    };
  }
  function position(e: PointerEvent<HTMLButtonElement>) {
    const g = drag.current;
    if (!g || g.pointer !== e.pointerId || !grid.current) return;
    const dx =
      e.clientX - g.x + grid.current.parentElement!.scrollLeft - g.scroll;
    if (!g.moved && Math.abs(dx) < 5) return;
    g.moved = true;
    const period = adjustPeriod(g.initial, g.action, Math.round(dx / g.unit));
    return { id: g.id, period };
  }
  function finish(e: PointerEvent<HTMLButtonElement>, row: Row) {
    const g = drag.current;
    if (!g || g.pointer !== e.pointerId) return;
    const result = position(e);
    cancel();
    if (!result) return;
    suppress.current = row.id;
    apply(row, g.initial, result.period);
  }
  const prior =
    last && allRows.find((r) => r.id === last.id && r.period === last.after);
  return (
    <>
      {!weekly &&
        windowDays.end > 0 &&
        windowDays.end - windowDays.start < count && (
          <div
            className="ct-overview"
            role="group"
            aria-label="Navegar pelo mês"
          >
            {days.map((date, i) => {
              const n = rows.filter(
                (r) =>
                  r.period!.slice(0, 10) <= date &&
                  r.period!.slice(-10) >= date,
              ).length;
              const label =
                periodLabel(date) + " · " + n + (n === 1 ? " item" : " itens");
              return (
                <button
                  key={date}
                  type="button"
                  title={label}
                  aria-label={label}
                  data-visible={i >= windowDays.start && i < windowDays.end}
                  onClick={() => jump(i)}
                >
                  <i
                    style={{ height: n ? Math.min(18, 4 + n * 4) : 2 }}
                    data-empty={!n}
                  />
                  <span>{i === 0 || (i + 1) % 5 === 0 ? i + 1 : ""}</span>
                </button>
              );
            })}
          </div>
        )}
      <div className="ct-touch">
        <button
          type="button"
          aria-pressed={touchEditing}
          onClick={() => {
            cancel();
            setTouchEditing(!touchEditing);
          }}
        >
          {touchEditing ? <Check size={15} /> : <MoveHorizontal size={15} />}
          {touchEditing ? "Concluir ajustes" : "Ajustar datas"}
        </button>
        {touchEditing && <small>Arraste a barra ou as pontas</small>}
      </div>
      <div
        data-touch-editing={touchEditing}
        ref={grid}
        className="cv-timeline"
        style={{
          minWidth:
            "calc(var(--ct-rail) + " + count * (weekly ? 28 : 34) + "px)",
          gridTemplateColumns:
            "var(--ct-rail) repeat(" + count + ",minmax(0,1fr))",
        }}
      >
        <strong className="ct-axis">Nome</strong>
        {days.map((date, i) => {
          const weekday = new Date(date).getUTCDay();
          return (
            <div
              key={date}
              className="ct-column"
              data-weekend={weekday === 0 || weekday === 6}
              style={{ gridRow: "1 / " + (rows.length + 2), gridColumn: i + 2 }}
            >
              <button
                type="button"
                disabled={full}
                className="cv-day"
                aria-current={date === today ? "date" : undefined}
                aria-label={"Novo item em " + date}
                onClick={() => create(date)}
              >
                <span>
                  {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][weekday]}
                </span>
                <b>{Number(date.slice(-2))}</b>
              </button>
              {date === today && <i className="cv-today" />}
            </div>
          );
        })}
        {rows.map((r, index) => {
          const active = draft?.id === r.id;
          const period = active ? draft.period : r.period!;
          const bounds =
            span(period, base, count) ??
            (period < first
              ? { start: 1, end: 2 }
              : { start: count, end: count + 1 });
          const name = r.name || "Item sem nome";
          const clippedStart = period.slice(0, 10) < first,
            clippedEnd = period.slice(-10) > days[count - 1];

          const side = bounds.start + bounds.end > count + 2 ? "left" : "right";
          const label =
            name +
            " · " +
            periodLabel(period) +
            " · " +
            choices.find(
              (option) => option.id === statusValue(r, statusOptions),
            )!.label;
          return (
            <Fragment key={r.id}>
              <button
                type="button"
                className="ct-track-name"
                data-stage={r.status}
                style={{ gridRow: index + 2, gridColumn: 1 }}
                title={label}
                aria-label={"Abrir " + name}
                onClick={() => edit(r.id)}
              >
                <span>{name}</span>
                <small>
                  {period
                    .split("/")
                    .map((date) => date.slice(8) + "/" + date.slice(5, 7))
                    .join(" – ")}
                </small>
              </button>
              <div
                className="ct-slot"
                data-stage={r.status}
                data-drag={active}
                data-side={side}
                style={{
                  gridRow: index + 2,
                  gridColumn: bounds.start + 1 + " / " + (bounds.end + 1),
                }}
              >
                <button
                  className="cv-event"
                  type="button"
                  aria-label={label}
                  title={label}
                  aria-describedby={help}
                  data-before={clippedStart}
                  data-after={clippedEnd}
                  onPointerDown={(e) => begin(e, r)}
                  onPointerMove={(e) => {
                    const next = position(e);
                    if (
                      next &&
                      (draft?.id !== next.id || draft.period !== next.period)
                    )
                      preview(next);
                  }}
                  onPointerUp={(e) => finish(e, r)}
                  onPointerCancel={cancel}
                  onLostPointerCapture={cancel}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && drag.current) {
                      e.stopPropagation();
                      e.preventDefault();
                      suppress.current = r.id;
                      cancel();
                      return;
                    }
                    if (
                      e.ctrlKey ||
                      e.metaKey ||
                      !["ArrowLeft", "ArrowRight"].includes(e.key)
                    )
                      return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (!drag.current)
                      apply(
                        r,
                        r.period!,
                        adjustPeriod(
                          r.period!,
                          e.altKey ? "start" : e.shiftKey ? "end" : "move",
                          e.key === "ArrowLeft" ? -1 : 1,
                        ),
                      );
                  }}
                  onClick={(e) => {
                    if (e.detail && suppress.current === r.id) {
                      suppress.current = undefined;
                      return;
                    }
                    edit(r.id);
                  }}
                >
                  {!clippedStart && <i data-edge="start" aria-hidden="true" />}
                  {bounds.end - bounds.start >= 5 && <span>{name}</span>}
                  {!clippedEnd && <i data-edge="end" aria-hidden="true" />}
                </button>
                {active && <output>{periodLabel(period)}</output>}
              </div>
            </Fragment>
          );
        })}
      </div>
      <div className="ct-feedback">
        <span role="status">{notice}</span>
        {last && prior && !span(last.after, base, count) && (
          <button
            type="button"
            onClick={() => reveal(Date.parse(last.after.slice(0, 10)))}
          >
            Ver período
          </button>
        )}
        {last && prior && (
          <button
            type="button"
            onClick={() => apply(prior, last.after, last.before, true)}
          >
            <Undo2 size={14} />
            Desfazer
          </button>
        )}
        <span id={help}>
          <ArrowLeftRight size={13} />
          Setas movem · Alt ajusta início · Shift ajusta fim
        </span>
      </div>
    </>
  );
}
