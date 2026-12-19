import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ChevronUp,
  ChevronDown,
  Maximize2,
  Minimize2,
} from "lucide-react";

export function itemSequence(
  order: string[],
  records: { has: (id: string) => boolean },
  current: string,
) {
  const ids = order.filter((id) => records.has(id));
  const index = ids.indexOf(current);
  return index < 0
    ? undefined
    : { index, count: ids.length, prev: ids[index - 1], next: ids[index + 1] };
}

export function useRecordWorkspace(root: HTMLElement | null) {
  const workspace = root?.closest<HTMLElement>(".ci-workspace");
  const [available, measure] = useState(0);
  useLayoutEffect(() => {
    if (!workspace) return;
    const update = () => measure(workspace.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [workspace]);
  return { workspace, available };
}

export function recordPageRoute(route: string, page: string, path?: string) {
  const url = new URL(route, "https://orgmap.local");
  if (url.pathname !== page) {
    url.pathname = page;
    url.search = "";
    url.hash = "";
  }
  if (path) {
    url.searchParams.set("record", path);
    url.searchParams.set("recordView", "full");
  } else {
    url.searchParams.delete("record");
    url.searchParams.delete("recordView");
  }
  return url.pathname + url.search + url.hash;
}

export function isRecordPage(route: string, page: string, path?: string) {
  if (!path) return false;
  const url = new URL(route, "https://orgmap.local");
  return url.pathname === page &&
    url.searchParams.get("record") === path &&
    url.searchParams.get("recordView") === "full";
}

export function ItemControls({
  full,
  expand,
  sequence,
  move,
}: {
  full: boolean;
  expand?: () => void;
  sequence?: ReturnType<typeof itemSequence>;
  move: (id?: string) => void;
}) {
  const label = full ? "Restaurar visualização dividida" : "Abrir em página inteira";
  return (
    <>
      {sequence && sequence.count > 1 && (
        <div
          role="group"
          className="ci-browse"
          aria-label="Itens da visualização"
        >
          <button
            type="button"
            aria-label="Item anterior"
            title="Item anterior · Alt + ↑"
            disabled={!sequence.prev}
            onClick={() => move(sequence.prev)}
          >
            <ChevronUp size={17} />
          </button>
          <span role="status">
            {sequence.index + 1} de {sequence.count}
          </span>
          <button
            type="button"
            aria-label="Próximo item"
            title="Próximo item · Alt + ↓"
            disabled={!sequence.next}
            onClick={() => move(sequence.next)}
          >
            <ChevronDown size={17} />
          </button>
        </div>
      )}
      {expand && (
        <button type="button" aria-label={label} title={label} onClick={expand}>
          {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      )}
    </>
  );
}

export function RecordHost({
  available,
  full,
  children,
  hidden,
  panelId,
  close,
}: {
  available: number;
  full: boolean;
  children: ReactNode;
  hidden: boolean;
  panelId: string;
  close: () => void;
}) {
  const [width, setWidth] = useState<number>();
  const drag = useRef<{ start: number; width: number } | undefined>(undefined);
  const min = 320;
  const max = Math.max(min, available - 300);
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  const current = clamp(width ?? Math.min(630, available * 0.48));
  const split = available >= 646 && !full;
  return (
    <div
      className="collab-collection ci-host"
      hidden={hidden}
      data-layout={full ? "full" : split ? "split" : "narrow"}
      style={{ "--record-width": current + "px" } as CSSProperties}
    >
      {split && (
        <div
          className="ci-divider"
          role="separator"
          aria-orientation="vertical"
          aria-label="Largura do registro"
          aria-controls={panelId}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={current}
          tabIndex={0}
          title="Arraste para ajustar. Clique duas vezes para restaurar."
          onDoubleClick={() => setWidth(undefined)}
          onPointerDown={(e) => {
            if (e.button || !e.isPrimary) return;
            e.preventDefault();
            drag.current = { start: e.clientX, width: current };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
              setWidth(clamp(drag.current.width + drag.current.start - e.clientX));
          }}
          onLostPointerCapture={() => {
            drag.current = undefined;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "Enter") setWidth(undefined);
            else if (e.key === "Home") setWidth(min);
            else if (e.key === "End") setWidth(max);
            else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              setWidth(clamp(current + (e.key === "ArrowLeft" ? 1 : -1) * (e.shiftKey ? 48 : 12)));
            } else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      )}
      {children}
    </div>
  );
}
