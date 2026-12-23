import { useLibraryPopover } from "./LibraryPopover";
import { itemLayoutFor, itemDisplayGroups } from "./CollectionLayout";
import { paths } from "./metadata";
import { PropertyMenu, PropertyScope } from "./PropertyEditor";
import { AutomationOrigin } from "./ButtonAutomations";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  CircleDot,
  MapPin,
  SlidersHorizontal,
  Plus,
} from "lucide-react";
import {
  type BaseItemOrigin,
  baseReturnRoute,
  rememberedBaseView,
} from "./BaseItemRoute";
import { RecordContext } from "./RecordContext";
import {
  PropertyCell,
  propertyIcons,
  PropertyCreation,
} from "./CollectionProperty";
import { InlinePeriod } from "./CollectionGallery";
import { PlaceInput } from "./CollectionMap";
import {
  statusValue,
  type CollectionData,
  type Row,
  type StatusOption,
} from "./CollectionData";
import { StatusPicker, type StatusChange } from "./StatusPicker";
import { RelationScope, IncomingRelations } from "./CollectionRelations";
import { useLibraryCollections } from "./RelationLibrary";
import {
  filesPerCell,
  parseRelationAddress,
  type ButtonSpec,
} from "../../../../packages/contracts/collection-property";
import { buttonAutomationPath } from "./ButtonAutomations";
import { service } from "./model";
import type { FeatureContext } from "../../feature-contract";
import type { RecordProperty } from "./RecordProperties";
import { readItemPropertyLayout } from "../../../../packages/contracts/page-studio";
import { usePageStyle } from "./PageStudio";
import { ItemPropertyOrganizer } from "./ItemPropertyOrganizer";
import "./base-item-fields.css";

type Fields = {
  source: CollectionData;
  rowId: string;
  locked: boolean;
  metadata?: RecordProperty;
};
type Edit = { expected: string; value: string };
const collapsedPanels = new WeakMap<FeatureContext["session"], Set<string>>();
const auditKinds = new Set(["createdAt", "createdBy", "editedAt", "editedBy"]);

function fieldValue(row: Row, field: string) {
  if (field === "status" || field === "period" || field === "location")
    return row[field] ?? "";
  return row.cells[field] ?? "";
}

export function BaseItemFields({
  origin,
  pageId,
  close,
  onSavePending,
}: {
  origin: BaseItemOrigin;
  pageId: string;
  close?: () => void;
  onSavePending?: (pending: boolean) => void;
}) {
  const scope = useContext(RecordContext)!;
  const style = usePageStyle(scope.rootDoc);
  const { context } = scope;
  const api = service(context);
  const heading = useId();
  const bodyId = useId();
  const panelKey =
    context.organizationId +
    ":" +
    context.bootstrap.membership.id +
    ":" +
    pageId;
  const [expanded, setExpanded] = useState(
    () => !collapsedPanels.get(context.session)?.has(panelKey),
  );
  const [editingField, focusField] = useState<string>();
  const [reveal, toggleEmpty] = useState(false);
  const creation = useLibraryPopover("start");
  const [organizing, setOrganizing] = useState(false);
  const canOrganize = !scope.rooms.find((room) => room.id === pageId)?.locked;
  const url = "/rooms/" + origin.roomId + "/records/" + origin.path + "/fields";
  const [data, setData] = useState<Fields>();
  const [drafts, setDrafts] = useState<Record<string, Edit>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const queued = useRef(new Map<string, Edit>());
  const draftsRef = useRef<Record<string, Edit>>({});
  const running = useRef(Promise.resolve());
  const pending = useRef(0);
  const saveFailed = useRef(false);
  const generation = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  const active = useRef(false);
  const [reload, refresh] = useState(0);
  const collectionPath = origin.path.split(".").slice(0, -1).join(".");
  const returnState = rememberedBaseView(
    context,
    origin.roomId,
    collectionPath,
  );
  const viewLabel = returnState?.label;
  const source = data?.source;
  const storedRow = source?.rows.find((row) => row.id === data?.rowId);
  const row = storedRow && {
    ...storedRow,
    cells: { ...storedRow.cells },
  };
  if (row) {
    for (const [field, edit] of Object.entries(drafts)) {
      if (field === "status") row.status = edit.value as Row["status"];
      else if (field === "period" || field === "location")
        row[field] = edit.value || undefined;
      else row.cells[field] = edit.value;
    }
  }
  const directory = useLibraryCollections(
    useMemo(() => new Map<string, CollectionData>(), []),
    !!source,
    source?.fields
      .flatMap((field) =>
        field.spec?.kind === "lookup" ? [field.spec.fieldId] : [],
      )
      .join(","),
  );
  const collections = useMemo(() => {
    const all = new Map(directory);
    for (const [key, value] of directory) {
      const address = parseRelationAddress(key);
      const fields = value.fields.map((field) => {
        const spec = field.spec;
        if (spec?.kind !== "relation" || !spec.collectionId) return field;
        const dest = parseRelationAddress(spec.collectionId);
        return dest?.roomId === origin.roomId
          ? { ...field, spec: { ...spec, collectionId: dest.collectionId } }
          : field;
      });
      all.set(key, { ...value, fields });
      if (address?.roomId === origin.roomId) {
        all.delete(key);
        all.set(address.collectionId, { ...value, fields });
      }
    }
    if (source) all.set(origin.collectionId, source);
    return all;
  }, [directory, origin.roomId, origin.collectionId, source]);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      void flush();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      if (pending.current || queued.current.size) {
        timer = setTimeout(load, 3500);
        return;
      }
      const version = generation.current;
      try {
        const result = await api.get<Fields>(
          url + "?pageId=" + pageId,
          controller.signal,
        );
        if (!controller.signal.aborted && generation.current === version) {
          setData(result);
          if (!saveFailed.current) setError("");
        }
      } catch {
        if (!controller.signal.aborted && generation.current === version) {
          setData(undefined);
          setError("Os campos da base estão indisponíveis.");
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 3500);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, pageId, reload]);

  function flush() {
    clearTimeout(debounce.current);
    const edits = [...queued.current];
    queued.current.clear();
    if (!edits.length) return running.current;
    pending.current++;
    running.current = running.current.then(async () => {
      let failed = false;
      for (const [field, edit] of edits) {
        try {
          await api.post(url, { pageId, field, ...edit }, crypto.randomUUID());
          if (active.current) {
            setData(
              (previous) =>
                previous && {
                  ...previous,
                  source: {
                    ...previous.source,
                    rows: previous.source.rows.map((row) => {
                      if (row.id !== previous.rowId) return row;
                      if (field === "status")
                        return {
                          ...row,
                          status: edit.value as Row["status"],
                          stage: undefined,
                        };
                      if (field === "period" || field === "location")
                        return { ...row, [field]: edit.value || undefined };
                      return {
                        ...row,
                        cells: { ...row.cells, [field]: edit.value },
                      };
                    }),
                  },
                },
            );
          }
        } catch {
          failed = true;
        } finally {
          if (draftsRef.current[field] === edit)
            delete draftsRef.current[field];
        }
      }
      pending.current--;
      if (active.current) {
        setDrafts({ ...draftsRef.current });
        if (failed) {
          saveFailed.current = true;
          setError(
            "Um campo mudou ou não pôde ser salvo. Atualize os valores e tente novamente.",
          );
        }
        if (!pending.current && !queued.current.size) {
          setSaving(false);
          onSavePending?.(false);
        }
      }
    });
    return running.current;
  }

  function save(field: string, value: string) {
    if (!storedRow || data?.locked || saveFailed.current) return false;
    const existing = draftsRef.current[field];
    const previous = existing?.value ?? fieldValue(storedRow, field);
    if (previous === value) return true;
    const edit = {
      expected: queued.current.get(field)?.expected ?? previous,
      value,
    };
    queued.current.set(field, edit);
    draftsRef.current[field] = edit;
    generation.current++;
    setDrafts({ ...draftsRef.current });
    setSaving(true);
    onSavePending?.(true);
    setError("");
    clearTimeout(debounce.current);
    debounce.current = setTimeout(flush, 240);
    return true;
  }

  async function run(fieldId: string, spec: ButtonSpec) {
    if (!row) return;
    if (spec.action === "open") {
      document
        .querySelector<HTMLElement>(".collab-page-content .tiptap")
        ?.focus();
      return;
    }
    if (spec.action !== "automation") {
      save("status", spec.action);
      return;
    }
    if (origin.path.split(".").length !== 2) {
      context.notify(
        "A automação está disponível na base compartilhada de origem.",
      );
      return;
    }
    await flush();
    if (saveFailed.current) return;
    try {
      const { statuses } = await api.post<{ statuses: string[] }>(
        buttonAutomationPath(origin.roomId, origin.collectionId) + "/run",
        { rowId: row.id, fieldId, automationId: spec.automationId },
        crypto.randomUUID(),
      );
      context.notify(
        !statuses.length
          ? "O item não atende às condições da automação."
          : statuses.includes("unavailable")
            ? "Um destino da automação está indisponível."
            : statuses.includes("pending")
              ? "Automação enviada para execução."
              : "Execução registrada no histórico da base.",
      );
    } catch {
      context.notify("Não foi possível executar a automação.");
    }
  }

  const customFields = source?.fields ?? [];
  const properties = [
    { id: "status", label: "Status", Icon: CircleDot },
    { id: "period", label: "Período", Icon: CalendarDays },
    ...(source?.rows.some((record) => record.location)
      ? [{ id: "location", label: "Localização", Icon: MapPin }]
      : []),
    ...[
      ...customFields.filter(
        (field) => !auditKinds.has(field.spec?.kind ?? ""),
      ),
      ...customFields.filter((field) => auditKinds.has(field.spec?.kind ?? "")),
    ].map((field) => ({
      id: field.id,
      label: field.label,
      Icon: propertyIcons[field.spec?.kind ?? "text"],
    })),
  ];
  const byId = new Map(properties.map((property) => [property.id, property]));
  const savedLayout = readItemPropertyLayout(style.get("itemProperties"));
  const layout = itemLayoutFor(
    [...byId.keys()],
    savedLayout,
    source?.itemLayout,
  );
  const groups = itemDisplayGroups(
    layout,
    (id) => {
      if (!row) return true;
      if (id === editingField) return false;
      const field = customFields.find((f) => f.id === id);
      const kind = field?.spec?.kind;
      if (
        kind &&
        [
          "button",
          "sequence",
          "formula",
          "lookup",
          "rollup",
          "checkbox",
          ...auditKinds,
        ].includes(kind)
      )
        return false;
      if (kind === "duration") return !row.period;
      return !fieldValue(row, id).trim();
    },
    reveal,
  );

  async function changeStatus(change: StatusChange, field?: string) {
    if (!row || data?.locked || saveFailed.current) throw Error("Unavailable");
    onSavePending?.(true);
    await flush();
    pending.current++;
    onSavePending?.(true);
    generation.current++;
    try {
      const choice = await api.post<StatusOption>(
        url.replace(/\/fields$/, "/status-choice"),
        {
          ...change,
          pageId,
          ...(field ? { field } : {}),
          expected: field
            ? (row.cells[field] ?? "")
            : statusValue(row, source?.statusOptions),
        },
        crypto.randomUUID(),
      );
      setData(
        (previous) =>
          previous && {
            ...previous,
            source: {
              ...previous.source,
              statusOptions:
                choice.id &&
                choice.id !== choice.phase &&
                !previous.source.statusOptions?.some(
                  (option) => option.id === choice.id,
                )
                  ? [...(previous.source.statusOptions ?? []), choice]
                  : previous.source.statusOptions,
              rows: previous.source.rows.map((row) =>
                row.id !== previous.rowId
                  ? row
                  : field
                    ? { ...row, cells: { ...row.cells, [field]: choice.id } }
                    : {
                        ...row,
                        status: choice.phase,
                        stage:
                          choice.id === choice.phase ? undefined : choice.id,
                      },
              ),
            },
          },
      );
    } finally {
      pending.current--;
      if (!pending.current) onSavePending?.(false);
    }
  }

  function renderValue(
    id: string,
    row: Row,
    source: CollectionData,
    metadata?: RecordProperty,
  ) {
    if (id === "status")
      return (
        <StatusPicker
          label="Status"
          options={source.statusOptions}
          value={statusValue(row, source.statusOptions)}
          canCreate
          onChange={(change) => changeStatus(change)}
        />
      );
    if (id === "period")
      return (
        <InlinePeriod
          row={row}
          label="Período"
          save={(_, __, period) => save("period", period ?? "")}
        />
      );
    if (id === "location")
      return (
        <PlaceInput
          row={row}
          label="Localização"
          save={(value) => save("location", value ?? "")}
        />
      );
    const field = customFields.find((field) => field.id === id)!;
    if (field.spec?.kind === "status")
      return (
        <StatusPicker
          label={field.label}
          value={row.cells[id] ?? ""}
          options={source.statusOptions}
          allowEmpty
          canCreate
          onChange={(change) => changeStatus(change, id)}
        />
      );
    return (
      <PropertyCell
        field={field}
        row={row}
        rows={source.rows}
        label={field.label}
        value={row.cells[id] ?? ""}
        metadata={metadata}
        save={(value) => save(id, value)}
        afterSequence={() => refresh((n) => n + 1)}
        beforeSequence={async () => {
          await flush();
          return !saveFailed.current;
        }}
        onAction={(spec) => run(id, spec)}
        changeFile={(file, add) => {
          const value = draftsRef.current[id]?.value ?? row.cells[id] ?? "";
          const ids = value ? value.split(",") : [];
          const next = add
            ? [...new Set([...ids, file])]
            : ids.filter((existing) => existing !== file);
          return next.length <= filesPerCell && save(id, next.join(","));
        }}
      />
    );
  }
  function renderField(id: string) {
    if (!row || !source) return null;
    const { Icon, label } = byId.get(id)!;
    const custom = customFields.find((field) => field.id === id);
    const kind = custom?.spec?.kind;
    return (
      <div
        key={id}
        className="ci-line"
        onFocusCapture={() => focusField(id)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) focusField(undefined);
        }}
        data-property-kind={kind}
        data-audit={auditKinds.has(kind ?? "") || undefined}
      >
        {custom ? (
          <PropertyMenu field={custom} />
        ) : (
          <span>
            <Icon size={15} aria-hidden />
            {label}
          </span>
        )}
        {renderValue(id, row, source, data?.metadata)}
      </div>
    );
  }
  return (
    <section
      className="base-item-fields"
      aria-labelledby={heading}
      data-item-panel={
        (layout.panel && expanded && !organizing && !!row) || undefined
      }
    >
      <header>
        <h2 id={heading}>
          <button
            type="button"
            className="base-item-toggle"
            aria-controls={bodyId}
            aria-expanded={expanded}
            onClick={() => {
              const panels =
                collapsedPanels.get(context.session) ?? new Set<string>();
              if (expanded) panels.add(panelKey);
              else panels.delete(panelKey);
              collapsedPanels.set(context.session, panels);
              setExpanded(!expanded);
            }}
          >
            <ChevronDown size={15} aria-hidden="true" /> Propriedades
          </button>
        </h2>
        {expanded && row && canOrganize && (
          <button
            type="button"
            className="base-item-organize"
            aria-pressed={organizing}
            aria-label={
              organizing ? "Concluir organização" : "Organizar propriedades"
            }
            title={
              organizing ? "Concluir organização" : "Organizar propriedades"
            }
            onClick={() => {
              setOrganizing(!organizing);
            }}
          >
            {organizing ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <SlidersHorizontal size={16} aria-hidden="true" />
            )}
          </button>
        )}
        {!close && (
          <button
            type="button"
            className="base-item-return"
            onClick={async () => {
              await flush();
              if (active.current && !saveFailed.current)
                context.navigate(baseReturnRoute(origin, returnState));
            }}
          >
            <ArrowLeft size={15} aria-hidden="true" />{" "}
            {viewLabel ? "Voltar à vista " + viewLabel : "Voltar à base"}
          </button>
        )}
      </header>
      <div id={bodyId} hidden={!expanded}>
        {data && source && row ? (
          <RelationScope.Provider
            value={{
              id: origin.collectionId,
              collections,
              open: async (link) => {
                await flush();
                if (saveFailed.current) return;
                const target = parseRelationAddress(link.collectionId);
                const parent = target
                  ? ""
                  : origin.path.split(".").slice(0, -2).join(".");
                const path = [
                  parent,
                  target?.collectionId ?? link.collectionId,
                  link.rowId,
                ]
                  .filter(Boolean)
                  .join(".");
                context.navigate(
                  paths.pages +
                    "/" +
                    (target?.roomId ?? origin.roomId) +
                    "?record=" +
                    path,
                );
              },
            }}
          >
            <AutomationOrigin.Provider
              value={origin.path.split(".").length === 2 ? origin.roomId : ""}
            >
              <PropertyScope.Provider
                value={
                  data.locked
                    ? null
                    : {
                        fields: source.fields,
                        rows: source.rows,
                        hide: canOrganize
                          ? (id) =>
                              style.set(
                                "itemProperties",
                                JSON.stringify({
                                  ...layout,
                                  hidden: [...layout.hidden, id],
                                }),
                              )
                          : undefined,
                        async update(edit) {
                          if (
                            "before" in edit &&
                            canOrganize &&
                            (edit.operation === "up" ||
                              edit.operation === "down")
                          ) {
                            const order = [...layout.order];
                            const i = order.indexOf(edit.before.id);
                            if (i < 0) return "A propriedade mudou.";
                            order.splice(i, 1);
                            order.splice(
                              Math.max(
                                0,
                                i + (edit.operation === "up" ? -1 : 1),
                              ),
                              0,
                              edit.before.id,
                            );
                            style.set(
                              "itemProperties",
                              JSON.stringify({ ...layout, order }),
                            );
                            return;
                          }
                          onSavePending?.(true);
                          await flush();
                          if (saveFailed.current)
                            return "Há alterações pendentes.";
                          pending.current++;
                          generation.current++;
                          onSavePending?.(true);
                          try {
                            const result = await api.post<{
                              source?: CollectionData;
                              error?: string;
                            }>(
                              url.replace(/fields$/, "property"),
                              { pageId, edit },
                              crypto.randomUUID(),
                            );
                            if (result.source)
                              setData(
                                (prev) =>
                                  prev && { ...prev, source: result.source! },
                              );
                            return result.error;
                          } finally {
                            pending.current--;
                            if (!pending.current) onSavePending?.(false);
                          }
                        },
                      }
                }
              >
                {organizing && canOrganize ? (
                  <ItemPropertyOrganizer
                    fields={layout.order.map((id) => byId.get(id)!)}
                    layout={layout}
                    shared={source.itemLayout}
                    onApplied={() => {
                      style.delete("itemProperties");
                      setOrganizing(false);
                      context.notify("Layout aplicado à base.");
                    }}
                    label="Ordenar e mostrar propriedades"
                    change={(next) =>
                      style.set("itemProperties", JSON.stringify(next))
                    }
                    reset={() => style.delete("itemProperties")}
                  />
                ) : (
                  <>
                    <fieldset
                      aria-label="Propriedades do item"
                      disabled={data.locked || saveFailed.current}
                    >
                      {[...groups.pinned, ...groups.ungrouped].map(renderField)}
                      {!groups.visible.length && (
                        <p role="status">
                          Todas as propriedades estão ocultas.
                        </p>
                      )}
                    </fieldset>
                    {groups.sections.map((section, i) => (
                      <details
                        className="bio-group"
                        key={i + ":" + section.name}
                        open={!section.collapsed}
                      >
                        <summary>
                          <ChevronDown size={14} />
                          {section.name}
                          <small>{section.fields.length}</small>
                        </summary>
                        <fieldset
                          aria-label={section.name}
                          disabled={data.locked || saveFailed.current}
                        >
                          {section.fields.map(renderField)}
                        </fieldset>
                      </details>
                    ))}
                    {!!groups.omitted.length && (
                      <button
                        type="button"
                        className="bio-reveal"
                        aria-pressed={reveal}
                        onClick={() => toggleEmpty(!reveal)}
                      >
                        {reveal
                          ? "Ocultar campos vazios"
                          : "Mostrar campos vazios (" +
                            groups.omitted.length +
                            ")"}
                      </button>
                    )}
                    <IncomingRelations rowId={row.id} />
                  </>
                )}
                {!data.locked && (
                  <PropertyScope.Consumer>
                    {(scope) =>
                      scope && (
                        <>
                          <button
                            type="button"
                            className="bio-add"
                            ref={creation.trigger}
                            aria-haspopup="dialog"
                            aria-controls={creation.id}
                            aria-expanded={creation.open}
                            popoverTarget={creation.id}
                            onClick={(event) => {
                              event.preventDefault();
                              creation.toggle("input");
                            }}
                          >
                            <Plus size={14} aria-hidden="true" />
                            Adicionar propriedade
                          </button>
                          <div
                            className="library-popover bio-create"
                            popover="auto"
                            id={creation.id}
                            ref={creation.panel}
                            role="dialog"
                            aria-label="Adicionar propriedade"
                            onToggle={creation.sync}
                            onKeyDown={creation.navigate}
                          >
                            {creation.open && (
                              <PropertyCreation
                                item
                                fields={source.fields}
                                add={(label, spec, named) => {
                                  if (
                                    !named &&
                                    (spec?.kind === "relation" ||
                                      spec?.kind === "rollup")
                                  )
                                    label =
                                      (spec.kind === "relation"
                                        ? "Relação "
                                        : "Agregação ") +
                                      (source.fields.length + 1);
                                  void scope
                                    .update({ create: { label, spec } })
                                    .then((problem) => {
                                      if (problem) context.notify(problem);
                                      else {
                                        creation.close();
                                        setOrganizing(false);
                                      }
                                    })
                                    .catch(() =>
                                      context.notify(
                                        "Não foi possível adicionar a propriedade.",
                                      ),
                                    );
                                  return true;
                                }}
                              />
                            )}
                          </div>
                        </>
                      )
                    }
                  </PropertyScope.Consumer>
                )}
              </PropertyScope.Provider>
            </AutomationOrigin.Provider>
          </RelationScope.Provider>
        ) : (
          !error && <p role="status">Carregando campos da base…</p>
        )}
      </div>
      {saving && <p role="status">Salvando campos da base…</p>}
      {error && (
        <p role="status">
          {error}{" "}
          <button
            type="button"
            onClick={() => {
              saveFailed.current = false;
              setError("");
              refresh((value) => value + 1);
            }}
          >
            Atualizar
          </button>
        </p>
      )}
    </section>
  );
}
