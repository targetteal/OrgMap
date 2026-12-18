import { Filter, Plus, X } from "lucide-react";
import {
  automationPropertyConditionLimit,
  automationPropertyOperators,
  supportsAutomationPropertyChangedTo,
  type AutomationPropertyComparisonValue,
  type AutomationPropertyOperator,
  type AutomationRuleProperty,
} from "../../../../packages/contracts/base-automation";
import type {
  AutomationProperty,
  AutomationPropertyKind,
} from "../../../../packages/contracts/base-automation-data";
import { AutomationPicker } from "./AutomationPicker";
import { propertyChoice } from "./AutomationPayload";

type Value = AutomationPropertyComparisonValue;
type PropertyDraft = {
  propertyId: string;
  kind?: AutomationPropertyKind;
  value?: Value;
};
export type TriggerDraft = PropertyDraft & { mode: "changed" | "changedTo" };
export type ConditionDraft = PropertyDraft & {
  operator: AutomationPropertyOperator;
  rowId: number;
};

const numeric = ["number", "duration", "formula", "rollup"];
const operations: Record<AutomationPropertyOperator, string> = {
  equals: "É igual a",
  notEquals: "É diferente de",
  contains: "Contém",
  notContains: "Não contém",
  greaterThan: "É maior que",
  lessThan: "É menor que",
  greaterThanOrEqual: "É maior ou igual a",
  lessThanOrEqual: "É menor ou igual a",
  before: "Anterior a",
  after: "Posterior a",
  onOrBefore: "Até",
  onOrAfter: "A partir de",
  isEmpty: "Está vazio",
  isNotEmpty: "Está preenchido",
};

export const needsValue = (operator: AutomationPropertyOperator) =>
  operator !== "isEmpty" && operator !== "isNotEmpty";

export function validValue(
  property: AutomationProperty,
  value: Value | undefined,
) {
  if (value === undefined || value === "") return false;
  if (value === null) return true;
  if (numeric.includes(property.kind))
    return typeof value === "number" && Number.isFinite(value);
  if (property.kind === "checkbox") return typeof value === "boolean";
  if (typeof value !== "string") return false;
  if (property.kind === "status")
    return !!property.options?.some((item) => item.value === value);
  if (property.kind === "date") return /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (["page", "member", "relation"].includes(property.kind))
    return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
  return true;
}

function PropertyValue({
  property,
  value,
  set,
  label,
}: {
  property: AutomationProperty;
  value?: Value;
  set: (value: Value | undefined) => void;
  label: string;
}) {
  const isReference = ["page", "member", "relation"].includes(property.kind);
  const options = property.options ?? [];
  return (
    <div className="ba-compare-value">
      {value !== null &&
        (property.kind === "checkbox" ? (
          <select
            aria-label={label}
            value={value === undefined ? "" : String(value)}
            onChange={(e) =>
              set(e.target.value ? e.target.value === "true" : undefined)
            }
          >
            <option value="" disabled>
              Escolher valor
            </option>
            <option value="true">Marcado</option>
            <option value="false">Desmarcado</option>
          </select>
        ) : options.length > 0 || property.kind === "status" || isReference ? (
          <AutomationPicker
            label={label}
            placeholder={
              options.length ? "Escolher valor" : "Nenhum valor disponível"
            }
            disabled={!options.length}
            options={options.map((item) => ({
              id: item.value,
              label: item.label,
            }))}
            selected={typeof value === "string" ? [value] : []}
            select={set}
          />
        ) : (
          <input
            aria-label={label}
            type={
              numeric.includes(property.kind)
                ? "number"
                : property.kind === "date"
                  ? "date"
                  : "text"
            }
            step={numeric.includes(property.kind) ? "any" : undefined}
            placeholder="Valor"
            value={value === undefined ? "" : String(value)}
            onChange={(e) => {
              const text = e.target.value;
              set(
                text === ""
                  ? undefined
                  : numeric.includes(property.kind)
                    ? e.target.valueAsNumber
                    : text,
              );
            }}
          />
        ))}
    </div>
  );
}

function PropertyChoice({
  properties,
  value,
  label,
  set,
}: {
  properties: AutomationRuleProperty[];
  value: PropertyDraft;
  label: string;
  set: (property: AutomationRuleProperty) => void;
}) {
  return (
    <AutomationPicker
      options={properties.map(propertyChoice)}
      placeholder="Escolher propriedade"
      label={label}
      selected={value.propertyId ? [value.propertyId] : []}
      select={(id) => {
        const property = properties.find((item) => item.id === id);
        if (property) set(property);
      }}
      disabled={!properties.length}
    />
  );
}

export function PropertyTrigger({
  properties,
  draft,
  set,
}: {
  properties: AutomationRuleProperty[];
  draft: TriggerDraft;
  set: (draft: TriggerDraft) => void;
}) {
  const property = properties.find(
    (item) => item.id === draft.propertyId && item.kind === draft.kind,
  );
  const wasCleared = draft.mode === "changedTo" && draft.value === null;
  const canClear =
    property &&
    supportsAutomationPropertyChangedTo(property.kind) &&
    property.kind !== "checkbox" &&
    property.kind !== "status" &&
    property.id !== "pageTitle";
  return (
    <div className="ba-predicate ba-trigger-property">
      <PropertyChoice
        properties={properties}
        value={draft}
        label="Propriedade do gatilho"
        set={({ id, kind }) => set({ propertyId: id, kind, mode: "changed" })}
      />
      {property && (
        <>
          <select
            aria-label="Mudança da propriedade"
            value={wasCleared ? "cleared" : draft.mode}
            onChange={(e) => {
              const mode = e.target.value;
              set({
                ...draft,
                mode: mode === "changed" ? "changed" : "changedTo",
                value: mode === "cleared" ? null : undefined,
              });
            }}
          >
            <option value="changed">Mudou</option>
            {supportsAutomationPropertyChangedTo(property.kind) && (
              <option value="changedTo">Mudou para</option>
            )}
            {(canClear || wasCleared) && (
              <option value="cleared">Foi limpa</option>
            )}
          </select>
          {draft.mode === "changedTo" && !wasCleared && (
            <PropertyValue
              property={property}
              value={draft.value}
              label="Novo valor do gatilho"
              set={(value) => set({ ...draft, value })}
            />
          )}
        </>
      )}
      {draft.propertyId && !property && !!properties.length && (
        <small role="alert">
          A propriedade mudou de tipo ou ficou indisponível.
        </small>
      )}
    </div>
  );
}

export function PropertyConditions({
  properties,
  drafts,
  change,
  add,
  remove,
}: {
  properties: AutomationRuleProperty[];
  drafts: ConditionDraft[];
  change: (draft: ConditionDraft) => void;
  add: () => void;
  remove: (id: number) => void;
}) {
  return (
    <>
      {drafts.length > 0 && (
        <small>Todas as condições precisam ser atendidas.</small>
      )}
      {drafts.map((draft, index) => {
        const property = properties.find(
          (item) => item.id === draft.propertyId && item.kind === draft.kind,
        );
        return (
          <div className="ba-predicate" key={draft.rowId}>
            <div className="ba-line">
              <Filter aria-hidden="true" />
              <PropertyChoice
                properties={properties}
                value={draft}
                label={"Propriedade da condição " + (index + 1)}
                set={({ id, kind }) =>
                  change({
                    rowId: draft.rowId,
                    propertyId: id,
                    kind,
                    operator: automationPropertyOperators[kind][0],
                  })
                }
              />
              <button
                type="button"
                aria-label={"Remover condição " + (index + 1)}
                onClick={() => remove(draft.rowId)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            {property && (
              <div className="ba-predicate-controls">
                <select
                  aria-label={"Comparação da condição " + (index + 1)}
                  value={draft.operator}
                  onChange={(e) =>
                    change({
                      ...draft,
                      operator: e.target.value as AutomationPropertyOperator,
                      value: undefined,
                    })
                  }
                >
                  {automationPropertyOperators[property.kind].map(
                    (operation) => (
                      <option value={operation} key={operation}>
                        {operations[operation]}
                      </option>
                    ),
                  )}
                </select>
                {needsValue(draft.operator) && (
                  <PropertyValue
                    property={property}
                    value={draft.value}
                    label={"Valor da condição " + (index + 1)}
                    set={(value) => change({ ...draft, value })}
                  />
                )}
              </div>
            )}
            {draft.propertyId && !property && !!properties.length && (
              <small role="alert">
                A propriedade mudou de tipo ou ficou indisponível.
              </small>
            )}
          </div>
        );
      })}
      {!!properties.length &&
        drafts.length < automationPropertyConditionLimit && (
          <button type="button" className="ba-more" onClick={add}>
            <Plus /> Adicionar condição
          </button>
        )}
    </>
  );
}
