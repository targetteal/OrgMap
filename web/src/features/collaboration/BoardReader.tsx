import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { GripVertical, PanelsTopLeft, PanelRight, Scaling } from "lucide-react";
import {
  adjustReader,
  fitReader,
  type ReaderAction,
  type ReaderRect,
} from "./ReaderPlacement";
import "./BoardReader.css";

type Layout = { floating: boolean; toggle: () => void; move: ReactNode };
const ReaderContext = createContext<Layout | null>(null);
export function ReaderControls() {
  const layout = useContext(ReaderContext);
  if (!layout) return null;
  const label = layout.floating
    ? "Fixar página na lateral"
    : "Flutuar página sobre o quadro";
  const Icon = layout.floating ? PanelRight : PanelsTopLeft;
  return (
    <>
      <button
        className="br-toggle"
        type="button"
        title={label}
        aria-label={label}
        onMouseDown={(e) => e.preventDefault()}
        onClick={layout.toggle}
      >
        <Icon size={17} />
      </button>
      {layout.move}
    </>
  );
}

export function BoardReader({
  pair,
  readerId,
  behind,
  activate,
  close,
  children,
}: {
  readerId: string;
  pair?: "first" | "second";
  behind?: boolean;
  activate?: () => void;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [floating, setFloating] = useState(false);
  const [message, say] = useState("");
  const hint = useId();
  const position = useRef<ReaderRect | undefined>(undefined);
  const drag = useRef<{
    id: number;
    start: ReaderRect;
    x: number;
    y: number;
  } | null>(null);
  function area() {
    const stage = ref.current?.parentElement;
    return { width: stage?.clientWidth ?? 0, height: stage?.clientHeight ?? 0 };
  }
  // Keep pointer motion outside the document tree. Changing layout never replaces the editor.
  function place(next: ReaderRect, announce = false) {
    const el = ref.current;
    if (!el) return;
    position.current = next;
    for (const [key, value] of Object.entries(next))
      el.style.setProperty("--reader-" + key, value + "px");
    if (announce)
      say(
        "Posição " +
          next.left +
          ", " +
          next.top +
          ". Tamanho " +
          next.width +
          " por " +
          next.height +
          " pixels.",
      );
  }
  function cancel() {
    if (drag.current) place(fitReader(area(), drag.current.start));
    drag.current = null;
  }
  useLayoutEffect(() => {
    const stage = ref.current?.parentElement;
    if (!floating || !stage) return;
    function fit() {
      const size = area();
      if (size.width <= 850) {
        drag.current = null;
        return;
      }
      place(fitReader(size, position.current));
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    return () => {
      observer.disconnect();
      drag.current = null;
    };
  }, [floating]);
  function handle(action: ReaderAction) {
    const move = action === "move";
    const label = move
      ? "Mover página"
      : action === "west"
        ? "Redimensionar pela esquerda"
        : "Redimensionar página";
    return (
      <button
        type="button"
        className={"br-" + action}
        aria-label={label}
        aria-describedby={hint}
        title={label + " · arraste ou use as setas"}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || drag.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            id: e.pointerId,
            start: fitReader(area(), position.current),
            x: e.clientX,
            y: e.clientY,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          place(
            adjustReader(
              area(),
              d.start,
              action,
              e.clientX - d.x,
              e.clientY - d.y,
            ),
          );
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          place(
            adjustReader(
              area(),
              d.start,
              action,
              e.clientX - d.x,
              e.clientY - d.y,
            ),
            true,
          );
          drag.current = null;
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onKeyDown={(e) => {
          const offset: Record<string, [number, number]> = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
          };
          if (
            !Object.hasOwn(offset, e.key) ||
            e.ctrlKey ||
            e.altKey ||
            e.metaKey
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          const [x, y] = offset[e.key],
            step = e.shiftKey ? 48 : 12;
          place(
            adjustReader(
              area(),
              fitReader(area(), position.current),
              action,
              x * step,
              y * step,
            ),
            true,
          );
        }}
        onClick={(e) => {
          if (e.detail === 0) place(fitReader(area()), true);
        }}
      >
        {move ? <GripVertical size={16} /> : <Scaling size={14} />}
      </button>
    );
  }
  useLayoutEffect(() => {
    if (!floating) return;
    const escape = (e: KeyboardEvent) => {
      if (drag.current && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [floating]);
  return (
    <aside
      ref={ref}
      className="co-board-reader"
      onFocusCapture={activate}
      data-reader-id={readerId}
      data-pair={pair}
      data-behind={behind || undefined}
      data-floating={(!pair && floating) || undefined}
      aria-label="Página no quadro"
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.defaultPrevented &&
          !(e.target as HTMLElement).closest(
            "dialog,input,textarea,select,[contenteditable=true]",
          )
        ) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <ReaderContext.Provider
        value={
          pair
            ? null
            : {
                floating,
                toggle: () => setFloating(!floating),
                move: floating ? handle("move") : null,
              }
        }
      >
        {children}
      </ReaderContext.Provider>
      {floating && !pair && (
        <>
          <span hidden id={hint}>
            Use as setas. Shift aumenta o passo. Enter restaura tamanho e
            posição.
          </span>
          <span className="br-status" role="status">
            {message}
          </span>
          {handle("west")}
          {handle("resize")}
        </>
      )}
    </aside>
  );
}
