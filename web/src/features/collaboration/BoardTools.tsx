import {
  Circle,
  Hand,
  MousePointer2,
  Pencil,
  RectangleHorizontal,
  StickyNote,
  Type,
  Check,
  PencilRuler,
} from "lucide-react";
import { useState, useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { colors, type Tool, type Color } from "./boardModel";
import "./BoardTools.css";

const tools = [
  ["select", "Selecionar", "V", MousePointer2],
  ["hand", "Navegar", "H", Hand],
  ["text", "Texto", "T", Type],
  ["rect", "Retângulo", "R", RectangleHorizontal],
  ["ellipse", "Elipse", "O", Circle],
  ["stroke", "Desenho livre", "P", Pencil],
] as const;

export function toolShortcut(key: string) {
  return tools.find(([, , shortcut]) => shortcut === key.toUpperCase())?.[0];
}
export function BoardTools({
  active,
  selection,
  pinchCount = 0,
  choose,
  add,
  children,
}: {
  active: Tool;
  selection: string;
  pinchCount?: number;
  choose: (tool: Tool) => void;
  add: () => void;
  children: ReactNode;
}) {
  const railId = useId();
  const [expanded, expand] = useState(false);
  useEffect(() => {
    expand(false);
    setHint(undefined);
  }, [selection, pinchCount]);
  const current = tools.find(([id]) => id === active);
  const Icon =
    expanded || active === "select"
      ? PencilRuler
      : (current?.[3] ?? PencilRuler);
  const [hint, setHint] = useState<{
    label: string;
    shortcut: string | null;
    x: number;
    y: number;
  }>();
  function explain(target: EventTarget) {
    const button = target instanceof Element ? target.closest("button") : null;
    const label = button?.getAttribute("aria-label");
    if (!button || !label) return setHint(undefined);
    const rect = button.getBoundingClientRect();
    setHint({
      label,
      shortcut: button.getAttribute("aria-keyshortcuts"),
      x: rect.right + 16,
      y: rect.top + rect.height / 2,
    });
  }
  function button([id, label, key, Icon]: (typeof tools)[number]) {
    return (
      <button
        key={id}
        type="button"
        data-tool={id}
        aria-keyshortcuts={key}
        aria-label={label}
        aria-pressed={active === id}
        onClick={() => choose(id)}
      >
        <Icon
          size={20}
          strokeWidth={1.8}
          fill={id === "select" && active === id ? "currentColor" : "none"}
        />
      </button>
    );
  }
  return (
    <>
      {(selection || pinchCount > 0) && (
        <button
          type="button"
          className="bt-toggle"
          aria-label="Ferramentas do quadro"
          aria-description={current?.[1]}
          title={current?.[1]}
          aria-controls={railId}
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <Icon size={19} />
        </button>
      )}
      <div
        id={railId}
        className="mare-toolgroup"
        role="toolbar"
        aria-orientation="vertical"
        aria-label="Ferramentas de desenho"
        onPointerOver={(event) => {
          if (event.pointerType !== "touch") explain(event.target);
        }}
        onFocus={(e) => {
          if (e.target.matches(":focus-visible")) explain(e.target);
        }}
        onPointerLeave={() => setHint(undefined)}
        onScroll={() => setHint(undefined)}
        onBlur={() => setHint(undefined)}
        onClick={() => {
          setHint(undefined);
          expand(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && hint) {
            setHint(undefined);
            e.stopPropagation();
            return;
          }
          if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
          const buttons = [
            ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
              ":scope > button:not(:disabled)",
            ),
          ];
          const i = buttons.indexOf(e.target as HTMLButtonElement);
          if (i < 0) return;
          e.preventDefault();
          e.stopPropagation();
          buttons[
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? buttons.length - 1
                : (i + buttons.length + (e.key === "ArrowUp" ? -1 : 1)) %
                  buttons.length
          ]?.focus();
        }}
      >
        {tools.slice(0, 2).map(button)}
        <span className="bt-rule" aria-hidden />
        <button
          type="button"
          aria-label="Adicionar nota"
          aria-keyshortcuts="N"
          onClick={add}
        >
          <StickyNote size={20} strokeWidth={1.8} />
        </button>
        {children}
        <span className="bt-rule" aria-hidden />
        {tools.slice(2).map(button)}
        {hint &&
          createPortal(
            <div
              aria-hidden
              className="bt-hint"
              style={{ left: hint.x, top: hint.y }}
            >
              {hint.label}
              {hint.shortcut && <kbd>{hint.shortcut}</kbd>}
            </div>,
            document.fullscreenElement ?? document.body,
          )}
      </div>
    </>
  );
}
export const colorNames = {
  lemon: "Amarelo",
  rose: "Rosa",
  mint: "Verde",
  sky: "Azul",
};
export function NoteColors({
  selected,
  label = "Cor das notas selecionadas",
  onPick,
}: {
  label?: string;
  selected: Color[];
  onPick: (color: Color) => void;
}) {
  return (
    <div className="bt-colors" role="group" aria-label={label}>
      {colors.map((color) => {
        const active = selected.every((value) => value === color);
        return (
          <button
            key={color}
            type="button"
            aria-label={colorNames[color]}
            title={colorNames[color]}
            aria-pressed={active}
            onClick={() => onPick(color)}
          >
            <span className={color}>
              {active && <Check size={14} strokeWidth={2.6} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
