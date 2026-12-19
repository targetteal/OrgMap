import { useId, useLayoutEffect, useRef, useState } from "react";
import { FileText, LayoutGrid, Search, X, Plus } from "lucide-react";
import type { Room } from "./model";

export function FluxerPicker({
  rooms,
  onPick,
}: {
  rooms: Room[];
  onPick: (room?: Room) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, set] = useState("");
  const listId = useId();
  const [kind, filter] = useState<"page" | "board" | "all">("all");
  const [selected, select] = useState<string>();
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const term = normalize(query.trim());
  const results = rooms.filter((r) => normalize(r.title).includes(term));
  const matches = results.filter((r) => kind === "all" || kind === r.kind);
  const active = matches.find((r) => r.id === selected) ?? matches[0];
  const activeId = active && listId + "-" + active.id;
  useLayoutEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId, term, kind]);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="fluxer-picker"
      ref={ref}
      aria-labelledby="fluxer-picker-title"
      onCancel={(e) => {
        e.preventDefault();
        onPick();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onPick();
      }}
    >
      <section>
        <div>
          <h2 id="fluxer-picker-title">Adicionar à comunidade</h2>
          <button aria-label="Fechar" onClick={() => onPick()}>
            <X size={18} />
          </button>
        </div>
        <label>
          <Search size={17} />
          <input
            autoFocus
            value={query}
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={activeId}
            onChange={(e) => {
              set(e.target.value);
              select(undefined);
            }}
            placeholder="Buscar páginas e quadros"
            aria-label="Buscar páginas e quadros"
            onKeyDown={(e) => {
              if (
                e.nativeEvent.isComposing ||
                e.ctrlKey ||
                e.metaKey ||
                e.altKey ||
                e.shiftKey ||
                !active
              )
                return;
              if (e.key === "Enter") {
                e.preventDefault();
                onPick(active);
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const offset = e.key === "ArrowDown" ? 1 : -1;
                select(
                  matches[
                    (matches.indexOf(active) + offset + matches.length) %
                      matches.length
                  ].id,
                );
              }
            }}
          />
        </label>
        <div
          className="fluxer-filters"
          role="group"
          aria-label="Tipo de espaço"
        >
          {(["all", "page", "board"] as const).map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => {
                filter(k);
                select(undefined);
                ref.current?.querySelector("input")?.focus();
              }}
            >
              {k === "all" ? "Todos" : k === "page" ? "Páginas" : "Quadros"}
              <span>
                {k === "all"
                  ? results.length
                  : results.filter((r) => r.kind === k).length}
              </span>
            </button>
          ))}
        </div>
        <ul role="listbox" id={listId} aria-label="Espaços disponíveis">
          {matches.map((r) => (
            <li key={r.id} role="presentation">
              <button
                role="option"
                tabIndex={-1}
                aria-selected={r === active}
                id={listId + "-" + r.id}
                onClick={() => onPick(r)}
              >
                {r.kind === "board" ? (
                  <LayoutGrid size={18} />
                ) : (
                  <FileText size={18} />
                )}
                <span>
                  {r.title}
                  <small>
                    {r.kind === "board" ? "Quadro" : "Página da Base"}
                  </small>
                </span>
                <Plus size={16} />
              </button>
            </li>
          ))}
        </ul>
        {!matches.length && (
          <span role="status">
            {results.length
              ? "Nenhum resultado neste filtro. Selecione Todos."
              : term
                ? "Nenhum resultado. Tente outro nome."
                : "Nenhum espaço compartilhado disponível."}
          </span>
        )}
        <p>
          A comunidade verá o título do atalho. As permissões de acesso
          continuam as mesmas.
        </p>
      </section>
    </dialog>
  );
}
