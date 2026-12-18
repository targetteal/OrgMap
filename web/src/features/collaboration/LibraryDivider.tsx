import { useLayoutEffect, useRef, useState } from "react";
import "./LibraryDivider.css";

function limit(value: number) {
  return Math.min(420, Math.max(200, Math.round(value)));
}
function load(scope: string) {
  try {
    const value = Number(localStorage.getItem(scope));
    if (Number.isFinite(value) && value > 0) return limit(value);
  } catch {}
}

export function LibraryDivider({ scope }: { scope: string }) {
  const [width, set] = useState(() => load(scope));
  const [draft, show] = useState<number>();
  const [fallback, measure] = useState(260);
  const divider = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; initial: number } | undefined>(undefined);
  const value = draft ?? width;
  useLayoutEffect(() => {
    const list = divider.current?.parentElement?.querySelector(".co-list");
    if (!list) return;
    const observer = new ResizeObserver(() => {
      if (list.clientWidth > 0) measure(list.getBoundingClientRect().width);
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const shell = divider.current?.parentElement;
    if (!shell) return;
    if (value) shell.style.setProperty("--library-size", value + "px");
    return () => {
      shell.style.removeProperty("--library-size");
    };
  }, [value]);
  function save(next?: number) {
    set(next);
    try {
      if (next) localStorage.setItem(scope, String(next));
      else localStorage.removeItem(scope);
    } catch {}
  }
  function cancel() {
    start.current = undefined;
    show(undefined);
  }
  return (
    <div
      ref={divider}
      className="library-divider"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Largura da biblioteca"
      aria-valuemin={200}
      aria-valuemax={420}
      aria-valuenow={Math.round(value ?? fallback)}
      title="Ajuste a largura com as setas ou arraste. Duplo clique para restaurar."
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, initial: width ?? fallback };
      }}
      onPointerMove={(e) => {
        if (start.current && e.currentTarget.hasPointerCapture(e.pointerId))
          show(limit(start.current.initial + e.clientX - start.current.x));
      }}
      onPointerUp={(e) => {
        if (start.current && e.currentTarget.hasPointerCapture(e.pointerId))
          save(limit(start.current.initial + e.clientX - start.current.x));
        cancel();
      }}
      onLostPointerCapture={cancel}
      onDoubleClick={() => save()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          cancel();
          return;
        }
        if (
          !["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(e.key)
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Enter") save();
        else
          save(
            e.key === "Home"
              ? 200
              : e.key === "End"
                ? 420
                : limit(
                    (width ?? fallback) +
                      (e.key === "ArrowRight" ? 1 : -1) *
                        (e.shiftKey ? 40 : 10),
                  ),
          );
      }}
    />
  );
}
