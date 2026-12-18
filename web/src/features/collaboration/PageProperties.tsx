import { useState, useLayoutEffect } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import * as Y from "yjs";
import {
  pagePropertiesRoot,
  propertyLimit,
  propertyKinds,
  propertyModes,
  validPageProperty,
  type PageProperty,
} from "../../../../packages/contracts/page-properties";
import type { PageProps } from "./PageReferences";
import "./PageProperties.css";

const labels = {
  text: "Texto",
  number: "Número",
  date: "Data",
  page: "Página",
  member: "Pessoa",
  status: "Situação",
  checkbox: "Caixa de seleção",
};
const modes = {
  normal: "Visível",
  filled: "Se preenchida",
  pinned: "No cabeçalho",
  hidden: "Oculta",
};
const states = [
  ["todo", "A fazer"],
  ["doing", "Em andamento"],
  ["done", "Concluído"],
];
const templates: Record<
  string,
  [string, PageProperty["kind"], PageProperty["mode"]][]
> = {
  Projeto: [
    ["Situação", "status", "pinned"],
    ["Responsável", "member", "normal"],
    ["Prazo", "date", "normal"],
    ["Relacionado", "page", "normal"],
  ],
  Encontro: [
    ["Data", "date", "pinned"],
    ["Facilitação", "member", "normal"],
    ["Pauta", "page", "normal"],
  ],
  Pesquisa: [
    ["Pergunta", "text", "pinned"],
    ["Pesquisador", "member", "normal"],
    ["Síntese", "page", "normal"],
  ],
};
function PropertyText({
  id,
  prop,
  save,
  disabled,
}: {
  id: string;
  prop: PageProperty;
  save: (text: string) => void;
  disabled: boolean;
}) {
  const [local, edit] = useState<{ base: string; text: string }>();
  const conflict = local && local.base !== prop.value;
  return (
    <div className="pp-text">
      <input
        id={"prop-" + id}
        disabled={disabled}
        aria-label={prop.label}
        type="text"
        maxLength={500}
        placeholder="Sem valor"
        value={local?.text ?? prop.value}
        onBlur={() => {
          if (!conflict) edit(undefined);
        }}
        onChange={(e) => {
          const text = e.target.value;
          if (conflict) {
            edit({ ...local, text });
            return;
          }
          if (!validPageProperty({ ...prop, value: text })) return;
          edit({ base: text, text });
          save(text);
        }}
      />
      {conflict && (
        <div className="pp-conflict">
          <span role="status">
            Outra edição chegou. Valor atual: {prop.value || "Sem valor"}
          </span>
          <button type="button" onClick={() => edit(undefined)}>
            Usar atual
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              save(local.text);
              edit(undefined);
            }}
          >
            Manter meu texto
          </button>
        </div>
      )}
    </div>
  );
}
function PropertyName({
  prop,
  entry,
  live,
}: {
  prop: PageProperty;
  entry: Y.Map<string>;
  live: () => boolean;
}) {
  const [draft, edit] = useState<{ original: string; text: string }>();
  const conflict = draft && draft.original !== prop.label;
  function commit() {
    const label = draft?.text.trim();
    if (!label || !live() || entry.get("label") !== draft?.original) return;
    if (validPageProperty({ ...prop, label })) entry.set("label", label);
    edit(undefined);
  }
  return (
    <div className="pp-name">
      <input
        aria-label={"Renomear " + prop.label}
        value={draft?.text ?? prop.label}
        maxLength={60}
        onChange={(e) =>
          edit({
            original: draft?.original ?? prop.label,
            text: e.target.value,
          })
        }
        onBlur={() => {
          if (draft && !conflict) {
            if (!draft.text.trim()) edit(undefined);
            else commit();
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            edit(undefined);
          }
        }}
      />
      {conflict && (
        <button type="button" onClick={() => edit(undefined)}>
          Usar nome atual · {prop.label}
        </button>
      )}
    </div>
  );
}
export function PageProperties({
  doc,
  roomId,
  rooms,
  context,
  open,
}: Required<Pick<PageProps, "doc" | "roomId" | "rooms" | "context" | "open">>) {
  const store = doc.getMap<Y.Map<string>>(pagePropertiesRoot);
  const [, render] = useState(0);
  const [expanded, toggle] = useState(false),
    [settings, configure] = useState(false);
  const [kind, pick] = useState<PageProperty["kind"]>("text"),
    [label, name] = useState("");
  const [deleting, ask] = useState("");
  const [removed, remember] = useState<{ id: string; prop: PageProperty }[]>(
    [],
  );
  const [pending, review] = useState<PageProperty>();
  function unchanged(entry: Y.Map<string>) {
    return (
      pending &&
      Object.entries(pending).every(([key, value]) => entry.get(key) === value)
    );
  }
  useLayoutEffect(() => {
    const update = () => render((x) => x + 1);
    store.observeDeep(update);
    return () => store.unobserveDeep(update);
  }, [store]);
  const supported = rooms.find(
    (room) => room.id === roomId,
  )?.supportsPageProperties;
  if (!supported && !store.size) return null;
  const pages = rooms.filter(
    (room) => room.kind === "page" && room.id !== roomId,
  );
  const fields = [...store.entries()]
    .flatMap(([id, entry]) => {
      const prop = entry.toJSON();
      return validPageProperty(prop) ? [{ id, entry, prop }] : [];
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  const omitted = fields.filter(
    ({ prop }) =>
      prop.mode === "hidden" || (prop.mode === "filled" && !prop.value),
  ).length;
  function applyTemplate(title: string) {
    const template = templates[title];
    if (!supported || store.size || !Array.isArray(template)) return;
    doc.transact(() => {
      for (const [label, kind, mode] of template) {
        store.set(
          crypto.randomUUID(),
          new Y.Map<string>(Object.entries({ label, kind, mode, value: "" })),
        );
      }
    });
    configure(false);
    ask("");
  }
  function add() {
    if (!supported || !label.trim() || store.size >= propertyLimit) return;
    const prop = { label: label.trim(), kind, mode: "normal", value: "" };
    if (!validPageProperty(prop)) return;
    const id = crypto.randomUUID();
    store.set(id, new Y.Map<string>(Object.entries(prop)));
    name("");
    pick("text");
    configure(false);
    toggle(true);
    requestAnimationFrame(() => document.getElementById("prop-" + id)?.focus());
  }
  function field({ id, entry, prop }: (typeof fields)[number]) {
    const choices =
      prop.kind === "status"
        ? states
        : prop.kind === "member"
          ? context.members.map((m) => [m.id, m.displayName])
          : prop.kind === "page"
            ? pages.map((p) => [p.id, p.title])
            : null;
    const missing =
      prop.value && choices && !choices.some(([key]) => key === prop.value);
    function save(value: string) {
      if (
        supported &&
        store.get(id) === entry &&
        validPageProperty({ ...prop, value })
      )
        entry.set("value", value);
    }
    return (
      <div className="pp-row" key={id}>
        {settings && supported ? (
          <PropertyName
            prop={prop}
            entry={entry}
            live={() => store.get(id) === entry}
          />
        ) : (
          <label htmlFor={"prop-" + id}>{prop.label}</label>
        )}
        <div className="pp-value">
          {choices ? (
            <select
              aria-label={prop.label}
              id={"prop-" + id}
              disabled={!supported}
              value={prop.value}
              onChange={(e) => save(e.target.value)}
            >
              <option value="">Sem valor</option>
              {missing && (
                <option disabled value={prop.value}>
                  Indisponível
                </option>
              )}
              {choices.map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          ) : prop.kind === "checkbox" ? (
            <input
              type="checkbox"
              id={"prop-" + id}
              aria-label={prop.label}
              disabled={!supported}
              checked={prop.value === "true"}
              onChange={(e) => save(e.target.checked ? "true" : "")}
            />
          ) : prop.kind === "text" ? (
            <PropertyText
              id={id}
              prop={prop}
              save={save}
              disabled={!supported}
            />
          ) : (
            <input
              aria-label={prop.label}
              id={"prop-" + id}
              disabled={!supported}
              type={prop.kind}
              value={prop.value}
              maxLength={500}
              placeholder="Sem valor"
              onChange={(e) => save(e.target.value)}
            />
          )}
          {prop.kind === "page" && prop.value && !missing && (
            <button
              type="button"
              aria-label={"Abrir " + prop.label}
              onClick={() => open(prop.value)}
            >
              <ArrowUpRight size={16} />
            </button>
          )}
        </div>
        {settings && supported && (
          <div className="pp-settings">
            <select
              aria-label={"Tipo de " + prop.label}
              title={
                prop.value
                  ? "Para mudar o tipo, primeiro limpe o valor."
                  : "Tipo da propriedade"
              }
              value={prop.kind}
              disabled={!!prop.value}
              onChange={(e) => {
                if (
                  store.get(id) === entry &&
                  entry.get("value") === "" &&
                  validPageProperty({ ...prop, kind: e.target.value })
                )
                  entry.set("kind", e.target.value);
              }}
            >
              {propertyKinds.map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
            <select
              aria-label={"Visibilidade de " + prop.label}
              value={prop.mode}
              onChange={(e) => entry.set("mode", e.target.value)}
            >
              {propertyModes.map((m) => (
                <option key={m} value={m}>
                  {modes[m]}
                </option>
              ))}
            </select>
            {deleting === id ? (
              <>
                <button
                  type="button"
                  disabled={!unchanged(entry)}
                  onClick={() => {
                    if (store.get(id) !== entry || !unchanged(entry)) return;
                    remember((items) => [...items.slice(-23), { id, prop }]);
                    store.delete(id);
                    ask("");
                  }}
                >
                  Excluir
                </button>
                <span role="status" className="pp-check">
                  {unchanged(entry)
                    ? "Remover o campo e seu valor desta página?"
                    : "O campo mudou. Cancele e confira o valor atual."}
                </span>
                <button type="button" onClick={() => ask("")}>
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-label={"Excluir " + prop.label}
                onClick={() => {
                  review(prop);
                  ask(id);
                }}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="pp-panel">
      <div className="pp-bar">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            toggle(!expanded);
            configure(false);
            ask("");
          }}
        >
          <ChevronRight size={15} />
          Propriedades{fields.length > 0 && <span>{fields.length}</span>}
        </button>
        {supported && (
          <button
            type="button"
            aria-label="Configurar propriedades da página"
            title="Configurar propriedades da página"
            aria-pressed={settings}
            onClick={() => {
              toggle(true);
              configure(!settings);
              ask("");
            }}
          >
            <Settings2 size={16} />
          </button>
        )}
      </div>
      {supported && removed.length > 0 && (
        <div className="pp-restore" role="status">
          <span>Propriedade removida · {removed.at(-1)?.prop.label}</span>
          <button
            type="button"
            disabled={
              store.size >= propertyLimit ||
              store.has(removed[removed.length - 1].id)
            }
            onClick={() => {
              const previous = removed.at(-1);
              if (
                !previous ||
                store.has(previous.id) ||
                store.size >= propertyLimit
              )
                return;
              store.set(
                previous.id,
                new Y.Map<string>(Object.entries(previous.prop)),
              );
              remember((items) => items.slice(0, -1));
              toggle(true);
              configure(true);
            }}
          >
            Desfazer
          </button>
          <button
            type="button"
            aria-label="Dispensar aviso"
            onClick={() => remember((items) => items.slice(0, -1))}
          >
            ×
          </button>
        </div>
      )}
      {fields
        .filter(
          ({ prop }) =>
            settings ||
            prop.mode === "pinned" ||
            (expanded &&
              (prop.mode === "normal" ||
                (prop.mode === "filled" && prop.value))),
        )
        .map(field)}
      {expanded && !settings && supported && omitted > 0 && (
        <button
          className="pp-omitted"
          type="button"
          onClick={() => configure(true)}
        >
          {omitted === 1
            ? "Mostrar 1 propriedade oculta"
            : "Mostrar " + omitted + " propriedades ocultas"}
        </button>
      )}
      {settings && (
        <p>
          Visibilidade altera a apresentação para todos que acessam a página.
          Ocultar não restringe acesso.
        </p>
      )}
      {expanded && supported && !store.size && (
        <div
          className="pp-templates"
          role="group"
          aria-label="Modelos de propriedades"
        >
          <span>Começar com</span>
          {Object.entries(templates).map(([title, definitions]) => (
            <button
              type="button"
              key={title}
              onClick={() => applyTemplate(title)}
              title={definitions.map(([label]) => label).join(" · ")}
            >
              {title}
            </button>
          ))}
        </div>
      )}
      {expanded && supported && (
        <form
          className="pp-add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            placeholder="Nome da propriedade"
            aria-label="Nome da nova propriedade"
            maxLength={60}
            value={label}
            onChange={(e) => name(e.target.value)}
          />
          <select
            aria-label="Tipo da nova propriedade"
            value={kind}
            onChange={(e) => pick(e.target.value as PageProperty["kind"])}
          >
            {propertyKinds.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
          <button
            disabled={!label.trim() || store.size >= propertyLimit}
            type="submit"
          >
            <Plus size={15} />
            Adicionar
          </button>
        </form>
      )}
      {expanded && store.size >= propertyLimit && (
        <p>Limite de {propertyLimit} propriedades por página.</p>
      )}
    </div>
  );
}
