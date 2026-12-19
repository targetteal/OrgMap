import React, { useRef } from "react";
import { Check, ListChecks } from "lucide-react";
import "./BoardTouchSelection.css";
export function touchSelection(
  ids: string[],
  notes: { id: string; pageId?: string }[],
) {
  return ids.filter((id) =>
    notes.some((note) => note.id === id && !note.pageId),
  );
}
export function TouchSelectionButton({
  active,
  onClick,
}: {
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label="Selecionar várias notas por toque"
      aria-pressed={active}
      onClick={onClick}
    >
      <ListChecks size={18} />
    </button>
  );
}
export function TouchSelectionNotice({
  count,
  onCancel,
  onDone,
}: {
  count: number;
  onCancel: () => void;
  onDone: () => void;
}) {
  return (
    <div
      className="mare-touchselection"
      role="group"
      aria-label="Seleção por toque"
    >
      <span role="status">
        Toque nas notas · {count} {count === 1 ? "selecionada" : "selecionadas"}
      </span>
      <button onClick={onDone}>Concluir seleção</button>
      <button onClick={onCancel}>Cancelar</button>
    </div>
  );
}
export function TouchNoteSelector({
  selected,
  page,
  onToggle,
}: {
  selected: boolean;
  page: boolean;
  onToggle: () => void;
}) {
  const down = useRef<{ x: number; y: number } | null>(null),
    moved = useRef(false);
  return (
    <button
      className="mare-tapselect"
      type="button"
      disabled={page}
      aria-label={
        page ? "Página fora da seleção de notas" : "Selecionar nota por toque"
      }
      aria-pressed={page ? undefined : selected}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") moved.current = false;
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        down.current = { x: e.clientX, y: e.clientY };
        moved.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (
          down.current &&
          Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) > 8
        )
          moved.current = true;
      }}
      onPointerCancel={() => {
        moved.current = true;
        down.current = null;
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        down.current = null;
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!moved.current) onToggle();
      }}
    >
      <span aria-hidden="true">{selected && <Check size={16} />}</span>
      {page && <small>Página</small>}
    </button>
  );
}
