import { normalize } from "./searchText";
import { useEffect, useRef, useState, useId } from "react";
import { ChevronDown, Check, LayoutList, Search } from "lucide-react";
import type { BoardFrame } from "./BoardFramesData";
import { H, W, palette } from "./boardModel";
import "./BoardRoute.css";

function Preview({ frame }: { frame: BoardFrame }) {
  return (
    <svg
      className="mare-route-preview"
      aria-hidden="true"
      viewBox={`0 0 ${frame.width} ${frame.height}`}
    >
      {frame.members.map((card) => (
        <g
          key={card.id}
          transform={`translate(${card.x - frame.x} ${card.y - frame.y})`}
        >
          <rect
            width={W}
            height={H}
            rx={9}
            fill={card.pageId ? "var(--board-surface)" : palette[card.color]}
            stroke="var(--board-muted)"
            strokeOpacity=".32"
            strokeWidth="4"
          />
          {card.pageId && (
            <path
              d="M32 38H176 M32 71H201 M32 104H142"
              stroke="var(--board-muted)"
              strokeWidth="10"
              strokeLinecap="round"
            />
          )}
        </g>
      ))}
    </svg>
  );
}
type Props = {
  frames: BoardFrame[];
  active?: BoardFrame;
  local?: BoardFrame;
  mine: boolean;
  busy: boolean;
  reading?: string;
  following: boolean;
  choose: (id: string) => void;
};
export function BoardRoute({
  frames,
  active,
  local,
  mine,
  busy,
  reading,
  following,
  choose,
}: Props) {
  const [open, setOpen] = useState(false),
    [query, search] = useState("");
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = following ? active : local;
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    const panel = root.current?.querySelector<HTMLElement>(".mare-route-panel");
    const target =
      panel?.querySelector<HTMLElement>("input") ??
      panel?.querySelector<HTMLElement>('[aria-current="step"]') ??
      panel?.querySelector<HTMLElement>("button");
    target?.focus({ preventScroll: true });
    panel
      ?.querySelector('[aria-current="step"]')
      ?.scrollIntoView({ block: "nearest" });
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
    };
  }, [open]);
  useEffect(() => {
    setOpen(false);
  }, [mine, reading]);
  const needle = normalize(query);
  const visible = frames.filter((frame) =>
    normalize(frame.name).includes(needle),
  );
  return (
    <div
      ref={root}
      className="mare-route"
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          close();
          return;
        }
        const items = Array.from(
          root.current?.querySelectorAll<HTMLButtonElement>(
            ".mare-route-step",
          ) ?? [],
        );
        if (!items.length) return;
        const index = items.indexOf(e.target as HTMLButtonElement);
        if (index < 0 && e.key !== "ArrowDown") return;
        const next = (
          {
            ArrowDown: Math.min(index + 1, items.length - 1),
            ArrowUp: Math.max(index - 1, 0),
            Home: 0,
            End: items.length - 1,
          } as Record<string, number>
        )[e.key];
        if (typeof next === "number") {
          e.stopPropagation();
          e.preventDefault();
          items[next].focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="mare-route-trigger"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={!!reading || !frames.length}
        aria-busy={busy}
        title={current?.name ?? "Molduras da oficina"}
        aria-label={"Molduras da oficina · " + (current?.name ?? "Visão livre")}
        onClick={() => {
          if (busy) return;
          search("");
          setOpen(!open);
        }}
      >
        <LayoutList size={16} />
        <span>
          {!frames.length ? "Sem molduras" : (current?.name ?? "Visão livre")}
        </span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div
          className="mare-route-panel"
          id={id}
          role="group"
          aria-label="Roteiro da oficina"
        >
          <div className="mare-route-heading">
            <strong>
              {mine ? "Apresentar ao grupo" : "Explorar no meu quadro"}
            </strong>
            <span>{frames.length}</span>
          </div>
          {frames.length > 6 && (
            <label>
              <Search size={15} />
              <input
                aria-label="Filtrar molduras"
                placeholder="Buscar moldura"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          )}
          <div className="mare-route-list">
            {visible.map((frame) => (
              <button
                type="button"
                key={frame.id}
                aria-current={current?.id === frame.id ? "step" : undefined}
                className="mare-route-step"
                disabled={busy}
                onClick={() => {
                  close();
                  choose(frame.id);
                }}
              >
                <Preview frame={frame} />
                <span>
                  <strong>{frame.name}</strong>
                  <small>
                    {frame.id === active?.id && <b>Ao vivo · </b>}
                    {frame.members.length === 1
                      ? "1 cartão"
                      : frame.members.length + " cartões"}
                  </small>
                </span>
                {current?.id === frame.id && <Check size={15} aria-hidden />}
              </button>
            ))}
            {!visible.length && (
              <p role="status">Nenhuma moldura encontrada.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
