import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDownAZ,
  BookOpen,
  CalendarClock,
  CheckSquare,
  FilePlus2,
  FileText,
  LayoutGrid,
  List,
  LockKeyhole,
  PanelLeft,
  Search,
  Table2,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { Room, Open } from "./model";
import type { Layout } from "./LibraryShelves";
import { folderPath } from "./LibraryFolder";
import { formatAccountDate } from "../../account/formatting";
import { normalize } from "./searchText";
import { circles } from "./Placement";
import {
  subscribePagePreview,
  previewFallback,
  type PagePreview,
} from "./PagePreviewData";
import "./KnowledgeHome.css";

function DocumentRow({
  c,
  room,
  location,
  open,
}: {
  c: FeatureContext;
  room: Room;
  location: string;
  open: Open;
}) {
  const [value, set] = useState<PagePreview>({ state: "loading" });
  useEffect(() => {
    const subscription = subscribePagePreview(c, room.id, set);
    return () => subscription.release();
  }, [
    c.session,
    c.organizationId,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
    room.id,
    room.pageEditedAt,
  ]);
  const preview = value.state === "ready" && !value.offline ? value : undefined;
  const db = preview?.collection,
    tasks = preview?.tasks;
  const Icon = db ? Table2 : tasks?.total ? CheckSquare : FileText;
  const at = room.pageEditedAt ?? room.createdAt;
  const stamp =
    at && Number.isFinite(Date.parse(at))
      ? (room.pageEditedAt ? "Editada" : "Criada") +
        " · " +
        formatAccountDate(at, c.accountPreferences, true)
      : "";
  const summary = db
    ? db.entries.map((e) => e.name).join(" · ")
    : preview?.text;
  return (
    <button
      type="button"
      className="kh-document"
      data-page-id={room.id}
      onClick={() => open(room.id)}
    >
      <span
        className="kh-symbol"
        data-kind={db ? "table" : tasks?.total ? "task" : "page"}
      >
        <Icon size={19} />
      </span>
      <span className="kh-name">
        <strong>{room.title}</strong>
        <span>
          {summary ||
            (preview
              ? previewFallback(preview)
              : value.state === "loading"
                ? "Carregando prévia…"
                : "Prévia indisponível")}
        </span>
      </span>
      <span className="kh-meta">
        {db
          ? db.count === 1
            ? "1 registro"
            : db.count + " registros"
          : tasks?.total
            ? tasks.done + " de " + tasks.total + " tarefas"
            : room.locked
              ? "Bloqueada"
              : ""}
      </span>
      <span className="kh-details">
        <span className="kh-location">
          {room.personal && <LockKeyhole size={13} />}
          <span title={location}>{location}</span>
        </span>
        {stamp && (
          <time dateTime={at} title={stamp}>
            {stamp}
          </time>
        )}
      </span>
    </button>
  );
}

export type LibraryReturn = {
  query: string;
  filter: string;
  order: string;
  grid: boolean;
  limit: number;
  scroll: number;
  target: string;
};

export function KnowledgeHome({
  resume,
  shelves,
  remember,
  c,
  rooms,
  visited,
  open,
  create,
  heading,
  showSidebar,
}: {
  resume?: LibraryReturn;
  shelves?: Layout;
  remember: (state: LibraryReturn) => void;
  c: FeatureContext;
  rooms: Room[];
  visited: string[];
  open: Open;
  create: () => void;
  heading: string;
  showSidebar: () => void;
}) {
  const [query, change] = useState(resume?.query ?? "");
  const [filter, choose] = useState(resume?.filter ?? "all");
  const hasDates = rooms.some((r) => r.createdAt || r.pageEditedAt);
  const [order, sort] = useState(
    resume?.order ?? (hasDates ? "updated" : "recent"),
  );
  const [grid, layout] = useState(resume?.grid ?? false);
  const [limit, more] = useState(resume?.limit ?? 24);
  const home = useRef<HTMLDivElement>(null);
  const [initial] = useState(resume);
  useLayoutEffect(() => {
    const container = home.current;
    if (!initial || !container) return;
    const target = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".kh-document"),
    ).find((row) => row.dataset.pageId === initial.target);
    if (!target) {
      container.querySelector("input")?.focus({ preventScroll: true });
      return;
    }
    container.scrollTop = initial.scroll;
    target.focus({ preventScroll: true });
    const box = target.getBoundingClientRect(),
      viewport = container.getBoundingClientRect();
    if (box.top < viewport.top || box.bottom > viewport.bottom)
      target.scrollIntoView({ block: "nearest" });
  }, [initial]);
  function enter(target: string) {
    remember({
      target,
      query,
      filter,
      order,
      grid,
      limit,
      scroll: home.current?.scrollTop ?? 0,
    });
    open(target);
  }
  const parents = new Map(rooms.map((r) => [r.id, r.title]));
  const teams = new Map(circles(c).map((r) => [r.entityId, r.name]));
  const folders = new Map<string, string[]>();
  for (const book of shelves?.books ?? []) {
    for (const section of book.sections) {
      const path = folderPath(book, section.id)
        .map((s) => s.label)
        .join(" / ");
      if (!path) continue;
      const name = book.id === "home" ? path : book.label + " / " + path;
      for (const { id } of section.links) {
        if (!parents.has(id)) continue;
        const names = folders.get(id) ?? [];
        names.push(name);
        folders.set(id, names);
      }
    }
  }
  const unfiled = (r: Room) => !r.parentId && !folders.has(r.id);
  const location = (r: Room) =>
    folders.get(r.id)?.join(" · ") ||
    (r.parentId && parents.get(r.parentId)) ||
    (r.personal
      ? "Só você"
      : (r.circleId && teams.get(r.circleId)) || "Organização");
  const rank = new Map(visited.map((id, i) => [id, i]));
  const filters = [
    ["all", "Todas"],
    ["recent", "Recentes"],
    ["shared", "Compartilhadas"],
    ["private", "Pessoais"],
    ["children", "Subpáginas"],
    ["unfiled", "Sem seção"],
  ];
  const needle = normalize(query);
  const rows = rooms.filter(
    (r) =>
      (filter === "all" ||
        (filter === "recent" && rank.has(r.id)) ||
        (filter === "private" && r.personal) ||
        (filter === "shared" && !r.personal) ||
        (filter === "children" && r.parentId) ||
        (filter === "unfiled" && unfiled(r))) &&
      normalize(r.title + " " + location(r)).includes(needle),
  );
  const title = (a: Room, b: Room) =>
    a.title.localeCompare(b.title, "pt-BR", { numeric: true });
  const time = (r: Room) =>
    Date.parse(r.pageEditedAt ?? r.createdAt ?? "") || 0;
  rows.sort(
    order === "updated"
      ? (a, b) => time(b) - time(a) || title(a, b)
      : order === "title"
        ? title
        : order === "folder"
          ? (a, b) =>
              Number(!folders.has(a.id)) - Number(!folders.has(b.id)) ||
              (folders.get(a.id)?.[0] ?? "").localeCompare(
                folders.get(b.id)?.[0] ?? "",
                "pt-BR",
              ) ||
              title(a, b)
          : order === "location"
            ? (a, b) =>
                location(a).localeCompare(location(b), "pt-BR") || title(a, b)
            : (a, b) =>
                (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity),
  );
  return (
    <div className="kh-home" ref={home}>
      <div className="kh-wrap">
        <button className="kh-mobile" onClick={showSidebar}>
          <PanelLeft size={17} />
          Biblioteca
        </button>
        <div className="kh-header">
          <div>
            <h2>{heading}</h2>
            <p role="status">
              {rows.length === rooms.length
                ? rooms.length === 1
                  ? "1 página"
                  : rooms.length + " páginas"
                : rows.length + " de " + rooms.length + " páginas"}
            </p>
          </div>
          <button className="kh-create" onClick={create}>
            <FilePlus2 size={17} />
            Criar página
          </button>
        </div>
        <div className="kh-tools">
          <label>
            <Search size={17} />
            <input
              type="search"
              aria-label="Filtrar páginas por título ou local"
              placeholder="Filtrar por título ou local"
              value={query}
              onChange={(e) => {
                change(e.target.value);
                more(24);
              }}
            />
          </label>
          <label>
            {order === "recent" || order === "updated" ? (
              <CalendarClock size={16} />
            ) : (
              <ArrowDownAZ size={16} />
            )}
            <select
              aria-label="Ordenar páginas"
              value={order}
              onChange={(e) => sort(e.target.value)}
            >
              {hasDates && <option value="updated">Últimas alterações</option>}
              <option value="recent">Últimas abertas</option>
              <option value="title">Nome</option>
              <option value="location">Local</option>
              <option value="folder">Seção</option>
            </select>
          </label>
          <div className="kh-mode">
            <button
              aria-label="Lista"
              title="Lista"
              aria-pressed={!grid}
              onClick={() => layout(false)}
            >
              <List size={17} />
            </button>
            <button
              aria-label="Galeria"
              title="Galeria"
              aria-pressed={grid}
              onClick={() => layout(true)}
            >
              <LayoutGrid size={16} />
            </button>
          </div>
        </div>
        <div className="kh-filters" role="group" aria-label="Exibir páginas">
          {filters.map(([id, label]) => (
            <button
              key={id}
              aria-pressed={filter === id}
              onClick={() => {
                choose(id);
                more(24);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={grid ? "kh-grid" : "kh-list"}>
          {rows.slice(0, limit).map((room) => (
            <DocumentRow
              key={room.id}
              c={c}
              room={room}
              open={enter}
              location={location(room)}
            />
          ))}
        </div>
        {rows.length > limit && (
          <button className="kh-more" onClick={() => more(limit + 24)}>
            Mostrar mais páginas
          </button>
        )}
        {!rows.length && (
          <div className="kh-empty">
            <BookOpen size={26} />
            <h3>
              {!rooms.length
                ? "Sua biblioteca começa aqui"
                : filter === "recent" && !needle
                  ? "Abra uma página para encontrá-la aqui"
                  : "Nenhuma página encontrada"}
            </h3>
            {rooms.length > 0 && (
              <button
                onClick={() => {
                  change("");
                  choose("all");
                }}
              >
                Mostrar todas as páginas
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
