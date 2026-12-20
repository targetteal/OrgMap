import { useEffect, useRef, useState } from "react";
import type * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { service, type Detail, type Catalog, type Room } from "./model";
import { agendaQuestions, insertAgenda } from "./BoardAgendaModel";
import "./BoardAgenda.css";
type Suggestion = { kind: "suggestion"; text: string; revision: string };
export function BoardAgenda({
  context,
  doc,
  rooms,
  commit,
  onDone,
}: {
  context: FeatureContext;
  doc: Y.Doc;
  rooms: Room[];
  commit: (fn: () => void) => void;
  onDone: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    request = useRef(0),
    controller = useRef<AbortController | null>(null),
    live = useRef({ context, doc, rooms });
  live.current = { context, doc, rooms };
  const [pageId, choose] = useState(""),
    [name, setName] = useState(""),
    [review, setReview] = useState<Suggestion>(),
    [questions, edit] = useState<string[]>([]),
    [busy, working] = useState(false),
    [error, report] = useState("");
  useEffect(() => {
    close();
    choose("");
    return () => {
      request.current++;
      controller.current?.abort();
    };
  }, [
    context.session,
    context.organizationId,
    context.bootstrap.membership.id,
    doc,
  ]);
  useEffect(() => {
    if (
      pageId &&
      !rooms.some((room) => room.id === pageId && room.kind === "page")
    ) {
      close();
      choose("");
    }
  }, [rooms, pageId]);
  function close() {
    request.current++;
    controller.current?.abort();
    working(false);
    setReview(undefined);
    edit([]);
    dialog.current?.close();
  }
  function authorized(c: FeatureContext, id: string, source: Y.Doc) {
    const now = live.current;
    return (
      now.doc === source &&
      now.context.session === c.session &&
      now.context.organizationId === c.organizationId &&
      now.context.bootstrap.membership.id === c.bootstrap.membership.id &&
      now.rooms.some((r) => r.id === id && r.kind === "page")
    );
  }
  async function generate() {
    const page = rooms.find((r) => r.id === pageId && r.kind === "page");
    if (!page) return;
    const token = ++request.current;
    working(true);
    report("");
    setReview(undefined);
    edit([]);
    try {
      const result = await service(context).post<Suggestion>(
        "/rooms/" + page.id + "/assistants",
        { assistantId: "pauta" },
        crypto.randomUUID(),
      );
      if (token !== request.current || !authorized(context, page.id, doc))
        return;
      if (
        result.kind !== "suggestion" ||
        typeof result.text !== "string" ||
        typeof result.revision !== "string" ||
        !/^[a-f0-9]{64}$/.test(result.revision)
      )
        throw new Error("A Pauta não devolveu uma sugestão válida.");
      const parsed = agendaQuestions(result.text);
      if (!parsed.length)
        throw new Error(
          "A Pauta não encontrou perguntas explícitas nesta página. Acrescente perguntas com ? na origem.",
        );
      setReview(result);
      edit(parsed);
      setName(("Pauta · " + page.title).slice(0, 80));
    } catch (e) {
      if (token === request.current)
        report(
          e instanceof Error ? e.message : "Não foi possível preparar a pauta.",
        );
    } finally {
      if (token === request.current) working(false);
    }
  }
  async function apply() {
    if (!review || !authorized(context, pageId, doc)) return;
    const token = ++request.current;
    working(true);
    report("");
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    try {
      const api = service(context);
      const [detail, catalog] = await Promise.all([
        api.get<Detail>("/rooms/" + pageId, abort.signal),
        api.get<Catalog>("?scope=resources", abort.signal),
      ]).catch(() => {
        if (token === request.current) {
          setReview(undefined);
          edit([]);
        }
        throw new Error(
          "Não foi possível revalidar a página e seu acesso. Prepare a pauta novamente.",
        );
      });
      if (
        token !== request.current ||
        abort.signal.aborted ||
        !authorized(context, pageId, doc)
      )
        return;
      if (!catalog.rooms.some((r) => r.id === pageId && r.kind === "page")) {
        setReview(undefined);
        edit([]);
        throw new Error(
          "A página não está mais disponível. Feche e prepare outra pauta.",
        );
      }
      if (detail.revision !== review.revision)
        throw new Error(
          "A página mudou. Gere uma nova pauta antes de criar a moldura.",
        );
      commit(() => insertAgenda(doc, pageId, name, questions));
      dialog.current?.close();
      onDone();
    } catch (e) {
      if (token === request.current)
        report(
          e instanceof Error
            ? e.message
            : "Não foi possível validar o acesso à página.",
        );
    } finally {
      if (token === request.current) working(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          report("");
          dialog.current?.showModal();
        }}
      >
        Pauta de uma página
      </button>
      <dialog
        className="mare-agenda"
        ref={dialog}
        aria-label="Preparar pauta de uma página"
        onCancel={close}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
      >
        <header>
          <strong>Pauta de uma página</strong>
          <button type="button" aria-label="Fechar pauta" onClick={close}>
            ×
          </button>
        </header>
        <p>
          O agente local Pauta extrai perguntas explícitas da página. Revise
          antes de criar: as perguntas viram cópias no quadro e deixam de
          acompanhar a origem.
        </p>
        <label>
          Página de origem
          <select
            disabled={busy}
            value={pageId}
            onChange={(e) => {
              choose(e.target.value);
              setReview(undefined);
              edit([]);
              report("");
            }}
          >
            <option value="">Escolha uma página…</option>
            {rooms
              .filter((r) => r.kind === "page")
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!pageId || busy}
          onClick={() => void generate()}
        >
          {review ? "Gerar novamente" : "Preparar perguntas"}
        </button>
        {review && (
          <section aria-label="Revisar pauta">
            <label>
              Nome da moldura
              <input
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
              />
            </label>
            {questions.map((q, i) => (
              <div className="mare-agenda-question" key={i}>
                <label>
                  Pergunta {i + 1}
                  <textarea
                    maxLength={1200}
                    value={q}
                    disabled={busy}
                    onChange={(e) =>
                      edit((items) =>
                        items.map((item, index) =>
                          index === i ? e.target.value : item,
                        ),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Remover pergunta ${i + 1}`}
                  onClick={() =>
                    edit((items) => items.filter((_, index) => index !== i))
                  }
                >
                  Remover
                </button>
              </div>
            ))}
            <button
              type="button"
              disabled={busy || !questions.length}
              onClick={() => void apply()}
            >
              Criar moldura no quadro
            </button>
            <small>
              Cada pergunta vira uma nota. A página original fica vinculada à
              moldura.
            </small>
          </section>
        )}
        {busy && (
          <p role="status">
            {review
              ? "Conferindo acesso e versão da página…"
              : "Preparando perguntas…"}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </dialog>
    </>
  );
}
