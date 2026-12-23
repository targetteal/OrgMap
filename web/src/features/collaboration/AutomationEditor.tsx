import { LayoutChoice } from "./LayoutChoice";
import { useRef, useState } from "react";
import {
  Database,
  FileText,
  Globe,
  History,
  Plus,
  UserRound,
  Webhook,
  X,
  Zap,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { usePageCollections } from "./CollectionRelations";
import {
  automationPropertyOperators,
  isAutomationRuleProperty,
  supportsAutomationPropertyChangedTo,
} from "../../../../packages/contracts/base-automation";
import { AutomationPicker } from "./AutomationPicker";
import { AutomationPayload, useAutomationCatalog } from "./AutomationPayload";
import {
  needsValue,
  PropertyConditions,
  PropertyTrigger,
  validValue,
  type ConditionDraft,
  type TriggerDraft,
} from "./AutomationPredicates";
import { NewWebhook, WebhookTest, type Destination } from "./WebhookSettings";
import { events, conditions, type Rule, type Group } from "./automationModel";
type EditorProps = {
  newHook: boolean;
  editing?: Group;
  c: FeatureContext;
  roomId: string;
  title: string;
  initial: string;
  busy: boolean;
  save: (body: unknown) => Promise<void>;
  active: Destination[];
  add: (item: Destination) => void;
  collections: ReturnType<typeof usePageCollections>;
};
export function AutomationEditor({
  newHook,
  editing,
  c,
  roomId,
  title,
  initial,
  busy,
  save,
  active,
  add,
  collections,
}: EditorProps) {
  const [name, rename] = useState(editing?.name ?? "");
  const [scope, select] = useState<Rule["scope"]>(
    editing?.scope ?? (initial ? "database" : "page"),
  );
  const [db, setDb] = useState(
    editing?.scope === "database"
      ? editing.targetId!
      : initial || [...collections.keys()][0],
  );
  const [triggers, when] = useState<Rule["event"][]>(
    editing?.triggers ?? [initial ? "record.created" : "page.updated"],
  );
  const [condition, by] = useState<Rule["condition"]>(
    editing?.condition ?? "any",
  );
  const [actions, setActions] = useState<(string | null)[]>(
    editing?.actions ?? [newHook ? "" : null],
  );
  const [creating, create] = useState<number | undefined>(
    newHook && !active.length ? 0 : undefined,
  );
  const [fields, chooseFields] = useState(editing?.payloadFields ?? []);
  const [confirmFields, setConfirmFields] = useState(false);
  const [trigger, setTrigger] = useState<TriggerDraft>(
    editing?.propertyTrigger ?? { propertyId: "", mode: "changed" },
  );
  const [predicates, setPredicates] = useState<ConditionDraft[]>(() =>
    (editing?.propertyConditions ?? []).map((item, rowId) => ({
      ...item,
      rowId,
    })),
  );
  const nextRow = useRef(predicates.length);
  const target = {
    scope,
    pageId: scope === "organization" ? undefined : roomId,
    databaseId: scope === "database" ? db : undefined,
  };
  const { catalog, failed, retry } = useAutomationCatalog(c, target);
  const properties = catalog?.properties.filter(isAutomationRuleProperty) ?? [];
  const hasWebhook = actions.some((id) => id !== null);
  const choices = (Object.keys(events) as Rule["event"][]).filter((event) => {
    if (event === "button.clicked") return scope === "database";
    if (event === "property.changed")
      return (
        scope !== "organization" &&
        (properties.length > 0 || triggers.includes(event))
      );
    return scope !== "database" || event !== "page.updated";
  });
  const unused =
    triggers.length < 4 && choices.find((event) => !triggers.includes(event));
  const hasPropertyTrigger = triggers.includes("property.changed");
  function resetProperties() {
    chooseFields([]);
    setTrigger({ propertyId: "", mode: "changed" });
    setPredicates([]);
  }
  function pick(i: number, id: string | null) {
    if (id && editing && !editing.actions.includes(id) && fields.length) {
      chooseFields([]);
      setConfirmFields(true);
    }
    setActions((old) => old.map((v, index) => (i === index ? id : v)));
  }
  function changeScope(next: Rule["scope"]) {
    if (next === scope) return;
    resetProperties();
    select(next);
    const valid = triggers.filter(
      (event) =>
        event !== "property.changed" &&
        (event !== "button.clicked" || next === "database") &&
        (next !== "database" || event !== "page.updated"),
    );
    when(
      valid.length
        ? valid
        : [next === "database" ? "record.created" : "page.updated"],
    );
  }
  function validProperty(draft: TriggerDraft | ConditionDraft) {
    const property = properties.find(
      (item) => item.id === draft.propertyId && item.kind === draft.kind,
    );
    if (!property) return false;
    if ("mode" in draft)
      return (
        draft.mode === "changed" ||
        (supportsAutomationPropertyChangedTo(property.kind) &&
          validValue(property, draft.value))
      );
    const operators: readonly string[] =
      automationPropertyOperators[property.kind];
    return (
      operators.includes(draft.operator) &&
      (!needsValue(draft.operator) ||
        (draft.value !== null && validValue(property, draft.value)))
    );
  }
  const valid =
    actions.every((id) => id === null || active.some((d) => d.id === id)) &&
    new Set(actions).size === actions.length &&
    (!hasPropertyTrigger || validProperty(trigger)) &&
    predicates.every(validProperty) &&
    (scope !== "database" || collections.has(db));
  const changed =
    scope !== editing?.scope ||
    (scope === "database" && db !== editing?.targetId);
  const payloadFields = !hasWebhook ? [] : fields;
  const keepFields =
    !!editing &&
    !changed &&
    hasWebhook &&
    actions.length === editing.actions.length &&
    actions.every((id) => editing.actions.includes(id)) &&
    fields.length === editing.payloadFields.length &&
    fields.every((field) => editing.payloadFields.includes(field));
  const unavailableFields =
    (catalog &&
      payloadFields.some(
        (id) =>
          !catalog.properties.some(
            (item) =>
              item.id === id &&
              (item.source !== "record" ||
                triggers.some((event) => event !== "record.deleted")),
          ),
      )) ??
    false;
  const canSave =
    !busy &&
    creating === undefined &&
    valid &&
    (!unavailableFields || keepFields) &&
    (!payloadFields.length || !!catalog || keepFields);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        void save({
          action: editing ? "edit" : "create",
          ruleId: editing?.id,
          name,
          events: triggers,
          destinations: actions,
          payloadFields: keepFields ? undefined : payloadFields,
          rule: {
            scope,
            roomId: scope === "organization" ? null : roomId,
            targetId:
              scope === "database" ? db : scope === "page" ? roomId : null,
            event: triggers[0],
            condition,
            propertyTrigger: hasPropertyTrigger ? trigger : undefined,
            propertyConditions: predicates.length
              ? predicates.map(({ rowId, ...item }) => item)
              : undefined,
            action: actions[0] ? "webhook" : "history",
            destinationId: actions[0],
          },
        });
      }}
    >
      <input
        className="ba-name"
        aria-label="Nome da automação"
        placeholder="Nome da automação"
        value={name}
        maxLength={100}
        onChange={(e) => rename(e.target.value)}
      />
      <div className="ba-line">
        {scope === "database" ? (
          <Database />
        ) : scope === "organization" ? (
          <Globe />
        ) : (
          <FileText />
        )}
        <LayoutChoice
          label="Onde"
          selected={scope}
          options={[
            ["page", "Esta página · " + title],
            ["database", "Base de dados"],
            ["organization", "Toda a organização"],
          ]}
          disabledKeys={collections.size ? [] : ["database"]}
          onChange={(value) => changeScope(value as Rule["scope"])}
        />
        {scope === "database" && (
          <LayoutChoice
            label="Base de dados"
            selected={db}
            options={[...collections].map(([id, d], i) => [
              id,
              d.title || "Sem título " + (i + 1),
            ])}
            onChange={(value) => {
              resetProperties();
              if (hasPropertyTrigger) {
                const other = triggers.filter(
                  (event) => event !== "property.changed",
                );
                when(other.length ? other : ["record.created"]);
              }
              setDb(value);
            }}
          />
        )}
      </div>
      <section>
        <strong>Quando</strong>
        {triggers.length > 1 && <small>Qualquer um destes eventos</small>}
        {triggers.map((event, i) => (
          <div className="ba-trigger" key={event}>
            <div className="ba-line">
              <Zap />
              <LayoutChoice
                label={"Quando " + (i + 1)}
                selected={event}
                options={choices.map((id) => [id, events[id]])}
                disabledKeys={triggers.filter((id) => id !== event)}
                onChange={(value) =>
                  when(
                    triggers.map((v, j) =>
                      j === i ? (value as Rule["event"]) : v,
                    ),
                  )
                }
              />
              {triggers.length > 1 && (
                <button
                  type="button"
                  aria-label="Remover gatilho"
                  onClick={() => when(triggers.filter((v) => v !== event))}
                >
                  <X />
                </button>
              )}
            </div>
            {event === "property.changed" && (
              <PropertyTrigger
                properties={properties}
                draft={trigger}
                set={setTrigger}
              />
            )}
          </div>
        ))}
        {unused && (
          <button
            type="button"
            className="ba-more"
            onClick={() => when([...triggers, unused])}
          >
            <Plus />
            Adicionar gatilho
          </button>
        )}
      </section>
      <section>
        <strong>Se</strong>
        <div className="ba-line">
          <UserRound />
          <LayoutChoice
            label="Quem fez a alteração"
            selected={condition}
            options={Object.entries(conditions)}
            onChange={(v) => by(v as Rule["condition"])}
          />
        </div>
        <PropertyConditions
          properties={properties}
          drafts={predicates}
          change={(draft) =>
            setPredicates((old) =>
              old.map((item) => (item.rowId === draft.rowId ? draft : item)),
            )
          }
          add={() => {
            const rowId = nextRow.current++;
            setPredicates((old) => [
              ...old,
              { rowId, propertyId: "", operator: "equals" },
            ]);
          }}
          remove={(rowId) =>
            setPredicates((old) => old.filter((item) => item.rowId !== rowId))
          }
        />
        {failed ? (
          <div className="ba-line">
            <small role="alert">
              Não foi possível carregar as propriedades.
            </small>
            <button type="button" className="ba-more" onClick={retry}>
              Tentar novamente
            </button>
          </div>
        ) : (
          !catalog && <small role="status">Carregando propriedades…</small>
        )}
      </section>
      <section>
        <strong>Fazer</strong>
        {actions.map((id, i) => {
          const hook = active.find((d) => d.id === id);
          return (
            <div key={i} className="ba-action">
              <div className="ba-line">
                {id === null ? <History /> : <Webhook />}
                <LayoutChoice
                  label={"Ação " + (i + 1)}
                  selected={id === null ? "history" : "webhook"}
                  disabled={creating !== undefined}
                  options={[
                    ["history", "Registrar no histórico"],
                    ["webhook", "Enviar webhook"],
                  ]}
                  disabledKeys={
                    id !== null && actions.includes(null) ? ["history"] : []
                  }
                  onChange={(v) => {
                    pick(i, v === "history" ? null : "");
                    if (v === "webhook" && !active.length) create(i);
                  }}
                />
                {actions.length > 1 && creating === undefined && (
                  <button
                    type="button"
                    aria-label="Remover ação"
                    onClick={() =>
                      setActions(actions.filter((_, j) => i !== j))
                    }
                  >
                    <X />
                  </button>
                )}
              </div>
              {id !== null && (
                <div className="ba-sub">
                  {creating === i ? (
                    <NewWebhook
                      c={c}
                      created={add}
                      done={(item) => {
                        if (item) pick(i, item.id);
                        create(undefined);
                      }}
                    />
                  ) : (
                    <>
                      {!!active.length && (
                        <AutomationPicker
                          label={"Destino " + (i + 1)}
                          placeholder="Escolher destino"
                          options={active.map((destination) => ({
                            id: destination.id,
                            label: destination.label,
                            disabled:
                              id !== destination.id &&
                              actions.includes(destination.id),
                          }))}
                          selected={id ? [id] : []}
                          select={(destinationId) => pick(i, destinationId)}
                        />
                      )}
                      {hook?.managed && <small>{hook.maskedUrl}</small>}
                      {id && !hook && (
                        <small role="alert">
                          Destino indisponível. Escolha outro.
                        </small>
                      )}
                      <div className="ba-target-tools">
                        {hook?.managed && (
                          <WebhookTest key={hook.id} c={c} destination={hook} />
                        )}
                        <button
                          type="button"
                          disabled={creating !== undefined}
                          className="ba-more"
                          onClick={() => create(i)}
                        >
                          <Plus />
                          Novo webhook
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {actions.length < 6 && creating === undefined && (
          <button
            type="button"
            className="ba-more"
            onClick={() => {
              setActions([...actions, ""]);
              if (!active.length) create(actions.length);
            }}
          >
            <Plus />
            Adicionar ação
          </button>
        )}
      </section>
      {hasWebhook && (
        <AutomationPayload
          key={[scope, target.pageId, target.databaseId].join("/")}
          c={c}
          target={target}
          catalog={catalog}
          triggers={triggers}
          fields={fields}
          setFields={chooseFields}
          destinations={actions.filter(Boolean).length}
          propertyId={hasPropertyTrigger ? trigger.propertyId : undefined}
          confirmFields={confirmFields}
          legacyPageText={editing?.payloadFields.includes("pageText") ?? false}
        />
      )}
      {unavailableFields && !keepFields && (
        <small role="alert">
          Remova as propriedades indisponíveis para salvar esta seleção.
        </small>
      )}
      <button className="ba-primary" disabled={!canSave}>
        {busy
          ? "Salvando…"
          : editing
            ? "Salvar alterações"
            : "Ativar automação"}
      </button>
    </form>
  );
}
