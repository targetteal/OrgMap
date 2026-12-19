import { useState } from "react";
import { Check, Circle, CircleDot, ListFilter, Search, X } from "lucide-react";
import { normalize } from "./searchText";
import { useLibraryPopover } from "./LibraryPopover";

export function LibraryCircleFilter({
  circles,
  value,
  change,
}: {
  circles: { entityId: string; name: string }[];
  value: string | null;
  change: (value: string | null) => void;
}) {
  const popup = useLibraryPopover();
  const [query, find] = useState("");
  const selected = circles.find((circle) => circle.entityId === value);
  const matches = circles.filter((circle) =>
    normalize(circle.name).includes(normalize(query.trim())),
  );
  function choose(value: string | null) {
    popup.close();
    change(value);
  }
  return (
    <div className="library-filter">
      <button
        type="button"
        ref={popup.trigger}
        className="library-icon-button"
        aria-label="Filtrar por círculo"
        title={selected?.name ?? "Filtrar por círculo"}
        aria-haspopup="dialog"
        aria-expanded={popup.open}
        aria-controls={popup.id}
        popoverTarget={popup.id}
        data-active={!!value || undefined}
        onClick={(event) => {
          event.preventDefault();
          find("");
          popup.toggle("input");
        }}
      >
        <ListFilter size={17} aria-hidden />
        {value && <i aria-hidden />}
      </button>
      <div
        className="library-popover library-circle-popover"
        id={popup.id}
        ref={popup.panel}
        popover="auto"
        role="dialog"
        aria-label="Filtrar por círculo"
        onToggle={popup.sync}
        onKeyDown={popup.navigate}
      >
        <div className="library-popover-heading">Filtrar por círculo</div>
        <label className="library-filter-search">
          <Search size={15} aria-hidden />
          <input
            aria-label="Buscar círculos"
            placeholder="Buscar círculos…"
            value={query}
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing || !matches[0])
                return;
              e.preventDefault();
              choose(matches[0].entityId);
            }}
          />
        </label>
        <button
          type="button"
          className="library-popover-option"
          data-popover-option
          aria-pressed={!value}
          onClick={() => choose(null)}
        >
          <ListFilter size={15} aria-hidden />
          <span>Todos os círculos</span>
          {!value && <Check size={15} aria-hidden />}
        </button>
        <div className="library-popover-group">
          {matches.map((circle) => (
            <button
              type="button"
              key={circle.entityId}
              className="library-popover-option"
              data-popover-option
              aria-pressed={value === circle.entityId}
              onClick={() => choose(circle.entityId)}
            >
              <Circle size={14} aria-hidden />
              <span>{circle.name}</span>
              {value === circle.entityId && <Check size={15} aria-hidden />}
            </button>
          ))}
          {!matches.length && <p role="status">Nenhum círculo encontrado.</p>}
        </div>
      </div>
    </div>
  );
}

export function LibraryCircleChip({
  name,
  clear,
}: {
  name?: string;
  clear: () => void;
}) {
  return (
    <div className="library-filter-chip">
      <CircleDot size={14} aria-hidden />
      <span>{name ?? "Círculo selecionado"}</span>
      <button
        type="button"
        className="library-icon-button"
        aria-label="Limpar filtro de círculo"
        onClick={clear}
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
