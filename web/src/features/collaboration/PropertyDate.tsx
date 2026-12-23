import { DateReminder } from "./DateReminder";
import { CalendarDays, Download } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { validDateProperty } from "../../../../packages/contracts/collection-period";
import { useLibraryPopover } from "./LibraryPopover";

export const CompactPropertyDate = createContext(false);

export function propertyDateLabel(value: string, format?: string) {
  if (!validDateProperty(value)) return "Definir data";
  return value
    .split("/")
    .map((part) => {
      const [date, time] = part.split("T");
      const text = new Date(date + "T00:00:00Z").toLocaleDateString("pt-BR", {
        timeZone: "UTC",
        dateStyle:
          format === "long" ? "long" : format === "short" ? "short" : "medium",
      });
      return text + (time ? " · " + time : "");
    })
    .join(" – ");
}

function calendarReminder(period: string, label: string) {
  const [from, to] = period.split("/");
  const local = (s: string) =>
    s.replace(/[-:]/g, "") + (s.includes("T") ? "00" : "T090000");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OrgMap//Bases//PT",
    "BEGIN:VEVENT",
    "UID:" + crypto.randomUUID() + "@orgmap",
    "DTSTAMP:" +
      new Date()
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d+Z$/, "Z"),
    "DTSTART:" + local(from),
    ...(to && to > from ? ["DTEND:" + local(to)] : []),
    "SUMMARY:" + label.replace(/[\\,;]/g, "\\$&").replace(/[\r\n]+/g, " "),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-PT15M",
    "DESCRIPTION:Lembrete do OrgMap",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }),
  );
  a.download = "lembrete.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function PropertyDate({
  value,
  rowId,
  fieldId,
  label,
  format,
  save,
}: {
  value: string;
  rowId?: string;
  fieldId?: string;
  label: string;
  format?: string;
  save: (next: string) => void;
}) {
  const p = useLibraryPopover("start");
  const compact = useContext(CompactPropertyDate);
  const [initial, begin] = useState(value);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [timed, time] = useState(false);
  const [range, interval] = useState(false);
  const period = start + (range ? "/" + end : "");
  const valid = validDateProperty(period) && initial === value;
  function apply() {
    if (valid) {
      save(period);
      p.close();
    }
  }
  return (
    <span className="db-date-anchor">
      <button
        type="button"
        ref={p.trigger}
        className="cg-dates"
        aria-label={label + " · " + propertyDateLabel(value, format)}
        aria-haspopup="dialog"
        aria-expanded={p.open}
        onClick={() => {
          const [a, b] = value.split("/");
          begin(value);
          time(a.includes("T"));
          setStart(a);
          interval(!!b);
          setEnd(b ?? "");
          p.toggle("input");
        }}
      >
        {compact ? (
          <span className="cg-short-date" title={propertyDateLabel(value, format)}>
            {propertyDateLabel(value, "short").split(" – ").map((part, i) => (
              <span key={i}>{i ? " – " : ""}{part.replace(" · ", " · ")}</span>
            ))}
          </span>
        ) : <><CalendarDays size={14} />{propertyDateLabel(value, format)}</>}
      </button>
      <div
        popover="auto"
        role="dialog"
        aria-label={label}
        ref={p.panel}
        id={p.id}
        className="library-popover prop-menu db-date"
        onToggle={p.sync}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") p.close();
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            apply();
          }
        }}
      >
        <label>
          Início
          <input
            type={timed ? "datetime-local" : "date"}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        {range && (
          <label>
            Fim
            <input
              type={timed ? "datetime-local" : "date"}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={range}
            onChange={(e) => {
              interval(e.target.checked);
              if (!end) setEnd(start);
            }}
          />
          Data final
        </label>
        <label>
          <input
            type="checkbox"
            checked={timed}
            onChange={(e) => {
              const update = (v: string) =>
                v.slice(0, 10) + (v && e.target.checked ? "T09:00" : "");
              setStart(update(start));
              setEnd(update(end));
              time(e.target.checked);
            }}
          />
          Incluir hora
        </label>
        {p.open && rowId && fieldId && (
          <DateReminder
            rowId={rowId}
            fieldId={fieldId}
            value={value}
            changed={period !== value}
          />
        )}
        {initial !== value ? (
          <small role="alert">A data mudou. Reabra o calendário.</small>
        ) : (
          start &&
          !valid && <small role="alert">Confira o início e o fim.</small>
        )}
        {valid && (
          <button className="db-reminder" type="button" onClick={() => calendarReminder(period, label)}>
            <Download size={15} aria-hidden /> Baixar lembrete (.ics) · 15 min antes{timed ? "" : " das 9h"}
          </button>
        )}
        <div className="db-footer">
          {value && (
            <button
              type="button"
              disabled={initial !== value}
              onClick={() => {
                save("");
                p.close();
              }}
            >
              Limpar data
            </button>
          )}
          <button type="button" className="db-apply" disabled={!valid} onClick={apply}>
            Aplicar
          </button>
        </div>
      </div>
    </span>
  );
}
