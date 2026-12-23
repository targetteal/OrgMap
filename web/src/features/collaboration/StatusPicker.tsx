import { PropertyScope } from "./PropertyScope";
import { useContext } from "react";
import { Check, ChevronDown, Plus, MoreHorizontal, Search, Pencil } from "lucide-react";
import { useState } from "react";
import {
  isStatus,
  statusChoices,
  statuses,
  validStatusLabel,
  type Status,
  type StatusOption,
} from "../../../../packages/contracts/collection-status";
import { useLibraryPopover } from "./LibraryPopover";
import "./status-picker.css";

export type StatusChange =
  { choice: string } | { label: string; phase: Status };

export function StatusPicker({
  label,
  value,
  options,
  onChange,
  canCreate = false,
  allowEmpty = false,
}: {
  label: string;
  value: string;
  options?: StatusOption[];
  onChange?: (change: StatusChange) => void | Promise<void>;
  canCreate?: boolean;
  allowEmpty?: boolean;
}) {
  const scope = useContext(PropertyScope);
  const [editing, edit] = useState<StatusOption>();
  const popover = useLibraryPopover("start");
  const [query, search] = useState("");
  const [color, paint] = useState("");
  const [phase, setPhase] = useState<Status>("todo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = statusChoices(options);
  const current = choices.find((option) => option.id === value);
  const typed = query.trim();
  const normalize = (text: string) => text.toLocaleLowerCase("pt-BR");
  const filtered = choices.filter((option) =>
    normalize(option.label).includes(normalize(typed)),
  );
  const exact = choices.find(
    (option) => normalize(option.label) === normalize(typed),
  );
  const create = canCreate && !exact && validStatusLabel(typed);

  async function revise(remove = false, move?: "up" | "down") {
    if (!scope || !editing || busy) return;
    setBusy(true);
    try {
      const problem = await scope.update({
        status: { ...editing, label: typed, phase, color: color || undefined },
        previous: editing,
        remove,
        move,
      });
      if (problem) setError(problem);
      else popover.close();
    } catch {
      setError("Não foi possível salvar o status.");
    } finally {
      setBusy(false);
    }
  }
  const phases = (
    <div role="group" aria-label="Grupo do status" className="status-phases">
      {statuses.map((group) => (
        <button
          type="button"
          key={group.id}
          aria-pressed={phase === group.id}
          onClick={() => setPhase(group.id)}
        >
          {group.label}
        </button>
      ))}
    </div>
  );
  async function apply(change: StatusChange) {
    if (!onChange || busy) return;
    setError("");
    setBusy(true);
    try {
      await onChange(change);
      popover.close();
    } catch (error) {
      setError(
        (error as { code?: string })?.code === "VERSION_CONFLICT"
          ? "O status mudou. Aguarde a atualização e tente novamente."
          : "Não foi possível salvar o status.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="status-picker">
      <button
        ref={popover.trigger}
        type="button"
        className="status-chip"
        data-color={current?.color}
        data-phase={current?.phase}
        aria-label={label + " · " + (current?.label ?? "Sem status")}
        disabled={!onChange}
        aria-expanded={popover.open}
        aria-haspopup="dialog"
        aria-controls={popover.id}
        onClick={() => {
          edit(undefined);
          search("");
          setError("");
          setPhase(current?.phase ?? "todo");
          popover.toggle("input");
        }}
      >
        <i aria-hidden="true" />
        <span>{current?.label ?? "Sem status"}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <div
        ref={popover.panel}
        id={popover.id}
        popover="auto"
        className="library-popover status-popover"
        aria-label={label}
        role="dialog"
        onToggle={popover.sync}
        onKeyDown={popover.navigate}
      >
        <div className="db-search">
          {editing ? <Pencil size={15} aria-hidden /> : <Search size={15} aria-hidden />}
          <input
            type="search"
            aria-label={editing ? "Nome do status" : "Buscar status"}
            placeholder={canCreate ? "Buscar ou criar status…" : "Buscar status…"}
            maxLength={40}
            value={query}
            onChange={(event) => search(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (editing) void revise();
              else if (exact) void apply({ choice: exact.id });
              else if (create) void apply({ label: typed, phase });
              else if (filtered.length === 1)
                void apply({ choice: filtered[0].id });
            }}
          />
        </div>
        {editing ? (
          <>
            <div className="library-popover-heading">Grupo</div>
            {phases}
            <div className="library-popover-heading">Cor</div>
            <div className="prop-colors">
              {["", "blue", "green", "red", "purple", "amber"].map((id, i) => (
                <button
                  key={id}
                  type="button"
                  data-color={id || "default"}
                  aria-label={
                    [
                      "Cor do grupo",
                      "Azul",
                      "Verde",
                      "Vermelho",
                      "Roxo",
                      "Amarelo",
                    ][i]
                  }
                  aria-pressed={color === id}
                  onClick={() => paint(id)}
                >
                  {color === id && <Check size={14} />}
                </button>
              ))}
            </div>
            {(options?.filter((o) => o.phase === phase).length ?? 0) > 1 && (
              <>
                <button
                  type="button"
                  className="library-popover-option"
                  data-popover-option
                  disabled={busy}
                  onClick={() => void revise(false, "up")}
                >
                  Mover para cima
                </button>
                <button
                  type="button"
                  className="library-popover-option"
                  data-popover-option
                  disabled={busy}
                  onClick={() => void revise(false, "down")}
                >
                  Mover para baixo
                </button>
              </>
            )}
            <button
              type="button"
              className="library-popover-option"
              data-popover-option
              disabled={busy || !validStatusLabel(typed)}
              onClick={() => void revise()}
            >
              Salvar status
            </button>
            <button
              type="button"
              className="library-popover-option"
              data-popover-option
              disabled={busy}
              data-destructive=""
              onClick={() => void revise(true)}
            >
              Remover status
            </button>
            <button
              type="button"
              className="library-popover-option"
              data-popover-option
              onClick={() => {
                edit(undefined);
                search("");
                setError("");
              }}
            >
              Voltar
            </button>
          </>
        ) : (
          <>
            {popover.open &&
              statuses.map((group) => {
                const entries = filtered.filter(
                  (option) => option.phase === group.id,
                );
                if (!entries.length) return null;
                return (
                  <div key={group.id} className="status-option-group">
                    {entries.map((option) => (
                      <div className="status-option-row" key={option.id}>
                        <button
                          type="button"
                          className="library-popover-option"
                          key={option.id}
                          data-popover-option
                          aria-pressed={value === option.id}
                          disabled={busy}
                          onClick={() => void apply({ choice: option.id })}
                        >
                          <span
                            className="status-chip"
                            data-color={option.color}
                            data-phase={option.phase}
                          >
                            <i aria-hidden="true" />
                            {option.label}
                          </span>
                          {value === option.id && (
                            <Check size={15} aria-hidden="true" />
                          )}
                        </button>
                        {scope && onChange && !isStatus(option.id) && (
                          <button
                            type="button"
                            aria-label={"Editar status " + option.label}
                            onClick={() => {
                              paint(option.color ?? "");
                              edit(option);
                              search(option.label);
                              setPhase(option.phase);
                              setError("");
                              popover.panel.current
                                ?.querySelector("input")
                                ?.focus();
                            }}
                          >
                            <MoreHorizontal size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            {allowEmpty && value && !typed && (
              <button
                type="button"
                className="library-popover-option"
                data-popover-option
                disabled={busy}
                onClick={() => void apply({ choice: "" })}
              >
                Limpar status
              </button>
            )}
            {create ? (
              <div className="status-create">
                {phases}
                <button
                  type="button"
                  className="library-popover-option"
                  data-popover-option
                  disabled={busy}
                  onClick={() => void apply({ label: typed, phase })}
                >
                  <Plus size={15} aria-hidden="true" /> Criar e aplicar “{typed}
                  ”
                </button>
              </div>
            ) : (
              typed && !filtered.length && <p>Nenhum status encontrado.</p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </span>
  );
}
