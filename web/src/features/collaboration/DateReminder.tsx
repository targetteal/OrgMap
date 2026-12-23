import { Bell, BellOff, Check, ChevronDown } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import {
  leadChoices,
  reminderStart,
  reminderTime,
  type ReminderState,
} from "../../../../packages/contracts/date-reminder";
import { validDateProperty } from "../../../../packages/contracts/collection-period";
import { AutomationOrigin } from "./ButtonAutomations";
import { useRelations } from "./CollectionRelations";
import { RecordContext } from "./RecordContext";
import { service } from "./model";
import "./date-reminder.css";

const labels = [
  "Na hora",
  "15 min antes",
  "1 h antes",
  "1 dia antes",
  "2 dias antes",
  "1 semana antes",
];
type Props = {
  fieldId: string;
  rowId: string;
  value: string;
  changed: boolean;
};
type Response = { reminder: ReminderState; disabled?: boolean };
export function DateReminder({ fieldId, rowId, value, changed }: Props) {
  const record = useContext(RecordContext);
  const room =
    useContext(AutomationOrigin) ??
    (record && !record.path ? record.roomId : "");
  const { id } = useRelations();
  const active = !!record && !!room && !!id && validDateProperty(value);
  const path =
    "/rooms/" +
    room +
    "/collections/" +
    id +
    "/rows/" +
    rowId +
    "/date-reminders/" +
    fieldId;
  const [result, set] = useState<Response>();
  const [error, report] = useState("");
  const [saving, busy] = useState(false);
  const [expanded, show] = useState(false);
  const [retry, reload] = useState(0);
  const [unsupported, hide] = useState(false);
  useEffect(() => {
    if (!active || !record) return;
    set(undefined);
    report("");
    hide(false);
    const controller = new AbortController();
    service(record.context)
      .get<Response>(path, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) set(next);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        if (e?.code === "RESOURCE_NOT_FOUND" || e?.status === 404) hide(true);
        else report("Não foi possível consultar o lembrete.");
      });
    return () => controller.abort();
  }, [
    active,
    path,
    value,
    retry,
    record?.context.organizationId,
    record?.context.bootstrap.authorizationRevision,
  ]);
  if (!record || !room || !id || unsupported) return null;
  if (changed)
    return (
      <small className="cdr-hint">
        {result?.reminder
          ? "A mudança de data invalida o lembrete. Agende outro depois de aplicar."
          : "Aplique a data antes de agendar um lembrete."}
      </small>
    );
  if (!active) return null;
  const date = new Date(reminderStart(value));
  const startsAt = date.toISOString();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const options = leadChoices.flatMap((minutes, i) => {
    const instant = reminderTime(value, { minutes, startsAt, timeZone });
    return instant ? [{ minutes, title: labels[i] }] : [];
  });
  const current = result?.reminder;
  if (!options.length && !current) return null;
  async function schedule(minutes: number | null) {
    if (!record || saving) return;
    report("");
    busy(true);
    try {
      const next = await service(record.context).post<Response>(
        path,
        { value, minutes, startsAt, timeZone },
        crypto.randomUUID(),
      );
      if (next.disabled)
        report("Ative Lembrete da base nas preferências de notificações.");
      else {
        set(next);
        show(false);
      }
    } catch (e) {
      report(
        (e as { code?: string })?.code === "VERSION_CONFLICT"
          ? "A data mudou. Reabra o calendário."
          : "Não foi possível atualizar o lembrete. Tente novamente.",
      );
    } finally {
      busy(false);
    }
  }
  return (
    <span className="cdr">
      <button
        type="button"
        disabled={saving || !result}
        aria-expanded={expanded}
        onClick={() => show(!expanded)}
      >
        <Bell size={14} />
        <span>
          {saving
            ? "Salvando…"
            : current
              ? "Lembrete · " +
                new Date(current.availableAt).toLocaleString("pt-BR", {
                  dateStyle: "short",
                  timeStyle: "short",
                })
              : "Lembrar só a mim"}
        </span>
        <ChevronDown size={13} />
      </button>
      {expanded && (
        <span className="cdr-choices">
          <small>
            No OrgMap · {timeZone.replaceAll("_", " ")}
            {value.includes("T") ? "" : " · início às 9h"}
          </small>
          {options.map(({ minutes, title }) => (
            <button
              type="button"
              key={minutes}
              disabled={saving}
              aria-pressed={current?.minutes === minutes}
              onClick={() => void schedule(minutes)}
            >
              {title}
              {current?.minutes === minutes && <Check size={13} />}
            </button>
          ))}
          {current && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void schedule(null)}
            >
              <BellOff size={14} />
              Remover lembrete
            </button>
          )}
        </span>
      )}
      {error && (
        <small role="alert">
          {error}{" "}
          {!result && (
            <button type="button" onClick={() => reload((n) => n + 1)}>
              Tentar de novo
            </button>
          )}
        </small>
      )}
      <span className="cdr-announce" role="status">
        {current ? "Lembrete agendado" : ""}
      </span>
    </span>
  );
}
