import { usePageSearch } from "./PageSearch";
import type { FeatureContext } from "../../feature-contract";
import type { PreviewWatch } from "./PreviewWatch";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { FileText, Search, X, CornerDownLeft } from "lucide-react";
import { Match } from "./SearchMatch";
import { findCards } from "./BoardFindModel";
import { palette, type Card } from "./boardModel";
import { previewNeighbor } from "./BoardInspection";
import "./BoardFind.css";

export function BoardFind({
  cards,
  context,
  watch,
  pages,
  frames,
  nodes,
  choose,
  beforeOpen,
  trigger,
}: {
  cards: Card[];
  context?: FeatureContext;
  watch?: PreviewWatch;
  pages: Parameters<typeof findCards>[1];
  frames: Parameters<typeof findCards>[2];
  nodes: RefObject<Map<string, HTMLDivElement>>;
  choose: (card: Card, query?: string) => void;
  beforeOpen: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const [opened, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, pick] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const committed = useRef(false);
  const id = useId();
  const allowed = new Set(
    pages.filter((p) => p.kind === "page").map((p) => p.id),
  );
  const ids = opened
    ? cards.flatMap((c) =>
        c.pageId && allowed.has(c.pageId) ? [c.pageId] : [],
      )
    : [];
  const { hits, loading, failed } = usePageSearch(
    context,
    watch,
    ids,
    opened ? query : "",
  );
  const results = opened ? findCards(cards, pages, frames, query, hits) : [];
  const current = results.find((r) => r.card.id === active) ?? results[0];
  const selected = current?.card.id;
  const [navigating, navigate] = useState(false);
  const preview = navigating || query.trim() ? selected : undefined;
  useLayoutEffect(() => {
    if (opened && selected && selected !== active) pick(selected);
  }, [opened, selected, active]);
  useLayoutEffect(() => {
    if (!opened) return;
    const outside = (e: PointerEvent) => {
      if (
        e.target instanceof Node &&
        !panel.current?.contains(e.target) &&
        !trigger.current?.contains(e.target)
      ) {
        if (
          e.target instanceof Element &&
          e.target.closest(".mare-boardviewport")
        )
          committed.current = true;
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [opened, trigger]);
  useLayoutEffect(() => {
    if (!preview) return;
    const el = nodes.current.get(preview);
    if (!el) return;
    el.dataset.findMatch = "true";
    const restore = previewNeighbor(el, panel.current);
    panel.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
    return () => {
      delete el.dataset.findMatch;
      if (!committed.current) restore?.();
    };
  }, [preview, nodes, results.length]);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function visit(card: Card) {
    committed.current = true;
    close();
    choose(
      card,
      results.find((r) => r.card === card)?.excerpt ? query.trim() : undefined,
    );
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="bf-trigger"
        title="Buscar no quadro (/)"
        aria-label="Buscar no quadro"
        aria-keyshortcuts="/"
        aria-expanded={opened}
        aria-controls={opened ? id : undefined}
        onClick={() => {
          beforeOpen();
          committed.current = false;
          navigate(false);
          setQuery("");
          pick("");
          setOpen(!opened);
        }}
      >
        <Search size={17} />
      </button>
      {opened && (
        <div
          className="bf-panel"
          ref={panel}
          id={id}
          onBlur={(e) => {
            if (
              !e.currentTarget.contains(e.relatedTarget) &&
              e.relatedTarget !== trigger.current
            )
              setOpen(false);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
          }}
        >
          <div className="bf-bar">
            <Search size={17} />
            <input
              autoFocus
              role="combobox"
              aria-label="Localizar notas e páginas"
              placeholder="Notas, páginas ou molduras"
              aria-expanded="true"
              aria-controls={id + "-list"}
              aria-activedescendant={selected ? id + selected : undefined}
              maxLength={160}
              autoComplete="off"
              value={query}
              onChange={(e) => {
                navigate(false);
                pick("");
                setQuery(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !current) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  visit(current.card);
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  navigate(true);
                  pick(
                    results[
                      (results.indexOf(current) +
                        (e.key === "ArrowDown" ? 1 : -1) +
                        results.length) %
                        results.length
                    ].card.id,
                  );
                }
              }}
            />
            <button
              type="button"
              aria-label="Fechar busca no quadro"
              onClick={close}
            >
              <X size={16} />
            </button>
          </div>
          <div className="bf-count" role="status">
            {results.length === 1 ? "1 cartão" : results.length + " cartões"}
            {loading
              ? " · Buscando nas páginas…"
              : failed
                ? " · Busca nas páginas indisponível"
                : null}
          </div>
          <div
            role="listbox"
            aria-label="Cartões encontrados"
            id={id + "-list"}
          >
            {results.map(({ card, title, frame, excerpt }) => (
              <button
                key={card.id}
                type="button"
                tabIndex={-1}
                role="option"
                id={id + card.id}
                aria-label={[
                  title,
                  card.pageId ? "Página" : "Nota",
                  frame,
                  excerpt,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                aria-selected={selected === card.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => visit(card)}
              >
                {card.pageId ? (
                  <FileText size={17} />
                ) : (
                  <i style={{ background: palette[card.color] }} />
                )}
                <span>
                  <strong>
                    <Match title={title} query={query} />
                  </strong>
                  {excerpt && (
                    <span className="bf-snippet">
                      <Match title={excerpt} query={query} />
                    </span>
                  )}
                  <small>
                    {card.pageId ? "Página" : "Nota"}
                    {frame && (
                      <>
                        {" "}
                        · <Match title={frame.trim()} query={query} />
                      </>
                    )}
                  </small>
                </span>
                {selected === card.id && <CornerDownLeft size={15} />}
              </button>
            ))}
          </div>
          {!loading && !results.length && (
            <p>Tente outra palavra do título, da nota ou da moldura.</p>
          )}
        </div>
      )}
    </>
  );
}
