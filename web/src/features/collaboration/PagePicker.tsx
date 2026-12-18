import { createPortal } from "react-dom";
import { useRef, useState, useLayoutEffect } from "react";
import {
  BookOpen,
  Columns2,
  Plus,
  LocateFixed,
  FileText,
  LockKeyhole,
  Search,
  X,
  PanelRightOpen,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { Room, Open } from "./model";
import { recent } from "./Library";
import type { useBacklinks } from "./useBacklinks";
import "./channel-pages.css";
import { normalize } from "./searchText";

export function PagePicker({
  context,
  room,
  pages,
  open,
  references,
  onBoard,
  compare,
}: {
  compare?: boolean;
  context: FeatureContext;
  room?: Room;
  references?: ReturnType<typeof useBacklinks>;
  onBoard?: Map<string, { cardId: string; frame?: string }[]>;
  pages: Room[];
  open: Open;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(false);
  const [visited, setVisited] = useState<string[]>([]);
  const [mount, setMount] = useState<Element | null>(null);
  const label = compare
    ? "Comparar páginas"
    : onBoard
      ? "Páginas do quadro"
      : "Consultar páginas";

  const board = !!onBoard || !!compare;
  useLayoutEffect(() => {
    if (board) setMount(trigger.current?.closest(".co-shell") ?? null);
  }, [board]);
  function show() {
    setVisited(recent(context));
    setVisible(true);
    setQuery("");
    dialog.current?.showModal();
    search.current?.focus();
    void references?.load();
  }
  const groups = new Map<string, Room[]>();
  if (visible) {
    const linked = onBoard ?? new Set(references?.sources.map((s) => s.id));

    const needle = normalize(query);
    for (const page of pages) {
      if (!normalize(page.title).includes(needle)) continue;
      const label = linked.has(page.id)
        ? onBoard
          ? "No quadro"
          : "Citam este canal"
        : room?.circleId && page.circleId === room.circleId
          ? "Neste círculo"
          : visited.includes(page.id)
            ? "Recentes"
            : page.personal
              ? "Pessoais"
              : "Da organização";
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(page);
    }
    for (const [label, items] of groups)
      items.sort((a, b) =>
        label === "Recentes"
          ? visited.indexOf(a.id) - visited.indexOf(b.id)
          : a.title.localeCompare(b.title, "pt-BR", { numeric: true }),
      );
  }
  function choose(id: string, cardId?: string) {
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
    open(id, cardId);
  }
  const picker = (
    <dialog
      className="co-channel-pages"
      ref={dialog}
      aria-label={label}
      onClose={() => {
        if (dialog.current?.open) return;
        setVisible(false);
        references?.reset();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          !["ArrowDown", "ArrowUp", "Enter"].includes(e.key) ||
          e.nativeEvent.isComposing
        )
          return;
        const options = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>(
            ".co-page-choice",
          ),
        );
        const index = options.indexOf(e.target as HTMLButtonElement);
        if (e.key === "Enter") {
          if (e.target === search.current) {
            e.preventDefault();
            if (
              !onBoard ||
              (query.trim() &&
                options.length === 1 &&
                options[0]?.dataset.locate)
            )
              options[0]?.click();
            else if (query.trim()) options[0]?.focus();
          }
          return;
        }
        e.preventDefault();
        if (e.key === "ArrowUp" && index <= 0) search.current?.focus();
        else
          options[
            Math.min(options.length - 1, index + (e.key === "ArrowUp" ? -1 : 1))
          ]?.focus();
      }}
    >
      <header>
        <Search size={18} />
        <input
          type="search"
          ref={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Buscar página pelo título"
          placeholder="Buscar página"
        />
        <button
          type="button"
          aria-label="Fechar busca de páginas"
          onClick={() => dialog.current?.close()}
        >
          <X size={18} />
        </button>
      </header>
      <div className="co-page-choices">
        {references?.busy ? (
          <p role="status">Buscando referências ao canal…</p>
        ) : references?.error ? (
          <button onClick={() => void references.load()}>
            Tentar buscar referências de novo
          </button>
        ) : references?.after ? (
          <button onClick={() => void references.load(references.after)}>
            Procurar mais referências
          </button>
        ) : null}
        {[
          "No quadro",
          "Citam este canal",
          "Neste círculo",
          "Recentes",
          "Da organização",
          "Pessoais",
        ].map((label) => {
          const items = groups.get(label);
          if (!items) return null;
          return (
            <section key={label} aria-label={label}>
              <h3>{label}</h3>
              {items.flatMap((item) => {
                const positions = onBoard?.get(item.id);
                return (positions ?? [undefined]).map((position, index) => (
                  <button
                    type="button"
                    className="co-page-choice"
                    key={position?.cardId ?? item.id}
                    data-locate={position?.cardId}
                    onClick={() => choose(item.id, position?.cardId)}
                  >
                    <FileText size={16} />
                    <span>
                      {item.title}
                      {position &&
                        (position.frame || (positions?.length ?? 0) > 1) && (
                          <small>
                            {position.frame ?? "Sem moldura"}
                            {(positions?.length ?? 0) > 1 &&
                              " · " + (index + 1) + " de " + positions?.length}
                          </small>
                        )}
                    </span>
                    {item.personal && (
                      <small>
                        <LockKeyhole size={12} /> Só você
                      </small>
                    )}
                    {onBoard ? (
                      <small>
                        {onBoard.has(item.id) ? (
                          <>
                            <LocateFixed size={14} />
                            Localizar
                          </>
                        ) : (
                          <>
                            <Plus size={14} />
                            Adicionar
                          </>
                        )}
                      </small>
                    ) : (
                      <PanelRightOpen size={15} />
                    )}
                  </button>
                ));
              })}
            </section>
          );
        })}
        {!groups.size && (
          <p role="status">
            {query
              ? "Nenhuma página encontrada."
              : "Ainda não há páginas disponíveis."}
          </p>
        )}
      </div>
      <footer>
        {compare ? (
          <>
            <Columns2 size={15} /> Abra dois documentos sem adicionar cartões ao
            quadro.
          </>
        ) : onBoard ? (
          <>
            <BookOpen size={15} /> Os cartões mostram a página original da Base.
          </>
        ) : (
          <>
            <PanelRightOpen size={15} /> Abrir uma página aqui mantém as
            permissões da Base.
          </>
        )}
      </footer>
    </dialog>
  );
  return (
    <>
      <button
        className={
          compare
            ? "rp-compare"
            : onBoard
              ? "mare-page-picker"
              : "co-channel-pages-open"
        }
        type="button"
        ref={trigger}
        title={
          compare
            ? label
            : onBoard
              ? undefined
              : "Abrir página ao lado da conversa"
        }
        aria-label={label}
        aria-haspopup="dialog"
        onClick={show}
      >
        {compare ? (
          <Columns2 size={16} />
        ) : (
          <BookOpen size={onBoard ? 18 : 16} />
        )}
        {!onBoard && <span>{compare ? "Comparar" : "Páginas"}</span>}
      </button>
      {!board && picker}
      {board && mount && createPortal(picker, mount)}
    </>
  );
}
