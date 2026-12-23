import {
  MousePointer2,
  ChevronDown,
  Check,
  Send,
  Play,
  Plus,
  Star,
  Calendar,
  Zap,
  ArrowDown,
  ArrowUp,
  Trash2,
} from "lucide-react";
import { useLibraryCollections } from "./RelationLibrary";
import { ExpressionEditor } from "./ExpressionEditor";
import { statusChoices } from "./CollectionData";
import { PropertyScope } from "./PropertyScope";

import { createContext, useContext, useEffect, useState } from "react";
import { useRelations } from "./CollectionRelations";
import { RecordContext } from "./RecordContext";
import { service } from "./model";
import {
  validSpec,
  type ButtonSpec,
  type ButtonStep,
} from "../../../../packages/contracts/collection-property";

export const AutomationOrigin = createContext<string | undefined>(undefined);
export const buttonActions = {
  sequence: "Sequência de ações",
  open: "Abrir item",
  todo: "Mover para A fazer",
  doing: "Mover para Em andamento",
  done: "Marcar como concluído",
  automation: "Executar automação da base",
} satisfies Record<ButtonSpec["action"], string>;

export function buttonAutomationPath(room: string, collection: string) {
  return (
    "/rooms/" + room + "/collections/" + collection + "/button-automations"
  );
}

export function ButtonAutomationChoices({
  value,
  select,
}: {
  value: string;
  select: (id: string) => void;
}) {
  const [expanded, expand] = useState(false);
  const { id } = useRelations();
  const record = useContext(RecordContext);
  const room =
    useContext(AutomationOrigin) ??
    (record && !record.path ? record.roomId : "");
  const path = room ? buttonAutomationPath(room, id) : "";
  const [result, setResult] = useState<{
    path: string;
    items?: { id: string; label: string }[];
  }>();
  useEffect(() => {
    if (!record || !path) return;
    const controller = new AbortController();
    service(record.context)
      .get<{ items: { id: string; label: string }[] }>(path, controller.signal)
      .then(({ items }) => {
        if (!controller.signal.aborted) setResult({ path, items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ path });
      });
    return () => controller.abort();
  }, [
    path,
    record?.context.organizationId,
    record?.context.bootstrap.authorizationRevision,
  ]);
  const current = result?.path === path ? result : undefined;
  const items = current?.items ?? [];
  return (
    <div className="prop-actions">
      <small>Automação</small>
      <button
        type="button"
        disabled={!items.length}
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        {items.find((item) => item.id === value)?.label ??
          (value ? "Automação indisponível" : "Escolha a automação")}{" "}
        <ChevronDown size={14} aria-hidden />
      </button>
      {expanded &&
        items.map((item) => (
          <button
            type="button"
            key={item.id}
            data-popover-option
            aria-pressed={item.id === value}
            onClick={() => {
              select(item.id);
              expand(false);
            }}
          >
            {item.label}
            {item.id === value ? " ✓" : ""}
          </button>
        ))}
      <small>
        {!path
          ? "Disponível em bases de páginas compartilhadas."
          : !current
            ? "Carregando automações…"
            : !current.items
              ? "Automações indisponíveis nesta base."
              : !items.length
                ? "Crie uma automação ativa com o gatilho Botão clicado."
                : ""}
      </small>
    </div>
  );
}

export const buttonIcons = {
  pointer: MousePointer2,
  check: Check,
  send: Send,
  play: Play,
  plus: Plus,
  star: Star,
  calendar: Calendar,
  bolt: Zap,
};
const iconTitles = {
  pointer: "Ponteiro",
  check: "Concluir",
  send: "Enviar",
  play: "Executar",
  plus: "Adicionar",
  star: "Estrela",
  calendar: "Calendário",
  bolt: "Raio",
};
export const stepNames = {
  set: "Editar propriedade",
  variable: "Definir variável",
  create: "Criar item em uma base",
  notify: "Notificar pessoa",
  automation: "Executar automação",
  open: "Abrir item",
} satisfies Record<ButtonStep["action"], string>;
function Picker({
  value,
  items,
  label,
  onPick,
}: {
  value: string;
  items: Record<string, string>;
  label: string;
  onPick: (value: string) => void;
}) {
  const [open, toggle] = useState(false);
  const selected = Object.hasOwn(items, value) ? items[value] : "";
  return (
    <div
      className="step-picker"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          toggle(false);
          e.currentTarget.querySelector("button")?.focus();
        }
      }}
    >
      <button
        type="button"
        aria-label={label + " · " + (selected || "Escolher")}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {selected || label} <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div className="expr-suggestions">
          {Object.entries(items).map(([key, title]) => (
            <button
              type="button"
              key={key}
              data-popover-option
              aria-pressed={key === value}
              onClick={() => {
                onPick(key);
                toggle(false);
              }}
            >
              {title}
              {key === value && <Check size={13} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function ButtonActionSettings({
  spec,
  change,
  creating = false,
}: {
  spec: ButtonSpec;
  change: (spec: ButtonSpec) => void;
  creating?: boolean;
}) {
  const record = useContext(RecordContext);
  const { collections, id } = useRelations();
  const fields =
    useContext(PropertyScope)?.fields ?? collections.get(id)?.fields ?? [];
  const [draft, edit] = useState<ButtonSpec>();
  const [revision, reset] = useState(0);
  const [custom, customize] = useState<number>();
  const current = draft ?? spec;
  const steps = current.action === "sequence" ? current.steps : [];
  const directory = useLibraryCollections(
    collections,
    steps.some((step) => step.action === "create"),
  );
  const targets = new Map([...directory, ...collections]);
  const set = (next: ButtonSpec) => (creating ? change(next) : edit(next));
  const visual = {
    ...(current.caption ? { caption: current.caption } : {}),
    ...(current.icon ? { icon: current.icon } : {}),
  };
  const sequence = (steps: ButtonStep[]) =>
    set({ kind: "button", action: "sequence", steps, ...visual });
  const patch = (i: number, step: ButtonStep) =>
    sequence(steps.map((s, j) => (i === j ? step : s)));
  const move = (i: number, j: number) => {
    customize(undefined);
    reset((n) => n + 1);
    const next = [...steps];
    next.splice(j, 0, ...next.splice(i, 1));
    sequence(next);
  };
  function initial(action: string, i: number): ButtonStep {
    switch (action) {
      case "open":
        return { action };
      case "variable":
        return { action, name: "$valor" + (i + 1), expression: "[name]" };
      case "automation":
        return { action, automationId: "" };
      case "notify":
        return { action, memberId: "" };
      case "create":
        return { action, collectionId: id, expression: "[name]" };
      default:
        return { action: "set", fieldId: "status", expression: '"Concluído"' };
    }
  }
  function presets(fieldId: string) {
    const f = fields.find((f) => f.id === fieldId);
    const spec = f?.spec;
    if (fieldId === "status" || spec?.kind === "status")
      return Object.fromEntries(
        statusChoices(collections.get(id)?.statusOptions).map((s) => [
          JSON.stringify(s.label),
          s.label,
        ]),
      );
    if (fieldId === "period" || spec?.kind === "date")
      return {
        "today()": "Hoje",
        "dateAdd(today(), 1)": "Amanhã",
        "dateAdd(today(), 7)": "Em uma semana",
      };
    if (spec?.kind === "checkbox")
      return { true: "Marcar", false: "Desmarcar" };
    if (spec?.kind === "select" || spec?.kind === "multiSelect")
      return Object.fromEntries(
        spec.options.flatMap((name, i) =>
          f?.presentation?.hidden?.includes(i)
            ? []
            : [[JSON.stringify(name), name]],
        ),
      );
  }
  function showExpression(step: ButtonStep, i: number) {
    if (step.action !== "set" || custom === i) return true;
    const values = presets(step.fieldId);
    return !values || !Object.hasOwn(values, step.expression);
  }
  const writable = fields.filter(
    (f) =>
      !f.spec ||
      [
        "date",
        "status",
        "checkbox",
        "number",
        "email",
        "phone",
        "url",
        "select",
        "multiSelect",
      ].includes(f.spec.kind),
  );
  return (
    <div className="prop-actions button-steps">
      <small>Ação ao clicar</small>
      <Picker
        label="Ação"
        value={current.action}
        items={buttonActions}
        onPick={(value) => {
          const action = value as ButtonSpec["action"];
          if (action === current.action) return;
          if (action === "sequence") sequence([initial("set", 0)]);
          else if (action === "automation")
            set({ kind: "button", action, automationId: "", ...visual });
          else set({ kind: "button", action, ...visual });
        }}
      />
      {current.action === "automation" && (
        <ButtonAutomationChoices
          value={current.automationId}
          select={(automationId) => set({ ...current, automationId })}
        />
      )}
      {steps.map((step, i) => (
        <div
          className="button-step"
          key={revision + ":" + i + ":" + step.action}
        >
          <header>
            <small>Ação {i + 1}</small>
            <button
              type="button"
              aria-label="Mover ação para cima"
              disabled={!i}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              aria-label="Mover ação para baixo"
              disabled={i === steps.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              type="button"
              aria-label="Remover ação"
              disabled={steps.length === 1}
              onClick={() => {
                reset((n) => n + 1);
                sequence(steps.filter((_, j) => j !== i));
              }}
            >
              <Trash2 size={14} />
            </button>
          </header>
          <Picker
            label="Tipo da ação"
            value={step.action}
            items={stepNames}
            onPick={(v) => {
              if (step.action !== v) patch(i, initial(v, i));
            }}
          />
          {step.action === "automation" && (
            <ButtonAutomationChoices
              value={step.automationId}
              select={(automationId) => patch(i, { ...step, automationId })}
            />
          )}
          {step.action === "notify" && (
            <Picker
              label="Escolha a pessoa"
              value={step.memberId}
              items={Object.fromEntries(
                (record?.context.members ?? [])
                  .filter((m) => !m.status || m.status === "ACTIVE")
                  .map((m) => [m.id, m.displayName]),
              )}
              onPick={(memberId) => patch(i, { ...step, memberId })}
            />
          )}
          {step.action === "set" && (
            <Picker
              label="Propriedade"
              value={step.fieldId}
              items={{
                name: "Nome",
                status: "Status",
                period: "Período",
                ...Object.fromEntries(writable.map((f) => [f.id, f.label])),
              }}
              onPick={(fieldId) => {
                if (step.fieldId !== fieldId)
                  patch(i, { ...step, fieldId, expression: "" });
              }}
            />
          )}
          {step.action === "set" && presets(step.fieldId) && (
            <Picker
              label="Inserir valor"
              value={step.expression}
              items={presets(step.fieldId)!}
              onPick={(expression) => {
                customize(undefined);
                reset((n) => n + 1);
                patch(i, { ...step, expression });
              }}
            />
          )}
          {step.action === "variable" && (
            <input
              aria-label="Nome da variável"
              value={step.name}
              maxLength={33}
              onChange={(e) =>
                patch(i, {
                  ...step,
                  name: "$" + e.target.value.replace(/^[$]/, ""),
                })
              }
            />
          )}
          {step.action === "create" && (
            <Picker
              label="Base de destino"
              value={step.collectionId}
              items={Object.fromEntries(
                [...targets].map(([key, data]) => [
                  key,
                  data.title || "Base sem nome",
                ]),
              )}
              onPick={(collectionId) => patch(i, { ...step, collectionId })}
            />
          )}
          {!showExpression(step, i) && (
            <button type="button" onClick={() => customize(i)}>
              Usar expressão…
            </button>
          )}
          {"expression" in step && showExpression(step, i) && (
            <>
              <small>
                {step.action === "create" ? "Nome do novo item" : "Valor"} · Use
                aspas para texto
              </small>
              <ExpressionEditor
                key={step.action === "set" ? step.fieldId : i}
                source={step.expression}
                fields={fields.filter(
                  (f) =>
                    !["person", "relation", "lookup", "rollup"].includes(
                      f.spec?.kind ?? "",
                    ),
                )}
                variables={steps
                  .slice(0, i)
                  .flatMap((s) => (s.action === "variable" ? [s.name] : []))}
                label={"Valor da ação " + (i + 1)}
                placeholder={'"Pronto" ou [Nome]'}
                change={(expression) => patch(i, { ...step, expression })}
              />
            </>
          )}
        </div>
      ))}
      {!!steps.length && steps.length < 12 && (
        <button
          type="button"
          onClick={() => {
            const next = [...steps];
            next.splice(
              steps.length - Number(steps.at(-1)?.action === "open"),
              0,
              initial("set", steps.length),
            );
            sequence(next);
          }}
        >
          <Plus size={14} />
          Adicionar ação
        </button>
      )}
      <small>Aparência do botão</small>
      <input
        aria-label="Texto do botão"
        placeholder="Usar nome da propriedade"
        maxLength={48}
        value={current.caption ?? ""}
        onChange={(e) => {
          const { caption, ...other } = current;
          set(e.target.value ? { ...other, caption: e.target.value } : other);
        }}
      />
      <div className="button-icons">
        {Object.entries(buttonIcons).map(([key, Icon]) => {
          const icon = key as keyof typeof buttonIcons;
          return (
            <button
              type="button"
              key={icon}
              title={iconTitles[icon]}
              aria-label={iconTitles[icon]}
              aria-pressed={icon === (current.icon ?? "pointer")}
              onClick={() => set({ ...current, icon })}
            >
              <Icon size={15} />
            </button>
          );
        })}
      </div>
      {!validSpec(current) && (
        <small role="alert">
          {steps.some((s, i) => s.action === "open" && i !== steps.length - 1)
            ? "Abrir item deve ser a última ação."
            : "Confira as escolhas, os valores e os nomes das variáveis."}
        </small>
      )}
      {draft && (
        <button
          className="step-done"
          type="button"
          disabled={!validSpec(current)}
          onClick={() => {
            change(current);
            edit(undefined);
          }}
        >
          Salvar botão
        </button>
      )}
    </div>
  );
}
