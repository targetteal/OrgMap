import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ArrowLeftRight, PanelsTopLeft, Columns2 } from "lucide-react";
import type { Room } from "./model";
import "./ReaderPair.css";

// Only IDs live here. Re-resolve both documents against the current access list on every render.
export function useReaderPair(
  stage: RefObject<HTMLDivElement | null>,
  primary: Room | undefined,
  rooms: Room[],
  board: Room,
) {
  const [target, setReference] = useState<{ id: string; cardId?: string }>();
  const referenceId = target?.id;
  const [folded, fold] = useState(false);
  const [front, show] = useState<string>();
  const pending = useRef(new Set<string>());
  const eligible =
    board.kind === "board"
      ? rooms.filter(
          (r) => r.kind === "page" && (board.personal || !r.personal),
        )
      : [];
  const reference = eligible.find(
    (r) => r.id === referenceId && r.id !== primary?.id,
  );
  const visible = reference && front === reference.id ? reference : primary;
  function focus(id: string) {
    fold(false);
    show(id);
    requestAnimationFrame(() => {
      const pane = [
        ...(stage.current?.querySelectorAll<HTMLElement>("[data-reader-id]") ??
          []),
      ].find((el) => el.dataset.readerId === id);
      pane
        ?.querySelector<HTMLElement>(".co-title button")
        ?.focus({ preventScroll: true });
    });
  }
  useLayoutEffect(() => {
    if (referenceId && (!reference || !primary)) setReference(undefined);
    if (!reference) fold(false);
    for (const id of pending.current)
      if (id !== primary?.id && id !== reference?.id)
        pending.current.delete(id);
  }, [primary?.id, reference?.id, referenceId]);
  return {
    reference,
    cardId: target?.cardId,
    visible,
    folded: !!reference && folded,
    toggle: () => fold((value) => !value),
    eligible,
    focus,
    activate: show,
    open(id: string, cardId?: string) {
      if (
        !primary ||
        !eligible.some((p) => p.id === id) ||
        id === primary.id ||
        reference
      )
        return;
      fold(false);
      setReference({ id, cardId });
      show(id);
    },
    clear() {
      setReference(undefined);
      show(undefined);
    },
    dirty(id: string, value: boolean) {
      if (value) pending.current.add(id);
      else pending.current.delete(id);
    },
    busy: (id?: string) =>
      id ? pending.current.has(id) : pending.current.size > 0,
  };
}
export function SwitchReader({
  other,
  focus,
}: {
  other: Room;
  focus: (id: string) => void;
}) {
  return (
    <button
      className="rp-switch"
      type="button"
      onClick={() => focus(other.id)}
      title={other.title}
      aria-label={"Alternar para " + other.title}
    >
      <ArrowLeftRight size={15} />
      <span>{other.title}</span>
    </button>
  );
}

export function ReaderDivider({
  stage,
}: {
  stage: RefObject<HTMLDivElement | null>;
}) {
  const [width, measure] = useState(0);
  const [requested, resize] = useState(0);
  const drag = useRef<{ x: number; value: number; id: number } | null>(null);
  const total = Math.min(1240, Math.max(0, width - 40));
  const limit = Math.max(0, Math.floor((total - 14) / 2) - 365);
  const value = Math.round(Math.max(-limit, Math.min(requested, limit)));
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const fit = () => measure(el.clientWidth);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stage]);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    el.style.setProperty("--rp-total", total + "px");
    el.style.setProperty("--rp-offset", value + "px");
    return () => {
      el.style.removeProperty("--rp-total");
      el.style.removeProperty("--rp-offset");
    };
  }, [stage, total, value]);
  function cancel() {
    if (drag.current) resize(drag.current.value);
    drag.current = null;
  }
  const percent = Math.round(100 * (0.5 + value / Math.max(1, total - 14)));
  return (
    <div
      className="rp-divider"
      role="separator"
      aria-orientation="vertical"
      tabIndex={0}
      aria-label="Dividir espaço entre páginas"
      aria-valuemin={-limit}
      aria-valuemax={limit}
      aria-valuenow={value}
      aria-valuetext={percent + "% para a primeira página"}
      title="Arraste ou use as setas. Clique duas vezes para dividir igualmente."
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, value, id: e.pointerId };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && d.id === e.pointerId) resize(d.value + e.clientX - d.x);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
      onDoubleClick={() => resize(0)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && drag.current) {
          cancel();
          e.preventDefault();
          return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey || drag.current) return;
        const step = e.shiftKey ? 48 : 12;
        const keys: Record<string, number> = {
          ArrowLeft: value - step,
          ArrowRight: value + step,
          Home: -limit,
          End: limit,
          Enter: 0,
        };
        if (!Object.hasOwn(keys, e.key)) return;
        e.preventDefault();
        resize(keys[e.key]);
      }}
    />
  );
}

export function ReaderToggle({
  folded,
  toggle,
}: {
  folded: boolean;
  toggle: () => void;
}) {
  const label = folded ? "Retomar comparação" : "Mostrar quadro";
  const Icon = folded ? Columns2 : PanelsTopLeft;
  return (
    <button
      className="rp-toggle"
      type="button"
      title={label}
      aria-label={label}
      aria-expanded={!folded}
      onClick={toggle}
    >
      <Icon size={16} />
      <span>{label}</span>
    </button>
  );
}
