import { CalendarDays, X } from "lucide-react";
import { useLayoutEffect, useId, useRef, useState } from "react";
import {
  civilDate,
  validPeriod,
} from "../../../../packages/contracts/collection-period";
import type { Row } from "./CollectionData";
import { adjustPeriod } from "./timelinePeriod";
import "./calendar-move.css";

const day = 86_400_000;
const format = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeZone: "UTC",
});

export function movePeriodTo(
  period: string | undefined,
  date: string,
): string | null {
  if (!civilDate(date)) return null;
  if (period === undefined) return date;
  if (!validPeriod(period)) return null;
  const start = period.split("/")[0];
  const offset = (Date.parse(date) - Date.parse(start)) / day;
  const moved = adjustPeriod(period, "move", offset);
  if (moved.split("/")[0] !== date) return null;
  return period.includes("/") && !moved.includes("/")
    ? moved + "/" + moved
    : moved;
}

type Props = {
  row: Row;
  initialDate: string;
  close: () => void;
  apply: (period: string | undefined) => void;
};

export function CalendarMove({ row, initialDate, close, apply }: Props) {
  const id = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [date, setDate] = useState(() =>
    civilDate(initialDate) ? initialDate : "",
  );
  const [attempted, setAttempted] = useState(false);
  const [badInput, setBadInput] = useState(false);
  const candidate = badInput ? null : movePeriodTo(row.period, date);
  const invalid = !candidate && (attempted || badInput || date !== "");
  const error =
    !civilDate(date) || badInput
      ? "Informe uma data inicial válida entre 1000 e 9999."
      : "O intervalo ultrapassa o limite do calendário nessa data.";
  const dates = candidate?.split("/");

  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal();
    input.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={modal}
      className="collab-calendar-move"
      aria-labelledby={id + "-title"}
      aria-describedby={id + "-item"}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const next = input.current?.validity.badInput ? null : candidate;
          if (!next) {
            setAttempted(true);
            input.current?.focus();
            return;
          }
          apply(next);
        }}
      >
        <header className="collab-calendar-move-head">
          <span className="collab-calendar-move-icon">
            <CalendarDays size={19} aria-hidden="true" />
          </span>
          <div>
            <h2 id={id + "-title"}>
              {row.period ? "Reagendar item" : "Definir data"}
            </h2>
            <p id={id + "-item"}>{row.name || "Item sem nome"}</p>
          </div>
          <button
            type="button"
            className="collab-calendar-move-close"
            aria-label="Fechar"
            onClick={close}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <label htmlFor={id + "-date"} className="collab-calendar-move-date">
          Data de início
          <input
            ref={input}
            id={id + "-date"}
            type="date"
            min="1000-01-01"
            max="9999-12-31"
            required
            value={date}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? id + "-error" : id + "-preview"}
            onChange={(event) => {
              setDate(event.currentTarget.value);
              setBadInput(event.currentTarget.validity.badInput);
            }}
          />
        </label>
        <div
          id={id + "-preview"}
          className="collab-calendar-move-preview"
          aria-live="polite"
          aria-atomic="true"
        >
          <span>{dates?.length === 2 ? "Novo intervalo" : "Nova data"}</span>
          {dates ? (
            <strong>
              <time dateTime={dates[0]}>
                {format.format(new Date(dates[0]))}
              </time>
              {dates[1] && (
                <>
                  {" "}
                  –{" "}
                  <time dateTime={dates[1]}>
                    {format.format(new Date(dates[1]))}
                  </time>
                </>
              )}
            </strong>
          ) : (
            <span>Selecione a data de início.</span>
          )}
        </div>
        {invalid && (
          <p
            className="collab-calendar-move-error"
            id={id + "-error"}
            role="alert"
          >
            {error}
          </p>
        )}
        <footer className="collab-calendar-move-actions">
          {row.period && (
            <button
              type="button"
              className="collab-calendar-move-remove"
              onClick={() => apply(undefined)}
            >
              Remover data
            </button>
          )}
          <button type="button" onClick={close}>
            Cancelar
          </button>
          <button type="submit" className="co-primary">
            Confirmar
          </button>
        </footer>
      </form>
    </dialog>
  );
}
