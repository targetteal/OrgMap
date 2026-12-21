import { ProtectRecord } from "./ProtectRecord";
import { ResponseGrants } from "./ResponseOnlyForm";
import { parseRelationAddress } from "../../../../packages/contracts/collection-property";
import { useLibraryCollections } from "./RelationLibrary";
import { paths } from "./metadata";
import { RecordLink, useLinkedRecord } from "./RecordLink";
import { DuplicateCollection } from "./DuplicateCollection";
import { createPortal } from "react-dom";
import { useRecordWorkspace, itemSequence, ItemControls, RecordHost, recordPageRoute, isRecordPage } from "./CollectionPeek";
import { rollupLabel } from "./CollectionRollup";
import { periodLabel } from "./timelinePeriod";
import { CollectionItem, ownerField } from "./CollectionItem";
import {
  CollectionTrash,
  CollectionTrashConfirmation,
  deleteTrashedItem,
  setItemTrashed,
  trashItemName,
  type TrashTarget,
} from "./CollectionTrash";
import { RecordContext, recordPath } from "./RecordContext";
import {
  RelationScope,
  usePageCollections,
  relationRows,
  type ItemLink,
} from "./CollectionRelations";
import { fitsCollectionCopy } from "./CollectionCapacity";
import { CollectionCalendar } from "./CollectionCalendar";
import { defaultDate } from "./calendarRange";
import { TableScope } from "./TablePreferences";
import { CollectionTable, type CollectionTableActions } from "./CollectionTable";
import { downloadCsv } from "./TableCsv";
import { useLibraryPopover } from "./LibraryPopover";
import { openDatabaseAutomations } from "./BaseAutomations";
import {
  PropertySettings,
  PropertyCell,
  fieldValue,
} from "./CollectionProperty";
import type { PropertySpec } from "../../../../packages/contracts/collection-property";
import { CollectionForm } from "./CollectionForm";
import { CollectionMap } from "./CollectionMap";
import { CollectionViews, layouts } from "./CollectionViews";
import { SavedViews } from "./SavedViews";
import {
  validView,
  type ViewConfig,
} from "../../../../packages/contracts/collection-views";
import { Node, type Editor, type Range } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import {
  SlidersHorizontal,
  ArrowUpDown,
  ListFilter,
  ChevronDown,
  Plus,
  Search,
  Trash2,
  X,
  Ellipsis, Download, ClipboardList, Zap,
  ArrowUpRight, Unlink,
} from "lucide-react";
import { useContext, useEffect, useId, useLayoutEffect, useState, useRef } from "react";
import * as Y from "yjs";
import {
  childMap,
  collectionLimits,
  collectionTextSize,
  fitsCollectionText,
  collectionNode,
  collectionStore,
  isStatus,
  newCollection,
  parseCollection,
  readCollection,
  statuses,
  uuid,
  writeCollection,
  type CollectionData,
  type Field,
  type Row,
  type Status,
} from "./CollectionData";
import "./collection.css";
import "./database.css";

const mime = "application/x-orgmap-collection+json";
const payloadLimit = 2_000_000;

export function insertCollection(
  editor: Editor,
  range: Range,
  doc: Y.Doc,
  notify: (message: string) => void,
  layout: ViewConfig["layout"] = "table",
) {
  if (collectionStore(doc).size >= collectionLimits.collections) {
    notify("Esta página atingiu o limite de 12 bases de dados.");
    return false;
  }
  const views = doc.getMap<Y.Map<unknown>>("collectionViews");
  if(layout!=="table" && views.size>=80){
    notify("Esta página atingiu o limite de vistas. Remova uma vista antes de inserir outra.");
    return false;
  }
  const id = crypto.randomUUID();
  let inserted = false;
  doc.transact(() => {
      // A saved view keyed by its own database ID defines the opening layout.
      if(layout!=="table")views.set(id,new Y.Map<unknown>(Object.entries({
        collectionId:id, name:layouts.find(l=>l[0]===layout)![1],layout,status:"",sort:"rank",
      })));
    inserted = editor
      .chain()
      .focus()
      .deleteRange(range)
      .insertContent([
        { type: collectionNode, attrs: { id } },
        { type: "paragraph" },
      ])
      .run();
    if (inserted) {
      writeCollection(doc, id, newCollection());
    } else views.delete(id);
  });
  return inserted;
}

function CollectionBlock({ node, extension }: NodeViewProps) {
  const { doc, notify } = extension.options as {
    doc: Y.Doc;
    notify: (text: string) => void;
  };
  function permits(delta: number) {
    if (fitsCollectionText(doc, delta)) return true;
    notify(
      "A página atingiu o limite de texto das bases de dados. Reduza o conteúdo ou use outra página.",
    );
    return false;
  }
  function setText(
    target: Y.Map<unknown> | undefined,
    key: string,
    value: string,
  ) {
    if (!target) return;
    const previous = target.get(key);
    if (
      permits(
        value.length - (typeof previous === "string" ? previous.length : 0),
      )
    )
      target.set(key, value);
  }
  const id = typeof node.attrs.id === "string" ? node.attrs.id : "";
  const [configure, setConfigure] = useState(false);
  const [trail, follow] = useState<ItemLink[]>([]);
  const localCollections = usePageCollections(doc);
  const collections = useLibraryCollections(localCollections, configure || !!trail.length);
  const record = useContext(RecordContext);
  const collection = collectionStore(doc).get(id);
  const [view, setView] = useState<ViewConfig["layout"]>(() => {
    const config = doc.getMap<Y.Map<unknown>>("collectionViews").get(id)?.toJSON();
    return validView(config) && config.collectionId===id ? config.layout : "table";
  });
  const [selectedTab, tab] = useState("");
  const filterKey=selectedTab?"saved:"+selectedTab:view
  const [filters, filter] = useState<
    Partial<
      Record<
        string,
        {
          query: string;
          status: ViewConfig["status"];
          sort: ViewConfig["sort"];
        }
      >
    >
  >({});
  const {
    query = "",
    status: statusFilter = "",
    sort = "rank",
  } = filters[filterKey] ?? {};
  const setQuery = (query: string) =>
    filter((old) => ({
      ...old,
      [filterKey]: { status: statusFilter, sort, query },
    }));
  const setStatusFilter = (status: ViewConfig["status"]) =>
    filter((old) => ({ ...old, [filterKey]: { query, sort, status } }));
  const [gallerySizes, sizeGallery] = useState<Record<string, string>>({});
  const [galleryHidden, hideGallery] = useState<Record<string, string[]>>({});
  const [cover, setCover] = useState("");
  const apply = ({ layout, status, sort, cover }: ViewConfig, key:string, restore=false) => {
    if (layout === "gallery") setCover(cover ?? "");
    setView(layout);
    choose(false);
    searching(false)
    const target="saved:"+key
    filter(old=>restore&&old[target]?old:{...old,[target]:{query:"",sort,status}})
  };
  const [calendarDate, selectDate] = useState<string>();

  const order = useRef<string[]>([]);
  const returnTo = useRef<HTMLElement | null>(null);
  const [linking, link] = useState(false);
  const [targetPage, selectPage] = useState("");
  function edit(rowId?: string) {
    const pageId = rowId && records?.get(rowId)?.get("pageId");
    if (typeof pageId === "string") {
      if (record?.rooms.some(r => r.id === pageId && r.kind === "page")) record.open(pageId);
      else notify("Página indisponível.");
      return;
    }
    if (rowId) {
      order.current = visible.map((r) => r.id);
      returnTo.current = document.activeElement as HTMLElement | null;
    }
    follow(rowId ? [{ collectionId: id, rowId }] : []);
  }
  const active = trail.at(-1);
  const currentId = active?.collectionId ?? id;
  const currentData = collections.get(currentId);
  const currentRecords = childMap(collectionStore(doc).get(currentId), "rows");
  const item = currentData?.rows.find((r) => r.id === active?.rowId);
  const prior = trail
    .slice(0, -1)
    .filter((link) =>
      collections.get(link.collectionId)?.rows.some((r) => r.id === link.rowId),
    );
  const previous = prior.at(-1);
  function open(link: ItemLink) {
    const row = collections.get(link.collectionId)?.rows.find(row => row.id === link.rowId);
    if (!row) return;
    const address = parseRelationAddress(link.collectionId);
    if (row.protectedRoomId && record && !record.path) {
      const path = recordPath(undefined, address?.collectionId ?? link.collectionId, row.id);
      record.context.navigate(paths.pages + "/" + row.protectedRoomId + "?record=" + path);
      return;
    }
    if (address) {
      if (record && !record.path) {
        const path = recordPath(undefined, address.collectionId, link.rowId);
        record.context.navigate(paths.pages + "/" + address.roomId + "?record=" + path);
      }
      return;
    }
    follow((old) => [...old.slice(-39), link]);
  }
  const detail = useRef<HTMLElement>(null);
  const panelId = useId();
  const expandedRoute = useRef<string | undefined>(undefined);
  const [expandTools, expand] = useState(false);
  const [choosing, choose] = useState(false);
  const chooser=useRef<HTMLButtonElement>(null)
  const choices=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!choosing)return
    const list=choices.current
    list?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({preventScroll:true})
    const dismiss=(e:Event)=>{
      if(e.target instanceof window.Node&&!list?.contains(e.target)&&!chooser.current?.contains(e.target))choose(false)
    }
    document.addEventListener("pointerdown",dismiss,true)
    document.addEventListener("focusin",dismiss)
    return ()=>{
      document.removeEventListener("pointerdown",dismiss,true)
      document.removeEventListener("focusin",dismiss)
    }
  },[choosing])
  const searchBox=useRef<HTMLInputElement>(null)
  const searchTrigger=useRef<HTMLButtonElement>(null)
  const tabsRef=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const strip=tabsRef.current
    const active=strip?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if(!strip||!active)return
    const bounds=strip.getBoundingClientRect()
    const rect=active.getBoundingClientRect()
    if(rect.left<bounds.left)strip.scrollLeft+=rect.left-bounds.left
    else if(rect.right>bounds.right)strip.scrollLeft+=rect.right-bounds.right
  },[selectedTab,view])
  const [showSearch, searching] = useState(false);

  const viewStore = doc.getMap<Y.Map<unknown>>("collectionViews");
  const [, refreshViews] = useState(0);
  useEffect(() => {
    const refresh = () => refreshViews((v) => v + 1);
    viewStore.observeDeep(refresh);
    return () => viewStore.unobserveDeep(refresh);
  }, [viewStore]);
  const pinned = [...viewStore]
    .map(([key, entry]) => ({ key, config: entry.toJSON() }))
    .filter((v) => v.key !== id && v.config.collectionId === id && validView(v.config));
  const scope = useContext(TableScope);
  const tableView = pinned.some((v) => v.key === selectedTab)
    ? selectedTab
    : "default";
  useEffect(()=>{
    if(selectedTab&&tableView==="default"&&!viewStore.has(selectedTab))tab("")
  },[selectedTab,tableView,viewStore])
  const activeLayout = layouts.find((l) => l[0] === view)!;
  const CurrentIcon = activeLayout[2];


  const propertiesPanel = useRef<HTMLDivElement>(null);
  const propertyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (configure) {
      propertiesPanel.current?.showPopover?.();
      propertiesPanel.current
        ?.querySelector<HTMLElement>("input,select")
        ?.focus({ preventScroll: true });
    }
  }, [configure]);
  const options = useLibraryPopover();
  const [trashOpen, setTrashOpen] = useState(false);
  const tableActions = useRef<CollectionTableActions>(null);
  const [trashConfirmation, setTrashConfirmation] = useState<{
    action: "move" | "delete";
    item: TrashTarget;
  }>();
  const [trashNotice, setTrashNotice] = useState<{
    text: string;
    undo?: TrashTarget;
  }>();
  const [pendingFocus, setPendingFocus] = useState<string>();
  const [rootElement, setRootElement] = useState<HTMLElement | null>(null);
  const raw = localCollections.get(id);
  const privateRows = collections.get(id)?.rows.filter(row => row.protectedRoomId) ?? [];
  // Titles stay in the authorized catalogue. Never replicate private titles
  // or property values into the containing document or clipboard payload.
  const pages = record?.rooms.filter(r => r.kind === "page" && r.id !== record.roomId) ?? [];
  const data = raw && { ...raw, rows: raw.rows.map(row => row.pageId
    ? { ...row, name: pages.find(p => p.id === row.pageId)?.title ?? "Página indisponível" }
    : row) };
  const candidates = pages.filter(p => !raw?.rows.some(row => row.pageId === p.id));
  const page = record?.rooms.find((r) => r.id === record.roomId);
  const locked = !!page?.locked;
  const managed = page?.managedBy === "positions";
  const { workspace, available } = useRecordWorkspace(rootElement);
  const itemPath = record && item ? recordPath(record.path, currentId, item.id) : undefined;
  const pageRoute = record && paths.pages + "/" + record.roomId;
  const full = !!record && !!pageRoute &&
    isRecordPage(record.context.path, pageRoute, itemPath);
  function toggleFull() {
    if (!record || !pageRoute || !itemPath) return;
    const route = record.context.path;
    if (full && expandedRoute.current === route) {
      window.history.back();
    } else {
      const next = recordPageRoute(route, pageRoute, full ? undefined : itemPath);
      expandedRoute.current = full ? undefined : next;
      record.context.navigate(next);
    }
  }
  function closeItem(restoreFocus = true) {
    if (full && record && pageRoute) {
      if (expandedRoute.current === record.context.path) window.history.back();
      else record.context.navigate(recordPageRoute(record.context.path, pageRoute));
    }
    edit(undefined);
    if (restoreFocus) {
      const here = rootElement?.querySelector<HTMLElement>(
        item && currentId === id
          ? `[data-collection-row="${CSS.escape(item.id)}"]`
          : '[aria-current="true"][data-collection-row]',
      );
      const button = here?.matches("button")
        ? here
        : here?.querySelector<HTMLElement>(".cg-open,.ct-open") ?? here?.querySelector<HTMLElement>("button");
      requestAnimationFrame(() => (button ?? returnTo.current)?.focus({ preventScroll: true }));
    }
  }
  useEffect(() => {
    if (locked) setTrashConfirmation(undefined);
  }, [locked]);
  const selected = !full && currentId === id ? item?.id : undefined;
  useLayoutEffect(() => {
    const panel = detail.current;
    if (!panel || !workspace || !item || (locked && !managed)) return;
    function dismiss(event: Event) {
      const next = (event as CustomEvent<{ element: HTMLElement; parent?: string }>).detail;
      if (next.element === panel || (itemPath && (next.parent === itemPath || next.parent?.startsWith(itemPath + ".")))) return;
      follow([]);
    }
    workspace.addEventListener("orgmap:record-open", dismiss);
    workspace.dispatchEvent(new CustomEvent("orgmap:record-open", {
      detail: { element: panel, parent: record?.path },
    }));
    return () => workspace.removeEventListener("orgmap:record-open", dismiss);
  }, [workspace, item?.id, itemPath, record?.path, locked, managed]);
  useEffect(() => {
    if (selected)
      rootElement
        ?.querySelector('[aria-current="true"][data-collection-row]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [rootElement, selected, view]);
  const sequence =
    item && currentData && currentId === id && trail.length === 1
      ? itemSequence(
          order.current,
          new Set(currentData.rows.map((row) => row.id)),
          item.id,
        )
      : undefined;
  function step(rowId?: string) {
    if (!rowId || !currentData?.rows.some((row) => row.id === rowId)) return;
    if (full && record && pageRoute) {
      const target = recordPath(record.path, id, rowId);
      record.context.navigate(recordPageRoute(record.context.path, pageRoute, target));
    }
    follow([{ collectionId: id, rowId }]);
  }
  useEffect(() => {
    if (!rootElement || !data) return;
    function locate(event: Event) {
      const row = (event as CustomEvent<string>).detail;
      if (!(currentId === id && item?.id === row) && data?.rows.some((item) => item.id === row)) edit(row);
    }
    rootElement.addEventListener("orgmap:locate-row", locate);
    return () => rootElement.removeEventListener("orgmap:locate-row", locate);
  }, [rootElement, data, id, query, sort, statusFilter, collections, currentId, item?.id]);
  const missingLink = useLinkedRecord(id, rootElement, data?.rows);
  useEffect(() => {
    if (!active) return;
    if (!item) {
      if (prior.length) follow(prior);
      else {
        edit(undefined);
      }
      return;
    }
    const panel = detail.current;
    if (!panel) return;

    panel.scrollTop = 0;
    panel
      .querySelector<HTMLInputElement>('[aria-label="Nome do item"]')
      ?.focus({ preventScroll: true });
  }, [active, item?.id, workspace, locked]);
  const records = childMap(collection, "rows");
  const fields = childMap(collection, "fields");

  useEffect(() => {
    if (!pendingFocus) return;
    const target = rootElement?.querySelector<HTMLInputElement>(
      `[data-collection-row="${pendingFocus}"] input`,
    );
    if (target) {
      const quickEdit = target.closest<HTMLDetailsElement>("details.cb-edit");
      if (quickEdit) quickEdit.open = true;
      target.focus();
      setPendingFocus(undefined);
    }
  }, [pendingFocus, rootElement, collections, view]);

  if (!data || !collection || !records || !fields)
    return (
      <NodeViewWrapper contentEditable={false} className="collab-collection">
        <p>
          {records && records.size > collectionLimits.rows
            ? "Mais de " +
              collectionLimits.rows +
              " itens nesta base de dados. Revise os itens pendentes no topo da página."
            : "Esta base de dados está indisponível."}
        </p>
      </NodeViewWrapper>
    );

  const search = query
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
  const owner = ownerField(data.fields);
  const visible = data.rows.filter(
    (row) =>
      (!statusFilter || row.status === statusFilter) &&
      (!search ||
        [
          row.name,
          ...data.fields.map((f) =>
            fieldValue(
              f,
              row,
              relationRows(f, data.rows, collections),
              collections,
              id,
            ),
          ),
        ]
          .join(" ")
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .toLocaleLowerCase("pt-BR")
          .includes(search)),
  );

  if (sort !== "rank")
    visible.sort((a, b) =>
      sort === "start"
        ? (a.period ?? "9999-99-99").localeCompare(b.period ?? "9999-99-99")
        : a.name.localeCompare(b.name, "pt-BR", { numeric: true }) *
          (sort === "asc" ? 1 : -1),
    );
  const now = new Date();
  const today = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
  )
    .toISOString()
    .slice(0, 10);
  const anchor =
    calendarDate ?? (view === "calendar" ? defaultDate(visible, today) : today);
  function reschedule(
    rowId: string,
    expected: string | undefined,
    period: string | undefined,
  ) {
    const target = records?.get(rowId);
    if (
      !target ||
      target.get("trashed") === true ||
      target.get("period") !== expected
    )
      return false;
    if (period) target.set("period", period);
    else target.delete("period");
    return true;
  }
  function addRow(status: Status = statusFilter || "todo", date?: string, pageId?: string) {
    if (!records || records.size >= collectionLimits.rows) return;
    const rowId = crypto.randomUUID();
    records.set(
      rowId,
      new Y.Map<unknown>([
        ["name", ""],
        ...(pageId ? [["pageId", pageId] as [string, string]] : []),
        ["status", status],
        ...(date ? [["period", date] as [string, string]] : []),
        ["rank", Date.now()],
      ]),
    );
    setQuery("");
    if (pageId) return;
    if (view === "table" || view === "board") setPendingFocus(rowId);
    else edit(rowId);
  }

  function addField(name: string, spec?: PropertySpec) {
    // A label is persisted in the source page, which can outlive access to
    // the other page. Never auto-copy a protected title or field name.
    if ((spec?.kind === "relation" || spec?.kind === "rollup") &&
        ((spec.collectionId && parseRelationAddress(spec.collectionId)) ||
          (spec.kind === "rollup" && spec.additional?.some(source => parseRelationAddress(source.collectionId)))))
      name = (spec.kind === "relation" ? "Relação " : "Agregação ") + ((fields?.size ?? 0) + 1);
    if (
      !fields ||
      fields.size >= collectionLimits.fields ||
      !permits(name.length)
    )
      return;
    fields.set(
      crypto.randomUUID(),
      new Y.Map<unknown>([
        ["label", name],
        ...(spec ? [["spec", spec] as [string, PropertySpec]] : []),
        ["rank", Date.now()],
      ]),
    );
  }

  function content(row: Row, field?: Field, source = data, entries = records) {
    const label = field?.label || "Nome";
    if (field)
      return (
        <PropertyCell
          field={field}
          row={row}
          rows={source!.rows}
          label={label + " de " + (row.name || "item sem nome")}
          value={row.cells[field.id] ?? ""}
          save={(value) => setText(entries!.get(row.id), field.id, value)}
        />
      );
    return (
      <input
        aria-label="Nome do item"
        maxLength={collectionLimits.value}
        placeholder="Item sem nome"
        readOnly={!!row.pageId}
        value={row.name}
        onChange={(e) => setText(entries!.get(row.id), "name", e.target.value)}
      />
    );
  }

  function statusControl(row: Row, entries = records) {
    return (
      <select
        aria-label={"Status de " + (row.name || "item sem nome")}
        value={row.status}
        onChange={(event) => {
          const status = event.target.value;
          if (isStatus(status)) entries!.get(row.id)?.set("status", status);
        }}
      >
        {statuses.map((status) => (
          <option key={status.id} value={status.id}>
            {status.label}
          </option>
        ))}
      </select>
    );
  }

  function rowsFor(target: TrashTarget) {
    return childMap(collectionStore(doc).get(target.collectionId), "rows");
  }

  function restoreItem(target: TrashTarget) {
    if (setItemTrashed(rowsFor(target), target.id, false))
      setTrashNotice({ text: `${trashItemName(target)} foi restaurado.` });
    else setTrashNotice({ text: "O item já saiu da lixeira." });
  }

  function applyTrashAction() {
    if (!trashConfirmation) return;
    const { action, item } = trashConfirmation;
    setTrashConfirmation(undefined);
    if (action === "delete") {
      const deleted = deleteTrashedItem(rowsFor(item), item.id);
      setTrashNotice({
        text: deleted
          ? `${trashItemName(item)} foi excluído definitivamente.`
          : "O item já saiu da lixeira.",
      });
      return;
    }
    if (
      active?.collectionId === item.collectionId &&
      active.rowId === item.id &&
      detail.current
    ) {
      closeItem(false);
    }
    if (setItemTrashed(rowsFor(item), item.id, true)) {
      const collectionTitle =
        collections.get(item.collectionId)?.title.trim() || "Base de dados sem título";
      setTrashNotice({
        text:
          item.collectionId === id
            ? `${trashItemName(item)} foi para a lixeira.`
            : `${trashItemName(item)} foi para a lixeira de ${collectionTitle}.`,
        undo: item,
      });
    } else {
      setTrashNotice({ text: "O item mudou. Confira o estado atual da base de dados." });
    }
  }

  const canAutomate = record && !record.path &&
    record.context.bootstrap.membership.orgRole === "OWNER" &&
    record.rooms.some(room => room.id === record.roomId && !room.personal);
  const canProtect = canAutomate && !locked;
  function removeControl(row: Row, collectionId = id, inDetail = false) {
    if (row.pageId && !inDetail) return (
      <>
        <button type="button" aria-label="Desvincular página" title="Desvincular página e conservar a linha"
          onClick={() => {
            const entry = childMap(collectionStore(doc).get(collectionId), "rows")?.get(row.id);
            if (entry?.get("pageId") === row.pageId) entry?.delete("pageId");
          }}><Unlink size={15} /></button>
        {canProtect && record?.relationRooms?.some(room => room.id === row.pageId && room.personal) &&
          collectionId === id && <ProtectRecord scope={record} collectionId={collectionId} rowId={row.id} />}
      </>
    );
    return (
      <button
        type="button"
        className={
          inDetail ? "collection-trash-detail" : "collab-collection-remove"
        }
        title={inDetail ? undefined : "Mover para a lixeira"}
        aria-label={inDetail ? undefined : `Mover ${trashItemName(row)} para a lixeira`}
        onClick={() =>
          setTrashConfirmation({
            action: "move",
            item: { id: row.id, name: row.name, collectionId },
          })
        }
      >
        <Trash2 size={15} aria-hidden="true" />
        {inDetail && "Mover para a lixeira"}
      </button>
    );
  }

  const itemPanel = (
    <section
      ref={detail}
      id={panelId}
      className="ci-record-panel"
      data-full={full || undefined}
      aria-label="Registro da base de dados"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.defaultPrevented) return;
        if (e.key === "Escape" && !((e.target as Element).closest("dialog, :popover-open"))) {
          e.preventDefault();
          if (full) toggleFull();
          else closeItem();
          return;
        }
        if (
          sequence &&
          e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.shiftKey &&
          (e.key === "ArrowDown" || e.key === "ArrowUp")
        ) {
          if (
            e.target instanceof HTMLSelectElement ||
            (e.target instanceof HTMLInputElement && e.target.type === "date")
          )
            return;
          e.preventDefault();
          step(e.key === "ArrowDown" ? sequence.next : sequence.prev);
        }
      }}
    >
      {item && currentData && currentRecords && (
        <RelationScope.Provider
          key={currentId + item.id}
          value={{ id: currentId, collections, open }}
        >
          <CollectionItem
            item={item}
            record={record && {
              path: recordPath(record.path, currentId, item.id),
            }}
            viewLabel={full && currentId===id ? pinned.find(v=>v.key===selectedTab)?.config.name ?? activeLayout[1] : undefined}
            controls={
              <>
                <ItemControls full={full} expand={itemPath ? toggleFull : undefined} sequence={sequence} move={step} />
                <RecordLink collection={currentId} row={item.id} />
                {currentId === id && canProtect && record && !item.pageId && (
                  <ProtectRecord scope={record} collectionId={currentId} rowId={item.id} />
                )}
              </>
            }
            data={currentData}
            back={previous ? () => follow(prior) : undefined}
            close={() => closeItem()}
            rename={(name) =>
              setText(currentRecords.get(item.id), "name", name)
            }
            field={(f) => managed
              ? <span>{item.cells[f.id] || "—"}</span>
              : content(item, f, currentData, currentRecords)}
            readOnly={managed}
            status={managed ? null : statusControl(item, currentRecords)}
            remove={managed ? null : removeControl(item, currentId, true)}
            save={(key, value) => {
              const target = currentRecords.get(item.id);
              if (value) target?.set(key, value);
              else target?.delete(key);
            }}
          />
        </RelationScope.Provider>
      )}
    </section>
  );
  const undoTarget = trashNotice?.undo;
  const undo =
    undoTarget && rowsFor(undoTarget)?.get(undoTarget.id)?.get("trashed") === true
      ? () => restoreItem(undoTarget)
      : undefined;
  const confirmTrash = trashConfirmation && (
    <CollectionTrashConfirmation
      {...trashConfirmation}
      cancel={() => setTrashConfirmation(undefined)}
      confirm={applyTrashAction}
    />
  );
  if (managed) return (
    <NodeViewWrapper contentEditable={false} className="collab-collection" ref={setRootElement}
      data-search-collection={id}>
      <div className="collab-collection-controls" data-expanded="true">
        <label className="collab-collection-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" aria-label="Buscar cargos" placeholder="Buscar cargos"
            value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {canAutomate && <button type="button" onClick={() => openDatabaseAutomations(doc, id)}>
          <Zap size={16} aria-hidden="true" /> Automações
        </button>}
      </div>
      <div className="collab-collection-table">
        <table aria-label={data.title}>
          <thead><tr><th scope="col">Cargo</th>{data.fields.map((field) => (
            <th scope="col" key={field.id}>{field.label}</th>
          ))}</tr></thead>
          <tbody>{visible.map((row) => (
            <tr key={row.id} data-collection-row={row.id}>
              <td><button type="button" className="ct-open" onClick={() => edit(row.id)}>
                {row.name} <ArrowUpRight size={14} aria-hidden="true" />
              </button></td>
              {data.fields.map((field) => <td key={field.id}>{row.cells[field.id] || "—"}</td>)}
            </tr>
          ))}</tbody>
        </table>
        {!visible.length && <p>Nenhum cargo encontrado.</p>}
      </div>
      {active && item && (workspace
        ? createPortal(<RecordHost available={available} full={full} hidden={false} panelId={panelId}
            close={() => closeItem()}>{itemPanel}</RecordHost>, workspace)
        : itemPanel)}
    </NodeViewWrapper>
  );
  return (
    <NodeViewWrapper
      contentEditable={false}
      className="collab-collection"
      data-search-collection={id}
      data-card-size={view === "gallery" ? gallerySizes[tableView] : undefined}
      ref={setRootElement}
    >
      <RelationScope.Provider value={{ id, collections, open }}>
        <div className="collab-collection-top">
          <input
            className="collab-collection-title"
            aria-label="Nome da base de dados"
            placeholder="Base de dados sem título"
            value={data.title}
            maxLength={collectionLimits.title}
            onChange={(event) =>
              setText(collection, "title", event.target.value)
            }
          />
          <CollectionTrash
            display={{ open: trashOpen, setOpen: setTrashOpen, trigger: options.trigger }}
            missingLink={missingLink}
            records={records}
            notice={trashNotice}
            undo={undo}
            dismiss={() => setTrashNotice(undefined)}
            restore={(item) => restoreItem({ ...item, collectionId: id })}
            confirmDelete={(item) =>
              setTrashConfirmation({
                action: "delete",
                item: { ...item, collectionId: id },
              })
            }
          />
        </div>
        {confirmTrash && (workspace ? createPortal(confirmTrash, workspace) : confirmTrash)}
        <div
          className="cv-bar"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              choose(false);
              expand(false);
              searching(false);
            }
          }}
        >
          <div className="cv-tabs" ref={tabsRef} role="group" aria-label="Vistas da base">
            <button
              className="cv-tab"
              ref={chooser}
              aria-label="Escolher visualização"
              aria-expanded={choosing}
              aria-pressed={
                !selectedTab || !pinned.some((v) => v.key === selectedTab)
              }
              onClick={() => {
                choose(!choosing);
                expand(false);
              }}
            >
              <CurrentIcon size={16} />
              {activeLayout[1]}
              <ChevronDown size={13} />
            </button>
            {pinned.map(({ key, config }) => {
              const Icon =
                layouts.find((v) => v[0] === config.layout)?.[2] ?? CurrentIcon;
              return (
                <button
                  key={key}
                  className="cv-tab cv-saved"
                  aria-pressed={selectedTab === key}
                  onClick={() => {
                    apply(config as ViewConfig,key,true);
                    tab(key);
                    expand(false);
                  }}
                >
                  <Icon size={15} />
                  {config.name}
                </button>
              );
            })}
          </div>
          <div className="cv-actions">
            <button
              ref={searchTrigger}
              aria-label="Buscar itens"
              title="Buscar"
              aria-pressed={showSearch || !!query}
              onClick={() => {
                const active=showSearch||!!query;
                searching(!active);
                if(!active) requestAnimationFrame(()=>searchBox.current?.focus());
                choose(false);
                if (active) setQuery("");
              }}
            >
              <Search size={16} />
            </button>
            <button
              aria-label="Filtros e ordenação"
              title="Filtrar e ordenar"
              aria-pressed={!!statusFilter || sort !== "rank"}
              onClick={() => {
                expand(!expandTools);
                choose(false);
                setConfigure(false);
              }}
            >
              <ListFilter size={17} />
              <ArrowUpDown size={13} />
            </button>
            <button
              aria-label="Opções da vista"
              title="Propriedades, vistas e duplicação"
              aria-expanded={expandTools}
              onClick={() => {
                expand(!expandTools);
                choose(false);
                setConfigure(false);
              }}
            >
              <SlidersHorizontal size={16} />
            </button>
            {canAutomate && <button type="button" aria-label="Automações da base de dados" title="Automações" onClick={()=>openDatabaseAutomations(doc,id)}><Zap size={16}/></button>}
            <button
              type="button"
              ref={options.trigger}
              className="library-icon-button"
              aria-label="Opções da base de dados"
              title="Opções da base de dados"
              aria-expanded={options.open}
              aria-controls={options.id}
              popoverTarget={options.id}
              onClick={(event) => {
                event.preventDefault();
                options.toggle();
              }}
            >
              <Ellipsis size={17} />
            </button>
            {view !== "form" && (
              <button
                type="button"
                className="collab-collection-add"
                disabled={records.size >= collectionLimits.rows}
                title={
                  view === "calendar" ? "Novo item em " + anchor : undefined
                }
                onClick={() =>
                  addRow(undefined, view === "calendar" ? anchor : undefined)
                }
              >
                <Plus size={15} />
                Novo item
              </button>
            )}
          </div>
        </div>
        <div
          id={options.id}
          ref={options.panel}
          className="library-popover"
          aria-label="Opções da base de dados"
          role="group"
          popover="auto"
          onToggle={options.sync}
          onKeyDown={options.navigate}
        >
          {view === "table" && (
            <>
              {record && !locked && (
                <button type="button" data-popover-option className="library-popover-option"
                  onClick={() => {
                    options.close();
                    link(!linking);
                    selectPage("");
                    if (!linking) requestAnimationFrame(() => rootElement?.querySelector<HTMLSelectElement>(".cv-page-link select")?.focus());
                  }}>
                  <ArrowUpRight size={16} /> Vincular página existente
                </button>
              )}
              <button type="button" data-popover-option className="library-popover-option" disabled={!visible.length}
                title="Baixar as linhas filtradas, sem relações, cálculos ou dados de páginas vinculadas"
                onClick={() => { options.close(); downloadCsv(data, visible); }}>
                <Download size={16} /> Exportar vista CSV
              </button>
              <button type="button" data-popover-option className="library-popover-option" disabled={records.size >= collectionLimits.rows}
                onClick={() => { options.close(); tableActions.current?.append(options.trigger.current); }}>
                <ClipboardList size={16} /> Colar linhas · CSV
              </button>
            </>
          )}
          <button type="button" data-popover-option className="library-popover-option" aria-expanded={trashOpen}
            onClick={() => { options.close(); setTrashOpen(!trashOpen); }}>
            <Trash2 size={16} /> Lixeira
          </button>
          {canAutomate && (
            <button type="button" data-popover-option className="library-popover-option"
              onClick={() => { options.close(); openDatabaseAutomations(doc, id); }}>
              <Zap size={16} /> Automações
            </button>
          )}
        </div>
        {linking && view === "table" && !locked && (
          <div className="cv-page-link">
            <select aria-label="Página existente" value={targetPage} onChange={e => selectPage(e.target.value)}>
              <option value="">Escolha uma página</option>
              {candidates.map(p => <option key={p.id} value={p.id}>{p.title}{p.personal ? " · Só você" : ""}</option>)}
            </select>
            <small>Campos de mesmo nome, inclusive de tipos diferentes, ficam separados. O acesso à página é preservado.</small>
            <button type="button" disabled={!candidates.some(p => p.id === targetPage) || records.size >= collectionLimits.rows}
              onClick={() => { addRow(undefined, undefined, targetPage); link(false); }}>Vincular mantendo campos separados</button>
            <button type="button" onClick={() => link(false)}>Cancelar</button>
          </div>
        )}
        <div
          className="collab-collection-views"
          data-choosing={choosing}
          ref={choices}
          onKeyDown={e=>{
            if(e.key==="Escape"){
              e.preventDefault()
              e.stopPropagation()
              choose(false)
              chooser.current?.focus()
              return
            }
            const buttons=Array.from(e.currentTarget.querySelectorAll("button"))
            const index=buttons.indexOf(e.target as HTMLButtonElement)
            const cols=buttons.filter(b=>b.offsetTop===buttons[0].offsetTop).length
            const next:Record<string,number>={ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index-cols,ArrowDown:index+cols,Home:0,End:buttons.length-1}
            if(index<0||!Object.hasOwn(next,e.key))return
            e.stopPropagation()
            e.preventDefault()
            buttons[(next[e.key]+buttons.length)%buttons.length]?.focus()
          }}
          role="group"
          aria-label="Visualização da base de dados"
        >
          {layouts.map(([kind, label, Icon]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={view === kind}
              onClick={() => {
                chooser.current?.focus();
                setView(kind);
                choose(false);
                tab("");
                searching(false);
              }}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        <div
          className="collab-collection-controls"
          data-expanded={expandTools}
          data-search={showSearch || !!query}
        >
          <SavedViews
            doc={doc}
            collectionId={id}
            config={{
              layout: view,
              status: statusFilter,
              sort,
              ...(view === "gallery" && cover ? { cover } : {}),
            }}
            apply={(config, key, created) => {
              if (created && scope && config.layout === "table") {
                scope(id, key).copyFrom(scope(id, tableView).get().settings);
              }
              if (!created) apply(config,key);
              else filter(old=>({...old,["saved:"+key]:{query,sort,status:statusFilter}}));
              tab(key);
            }}
          />
          {view === "gallery" && (
            <>
            <select aria-label="Tamanho dos cartões" value={gallerySizes[tableView] ?? "medium"}
              onChange={e => sizeGallery({...gallerySizes, [tableView]: e.target.value})}>
              <option value="small">Pequenos</option>
              <option value="medium">Médios</option>
              <option value="large">Grandes</option>
            </select>
            <details>
              <summary>Campos dos cartões</summary>
              {data.fields.length === 0 && <small>Adicione campos em Propriedades.</small>}
              {data.fields.map(field => {
                const hidden = galleryHidden[tableView] ?? [];
                return <label key={field.id}><input type="checkbox" checked={!hidden.includes(field.id)}
                  onChange={e => hideGallery({...galleryHidden, [tableView]: e.target.checked
                    ? hidden.filter(k => k !== field.id) : [...hidden, field.id]})}/>{field.label}</label>;
              })}
            </details>
            <label className="cv-cover-choice">
              Prévia
              <select
                aria-label="Prévia dos cartões"
                value={cover}
                onChange={(e) => {
                  setCover(e.target.value);
                  tab("");
                }}
              >
                <option value="">Automática</option>
                <option value="none">Sem capa</option>
                <option value="period">Período</option>
                {data.fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label || "Sem nome"}
                  </option>
                ))}
              </select>
            </label>
            </>
          )}
          <label className="collab-collection-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              ref={searchBox}
              onKeyDown={(e)=>{
                if(e.key!=="Escape"||e.nativeEvent.isComposing)return
                e.stopPropagation()
                e.preventDefault()
                if(query)setQuery("")
                else {searching(false);searchTrigger.current?.focus()}
              }}
              aria-label="Buscar na base de dados"
              placeholder="Buscar itens"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <select
            aria-label="Filtrar por status"
            value={statusFilter}
            onChange={(event) => {
              const status = event.target.value;
              if (status === "" || isStatus(status)) setStatusFilter(status);
            }}
          >
            <option value="">Todos os status</option>
            {statuses.map((status) => (
              <option key={status.id} value={status.id}>
                {status.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Ordenar itens"
            value={sort}
            onChange={(e) =>
              filter((old) => ({
                ...old,
                [filterKey]: {
                  query,
                  status: statusFilter,
                  sort: e.target.value as ViewConfig["sort"],
                },
              }))
            }
          >
            <option value="rank">Ordem original</option>
            <option value="asc">Nome A–Z</option>
            <option value="desc">Nome Z–A</option>
            <option value="start">Início</option>
          </select>
          <button
            type="button"
            ref={propertyButton}
            aria-expanded={configure}
            onClick={() => setConfigure(!configure)}
          >
            Propriedades
          </button>
          <DuplicateCollection collectionId={id} title={data.title} root={rootElement} notify={notify} />
        </div>
        {configure && (
          <div
            className="cv-property-panel"
            ref={propertiesPanel}
            popover="auto"
            onToggle={(e) => {
              if (e.newState === "closed") setConfigure(false);
            }}
            role="dialog"
            aria-label="Configurar propriedades"
          >
            <header>
              <strong>Propriedades</strong>
              <button
                aria-label="Fechar propriedades"
                onClick={() => {
                  setConfigure(false);
                  propertyButton.current?.focus();
                }}
              >
                <X size={17} />
              </button>
            </header>
            <PropertySettings
              fields={data.fields}
              add={addField}
              revise={(id, previous, next) => {
                const field = fields.get(id);
                if (
                  !field ||
                  JSON.stringify(field.get("spec")) !== JSON.stringify(previous)
                )
                  return false;
                if (next) {
                  const previousData = collections.get(previous.collectionId),
                    nextData = collections.get(next.collectionId);
                  if (!nextData) return false;
                  const label = field.get("label");
                  const automatic =
                    !parseRelationAddress(next.collectionId) &&
                    previousData &&
                    label ===
                      rollupLabel(previous, previousData).slice(
                        0,
                        collectionLimits.label,
                      );
                  const newLabel = rollupLabel(next, nextData).slice(
                    0,
                    collectionLimits.label,
                  );
                  if (
                    automatic &&
                    !permits(newLabel.length - String(label).length)
                  )
                    return false;
                  doc.transact(() => {
                    field.set("spec", next);
                    if (automatic) field.set("label", newLabel);
                  });
                } else fields.delete(id);
                return true;
              }}
              rename={(id, label) => setText(fields.get(id), "label", label)}
            />
          </div>
        )}
        <div hidden={view !== "form"}>
          {view === "form" && record && !record.path && !locked &&
            (record.context.bootstrap.membership.orgRole === "OWNER" ||
              record.rooms.some(room => room.id === record.roomId && room.personal)) &&
            <ResponseGrants context={record.context} roomId={record.roomId} collectionId={id} data={data} />}
          <CollectionForm
            data={data}
            full={records.size >= collectionLimits.rows}
            submit={(input) => {
              if (
                records.size >= collectionLimits.rows ||
                Object.keys(input.cells).some((k) => !fields.has(k)) ||
                !permits(
                  input.name.length +
                    Object.values(input.cells).reduce(
                      (n, v) => n + v.length,
                      0,
                    ),
                )
              )
                return false;
              records.set(
                crypto.randomUUID(),
                new Y.Map<unknown>(
                  Object.entries({
                    name: input.name,
                    status: input.status,
                    rank: Date.now(),
                    ...(input.location ? { location: input.location } : {}),
                    ...(input.period ? { period: input.period } : {}),
                    ...input.cells,
                  }),
                ),
              );
              return true;
            }}
          />
        </div>
        {view !== "form" && !!privateRows.length && (
          <details className="cv-summary">
            <summary>Meus registros protegidos</summary>
            {privateRows.map(row => (
              <button type="button" key={row.id} onClick={() => open({ collectionId: id, rowId: row.id })}>
                {row.name || "Registro reservado"}
              </button>
            ))}
          </details>
        )}
        {view!=="form" && (statusFilter || search || sort!=="rank") && (
          <div className="cv-summary">
            <span role="status">{visible.length} de {data.rows.length} {data.rows.length===1?"item":"itens"}</span>
            {statusFilter&&<button type="button" onClick={()=>setStatusFilter("")} aria-label="Remover filtro de status">{statuses.find(s=>s.id===statusFilter)?.label} ×</button>}
            {sort!=="rank"&&<button type="button" aria-label="Restaurar ordem original" onClick={()=>filter(old=>({...old,[filterKey]:{query,status:statusFilter,sort:"rank"}}))}>{sort==="asc"?"Nome A–Z":sort==="desc"?"Nome Z–A":"Início"} ×</button>}
            {(search||statusFilter)&&<button type="button" onClick={()=>{filter(old=>({...old,[filterKey]:{query:"",status:"",sort}}));searching(false);searchTrigger.current?.focus()}}>Limpar filtros</button>}
          </div>
        )}
        {view !== "form" && !visible.length && (
          <p className="collab-collection-empty" role="status">
            {data.rows.length
              ? "Nenhum item corresponde aos filtros."
              : "Adicione um item para começar."}
          </p>
        )}
        {view === "form" ? null : view === "map" ? (
          <CollectionMap
            rows={visible}
            edit={edit}
            locate={(id, value) => records.get(id)?.set("location", value)}
          />
        ) : view === "table" ? (
          <CollectionTable
            actions={tableActions}
            selected={selected}
            collectionId={id}
            pageScope={JSON.stringify([tableView, sort, statusFilter, query])}
            pendingFocus={pendingFocus}
            view={tableView}
            {...{
              collection,
              data,
              content,
              statusControl,
              removeControl,
              edit,
              reschedule,
            }}
            rows={visible}
            manual={sort === "rank"}
            status={statusFilter || "todo"}
            add={() => addRow()}
          />
        ) : view === "calendar" ? (
          <CollectionCalendar
            rows={visible}
            edit={edit}
            create={(date) => {
              selectDate(date);
              addRow(undefined, date);
            }}
            full={records.size >= collectionLimits.rows}
            reschedule={reschedule}
            today={today}
            anchor={anchor}
            move={selectDate}
          />
        ) : view !== "board" ? (
          <CollectionViews
            selected={selected}
            cover={cover}
            allRows={data.rows}
            statusControl={statusControl}
            content={content}
            layout={view}
            rows={visible}
            fields={view === "gallery" ? data.fields.filter(f => f.id === cover || !galleryHidden[tableView]?.includes(f.id)) : data.fields}
            edit={edit}
            create={(date) => addRow(undefined, date)}
            reschedule={reschedule}
            full={records.size >= collectionLimits.rows}
          />
        ) : (
          <div className="collab-collection-board">
            {statuses
              .filter((status) => !statusFilter || status.id === statusFilter)
              .map((status) => {
                const cards = visible.filter((row) => row.status === status.id);
                return (
                  <section
                    key={status.id}
                    data-status={status.id}
                    aria-label={status.label}
                  >
                    <h4>
                      {status.label} <span>{cards.length}</span>
                    </h4>
                    {cards.map((row) => (
                      <article
                        key={row.id}
                        data-collection-row={row.id}
                        aria-current={selected === row.id || undefined}
                      >
                        <button type="button" className="cb-open"
                          aria-label={"Abrir " + (row.name || "Item sem nome")}
                          onClick={() => edit(row.id)}>
                          <strong>{row.name || "Item sem nome"}</strong>
                          <ArrowUpRight size={16} aria-hidden />
                        </button>
                        {owner && row.cells[owner.id] && <span className="cb-owner">{row.cells[owner.id]}</span>}
                        {row.period && <small>{periodLabel(row.period)}</small>}
                        <details className="cb-edit">
                          <summary><ChevronDown size={14} aria-hidden />Editar cartão</summary>
                          <label><small>Nome</small>{content(row)}</label>
                          {data.fields.map((field) => (
                            <label key={field.id}>
                              <small>{field.label || "Sem nome"}</small>
                              {content(row, field)}
                            </label>
                          ))}
                          <div className="collab-collection-card-tools">
                            {statusControl(row)}
                            {removeControl(row)}
                          </div>
                        </details>
                      </article>
                    ))}
                    <button
                      type="button"
                      aria-label={"Novo item em " + status.label}
                      disabled={records.size >= collectionLimits.rows}
                      onClick={() => addRow(status.id)}
                    >
                      <Plus size={14} aria-hidden="true" /> Novo item
                    </button>
                  </section>
                );
              })}
          </div>
        )}
        {active && item && (
          workspace
            ? createPortal(
                <RecordHost available={available} full={full} hidden={locked} panelId={panelId} close={() => closeItem()}>
                  {itemPanel}
                </RecordHost>,
                workspace,
              )
            : <div hidden={locked}>{itemPanel}</div>
        )}
      </RelationScope.Provider>
    </NodeViewWrapper>
  );
}

import {
  remapCollectionCopies,
  type CollectionCopy,
} from "./CollectionClipboard";

// Keep clipboard remapping independent of the collection editor.
function collectionIds(slice: Slice) {
  const ids = new Set<string>();
  slice.content.descendants((node) => {
    if (node.type.name === collectionNode && typeof node.attrs.id === "string")
      ids.add(node.attrs.id);
  });
  return ids;
}

function copyCollections(
  doc: Y.Doc,
  notify: (message: string) => void,
  view: EditorView,
  event: Event,
  cut: boolean,
) {
  const clipboard = (event as ClipboardEvent).clipboardData;
  if (!clipboard || view.state.selection.empty) return false;
  const selection = view.state.selection.content();
  const ids = collectionIds(selection);
  if (!ids.size) return false;
  const snapshot = Object.fromEntries(
    [...ids].flatMap((id) => {
      const data = readCollection(collectionStore(doc).get(id));
      return data ? [[id, data]] : [];
    }),
  );
  const views = [...doc.getMap<Y.Map<unknown>>("collectionViews").values()]
    .map((v) => v.toJSON())
    .filter((v) => ids.has(v.collectionId));
  const json = JSON.stringify({
    version: 2,
    source: doc.guid,
    cut,
    collections: snapshot,
    views,
  });
  if (json.length > payloadLimit || Object.keys(snapshot).length !== ids.size) {
    event.preventDefault();
    notify("Selecione menos bases de dados ou tente novamente após a sincronização.");
    return true;
  }
  const serialized = view.serializeForClipboard(selection);
  const carrier = serialized.dom.ownerDocument.createElement("meta");
  carrier.setAttribute("data-orgmap-collections", json);
  serialized.dom.append(carrier);
  clipboard.clearData();
  clipboard.setData("text/html", serialized.dom.innerHTML);
  clipboard.setData("text/plain", serialized.text);
  try {
    clipboard.setData(mime, json);
  } catch {
    // The HTML copy carries the same snapshot when custom clipboard types are blocked.
  }
  event.preventDefault();
  if (!cut)
    notify("Base de dados copiada sem as páginas internas dos itens. Para incluí-las, use Duplicar base de dados nas opções da vista.");
  if (cut)
    view.dispatch(
      view.state.tr
        .deleteSelection()
        .scrollIntoView()
        .setMeta("uiEvent", "cut"),
    );
  return true;
}

function clipboardCollections(event: ClipboardEvent) {
  const clipboard = event.clipboardData;
  let payload = clipboard?.getData(mime);
  if (!payload) {
    const html = clipboard?.getData("text/html") ?? "";
    if (html.length > 4 * payloadLimit) return null;
    const parsed = new DOMParser().parseFromString(html, "text/html");
    payload =
      parsed
        .querySelector("[data-orgmap-collections]")
        ?.getAttribute("data-orgmap-collections") ?? "";
  }
  if (!payload || payload.length > payloadLimit) return null;
  try {
    const data: unknown = JSON.parse(payload);
    if (
      !data ||
      typeof data !== "object" ||
      Object.getPrototypeOf(data) !== Object.prototype
    )
      return null;
    const envelope = data as {
      source?: string;
      views?: unknown[];
      cut?: boolean;
      collections?: Record<string, unknown>;
    };
    return envelope.collections &&
      Object.getPrototypeOf(envelope.collections) === Object.prototype
      ? envelope
      : null;
  } catch {
    return null;
  }
}

function pasteCollections(
  doc: Y.Doc,
  notify: (message: string) => void,
  view: EditorView,
  event: ClipboardEvent,
  slice: Slice,
) {
  const ids = collectionIds(slice);
  if (!ids.size) return false;
  const root = collectionStore(doc);
  const payload = clipboardCollections(event);
  const live = new Set<string>();
  view.state.doc.descendants((node) => {
    if (node.type.name === collectionNode) live.add(node.attrs.id);
  });
  const samePage = payload?.source === doc.guid;
  const reserved = new Set([...root.keys(), ...ids]);
  function reserveId() {
    let id = crypto.randomUUID();
    while (reserved.has(id)) id = crypto.randomUUID();
    reserved.add(id);
    return id;
  }
  const copies = new Map<string, CollectionCopy>();
  for (const source of ids) {
    const original = samePage ? readCollection(root.get(source)) : null;
    const reuse = !!original && payload?.cut === true && !live.has(source);
    const data = reuse
      ? original
      : (parseCollection(payload?.collections?.[source]) ?? original);
    if (!data) {
      notify("A base de dados não foi colada porque seus dados não vieram na cópia.");
      return true;
    }
    copies.set(source, {
      id: reuse ? source : reserveId(),
      data,
      reuse,
    });
  }
  remapCollectionCopies(copies, samePage, reserveId);
  if (
    root.size + [...copies.values()].filter((copy) => !copy.reuse).length >
    collectionLimits.collections
  ) {
    notify("Não há espaço para estas bases de dados. A página comporta até 12.");
    return true;
  }

  if (
    !fitsCollectionText(
      doc,
      [...copies.values()].reduce(
        (n, c) => n + (c.reuse ? 0 : collectionTextSize(c.data)),
        0,
      ),
    )
  ) {
    notify("A cópia excederia o limite de texto das bases de dados desta página.");
    return true;
  }
  function replace(content: Fragment): Fragment {
    const mapped: import("@tiptap/pm/model").Node[] = [];
    content.forEach((node) => {
      if (node.type.name !== collectionNode) {
        mapped.push(node.copy(replace(node.content)));
        return;
      }
      mapped.push(node.type.create({ id: copies.get(node.attrs.id)!.id }));
    });
    return Fragment.fromArray(mapped);
  }
  const pasted = new Slice(
    replace(slice.content),
    slice.openStart,
    slice.openEnd,
  );
  const transaction = view.state.tr
    .replaceSelection(pasted)
    .scrollIntoView()
    .setMeta("uiEvent", "paste");
  const inserted = new Set<string>();
  transaction.doc.descendants((node) => {
    if (node.type.name === collectionNode) inserted.add(node.attrs.id);
  });
  if ([...copies.values()].some((copy) => !inserted.has(copy.id))) {
    notify("A base de dados não cabe nessa seleção. Cole-a em um bloco de texto.");
    return true;
  }
  const views = doc.getMap<Y.Map<unknown>>("collectionViews");
  const incoming = payload?.views ?? [];
  if (
    !Array.isArray(incoming) ||
    incoming.length > 80 ||
    !incoming.every(validView)
  ) {
    notify("Confira as vistas desta base de dados antes de colar.");
    return true;
  }
  const cloned = incoming.flatMap((v) => {
    const copy = copies.get(v.collectionId);
    return copy && !copy.reuse ? [{ ...v, collectionId: copy.id }] : [];
  });
  if (
    views.size + cloned.length > 80 ||
    cloned.some(
      (v) =>
        cloned.filter((c) => c.collectionId === v.collectionId).length > 12,
    )
  ) {
    notify("A página não comporta todas as vistas copiadas.");
    return true;
  }
  const fragmentBytes = new TextEncoder().encode(
    JSON.stringify([pasted.toJSON(), cloned]),
  ).length;
  if (!fitsCollectionCopy(doc, copies.values(), fragmentBytes)) {
    notify(
      "A seleção é grande demais para sincronizar de uma vez. Cole menos blocos ou escolha outra página.",
    );
    return true;
  }
  doc.transact(() => {
    for (const { id, data, reuse } of copies.values())
      if (!reuse) writeCollection(doc, id, data);
    for (const config of cloned)
      views.set(
        crypto.randomUUID(),
        new Y.Map<unknown>(Object.entries(config)),
      );
    view.dispatch(transaction);
  });
  return true;
}

export const Collection = Node.create<{
  doc: Y.Doc;
  notify: (message: string) => void;
}>({
  name: collectionNode,
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return { id: { default: null, rendered: false } };
  },
  parseHTML() {
    return [
      {
        tag: "div[data-collection-id]",
        getAttrs: (element) => {
          const id = element.getAttribute("data-collection-id");
          return id && uuid.test(id) ? { id } : false;
        },
      },
    ];
  },
  renderHTML({ node }) {
    return ["div", { "data-collection-id": node.attrs.id }, "Base de dados"];
  },
  renderText() {
    return "Base de dados";
  },
  addNodeView() {
    return ReactNodeViewRenderer(CollectionBlock);
  },
  addProseMirrorPlugins() {
    const { doc, notify } = this.options;
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            copy: (view, event) =>
              copyCollections(doc, notify, view, event, false),
            cut: (view, event) =>
              copyCollections(doc, notify, view, event, true),
          },
          handlePaste: (view, event, slice) =>
            pasteCollections(doc, notify, view, event, slice),
          handleDrop: (_view, event, slice, moved) => {
            if (moved || !collectionIds(slice).size) return false;
            event.preventDefault();
            notify("Copie e cole a base de dados para levá-la a outra página.");
            return true;
          },
        },
      }),
    ];
  },
});
