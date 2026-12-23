import { Check, ChevronDown, Link2, Search } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Row } from "./CollectionData";
import "./relation-picker.css";

const noLink = "Sem vínculo";
const itemName = (row: Row) => row.name || "Item sem nome";
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();

type Props = {
  rows: Row[];
  selfId?: string;
  multiple?: boolean;
  create?: (name:string)=>Promise<string|undefined>;
  label: string;
  value: string;
  save: (value: string) => void;
};

function matchingOptions(
  rows: Row[],
  selfId: string | undefined,
  value: string,
  query: string,
) {
  const term = normalize(query);
  const items = rows.flatMap((row) => {
    if (row.id === selfId) return [];
    const name = itemName(row);
    return normalize(name).includes(term) ? [{ id: row.id, name }] : [];
  });
  return value && !term ? [{ id: "", name: noLink }, ...items] : items;
}

export function RelationPicker({ rows, selfId, label, value, save, multiple, create }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const [open, setOpen] = useState(false);
  const [query, search] = useState("");
  // null keeps a lost selection invalid until the person explicitly chooses again.
  const [highlight, setHighlight] = useState<string | null>();
  const [error,fail]=useState("");
  const [pending,setPending]=useState(false);
  const selected=value?value.split(","):[];
  const current =
    value && value !== selfId
      ? rows.find((row) => row.id === value)
      : undefined;
  const caption = multiple && value ? selected.map(key=>rows.find(r=>r.id===key)?.name??"Item indisponível").join(", ") : value
    ? current
      ? itemName(current)
      : "Item indisponível"
    : noLink;
  const options = useMemo(
    () => (open ? matchingOptions(rows, selfId, value, query) : []),
    [open, query, rows, selfId, value],
  );
  const active = options.findIndex((option) => option.id === highlight);
  const lost = highlight === null || (highlight !== undefined && active < 0);
  const optionId = (key: string) => id + "-option-" + key;
  const portal =
    open && (trigger.current?.closest("dialog, .co-shell") ?? document.body);

  function close(restore = false) {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }

  function start() {
    fail("");setHighlight(current?.id);
    search("");
    setOpen(true);
  }

  function choose(next: string) {
    if (next === selfId || (next && !rows.some((row) => row.id === next))) {
      setHighlight(null);
      return;
    }
    if (multiple && next){
      if(selected.includes(next))save(selected.filter(k=>k!==next).join(","));
      else if(selected.length<12)save([...selected,next].join(","));
      else {fail("Limite de 12 vínculos.");return;}
      fail("");search("");return;
    }
    if (next !== value) save(next);
    close(true);
  }

  useLayoutEffect(() => {
    const element = panel.current;
    const anchor = trigger.current;
    if (!open || !element || !anchor) return;

    function place() {
      if (!element || !anchor) return;
      const bounds = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const panelWidth = Math.min(Math.max(bounds.width, 240), 330, width - 16);
      const below = top + height - bounds.bottom - 12;
      const above = bounds.top - top - 12;
      const flip = below < 230 && above > below;
      const edge = flip ? bounds.top - 5 : bounds.bottom + 5;
      element.style.setProperty("--relation-width", panelWidth + "px");
      element.style.setProperty(
        "--relation-left",
        Math.max(
          left + 8,
          Math.min(bounds.left, left + width - panelWidth - 8),
        ) + "px",
      );
      element.style.setProperty("--relation-edge", edge + "px");
      element.style.setProperty(
        "--relation-height",
        Math.max(72, Math.min(310, flip ? above : below)) + "px",
      );
      element.dataset.above = String(flip);
    }

    function dismissFallback(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (!anchor?.contains(event.target) && !element?.contains(event.target))
        setOpen(false);
    }

    place();
    const native = typeof element.showPopover === "function";
    if (native) element.showPopover();
    else document.addEventListener("pointerdown", dismissFallback);

    input.current?.focus({ preventScroll: true });
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      if (!native) document.removeEventListener("pointerdown", dismissFallback);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open && lost && highlight !== null) setHighlight(null);
    activeOption.current?.scrollIntoView?.({ block: "nearest" });
  }, [active, highlight, lost, open, query]);

  return (
    <span
      className="collab-relation-picker"
      onBlur={(event) => {
        if (
          open &&
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget) &&
          !panel.current?.contains(event.relatedTarget)
        )
          close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="collab-relation-trigger"
        aria-label={label + ": " + caption}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id + "-options" : undefined}
        onClick={() => (open ? close(true) : start())}
        onKeyDown={(event) => {
          if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp"))
            return;
          event.preventDefault();
          event.stopPropagation();
          start();
        }}
      >
        <Link2 size={14} aria-hidden="true" />
        <span>{caption}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {portal &&
        createPortal(
          <div
            ref={panel}
            popover={
              typeof HTMLElement.prototype.showPopover === "function"
                ? "auto"
                : undefined
            }
            className="collab-relation-panel"
            onToggle={(event) => {
              if (event.newState === "closed") close();
            }}
          >
            <div className="collab-relation-search">
              <Search size={15} aria-hidden="true" />
              <input
                ref={input}
                type="text"
                role="combobox"
                aria-label={"Buscar itens para " + label}
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={id + "-options"}
                aria-activedescendant={
                  active >= 0 ? optionId(options[active].id) : undefined
                }
                placeholder="Buscar itens…"
                spellCheck={false}
                value={query}
                onChange={(event) => {
                  const next = event.target.value;
                  search(next);
                  if (!lost) {
                    setHighlight(
                      normalize(next)
                        ? matchingOptions(rows, selfId, value, next)[0]?.id
                        : current?.id,
                    );
                  }
                }}
                onKeyDown={(event) => {
                  switch (event.key) {
                    case "Escape":
                      event.preventDefault();
                      event.stopPropagation();
                      close(true);
                      break;
                    case "Enter":
                      if (event.nativeEvent.isComposing) return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (active >= 0) choose(options[active].id);
                      break;
                    case "ArrowDown":
                    case "ArrowUp":
                      if (event.nativeEvent.isComposing || !options.length)
                        return;
                      event.preventDefault();
                      event.stopPropagation();
                      const step = event.key === "ArrowDown" ? 1 : -1;
                      setHighlight((previous) => {
                        const position = options.findIndex(
                          (option) => option.id === previous,
                        );
                        const next =
                          position < 0
                            ? step > 0
                              ? 0
                              : options.length - 1
                            : (position + step + options.length) %
                              options.length;
                        return options[next].id;
                      });
                      break;
                  }
                }}
              />
            </div>
            <ul
              id={id + "-options"}
              className="collab-relation-options"
              role="listbox"
              aria-label={"Itens para " + label}
            >
              {options.map((option, i) => (
                <li
                  key={option.id}
                  ref={i === active ? activeOption : undefined}
                  role="option"
                  id={optionId(option.id)}
                  aria-selected={selected.includes(option.id)}
                  data-active={i === active || undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option.id)}
                >
                  <span>{option.name}</span>
                  {selected.includes(option.id) && (
                    <Check size={15} aria-hidden="true" />
                  )}
                </li>
              ))}
            </ul>
            {create&&query.trim()&&!options.length&&<button type="button" className="library-popover-option" disabled={pending||query.trim().length>100} onMouseDown={e=>e.preventDefault()} onClick={async()=>{
              setPending(true);try{const problem=await create(query.trim());if(problem)fail(problem);else close(true)}catch{fail("Não foi possível criar o item vinculado.")}finally{setPending(false)}
            }}>Criar e vincular “{query.trim()}”</button>}
            {error&&<p role="alert">{error}</p>}
            <div role="status" aria-atomic="true">
              {lost ? (
                <p className="collab-relation-empty">
                  A opção destacada não está mais disponível. Escolha outro
                  item.
                </p>
              ) : !options.length ? (
                <p className="collab-relation-empty">Nenhum item encontrado.</p>
              ) : null}
            </div>
          </div>,
          portal,
        )}
    </span>
  );
}
