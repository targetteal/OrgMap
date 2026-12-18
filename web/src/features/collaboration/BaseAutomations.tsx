import { usePageAutomationLaunch } from "./PageAutomationLaunch";
import { AutomationEditor } from "./AutomationEditor";
import {
  events,
  conditions,
  payloadLabels,
  groups,
  type Rule,
  type Group,
} from "./automationModel";
import type { Doc, Map as PropertyMap } from "yjs";
import { pagePropertiesRoot } from "../../../../packages/contracts/page-properties";
import { statuses as recordStatuses } from "../../../../packages/content/collection-data";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Webhook,
  Pencil,
  CirclePause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { usePageCollections } from "./CollectionRelations";
import { service } from "./model";
import {
  destinationPath,
  WebhookSettings,
  type Destination,
} from "./WebhookSettings";
import "./BaseAutomations.css";

const openers = new WeakMap<Doc, (id: string) => void>();
export function openDatabaseAutomations(doc: Doc, id: string) {
  openers.get(doc)?.(id);
}
const statuses: Record<string, string> = {
  recorded: "Registrado",
  unavailable: "Destino indisponível",
  pending: "Na fila",
  sending: "Enviando",
  delivered: "Entregue",
  failed: "Falhou",
  revoked: "Revogado",
  outcome_unknown: "Entrega incerta",
};
type Result = {
  rules: Rule[];
  destinations: { id: string; label: string }[];
  runs: {
    id: string;
    groupId: string;
    ruleId: string;
    destinationId: string | null;
    occurredAt: string;
    event: Rule["event"];
    status: string;
  }[];
};
type Props = {
  c: FeatureContext;
  doc: Doc;
  roomId: string;
  title: string;
  register: (show: () => void) => void;
};
export function BaseAutomations({ c, doc, roomId, title, register }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const launch = usePageAutomationLaunch();
  const [target, setTarget] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function show(id = "") {
      setTarget(id);
      ref.current?.showPopover();
      setOpen(true);
    }
    register(show);
    openers.set(doc, show);
    return () => {
      openers.delete(doc);
    };
  }, [doc, register]);
  useEffect(() => {
    if (launch.roomId !== roomId) return;
    openers.get(doc)?.("");
    launch.request();
  }, [launch, roomId, doc]);
  return (
    <div
      ref={ref}
      className="ba-panel"
      popover="auto"
      role="dialog"
      aria-label="Automações da Base"
      onToggle={(e) => setOpen(e.newState === "open")}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {open && (
        <Rules
          key={target}
          c={c}
          doc={doc}
          roomId={roomId}
          title={title}
          initial={target}
          close={() => ref.current?.hidePopover()}
        />
      )}
    </div>
  );
}
function Rules({
  c,
  doc,
  roomId,
  title,
  initial,
  close,
}: Omit<Props, "register"> & { initial: string; close: () => void }) {
  const collections = usePageCollections(doc);
  const [data, setData] = useState<Result>();
  const [hooks, setHooks] = useState<Destination[]>([]);
  const [tab, go] = useState<"rules" | "webhooks" | "create" | "runs">("rules");
  const [newHook, startHook] = useState(false);
  const [editing, edit] = useState<Group>();
  const [busy, setBusy] = useState(false),
    [error, report] = useState("");
  const [remove, confirm] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const api = service(c);
  const latest = useRef(0);
  const submission = useRef<{ body: string; key: string } | null>(null);
  async function load(signal?: AbortSignal) {
    const n = ++latest.current;
    report("");
    try {
      const [next, list] = await Promise.all([
        api.get<Result>("/automations", signal),
        api.get<{ destinations: Destination[] }>(destinationPath, signal),
      ]);
      if (n === latest.current) {
        setData(next);
        setHooks(list.destinations);
      }
    } catch {
      if (!signal?.aborted && n === latest.current)
        report(
          "Não foi possível atualizar as automações. Confira seu acesso e tente novamente.",
        );
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [roomId, c.organizationId]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest(".ba-panel")?.scrollTo(0, 0);
    confirm("");
  }, [tab]);
  async function save(body: unknown) {
    if (busy) return;
    setBusy(true);
    report("");
    try {
      const serialized = JSON.stringify(body);
      if (submission.current?.body !== serialized)
        submission.current = { body: serialized, key: crypto.randomUUID() };
      await api.post("/automations", body, submission.current.key);
      submission.current = null;
      go("rules");
      confirm("");
      await load();
    } catch {
      report(
        "Alteração não confirmada. Confira se a página e os destinos continuam disponíveis.",
      );
    } finally {
      setBusy(false);
    }
  }
  const visible = groups(
    data?.rules.filter(
      (r) => r.scope === "organization" || r.roomId === roomId,
    ) ?? [],
  );
  const runs = data?.runs.filter((run) =>
    visible.has(run.groupId ?? run.ruleId),
  );
  const label = (rule: Rule) =>
    rule.scope === "organization"
      ? "Toda a organização"
      : rule.scope === "page"
        ? title
        : collections.get(rule.targetId ?? "")?.title ||
          "Base de dados sem título";
  function propertyLabel(rule: Rule, id: string) {
    const builtin = payloadLabels[id];
    if (builtin) return builtin;
    if (rule.scope === "database")
      return collections
        .get(rule.targetId ?? "")
        ?.fields.find((field) => field.id === id)?.label;
    if (rule.scope === "page") {
      const label = doc
        .getMap<PropertyMap<string>>(pagePropertiesRoot)
        .get(id)
        ?.get?.("label");
      if (typeof label === "string") return label;
    }
  }
  function describeTriggers(rule: Group) {
    return rule.triggers
      .map((event) => {
        const trigger = rule.propertyTrigger;
        if (event !== "property.changed" || !trigger) return events[event];
        const name =
          propertyLabel(rule, trigger.propertyId) ?? "Propriedade indisponível";
        if (trigger.mode === "changed") return name + " mudou";
        if (trigger.value === null) return name + " foi limpa";
        if (trigger.kind === "status") {
          const option = recordStatuses.find((item) => item.id === trigger.value);
          if (option) return name + " → " + option.label;
        }
        if (["relation", "member", "page"].includes(trigger.kind))
          return name + " mudou para a referência escolhida";
        const value =
          typeof trigger.value === "boolean"
            ? trigger.value
              ? "Sim"
              : "Não"
            : String(trigger.value);
        return (
          name + " → " + (value.length > 50 ? value.slice(0, 49) + "…" : value)
        );
      })
      .join(" ou ");
  }
  const active = hooks.filter((h) => h.state === "active");
  const add = (d: Destination) =>
    setHooks((old) => [d, ...old.filter((i) => i.id !== d.id)]);
  const back = () => {
    report("");
    go("rules");
  };
  return (
    <>
      <header>
        {tab === "create" ? (
          <button aria-label="Voltar às regras" onClick={back}>
            <ArrowLeft />
          </button>
        ) : (
          <Zap />
        )}
        <h2 tabIndex={-1} ref={heading}>
          {tab === "create"
            ? editing
              ? "Editar automação"
              : "Nova automação"
            : "Automações"}
        </h2>
        {tab !== "create" && (
          <button
            disabled={busy}
            title="Atualizar"
            aria-label="Atualizar automações"
            onClick={() => void load()}
          >
            <RefreshCw />
          </button>
        )}
        <button aria-label="Fechar automações" onClick={close}>
          <X />
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Carregando regras…</p>}
      {data && tab !== "create" && (
        <nav aria-label="Automações">
          <button aria-pressed={tab === "rules"} onClick={back}>
            Regras
          </button>
          <button
            aria-pressed={tab === "webhooks"}
            onClick={() => go("webhooks")}
          >
            Webhooks
          </button>
          <button
            aria-pressed={tab === "runs"}
            onClick={() => {
              go("runs");
              void load();
            }}
          >
            Histórico
          </button>
        </nav>
      )}
      {data && tab === "webhooks" && (
        <WebhookSettings c={c} items={hooks} refresh={load} add={add} />
      )}
      {data && tab === "rules" && (
        <>
          {!visible.size && (
            <div className="ba-empty">
              <strong>
                {initial
                  ? collections.get(initial)?.title || "Base de dados"
                  : title}
              </strong>
              <p>
                Escolha o que deve acontecer quando alguém editar uma página ou
                um registro.
              </p>
            </div>
          )}
          {[...visible].map(([key, r]) => (
            <article key={key}>
              <div>
                <strong>
                  {r.name || describeTriggers(r)}
                  {r.state === "paused" ? " · Pausada" : ""}
                </strong>
                <small>
                  {r.name && <>{describeTriggers(r)} · </>}
                  {label(r)} ·{" "}
                  {r.ownerId === c.bootstrap.membership.id
                    ? conditions[r.condition]
                    : r.condition === "self"
                      ? "Só o criador da regra"
                      : r.condition === "others"
                        ? "Exceto o criador"
                        : "Qualquer pessoa"}
                </small>
                {!!r.propertyConditions?.length && (
                  <small>
                    {r.propertyConditions.length === 1
                      ? "Condição em "
                      : "Condições em "}
                    {[
                      ...new Set(
                        r.propertyConditions.map(
                          (field) =>
                            propertyLabel(r, field.propertyId) ??
                            "propriedade indisponível",
                        ),
                      ),
                    ].join(", ")}
                  </small>
                )}
                <small>
                  {r.actions
                    .map((id) =>
                      id
                        ? active.find((d) => d.id === id)?.label ||
                          "Destino indisponível"
                        : "Registrar no histórico",
                    )
                    .join(" · ")}
                </small>
                {r.payloadFields.length > 0 && (
                  <small className="ba-summary">
                    Envia{" "}
                    {r.payloadFields
                      .map(
                        (id) =>
                          propertyLabel(r, id) ?? "propriedade indisponível",
                      )
                      .join(", ")}
                  </small>
                )}
              </div>
              {remove === r.id ? (
                <>
                  <button onClick={() => confirm("")}>Cancelar</button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void save({ action: "remove", ruleId: r.id })
                    }
                  >
                    Excluir
                  </button>
                </>
              ) : (
                <>
                  <button
                    disabled={busy}
                    title="Editar"
                    aria-label="Editar regra"
                    onClick={() => {
                      startHook(false);
                      edit(r);
                      go("create");
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    disabled={busy}
                    aria-label={
                      r.state === "active" ? "Pausar regra" : "Retomar regra"
                    }
                    title={r.state === "active" ? "Pausar" : "Retomar"}
                    onClick={() =>
                      void save({
                        action: r.state === "active" ? "pause" : "resume",
                        ruleId: r.id,
                      })
                    }
                  >
                    {r.state === "active" ? <CirclePause /> : <Play />}
                  </button>
                  <button
                    aria-label="Excluir regra"
                    title="Excluir"
                    disabled={busy}
                    onClick={() => confirm(r.id)}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </article>
          ))}
          <button
            className="ba-primary"
            onClick={() => {
              startHook(false);
              edit(undefined);
              go("create");
            }}
            disabled={busy}
          >
            <Plus />
            Nova automação
          </button>
          <button
            type="button"
            className="ba-direct"
            disabled={busy}
            onClick={() => {
              edit(undefined);
              startHook(true);
              go("create");
            }}
          >
            <Webhook />
            {initial
              ? "Criar webhook da base de dados"
              : "Criar webhook da página"}
          </button>
        </>
      )}
      {data && tab === "runs" && (
        <>
          {!runs?.length && (
            <p>Quando uma regra for acionada, o resultado aparecerá aqui.</p>
          )}
          {runs?.map((run) => {
            const group = visible.get(run.groupId ?? run.ruleId)!;
            return (
              <article key={run.id}>
                <div>
                  <strong>{group.name || label(group)}</strong>
                  <small>
                    {run.destinationId
                      ? hooks.find((h) => h.id === run.destinationId)?.label ||
                        "Webhook"
                      : "Histórico"}{" "}
                    · {events[run.event]} ·{" "}
                    {new Date(run.occurredAt).toLocaleString("pt-BR")}
                  </small>
                </div>
                <span>{statuses[run.status] ?? "Sem confirmação"}</span>
              </article>
            );
          })}
        </>
      )}
      {data && tab === "create" && (
        <AutomationEditor
          newHook={newHook}
          editing={editing}
          c={c}
          roomId={roomId}
          title={title}
          initial={initial}
          busy={busy}
          save={save}
          active={active}
          add={add}
          collections={collections}
        />
      )}
    </>
  );
}
