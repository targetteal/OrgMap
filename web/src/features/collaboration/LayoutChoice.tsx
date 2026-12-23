import "./collection-layout.css";
import { Check, ChevronDown, Search, Plus, X } from "lucide-react";
import { useState, useRef, type RefObject } from "react";
import { useLibraryPopover } from "./LibraryPopover";

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
export function LayoutChoice({
  label,
  options,
  selected,
  onChange,
  disabled,
  disabledKeys = [],
  placeholder = "Selecionar",
  buttonRef, searchHint, createPage, clearable,
}: {
  searchHint?: string;
  createPage?: (title: string, key: string) => Promise<void>;
  clearable?: boolean;
  label: string;
  options: [string, string][];
  selected: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  disabledKeys?: readonly string[];
  placeholder?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const pop = useLibraryPopover("start");
  const [query, search] = useState("");
  const title = options.find(([id]) => id === selected)?.[1] ?? placeholder;
  const searchable = !!searchHint || options.length >= 9;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<{title:string; key:string} | null>(null);
  const typed = query.trim();
  const canCreate = createPage && typed && !options.some(([,name]) => normalize(name) === normalize(typed));
  async function create() {
    if (!canCreate || busy) return;
    if (request.current?.title !== typed) request.current = { title:typed, key:crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      await createPage!(typed, request.current.key);
      request.current = null;
      pop.close();
    } catch {
      setError("Não foi possível criar a página. Tente novamente.");
    } finally { setBusy(false); }
  }
  const filtered =
    searchable && query
      ? options.filter(([, text]) => normalize(text).includes(normalize(query)))
      : options;
  function pick(value: string) {
    if (disabledKeys.includes(value)) return;
    pop.close();
    onChange(value);
  }
  function toggle() {
    search("");
    setError("");
    pop.toggle(searchable ? "input" : "[aria-pressed=true]");
  }
  return (
    <span className="cl-choice">
      <button
        type="button"
        disabled={disabled || busy || (!options.length && !searchHint)}
        aria-expanded={pop.open}
        aria-haspopup="dialog"
        aria-label={title === label ? label : label + " · " + title}
        title={title}
        ref={(node) => {
          pop.trigger.current = node;
          if (buttonRef) buttonRef.current = node;
        }}
        aria-controls={pop.id}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            toggle();
          }
        }}
      >
        <span>{title}</span>
        <ChevronDown size={13} />
      </button>
      <div
        id={pop.id}
        className="library-popover cl-choices"
        role="dialog"
        aria-label={label}
        ref={pop.panel}
        onToggle={pop.sync}
        onKeyDown={(e) => {
          e.stopPropagation();
          pop.navigate(e);
        }}
        popover="auto"
      >
        {searchable && (
          <div className="cl-choice-search">
            <Search size={14} />
            <input
              type="search"
              aria-label={"Buscar · " + label}
              placeholder={searchHint ?? "Buscar…"}
              maxLength={createPage ? 200 : undefined}
              readOnly={busy}
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  const first = filtered.find(
                    ([v]) => !disabledKeys.includes(v),
                  );
                  if (first) pick(first[0]);
                  else if (canCreate) void create();
                }
              }}
            />
          </div>
        )}
        {canCreate && <button type="button" className="library-popover-option cl-new-page"
          data-popover-option disabled={busy} onClick={() => void create()}>
          <Plus size={15}/><span>{busy ? "Criando…" : "Criar e vincular “" + typed + "”"}</span>
        </button>}
        {error && <div role="alert" className="library-popover-heading">{error}</div>}
        {!filtered.length && !canCreate && (
          <div role="status" className="library-popover-heading">
            Nenhum resultado
          </div>
        )}
        {filtered.map(([id, text]) => (
          <button
            key={id}
            type="button"
            data-popover-option
            value={id}
            disabled={busy || disabledKeys.includes(id)}
            className="library-popover-option"
            aria-pressed={id === selected}
            onClick={() => pick(id)}
          >
            <span>{text}</span>
            {id === selected && <Check size={14} />}
          </button>
        ))}
        {clearable && selected && !typed && <button type="button" className="library-popover-option"
          data-popover-option disabled={busy} onClick={() => pick("")}>
          <X size={14}/> Limpar valor
        </button>}
      </div>
    </span>
  );
}
