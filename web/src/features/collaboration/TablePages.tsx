import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Row } from "./CollectionData";
import "./table-pages.css";

export function pageWindow(total: number, size: number, index: number) {
  const count = Math.max(1, Math.ceil(total / size));
  const page = Math.max(0, Math.min(index, count - 1));
  const start = page * size;
  return { count, page, start, end: Math.min(start + size, total) };
}
export function useTablePages(
  rows: Row[],
  scope: string,
  table: RefObject<HTMLTableElement | null>,
  pending?: string,
) {
  const [size, resize] = useState(20);
  const [cursor, setCursor] = useState({ scope, index: 0 });
  const focus = useRef<{ id: string; column: number } | undefined>(undefined);
  const active = useRef<string | undefined>(undefined);
  const target = pending ?? focus.current?.id ?? active.current;
  const position = target ? rows.findIndex((r) => r.id === target) : -1;
  const index =
    scope !== cursor.scope && !pending
      ? 0
      : position >= 0
        ? Math.floor(position / size)
        : cursor.index;
  const range = pageWindow(rows.length, size, index);
  const { start, end, count, page } = range;
  useLayoutEffect(() => {
    if (scope !== cursor.scope || page !== cursor.index)
      setCursor({ scope, index: page });
    const cell = focus.current;
    if (!cell) return;
    focus.current = undefined;
    const row =
      table.current?.tBodies[0].rows[
        rows.findIndex((r) => r.id === cell.id) - start
      ];
    const input = row?.cells[cell.column]?.querySelector("input");
    if (input) {
      input.focus();
      input.select();
    }
  });
  function jump(index: number, nextSize = size) {
    active.current = undefined;
    resize(nextSize);
    setCursor({ scope, index });
    if (table.current?.parentElement) table.current.parentElement.scrollTop = 0;
  }
  function focusCell(row: Row, column: number) {
    focus.current = { id: row.id, column };
    jump(Math.floor(rows.indexOf(row) / size));
  }
  const controls = (rows.length > 20 || rows.length > size) && (
    <div className="ct-pages" role="group" aria-label="Páginas da tabela">
      <label>
        <select
          value={size}
          aria-label="Linhas por página"
          onChange={(e) => {
            const next = Number(e.target.value);
            jump(Math.floor(start / next), next);
          }}
        >
          {[10, 20, 50].map((n) => (
            <option key={n} value={n}>
              {n} linhas
            </option>
          ))}
        </select>
      </label>
      <span role="status">
        {start + 1}–{end} de {rows.length}
      </span>
      <button
        type="button"
        aria-label="Página anterior da tabela"
        disabled={!page}
        onClick={() => jump(page - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <select
        aria-label="Ir para página da tabela"
        value={page}
        onChange={(e) => jump(Number(e.target.value))}
      >
        {Array.from({ length: count }, (_, i) => (
          <option key={i} value={i}>
            {i + 1} / {count}
          </option>
        ))}
      </select>
      <button
        type="button"
        aria-label="Próxima página da tabela"
        disabled={page === count - 1}
        onClick={() => jump(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
  return {
    controls,
    start,
    end,
    active,
    focusCell,
    pageRows: rows.slice(start, end),
  };
}
