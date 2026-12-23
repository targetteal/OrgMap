import { useState, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Plus,
  CalendarDays,
  CircleDashed,
  FileText,
  Hash,
  SquareCheck,
  Type,
  UserRound,
  Trash2,
} from "lucide-react";
import * as Y from "yjs";
import {
  pagePropertiesRoot, pageStatusOptions,
  propertyLimit,
  propertyKinds,
  propertyModes,
  validPageProperty,
  type PageProperty,
} from "../../../../packages/contracts/page-properties";
import type { PageProps } from "./PageReferences";
import { useLibraryPopover } from "./LibraryPopover";
import { service } from "./model";
import { LayoutChoice } from "./LayoutChoice";
import { StatusPicker } from "./StatusPicker";
import { maxStatusOptions } from "../../../../packages/contracts/collection-status";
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
const icons = {
  text: Type,
  number: Hash,
  date: CalendarDays,
  page: FileText,
  member: UserRound,
  status: CircleDashed,
  checkbox: SquareCheck,
};
const modes = {
  normal: "Visível",
  filled: "Se preenchida",
  pinned: "No cabeçalho",
  hidden: "Oculta",
};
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
          if (e.key === "Escape" && draft) {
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
function PropertyMenu({ prop, children, onOpen }: {
  prop: PageProperty;
  children: ReactNode;
  onOpen: () => void;
}) {
  const menu = useLibraryPopover("start");
  const Icon = icons[prop.kind];
  return (
    <div className="pp-key">
      <button type="button" ref={menu.trigger} className="pp-key-button"
        aria-label={"Configurar " + prop.label} aria-expanded={menu.open}
        aria-controls={menu.id} popoverTarget={menu.id}
        onClick={event => {
          event.preventDefault();
          onOpen();
          menu.toggle("input");
        }}>
        <Icon size={15} aria-hidden="true" />
        <span>{prop.label}</span>
      </button>
      <div className="library-popover pp-property-menu" id={menu.id} ref={menu.panel}
        role="group" aria-label={"Configuração de " + prop.label}
        popover="auto" onToggle={menu.sync} onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          menu.close();
        }}>
        {children}
      </div>
    </div>
  );
}

export function PageProperties({
  doc,
  roomId,
  rooms,
  context,
  open, refreshCatalog,
}: Pick<PageProps,"refreshCatalog"> & Required<Pick<PageProps, "doc" | "roomId" | "rooms" | "context" | "open">>) {
  const store = doc.getMap<Y.Map<string>>(pagePropertiesRoot);
  const [, render] = useState(0);
  const [expanded, toggle] = useState(() => store.size > 0);
  const [showHidden, setShowHidden] = useState(false);
  const addMenu = useLibraryPopover("start");
  const header = useRef<HTMLButtonElement>(null);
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
  const parent = rooms.find(room => room.id === roomId);
  const supported = parent?.supportsPageProperties && !parent.locked;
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
    addMenu.close();
    toggle(true);
    requestAnimationFrame(() => document.getElementById("prop-" + id)?.focus());
  }
  function field({ id, entry, prop }: (typeof fields)[number]) {
    const options = pageStatusOptions(prop.options);
    const choices: [string,string][] | null = prop.kind === "member"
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
        entry.get("kind") === prop.kind && validPageProperty({ ...entry.toJSON(), value })
      )
        entry.set("value", value);
    }
    return (
      <div className="pp-row" key={id}>
        {supported ? (
          <PropertyMenu prop={prop} onOpen={() => ask("")}>
            <PropertyName prop={prop} entry={entry} live={() => store.get(id) === entry} />
            <div className="pp-setting">
              Tipo
              <LayoutChoice label={"Tipo de " + prop.label} selected={prop.kind}
                options={propertyKinds.map(k => [k, labels[k]])} disabled={!!prop.value}
                onChange={kind => {
                  if (store.get(id) !== entry || entry.get("value") !== "" || kind === prop.kind) return;
                  doc.transact(() => {
                    entry.delete("options");
                    entry.set("kind", kind);
                  });
                }} />
              {!!prop.value && <small>Limpe o valor para mudar o tipo.</small>}
            </div>
            <div className="pp-setting">
              Visibilidade
              <LayoutChoice label={"Visibilidade de " + prop.label} selected={prop.mode}
                options={propertyModes.map(m => [m, modes[m]])}
                onChange={mode => {
                  if (store.get(id) !== entry) return;
                  if (mode === "hidden" || mode === "filled") setShowHidden(true);
                  entry.set("mode", mode);
                }} />
            </div>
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
                    header.current?.focus();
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
                className="pp-remove"
                aria-label={"Excluir " + prop.label}
                onClick={() => {
                  review(prop);
                  ask(id);
                }}
              >
                <Trash2 size={15} aria-hidden="true" /> Excluir propriedade
              </button>
            )}
          </PropertyMenu>
        ) : (
          <label htmlFor={"prop-" + id}>{prop.label}</label>
        )}
        <div className="pp-value">
          {prop.kind === "status" ? (
            <StatusPicker label={prop.label} value={prop.value} allowEmpty options={options}
              canCreate={!!supported && options.length < maxStatusOptions}
              onChange={!supported ? undefined : change => {
                if ("choice" in change) return save(change.choice);
                if (store.get(id) !== entry || entry.get("kind") !== "status" || entry.get("options") !== prop.options)
                  throw {code:"VERSION_CONFLICT"};
                const value = crypto.randomUUID();
                const next = JSON.stringify([...options, {id:value, ...change}]);
                if (!validPageProperty({...prop, options:next, value})) throw new Error("invalid status");
                doc.transact(() => {
                  entry.set("options", next);
                  entry.set("value", value);
                });
              }} />
          ) : choices ? (
            <LayoutChoice label={prop.label} selected={prop.value} options={choices}
              clearable disabled={!supported} onChange={save}
              placeholder={missing ? "Indisponível" : "Sem valor"}
              searchHint={prop.kind === "member" ? "Buscar pessoa…" : "Buscar ou criar subpágina…"}
              createPage={prop.kind !== "page" || !supported || !parent ? undefined : async (title,key) => {
                const child = await service(context).post("/rooms", {
                  kind:"page", parentId:roomId, circleId:parent.circleId ?? null, personal:!!parent.personal, title,
                }, key);
                if (store.get(id) === entry && entry.get("kind") === "page" && entry.get("value") === prop.value)
                  save(child.id);
                else context.notify("Página criada na biblioteca. A propriedade mudou e o vínculo foi preservado.");
                refreshCatalog?.();
              }} />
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

      </div>
    );
  }
  return (
    <div className="pp-panel">
      <div className="pp-bar">
        <button
          type="button"
          ref={header}
          aria-expanded={expanded}
          onClick={() => {
            toggle(!expanded);
            if (addMenu.open) addMenu.close();
            setShowHidden(false);
            ask("");
          }}
        >
          <ChevronRight size={15} />
          Propriedades
        </button>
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
              setShowHidden(true);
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
            (expanded && showHidden) ||
            prop.mode === "pinned" ||
            (expanded &&
              (prop.mode === "normal" ||
                (prop.mode === "filled" && prop.value))),
        )
        .map(field)}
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
      {expanded && (
        <div className="pp-actions">
          {supported && store.size < propertyLimit && (
            <button type="button" className="pp-add-button" ref={addMenu.trigger}
              aria-expanded={addMenu.open} aria-controls={addMenu.id} popoverTarget={addMenu.id}
              onClick={event => { event.preventDefault(); addMenu.toggle("input"); }}>
              <Plus size={15} aria-hidden="true" /> Adicionar propriedade
            </button>
          )}
          {omitted > 0 && (
            <button type="button" className="pp-omitted" aria-expanded={showHidden}
              onClick={() => setShowHidden(!showHidden)}>
              {showHidden ? "Recolher propriedades ocultas"
                : omitted === 1 ? "Mostrar 1 propriedade oculta"
                : "Mostrar " + omitted + " propriedades ocultas"}
            </button>
          )}
          {supported && (
            <div className="library-popover pp-property-menu" id={addMenu.id} ref={addMenu.panel}
              aria-label="Nova propriedade" role="group" popover="auto" onToggle={addMenu.sync}
              onKeyDown={event => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                addMenu.close();
              }}>
              <form className="pp-add" onSubmit={event => { event.preventDefault(); add(); }}>
                <label>
                  Nome da propriedade
                  <input placeholder="Ex.: Prioridade" aria-label="Nome da nova propriedade"
                    maxLength={60} value={label} onChange={event => name(event.target.value)} />
                </label>
                <div className="pp-type-options" role="group" aria-label="Tipo da nova propriedade">
                  {propertyKinds.map(type => {
                    const Icon = icons[type];
                    return (
                      <button key={type} type="button" aria-pressed={kind === type}
                        onClick={() => pick(type)}>
                        <Icon size={15} aria-hidden="true" /> {labels[type]}
                      </button>
                    );
                  })}
                </div>
                <button type="submit" disabled={!label.trim() || store.size >= propertyLimit}>
                  Adicionar
                </button>
              </form>
            </div>
          )}
        </div>
      )}
      {expanded && store.size >= propertyLimit && (
        <p>Limite de {propertyLimit} propriedades por página.</p>
      )}
    </div>
  );
}
