import { Check, ChevronDown, Eye, PencilLine, SquarePen } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const modes = {
  edit: {
    label: "Editando",
    hint: "Alterar o texto diretamente",
    Icon: PencilLine,
  },
  suggest: {
    label: "Sugerindo",
    hint: "Propor mudanças no texto para revisão",
    Icon: SquarePen,
  },
  read: {
    label: "Lendo",
    hint: "Ler e comentar sem editar o texto",
    Icon: Eye,
  },
};
export type TextMode = keyof typeof modes;

export function PageEditMode({
  value,
  change,
  disabled,
}: {
  value: TextMode;
  change: (mode: TextMode) => void;
  disabled: boolean;
}) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { Icon, label } = modes[value];
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    host.current
      ?.querySelector<HTMLButtonElement>("[aria-pressed=true]")
      ?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open]);
  return (
    <div
      className="rv-modes"
      ref={host}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
        if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
              "[aria-pressed]",
            ),
          );
          const index = items.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? items.length - 1
                : (index +
                    (event.key === "ArrowDown" ? 1 : -1) +
                    items.length) %
                  items.length;
          items[next]?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="rv-mode"
        data-mode={value}
        title={disabled ? "Conclua a revisão em andamento" : modes[value].hint}
        disabled={disabled}
        aria-controls={open ? id : undefined}
        aria-label={"Modo do texto · " + label}
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        <Icon size={15} />
        <span>{label}</span>
        <ChevronDown size={12} />
      </button>
      {open && (
        <div
          id={id}
          className="rv-mode-list"
          role="group"
          aria-label="Modo do texto"
        >
          {(Object.keys(modes) as TextMode[]).map((key) => {
            const { label, hint, Icon } = modes[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={value === key}
                onClick={() => {
                  setOpen(false);
                  trigger.current?.focus({ preventScroll: true });
                  change(key);
                }}
              >
                <Icon size={16} />
                <span>
                  {label}
                  <small>{hint}</small>
                </span>
                {value === key && <Check size={15} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
