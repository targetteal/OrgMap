import { Check, Code2, Copy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  AutomationCatalog,
  AutomationProperty,
  AutomationPropertyKind,
  AutomationPropertyValue,
  AutomationReference,
  AutomationSource,
} from "../../../../packages/contracts/base-automation-data";
import type { FeatureContext } from "../../feature-contract";
import { AutomationPicker } from "./AutomationPicker";
import { events, payloadLabels, type Rule } from "./automationModel";
import { service } from "./model";

export const kindLabels: Record<AutomationPropertyKind, string> = {
  text: "Texto",
  number: "Número",
  date: "Data",
  page: "Página",
  member: "Pessoa",
  status: "Status",
  checkbox: "Caixa de seleção",
  duration: "Duração",
  formula: "Fórmula",
  relation: "Relação",
  rollup: "Rollup",
  period: "Período",
  location: "Localização",
  content: "Conteúdo",
};
const sources = {
  page: "Página",
  database: "Base de dados",
  record: "Registro",
  organization: "Organização",
};

export function propertyChoice(property: AutomationProperty) {
  return {
    id: property.id,
    label: property.label,
    hint: [sources[property.source], kindLabels[property.kind]].join(" · "),
  };
}

export function useAutomationCatalog(
  c: FeatureContext,
  { scope, pageId, databaseId }: Omit<AutomationSource, "recordId">,
) {
  const query = new URLSearchParams({ scope });
  if (pageId) query.set("pageId", pageId);
  if (databaseId) query.set("databaseId", databaseId);
  const path = "/automations/properties?" + query;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    path: string;
    catalog?: AutomationCatalog;
  }>();

  useEffect(() => {
    if (scope === "database" && !databaseId) return;
    const controller = new AbortController();
    void service(c)
      .get<AutomationCatalog>(path, controller.signal)
      .then(
        (catalog) => {
          if (!controller.signal.aborted) setResult({ path, catalog });
        },
        () => {
          if (!controller.signal.aborted) setResult({ path });
        },
      );
    return () => controller.abort();
  }, [c.organizationId, c.api, path, attempt, scope, databaseId]);

  return {
    catalog: result?.path === path ? result.catalog : undefined,
    failed: result?.path === path && !result.catalog,
    retry: () => {
      setResult(undefined);
      setAttempt((value) => value + 1);
    },
  };
}

type PreviewValue = AutomationPropertyValue | AutomationReference;
type PreviewPayload = { data?: Record<string, PreviewValue> };

function displayValue(
  value: PreviewValue | undefined,
  property?: AutomationProperty,
) {
  if (value === undefined) return "Omitido";
  if (value === null || value === "") return "Vazio";
  if (typeof value === "boolean") return value ? "Marcado" : "Desmarcado";
  if (typeof value !== "object")
    return (
      property?.options?.find((option) => option.value === value)?.label ??
      String(value)
    );
  if ("blocks" in value) {
    const count = value.blocks.length;
    const blocks = count === 1 ? "1 bloco" : count + " blocos";
    const excerpt = value.text.slice(0, 120).trim();
    return excerpt
      ? blocks + " · " + excerpt + (value.text.length > 120 ? "…" : "")
      : blocks;
  }
  if ("label" in value) return value.label || "Registro sem nome";
  if ("start" in value)
    return value.start === value.end
      ? value.start
      : value.start + " a " + value.end;
  return value.latitude + ", " + value.longitude;
}

const previewCharacterLimit = 16_000;

function PreviewResult({
  json,
  data,
  fields,
  properties,
}: {
  json: string;
  data: PreviewPayload["data"];
  fields: string[];
  properties: AutomationProperty[];
}) {
  const [copyStatus, setCopyStatus] = useState<
    "ready" | "copying" | "copied" | "failed"
  >("ready");
  async function copy() {
    setCopyStatus("copying");
    try {
      await navigator.clipboard.writeText(json);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }
  return (
    <>
      {fields.length > 0 && (
        <dl className="ba-preview-values" aria-label="Valores de exemplo">
          {fields.map((id) => {
            const property = properties.find((item) => item.id === id);
            const value = displayValue(data?.[id], property);
            return (
              <div key={id}>
                <dt>
                  {property?.label ??
                    payloadLabels[id] ??
                    "Propriedade indisponível"}
                </dt>
                <dd title={value.slice(0, 160)}>
                  {value.slice(0, 160)}
                  {value.length > 160 && "…"}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      <div className="ba-preview-actions">
        <button
          type="button"
          className="ba-more"
          disabled={copyStatus === "copying"}
          onClick={() => void copy()}
        >
          {copyStatus === "copied" ? (
            <Check aria-hidden="true" />
          ) : (
            <Copy aria-hidden="true" />
          )}
          Copiar JSON
        </button>
        <small role="status">
          {copyStatus === "copied"
            ? "JSON copiado."
            : copyStatus === "failed"
              ? "Não foi possível copiar o JSON."
              : ""}
        </small>
      </div>
      {json.length > previewCharacterLimit && (
        <small>
          O trecho abaixo é uma amostra. Copiar JSON inclui o conteúdo integral.
        </small>
      )}
      <pre tabIndex={0} aria-label="JSON do webhook">
        {json.slice(0, previewCharacterLimit)}
      </pre>
    </>
  );
}

type Props = {
  c: FeatureContext;
  target: Omit<AutomationSource, "recordId">;
  catalog?: AutomationCatalog;
  triggers: Rule["event"][];
  fields: string[];
  setFields: (fields: string[]) => void;
  destinations: number;
  propertyId?: string;
  confirmFields: boolean;
  legacyPageText: boolean;
};

export function AutomationPayload({
  c,
  target,
  catalog,
  triggers,
  fields,
  setFields,
  destinations,
  propertyId,
  confirmFields,
  legacyPageText,
}: Props) {
  const [open, show] = useState(false);
  const [requestedEvent, selectEvent] = useState<Rule["event"]>();
  const event =
    requestedEvent && triggers.includes(requestedEvent)
      ? requestedEvent
      : triggers[0];
  const [requestedRecord, selectRecord] = useState("");
  const records = catalog?.records ?? [];
  const recordId = records.some(({ id }) => id === requestedRecord)
    ? requestedRecord
    : records[0]?.id;
  const useRecord = target.scope === "database" && event !== "record.deleted";
  const body = JSON.stringify({
    ...target,
    event,
    recordId: useRecord ? recordId : undefined,
    payloadFields: fields,
    propertyId:
      event === "property.changed" ? propertyId || undefined : undefined,
  });
  const [preview, setPreview] = useState<{
    body: string;
    sequence: number;
    json?: string;
    data?: PreviewPayload["data"];
  }>();
  const [attempt, retry] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    if (!open || !catalog) return;
    const sequence = ++request.current;
    let current = true;
    void service(c)
      .post<{ payload: PreviewPayload }>(
        "/automations/preview",
        JSON.parse(body),
      )
      .then(
        ({ payload }) => {
          if (current)
            setPreview({
              body,
              sequence,
              json: JSON.stringify(payload, null, 2),
              data: payload.data,
            });
        },
        () => {
          if (current) setPreview({ body, sequence });
        },
      );
    return () => {
      current = false;
    };
  }, [open, body, catalog, c.organizationId, c.api, attempt]);

  const allDeleted =
    target.scope === "database" &&
    triggers.every((type) => type === "record.deleted");
  const properties = catalog?.properties ?? [];
  const contentId =
    target.scope === "database"
      ? "recordContent"
      : target.scope === "page"
        ? "pageContent"
        : undefined;
  const content = properties.find(({ id }) => id === contentId);
  const hasLegacy = fields.includes("pageText");
  const hasContent = !!content && fields.includes(content.id);
  const legacyControl =
    target.scope === "page" &&
    (legacyPageText || hasLegacy) &&
    properties.some(({ id }) => id === "pageText");
  const choices = properties.filter(
    (property) =>
      property.id !== "pageText" &&
      property.kind !== "content" &&
      (!allDeleted || property.source !== "record"),
  );
  const selected = fields.filter(
    (id) =>
      !(id === "pageText" && legacyControl) &&
      !(id === content?.id && !allDeleted),
  );
  const matchingPreview = preview?.body === body ? preview : undefined;

  function toggle(id: string) {
    setFields(
      fields.includes(id)
        ? fields.filter((field) => field !== id)
        : [...fields, id],
    );
  }

  return (
    <section className="ba-payload">
      <strong>Dados enviados</strong>
      <small>
        O webhook sempre recebe o evento, o horário e os identificadores.
      </small>
      {confirmFields && !fields.length && (
        <small role="status">
          Escolha os dados que podem ir para o novo destino.
        </small>
      )}
      {fields.length > 0 && (
        <small>
          As propriedades usam os valores disponíveis na hora da entrega.
        </small>
      )}
      {target.scope === "database" && triggers.includes("record.deleted") && (
        <small>Em exclusões, os dados do registro ficam de fora.</small>
      )}
      {destinations > 1 && (
        <small>A mesma seleção vale para todos os destinos.</small>
      )}
      {selected.length > 0 && (
        <ul
          className="ba-selected-fields"
          aria-label="Propriedades selecionadas"
        >
          {selected.map((id) => {
            const property = catalog?.properties.find(
              (choice) => choice.id === id,
            );
            const label =
              property?.label ??
              payloadLabels[id] ??
              "Propriedade indisponível";
            return (
              <li
                key={id}
                data-unavailable={catalog && !property ? true : undefined}
              >
                <span>{label}</span>
                <button
                  type="button"
                  aria-label={"Remover " + label}
                  onClick={() => toggle(id)}
                >
                  <X aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <AutomationPicker
        label="Selecionar propriedades"
        placeholder="Selecionar propriedades"
        options={choices.map(propertyChoice)}
        selected={fields}
        select={toggle}
        multiple
        disabled={!choices.length}
      />
      {legacyControl && (hasLegacy || !hasContent) && (
        <div className="ba-content-settings">
          <label className="ba-content-option">
            <input
              type="checkbox"
              checked={hasLegacy}
              onChange={() => toggle("pageText")}
            />
            <span>Incluir texto da página</span>
            <small>Até 4.000 caracteres</small>
          </label>
          {hasLegacy && content && !hasContent && (
            <>
              <small>
                Ao substituir, o webhook envia o texto integral e os blocos
                ricos aos destinos selecionados.
              </small>
              <button
                type="button"
                className="ba-more"
                onClick={() =>
                  setFields([
                    ...fields.filter(
                      (id) => id !== "pageText" && id !== content.id,
                    ),
                    content.id,
                  ])
                }
              >
                Substituir por conteúdo completo
              </button>
            </>
          )}
        </div>
      )}
      {content && (!hasLegacy || hasContent) && !allDeleted && (
        <div className="ba-content-settings">
          <label className="ba-content-option">
            <input
              type="checkbox"
              checked={hasContent}
              onChange={() => toggle(content.id)}
            />
            <span>
              {target.scope === "page"
                ? "Incluir conteúdo completo da página"
                : "Incluir conteúdo completo do registro"}
            </span>
          </label>
          <small>
            Inclui o texto integral, a formatação e as seções recolhidas.
            Imagens usam o texto alternativo. Páginas vinculadas e bases
            incorporadas ficam de fora.
          </small>
        </div>
      )}
      <details
        className="ba-preview"
        open={open}
        onToggle={(e) => show(e.currentTarget.open)}
      >
        <summary>
          <Code2 aria-hidden="true" /> Prévia do JSON
        </summary>
        {open && (
          <div className="ba-preview-body">
            <small>
              O exemplo usa os valores atuais e não envia o webhook.
            </small>
            {triggers.length > 1 && (
              <label>
                Evento de exemplo
                <select
                  value={event}
                  onChange={(e) => selectEvent(e.target.value as Rule["event"])}
                >
                  {triggers.map((type) => (
                    <option value={type} key={type}>
                      {events[type]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {useRecord && (
              <AutomationPicker
                label="Registro de exemplo"
                placeholder={
                  records.length
                    ? "Escolher registro de exemplo"
                    : "Nenhum registro de exemplo"
                }
                options={records.map((item) => ({
                  ...item,
                  label: item.label || "Registro sem nome",
                }))}
                selected={recordId ? [recordId] : []}
                select={selectRecord}
                disabled={!records.length}
              />
            )}
            {!catalog ? (
              <small>
                O catálogo precisa estar disponível para gerar a prévia.
              </small>
            ) : !matchingPreview ? (
              <small role="status">Gerando prévia…</small>
            ) : matchingPreview.json === undefined ? (
              <>
                <small role="alert">A prévia não pôde ser gerada.</small>
                <button
                  type="button"
                  className="ba-more"
                  onClick={() => {
                    setPreview(undefined);
                    retry((value) => value + 1);
                  }}
                >
                  Tentar novamente
                </button>
              </>
            ) : (
              <PreviewResult
                key={matchingPreview.sequence}
                json={matchingPreview.json}
                data={matchingPreview.data}
                fields={fields}
                properties={catalog.properties}
              />
            )}
          </div>
        )}
      </details>
    </section>
  );
}
