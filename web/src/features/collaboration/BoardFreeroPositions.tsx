import { useLayoutEffect, useRef, useState } from "react";
import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import type { PageHost, Placement } from "./BoardFreeroPages";
import type { Card, Point } from "./boardModel";
import { readPreview } from "./PreviewBatch";
import { ArrowRight, Move } from "lucide-react";

export type PageMove = { before: Placement; after: Point };
export function fitsBoard({ x, y }: Point) {
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    x >= 0 &&
    y >= 0 &&
    x <= MAX_BOARD_X &&
    y <= MAX_BOARD_Y
  );
}
export function samePlacement(a: Placement | undefined, b: Placement) {
  return (
    !!a &&
    a.id === b.id &&
    !!a.pageId &&
    a.pageId === b.pageId &&
    a.x === b.x &&
    a.y === b.y
  );
}
export function readPositions(raw: unknown, placements: Placement[]) {
  const next = new Map<string, Point & { locked: boolean }>();
  if (!Array.isArray(raw) || raw.length > placements.length) return [];
  for (const row of raw) {
    if (
      typeof row?.id !== "string" ||
      !Number.isFinite(row.x) ||
      !Number.isFinite(row.y) ||
      next.has(row.id)
    )
      continue;
    next.set(row.id, {
      x: Math.round(row.x),
      y: Math.round(row.y),
      locked: row.locked === true,
    });
  }
  return placements.flatMap((before, i) => {
    const item = next.get(before.id);
    if (!item) return [];
    return [
      {
        before,
        after: { x: item.x, y: item.y },
        locked: item.locked,
        index: i + 1,
      },
    ];
  });
}
export function BoardFreeroPositions({
  rows,
  host,
  cards,
  close,
  apply,
  adopt,
}: {
  adopt: (move: PageMove, live: Card) => void;
  rows: ReturnType<typeof readPositions>;
  host: PageHost;
  cards: Card[];
  close: () => void;
  apply: (moves: PageMove[]) => boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, choose] = useState(new Set<string>());
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(apply);
  useLayoutEffect(() => {
    latest.current = apply;
  }, [apply]);
  const controller = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      controller.current?.abort();
      el.close();
    };
  }, []);
  const current = new Map(cards.map((c) => [c.id, c]));
  const titles = new Map(
    host.rooms.filter((r) => r.kind === "page").map((r) => [r.id, r.title]),
  );
  const list = rows
    .filter(
      ({ before, after }) =>
        before.x !== after.x ||
        before.y !== after.y ||
        !samePlacement(current.get(before.id), before),
    )
    .map((row) => {
      const { before, after } = row;
      const live = current.get(before.id);
      const title =
        before.pageId && live?.pageId === before.pageId
          ? titles.get(before.pageId)
          : undefined;
      const issue = !title
        ? "Página indisponível"
        : !samePlacement(live, before)
          ? "O cartão mudou no quadro original"
          : !fitsBoard(after)
            ? "Fora dos limites do quadro"
            : "";
      return {
        ...row,
        title,
        issue,
        conflict:
          title && live && !samePlacement(live, before) ? live : undefined,
      };
    });
  const selected = list.filter((r) => chosen.has(r.before.id));
  const blocked =
    busy ||
    !selected.length ||
    selected.some((r) => r.issue) ||
    !host.applyPageMoves;
  async function submit() {
    if (blocked || !host.context) return;
    const context = host.context;
    const token = new AbortController();
    controller.current = token;
    setBusy(true);
    const ids = [...new Set(selected.map((r) => r.before.pageId!))];
    try {
      const allowed = await Promise.all(
        ids.map((id) => readPreview(context, id, undefined, token.signal)),
      );
      if (token.signal.aborted) return;
      if (allowed.some((r) => r?.preview?.state !== "ready"))
        fail("O acesso a uma página mudou. Nenhuma posição foi aplicada.");
      else if (!latest.current(selected))
        fail("O quadro mudou. Confira os cartões antes de tentar novamente.");
    } catch {
      if (!token.signal.aborted)
        fail(
          "Não foi possível verificar o acesso às páginas. Tente novamente.",
        );
    } finally {
      if (!token.signal.aborted) setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="bf-positions"
      aria-label="Revisar posições"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <h2>
        <Move size={20} /> Posições dos cartões
      </h2>
      <p>
        Escolha o que mover no quadro original. Formas, imagens e travas ficam
        neste desenho.
      </p>
      <div className="bf-position-list">
        {!list.length && <p>Nenhum cartão de página mudou de posição.</p>}
        {list.map(
          ({ before, after, index, title, issue, conflict, locked }) => (
            <div key={before.id}>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(before.id)}
                  disabled={busy || (!!issue && !chosen.has(before.id))}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(before.id);
                    else next.delete(before.id);
                    choose(next);
                    fail("");
                  }}
                />
                <span>
                  <strong>
                    {title || "Cartão"} · {index}
                  </strong>
                  <small>
                    ({before.x}, {before.y}) <ArrowRight size={14} /> ({after.x}
                    , {after.y})
                  </small>
                  {issue && <small role="alert">{issue}</small>}
                </span>
              </label>
              {conflict && locked && (
                <p>
                  Destrave o cartão no desenho para receber a posição do quadro.
                </p>
              )}
              {conflict && !locked && (
                <button
                  className="bf-adopt"
                  disabled={busy}
                  onClick={() => adopt({ before, after }, conflict)}
                >
                  Usar posição do quadro ({conflict.x}, {conflict.y})
                </button>
              )}
            </div>
          ),
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button onClick={close}>Cancelar</button>
        <button disabled={blocked} onClick={submit}>
          {busy ? "Verificando…" : "Aplicar posições (" + selected.length + ")"}
        </button>
      </footer>
    </dialog>
  );
}
