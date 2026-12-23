import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  type KeyboardEvent,
  type ClipboardEvent,
  type MouseEvent,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Clipboard,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  Pin,
  Scissors,
  SquareDashed,
  Trash2,
  WrapText,
} from "lucide-react";
import type * as Y from "yjs";
import { RecordContext } from "./RecordContext";
import { PropertyCreation, fieldValue } from "./CollectionProperty";
import { useRelations } from "./CollectionRelations";
import {
  statusChoices,
  type CollectionData,
  type Field,
  type Row,
  type Status,
} from "./CollectionData";
import { applyPaste, planPaste, type PastePlan } from "./TablePaste";
import {
  bounds,
  cellText,
  inRange,
  insertSlot,
  tableText,
  tileText,
  type TableHistory,
  type TablePoint,
  type TableSelection,
  type Bounds,
} from "./TableRange";
import type { useTablePages } from "./TablePages";
import "./table-interaction.css";

type Layout = { hidden: string[]; wrap: string[]; fixed: string };
const initial: Layout = { hidden: [], wrap: ["name"], fixed: "name" };
function readLayout(key: string): Layout {
  if (!key) return initial;
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null");
    const valid = (v: unknown) =>
      Array.isArray(v) && v.every((x) => typeof x === "string");
    if (
      parsed &&
      valid(parsed.hidden) &&
      valid(parsed.wrap) &&
      typeof parsed.fixed === "string"
    )
      return parsed;
  } catch {
    /* Storage can be disabled in private browsing. */
  }
  return initial;
}
export function useColumnLayout(
  id: string,
  view: string,
  data: CollectionData,
) {
  const scope = useContext(RecordContext);
  const key = scope
    ? "orgmap:table:1:" +
      [
        scope.context.organizationId,
        scope.context.bootstrap.membership.id,
        scope.roomId,
        scope.path,
        id,
        view,
      ].join(":")
    : "";
  const [state, set] = useState(() => ({ key, layout: readLayout(key) }));
  const layout = state.key === key ? state.layout : readLayout(key);
  function update(patch: Partial<Layout>) {
    const next = { ...layout, ...patch };
    set({ key, layout: next });
    if (key)
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Session only. */
      }
  }
  const labels = new Map([
    ["name", "Nome"],
    ["status", "Status"],
    ["period", "Período"],
    ...data.fields.map(
      (f) => [f.id, f.label || "Sem nome"] as [string, string],
    ),
  ]);
  const hidden = layout.hidden.filter((k) => k !== "name" && labels.has(k));
  const fields = data.fields.filter((f) => !hidden.includes(f.id));
  const columns = [...labels.keys()].filter((k) => !hidden.includes(k));
  return { layout, update, fields, labels, columns, hidden };
}
type Menu = {
  x: number;
  y: number;
  column: string;
  row?: string;
  mode?: "left" | "right" | "bulk" | "hidden";
  scope: string;
};
type Props = {
  table: RefObject<HTMLTableElement | null>;
  collection: Y.Map<unknown>;
  data: CollectionData;
  rows: Row[];
  manual: boolean;
  status: Status;
  enabled: boolean;
  pageScope: string;
  pages: ReturnType<typeof useTablePages>;
  layout: ReturnType<typeof useColumnLayout>;
  widths: Record<string, number>;
  available: number;
  report: (msg: string) => void;
  review: (plan: PastePlan, target: HTMLElement) => void;
};
const toggle = (keys: string[], key: string) =>
  keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
const arrow: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
const isTyping = (target: HTMLElement) =>
  !!target.closest("input,textarea,select");
const excluded =
  ".library-popover, .ct-handle, .ct-sizer, .cg-period, .ct-open, .ct-column-menu, a, .collab-collection-confirm";
const canEdit = (field?: Field) =>
  !field?.spec ||
  ![
    "files",
    "formula",
    "lookup",
    "rollup",
    "duration",
    "button",
    "sequence",
    "createdBy",
    "createdAt",
    "editedBy",
    "editedAt",
  ].includes(field.spec.kind);
export function useTableInteraction({
  table,
  collection,
  data,
  rows,
  manual,
  status,
  enabled,
  pageScope,
  pages,
  layout: preferences,
  widths,
  available,
  report,
  review,
}: Props) {
  const { columns, labels, layout, update, hidden } = preferences;
  const { id, collections } = useRelations();
  const record = useContext(RecordContext);
  const members = new Map(
    record?.context.members
      .filter((member) => !member.status || member.status === "ACTIVE")
      .map((m) => [m.id, m.displayName]),
  );
  const scope = JSON.stringify([pageScope, columns, rows.map((row) => row.id)]);
  const [selection, select] = useState<TableSelection>();
  const range = bounds(selection, rows, columns, scope);
  const multi =
    range && (range.top !== range.bottom || range.left !== range.right);
  const [history, setHistory] = useState<TableHistory>();
  const [undone, setUndone] = useState(false);
  const [context, setContext] = useState<Menu>();
  const menu = context?.scope === scope ? context : undefined;
  const [bulk, setBulk] = useState("");
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const drag = useRef<
    { start: TablePoint; fill?: Bounds; last?: TablePoint } | undefined
  >(undefined);
  const suppress = useRef(false);
  const latest = useRef<() => void>(() => {});
  useEffect(() => () => history?.dispose(), [history]);
  function dismiss() {
    setContext(undefined);
    setError("");
    anchor.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!menu || !panel.current) return;
    const el = panel.current;
    if (el.showPopover && !el.matches(":popover-open")) el.showPopover();
    const position = () => {
      el.style.left =
        Math.max(8, Math.min(menu.x, window.innerWidth - el.offsetWidth - 10)) +
        "px";
      el.style.top =
        Math.max(
          8,
          Math.min(menu.y, window.innerHeight - el.offsetHeight - 10),
        ) + "px";
    };
    position();
    el.querySelector<HTMLElement>(
      menu.mode && menu.mode !== "hidden"
        ? "input:not(:disabled)"
        : "button:not(:disabled)",
    )?.focus({ preventScroll: true });
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(position)
        : undefined;
    observer?.observe(el);
    const close = (e: Event) => {
      if (e.target instanceof Node && !el.contains(e.target))
        setContext(undefined);
    };
    document.addEventListener("pointerdown", close, true);
    window.addEventListener("scroll", close, true);
    return () => {
      observer?.disconnect();
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);
  useEffect(() => {
    const end = () => latest.current();
    const cancel = () => {
      drag.current = undefined;
      suppress.current = false;
    };
    window.addEventListener("mouseup", end, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("mouseup", end, true);
      window.removeEventListener("blur", cancel);
    };
  }, []);
  function focus(point: TablePoint, extend = false, retain = false) {
    const i = rows.findIndex((r) => r.id === point.row),
      j = columns.indexOf(point.column);
    if (i < 0 || j < 0) return;
    select((prev) => ({
      from: extend && prev?.scope === scope ? prev.from : point,
      to: point,
      scope,
    }));
    if (retain) return;
    if (i < pages.start || i >= pages.end) pages.focusCell(rows[i], j, true);
    else table.current?.tBodies[0].rows[i - pages.start]?.cells[j]?.focus();
  }
  function cell(target: HTMLElement) {
    const td = target.closest("td"),
      row = td?.closest("tr")?.dataset.collectionRow;
    if (!td || !row || !columns[td.cellIndex] || target.closest(excluded))
      return;
    return { row, column: columns[td.cellIndex] };
  }
  function preview(field: Field, row: Row) {
    return fieldValue(field, row, rows, collections, id, members);
  }
  function grid(r: Bounds) {
    return rows
      .slice(r.top, r.bottom + 1)
      .map((row) =>
        columns
          .slice(r.left, r.right + 1)
          .map((key) => cellText(row, key, data, collections, preview)),
      );
  }
  function run(command: () => void) {
    try {
      command();
    } catch (e) {
      const msg =
        e instanceof Error
          ? e.message
          : "Não foi possível alterar o intervalo.";
      if (menu) setError(msg);
      else report(msg);
    }
  }
  function remember(operation: TableHistory, message: string) {
    setHistory(operation);
    setUndone(false);
    report(message);
  }
  function apply(plan: PastePlan, label = "colagem") {
    if (!enabled) return;
    if (!plan.created && !plan.preview.length) {
      report("Os valores já estão na tabela.");
      return;
    }
    let restore = applyPaste(collection, plan, rows, collections);
    remember(
      {
        label,
        undo: () => restore(collections),
        redo: () => {
          restore = applyPaste(collection, plan, rows, collections);
          return true;
        },
        dispose: () => restore.dispose(),
      },
      plan.preview.length === 1
        ? "Célula atualizada."
        : plan.preview.length + " células atualizadas.",
    );
  }
  function historyAction() {
    if (!enabled || !history) return;
    let ok = false;
    try {
      ok = undone ? history.redo() : history.undo();
    } catch {
      /* A collaborator may have changed the schema or value. */
    }
    if (!ok) {
      setHistory(undefined);
      report("Os dados mudaram. A edição foi preservada.");
      return;
    }
    setUndone(!undone);
    report(undone ? "Alteração refeita." : "Alteração desfeita.");
  }
  function plan(r: Bounds, text: string) {
    return planPaste(
      data,
      rows,
      rows[r.top].id,
      r.left,
      text,
      status,
      collections,
      columns,
      members,
    );
  }
  function updateRange(r: Bounds, text: string, label: string) {
    if (!enabled) return;
    apply(plan(r, tileText(text, r)), label);
  }
  function clear(r: Bounds) {
    if (
      columns
        .slice(r.left, r.right + 1)
        .some((k) => !canEdit(data.fields.find((f) => f.id === k)))
    )
      throw Error("O intervalo inclui uma propriedade protegida.");
    updateRange(r, '""', "limpeza");
  }
  function fill(r: Bounds, end: number) {
    if (end <= r.bottom) return;
    const values = grid(r);
    if (
      columns
        .slice(r.left, r.right + 1)
        .some((k) => !canEdit(data.fields.find((f) => f.id === k)))
    )
      throw Error("O intervalo inclui uma propriedade protegida.");
    const target = { ...r, top: r.bottom + 1, bottom: end };
    apply(
      plan(
        target,
        tableText(
          Array.from(
            { length: end - r.bottom },
            (_, i) => values[i % values.length],
          ),
        ),
      ),
      "preenchimento",
    );
  }
  latest.current = () => {
    const active = drag.current;
    drag.current = undefined;
    if (!active?.last) return;
    suppress.current = true;
    window.setTimeout(() => {
      suppress.current = false;
    }, 0);
    if (active.fill) {
      const end = rows.findIndex((r) => r.id === active.last?.row);
      run(() => fill(active.fill!, end));
    }
  };
  function mouseDown(e: MouseEvent<HTMLTableElement>) {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    suppress.current = false;
    const point = cell(target);
    if (!point) {
      if (!target.closest(excluded)) select(undefined);
      return;
    }
    const filling = target.closest(".ct-fill");
    if (filling && range) {
      e.preventDefault();
      drag.current = { start: point, fill: range };
      return;
    }
    if (e.shiftKey && range) {
      e.preventDefault();
      focus(point, true);
      suppress.current = true;
      window.setTimeout(() => {
        suppress.current = false;
      }, 350);
      return;
    }
    drag.current = { start: point };
    focus(point, false, true);
    if (!target.closest("input,button,textarea,select")) {
      e.preventDefault();
      target.closest("td")?.focus();
    }
  }
  function mouseMove(e: MouseEvent<HTMLTableElement>) {
    const gesture = drag.current;
    if (!gesture || !(e.buttons & 1)) return;
    const point = cell(e.target as HTMLElement);
    if (!point) return;
    if (gesture.fill) point.column = columns[gesture.fill.right];
    const prev = gesture.last ?? gesture.start;
    if (prev.column === point.column && prev.row === point.row) return;
    e.preventDefault();
    gesture.last = point;
    window.getSelection()?.removeAllRanges();
    const start = gesture.fill
      ? { row: rows[gesture.fill.top].id, column: columns[gesture.fill.left] }
      : gesture.start;
    select({ from: start, to: point, scope });
    (e.target as HTMLElement).closest("td")?.focus({ preventScroll: true });
  }
  function clipboard(e: ClipboardEvent<HTMLTableElement>) {
    const target = e.target as HTMLElement;
    if (
      !range ||
      target.closest(excluded) ||
      (!multi && isTyping(target)) ||
      !cell(target)
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData.setData("text/plain", tableText(grid(range)));
    if (e.type === "cut" && enabled) run(() => clear(range));
  }
  function paste(e: ClipboardEvent<HTMLTableElement>) {
    if (!enabled) return;
    const target = e.target as HTMLElement,
      point = cell(target);
    if (!point) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    if (!multi && isTyping(target) && !/[\t\n\r]/.test(text)) return;
    e.preventDefault();
    e.stopPropagation();
    const i = rows.findIndex((r) => r.id === point.row),
      j = columns.indexOf(point.column);
    const dest = multi ? range : { top: i, bottom: i, left: j, right: j };
    run(() => {
      const result = plan(dest, tileText(text, dest));
      if (result.created || result.preview.length > 1) review(result, target);
      else apply(result);
    });
  }
  function navigate(e: KeyboardEvent<HTMLTableElement>) {
    const target = e.target as HTMLElement;
    if (
      e.nativeEvent.isComposing ||
      e.defaultPrevented ||
      target.closest(excluded) ||
      e.altKey
    )
      return false;
    const point = cell(target);
    if (!point) return false;
    const i = rows.findIndex((r) => r.id === point.row),
      j = columns.indexOf(point.column);
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
      return true;
    };
    if (e.key === "Escape") {
      if (target.tagName === "TD" && !multi) {
        select(undefined);
        target.blur();
      } else focus(point);
      return stop();
    }
    if (e.key === "F10" && e.shiftKey) {
      const box = target.getBoundingClientRect();
      openMenu(point.column, target, point.row, box.left, box.bottom);
      return stop();
    }
    const typing = isTyping(target);
    if (
      typing &&
      !multi &&
      !(e.shiftKey && ["ArrowDown", "ArrowUp"].includes(e.key))
    )
      return false;
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === "z" && history && undone === e.shiftKey) {
        historyAction();
        return stop();
      }
      if (e.key.toLowerCase() === "a" && rows.length) {
        select({
          from: { row: rows[0].id, column: columns[0] },
          to: { row: rows.at(-1)!.id, column: columns.at(-1)! },
          scope,
        });
        return stop();
      }
      if (e.key.toLowerCase() === "d" && multi && enabled) {
        run(() => fill({ ...range, bottom: range.top }, range.bottom));
        return stop();
      }
      return false;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && enabled && range) {
      run(() => clear(range));
      return stop();
    }
    if ((e.key === "Enter" || e.key === "F2") && target.tagName === "TD") {
      const control = target.querySelector<HTMLElement>(
        "input:not([type=hidden]),button:not(.ct-open,.ct-fill,.ct-handle button)",
      );
      if (control instanceof HTMLInputElement) {
        control.focus();
        control.select();
      } else control?.click();
      return stop();
    }
    const move = arrow[e.key];
    if (!move && !(e.key === "Tab" && target.tagName === "TD")) return false;
    const step = i * columns.length + j + (e.shiftKey ? -1 : 1);
    const a = move ? i + move[0] : Math.floor(step / columns.length),
      b = move ? j + move[1] : step % columns.length;
    if (!rows[a] || !columns[b]) return false;
    if (!range) select({ from: point, to: point, scope });
    focus({ row: rows[a].id, column: columns[b] }, !!move && e.shiftKey);
    return stop();
  }
  function openMenu(
    column: string,
    el: HTMLElement,
    row?: string,
    x?: number,
    y?: number,
    mode?: Menu["mode"],
  ) {
    anchor.current = el;
    if (
      row &&
      !inRange(
        range,
        rows.findIndex((r) => r.id === row),
        columns.indexOf(column),
      )
    )
      focus({ row, column }, false, true);
    const box = el.getBoundingClientRect();
    setBulk("");
    setError("");
    setContext({
      x: x ?? box.left,
      y: y ?? box.bottom + 4,
      row,
      column,
      scope,
      mode,
    });
  }
  function onContextMenu(e: MouseEvent<HTMLTableElement>) {
    const target = e.target as HTMLElement;
    if (target.closest(excluded)) return;
    if (
      target instanceof HTMLInputElement &&
      target.selectionStart !== target.selectionEnd
    )
      return;
    const td = target.closest<HTMLTableCellElement>("td,th"),
      row = td?.closest("tr")?.dataset.collectionRow;
    if (!td || !columns[td.cellIndex] || (!row && td.tagName !== "TH")) return;
    e.preventDefault();
    e.stopPropagation();
    openMenu(columns[td.cellIndex], td, row, e.clientX, e.clientY);
  }
  const col = menu?.column ?? "name",
    field = data.fields.find((f) => f.id === col);
  const requested = columns.indexOf(layout.fixed);
  let frozenWidth = 0,
    fixed = -1;
  const offsets = new Map<string, number>();
  for (const [i, key] of columns.entries()) {
    if (
      i > requested ||
      (available && frozenWidth + widths[key] > available - 128)
    )
      break;
    offsets.set(key, frozenWidth);
    frozenWidth += widths[key];
    fixed = i;
  }
  function columnProps(key: string) {
    const index = columns.indexOf(key);
    const offset = offsets.get(key) ?? 0;
    return {
      "data-grid-key": key,
      "data-wrap": layout.wrap.includes(key) || undefined,
      "data-fixed": index <= fixed || undefined,
      "data-freeze-edge": index === fixed || undefined,
      style:
        index <= fixed
          ? ({ "--ct-left": offset + "px" } as CSSProperties)
          : undefined,
    };
  }
  function cellProps(row: Row, key: string, i: number) {
    const j = columns.indexOf(key),
      active = inRange(range, i, j);
    return {
      ...columnProps(key),
      tabIndex: -1,
      "data-grid-selected": active || undefined,
      "data-grid-top": (active && i === range!.top) || undefined,
      "data-grid-bottom": (active && i === range!.bottom) || undefined,
      "data-grid-left": (active && j === range!.left) || undefined,
      "data-grid-right": (active && j === range!.right) || undefined,
      onFocus: (e: React.FocusEvent<HTMLTableCellElement>) => {
        if (
          !drag.current &&
          e.target !== e.currentTarget &&
          !(e.target as HTMLElement).closest(excluded)
        ) {
          const point = { row: row.id, column: key };
          select({ scope, from: point, to: point });
        }
      },
    };
  }
  function fillHandle(i: number, key: string) {
    if (
      !enabled ||
      !range ||
      range.bottom !== i ||
      i >= rows.length - 1 ||
      columns[range.right] !== key ||
      !canEdit(data.fields.find((f) => f.id === key))
    )
      return null;
    return (
      <span
        className="ct-fill"
        title="Arraste para preencher as linhas abaixo"
        aria-hidden="true"
      />
    );
  }
  function menuButton(key: string) {
    return (
      <button
        type="button"
        className="ct-column-menu"
        aria-label={"Opções da coluna " + labels.get(key)}
        aria-haspopup="dialog"
        aria-expanded={menu?.column === key && !menu.row}
        onClick={(e) => openMenu(key, e.currentTarget)}
      >
        <Ellipsis size={15} />
      </button>
    );
  }
  function insertRow(after: boolean) {
    if (!menu?.row || !enabled || !manual) return;
    run(() => {
      const result = insertSlot(collection, data, menu.row!, after, {
        kind: "rows",
        status,
      });
      remember(result, "Linha inserida.");
      dismiss();
      requestAnimationFrame(() => {
        const input = table.current?.querySelector<HTMLInputElement>(
          'tr[data-collection-row="' + result.id + '"] .ct-edit-name input',
        );
        if (input) input.focus();
        else
          report(
            "Linha inserida. Confira a paginação e os filtros desta vista.",
          );
      });
    });
  }
  async function copy(cut: boolean) {
    if (!range) return;
    try {
      await navigator.clipboard.writeText(tableText(grid(range)));
      if (cut && enabled) clear(range);
      else report("Intervalo copiado.");
      dismiss();
    } catch (err) {
      (menu ? setError : report)(
        err instanceof Error && !(err instanceof DOMException)
          ? err.message
          : "Use o atalho de copiar do teclado.",
      );
    }
  }
  async function pasteMenu() {
    if (!range || !enabled) return;
    try {
      const text = await navigator.clipboard.readText();
      const prepared = plan(range, tileText(text, range));
      review(prepared, anchor.current!);
      dismiss();
    } catch (err) {
      setError(
        err instanceof Error && !(err instanceof DOMException)
          ? err.message
          : "Use o atalho de colar do teclado.",
      );
    }
  }
  const shown = range ? range.bottom - range.top + 1 : 0;
  const options =
    col === "status" || field?.spec?.kind === "status"
      ? statusChoices(data.statusOptions).map((o) => o.label)
      : field?.spec?.kind === "select" || field?.spec?.kind === "multiSelect"
        ? field.spec.options.filter(
            (_, i) => !field.presentation?.hidden?.includes(i),
          )
        : field?.spec?.kind === "checkbox"
          ? ["Sim", "Não"]
          : field?.spec?.kind === "person"
            ? [...members.values()]
            : [];
  const submit = (value: string) =>
    run(() => {
      if (range) updateRange(range, tableText([[value]]), "edição em massa");
      dismiss();
    });
  const step = (mode: Menu["mode"]) => {
    setError("");
    if (menu) setContext({ ...menu, mode });
  };
  function item(
    label: string,
    icon: ReactNode,
    action: () => void,
    disabled = false,
  ) {
    return (
      <button
        type="button"
        className="library-popover-option"
        disabled={disabled}
        onClick={action}
      >
        {icon}
        {label}
      </button>
    );
  }
  const popup = menu && (
    <div
      ref={panel}
      className="library-popover ct-context"
      role="dialog"
      data-popover-open=""
      aria-label="Ações da tabela"
      popover="auto"
      onToggle={(e) => {
        if (e.newState === "closed") setContext(undefined);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          if (menu.mode && menu.mode !== "hidden") step(undefined);
          else dismiss();
          return;
        }
        if (
          !["ArrowDown", "ArrowUp"].includes(e.key) ||
          menu.mode === "left" ||
          menu.mode === "right"
        )
          return;
        const buttons = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        );
        if (!buttons.length) return;
        e.preventDefault();
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[
          (i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + buttons.length) %
            buttons.length
        ].focus();
      }}
    >
      {menu.mode &&
        menu.mode !== "hidden" &&
        item("Voltar", <ArrowLeft size={14} />, () => step(undefined))}
      <div className="library-popover-heading">
        {menu.mode === "hidden" ? "Colunas ocultas" : labels.get(col)}
      </div>
      {menu.mode === "hidden" ? (
        <>
          {hidden.map((k) => (
            <button
              key={k}
              type="button"
              className="library-popover-option"
              onClick={() => {
                update({ hidden: hidden.filter((id) => id !== k) });
                dismiss();
              }}
            >
              <Eye size={15} />
              {labels.get(k)}
            </button>
          ))}
          {item("Mostrar todas", <Eye size={15} />, () => {
            update({ hidden: [] });
            dismiss();
          })}
        </>
      ) : menu.mode === "left" || menu.mode === "right" ? (
        <PropertyCreation
          fields={data.fields}
          add={(name, spec, named) => {
            if (!enabled) return false;
            if (
              !named &&
              (spec?.kind === "relation" || spec?.kind === "rollup")
            )
              name =
                (spec.kind === "relation" ? "Relação " : "Agregação ") +
                (data.fields.length + 1);
            try {
              const result = insertSlot(
                collection,
                data,
                col,
                menu.mode === "right",
                { kind: "fields", label: name, spec },
              );
              remember(result, "Coluna inserida.");
              dismiss();
              return true;
            } catch (err) {
              setError((err as Error).message);
              return false;
            }
          }}
        />
      ) : menu.mode === "bulk" ? (
        <>
          <input
            autoFocus
            aria-label="Valor para todas as linhas"
            value={bulk}
            placeholder="Digite o novo valor…"
            onChange={(e) => setBulk(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit(bulk);
              }
            }}
          />
          {options
            .filter((v) => v.toLowerCase().includes(bulk.toLowerCase()))
            .map((v, i) => (
              <button
                key={i}
                type="button"
                className="library-popover-option"
                onClick={() => submit(v)}
              >
                {v}
              </button>
            ))}
          {item(
            "Aplicar a " + shown + " linhas",
            <Check size={15} />,
            () => submit(bulk),
            !bulk,
          )}
        </>
      ) : (
        <>
          {menu.row && range && (
            <>
              {item("Copiar", <Copy size={15} />, () => void copy(false))}
              {enabled && (
                <>
                  {item(
                    "Recortar",
                    <Scissors size={15} />,
                    () => void copy(true),
                  )}
                  {item(
                    "Colar",
                    <Clipboard size={15} />,
                    () => void pasteMenu(),
                  )}
                  {multi &&
                    range.left === range.right &&
                    canEdit(field) &&
                    item(
                      "Editar " + shown + " linhas",
                      <SquareDashed size={15} />,
                      () => step("bulk"),
                    )}
                  {shown > 1 &&
                    item("Preencher para baixo", <ArrowDown size={15} />, () =>
                      run(() => {
                        fill({ ...range, bottom: range.top }, range.bottom);
                        dismiss();
                      }),
                    )}
                  {item("Limpar valores", <Trash2 size={15} />, () =>
                    run(() => {
                      clear(range);
                      dismiss();
                    }),
                  )}
                  <hr />
                  {manual ? (
                    <>
                      {item("Inserir linha acima", <ArrowUp size={15} />, () =>
                        insertRow(false),
                      )}
                      {item(
                        "Inserir linha abaixo",
                        <ArrowDown size={15} />,
                        () => insertRow(true),
                      )}
                    </>
                  ) : (
                    <small>Use a ordem manual para inserir entre linhas.</small>
                  )}
                </>
              )}
              <hr />
            </>
          )}
          {item(
            "Selecionar coluna",
            <SquareDashed size={15} />,
            () => {
              dismiss();
              if (rows.length) {
                focus({ row: rows[0].id, column: col });
                select({
                  from: { row: rows[0].id, column: col },
                  to: { row: rows.at(-1)!.id, column: col },
                  scope,
                });
              }
            },
            !rows.length,
          )}
          {item(
            layout.fixed === col ? "Descongelar colunas" : "Congelar até aqui",
            <Pin size={15} />,
            () => {
              if (
                layout.fixed !== col &&
                available &&
                columns
                  .slice(0, columns.indexOf(col) + 1)
                  .reduce((sum, k) => sum + widths[k], 0) >
                  available - 128
              ) {
                setError(
                  "Reduza a largura das colunas ou amplie a tabela para congelar até aqui.",
                );
                return;
              }
              update({ fixed: layout.fixed === col ? "" : col });
              dismiss();
            },
          )}
          {item(
            layout.wrap.includes(col) ? "Usar uma linha" : "Quebrar texto",
            <WrapText size={15} />,
            () => {
              update({ wrap: toggle(layout.wrap, col) });
              dismiss();
            },
          )}
          {col !== "name" &&
            item("Ocultar nesta vista", <EyeOff size={15} />, () => {
              update({
                hidden: [...hidden, col],
                ...(layout.fixed === col ? { fixed: "name" } : {}),
              });
              dismiss();
            })}
          {!!hidden.length &&
            item("Mostrar colunas ocultas", <Eye size={15} />, () =>
              step("hidden"),
            )}
          {enabled && (field || col === "period") && (
            <>
              <hr />
              {field &&
                item("Inserir coluna à esquerda", <ArrowLeft size={15} />, () =>
                  step("left"),
                )}
              {item("Inserir coluna à direita", <ArrowRight size={15} />, () =>
                step("right"),
              )}
            </>
          )}
        </>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
  const toolbar = (multi || hidden.length > 0) && (
    <div className="ct-range-tools">
      {multi && (
        <>
          <span role="status">
            {shown * (range.right - range.left + 1)} células
          </span>
          {enabled &&
            range.left === range.right &&
            canEdit(data.fields.find((f) => f.id === columns[range.left])) && (
              <button
                type="button"
                onClick={(e) =>
                  openMenu(
                    columns[range.left],
                    e.currentTarget,
                    rows[range.top].id,
                    undefined,
                    undefined,
                    "bulk",
                  )
                }
              >
                Editar seleção
              </button>
            )}
          <button type="button" onClick={() => void copy(false)}>
            Copiar
          </button>
          <button type="button" onClick={() => select(undefined)}>
            Cancelar
          </button>
        </>
      )}
      {!!hidden.length && (
        <button
          type="button"
          onClick={(e) =>
            openMenu(
              "name",
              e.currentTarget,
              undefined,
              undefined,
              undefined,
              "hidden",
            )
          }
        >
          <EyeOff size={14} />
          {hidden.length} {hidden.length === 1 ? "oculta" : "ocultas"}
        </button>
      )}
    </div>
  );
  return {
    popup,
    toolbar,
    frozenWidth,
    apply,
    history,
    undone,
    historyAction,
    clearHistory: () => setHistory(undefined),
    columnProps,
    cellProps,
    menuButton,
    fillHandle,
    navigate,
    handlers: {
      onContextMenu,
      onMouseDownCapture: mouseDown,
      onMouseMoveCapture: mouseMove,
      onCopyCapture: clipboard,
      onCutCapture: clipboard,
      onPasteCapture: paste,
      onClickCapture: (e: MouseEvent<HTMLTableElement>) => {
        if (suppress.current) {
          e.preventDefault();
          e.stopPropagation();
          suppress.current = false;
        }
      },
    },
  };
}
