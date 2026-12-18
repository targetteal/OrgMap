import type { Connection } from "./boardModel";
import { useLayoutEffect, useRef, useState } from "react";
import { planGeometry, validBox } from "./BoardFreeroChanges";
import { colors, palette, type Color, type Shape } from "./boardModel";
import { Check, Shapes } from "lucide-react";

const names: Record<Color, string> = {
  sky: "Azul",
  mint: "Verde",
  rose: "Rosa",
  lemon: "Amarelo",
};
export type ShapeBox = {
  id: string;
  kind: "rect" | "ellipse";
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: 0;
};
export type ShapeEdit = { localId?: string; before: Shape; next: ShapeBox };
export type GeometryHost = {
  shapes: ReadonlyMap<string, Shape>;
  edges: Pick<ReadonlyMap<string, Connection>, "size" | "values" | "entries">;
  apply: (changes: ShapeEdit[], links: Connection[]) => string | undefined;
};
export function box(id: string, s: Shape): ShapeBox | undefined {
  if (s.kind !== "rect" && s.kind !== "ellipse") return;
  return {
    id,
    kind: s.kind,
    x: s.x,
    y: s.y,
    w: s.width,
    h: s.height,
    rotation: 0,
  };
}
export function sameBox(a: ShapeBox, b: ShapeBox | undefined) {
  return (
    b &&
    a.kind === b.kind &&
    a.x === b.x &&
    a.y === b.y &&
    a.w === b.w &&
    a.h === b.h
  );
}
export function geometryEdits(
  rows: unknown,
  original: ReadonlyMap<string, Shape>,
) {
  const edits: ShapeEdit[] = [];
  if (!Array.isArray(rows) || rows.length > 1000) return edits;
  const seen = new Set<string>();
  for (const row of rows) {
    const before = original.get(row?.id);
    if (
      row?.fresh === true &&
      !before &&
      typeof row.id === "string" &&
      row.id &&
      row.id.length <= 128 &&
      !seen.has(row.id) &&
      (row.kind === "rect" || row.kind === "ellipse") &&
      row.rotation === 0 &&
      [row.x, row.y, row.w, row.h].every(Number.isFinite)
    ) {
      seen.add(row.id);
      const { kind, x, y, w, h } = row;
      edits.push({
        localId: row.id,
        before: {
          kind,
          x,
          y,
          width: w,
          height: h,
          color: colors.find((c) => palette[c] === row.fill) ?? "sky",
        },
        next: { id: crypto.randomUUID(), kind, x, y, w, h, rotation: 0 },
      });
      continue;
    }
    if (
      !before ||
      seen.has(row.id) ||
      before.kind !== row.kind ||
      row.rotation !== 0
    )
      continue;
    const initial = box(row.id, before);
    if (!initial || ![row.x, row.y, row.w, row.h].every(Number.isFinite))
      continue;
    seen.add(row.id);
    const next = { ...initial, x: row.x, y: row.y, w: row.w, h: row.h };
    if (!sameBox(initial, next)) edits.push({ before, next });
  }
  return edits;
}
export function planShapeEdits(
  edits: ShapeEdit[],
  shapes: ReadonlyMap<string, Shape>,
) {
  const existing = edits.filter((e) => !e.localId);
  const changes = planGeometry(
    new Map(existing.map(({ before, next }) => [next.id, before])),
    (id) => shapes.get(id),
    existing.map(({ next }) => next),
  );
  if (typeof changes === "string") return changes;
  if (shapes.size + edits.length - existing.length > 1000)
    return "O quadro comporta até 1.000 formas.";
  for (const { localId, next, before } of edits) {
    if (!localId) continue;
    const { id, kind, x, y, w, h } = next;
    if (
      !colors.includes(before.color) ||
      shapes.has(id) ||
      changes.has(id) ||
      !validBox(x, y, w, h) ||
      next.rotation !== 0 ||
      !["rect", "ellipse"].includes(kind)
    )
      return "Revise as novas formas antes de aplicar.";
    changes.set(id, { kind, x, y, width: w, height: h, color: before.color });
  }
  return changes;
}
const number = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
  useGrouping: false,
}).format;
const describe = (b: ShapeBox) =>
  "(" +
  number(b.x) +
  " / " +
  number(b.y) +
  ") · " +
  number(b.w) +
  " × " +
  number(b.h);
export function BoardFreeroGeometry({
  edits,
  links,
  host,
  adopt,
  close,
}: {
  edits: ShapeEdit[];
  links: Connection[];
  host?: GeometryHost;
  adopt: (from: ShapeBox, next: ShapeBox) => Promise<boolean>;
  close: (updated?: ShapeEdit[]) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, set] = useState(new Set<string>());
  const [picked, pick] = useState(new Map<string, Color>());
  const [includeLinks, toggleLinks] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const rows = edits.map((item) => {
    const color = picked.get(item.next.id);
    const edit =
      item.localId && color
        ? { ...item, before: { ...item.before, color } }
        : item;
    const { before, next } = edit,
      live = host?.shapes.get(next.id),
      original = box(next.id, before)!;
    const issue =
      !edit.localId && (!live || !sameBox(original, box(next.id, live)))
        ? "A forma mudou no quadro original"
        : !validBox(next.x, next.y, next.w, next.h)
          ? "Fora dos limites do quadro"
          : "";
    const current = live && box(next.id, live);
    const alternative =
      current &&
      current.kind === original.kind &&
      !sameBox(original, current) &&
      validBox(current.x, current.y, current.w, current.h)
        ? current
        : undefined;
    return { edit, original, issue, alternative };
  });
  const selected = rows.filter((r) => chosen.has(r.edit.next.id));
  const eligible = links.filter((link) =>
    [link.from, link.to].every((id) => host?.shapes.has(id) || chosen.has(id)),
  );
  const sending = includeLinks ? eligible : [];
  return (
    <dialog
      ref={ref}
      className="bf-positions"
      aria-label="Revisar formas"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <h2>
        <Shapes size={20} /> Formas do quadro
      </h2>
      <p>
        Envie posição e tamanho de retângulos e elipses. Para formas novas,
        escolha a cor na sala. Texto, grupos e rotação ficam no desenho local.
      </p>
      <div className="bf-position-list">
        {!rows.length && !links.length && (
          <p>Nenhuma mudança compatível para aplicar.</p>
        )}
        {rows.map(
          ({
            edit: { before, next, localId },
            original,
            issue,
            alternative,
          }) => (
            <div key={next.id}>
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(next.id)}
                  disabled={busy || (!!issue && !chosen.has(next.id))}
                  onChange={(e) => {
                    const ids = new Set(chosen);
                    if (e.target.checked) ids.add(next.id);
                    else ids.delete(next.id);
                    set(ids);
                    fail("");
                  }}
                />
                <span>
                  <strong>
                    {next.kind === "rect" ? "Retângulo" : "Elipse"}
                  </strong>
                  {localId ? (
                    <small>Nova forma · {names[before.color]}</small>
                  ) : (
                    <small>
                      {alternative ? "Sala agora" : "Ao abrir"}{" "}
                      {describe(alternative ?? original)}
                    </small>
                  )}
                  <small>Desenho {describe(next)}</small>
                  {issue && <small role="alert">{issue}</small>}
                </span>
              </label>
              {localId && !issue && (
                <div
                  className="bf-room-colors"
                  role="group"
                  aria-label={"Cor na sala · " + describe(next)}
                >
                  {colors.map((c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={busy}
                      aria-label={names[c]}
                      title={names[c]}
                      aria-pressed={before.color === c}
                      onClick={() => {
                        pick((prev) => new Map(prev).set(next.id, c));
                        set((prev) => new Set(prev).add(next.id));
                        fail("");
                      }}
                    >
                      <span style={{ background: palette[c] }}>
                        {before.color === c && <Check size={16} />}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {alternative && (
                <button
                  type="button"
                  className="bf-adopt"
                  disabled={busy}
                  onClick={async () => {
                    wait(true);
                    fail("");
                    const ok = await adopt(next, alternative);
                    wait(false);
                    if (ok) close([{ before, next: alternative }]);
                    else
                      fail(
                        "A forma está travada ou mudou. Confira o desenho antes de tentar novamente.",
                      );
                  }}
                >
                  Usar posição e tamanho da sala
                </button>
              )}
            </div>
          ),
        )}
        {links.length > 0 && (
          <label>
            <input
              type="checkbox"
              disabled={busy || !eligible.length}
              checked={includeLinks && !!eligible.length}
              onChange={(e) => toggleLinks(e.target.checked)}
            />
            <span>
              <strong>
                Incluir conexões ({eligible.length} de {links.length})
              </strong>
              <small>
                {eligible.length < links.length
                  ? "Selecione as duas formas para incluir a ligação."
                  : "A sala usa setas simples, sem rótulos."}
              </small>
            </span>
          </label>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} onClick={() => close()}>
          Cancelar
        </button>
        <button
          disabled={
            busy ||
            !host ||
            (!selected.length && !sending.length) ||
            selected.some((r) => r.issue)
          }
          onClick={() => {
            if (!host) return;
            const batch = selected.map((r) => r.edit);
            const error = host.apply(batch, sending);
            if (error) fail(error);
            else close(batch);
          }}
        >
          {sending.length
            ? "Aplicar seleção (" + (selected.length + sending.length) + ")"
            : "Aplicar formas (" + selected.length + ")"}
        </button>
      </footer>
    </dialog>
  );
}
