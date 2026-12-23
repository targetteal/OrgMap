import {
  validPropertyCell,
  type PropertySpec,
} from "../../../../packages/contracts/collection-property";
import { useContext, useState, useRef } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  EyeOff,
  MoreHorizontal,
  Search,
  Settings2,
  Plus,
  Trash2,
} from "lucide-react";
import {
  type EditProperty,
  isChoice,
  convertCell,
} from "../../../../packages/content/property-edit";
import type { Field, Presentation } from "./CollectionData";
import { useLibraryPopover } from "./LibraryPopover";
import { PropertyCreation, propertyIcons, labels } from "./CollectionProperty";
import { ButtonActionSettings } from "./ButtonAutomations";
import "./property-editor.css";

import { PropertyScope } from "./PropertyScope";
export { PropertyScope };
function useEdit(field: Field) {
  const scope = useContext(PropertyScope);
  const [error, fail] = useState("");
  const [busy, set] = useState(false);
  async function commit(
    edit: Omit<EditProperty, "before">,
    done?: () => void,
    rowId?: string,
  ) {
    if (!scope || busy) return;
    set(true);
    fail("");
    try {
      const problem = await scope.update({ before: field, ...edit }, rowId);
      if (problem) fail(problem);
      else done?.();
    } catch {
      fail("Não foi possível salvar. Verifique a conexão e tente novamente.");
    } finally {
      set(false);
    }
  }
  return { scope, commit, busy, error, fail };
}
const palette = {
  default: "Padrão",
  blue: "Azul",
  green: "Verde",
  amber: "Amarelo",
  red: "Vermelho",
  purple: "Roxo",
};
export function ChoiceEditor({
  field,
  value,
  label,
  save,
  rowId,
  manage,
}: {
  manage?: boolean;
  field: Field;
  value: string;
  label: string;
  save: (value: string) => void;
  rowId?: string;
}) {
  const p = useLibraryPopover("start");
  const { scope, commit, busy, error, fail } = useEdit(field);
  const [q, search] = useState("");
  const [replace, setReplace] = useState<number | null>();
  const [editing, edit] = useState<number>();
  const [name, rename] = useState("");
  const [color, paint] = useState("default");
  const spec = field.spec;
  if (!isChoice(spec)) return null;
  const multiple = spec.kind === "multiSelect";
  const selected = value ? value.split(",").map(Number) : [];
  const { options } = spec,
    view = field.presentation ?? {};
  const order = [
    ...new Set([...(view.order ?? []), ...options.map((_, i) => i)]),
  ].filter((i) => options[i] && !view.hidden?.includes(i));
  const norm = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  const match = options.findIndex((s) => norm(s) === norm(q));
  const visible = order.filter((i) => norm(options[i]).includes(norm(q)));
  const canAdd =
    scope && q.trim() && (match < 0 || view.hidden?.includes(match));
  function tag(i: number) {
    return (
      <span key={i} className="cv-choice-tag" data-color={view.colors?.[i]}>
        {options[i] ?? "Indisponível"}
      </span>
    );
  }
  function finish() {
    search("");
    if (manage) return;
    if (!multiple) p.close();
    else p.panel.current?.querySelector("input")?.focus();
  }
  function configure(i: number) {
    setReplace(undefined);
    rename(options[i]);
    paint(view.colors?.[i] ?? "default");
    edit(i);
    fail("");
  }
  function choose(i: number) {
    if (manage) {
      configure(i);
      return;
    }
    save(
      (selected.includes(i)
        ? selected.filter((j) => j !== i)
        : multiple
          ? [...selected, i]
          : [i]
      ).join(","),
    );
    finish();
  }
  function create() {
    const index = match < 0 ? options.length : match;
    if (index >= 100)
      return fail(
        "Limite de 100 opções atingido. Você pode reativar uma opção removida pelo nome.",
      );
    void commit(
      {
        spec: {
          ...spec!,
          options: match < 0 ? [...options, q.trim()] : options,
        } as typeof spec,
        presentation: {
          ...view,
          hidden: (view.hidden ?? []).filter((i) => i !== index),
        },
        ...(rowId ? { apply: { expected: value, index } } : {}),
      },
      () => {
        if (rowId || manage) finish();
        else choose(index);
      },
      rowId,
    );
  }
  function move(i: number, to: number) {
    const next = [...order];
    next.splice(order.indexOf(i), 1);
    next.splice(to, 0, i);
    void commit({ presentation: { ...view, order: next } }, () =>
      edit(undefined),
    );
  }
  const count = scope?.rows?.filter((row) =>
    row.cells[field.id]?.split(",").includes(String(editing)),
  ).length;
  const caption = selected.map((i) => options[i]).join(", ");
  return (
    <span className="cv-choice">
      {!manage && (
        <button
          type="button"
          ref={p.trigger}
          aria-label={label + " · " + (caption || "Selecionar")}
          aria-haspopup="dialog"
          aria-expanded={p.open}
          popoverTarget={p.id}
          onClick={(e) => {
            e.preventDefault();
            search("");
            edit(undefined);
            fail("");
            p.toggle("input");
          }}
        >
          {selected.length ? selected.map(tag) : "Selecionar"}
        </button>
      )}
      <div
        id={p.id}
        ref={p.panel}
        className={manage ? "prop-inline-options" : "library-popover prop-menu prop-choices"}
        role={manage ? "group" : "dialog"}
        aria-label={label}
        popover={manage ? undefined : "auto"}
        onToggle={p.sync}
        onKeyDown={(e) => {
          if (!manage) {
            e.stopPropagation();
            p.navigate(e);
          }
        }}
      >
        {editing === undefined ? (
          <>
            <div className="prop-search">
            <Search size={15} aria-hidden />
            <input
              placeholder={scope ? "Buscar ou criar opção…" : "Buscar opção…"}
              aria-label={"Buscar opções de " + field.label}
              value={q}
              maxLength={48}
              onChange={(e) => {
                search(e.target.value);
                fail("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (canAdd) create();
                  else if (visible.length)
                    choose(visible.includes(match) ? match : visible[0]);
                }
              }}
            />
            </div>
            {visible.map((i) => (
              <div
                className="prop-option"
                key={i}
                draggable={!!scope}
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.setData(
                    "application/x-orgmap-option-" + field.id,
                    String(i),
                  );
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const key = e.dataTransfer.getData(
                    "application/x-orgmap-option-" + field.id,
                  );
                  if (key && order.includes(+key)) move(+key, order.indexOf(i));
                }}
              >
                <button
                  type="button"
                  data-popover-option
                  aria-pressed={selected.includes(i)}
                  disabled={busy}
                  onClick={() => choose(i)}
                >
                  {tag(i)}
                  {selected.includes(i) && <Check size={14} />}
                </button>
                {scope && (
                  <button
                    type="button"
                    aria-label={"Editar opção " + options[i]}
                    onClick={() => configure(i)}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                )}
              </div>
            ))}
            {canAdd && (
              <button
                type="button"
                data-popover-option
                disabled={busy}
                onClick={create}
              >
                <Plus size={14} />
                Criar “{q.trim()}”
              </button>
            )}
            {!visible.length && !canAdd && (
              <small>Nenhuma opção encontrada.</small>
            )}
          </>
        ) : replace !== undefined ? (
          <>
            <small>
              Substituir {tag(editing)} em {count ?? "todos os"}{" "}
              {count === 1 ? "item" : "itens"} e remover a opção antiga.
            </small>
            {replace === null ? (
              <div className="expr-suggestions">
                {order
                  .filter((i) => i !== editing)
                  .map((i) => (
                    <button type="button" key={i} onClick={() => setReplace(i)}>
                      {tag(i)}
                    </button>
                  ))}
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void commit(
                    { replaceOption: { from: editing, to: replace } },
                    () => {
                      setReplace(undefined);
                      edit(undefined);
                    },
                  )
                }
              >
                Substituir por {tag(replace)}
              </button>
            )}
            <button type="button" onClick={() => setReplace(undefined)}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            <input
              aria-label="Nome da opção"
              autoFocus
              value={name}
              maxLength={48}
              onChange={(e) => rename(e.target.value)}
            />
            <div className="prop-colors">
              {Object.entries(palette).map(([id, title]) => (
                <button
                  key={id}
                  type="button"
                  data-color={id}
                  aria-label={title}
                  title={title}
                  aria-pressed={color === id}
                  onClick={() => paint(id)}
                >
                  {color === id && <Check size={14} />}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={busy || !name.trim()}
              onClick={() => {
                if (
                  options.some(
                    (o, i) => i !== editing && norm(o) === norm(name),
                  )
                )
                  return fail("Já existe uma opção com esse nome.");
                void commit(
                  {
                    spec: {
                      ...spec,
                      options: options.map((o, i) =>
                        i === editing ? name.trim() : o,
                      ),
                    },
                    presentation: {
                      ...view,
                      colors: options.map((_, i) =>
                        i === editing ? color : (view.colors?.[i] ?? "default"),
                      ),
                    },
                  },
                  () => edit(undefined),
                );
              }}
            >
              <Check size={15} />
              Salvar opção
            </button>
            <button
              type="button"
              disabled={!order.indexOf(editing)}
              onClick={() => move(editing, order.indexOf(editing) - 1)}
            >
              <ArrowUp size={15} />
              Mover para cima
            </button>
            <button
              type="button"
              disabled={order.at(-1) === editing}
              onClick={() => move(editing, order.indexOf(editing) + 1)}
            >
              <ArrowDown size={15} />
              Mover para baixo
            </button>
            {order.length > 1 && (
              <button type="button" onClick={() => setReplace(null)}>
                Substituir por…{" "}
                {count !== undefined && (
                  <small>
                    {count} {count === 1 ? "item" : "itens"}
                  </small>
                )}
              </button>
            )}
            <button
              type="button"
              disabled={!!count}
              onClick={() =>
                void commit(
                  {
                    presentation: {
                      ...view,
                      hidden: [...(view.hidden ?? []), editing],
                    },
                  },
                  () => edit(undefined),
                )
              }
            >
              <Trash2 size={15} />
              Remover opção
            </button>
            <button
              type="button"
              onClick={() => {
                edit(undefined);
                fail("");
              }}
            >
              Voltar
            </button>
          </>
        )}
        {error && <small role="alert">{error}</small>}
      </div>
    </span>
  );
}

export function PropertyMenu({ field, iconOnly = false }: { field: Field; iconOnly?: boolean }) {
  const p = useLibraryPopover("start");
  const { scope, commit, error, fail, busy } = useEdit(field);
  const [mode, show] = useState("main");
  const [name, rename] = useState(field.label);
  const [icons, queryIcons] = useState("");
  const [destination, preview] = useState<PropertySpec>();
  const cancelRename = useRef(false);
  const [prefix, setPrefix] = useState("");
  const kind = field.spec?.kind ?? "text";
  const view = field.presentation ?? {};
  const Icon =
    propertyIcons[
      view.icon && Object.hasOwn(propertyIcons, view.icon)
        ? (view.icon as keyof typeof propertyIcons)
        : kind
    ];
  const caption = (
    <>
      <Icon size={15} aria-hidden />
      <span className="prop-name">{field.label || "Sem nome"}</span>
    </>
  );
  if (!scope) return iconOnly ? null : <span>{caption}</span>;
  const conversions =
    mode === "preview"
      ? (scope.rows ?? []).flatMap((row) => {
          const value = row.cells[field.id];
          if (!value) return [];
          const next = convertCell(value, field.spec, destination);
          return [
            {
              id: row.id,
              name: row.name,
              value,
              next,
              invalid:
                next === undefined ||
                (!!next && !validPropertyCell(destination, next)),
            },
          ];
        })
      : [];
  const conflicts = conversions.filter((c) => c.invalid).length;
  function cellText(value: string, spec?: PropertySpec) {
    return isChoice(spec)
      ? value
          .split(",")
          .map((i) => spec.options[+i])
          .join(", ")
      : value;
  }
  function preference(next: Presentation) {
    void commit({ presentation: { ...view, ...next } });
  }
  return (
    <span className="prop-anchor">
      <button
        type="button"
        className="prop-label"
        ref={p.trigger}
        title={"Configurar " + field.label}
        aria-label={"Configurar " + field.label}
        aria-haspopup="dialog"
        aria-expanded={p.open}
        popoverTarget={p.id}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          show("main");
          fail("");
          cancelRename.current = false;
          rename(field.label);
          setPrefix(
            field.spec?.kind === "sequence" ? (field.spec.prefix ?? "") : "",
          );
          p.toggle("input");
        }}
      >
        {iconOnly ? <Settings2 size={15} aria-hidden /> : caption}
      </button>
      <div
        className="library-popover prop-menu prop-settings"
        popover="auto"
        id={p.id}
        ref={p.panel}
        role="dialog"
        aria-label={"Propriedade " + field.label}
        onClick={(e) => e.stopPropagation()}
        onToggle={p.sync}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape" || e.target instanceof HTMLButtonElement)
            p.navigate(e);
        }}
      >
        {p.open && (
          <>
            {mode !== "main" && (
              <button
                type="button"
                onClick={() => {
                  show("main");
                  fail("");
                }}
              >
                ‹ {field.label}
              </button>
            )}
            {mode === "options" ? (
              <ChoiceEditor
                field={field}
                value=""
                label={field.label}
                save={() => {}}
                manage
              />
            ) : mode === "preview" ? (
              <div className="expr-editor">
                <strong>
                  {labels[kind]} → {labels[destination?.kind ?? "text"]}
                </strong>
                <small>
                  {conversions.length}{" "}
                  {conversions.length === 1
                    ? "valor preenchido"
                    : "valores preenchidos"}{" "}
                  na base.
                </small>
                <output>
                  {[...conversions]
                    .sort((a, b) => Number(b.invalid) - Number(a.invalid))
                    .slice(0, 3)
                    .map((c) => (
                      <div key={c.id}>
                        <span>
                          {c.name || "Sem nome"} ·{" "}
                          {cellText(c.value, field.spec)}
                        </span>
                        <strong>
                          {c.invalid
                            ? "Incompatível"
                            : cellText(c.next ?? "", destination) || "Vazio"}
                        </strong>
                      </div>
                    ))}
                </output>
                {conflicts > 0 ? (
                  <small role="alert">
                    {conflicts}{" "}
                    {conflicts === 1
                      ? "valor incompatível. Ajuste o item"
                      : "valores incompatíveis. Ajuste os itens"}{" "}
                    antes de converter.
                  </small>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void commit(
                        {
                          spec: destination ?? null,
                          ...(isChoice(destination) && isChoice(field.spec)
                            ? { presentation: view }
                            : {}),
                        },
                        p.close,
                      )
                    }
                  >
                    Confirmar conversão
                  </button>
                )}
                <button type="button" onClick={() => show("type")}>
                  Escolher outro tipo
                </button>
              </div>
            ) : mode === "type" || mode === "config" ? (
              <>
                <small>
                  Alterar em toda a base. Valores incompatíveis bloqueiam a
                  mudança.
                </small>
                <PropertyCreation
                  replacing={field}
                  configureCurrent={mode === "config"}
                  fields={scope.fields.filter((f) => f.id !== field.id)}
                  add={(_, spec) => {
                    if (isChoice(spec) && isChoice(field.spec))
                      spec = { ...field.spec, kind: spec.kind };
                    if (
                      spec?.kind !== field.spec?.kind &&
                      scope.rows?.some((r) => r.cells[field.id])
                    ) {
                      preview(spec);
                      show("preview");
                      return true;
                    }
                    void commit(
                      {
                        spec: spec ?? null,
                        ...(isChoice(spec) && isChoice(field.spec)
                          ? { presentation: view }
                          : {}),
                      },
                      p.close,
                    );
                    return true;
                  }}
                />
              </>
            ) : mode === "icons" ? (
              <>
                <input
                  autoFocus
                  value={icons}
                  aria-label="Buscar ícone"
                  placeholder="Buscar ícone…"
                  onChange={(e) => queryIcons(e.target.value)}
                />
                <div className="prop-icons">
                  {Object.entries(propertyIcons)
                    .filter(([id]) =>
                      (id + " " + labels[id as keyof typeof labels])
                        .toLowerCase()
                        .normalize("NFD")
                        .replace(/\p{Diacritic}/gu, "")
                        .includes(
                          icons
                            .toLowerCase()
                            .normalize("NFD")
                            .replace(/\p{Diacritic}/gu, "")
                            .trim(),
                        ),
                    )
                    .map(([id, I]) => (
                      <button
                        type="button"
                        key={id}
                        title={labels[id as keyof typeof labels]}
                        aria-pressed={(view.icon ?? kind) === id}
                        aria-label={labels[id as keyof typeof labels]}
                        onClick={() => {
                          preference({ icon: id });
                          show("main");
                        }}
                      >
                        <I size={16} />
                      </button>
                    ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const { icon, ...rest } = view;
                    void commit({ presentation: rest }, () => show("main"));
                  }}
                >
                  Restaurar ícone padrão
                </button>
              </>
            ) : mode === "delete" ? (
              <>
                <small>
                  Excluir esta propriedade de toda a base? Colunas com valores
                  ou dependências serão preservadas.
                </small>
                <button
                  type="button"
                  onClick={() => void commit({ operation: "remove" }, p.close)}
                >
                  Confirmar exclusão
                </button>
              </>
            ) : (
              <>
                <div className="prop-option prop-identity">
                  <button
                    type="button"
                    aria-label="Trocar ícone"
                    onClick={() => {
                      queryIcons("");
                      show("icons");
                    }}
                  >
                    <Icon size={16} />
                  </button>
                  <input
                    autoFocus
                    aria-label="Nome da propriedade"
                    maxLength={48}
                    value={name}
                    onChange={(e) => rename(e.target.value)}
                    onBlur={() => {
                      if (cancelRename.current || busy) return;
                      if (name.trim() && name.trim() !== field.label)
                        void commit({ label: name.trim() });
                      else rename(field.label);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") cancelRename.current = true;
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void commit({ label: name.trim() }, p.close);
                      }
                    }}
                  />
                  {name !== field.label && (
                    <button
                      type="button"
                      aria-label="Salvar nome"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commit({ label: name.trim() })}
                    >
                      <Check size={15} />
                    </button>
                  )}
                </div>
                <button
                  data-popover-option
                  type="button"
                  onClick={() => show("type")}
                >
                  Alterar tipo <small>{labels[kind]}</small>
                  <ChevronRight size={14} />
                </button>
                {["formula", "lookup", "rollup", "relation"].includes(kind) && (
                  <button
                    type="button"
                    data-popover-option
                    onClick={() => show("config")}
                  >
                    Editar configuração
                    <ChevronRight size={14} />
                  </button>
                )}
                {isChoice(field.spec) && (
                  <button
                    type="button"
                    data-popover-option
                    onClick={() => show("options")}
                  >
                    Editar opções
                    <ChevronRight size={14} />
                  </button>
                )}
                {field.spec?.kind === "button" && (
                  <>
                    <ButtonActionSettings
                      spec={field.spec}
                      change={(spec) => void commit({ spec })}
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={!!view.confirm}
                        onChange={(e) =>
                          preference({ confirm: e.target.checked })
                        }
                      />
                      Confirmar antes de executar
                    </label>
                  </>
                )}
                {field.spec?.kind === "relation" && (
                  <>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!field.spec.multiple}
                        onChange={(e) => {
                          if (field.spec?.kind !== "relation") return;
                          const { multiple, ...link } = field.spec;
                          void commit({
                            spec: e.target.checked
                              ? { ...link, multiple: true }
                              : link,
                          });
                        }}
                      />
                      Permitir vários vínculos
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!view.reciprocal}
                        disabled={busy}
                        onChange={(e) => {
                          const { reciprocal, ...rest } = view;
                          void commit({
                            presentation: e.target.checked
                              ? {
                                  ...rest,
                                  reciprocal: field.label || "Relacionados",
                                }
                              : rest,
                          });
                        }}
                      />
                      Mostrar relação na outra base
                    </label>
                    {view.reciprocal && (
                      <>
                        <small>Nome na base de destino</small>
                        <input
                          key={view.reciprocal}
                          aria-label="Nome na base de destino"
                          maxLength={48}
                          defaultValue={view.reciprocal}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                            if (e.key === "Escape")
                              e.currentTarget.value = view.reciprocal!;
                          }}
                          onBlur={(e) => {
                            const value = e.currentTarget.value.trim();
                            if (value && value !== view.reciprocal)
                              preference({ reciprocal: value });
                            else e.currentTarget.value = view.reciprocal!;
                          }}
                        />
                      </>
                    )}
                  </>
                )}
                {kind === "person" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!view.single}
                      onChange={(e) => preference({ single: e.target.checked })}
                    />
                    Limitar a uma pessoa
                  </label>
                )}
                {kind === "date" && (
                  <div className="prop-formats">
                    {["short", "long"].map((format, i) => (
                      <button
                        type="button"
                        key={format}
                        aria-pressed={view.format === format}
                        onClick={() => preference({ format })}
                      >
                        {i ? "Por extenso" : "Numérica"}
                      </button>
                    ))}
                  </div>
                )}
                {kind === "number" && (
                  <>
                    <div className="prop-formats">
                      {["decimal", "percent", "BRL", "USD", "EUR"].map(
                        (format, i) => (
                          <button
                            type="button"
                            key={format}
                            aria-pressed={(view.format ?? "decimal") === format}
                            onClick={() => preference({ format })}
                          >
                            {["123", "%", "R$", "$", "€"][i]}
                          </button>
                        ),
                      )}
                    </div>
                    <label>
                      Casas decimais
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={view.digits ?? 2}
                        onChange={(e) =>
                          preference({ digits: Number(e.target.value) })
                        }
                      />
                    </label>
                  </>
                )}
                {kind === "sequence" && (
                  <div className="prop-prefix">
                    <label htmlFor={p.id+"-prefix"}>Prefixo do ID</label>
                    <input id={p.id+"-prefix"}
                      value={prefix}
                      maxLength={20}
                      onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void commit(
                          {
                            spec: {
                              kind: "sequence",
                              ...(prefix ? { prefix } : {}),
                            },
                          },
                          p.close,
                        )
                      }
                    >
                      Aplicar prefixo
                    </button>
                  </div>
                )}
                <hr />
                {scope.hide && (
                  <button
                    type="button"
                    data-popover-option
                    onClick={() => {
                      p.close();
                      scope.hide?.(field.id);
                    }}
                  >
                    <EyeOff size={15} />
                    Ocultar nesta página
                  </button>
                )}
                {(["up", "down", "duplicate"] as const).map((operation, i) => (
                  <button
                    type="button"
                    data-popover-option
                    key={operation}
                    disabled={busy}
                    onClick={() => void commit({ operation }, p.close)}
                  >
                    {i === 0 ? (
                      <ArrowUp size={15} />
                    ) : i === 1 ? (
                      <ArrowDown size={15} />
                    ) : (
                      <Copy size={15} />
                    )}
                    {
                      [
                        "Mover para cima",
                        "Mover para baixo",
                        "Duplicar propriedade",
                      ][i]
                    }
                  </button>
                ))}
                <button
                  type="button"
                  data-popover-option
                  className="prop-delete"
                  onClick={() => show("delete")}
                >
                  <Trash2 size={15} />
                  Excluir propriedade
                </button>
              </>
            )}
            {error && <small role="alert">{error}</small>}
          </>
        )}
      </div>
    </span>
  );
}
