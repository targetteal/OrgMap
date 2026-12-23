import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  maxWidth,
  minimumWidth,
} from "../../../../packages/contracts/table-preferences";
import type { Field } from "./CollectionData";

export function columnWidths(
  fields: Field[],
  available: number,
  stored: Record<string, number>,
  hidden: string[] = [],
) {
  const natural: Record<string, number> = {
    name: available < 570 ? 211 : 268,
    status: 166,
    period: 185,
  };
  for (const field of fields)
    natural[field.id] = field.spec?.kind === "number" ? 160 : field.spec?.kind==="date"?208:184;
  for (const column of hidden) delete natural[column];
  const columns = Object.keys(natural);
  const widths = { ...natural };
  const automatic = columns.filter((column) => stored[column] === undefined);
  for (const column of columns)
    widths[column] = stored[column] ?? natural[column];
  let delta = available - 42 - Object.values(widths).reduce((a, b) => a + b, 0);
  if (!delta || !automatic.length) return widths;
  // Preserve short column names and date values at the default density.
  // Explicit user widths can still be narrower.
  const floor=(key:string)=>Math.max(minimumWidth(key),key==="status"?162:key==="period"?172:fields.find(f=>f.id===key)?.spec?.kind==="date"?202:156);
  const weights = automatic.map((column) =>
    delta < 0
      ? natural[column] - floor(column)
      : column === "name"
        ? automatic.length - 1 || 1
        : 1,
  );
  let remaining = weights.reduce((a, b) => a + b, 0);
  automatic.forEach((column, index) => {
    if (!remaining) return;
    const change = Math.round((delta * weights[index]) / remaining);
    const width = Math.max(
      floor(column),
      Math.min(maxWidth, natural[column] + change),
    );
    delta -= width - natural[column];
    remaining -= weights[index];
    widths[column] = width;
  });
  return widths;
}
export function useColumnWidths(
  table: RefObject<HTMLTableElement | null>,
  fields: Field[],
  stored: Record<string, number>,
  view: string,
  save: (column: string, value: number | null) => void,
  hidden: string[] = [],
) {
  const [available, size] = useState(0);
  const [preview, show] = useState<{ column: string; width: number }>();
  const drag = useRef<
    { id: number; x: number; width: number; column: string } | undefined
  >(undefined);
  useLayoutEffect(() => {
    const root = table.current?.parentElement;
    if (!root) return;
    const measure = () => size(root.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [table]);
  const widths = columnWidths(fields, available, stored, hidden);
  const active = preview?.column;
  const exists = active !== undefined && Object.hasOwn(widths, active);
  useLayoutEffect(() => {
    cancel();
  }, [view]);
  useLayoutEffect(() => {
    if (active && !exists) cancel();
  }, [active, exists]);
  if (preview && Object.hasOwn(widths, preview.column))
    widths[preview.column] = preview.width;
  const total = Object.values(widths).reduce((a, b) => a + b, 42);
  function cancel() {
    drag.current = undefined;
    show(undefined);
  }
  function separator(column: string, label: string) {
    const minimum = minimumWidth(column),
      width = widths[column];
    const clamp = (value: number) =>
      Math.max(minimum, Math.min(maxWidth, Math.round(value)));
    return (
      <div
        className="ct-sizer"
        role="separator"
        aria-orientation="vertical"
        tabIndex={0}
        aria-label={"Largura de " + label}
        aria-valuenow={width}
        aria-valuemin={minimum}
        aria-valuemax={maxWidth}
        aria-valuetext={width + " pixels"}
        data-resizing={preview?.column === column || undefined}
        title="Arraste ou use ← e →. Clique duas vezes ou pressione Enter para restaurar."
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, width, column };
          show({ column, width });
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (!start || start.id !== e.pointerId || column !== start.column)
            return;
          show({ column, width: clamp(start.width + e.clientX - start.x) });
        }}
        onPointerUp={(e) => {
          const start = drag.current;
          if (!start || start.id !== e.pointerId || column !== start.column)
            return;
          const next = clamp(start.width + e.clientX - start.x);
          cancel();
          if (next !== start.width) save(column, next);
        }}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
        onDoubleClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          save(column, null);
        }}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.altKey || e.metaKey) return;
          const step = e.shiftKey ? 48 : 8;
          const presets: Record<string, number | null> = {
            ArrowLeft: clamp(width - step),
            ArrowRight: clamp(width + step),
            Home: minimum,
            End: maxWidth,
            Enter: null,
          };
          if (e.key === "Escape" && drag.current) {
            e.stopPropagation();
            e.preventDefault();
            cancel();
          }
          if (!Object.hasOwn(presets, e.key)) return;
          e.stopPropagation();
          e.preventDefault();
          if (!drag.current && presets[e.key] !== width)
            save(column, presets[e.key]);
        }}
      >
        {preview?.column === column && <span aria-hidden>{width} px</span>}
      </div>
    );
  }
  return { separator, total, widths, available };
}
