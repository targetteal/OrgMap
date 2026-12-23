import {personalViewStore} from "./BaseItemRoute";
import {Fragment as Lane} from "react";
import {BoardPreview,cardTint,openCardBody} from "./CardPreview";
import { Pick,ViewControls } from "./ViewControls";
import { columns,queryRows,partition,dateProjection,restoreHours } from "./ViewEngine";
import { readQuery,type Query } from "../../../../packages/contracts/collection-query";
import { validDateProperty } from "../../../../packages/contracts/collection-period";
import { PropertyMenu, PropertyScope } from "./PropertyEditor";
import { editProperty } from "../../../../packages/content/property-edit";
import type { CollectionChartFormat } from "../../../../packages/contracts/collection-views";
import { ProtectRecord } from "./ProtectRecord";
import { ResponseGrants } from "./ResponseOnlyForm";
import { filesPerCell, parseRelationAddress, validSpec } from "../../../../packages/contracts/collection-property";
import { useLibraryCollections } from "./RelationLibrary";
import { paths } from "./metadata";
import { useLinkedRecord } from "./RecordLink";
import { DuplicateCollection } from "./DuplicateCollection";
import { createPortal } from "react-dom";
import { useRecordWorkspace, itemSequence, ItemControls, RecordHost, recordPageRoute, isRecordPage } from "./CollectionPeek";
import { rollupLabel } from "./CollectionRollup";
import { periodLabel } from "./timelinePeriod";
import { CollectionItem } from "./CollectionItem";
import {
  CollectionTrash,
  CollectionTrashConfirmation,
  deleteTrashedItem,
  setItemTrashed,
  trashItemName,
  type TrashTarget,
} from "./CollectionTrash";
import { useRecordProperties } from "./RecordProperties";
import { buttonAutomationPath } from "./ButtonAutomations";
import { service } from "./model";
import { RecordContext, recordPath } from "./RecordContext";
import { recordSaves } from "./RecordSaveState";
import { StatusPicker, type StatusChange } from "./StatusPicker";
import { baseItemRoute, rememberedBaseView, rememberBaseView } from "./BaseItemRoute";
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
  PropertyCreation,
  PropertyCell,
  propertyIcons,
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
  ChevronDown,
  Plus,
  Search,
  Trash2,
  X,
  Ellipsis, Download, ClipboardList, Zap, Columns3, CalendarDays,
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
  collectionStatusOptions,
  setRecordStatus,
  statusChoices,
  statusValue,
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
  const [configure, setConfigure] = useState<false | "manage" | "create">(false);
  const [trail, follow] = useState<ItemLink[]>([]);
  const localCollections = usePageCollections(doc);
  const collections = useLibraryCollections(localCollections, configure === "manage" || !!trail.length);
  const record = useContext(RecordContext);
  const collection = collectionStore(doc).get(id);
  const viewAddress = [record?.path, id.toLowerCase()].filter(Boolean).join(".");
  const resume = useRef(record && rememberedBaseView(record.context, record.roomId, viewAddress));
  const [returnedRow, setReturnedRow] = useState(resume.current?.selectedRow);
  const [view, setView] = useState<ViewConfig["layout"]>(() => {
    if (resume.current) return resume.current.view;
    const config = doc.getMap<Y.Map<unknown>>("collectionViews").get(id)?.toJSON();
    return validView(config) && config.collectionId===id ? config.layout : "table";
  });
  const [selectedTab, tab] = useState(resume.current?.tab ?? "");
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
  >(resume.current?.filters ?? {});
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
  const [gallerySizes, sizeGallery] = useState<Record<string, string>>(resume.current?.gallerySizes ?? {});
  const [hiddenCardFields, setHiddenCardFields] = useState<Record<string, string[]>>(resume.current?.hiddenCardFields ?? {});
  const [cover, setCover] = useState(resume.current?.cover ?? "");
  const [chartFormat, setChartFormat] = useState<CollectionChartFormat>(resume.current?.chart ?? "horizontal");
  const [openingModes, setOpeningModes] = useState<Partial<Record<string, ViewConfig["itemOpening"]>>>(
    resume.current?.itemOpening ? { [filterKey]: resume.current.itemOpening } : {},
  );
  const personalStore=record&&personalViewStore(record.context,record.roomId,viewAddress);
  const [queries,setQueries]=useState<Record<string,Query>>(()=>resume.current?.queries??personalStore?.read()??{});
  useEffect(()=>{personalStore?.write(queries)},[queries]);
  const activeSaved=doc.getMap<Y.Map<unknown>>("collectionViews").get(selectedTab);
  const sharedConfig=readQuery(activeSaved?.get("queryConfig"))??{};
  const config=queries[filterKey]??sharedConfig;
  const itemOpening = config.opening??openingModes[filterKey];
  const openingPreference = itemOpening ?? (["table","board","gallery"].includes(view) ? "side" : "page");
  const patch=(p:Query)=>{
    const next=readQuery(JSON.stringify({...config,...p}));
    if(!next)return notify("Não foi possível aplicar esta configuração. Confira os limites da vista.");
    setQueries(old=>({...old,[filterKey]:next}));
    if("date" in p)selectDate(undefined);
  };
  function resetQuery(){setQueries(old=>{const next={...old};delete next[filterKey];return next})}
  const apply = ({ layout, status, sort, cover, chartFormat, itemOpening }: ViewConfig, key:string, restore=false) => {
    setCover(layout === "gallery"?cover??"":"");
    if (layout === "chart") setChartFormat(chartFormat ?? "horizontal");
    setOpeningModes(previous => ({ ...previous, ["saved:" + key]: itemOpening }));
    setView(layout);
    if (layoutOptions.open) layoutOptions.close();
    searching(false)
    const target="saved:"+key
    filter(old=>restore&&old[target]?old:{...old,[target]:{query:"",sort,status}})
  };
  const [calendarDate, selectDate] = useState<string | undefined>(resume.current?.date);

  const order = useRef<string[]>([]);
  const returnTo = useRef<HTMLElement | null>(null);
  const [linking, link] = useState(false);
  const [laneName,setLaneName]=useState("");
  const [targetPage, selectPage] = useState("");
  const opening = useRef<{ path: string; route: string } | undefined>(undefined);
  const liveRoute = useRef(record?.context.path);
  liveRoute.current = record?.context.path;
  useEffect(() => () => { opening.current = undefined; }, []);

  function openRecordPage(collectionId: string, rowId: string, alongside = false) {
    const scope = record;
    if (!scope) return false;
    const path = recordPath(scope.path, collectionId, rowId);
    const entry = childMap(collectionStore(doc).get(collectionId), "rows")?.get(rowId);
    if (!path || !entry) return false;
    const pageId = entry.get("pageId");
    const route = scope.context.path;
    const navigate = (destination: string) => {
      const source = new URLSearchParams(route.split("?")[1]).get("record");
      const nested = source?.startsWith(path + ".") ? source.slice(path.length + 1) : undefined;
      if (collectionId === id) {
        rememberBaseView(scope.context, scope.roomId, viewAddress, {
          view, tab: selectedTab, label: pinned.find(v => v.key === selectedTab)?.config.name ?? activeLayout[1],
          route: source === path || nested ? recordPageRoute(route, paths.pages + "/" + scope.roomId, scope.path) : route,
          filters, queries, cover, chart: chartFormat, itemOpening, date: calendarDate, gallerySizes, hiddenCardFields, showSearch,
          selectedRow: rowId,
          scroll: rootElement?.closest(".co-scroll")?.scrollTop,
        });
      }
      const destinationRoute = baseItemRoute(destination, scope.roomId, path, nested);
      if (collectionId === id) setReturnedRow(rowId);
      if ((itemOpening ? itemOpening === "side" : alongside) && !source && scope.openItemAlongside)
        scope.openItemAlongside(destination, destinationRoute);
      else scope.context.navigate(destinationRoute);
    };
    if (typeof pageId === "string") {
      if (scope.rooms.some(room => room.id === pageId && room.kind === "page")) navigate(pageId);
      else notify("Página indisponível.");
      return true;
    }
    const acknowledged = scope.acknowledged;
    if (!acknowledged || locked || managed || scope.locked) return false;
    if (opening.current?.path === path && opening.current.route === route) return true;
    const attempt = { path, route };
    opening.current = attempt;
    const current = () => opening.current === attempt && liveRoute.current === route;
    void (async () => {
      try {
        if (!await acknowledged.current() || recordSaves(scope.rootDoc).snapshot() !== "saved") {
          if (current()) notify("Conclua a sincronização das alterações para abrir a página.");
          return;
        }
        if (!current()) return;
        const page = await service(scope.context).post(
          "/rooms/" + scope.roomId + "/records/" + path + "/materialize",
          {},
          crypto.randomUUID(),
        );
        if (current()) navigate(page.id);
      } catch {
        if (current()) notify("Não foi possível abrir a página do item. Tente novamente.");
      } finally {
        if (opening.current === attempt) opening.current = undefined;
      }
    })();
    return true;
  }
  function edit(rowId?: string, alongside = openingPreference === "side") {
    if (rowId && openRecordPage(id, rowId, alongside)) return;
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
    if (openRecordPage(link.collectionId, link.rowId)) return;
    follow((old) => [...old.slice(-39), link]);
  }
  const detail = useRef<HTMLElement>(null);
  const panelId = useId();
  const expandedRoute = useRef<string | undefined>(undefined);
  const viewOptions = useLibraryPopover();
  const newOptions = useLibraryPopover();
  const layoutOptions = useLibraryPopover("start");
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
  const [showSearch, searching] = useState(resume.current?.showSearch ?? false);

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
  const columnButton = useRef<HTMLButtonElement>(null);
  const fromProperties = useRef(false);
  const focusAddProperty = useRef(false);
  function openColumn(fromList = false) {
    fromProperties.current = fromList;
    setConfigure("create");
  }
  function closeProperties() {
    if (configure === "create" && fromProperties.current) {
      fromProperties.current = false;
      focusAddProperty.current = true;
      setConfigure("manage");
      return;
    }
    setConfigure(false);
    (configure === "manage" ? options.trigger.current : columnButton.current)?.focus({ preventScroll: true });
  }
  useEffect(() => {
    const panel = propertiesPanel.current;
    if (!configure || !panel) return;
    const trigger = configure === "manage" || fromProperties.current
      ? options.trigger.current
      : columnButton.current;
    function place() {
      if (!panel || !trigger) return;
      const rect = trigger.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;
      const left = Math.max(12, Math.min(rect.right - panel.offsetWidth, viewportWidth - panel.offsetWidth - 12));
      const below = viewportHeight - rect.bottom - 18;
      const above = rect.top - 18;
      const flip = below < Math.min(440, panel.scrollHeight) && above > below;
      panel.style.left = left + "px";
      panel.style.top = flip ? "auto" : Math.max(12, rect.bottom + 6) + "px";
      panel.style.bottom = flip ? Math.max(12, viewportHeight - rect.top + 6) + "px" : "auto";
      panel.style.maxHeight = Math.max(100, Math.min(viewportHeight - 24, flip ? above : below)) + "px";
    }
    panel.showPopover?.();
    const initial = focusAddProperty.current ? "[data-add-property]:not(:disabled)" : "input,button[data-field],button[data-add-property]:not(:disabled)";
    focusAddProperty.current = false;
    (panel.querySelector<HTMLElement>(initial) ?? panel.querySelector<HTMLElement>("header button"))
      ?.focus({ preventScroll: true });
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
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
  useLayoutEffect(() => {
    const scroller = rootElement?.closest(".co-scroll");
    const scroll = resume.current?.scroll;
    if (!scroller || scroll === undefined) return;
    const frame = requestAnimationFrame(() => {
      scroller.scrollTop = scroll;
      resume.current = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [rootElement]);
  const raw = localCollections.get(id);
  const metadata = useRecordProperties(id, raw);
  const relatedMetadata = useRecordProperties(currentId, currentId === id ? undefined : localCollections.get(currentId));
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
    if (!full && item && openRecordPage(currentId, item.id)) return;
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
  const selected = !full && currentId === id ? item?.id ?? returnedRow : undefined;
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
    if (selected && selected === item?.id)
      rootElement
        ?.querySelector('[aria-current="true"][data-collection-row]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [rootElement, selected, view, item?.id]);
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
    if (openRecordPage(id, rowId)) return;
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
  const memberNames = new Map(record?.context.members.map(member => [member.id, member.displayName]));
  const choices = statusChoices(data.statusOptions);
  const activeStatus = choices.find(choice => choice.id === statusFilter);
  const filtered = data.rows.filter(
    (row) =>
      (!activeStatus || (isStatus(statusFilter) ? row.status === statusFilter : statusValue(row, data.statusOptions) === statusFilter)) &&
      (!search ||
        [
          row.name,
          choices.find(choice => choice.id === statusValue(row, data.statusOptions))?.label,
          ...data.fields.map((f) =>
            fieldValue(
              f,
              row,
              relationRows(f, data.rows, collections),
              collections,
              id,
              memberNames,
              metadata.get(row.id.toLowerCase()),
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
    filtered.sort((a, b) =>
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
  const display=(r:Row,f:Field)=>fieldValue(f,r,relationRows(f,data.rows,collections),collections,id,memberNames,metadata.get(r.id.toLowerCase()));
  const cols=columns(data,display,memberNames);
  const byDate=(view==="calendar"||view==="timeline")&&config.date&&config.date!=="period"&&cols.get(config.date)?.kind==="date"?config.date:undefined;
  const matches=queryRows(filtered,config,cols,today,record?.context.bootstrap.membership.id??"");
  const visible=byDate?matches.map(r=>dateProjection(r,byDate)):matches;
  const groupKey=config.group&&cols.has(config.group)&&["table","list","gallery","board"].includes(view)&&(view!=="board"||cols.get(config.group)?.options)?config.group:(view==="board"?"status":"");
  const groupCol=cols.get(groupKey)??(view==="board"?cols.get("status"):undefined);
  const subCol=config.subgroup&&cols.get(config.subgroup);
  const groups=groupCol?partition(visible,groupCol,config.hideEmpty,config.groups):[];
  const cardCover=config.cover??(view==="gallery"?cover:"none");
  const cardFields=[...data.fields].sort((a,b)=>(config.cards?.indexOf(a.id)??-1)-(config.cards?.indexOf(b.id)??-1));
  const defaultHidden=hiddenCardFields[view+":"+tableView]??data.fields.filter(f=>["sequence","createdBy","editedBy","editedAt","createdAt","button","files"].includes(f.spec?.kind??"")).map(f=>f.id);
  const cardHidden=config.hidden??defaultHidden;
  const advanced=!!(config.filter?.rules.length||config.order?.length);
  const anchor =
    calendarDate ?? (view === "calendar" ? defaultDate(visible, today) : today);
  function reschedule(
    rowId: string,
    expected: string | undefined,
    period: string | undefined,
  ) {
    const target = records?.get(rowId);
    if(byDate){
      const current=target?.get(byDate) as string|undefined;
      if(!target||target.has("trashed")||locked||managed||current?.split("/").map(d=>d.slice(0,10)).join("/")!==expected)return false;
      const next=restoreHours(current,period);
      if(next&&!validDateProperty(next))return false;
      if(next)target.set(byDate,next);else target.delete(byDate);
      return true;
    }
    if (
      !target ||
      target.get("trashed") === true ||
      target.get("period") !== expected
    )
      return false;
    if(locked||record?.locked||managed)return false;
    if (period) target.set("period", period);
    else target.delete("period");
    return true;
  }
  function addRow(status = activeStatus?.id ?? "todo", date?: string, pageId?: string, grouped?:[string,string]) {
    if (locked||record?.locked||managed||!records || records.size >= collectionLimits.rows) return;
    const rowId = crypto.randomUUID();
    const choice = choices.find(option => option.id === status);
    records.set(
      rowId,
      new Y.Map<unknown>([
        ["name", ""],
        ...(pageId ? [["pageId", pageId] as [string, string]] : []),
        ["status", choice?.phase ?? "todo"],
        ...(choice && choice.id !== choice.phase ? [["stage", choice.id] as [string, string]] : []),
        ...(date ? [[byDate??"period", date] as [string, string]] : []),
        ...(grouped&&grouped[1]?[grouped]:[]),
        ["rank", Date.now()],
      ]),
    );
    setQuery("");
    if (pageId) return;
    if (view === "table" || view === "board") setPendingFocus(rowId);
    else edit(rowId);
  }

  function addField(name: string, spec?: PropertySpec, named = false) {
    // A label is persisted in the source page, which can outlive access to
    // the other page. Never auto-copy a protected title or field name.
    if (!named && (spec?.kind === "relation" || spec?.kind === "rollup") &&
        ((spec.collectionId && parseRelationAddress(spec.collectionId)) ||
          (spec.kind === "rollup" && spec.additional?.some(source => parseRelationAddress(source.collectionId)))))
      name = (spec.kind === "relation" ? "Relação " : "Agregação ") + ((fields?.size ?? 0) + 1);
    if (
      !fields ||
      fields.size >= collectionLimits.fields ||
      !permits(name.length) ||
      locked
    )
      return false;
    fields.set(
      crypto.randomUUID(),
      new Y.Map<unknown>([
        ["label", name],
        ...(spec ? [["spec", spec] as [string, PropertySpec]] : []),
        ["rank", Date.now()],
      ]),
    );
    return true;
  }

  function content(row: Row, field?: Field, source = data, entries = records, sourceId = id) {
    const label = field?.label || "Nome";
    if (field?.spec?.kind === "status") return (
      <StatusPicker label={label + " de " + (row.name || "item sem nome")}
        value={row.cells[field.id] ?? ""} options={source?.statusOptions} allowEmpty
        canCreate={!!record?.acknowledged} onChange={locked || managed ? undefined :
          change => changeStatus(row, sourceId, change, field.id)} />
    );
    if (field)
      return (
        <PropertyCell
          field={field}
          beforeSequence={record?.acknowledged ? async()=>await record.acknowledged!.current() : undefined}
          row={row}
          rows={source!.rows}
          label={label + " de " + (row.name || "item sem nome")}
          value={row.cells[field.id] ?? ""}
          metadata={(sourceId === id ? metadata : relatedMetadata).get(row.id.toLowerCase())}
          onAction={locked || managed ? undefined : async spec => {
            const action = spec.action;
            if (spec.action === "automation") {
              if (!record || record.path) return notify("A automação está disponível na base compartilhada de origem.");
              try {
                const result = await service(record.context).post<{ statuses: string[] }>(
                  buttonAutomationPath(record.roomId, sourceId) + "/run",
                  { rowId: row.id, fieldId: field.id, automationId: spec.automationId },
                  crypto.randomUUID(),
                );
                if (!result.statuses.length) notify("O item não atende às condições da automação.");
                else if (result.statuses.includes("unavailable")) notify("Um destino da automação está indisponível.");
                else if (result.statuses.includes("pending")) notify("Automação enviada para execução.");
                else notify("Execução registrada no histórico da base.");
              } catch {
                notify("Não foi possível executar a automação. Confira se ela está ativa e se a página foi sincronizada.");
              }
              return;
            }
            if (action === "open") {
              if (sourceId === currentId && row.id === item?.id) toggleFull();
              else open({ collectionId: sourceId, rowId: row.id });
              return;
            }
            const target = entries?.get(row.id);
            if (target && !target.has("trashed") && isStatus(action)) doc.transact(() => {
              setRecordStatus(target, { id: action, phase: action, label: "" });
            });
          }}
          changeFile={locked || managed ? undefined : (file, add) => {
            const target = entries?.get(row.id);
            const activeField = childMap(collectionStore(doc).get(sourceId), "fields")?.get(field.id);
            if (!target || target.has("trashed") || (activeField?.get("spec") as PropertySpec | undefined)?.kind !== "files") return false;
            const value = target.get(field.id);
            const ids = typeof value === "string" && value ? value.split(",") : [];
            const next = (add ? [...new Set([...ids, file])] : ids.filter(id => id !== file)).join(",");
            if ((next && next.split(",").length > filesPerCell) || !permits(next.length - (typeof value === "string" ? value.length : 0))) return false;
            if (next) target.set(field.id, next);
            else target.delete(field.id);
            return true;
          }}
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

  async function changeStatus(row: Row, sourceId: string, change: StatusChange, field?: string) {
    const collection = collectionStore(doc).get(sourceId);
    const target = childMap(collection, "rows")?.get(row.id);
    if (!target || target.has("trashed") || locked || managed || record?.locked) throw Error("Unavailable");
    const options = collectionStatusOptions(collection);
    const path = record && recordPath(record.path, sourceId, row.id);
    if (!record?.acknowledged && "choice" in change) {
      const choice = statusChoices(options).find(option => option.id === change.choice);
      if (field) {
        const spec = childMap(collection, "fields")?.get(field)?.get("spec") as PropertySpec | undefined;
        if (spec?.kind !== "status" ||
            (!choice && change.choice !== "")) throw Error("Unavailable");
        setText(target, field, change.choice);
      } else {
        if (!choice) throw Error("Unavailable");
        doc.transact(() => setRecordStatus(target, choice));
      }
      return;
    }
    if (!path || !record?.acknowledged || !await record.acknowledged.current()) throw Error("Pending");
    await service(record.context).post(
      "/rooms/" + record.roomId + "/records/" + path + "/status-choice",
      { ...change, ...(field ? { field } : {}), expected: field ? row.cells[field] ?? "" : statusValue(row, options) },
      crypto.randomUUID(),
    );
  }

  function statusControl(row: Row, entries = records) {
    const sourceId = entries === records ? id : currentId;
    const options = collectionStatusOptions(collectionStore(doc).get(sourceId));
    return (
      <StatusPicker label={"Status de " + (row.name || "item sem nome")} value={statusValue(row, options)}
        options={options} canCreate={!!record?.acknowledged}
        onChange={locked || managed || record?.locked ? undefined : change => changeStatus(row, sourceId, change)} />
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
        data-popover-option={inDetail || undefined}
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

  function propertyScope(sourceId:string, source:CollectionData) {
    const target=collectionStore(doc).get(sourceId);
    return locked||managed||!target?null:{fields:source.fields,rows:source.rows,async update(edit:Parameters<typeof editProperty>[1],rowId?:string){
      if("before" in edit && edit.link && rowId && edit.before.spec?.kind==="relation" &&
        edit.before.spec.collectionId && parseRelationAddress(edit.before.spec.collectionId)){
        const path=record && recordPath(record.path,sourceId,rowId);
        if(!path||!record?.acknowledged||!await record.acknowledged.current())return "Aguarde a sincronização da base.";
        const response=await service(record.context).post<{error?:string}>(
          "/rooms/"+record.roomId+"/records/"+path+"/property",{edit},crypto.randomUUID());
        return response.error;
      }
      return editProperty(target,edit,rowId);
    }};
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
          <PropertyScope.Provider value={propertyScope(currentId,currentData)}>
          <CollectionItem
            item={item}
            record={record && {
              path: recordPath(record.path, currentId, item.id),
            }}
            viewLabel={full && currentId===id ? pinned.find(v=>v.key===selectedTab)?.config.name ?? activeLayout[1] : undefined}
            controls={<ItemControls full={full} expand={itemPath ? toggleFull : undefined} sequence={sequence} move={step} />}
            move={currentId === id && canProtect && record && !item.pageId
              ? <ProtectRecord scope={record} collectionId={currentId} rowId={item.id} menu />
              : undefined}
            archive={managed ? undefined : () => setTrashConfirmation({
              action: "move", item: { id: item.id, name: item.name, collectionId: currentId },
            })}
            data={currentData}
            back={previous ? () => follow(prior) : undefined}
            close={() => closeItem()}
            rename={(name) =>
              setText(currentRecords.get(item.id), "name", name)
            }
            field={(f) => managed
              ? <span>{item.cells[f.id] || "—"}</span>
              : content(item, f, currentData, currentRecords, currentId)}
            readOnly={managed}
            status={managed ? null : statusControl(item, currentRecords)}
            remove={managed ? null : removeControl(item, currentId, true)}
            save={(key, value) => {
              const target = currentRecords.get(item.id);
              if (value) target?.set(key, value);
              else target?.delete(key);
            }}
          />
          </PropertyScope.Provider>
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
  const renderView=(visible:Row[])=>(view === "form" ? null : view === "map" ? (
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
              reschedule,
            }}
            edit={rowId => edit(rowId, true)}
            rows={visible}
            manual={sort === "rank"&&!config.order?.length&&!groupCol}
            status={activeStatus?.phase ?? "todo"}
            add={() => addRow()}
            addColumn={locked || managed ? undefined : () => openColumn()}
            columnButton={columnButton}
            columnOpen={configure === "create"}
          />
        ) : view === "calendar" ? (
          <CollectionCalendar
            rows={visible}
            statusOptions={data.statusOptions}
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
            statusOptions={data.statusOptions}
            cover={cardCover} queryConfig={config} columns={cols} cardHidden={cardHidden} recordMeta={metadata}
            chartFormat={config.chart??chartFormat}
            changeChartFormat={chart=>patch({chart})}
            allRows={data.rows}
            preview={(row, field) => fieldValue(
              field, row, relationRows(field, data.rows, collections), collections, id,
              memberNames, metadata.get(row.id.toLowerCase()),
            )}
            statusControl={statusControl}
            content={content}
            layout={view}
            rows={visible}
            fields={view==="gallery"?cardFields:data.fields}
            edit={edit}
            create={(date) => addRow(undefined, date)}
            reschedule={reschedule}
            full={records.size >= collectionLimits.rows}
          />
        ) : (
          <div className="collab-collection-board">
            {groups.filter(g=>groupKey!=="status"||!activeStatus||g.rows.length||g.id===activeStatus.id).map((g)=>{
                const cards=g.rows;
                const status={...g,phase:choices.find(c=>c.id===g.id)?.phase??"todo"};
                const lanes=subCol?partition(cards,subCol,true):[{id:"all",label:"",rows:cards}];
                const dragType="application/x-orgmap-card-"+id.toLowerCase();
                const canMove=!locked&&!managed&&!!groupCol?.options;
                return (<section key={g.id} data-status={status.phase} aria-label={g.label}
                  onDragOver={e=>{if(canMove&&e.dataTransfer.types.includes(dragType)){e.preventDefault();e.stopPropagation();e.currentTarget.dataset.drop="true"}}}
                  onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as globalThis.Node))delete e.currentTarget.dataset.drop}}
                  onDrop={e=>{
                    delete e.currentTarget.dataset.drop;
                    if(!canMove||!groupCol)return;
                    const [rowId,from]=e.dataTransfer.getData(dragType).split(":");
                    const row=visible.find(r=>r.id===rowId);
                    if(!row||from===g.id)return;
                    e.preventDefault();e.stopPropagation();
                    if(groupCol.id==="status"||groupCol.kind==="status"){
                      void changeStatus(row,id,{choice:g.id},groupCol.id==="status"?undefined:groupCol.id).catch(()=>notify("Não foi possível mover o cartão."));return;
                    }
                    const target=records.get(row.id);if(!target||target.has("trashed"))return;
                    const old=row.cells[groupCol.id]??"";
                    if((target.get(groupCol.id)??"")!==old)return notify("O cartão mudou. Tente novamente.");
                    const single=data.fields.find(f=>f.id===groupCol.id)?.presentation?.single;
                    const many=groupCol.kind==="multiSelect"||(groupCol.kind==="person"&&!single);
                    const next=many&&g.id?[...new Set([...old.split(",").filter(i=>i&&i!==from),g.id])].join(","):g.id;
                    setText(target,groupCol.id,next);
                  }}>
                    <header className="cb-stage">
                      <h4><span className="cb-status">{g.label}</span><small>{cards.length}</small></h4>
                    </header>
                    {lanes.map(lane=><Lane key={lane.id}>{lane.label&&<h5 className="vq-subtitle">{lane.label} · {lane.rows.length}</h5>}{lane.rows.map((row) => {
                      const name = row.name || "Item sem nome";
                      const hidden = cardHidden;
                      const properties = cardFields.filter(field => !hidden.includes(field.id)&&field.id!==groupKey)
                        .flatMap(field => {
                          const value = fieldValue(field, row, relationRows(field, data.rows, collections), collections, id, memberNames, metadata.get(row.id.toLowerCase()));
                          if (!value || (field.spec?.kind === "checkbox" && !row.cells[field.id])) return [];
                          return [{ field, value }];
                        });
                      return (
                        <article key={row.id} {...cardTint(cols.get(config.tint??""),row)} draggable={canMove}
                          onClick={event=>openCardBody(event,()=>edit(row.id))}
                          onDragStart={e=>{e.stopPropagation();e.dataTransfer.effectAllowed="move";e.dataTransfer.setData(dragType,row.id+":"+g.id)}}
                          onDragEnd={e=>e.currentTarget.closest(".collab-collection-board")?.querySelectorAll("[data-drop]").forEach(el=>el.removeAttribute("data-drop"))}
                          data-collection-row={row.id} aria-current={selected === row.id || undefined}>
                          <button type="button" className="cb-open" aria-label={"Abrir " + name} onClick={() => edit(row.id)}>
                            {cardCover!=="none"&&<BoardPreview text={cardCover==="period"?periodLabel(row.period):cols.get(cardCover)?.text(row)} row={row} cover={cardCover} field={data.fields.find(f=>f.id===cardCover)} resource={metadata.get(row.id.toLowerCase())?.assetId}/>}
                            <strong>{name}</strong>
                          </button>
                          {(row.period || properties.length > 0) && (
                            <dl className="cb-properties">
                              {row.period && <div>
                                <dt><CalendarDays size={14} aria-hidden="true" /> <span>Período</span></dt>
                                <dd>{periodLabel(row.period)}</dd>
                              </div>}
                              {properties.map(({ field, value }) => {
                                const Icon = propertyIcons[field.spec?.kind ?? "text"];
                                const spec = field.spec;
                                const tags = spec?.kind === "select" || spec?.kind === "multiSelect"
                                  ? row.cells[field.id]?.split(",").map(index => spec.options[Number(index)]).filter(Boolean)
                                  : undefined;
                                return <div key={field.id}>
                                  <dt><Icon size={14} aria-hidden="true" /><span>{field.label || "Sem nome"}</span></dt>
                                  <dd title={value} className={tags ? "cb-tags" : undefined}>
                                    {tags ? tags.map(tag => <span key={tag}>{tag}</span>) : value}
                                  </dd>
                                </div>;
                              })}
                            </dl>
                          )}
                          <details className="cb-edit">
                            <summary aria-label={"Editar cartão · " + name} title="Editar cartão">
                              <Ellipsis size={16} aria-hidden="true" />
                            </summary>
                            <div className="cb-edit-fields">
                              <label><small>Nome</small>{content(row)}</label>
                              {data.fields.map(field => (
                                <div className="cb-property" key={field.id}>
                                  <PropertyMenu field={field} />
                                  {content(row, field)}
                                </div>
                              ))}
                              <div className="collab-collection-card-tools">
                                {statusControl(row)}
                                {removeControl(row)}
                              </div>
                            </div>
                          </details>
                        </article>
                      );
                    })}</Lane>)}
                    <button type="button" className="cb-add-card"
                      aria-label={"Novo item em " + status.label}
                      disabled={records.size >= collectionLimits.rows} onClick={() => groupKey==="status"?addRow(status.id):addRow(undefined,undefined,undefined,[groupKey,g.id])}>
                      <Plus size={15} aria-hidden="true" /> Novo item
                    </button>
                  </section>
                );
              })}
            {!locked&&!record?.locked&&(groupCol?.kind==="status"||groupCol?.kind==="select"||groupCol?.kind==="multiSelect")&&
            <details className="vq-lane"><summary><Plus size={15}/>Novo grupo</summary>
              <form onSubmit={e=>{
                e.preventDefault();const label=laneName.trim();
                if(!label||!collection)return;
                const field=data.fields.find(f=>f.id===groupKey);
                const spec=field?.spec;
                const error=groupCol.kind==="status"?editProperty(collection,{status:{id:crypto.randomUUID(),label,phase:"todo"}}):
                field&&(spec?.kind==="select"||spec?.kind==="multiSelect")?editProperty(collection,{before:field,spec:{...spec,options:[...spec.options,label]}}):"Propriedade indisponível.";
                if(error)return notify(error);
                setLaneName("");if(config.hideEmpty)patch({hideEmpty:false});
                e.currentTarget.closest("details")!.open=false;
              }}>
              <input required aria-label="Nome do grupo" value={laneName} maxLength={groupCol.kind==="status"?40:48} placeholder="Nome do grupo" onChange={e=>setLaneName(e.target.value)}/>
              <button type="submit" disabled={!laneName.trim()}>Criar grupo</button>
              </form>
            </details>}
          </div>
        ));
  return (
    <NodeViewWrapper
      contentEditable={false}
      className="collab-collection"
      data-search-collection={id}
      data-collection-layout={view}
      data-card-size={config.size??(view==="gallery"?gallerySizes[tableView]:undefined)} data-card-ratio={config.ratio} data-card-fit={config.fit||undefined}
      ref={setRootElement}
    >
      <PropertyScope.Provider value={propertyScope(id,data)}>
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
              if (layoutOptions.open) layoutOptions.close();
              if (viewOptions.open) viewOptions.close();
              searching(false);
            }
          }}
        >
          <div className="cv-tabs" ref={tabsRef} role="group" aria-label="Vistas da base">
            <button
              className="cv-tab"
              ref={layoutOptions.trigger}
              aria-label="Escolher visualização"
              aria-expanded={layoutOptions.open}
              aria-controls={layoutOptions.id}
              popoverTarget={layoutOptions.id}
              aria-pressed={
                !selectedTab || !pinned.some((v) => v.key === selectedTab)
              }
              onClick={event => {
                event.preventDefault();
                layoutOptions.toggle('button[aria-pressed="true"]');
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
                    if (viewOptions.open) viewOptions.close();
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
                if (layoutOptions.open) layoutOptions.close();
                if (active) setQuery("");
              }}
            >
              <Search size={16} />
            </button>
            <button
              type="button"
              ref={viewOptions.trigger}
              className="library-icon-button"
              aria-label="Opções da vista"
              title="Opções da vista"
              aria-expanded={viewOptions.open}
              aria-controls={viewOptions.id}
              data-active={advanced || !!statusFilter || sort !== "rank" || undefined}
              popoverTarget={viewOptions.id}
              onClick={(event) => {
                event.preventDefault();
                if (layoutOptions.open) layoutOptions.close();
                viewOptions.toggle(".vq-title");
              }}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {(advanced || statusFilter || sort !== "rank") && <i aria-hidden="true" />}
            </button>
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
            {view !== "table" && !locked && (
              <button type="button" ref={columnButton} className="cv-add-property-trigger"
                aria-label="Adicionar coluna" title={data.fields.length >= collectionLimits.fields
                  ? "Limite de colunas atingido" : "Adicionar coluna"}
                aria-haspopup="dialog" aria-expanded={configure === "create" && !fromProperties.current}
                disabled={data.fields.length >= collectionLimits.fields}
                onClick={() => openColumn()}>
                <Columns3 size={16} aria-hidden="true" /> <span>Adicionar coluna</span>
              </button>
            )}
            {view !== "form" && (
              <div className="cv-new-group">
              <button
                type="button"
                className="collab-collection-add"
                aria-label="Novo item"
                disabled={records.size >= collectionLimits.rows}
                title={
                  view === "calendar" ? "Novo item em " + anchor : "Novo item"
                }
                onClick={() =>
                  addRow(undefined, view === "calendar" ? anchor : undefined)
                }
              >
                <Plus size={14} aria-hidden="true" />
                Novo
              </button>
                {view === "table" && record && !locked && (
                  <button type="button" className="cv-new-options" ref={newOptions.trigger}
                    aria-label="Opções de novo item" title="Opções de novo item"
                    aria-expanded={newOptions.open} aria-controls={newOptions.id}
                    popoverTarget={newOptions.id}
                    onClick={event => { event.preventDefault(); newOptions.toggle(); }}>
                    <ChevronDown size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        <div
          id={options.id}
          ref={options.panel}
          className="library-popover db-actions"
          aria-label="Opções da base de dados"
          role="group"
          popover="auto"
          onToggle={options.sync}
          onKeyDown={options.navigate}
        >
          <div className="library-popover-heading">{data.title || "Base de dados"}</div>
          {view === "table" && (
            <>
              <button type="button" data-popover-option className="library-popover-option" disabled={!visible.length}
                title="Baixar as linhas filtradas, sem relações, cálculos ou dados de páginas vinculadas"
                onClick={() => { options.close(); downloadCsv(data, visible); }}>
                <Download size={16} /> Exportar vista CSV
              </button>
              <button type="button" data-popover-option className="library-popover-option" disabled={records.size >= collectionLimits.rows}
                onClick={() => { options.close(); tableActions.current?.append(options.trigger.current); }}>
                <ClipboardList size={16} /> Colar linhas · CSV
              </button>
              <hr />
            </>
          )}
          <button type="button" data-popover-option className="library-popover-option"
            onClick={() => { options.close(); setConfigure("manage"); }}>
            <Columns3 size={16} aria-hidden="true" /> Propriedades
          </button>
          <DuplicateCollection collectionId={id} title={data.title} root={rootElement} notify={notify}
            menuClose={options.close} />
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
        {view === "table" && record && !locked && (
          <div id={newOptions.id} ref={newOptions.panel} className="library-popover db-new"
            aria-label="Opções de novo item" role="group" popover="auto"
            onToggle={newOptions.sync} onKeyDown={newOptions.navigate}>
            <button type="button" data-popover-option className="library-popover-option"
              disabled={records.size >= collectionLimits.rows}
              onClick={() => {
                newOptions.close();
                link(!linking);
                selectPage("");
                if (!linking) requestAnimationFrame(() => rootElement?.querySelector<HTMLButtonElement>(".cv-page-link .cl-choice > button")?.focus());
              }}>
              <ArrowUpRight size={16} aria-hidden="true" /> Vincular página existente
            </button>
          </div>
        )}
        {linking && view === "table" && !locked && (
          <div className="cv-page-link">
            <div className="vq"><Pick label="Página existente" value={targetPage} onPick={selectPage} items={[{id:"",label:"Escolha uma página"},...candidates.map(p=>({id:p.id,label:p.title+(p.personal?" · Só você":"")}))]}/></div>
            <small>Campos de mesmo nome, inclusive de tipos diferentes, ficam separados. O acesso à página é preservado.</small>
            <button type="button" disabled={!candidates.some(p => p.id === targetPage) || records.size >= collectionLimits.rows}
              onClick={() => { addRow(undefined, undefined, targetPage); link(false); }}>Vincular mantendo campos separados</button>
            <button type="button" onClick={() => link(false)}>Cancelar</button>
          </div>
        )}
        <div
          id={layoutOptions.id}
          className="library-popover cv-layout-options"
          ref={layoutOptions.panel}
          popover="auto"
          onToggle={layoutOptions.sync}
          onKeyDown={e=>{
            if(e.key==="Escape"){
              e.preventDefault()
              e.stopPropagation()
              layoutOptions.close()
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
          <div className="library-popover-heading">Visualização</div>
          {layouts.map(([kind, label, Icon]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={view === kind}
              onClick={() => {
                setView(kind);setCover("");setChartFormat("horizontal");
                if (layoutOptions.open) layoutOptions.close();
                tab("");
                searching(false);
              }}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        {(showSearch || !!query) && (
          <div className="cv-search-row">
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
          </div>
        )}
        <div id={viewOptions.id} ref={viewOptions.panel} className="library-popover cv-view-options"
          aria-label="Opções da vista" role="group" popover="auto" onToggle={viewOptions.sync}
          onKeyDown={event => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            viewOptions.close();
          }}>
          <header className="vq-heading">
            <strong className="vq-title" tabIndex={-1}>Opções da vista</strong>
            <span>{pinned.find(v=>v.key===selectedTab)?.config.name ?? activeLayout[1]}</span>
          </header>
          {view!=="form"&&<>
          <ViewControls opening={<div className="vq-line vq-opening"><span>Abrir itens em</span><Pick label="Abrir itens em" items={[{id:"side",label:"Painel lateral"},{id:"page",label:"Página inteira"}]} value={openingPreference} onPick={v=>patch({opening:v==="side"?"side":"page"})}/></div>}
            view={view} cols={[...cols.values()]} fields={data.fields}
            q={{...config,hidden:cardHidden,cover:cardCover||"page"}} results={visible.length} patch={patch} groupNames={groups}
            personal={!!queries[filterKey]} reset={resetQuery}
            share={activeSaved&&!locked&&!managed&&activeSaved.get("collectionId")===id?()=>{
              doc.transact(()=>{
                activeSaved.set("queryConfig",JSON.stringify(config));
                activeSaved.set("sort",sort);activeSaved.set("status",statusFilter);
              });resetQuery();notify("Vista atualizada para todos.");
            }:undefined}/>
          </>}
          <div className="cv-view-section cv-view-saved">
            <SavedViews
              doc={doc}
              collectionId={id}
              activeView={selectedTab}
              config={{
                layout: view,
                queryConfig:JSON.stringify(config),
                status: statusFilter,
                sort,
                ...(view === "gallery" && cover ? { cover } : {}),
                ...(view === "chart" ? { chartFormat } : {}),
                ...(itemOpening ? { itemOpening } : {}),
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
          </div>
        </div>
        {configure && (
          <div
            key={configure}
            className={"cv-property-panel" + (configure === "create" ? " cv-column-panel" : "")}
            ref={propertiesPanel}
            popover="auto"
            onToggle={(e) => {
              if (e.newState === "closed" && e.currentTarget === propertiesPanel.current)
                setConfigure(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeProperties();
              }
            }}
            role="dialog"
            aria-label={configure === "create" ? "Nova coluna" : "Configurar propriedades"}
          >
            <header>
              <strong>{configure === "create" ? "Nova coluna" : "Propriedades"}</strong>
              <button
                type="button"
                aria-label="Fechar"
                onClick={closeProperties}
              >
                <X size={17} />
              </button>
            </header>
            {configure === "create" ? (
              <PropertyCreation fields={data.fields} add={(name, spec, named) => {
                if (!addField(name, spec, named)) return false;
                closeProperties();
                return true;
              }} />
            ) : <PropertySettings
              fields={data.fields}
              create={() => openColumn(true)}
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
              reviseAction={(id, previous, next) => {
                const field = fields.get(id);
                if (!locked && field && validSpec(next) &&
                    JSON.stringify(field.get("spec")) === JSON.stringify(previous)) field.set("spec", next);
              }}
              rename={(id, label) => setText(fields.get(id), "label", label)}
            />}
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
                    ...(input.stage ? { stage: input.stage } : {}),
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
        {view!=="form" && (advanced || statusFilter || search || sort!=="rank") && (
          <div className="cv-summary">
            <span role="status">{visible.length} de {data.rows.length} {data.rows.length===1?"item":"itens"}</span>
            {!!config.filter?.rules.length&&<button type="button" onClick={()=>patch({filter:undefined})}>Limpar condições ×</button>}
            {!!config.order?.length&&<button type="button" onClick={()=>patch({order:undefined})}>Limpar ordenação ×</button>}
            {statusFilter&&<button type="button" onClick={()=>setStatusFilter("")} aria-label="Remover filtro de status">{activeStatus?.label ?? "Status indisponível"} ×</button>}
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
        {!visible.length && (view === "gallery" || view === "chart") ? null : groupCol&&view!=="board"&&view!=="form"?groups.map(g=><details key={g.id} className="vq-group" open>
          <summary>{g.label} <small>{g.rows.length}</small></summary>
          {subCol?partition(g.rows,subCol,true).map(sub=><details className="vq-group" open key={sub.id}><summary>{sub.label} <small>{sub.rows.length}</small></summary>{renderView(sub.rows)}</details>):renderView(g.rows)}
        </details>):renderView(visible)}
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
      </PropertyScope.Provider>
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
