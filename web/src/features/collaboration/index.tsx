import { WorkspaceSurface } from "../../WorkspaceSurface";
import { useLocalization } from "../../localization";
import { watchCatalog } from "./watchCatalog";
import { ChannelLoading } from "./ChannelLoading";
import { PageAutomationLaunch } from "./PageAutomationLaunch";
import { ResponseOnlyForm } from "./ResponseOnlyForm";
import { resourceLocations } from "./RoomVisits";
import { RoomBoundary } from "./RoomBoundary";
import { isFluxerResource, restrictFluxerResources } from "./FluxerResources";
import { announceChannelSession, channelCheckPending, channelGrant, resumeCatalog } from "./FluxerSession";
import { useFluxerOutlet } from "./FluxerMount";
import { takeChannelOpening } from "./ChannelOpening";
import { fluxerAnchor, fluxerDestination } from "./FluxerRoutes";
import { Fluxer, fluxerAvailable } from "./Fluxer";
import { LibraryDivider } from "./LibraryDivider";
import { folderUrl } from "./LibraryFolder";
import { LibraryShelves, type Layout } from "./LibraryShelves";
import { LibraryCircleFilter, LibraryCircleChip } from "./LibraryCircleFilter";
import { LibraryPageName } from "./LibraryPageName";
import { useLibraryPageOrder } from "./LibraryPageOrder";
import { ConversationDirectory } from "./ConversationAvatar";
import { LibraryPreview } from "./LibraryPreview";
import { LibrarySearch, useLibrarySearch } from "./LibrarySearch";
import type { PageJump } from "./PageSearchJump";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  useCallback,
  lazy,
  Suspense,
} from "react";
import {
  Plus,
  Settings2,
  ArrowRight,
  LockKeyhole,
  X,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import {
  paths,
  pluginOf,
  manifests,
  urlFor,
  pluginNames,
  spaceUrl,
  isChannelPage,
} from "./metadata";
import { KnowledgeHome, type LibraryReturn } from "./KnowledgeHome";
import { Library, Manage, action, icon, visit, recent } from "./Library";
import {
  hasUnread,
  service,
  kinds,
  pluginFor,
  type Catalog,
  type Kind,
  type Open,
  type Room,
} from "./model";
import { Placement, circles } from "./Placement";
import { RoomView, preloadRoomEditor } from "./RoomView";
import "./style.css";
import "./KnowledgeSidebar.css";

const BaseTemplate = lazy(() => import("./BaseTemplate"));
const Policy = lazy(() =>
  import("./ChannelPolicy").then((m) => ({ default: m.ChannelPolicy })),
);
type Create = { kind: Kind; personal: boolean; parent?: Room; channelLink?: string };
function Workspace({ context: c }: { context: FeatureContext }) {
  const { t } = useLocalization();
  const [catalog, set] = useState<Catalog>(),
    [dialog, show] = useState<Create>(),
    [busy, pending] = useState(false),
    [error, report] = useState(""),
    [query, find] = useState("");
  const [policy, configure] = useState(false);
  const [jump, seek] = useState<PageJump>();
  const [folded, fold] = useState<Set<string>>(new Set());
  const modal = useRef<HTMLDialogElement>(null);
  const owner = c.bootstrap.membership.orgRole === "OWNER";
  const [, , id, focus] = c.path.split("?")[0].split("/");
  const plugin = pluginOf(c.path)!;
  const mayCreatePage = c.bootstrap.membership.memberType !== "GUEST";
  const templateToken = plugin === "pages" && !id && mayCreatePage
    ? /^#base-template-([A-Za-z0-9_-]{43})$/.exec(c.hash ?? "")?.[1]
    : undefined;
  const filter = new URLSearchParams(c.path.split("?")[1]).get("circle");
  useEffect(() => { preloadRoomEditor(c.path); }, [c.path]);

  const [area, selectArea] = useState(plugin);
  const grant = plugin === "chat" ? channelGrant(catalog) : undefined;
  const fluxerRoutes = grant?.routes;
  useEffect(() => {
    if (grant && fluxerAvailable(grant.origin)) announceChannelSession();
  }, [grant?.viewer, grant?.origin]);
  const [sidebarWidth, setSidebarWidth] = useState(0);
  const anchor =
    plugin === "chat" ? fluxerAnchor(c.path, fluxerRoutes) : undefined;
  const integrated = !!grant && !!fluxerAvailable(grant.origin);
  const fluxer = !!(
    integrated &&
    !focus &&
    (!id || (fluxerRoutes && Object.hasOwn(fluxerRoutes, id)))
  );
  const linked = catalog?.rooms.filter((r) => fluxerRoutes?.[r.id]);
  const defaultChannel =
    linked?.find((r) => (!filter || r.circleId === filter) && !r.forum) ??
    linked?.find((r) => r.circleId === filter) ??
    linked?.[0];
  const base = paths[plugin];
  const suffix = filter ? "?circle=" + encodeURIComponent(filter) : "";
  const listPath = base + suffix;
  const section =
    plugin === "pages" && c.bootstrap.membership.memberType !== "GUEST"
      ? new URLSearchParams(c.path.split("?")[1]).get("section")
      : null;
  const [browsePages, setBrowsePages] = useState(false);
  const libraryScope = JSON.stringify([
    c.organizationId,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
    filter,
  ]);
  const [shelves, reportShelves] = useState<{
    scope: string;
    layout: Layout;
  }>();
  const onLayout = useCallback(
    (layout: Layout) => reportShelves({ scope: libraryScope, layout }),
    [libraryScope],
  );
  // Retain only the home position across plugin switches. Changing the
  // membership, authorization revision or filter invalidates it.
  const [libraryReturn, rememberLibrary] = useState<{
    scope: string;
    state: LibraryReturn;
  }>();
  useEffect(() => {
    rememberLibrary((previous) =>
      previous?.scope === libraryScope ? previous : undefined,
    );
  }, [libraryScope]);
  const [folderHost, setFolderHost] = useState<HTMLDivElement | null>(null);
  const belongs = (r: Room) => pluginFor[r.kind] === plugin;
  const inWorkspace = (r: Room) =>
    belongs(r) ||
    (plugin === "chat" &&
      catalog?.enabled.includes("pages") &&
      isChannelPage(r));
  const unavailableLink = anchor !== undefined && (!anchor || !fluxer);
  const room = unavailableLink
    ? undefined
    : catalog?.rooms.find(
        (r) =>
          r.id === id &&
          (plugin !== "chat"
            ? belongs(r)
            : integrated && isFluxerResource(catalog.enabled, r)),
      );
  const missingResource = integrated && !!id && !room && !fluxer;
  const embedded =
    missingResource ||
    (integrated && (room?.kind === "board" || room?.kind === "page"));
  const api = service(c);
  useEffect(() => {
    if (jump && jump.pageId !== id) seek(undefined);
  }, [id]);
  const open: Open = (id, mid) => {
    seek(undefined);
    const target = catalog?.rooms.find((r) => r.id === id);
    if (target)
      c.navigate(
        integrated && catalog && isFluxerResource(catalog.enabled, target)
          ? base + "/" + target.id + (mid ? "/" + encodeURIComponent(mid) : "")
          : spaceUrl(plugin, target, mid) +
              (inWorkspace(target) &&
              (target.circleId === filter || target.kind === "dm")
                ? suffix
                : ""),
      );
  };
  useEffect(() => {
    if (room) visit(c, room.id);
  }, [room?.id]);
  useEffect(() => {
    if (plugin === "chat" || !catalog) return;
    const destination =
      room && catalog.enabled.includes(plugin) && belongs(room)
        ? paths[plugin] + "/" + room.id
        : undefined;
    resourceLocations.get(c)?.(destination);
  }, [c, catalog, room, plugin]);
  const seq = useRef(0);
  // A focus check may revoke an embedded resource before the next poll.
  // It can only narrow the current catalog, never restore an older grant.
  const restrictResources = useCallback((fresh: Catalog) => {
    seq.current++;
    set((current) => current && restrictFluxerResources(current, fresh));
  }, []);
  const priorPlugins = useRef<string | undefined>(undefined);
  const visitScope = useMemo(() => ({
    controller: new AbortController(),
    request: undefined as AbortController | undefined,
  }), [plugin]);
  useLayoutEffect(() => {
    // StrictMode replays effects in development.
    if (visitScope.controller.signal.aborted) visitScope.controller = new AbortController();
    return () => {
      visitScope.controller.abort();
      seq.current++;
    };
  }, [visitScope]);
  const outletRef = useRef<ReturnType<typeof useFluxerOutlet>>(null);
  async function load() {
    if (visitScope.controller.signal.aborted) return;
    // A fresh foreground check or mutation supersedes the preceding read.
    // Polling never preempts it, even when the server takes over 4.5 seconds.
    visitScope.request?.abort();
    const request = new AbortController();
    visitScope.request = request;
    const signal = AbortSignal.any([visitScope.controller.signal, request.signal]);
    const n = ++seq.current;
    try {
      const resuming = plugin === "chat" && outletRef.current?.isParked();
      const data = resuming
        ? await resumeCatalog(c, signal, () => {
          if (seq.current === n) outletRef.current?.discardFrame();
        })
        : plugin === "chat"
          ? await (takeChannelOpening(c) ?? api.get<Catalog>("", signal))
          : await api.get<Catalog>("?scope=resources", signal);
      if (signal.aborted || seq.current !== n) return;
      if (!data) {
        outletRef.current?.checkResources();
        await c.refreshSession?.();
        throw Error("SESSION_CHANGED");
      }
      if (seq.current === n) {
        const signature = data.enabled.join(",");
        if (
          priorPlugins.current !== undefined &&
          priorPlugins.current !== signature
        )
          window.dispatchEvent(new Event("orgmap:plugins"));
        priorPlugins.current = signature;
        if (plugin !== "chat") outletRef.current?.checkResources(data);
        else if (!channelGrant(data)) outletRef.current?.discardFrame();
        set(data);
        if (!modal.current?.open) report("");
      }
    } catch (e) {
      if (!signal.aborted && seq.current === n) {
        if (plugin === "chat") outletRef.current?.discardFrame();
        else outletRef.current?.checkResources();
        const code = (e as { code?: string }).code;
        if (plugin === "chat" || code !== "NETWORK_ERROR") {
          set(undefined);
          show(undefined);
          seek(undefined);
          find("");
          configure(false);
        }
        report(
          code === "NETWORK_ERROR"
            ? "Confira a conexão e tente novamente."
            : "Não foi possível confirmar seu acesso. Confira se você está na organização certa ou peça ajuda a quem administra o espaço.",
        );
      }
    } finally {
      if (visitScope.request === request) visitScope.request = undefined;
    }
  }
  const ownsResume = useRef(false);
  useLayoutEffect(() => {
    ownsResume.current = integrated && !unavailableLink && (fluxer || embedded);
  });
  const currentLoad = useRef(load);
  const pageOrder = useLibraryPageOrder(c, catalog?.rooms ?? [], () => void currentLoad.current(), parent => {
    fold(previous => {
      const next = new Set(previous);
      next.delete(parent);
      return next;
    });
  });
  useLayoutEffect(() => { currentLoad.current = load; });
  useEffect(() => {
    void currentLoad.current();
    return watchCatalog(
      window, document,
      () => void currentLoad.current(),
      () => ownsResume.current,
      () => !!visitScope.request || (ownsResume.current && channelCheckPending(c)),
    );
  }, [plugin, c.bootstrap]);
  useEffect(() => {
    if (plugin === "pages" && id && !room && !visitScope.request)
      void currentLoad.current();
  }, [plugin, id]);
  useEffect(() => {
    if (!dialog) return modal.current?.close();
    modal.current?.showModal();
  }, [dialog]);
  function launch(kind: Kind, personal = false, parent?: Room) {
    if (kind !== "page" && kind !== "board") return;
    report("");
    show({ kind, personal, parent });
  }
  async function save(data: FormData) {
    if (!dialog || busy) return;
    pending(true);
    report("");
    const kind = dialog.kind;
    const { signal } = visitScope.controller;
    try {
      const title = String(data.get("title") ?? "").trim();
      if (!title) throw Error("Informe um nome.");
      const result = await api.post("/rooms", {
        kind,
        title,
        personal: dialog.personal,
        channelLink: dialog.channelLink,
        parentId: data.get("parentId") || null,
        circleId: data.get("circleId") || null,
      });
      if (signal.aborted) return;
      show(undefined);
      find("");
      fold(new Set());
      if (dialog.channelLink) {
        c.navigate(paths.pages + "/" + result.id);
        return;
      }
      await load();
      if (signal.aborted) return;
      c.navigate(
        base +
          "/" +
          result.id +
          (data.get("circleId") === filter ? suffix : ""),
      );
    } catch (e) {
      if (!signal.aborted) report(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      if (!signal.aborted) pending(false);
    }
  }
  const filtered = (catalog?.rooms ?? []).filter(
    (r) => belongs(r) && (!filter || r.circleId === filter),
  );
  const librarySearch = useLibrarySearch(
    c,
    plugin === "pages" && catalog?.enabled.includes("pages") ? filtered : [],
    plugin === "pages" ? query : "",
  );
  // Keep only the isolated frame across plugins. Do not paint even one render
  // using the previous workspace's data or resolve its pending dialogs here.
  if (area !== plugin) {
    selectArea(plugin);
    set(undefined);
    show(undefined);
    pending(false);
    configure(false);
    report("");
    find("");
    seek(undefined);
    fold(new Set());
    setBrowsePages(false);
    reportShelves(undefined);
    librarySearch.pick("");
  }

  const choosePage = (page: Room, body: boolean, recordPath?: string) => {
    const record = recordPath
      ? (suffix ? "&" : "?") + "record=" + recordPath
      : "";
    const destination = urlFor(page) + suffix + record;
    seek(
      body || recordPath
        ? { pageId: page.id, query: query.trim(), recordPath }
        : undefined,
    );
    if (destination !== c.path) c.navigate(destination);
  };
  const shellClass =
    "co-shell" +
    (browsePages && plugin === "pages" ? " kh-browse" : "") +
    (room || fluxer || templateToken || missingResource || (section && !librarySearch.open) ? " co-active" : "");
  const present = grant && integrated && !unavailableLink && (fluxer || embedded);
  const outlet = useFluxerOutlet(present ? {
    Component: Fluxer,
    grant,
    shellClass,
    sidebarWidth,
    props: {
      creationMode: catalog?.fluxerCreation,
      channels: catalog?.rooms ?? [],
      documentActive: embedded,
      resources: owner && catalog
        ? catalog.rooms.filter((r) => isFluxerResource(catalog.enabled, r))
        : [],
      onLayout: setSidebarWidth,
      onResume: (path) => c.navigate(path ?? base),
      onVerifiedCatalog: restrictResources,
      onNote: catalog?.enabled.includes("pages") ? (channelLink) => {
        report("");
        show({ kind: "page", personal: true, channelLink });
      } : undefined,
      onBoard: (boardId) => {
        if (catalog?.enabled.includes("boards") &&
            catalog.rooms.some((r) => r.kind === "board" && !r.personal && r.id === boardId))
          c.navigate(base + "/" + boardId);
        else c.notify("Quadro indisponível em Canais.");
      },
      route: fluxer ? (anchor ?? fluxerDestination(grant.routes[id], c.path)) : undefined,
      initialRoute: defaultChannel && grant.routes[defaultChannel.id],
      onPolicy: owner ? () => configure(true) : undefined,
      onPage: (pageId) => {
        if (catalog?.rooms.some((r) =>
          r.id === pageId && r.kind === "page" && isFluxerResource(catalog.enabled, r)))
          open(pageId);
        else c.notify("Página indisponível em Canais.");
      },
    },
  } : undefined);
  useLayoutEffect(() => { outletRef.current = outlet; }, [outlet]);
  if (!catalog && !error) {
    // Keep the collaboration toolbar in place, especially the bottom bar on
    // phones. Only a cold channel boot needs the full startup animation.
    const cold = plugin === "chat" && !outlet?.isParked();
    return (
      <div className="co-shell co-opening" role="status" aria-label={t("common.loading")}>
        {cold ? <ChannelLoading /> : <WorkspaceSurface area={plugin} detail={!!id} />}
      </div>
    );
  }
  if (!catalog)
    return (
      <div className="co-empty">
        <LockKeyhole size={26} aria-hidden="true" />
        <h2>
          Não foi possível abrir{" "}
          {plugin === "pages" ? "a Base de conhecimento" : plugin === "chat" ? "os canais" : "os quadros"}
        </h2>
        <p role="status">{error}</p>
        <button type="button" onClick={() => void load()}>Tentar novamente</button>
      </div>
    );
  if (!catalog.enabled.includes(plugin))
    return (
      <div className="co-empty">
        <h2>{pluginNames[plugin]}</h2>Este plugin está desativado.
        {owner && (
          <button onClick={() => c.navigate("/plugins")}>
            Gerenciar plugins
          </button>
        )}
      </div>
    );
  if (plugin === "chat" && !integrated)
    return (
      <div className="co-empty" role="status">
        <LockKeyhole size={26} aria-hidden />
        <h2>Não foi possível conectar ao Fluxer</h2>
        <p>
          {owner
            ? "Confira o endereço do Fluxer e os vínculos da organização, da conta e dos canais."
            : "Peça a quem administra a organização para conferir seu acesso aos canais."}
        </p>
        <button onClick={() => void load()}>Tentar novamente</button>
      </div>
    );
  if (unavailableLink)
    return (
      <div className="co-shell co-active" data-plugin="chat">
        <section className="fluxer-missing fluxer-unavailable" role="status">
          <LockKeyhole size={24} aria-hidden />
          <h2>Conversa indisponível</h2>
          <p>
            Confira o link ou entre com uma conta que tenha acesso a esta
            conversa.
          </p>
          <button onClick={() => c.navigate(base)}>Voltar aos canais</button>
        </section>
      </div>
    );
  const available = (Object.keys(kinds) as Kind[]).filter(
    (k) => pluginFor[k] === plugin,
  );
  const archives = catalog.archived?.filter(belongs) ?? [];
  const visibleCircles = circles(c);
  const contextCircle = visibleCircles.find((r) => r.entityId === filter);
  const changeCircle = (circle: string | null) =>
    c.navigate(base + (circle ? "?circle=" + encodeURIComponent(circle) : ""));
  const results = filtered.filter((r) =>
    r.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  function group(
    k: Kind,
    personal: boolean,
    pageRow?: (room: Room) => React.ReactNode,
  ) {
    const Icon = icon[k],
      items = results.filter((r) => r.kind === k && !!r.personal === personal);
    const keys = new Set(items.map((r) => r.id));
    const children = new Map<string, Room[]>();
    for (const r of items) {
      const parent =
        !query && r.parentId && keys.has(r.parentId) ? r.parentId : "";
      const entries = children.get(parent) ?? [];
      entries.push(r);
      children.set(parent, entries);
    }
    function tree(parent: string, depth: number): React.ReactNode {
      const siblings = children.get(parent);
      return (siblings && k === "page" ? pageOrder.ordered(siblings, personal, parent) : siblings)?.map((r) => {
        const hasChildren = children.has(r.id);
        return (
          <div key={r.id}>
            <div
              className="co-branch"
              {...(k === "page" && !query ? pageOrder.row(r, personal) : {})}
              style={{ paddingLeft: Math.min(5, depth) * 13 }}
            >
              {hasChildren && (
                <button
                  className="co-fold"
                  aria-label={"Alternar " + r.title}
                  aria-expanded={!folded.has(r.id)}
                  onClick={() => {
                    const next = new Set(folded);
                    if (next.has(r.id)) next.delete(r.id);
                    else next.add(r.id);
                    fold(next);
                  }}
                >
                  {folded.has(r.id) ? (
                    <ChevronRight size={14} />
                  ) : (
                    <ChevronDown size={14} />
                  )}
                </button>
              )}
              {k === "page" ? (
                (pageRow?.(r) ?? (
                  <LibraryPageName
                    room={r}
                    active={r.id === id}
                    c={c}
                    open={() => open(r.id)}
                    refresh={load}
                    rooms={catalog?.rooms}
                    actions={{
                      subpage: mayCreatePage
                        ? () => launch(k, personal, r)
                        : undefined,
                    }}
                  />
                ))
              ) : (
                <button
                  title={r.title}
                  className="co-item"
                  aria-current={r.id === id ? "page" : undefined}
                  onClick={() => open(r.id)}
                >
                  <Icon size={16} />
                  <span>{r.title}</span>
                  {r.id !== id && hasUnread(r) && (
                    <i aria-label="Novas mensagens" />
                  )}
                </button>
              )}
            </div>
            {hasChildren && !folded.has(r.id) && tree(r.id, depth + 1)}
          </div>
        );
      });
    }
    const title = personal
      ? "Pessoal"
      : k === "page" || k === "board"
        ? "Organização"
        : kinds[k];
    const groupKey = k + title;
    const collapsed = k === "page" && folded.has(groupKey);
    return (
      <section key={groupKey} className={k === "page" ? "kh-page-group" : undefined}>
        <div className="co-label" {...(k === "page" && !query ? pageOrder.row(undefined, personal) : {})}>
          {k === "page" ? (
            <button className="kh-group-toggle" type="button" aria-expanded={!collapsed}
              onClick={() => fold(current => {
                const next = new Set(current);
                if (next.has(groupKey)) next.delete(groupKey);
                else next.add(groupKey);
                return next;
              })}>
              {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              {personal && <LockKeyhole size={12} />}
              <span>{title}</span>
            </button>
          ) : (
            <>{personal && <LockKeyhole size={13} />}<span>{title}</span></>
          )}
          {(k !== "page" || mayCreatePage) && (
            <button
              title={action[k]}
              aria-label={action[k] + (personal ? " pessoal" : "")}
              onClick={() => launch(k, personal)}
            >
              <Plus size={16} />
            </button>
          )}
        </div>
        {!collapsed && tree("", 0)}
        {!collapsed && !items.length && !query && k !== "page" && (
          <button className="co-new" onClick={() => launch(k, personal)}>
            {action[k]} <ArrowRight size={14} />
          </button>
        )}
      </section>
    );
  }
  const contents = (
    <>
      {plugin === "pages" && (
        <LibraryDivider
          key={c.organizationId + ":" + c.bootstrap.membership.id}
          scope={[
            "orgmap",
            "library-width",
            c.organizationId,
            c.bootstrap.membership.id,
          ].join(":")}
        />
      )}
      {plugin !== "chat" && (
        <div className={plugin === "pages" ? "co-list kh-sidebar" : "co-list"}
          role={plugin === "pages" ? "navigation" : undefined}
          aria-label={plugin === "pages" ? "Navegação da Biblioteca" : undefined}>
          <div className="co-title">
            <button onClick={() => c.navigate(listPath)}>
              <strong>
                {plugin === "pages"
                  ? "Biblioteca"
                  : plugin === "boards"
                    ? "Meus quadros"
                    : "Conversas"}
              </strong>
            </button>
            <div className="library-title-tools">
              {plugin === "pages" && (
                <LibraryCircleFilter
                  circles={visibleCircles}
                  value={filter}
                  change={changeCircle}
                />
              )}
              {owner && (
                <button
                  title="Gerenciar plugins"
                  aria-label="Gerenciar plugins"
                  onClick={() => c.navigate("/plugins")}
                >
                  <Settings2 size={17} />
                </button>
              )}
            </div>
          </div>
          {plugin === "pages" && filter && (
            <LibraryCircleChip
              name={contextCircle?.name}
              clear={() => changeCircle(null)}
            />
          )}
          {plugin === "pages" && !id && !section && !librarySearch.open && (
            <button className="kh-mobile" onClick={() => setBrowsePages(true)}>
              Todas as páginas
            </button>
          )}
          {plugin === "pages" ? (
            <LibrarySearch
              search={librarySearch}
              change={find}
              active={id}
              choose={choosePage}
            />
          ) : (
            <input
              type="search"
              placeholder={
                plugin === "boards" ? "Buscar quadros" : "Buscar conversas"
              }
              aria-label="Filtrar por título"
              value={query}
              onChange={(e) => find(e.target.value)}
            />
          )}
          {plugin !== "pages" && (
            <select
              aria-label="Filtrar por círculo"
              value={filter ?? ""}
              onChange={(e) =>
                c.navigate(
                  base + (e.target.value ? "?circle=" + e.target.value : ""),
                )
              }
            >
              <option value="">Todos os círculos</option>
              {circles(c).map((n) => (
                <option value={n.entityId} key={n.entityId}>
                  {n.name}
                </option>
              ))}
            </select>
          )}
          {!librarySearch.open && (
            <>
              {plugin === "pages" && (
                <LibraryShelves
                  onLayout={onLayout}
                  context={
                    c.bootstrap.membership.memberType !== "GUEST"
                      ? c
                      : undefined
                  }
                  key={[
                    c.organizationId,
                    c.bootstrap.membership.id,
                    c.bootstrap.authorizationRevision,
                    filter,
                  ].join(":")}
                  scope={[
                    "orgmap",
                    "shelves",
                    c.organizationId,
                    c.bootstrap.membership.id,
                    filter,
                  ].join(":")}
                  catalog={catalog}
                  open={open}
                  active={id}
                  circle={filter}
                  sectionId={section}
                  folderHost={folderHost}
                  refresh={load}
                  workspace={c}
                  subpage={
                    mayCreatePage
                      ? (room) => launch("page", !!room.personal, room)
                      : undefined
                  }
                  renderPages={(pageRow) => (
                    <>
                      {group("page", false, pageRow)}
                      {!filter && group("page", true, pageRow)}
                    </>
                  )}
                />
              )}
              {plugin !== "pages" && available.map((k) => group(k, false))}
              {plugin !== "pages" && !filter && group(available[0], true)}
              {query && !results.length && <p>Nenhum resultado.</p>}
              {!!archives.length && (
                <details className={plugin === "pages" ? "kh-archive" : undefined}>
                  <summary>Arquivados ({archives.length})</summary>
                  {archives.map((r) => (
                    <div key={r.id} className="co-archived">
                      {r.title}
                      <Manage c={c} room={r} refresh={load} archived />
                    </div>
                  ))}
                </details>
              )}
            </>
          )}
          {!dialog && error && <p role="alert">{error}</p>}
        </div>
      )}
      {!fluxer &&
        (room ? (
          <RoomBoundary key={room.id} back={() => c.navigate(listPath)}>
            <RoomView
              listPath={section ? folderUrl(filter, section) : listPath}
              libraryJump={
                jump?.pageId === room.id &&
                (!jump.recordPath ||
                  jump.recordPath ===
                    new URLSearchParams(c.path.split("?")[1]).get("record"))
                  ? jump
                  : undefined
              }
              pagesEnabled={catalog.enabled.includes("pages")}
              {...{ room, c, open, focus }}
              relationRooms={
                room.kind === "page"
                  ? catalog.rooms.filter((r) => r.kind === "page")
                  : undefined
              }
              rooms={catalog.rooms.filter(
                (r) =>
                  r.kind !== "dm" &&
                  (!r.personal || room.personal || room.kind === "channel"),
              )}
              refresh={load}
            />
          </RoomBoundary>
        ) : templateToken ? (
          <Suspense fallback={<p role="status">Abrindo modelo…</p>}>
            <BaseTemplate key={templateToken} c={c} token={templateToken} refresh={load} />
          </Suspense>
        ) : missingResource ? (
          <section className="fluxer-missing" role="status">
            <LockKeyhole size={24} aria-hidden />
            <h2>Conteúdo indisponível</h2>
            <p>
              Este link pode estar desatualizado ou sua conta pode não ter
              acesso.
            </p>
            <button onClick={() => c.navigate(base)}>
              Voltar às conversas
            </button>
          </section>
        ) : !id && librarySearch.open ? (
          <LibraryPreview
            context={c}
            search={librarySearch}
            choose={choosePage}
          />
        ) : !id && section ? (
          <div className="lf-host" ref={setFolderHost} />
        ) : !id && plugin === "pages" ? (
          <KnowledgeHome
            key={libraryScope}
            shelves={
              shelves?.scope === libraryScope ? shelves.layout : undefined
            }
            resume={
              libraryReturn?.scope === libraryScope
                ? libraryReturn.state
                : undefined
            }
            remember={(state) =>
              rememberLibrary({ scope: libraryScope, state })
            }
            c={c}
            rooms={filtered}
            visited={recent(c)}
            open={open}
            create={() => launch("page")}
            heading={contextCircle?.name ?? "Todas as páginas"}
            showSidebar={() => setBrowsePages(false)}
          />
        ) : !id ? (
          <Library
            c={c}
            catalog={{ ...catalog, rooms: filtered }}
            available={available}
            open={open}
            launch={launch}
            heading={contextCircle?.name ?? pluginNames[plugin]}
          />
        ) : (
          <div className="co-empty">
            <h2>Conteúdo indisponível</h2>
            <button onClick={() => c.navigate(listPath)}>Voltar</button>
          </div>
        ))}
      {policy && owner && plugin === "chat" && (
        <Suspense fallback={null}>
          <Policy c={c} refresh={load} close={() => configure(false)} />
        </Suspense>
      )}
      <dialog
        ref={modal}
        aria-labelledby="co-dialog-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
          else show(undefined);
        }}
      >
        {dialog && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save(new FormData(e.currentTarget));
            }}
          >
            <div className="co-title">
              <h2 id="co-dialog-title">
                {action[dialog.kind]}
                {dialog.personal ? " pessoal" : ""}
              </h2>
              <button
                type="button"
                disabled={busy}
                aria-label="Fechar"
                onClick={() => show(undefined)}
              >
                <X size={18} />
              </button>
            </div>
            {dialog.channelLink && (
              <p>A página ficará na sua Base pessoal. Só o link da conversa será incluído.</p>
            )}
            <label>
              Nome
              <input autoFocus name="title" required maxLength={120} />
            </label>
            <Placement
              c={c}
              rooms={catalog.rooms}
              kind={dialog.kind}
              personal={dialog.personal}
              parentId={dialog.parent?.id}
              circleId={dialog.parent?.circleId ?? filter}
            />
            {error && <p role="alert">{error}</p>}
            <button className="co-primary" disabled={busy}>
              {busy ? "Salvando…" : action[dialog.kind]}
            </button>
          </form>
        )}
      </dialog>
    </>
  );
  return present ? contents : (
    <div data-plugin={plugin} className={shellClass}>{contents}</div>
  );
}

export const feature: FeatureDefinition = {
  ...manifests[0],
  Component: ({ context }) => {
    const form =
      /^\/knowledge\/form\/([a-f\d-]{36})\/([a-f\d-]{36})(?:[?#]|$)/i.exec(
        context.path,
      );
    if (form)
      return (
        <ResponseOnlyForm
          key={form[0]}
          context={context}
          roomId={form[1]}
          grantId={form[2]}
        />
      );
    return (
      <ConversationDirectory
        organizationId={context.organizationId}
        members={context.members}
      >
        <PageAutomationLaunch
          path={context.path}
          key={[
            context.session.account.id,
            context.organizationId,
            context.bootstrap.membership.id,
            context.bootstrap.authorizationRevision,
          ].join(":")}
        >
          <Workspace context={context} />
        </PageAutomationLaunch>
      </ConversationDirectory>
    );
  },
};
