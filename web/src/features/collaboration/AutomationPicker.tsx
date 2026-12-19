import { Check, ChevronDown, Plus, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export type Choice = {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
};

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();

type Props = {
  label: string;
  placeholder?: string;
  options: Choice[];
  selected: string[];
  select: (id: string) => void;
  multiple?: boolean;
  disabled?: boolean;
};

export function AutomationPicker({
  label,
  placeholder = "Escolher",
  options,
  selected,
  select,
  multiple,
  disabled,
}: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, toggle] = useState(false);
  const [query, search] = useState("");
  const term = normalize(query);
  const matches = options.filter(({ label, hint }) =>
    normalize([label, hint].filter(Boolean).join(" ")).includes(term),
  );
  const caption =
    multiple || selected.length === 0
      ? placeholder
      : (options.find((option) => option.id === selected[0])?.label ??
        "Item indisponível");

  function close(restoreFocus = false) {
    toggle(false);
    search("");
    if (restoreFocus) anchor.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        close();
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <div
      ref={root}
      className="ba-picker"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        // A click on a label can briefly move focus to the shell before
        // the browser activates its checkbox. Only dismiss on keyboard exit.
        if (open && e.key === "Tab") {
          requestAnimationFrame(() => {
            if (!root.current?.contains(document.activeElement)) close();
          });
        }
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
        if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          const items = [
            ...(root.current?.querySelectorAll<HTMLElement>(
              ".ba-picker-search input, .ba-picker-option:enabled, .ba-picker-option input:enabled",
            ) ?? []),
          ];
          const index = items.findIndex((item) => item === e.target);
          if (index === -1) return;
          e.preventDefault();
          const direction = e.key === "ArrowDown" ? 1 : -1;
          items[(index + direction + items.length) % items.length]?.focus();
        }
      }}
    >
      <button
        ref={anchor}
        type="button"
        className="ba-picker-toggle"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : toggle(true))}
        onKeyDown={(e) => {
          if (!open && e.key === "ArrowDown") {
            e.preventDefault();
            toggle(true);
          }
        }}
      >
        {multiple && <Plus aria-hidden="true" />}
        <span>{caption}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && !disabled && (
        <div className="ba-picker-menu" id={id} role="group" aria-label={label}>
          <label className="ba-picker-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label={"Buscar em " + label.toLocaleLowerCase("pt-BR")}
              placeholder="Buscar…"
              autoFocus
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                const available = matches.filter((option) => !option.disabled);
                if (available.length === 1) {
                  select(available[0].id);
                  if (!multiple) close(true);
                }
              }}
            />
          </label>
          {matches.length ? (
            <ul>
              {matches.map((option) => {
                const picked = selected.includes(option.id);
                return (
                  <li key={option.id}>
                    {multiple ? (
                      <label className="ba-picker-option">
                        <input
                          type="checkbox"
                          checked={picked}
                          disabled={option.disabled}
                          onChange={() => select(option.id)}
                        />
                        <span>{option.label}</span>
                        {option.hint && <small>{option.hint}</small>}
                      </label>
                    ) : (
                      <button
                        type="button"
                        className="ba-picker-option"
                        disabled={option.disabled}
                        onClick={() => {
                          select(option.id);
                          close(true);
                        }}
                      >
                        <span>{option.label}</span>
                        {option.hint && <small>{option.hint}</small>}
                        {picked && <Check aria-hidden="true" />}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <small className="ba-picker-empty" role="status">
              {term ? "Nenhum item encontrado." : "Nenhum item disponível."}
            </small>
          )}
        </div>
      )}
    </div>
  );
}
