import { BoardMapAction, type MapBoard } from "./BoardMapAction";
import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  FileText,
  Hash,
  LockKeyhole,
  Network,
  PanelRightOpen,
  PanelsLeftBottom,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { useConnectionGraph } from "./useConnectionGraph";
import type { Entry } from "./ConnectionGraph";
import { type Open, type Room } from "./model";
import { normalize } from "./searchText";
import { subscribePagePreview, type PagePreview } from "./PagePreviewData";
import "./ConnectionMap.css";

const kind = {
  page: ["Página", FileText],
  channel: ["Canal", Hash],
  board: ["Quadro", PanelsLeftBottom],
} as const;
function Identity({ node }: { node: Entry }) {
  if (node.kind === "dm") return null;
  const [label, Icon] = kind[node.kind];
  return (
    <>
      <small>
        <Icon size={15} />
        {label}
        {node.personal && (
          <>
            <LockKeyhole size={12} />
            Só você
          </>
        )}
      </small>
      <strong>{node.title}</strong>
    </>
  );
}
function CenterPreview({
  revision,
  context,
  id,
}: {
  context: FeatureContext;
  id: string;
  revision: string;
}) {
  const subscription = useRef<ReturnType<typeof subscribePagePreview> | null>(
    null,
  );
  const seen = useRef(revision);
  const [preview, set] = useState<PagePreview>();
  useEffect(() => {
    const sub = subscribePagePreview(context, id, set);
    subscription.current = sub;
    return () => {
      subscription.current = null;
      sub.release();
    };
  }, [
    id,
    context.organizationId,
    context.bootstrap.membership.id,
    context.session,
  ]);
  useEffect(() => {
    if (seen.current === revision) return;
    seen.current = revision;
    subscription.current?.invalidate();
  }, [revision]);
  if (preview?.state !== "ready" || preview.offline) return null;
  const { tasks, collection, text } = preview;
  const excerpt = tasks
    ? tasks.done + " de " + tasks.total + " tarefas concluídas"
    : collection
      ? collection.count + (collection.count === 1 ? " registro" : " registros")
      : text;
  return excerpt ? <p className="cm-excerpt">{excerpt}</p> : null;
}
function Branch({
  list,
  incoming,
  visit,
  open,
  query,
}: {
  list: Entry[];
  incoming: boolean;
  visit: (id: string) => void;
  open: Open;
  query: string;
}) {
  const [skip, move] = useState(0);
  const pageSize = 4;
  const term = normalize(query);
  const matches = list.filter((r) => normalize(r.title).includes(term));
  const start = skip >= matches.length ? 0 : skip;
  const nodes = matches.slice(start, start + pageSize);
  const label = incoming ? "Citam este conteúdo" : "Citações deste conteúdo";
  return (
    <section
      className="cm-side"
      aria-label={label}
      data-side={incoming ? "in" : "out"}
    >
      <div className="cm-label">
        <span>
          {incoming ? "Referências recebidas" : "Referências feitas"} ·{" "}
          {matches.length > pageSize
            ? `${start + 1}–${start + nodes.length} de ${matches.length}`
            : matches.length}
        </span>
        {matches.length > pageSize && (
          <div>
            <button
              type="button"
              aria-label={"Anteriores · " + label}
              disabled={!start}
              onClick={() => move(start - pageSize)}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              aria-label={"Próximas · " + label}
              disabled={start + pageSize >= matches.length}
              onClick={() => move(start + pageSize)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
      <div className="cm-nodes">
        {nodes.length > 0 && (
          <svg
            className="cm-lines"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {nodes.map((node, i) => {
              const y = (100 * (i + 0.5)) / nodes.length;
              return (
                <path
                  key={node.id}
                  vectorEffect="non-scaling-stroke"
                  d={
                    incoming
                      ? "M0 " + y + " C52 " + y + " 48 50 100 50"
                      : "M0 50 C52 50 48 " + y + " 100 " + y
                  }
                />
              );
            })}
          </svg>
        )}
        {nodes.length === 0 && (
          <p>
            {query
              ? "Sem resultados"
              : incoming
                ? "Nenhuma referência encontrada"
                : "Nenhum destino acessível"}
          </p>
        )}
        {nodes.map((node) => (
          <div className="cm-node" data-kind={node.kind} key={node.id}>
            <button
              type="button"
              className="cm-visit"
              title={node.title}
              aria-label={
                "Explorar " + node.title + (node.personal ? ", só você" : "")
              }
              onClick={() => visit(node.id)}
            >
              <Identity node={node} />
            </button>
            <button
              type="button"
              className="cm-open"
              title="Abrir conteúdo"
              aria-label={"Abrir " + node.title}
              onClick={() => open(node.id, node.hits?.[0]?.cardId)}
            >
              <ArrowUpRight size={16} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ConnectionMap({
  readPage,
  board,
  context,
  room,
  open,
  close,
}: {
  context: FeatureContext;
  room: Room;
  open: Open;
  board?: MapBoard;
  readPage?: (id: string) => void;
  close: (restore?: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    title = useId();
  const [history, setHistory] = useState({ ids: [room.id], index: 0 });
  const focus = history.ids[history.index];
  const [query, search] = useState("");
  const { active, busy, error, offline, load } = useConnectionGraph(
    context,
    focus,
  );
  useEffect(() => search(""), [focus]);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  function go(index: number) {
    setHistory({ ...history, index });
  }
  function visit(id: string) {
    const ids = [...history.ids.slice(0, history.index + 1), id].slice(-40);
    setHistory({ ids, index: ids.length - 1 });
  }
  function navigate(id: string, cardId?: string) {
    close();
    if (id !== room.id || cardId) open(id, cardId);
  }
  useEffect(() => {
    if (active) {
      const stage = dialog.current?.querySelector<HTMLElement>(".cm-stage");
      stage?.scrollTo?.(0, 0);
      stage
        ?.querySelector<HTMLElement>(".cm-center button")
        ?.focus({ preventScroll: true });
    }
  }, [active?.center.id]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      className="cm-map"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id={title}>
          <Network size={18} />
          Mapa de conexões
        </h2>
        <div className="cm-controls">
          <button
            type="button"
            aria-label="Voltar no mapa"
            disabled={!history.index}
            onClick={() => go(history.index - 1)}
          >
            <ArrowLeft size={17} />
          </button>
          <button
            type="button"
            aria-label="Avançar no mapa"
            disabled={history.index === history.ids.length - 1}
            onClick={() => go(history.index + 1)}
          >
            <ArrowRight size={17} />
          </button>
          <button
            type="button"
            aria-label="Atualizar conexões"
            disabled={busy}
            onClick={() => load()}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        <label>
          <Search size={15} />
          <input
            type="search"
            aria-label="Filtrar conexões"
            placeholder="Filtrar conexões"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button type="button" aria-label="Fechar mapa" onClick={() => close()}>
          <X size={18} />
        </button>
      </header>
      <div className="cm-stage">
        {active ? (
          <div className="cm-grid">
            <Branch
              key={"in" + focus + query}
              list={active.sources}
              incoming
              visit={visit}
              open={navigate}
              query={query}
            />
            <div className="cm-center" data-kind={active.center.kind}>
              <div aria-live="polite">
                <Identity node={active.center} />
                {active.center.kind === "page" && (
                  <CenterPreview
                    revision={active.revision}
                    key={focus}
                    id={focus}
                    context={context}
                  />
                )}
              </div>
              {readPage &&
              active.center.kind === "page" &&
              board?.pages.some((r) => r.kind === "page" && r.id === focus) ? (
                <button
                  type="button"
                  onClick={() => {
                    close(false);
                    readPage(focus);
                  }}
                >
                  <PanelRightOpen size={16} />
                  Ler no quadro
                </button>
              ) : (
                <button type="button" onClick={() => navigate(focus)}>
                  {focus === room.id
                    ? room.kind === "board"
                      ? "Voltar ao quadro"
                      : "Voltar à leitura"
                    : "Abrir conteúdo"}
                  <ArrowUpRight size={16} />
                </button>
              )}
              {board && active.center.kind === "page" && !offline && (
                <BoardMapAction
                  board={board}
                  id={focus}
                  personal={active.center.personal}
                  done={() => close(false)}
                />
              )}
            </div>
            <Branch
              key={"out" + focus + query}
              list={active.outgoing}
              incoming={false}
              visit={visit}
              open={navigate}
              query={query}
            />
          </div>
        ) : (
          <p role="status">
            {error
              ? "Não foi possível consultar este conteúdo."
              : "Buscando conexões…"}
          </p>
        )}
      </div>
      <footer>
        {focus !== room.id && (
          <button type="button" onClick={() => visit(room.id)}>
            <ArrowLeft size={15} />
            Origem
          </button>
        )}
        <span role="status">
          {offline
            ? "Sem conexão. Tentando atualizar…"
            : error
              ? "Use Atualizar conexões para tentar de novo."
              : busy
                ? "Consultando…"
                : active?.after
                  ? "Busca de referências recebidas incompleta."
                  : "Selecione um título para explorar as conexões."}
        </span>
        {active?.after && (
          <button type="button" disabled={busy} onClick={() => load(true)}>
            Continuar busca
          </button>
        )}
      </footer>
    </dialog>
  );
}
