import {
  type ReactNode,
  type CSSProperties,
  useMemo,
  useId,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
} from "react";
import {
  FileText,
  BookOpen,
  Image as ImageIcon,
  StickyNote,
  Shapes,
  Spline,
  Frame,
  Type,
  X,
  Search,
  ArrowUpRight,
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  Network,
  Plus,
  Link2,
} from "lucide-react";
import type { PageHost } from "./BoardFreeroPages";
import type { Card } from "./boardModel";
import { Match } from "./SearchMatch";
import { usePageSearch } from "./PageSearch";
import { subscribePagePreview } from "./PagePreviewData";
import { readPreview } from "./PreviewBatch";
import {
  pageOrdinals,
  diagramLinks,
  frameCards,
  searchDiagram,
  type FindItem,
  type FindPage,
} from "./BoardFreeroFindModel";
import "./BoardFreeroFind.css";

const icons = {
  image: ImageIcon,
  shape: Shapes,
  connector: Spline,
  page: FileText,
  sticky: StickyNote,
  text: Type,
  frame: Frame,
};
const names = {
  image: "Imagem",
  shape: "Forma",
  connector: "Conexão",
  page: "Página",
  sticky: "Nota",
  text: "Texto",
  frame: "Moldura",
};
type Matches = ReturnType<typeof searchDiagram>;

// Keep the active descendant mounted even when the user scrolls away.
// The list viewport is at most 460px and an excerpt adds two lines.
function Results({
  id,
  items,
  index,
  children,
}: {
  id: string;
  items: Matches;
  index: number;
  children: (
    item: Matches[number],
    position: number,
    style?: CSSProperties,
  ) => ReactNode;
}) {
  const [scroll, setScroll] = useState(0);
  const offsets = useMemo(() => {
    const positions = [0];
    for (const item of items)
      positions.push(
        positions[positions.length - 1] + (item.excerpt ? 96 : 56),
      );
    return positions;
  }, [items]);
  const height = offsets[items.length];
  const top = Math.min(scroll, Math.max(0, height - 460));
  let start = 0,
    end = items.length;
  while (start < end) {
    const mid = (start + end) >>> 1;
    if (offsets[mid + 1] < top - 320) start = mid + 1;
    else end = mid;
  }
  end = Math.min(items.length, start + 24);
  const positions = Array.from({ length: end - start }, (_, i) => i + start);
  if (index >= 0 && index < start) positions.unshift(index);
  if (index >= end && index < items.length) positions.push(index);
  return (
    <div
      id={id}
      role="listbox"
      aria-label="Resultados no diagrama"
      onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
    >
      {items.length <= 40 ? (
        items.map((item, i) => children(item, i))
      ) : (
        <div role="presentation" style={{ position: "relative", height }}>
          {positions.map((i) =>
            children(items[i], i, {
              position: "absolute",
              left: 0,
              top: offsets[i],
              height: offsets[i + 1] - offsets[i],
              boxSizing: "border-box",
            }),
          )}
        </div>
      )}
    </div>
  );
}

export function BoardFreeroFind({
  items,
  placements,
  cards,
  pages,
  locate,
  shared,
  branchFrom,
  addLinked,
  close,
  visit,
}: {
  items: FindItem[] | null;
  placements: Pick<Card, "id" | "pageId">[];
  cards: Card[];
  pages: PageHost;
  locate: (id: string) => void;
  shared?: boolean;
  branchFrom?: string;
  addLinked?: (
    id: string,
    text: string,
    destination?: string,
  ) => Promise<string>;
  close: () => void;
  visit?: (page: string, card: string, query: string) => void;
}) {
  const { context, watch, rooms } = pages;

  const [query, setQuery] = useState("");
  const [trail, setTrail] = useState<
    { id: string; query: string; frame?: boolean }[]
  >([]);
  const [picked, pick] = useState("");
  const [branch, setBranch] = useState<
    { id: string; page?: string; linking?: boolean } | undefined
  >(branchFrom ? { id: branchFrom } : undefined);
  const [destination, choose] = useState("");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const titles = new Map(
    rooms.filter((r) => r.kind === "page").map((r) => [r.id, r.title]),
  );
  const current = new Map(cards.map((c) => [c.id, c.pageId]));
  const { counts, indices } = pageOrdinals(placements, current);
  const candidates = placements.flatMap(({ id, pageId }) =>
    pageId && titles.has(pageId) && current.get(id) === pageId
      ? [
          {
            slot: id,
            id: pageId,
            index: indices.get(id)!,
            total: counts.get(pageId),
            title: titles.get(pageId)!,
          },
        ]
      : [],
  );
  const ids = JSON.stringify([...new Set(candidates.map((c) => c.id))].sort());
  const scope = JSON.stringify([
    context?.organizationId,
    context?.bootstrap.membership.id,
    ids,
  ]);
  const [access, setAccess] = useState<{
    scope: string;
    session: unknown;
    ready: Set<string>;
    pending: boolean;
  }>();
  useEffect(() => {
    if (!context) return;
    const list: string[] = JSON.parse(ids);
    const ready = new Set<string>(),
      loading = new Set(list);
    let active = true,
      scheduled = false;
    function publish() {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (active)
          setAccess({
            scope,
            session: context?.session,
            ready: new Set(ready),
            pending: loading.size > 0,
          });
      });
    }
    const stops = list.map((page) => {
      const sub = subscribePagePreview(context, page, (value) => {
        if (value.state === "ready" && !value.offline) ready.add(page);
        else ready.delete(page);
        if (value.state === "loading" && !value.offline) loading.add(page);
        else loading.delete(page);
        publish();
      });
      const stop = watch?.observe(page, sub.invalidate);
      return () => {
        stop?.();
        sub.release();
      };
    });
    publish();
    return () => {
      active = false;
      stops.forEach((stop) => stop());
    };
  }, [scope, context?.session, watch, ids]);
  const valid =
    access?.scope === scope && access.session === context?.session
      ? access
      : undefined;
  const allowed = new Map<string, FindPage>();
  for (const p of candidates)
    if (valid?.ready.has(p.id)) allowed.set(p.slot, p);
  const { hits, loading, failed } = usePageSearch(
    context,
    watch,
    [...(valid?.ready ?? [])],
    query,
    scope,
  );
  const { visible, links } = diagramLinks(items ?? [], allowed);
  const previous = trail.at(-1);
  const reading = pages.dock?.readingCard;
  const source = previous && visible.get(previous.id);
  const sourcePage = source && allowed.get(source.id);
  const caption = sourcePage
    ? sourcePage.title +
      ((sourcePage.total ?? 1) > 1
        ? " · " + sourcePage.index + " de " + sourcePage.total
        : "")
    : source?.title || "Sem título";
  const results = searchDiagram(
    items ?? [],
    allowed,
    query,
    hits,
    previous?.frame
      ? frameCards(visible, previous.id)
      : previous
        ? (links.get(previous.id) ?? new Set<string>())
        : undefined,
  );
  function step(delta: number) {
    if (!results.length) return;
    const origin = index < 0 && delta < 0 ? 0 : index;
    pick(results[(origin + delta + results.length) % results.length].id);
    setError(false);
  }
  function changeLevel(id?: string, frame = false) {
    if (!id && !previous) return;
    panel.current?.querySelector("input")?.focus({ preventScroll: true });
    setTrail(
      id ? [...trail.slice(-19), { id, query, frame }] : trail.slice(0, -1),
    );
    setQuery(id ? "" : previous!.query);
    pick(id ? "" : previous!.id);
    setError(false);
  }
  // A concurrent deletion must not retarget Enter to the next card.
  const index = picked ? results.findIndex((item) => item.id === picked) : 0;
  const target = results[index];
  const count = target ? (links.get(target.id)?.size ?? 0) : 0;
  const busy =
    items === null ||
    loading ||
    (!!context && !!candidates.length && (!valid || valid.pending));
  useLayoutEffect(() => {
    if (!busy && !picked && target) pick(target.id);
  }, [busy, picked, target?.id]);
  const request = useRef<AbortController | null>(null);
  const [error, setError] = useState(false);
  useEffect(
    () => () => request.current?.abort(),
    [query, scope, target?.id, context?.session],
  );
  useLayoutEffect(() => {
    panel.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [target?.id, index]);
  const attached = branch && visible.get(branch.id);
  const page = attached && allowed.get(attached.id);
  const validBranch = attached && page?.id === branch?.page;
  const destinations = (id: string) =>
    [...allowed].filter(
      ([slot]) => visible.has(slot) && !links.get(id)?.has(slot),
    );
  const options = branch?.linking ? destinations(branch.id) : [];
  const selected = options.find(([slot]) => slot === destination);
  const canSubmit = !!(
    validBranch &&
    addLinked &&
    !saving &&
    (branch?.linking ? attached?.type === "sticky" && selected : draft.trim())
  );
  function cancelNote() {
    if (saving) return;
    if (branchFrom) return close();
    setBranch(undefined);
    setMessage("");
    setDraft("");
    choose("");
  }
  async function submitNote() {
    if (!branch || !addLinked || !canSubmit) return;
    setSaving(true);
    try {
      const pageId = selected?.[1].id ?? branch.page;
      if (pageId) {
        if (!context) throw Error();
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        const current = await readPreview(
          context,
          pageId,
          undefined,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (current?.preview?.state !== "ready") throw Error();
      }
      if (!panel.current) return;
      const feedback = await addLinked(branch.id, draft, selected?.[0]);
      if (!panel.current) return;
      if (feedback) setMessage(feedback);
      else close();
    } catch {
      setMessage(
        "Não foi possível confirmar o acesso. Confira o cartão antes de tentar novamente.",
      );
    } finally {
      setSaving(false);
    }
  }
  async function open(item = target) {
    if (!item?.page || !context || !visit) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const result = await readPreview(
        context,
        item.page.id,
        undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result?.preview?.state !== "ready") {
        setError(true);
        return;
      }
      visit(item.page.id, item.id, item.excerpt ? query.trim() : "");
    } catch {
      if (!controller.signal.aborted) setError(true);
    }
  }
  return (
    <div
      className="bf-search"
      ref={panel}
      onBlur={(e) => {
        if (!branch && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (branch) cancelNote();
          else if (previous) changeLevel();
          else close();
        }
      }}
    >
      {branch ? (
        <form
          className="bf-branch"
          onSubmit={(e) => {
            e.preventDefault();
            void submitNote();
          }}
        >
          <strong>
            {branch.linking ? "Ligar a uma página" : "Nota ligada"}
          </strong>
          <span>
            {validBranch
              ? (page?.title || attached.title || "Sem título") +
                (page && (page.total ?? 1) > 1
                  ? " · " + page.index + " de " + page.total
                  : "")
              : items === null
                ? "Localizando…"
                : "Origem indisponível"}
          </span>
          {branch.linking ? (
            <>
              <label>
                Página no desenho
                <select
                  autoFocus
                  value={selected?.[0] ?? ""}
                  disabled={saving}
                  onChange={(e) => {
                    choose(e.target.value);
                    setMessage("");
                  }}
                >
                  <option value="" disabled>
                    Escolha um cartão
                  </option>
                  {options.map(([slot, p]) => (
                    <option key={slot} value={slot}>
                      {p.title}
                      {(p.total ?? 1) > 1
                        ? " · " + p.index + " de " + p.total
                        : ""}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {shared
                  ? "A equipe verá a seta."
                  : "A seta ficará neste navegador."}{" "}
                O acesso à página continua o mesmo.
              </small>
            </>
          ) : (
            <>
              <textarea
                autoFocus
                aria-label="Texto da nota"
                placeholder="Escreva sua ideia ou pergunta"
                maxLength={1200}
                rows={4}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                readOnly={saving}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.nativeEvent.isComposing &&
                    (e.ctrlKey || e.metaKey)
                  ) {
                    e.preventDefault();
                    void submitNote();
                  }
                }}
              />
              <small>
                {shared
                  ? "A nota ficará visível para a equipe no desenho."
                  : "A nota ficará no desenho local deste navegador."}
              </small>
            </>
          )}
          {!addLinked ? (
            <p role="alert">A edição não está disponível neste momento.</p>
          ) : (
            message && <p role="alert">{message}</p>
          )}
          <div>
            <button type="button" disabled={saving} onClick={cancelNote}>
              Cancelar
            </button>
            <button type="submit" disabled={!canSubmit}>
              {saving
                ? "Adicionando…"
                : branch.linking
                  ? "Ligar página"
                  : "Adicionar nota"}
            </button>
          </div>
        </form>
      ) : (
        <>
          {previous && (
            <button
              className="bf-path"
              type="button"
              onClick={() => changeLevel()}
              aria-label="Voltar aos resultados"
            >
              <ArrowLeft size={18} />
              <span>{source ? caption : "Item indisponível"}</span>
            </button>
          )}
          <div className="bf-query">
            <Search size={18} />
            <input
              autoFocus
              role="combobox"
              aria-label="Localizar no diagrama"
              aria-expanded="true"
              aria-controls={id}
              aria-activedescendant={target ? id + "-" + index : undefined}
              autoComplete="off"
              maxLength={160}
              placeholder={
                previous?.frame
                  ? "Filtrar cartões"
                  : previous
                    ? "Filtrar conexões"
                    : "Textos, imagens e páginas"
              }
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                pick("");
                setError(false);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (!target) return;
                  if (
                    e.metaKey ||
                    e.ctrlKey ||
                    (previous?.frame && visit && target.page)
                  )
                    void open();
                  else locate(target.id);
                }
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  step(e.key === "ArrowDown" ? 1 : -1);
                }
              }}
            />
            <button type="button" aria-label="Fechar busca" onClick={close}>
              <X size={17} />
            </button>
          </div>
          {!previous &&
            !query &&
            reading &&
            allowed.has(reading) &&
            visible.has(reading) && (
              <div className="bf-reading-links">
                {links.has(reading) && (
                  <button
                    className="bf-visit"
                    type="button"
                    onClick={() => changeLevel(reading)}
                  >
                    <Network size={17} />
                    Conexões da página aberta
                  </button>
                )}
                {addLinked && (
                  <button
                    type="button"
                    className="bf-visit"
                    title="Criar nota ligada à página aberta"
                    aria-label="Criar nota ligada à página aberta"
                    onClick={() =>
                      setBranch({ id: reading, page: allowed.get(reading)?.id })
                    }
                  >
                    <Plus size={18} />
                    {!links.has(reading) && "Nota ligada à página aberta"}
                  </button>
                )}
              </div>
            )}
          <div className="bf-find-status">
            <div role="status">
              {busy
                ? "Buscando…"
                : results.length === 0
                  ? "Nenhum resultado"
                  : index < 0
                    ? "O item selecionado saiu dos resultados."
                    : results.length === 1
                      ? "1 resultado"
                      : results.length +
                        " resultados · " +
                        (index + 1) +
                        " de " +
                        results.length}
              {failed && " · Busca nas páginas indisponível"}
            </div>
            {results.length === 1 && index < 0 && (
              <button
                type="button"
                className="bf-reselect"
                onClick={() => {
                  panel.current
                    ?.querySelector("input")
                    ?.focus({ preventScroll: true });
                  step(1);
                }}
              >
                Selecionar
              </button>
            )}
            {results.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Resultado anterior"
                  onClick={() => step(-1)}
                >
                  <ChevronUp size={18} />
                </button>
                <button
                  type="button"
                  aria-label="Próximo resultado"
                  onClick={() => step(1)}
                >
                  <ChevronDown size={18} />
                </button>
              </>
            )}
          </div>
          <Results id={id} items={results} index={index}>
            {(item, i, style) => {
              const Icon = icons[item.type];
              return (
                <button
                  key={item.id}
                  style={style}
                  type="button"
                  role="option"
                  aria-posinset={i + 1}
                  aria-setsize={results.length}
                  id={id + "-" + i}
                  aria-selected={target === item}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    previous?.frame && visit && item.page
                      ? void open(item)
                      : locate(item.id)
                  }
                >
                  <Icon size={17} />
                  <span>
                    <small>
                      {names[item.type]}
                      {item.page &&
                        (item.page.total ?? 1) > 1 &&
                        " · ocorrência " +
                          item.page.index +
                          " de " +
                          item.page.total}
                      {item.frame && !previous?.frame && " · " + item.frame}
                      {previous?.frame && item.page && visit && " · Abrir"}
                    </small>
                    <strong>
                      <Match title={item.title} query={query} />
                    </strong>
                    {item.excerpt && (
                      <span>
                        <Match title={item.excerpt} query={query} />
                      </span>
                    )}
                  </span>
                  {previous?.frame && item.page && visit && (
                    <ArrowUpRight size={16} />
                  )}
                </button>
              );
            }}
          </Results>
          {target?.type === "frame" &&
            frameCards(visible, target.id).size > 0 && (
              <button
                className="bf-visit"
                type="button"
                onClick={() => changeLevel(target.id, true)}
              >
                <BookOpen size={17} /> Ler cartões da moldura
              </button>
            )}
          <div className="bf-find-links">
            {!!count && target && (
              <button
                className="bf-visit bf-neighbors"
                type="button"
                onClick={() => changeLevel(target.id)}
              >
                <Network size={17} />
                Ver conexões ({count})
              </button>
            )}
            {addLinked &&
              target &&
              ["sticky", "page", "shape", "text"].includes(target.type) && (
                <button
                  className="bf-visit"
                  type="button"
                  onClick={() =>
                    setBranch({ id: target.id, page: target.page?.id })
                  }
                >
                  <Plus size={16} />
                  Criar nota ligada
                </button>
              )}
          </div>
          {target?.type === "sticky" &&
            addLinked &&
            destinations(target.id).length > 0 && (
              <button
                type="button"
                className="bf-visit"
                onClick={() => setBranch({ id: target.id, linking: true })}
              >
                <Link2 size={16} />
                Ligar a uma página
              </button>
            )}
          {target?.page && visit && (
            <button
              type="button"
              className="bf-visit"
              onClick={() => void open()}
              aria-keyshortcuts="Control+Enter Meta+Enter"
              title="Abrir na Base (Ctrl ou ⌘ + Enter)"
            >
              <ArrowUpRight size={17} />
              {target.excerpt ? "Abrir trecho na Base" : "Abrir página na Base"}
            </button>
          )}
          {error && <p role="alert">A página não está disponível.</p>}
        </>
      )}
    </div>
  );
}
