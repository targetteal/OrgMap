import {
  voteReport,
  type VoteReport,
} from "../../../../packages/content/board-votes";
import { useLayoutEffect, useRef, useState } from "react";
import { FilePlus2 } from "lucide-react";
import type * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { hydrate, service, type Room } from "./model";
import { agendaPosition } from "./BoardAgendaModel";
type Note = { id: string; body: string };
type Result = { id: string; cardId: string; update: string };
export function BoardNotesPage({
  context,
  doc,
  board,
  notes = [],
  drawing,
  showInDrawing,
  ballot,
  onCreated,
}: {
  context: FeatureContext;
  doc: Y.Doc;
  board: Room;
  notes?: Note[];
  drawing?: { blocked: string; close: () => void };
  showInDrawing?: boolean;
  ballot?: { area: string; pages: Map<string, string>; available: boolean };
  onCreated: (result: Result) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState<Note[]>(() =>
    drawing ? notes.map(({ id, body }) => ({ id, body })) : [],
  );
  useLayoutEffect(() => {
    if (drawing && !modal.current?.open) modal.current?.showModal();
  }, [!!drawing]);
  const [snapshot, reviewVotes] = useState<VoteReport>();
  const action = ballot
    ? "Registrar resultados na Base"
    : "Criar página a partir das notas";
  const [error, report] = useState("");
  const [busy, pending] = useState(false);
  const request = useRef<
    | { key: string; payload: string; position: { x: number; y: number } }
    | undefined
  >(undefined);
  const changed = ballot
    ? !snapshot ||
      JSON.stringify(snapshot) !== JSON.stringify(voteReport(doc, ballot.area))
    : review.some(
        (n) =>
          !notes.some(
            (current) => current.id === n.id && current.body === n.body,
          ),
      ) || review.length !== notes.length;
  function prepare() {
    if (ballot) reviewVotes(voteReport(doc, ballot.area));
    else setReview(notes.map(({ id, body }) => ({ id, body })));
    report("");
  }
  async function create() {
    if (
      !field.current ||
      !field.current.value.trim() ||
      busy ||
      drawing?.blocked ||
      changed ||
      (ballot && !ballot.available)
    )
      return;
    const title = field.current.value.trim();
    const content = snapshot ? { report: snapshot } : { notes: review };
    const payload = JSON.stringify({ title, ...content });
    if (request.current?.payload !== payload) {
      const position = agendaPosition(
        doc,
        1,
        (snapshot?.items ?? review).map((n) => n.id),
      );
      if (!position) {
        report("Abra espaço para mais um cartão no quadro.");
        return;
      }
      request.current = { key: crypto.randomUUID(), payload, position };
    }
    const data = { title, ...content, ...request.current.position };
    pending(true);
    report("");
    try {
      const result = await service(context).post<Result>(
        "/rooms/" +
          board.id +
          (snapshot ? "/page-from-votes" : "/page-from-notes"),
        data,
        request.current.key,
      );
      if (!modal.current) return;
      hydrate(doc, [result.update]);
      modal.current.close();
      onCreated(result);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "VERSION_CONFLICT" || code === "INVALID_REQUEST")
        request.current = undefined;
      report(
        code === "INVALID_REQUEST"
          ? "Confira o título e a posição das notas."
          : code === "VERSION_CONFLICT"
            ? "O quadro mudou. Confira as notas e tente de novo."
            : "Não foi possível confirmar a criação. Verifique a conexão e tente novamente.",
      );
    } finally {
      pending(false);
    }
  }
  return (
    <>
      {!drawing && (
        <button
          type="button"
          className={ballot ? "bv-record" : "bt-page"}
          disabled={ballot && !ballot.available}
          title={action}
          aria-label={action}
          onClick={() => {
            prepare();
            if (field.current)
              field.current.value = ballot
                ? (
                    "Votação · " +
                    (voteReport(doc, ballot.area).label || board.title)
                  ).slice(0, 200)
                : "";
            modal.current?.showModal();
            field.current?.focus();
          }}
        >
          <FilePlus2 size={17} />{" "}
          <span>{ballot ? action : "Criar página"}</span>
        </button>
      )}
      <dialog
        ref={modal}
        className="mare-framedialog mare-notes-page"
        aria-label={action}
        onClose={() => {
          reviewVotes(undefined);
          drawing?.close();
        }}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <form
          className="mare-frameform"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <label>
            Título da página
            <input
              ref={field}
              required
              pattern=".*\S.*"
              maxLength={200}
              disabled={busy}
              placeholder="Decisões da oficina"
            />
          </label>
          <div>
            <strong>
              {board.personal ? "Minha base pessoal" : "Base da organização"}
            </strong>
            {snapshot ? (
              <p>
                {snapshot.total > 12
                  ? "Os 12 cartões mais votados de " + snapshot.total
                  : "Os cartões votados"}{" "}
                serão registrados com a contagem atual e links de origem. A
                votação continua aberta.
              </p>
            ) : (
              <p>
                As notas ficam no quadro. A página recebe uma cópia dos textos e
                um link para cada nota de origem.
              </p>
            )}
          </div>
          <ol>
            {snapshot
              ? snapshot.items.map((item) => (
                  <li key={item.id}>
                    <strong>
                      {item.count}
                      {item.count === 1 ? " voto" : " votos"}
                    </strong>{" "}
                    ·{" "}
                    {item.pageId
                      ? (ballot?.pages.get(item.pageId) ?? "Página vinculada")
                      : item.body.trim() || "Nota sem texto"}
                  </li>
                ))
              : review.map((n) => <li key={n.id}>{n.body}</li>)}
          </ol>
          {drawing?.blocked ? (
            <div role="alert">{drawing.blocked}</div>
          ) : (
            changed && (
              <div role="status">
                {ballot ? "A votação mudou." : "A seleção mudou."}{" "}
                <button type="button" onClick={prepare}>
                  Revisar alterações
                </button>
              </div>
            )
          )}
          {error && <div role="alert">{error}</div>}
          <div className="mare-frameform-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => modal.current?.close()}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                busy ||
                !!drawing?.blocked ||
                changed ||
                (ballot && !ballot.available)
              }
            >
              {busy
                ? "Criando…"
                : showInDrawing
                  ? "Criar e mostrar no desenho"
                  : "Criar e abrir"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
