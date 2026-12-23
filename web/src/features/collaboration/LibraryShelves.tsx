import { createPortal } from "react-dom";
import { LibraryFolder, folderUrl } from "./LibraryFolder";
import { libraryDropId } from "./LibraryPageDrag";
import { useShelfDrag } from "./LibraryShelfDrag";
import {
  placeShelf,
  removeShelf,
  shelfTree,
  keyboardShelf,
} from "./LibraryTree";
import { useLibrarySync } from "./LibrarySync";
import type { FeatureContext } from "../../feature-contract";
import { LibraryHistory, useLibraryHistory } from "./LibraryHistory";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  Pencil,
  Folder,
  FolderInput,
  FolderPlus,
  ArrowUpRight,
  ChevronDown,
  FileText,
  Hash,
  Columns3,
  Star,
  Flag,
  Compass,
  Settings2,
  Plus,
  X,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { pluginFor, type Catalog, type Open, type Room } from "./model";
import { LibraryPageName } from "./LibraryPageName";
import "./LibraryShelves.css";
const icons = {
  page: FileText,
  channel: Hash,
  board: Columns3,
  star: Star,
  flag: Flag,
  compass: Compass,
  book: BookOpen,
};
const iconLabels = {
  page: "Página",
  channel: "Canal",
  board: "Quadro",
  star: "Estrela",
  flag: "Bandeira",
  compass: "Bússola",
  book: "Livro",
};
type Shortcut = { id: string; icon: keyof typeof icons };
const colors = {
  default: ["Padrão", "var(--muted)"],
  accent: ["Destaque", "var(--accent)"],
  blue: ["Azul", "var(--mare-info)"],
  green: ["Verde", "var(--mare-success)"],
  amber: ["Âmbar", "var(--mare-warning)"],
  red: ["Vermelho", "var(--mare-error)"],
};
type Shelf = {
  favorite?: boolean;
  parentId?: string;
  id: string;
  label: string;
  links: Shortcut[];
  color?: keyof typeof colors;
  folded?: boolean;
};
function SectionName({
  s,
  change,
  count,
  addChild,
  drag,
  openFolder,
  selected,
  reorder,
}: {
  openFolder?: () => void;
  selected: boolean;
  reorder: (key: string) => void;
  drag: ReturnType<ReturnType<typeof useShelfDrag>>;
  addChild: (label: string) => void;
  s: Shelf;
  change: (patch: Partial<Shelf>) => void;
  count: number;
}) {
  const [editing, edit] = useState(false);
  const [creating, create] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => edit(false), [s.label]);
  function finish(value?: string) {
    const next = value?.trim();
    if (next && next !== s.label) change({ label: next });
    edit(false);
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  }
  if (editing)
    return (
      <input
        className="ls-rename"
        autoFocus
        maxLength={60}
        aria-label="Novo nome da seção"
        defaultValue={s.label}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => edit(false)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape" || e.key === "Enter") {
            e.stopPropagation();
            e.preventDefault();
            finish(e.key === "Enter" ? e.currentTarget.value : undefined);
          }
        }}
      />
    );
  return (
    <>
      <div className="ls-shelf-heading">
        <button
          type="button"
          ref={trigger}
          data-shelf={s.id}
          {...drag}
          className="ls-toggle"
          aria-expanded={!s.folded}
          aria-label={s.label}
          title={
            s.label +
            " · Arraste ou use Alt + Shift + setas para mover. F2 renomeia."
          }
          aria-keyshortcuts="F2 Alt+Shift+ArrowUp Alt+Shift+ArrowDown Alt+Shift+ArrowLeft Alt+Shift+ArrowRight"
          onClick={() => change({ folded: !s.folded })}
          onDoubleClick={() => edit(true)}
          onKeyDown={(e) => {
            if (e.altKey && e.shiftKey && e.key.startsWith("Arrow")) {
              e.preventDefault();
              e.stopPropagation();
              reorder(e.key);
              requestAnimationFrame(() => {
                trigger.current?.focus({ preventScroll: true });
                trigger.current?.scrollIntoView({ block: "nearest" });
              });
              return;
            }
            if (e.key === "F2") {
              e.preventDefault();
              edit(true);
            }
          }}
        >
          <ChevronDown size={13} aria-hidden />
          <Folder
            size={15}
            aria-hidden
            style={{ color: colors[s.color ?? "default"][1] }}
          />
          <span>{s.label}</span>
          {count > 0 && <small title="Atalhos e subseções">{count}</small>}
        </button>
        {openFolder && (
          <button
            className="ls-open-folder"
            type="button"
            title={"Abrir seção " + s.label}
            aria-label={"Abrir seção " + s.label}
            aria-current={selected ? "page" : undefined}
            onClick={openFolder}
          >
            <ArrowUpRight size={15} />
          </button>
        )}
        <button
          type="button"
          className="ls-edit-name"
          title="Criar subseção"
          aria-label={"Criar subseção em " + s.label}
          onClick={() => create(true)}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="ls-edit-name"
          title="Renomear seção"
          aria-label={"Renomear seção " + s.label}
          onClick={() => edit(true)}
        >
          <Pencil size={14} />
        </button>
      </div>
      {creating && (
        <input
          className="ls-rename ls-create-child"
          autoFocus
          aria-label={"Nova subseção em " + s.label}
          placeholder="Nome da subseção"
          maxLength={60}
          onBlur={() => create(false)}
          onKeyDown={(e) => {
            if (
              e.nativeEvent.isComposing ||
              !["Enter", "Escape"].includes(e.key)
            )
              return;
            e.preventDefault();
            e.stopPropagation();
            const label = e.currentTarget.value.trim();
            if (e.key === "Enter" && !label) return;
            if (e.key === "Enter") addChild(label);
            create(false);
            requestAnimationFrame(() =>
              trigger.current?.focus({ preventScroll: true }),
            );
          }}
        />
      )}
    </>
  );
}
type Library = { id: string; label: string; sections: Shelf[] };
export type Layout = { active: string; books: Library[]; compact: boolean };
function load(key: string): Layout {
  try {
    const state: Layout = JSON.parse(localStorage.getItem(key) ?? "null");
    const valid = (x: { id: string; label: string }) =>
      typeof x.id === "string" &&
      typeof x.label === "string" &&
      x.label.length <= 60;
    if (
      typeof state.active === "string" &&
      typeof state.compact === "boolean" &&
      state.books.some((b) => b.id === "home") &&
      state.books.some((b) => b.id === state.active) &&
      state.books.every(
        (book) =>
          valid(book) &&
          shelfTree(book.sections).length === book.sections.length &&
          book.sections.every(
            (s) =>
              valid(s) &&
              (s.color === undefined || Object.hasOwn(colors, s.color)) &&
              (s.favorite === undefined || typeof s.favorite === "boolean") &&
              (s.folded === undefined || typeof s.folded === "boolean") &&
              s.links.every(
                (l) => typeof l.id === "string" && Object.hasOwn(icons, l.icon),
              ),
          ),
      )
    )
      return state;
  } catch {}
  return {
    active: "home",
    books: [{ id: "home", label: "Meus atalhos", sections: [] }],
    compact: false,
  };
}
export function LibraryShelves({
  onLayout,
  context,
  scope,
  catalog,
  open,
  active,
  circle,
  sectionId,
  folderHost,
  refresh,
  workspace,
  subpage,
  renderPages,
}: {
  workspace?: FeatureContext;
  subpage?: (room: Room) => void;
  renderPages?: (renderPage?: (room: Room) => ReactNode) => ReactNode;
  onLayout?: (layout: Layout) => void;
  sectionId?: string | null;
  folderHost?: HTMLDivElement | null;
  refresh?: () => Promise<void>;
  context?: FeatureContext;
  scope: string;
  catalog: Catalog;
  open: Open;
  active?: string;
  circle: string | null;
}) {
  const [layout, set] = useState(() => load(scope)),
    [warning, report] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onLayout?.(layout);
  }, [onLayout, layout]);
  const cloud = useLibrarySync(context, scope, circle, set, load, root);
  const [section, label] = useState(""),
    [library, name] = useState("");
  const [newSection, createInline] = useState<{ value: string; page?: Room }>();
  const newSectionButton = useRef<HTMLButtonElement>(null);
  const inlineForm = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [erase, confirm] = useState("");
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key !== scope && e.key !== null) return;
      if (e.newValue === null && e.key === scope) return;
      if (cloud.mode !== "local" && cloud.mode !== "offer") return;
      set(load(scope));
      confirm("");
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [scope, cloud.mode]);
  const book =
    layout.books.find((b) => b.id === layout.active) ?? layout.books[0];
  const allowed = catalog.rooms.filter(
    (
      r,
    ): r is Room & {
      kind: keyof Pick<typeof icons, "page" | "channel" | "board">;
    } =>
      r.kind !== "dm" &&
      catalog.enabled.includes(pluginFor[r.kind]) &&
      (!circle || r.circleId === circle),
  );
  const byId = new Map(allowed.map((r) => [r.id, r]));
  const favoritesContext =
    context?.bootstrap.modules?.platform === false ? undefined : context;
  const history = useLibraryHistory({
    context: favoritesContext,
    scope,
    rooms: byId,
    active,
  });
  function save(change: Partial<Layout>) {
    const next = { ...layout, ...change };
    set(next);
    cloud.edit(next);
    confirm("");
    try {
      localStorage.setItem(scope, JSON.stringify(next));
      report(false);
    } catch {
      report(true);
    }
  }
  function replace(sections: Shelf[]) {
    save({
      books: layout.books.map((b) => (b === book ? { ...b, sections } : b)),
    });
  }
  function changeShelf(s: Shelf, patch: Partial<Shelf>) {
    replace(book.sections.map((x) => (x === s ? { ...x, ...patch } : x)));
  }
  function moveShelf(target: Shelf, adjacent: Shelf) {
    const sections = [...book.sections];
    if (!adjacent) return;
    const from = sections.indexOf(target),
      to = sections.indexOf(adjacent);
    sections[from] = adjacent;
    sections[to] = target;
    replace(sections);
  }
  function update(s: Shelf, links: Shortcut[]) {
    replace(book.sections.map((x) => (x === s ? { ...x, links } : x)));
  }
  function move(s: Shelf, l: Shortcut, d: number) {
    const next = [...s.links],
      at = next.indexOf(l);
    const visible = next.filter((link) => byId.has(link.id));
    const adjacent = visible[visible.indexOf(l) + d];
    if (!adjacent) return;
    next[at] = adjacent;
    next[s.links.indexOf(adjacent)] = l;
    update(s, next);
  }
  const [moving, setMoving] = useState("");
  const dragShelf = useShelfDrag(book?.sections ?? [], replace, (s, urls) => {
    const id = libraryDropId(urls, location.origin, byId);
    if (!id) {
      context?.notify("Escolha uma página disponível nesta biblioteca.");
      return;
    }
    if (s.links.some((link) => link.id === id)) {
      if (s.folded) changeShelf(s, { folded: false });
      context?.notify("Esta seção já tem um atalho para a página.");
      return;
    }
    changeShelf(s, {
      folded: false,
      links: [...s.links, { id, icon: "page" }],
    });
  });
  function reveal(s: Shelf) {
    const ancestry = new Set([s.id]);
    const parents = new Map(
      book.sections.map((item) => [item.id, item.parentId]),
    );
    let parent = parents.get(s.id);
    while (parent && !ancestry.has(parent)) {
      ancestry.add(parent);
      parent = parents.get(parent);
    }
    if (book.sections.some((item) => ancestry.has(item.id) && item.folded))
      replace(
        book.sections.map((item) =>
          ancestry.has(item.id) ? { ...item, folded: false } : item,
        ),
      );
    requestAnimationFrame(() => {
      const button = Array.from(
        root.current?.querySelectorAll<HTMLButtonElement>(".ls-toggle") ?? [],
      ).find((button) => button.dataset.shelf === s.id);
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: "nearest" });
    });
  }
  function beginSection(page?: Room) {
    createInline({ value: "", page });
    requestAnimationFrame(() => {
      inlineForm.current?.scrollIntoView({ block: "nearest" });
      inlineForm.current
        ?.querySelector("input")
        ?.focus({ preventScroll: true });
    });
  }
  function cancelSection() {
    createInline(undefined);
    requestAnimationFrame(() => newSectionButton.current?.focus());
  }
  function addSection(label: string, page?: Room) {
    const shelf: Shelf = {
      id: crypto.randomUUID(),
      label,
      links: page && byId.has(page.id) ? [{ id: page.id, icon: "page" }] : [],
    };
    replace([...book.sections, shelf]);
    return shelf;
  }
  function pageRow(room: Room, icon?: (typeof icons)[keyof typeof icons]) {
    if (!workspace || !refresh) return undefined;
    const marked = history.favorites.includes(room.id);
    const sections = context
      ? rows.map(({ s, path }) => ({
          id: s.id,
          label: path,
          added: s.links.some((link) => link.id === room.id),
          add: () => {
            changeShelf(s, {
              folded: false,
              links: [...s.links, { id: room.id, icon: "page" }],
            });
            workspace.notify("Atalho adicionado à seção.");
          },
        }))
      : undefined;
    return (
      <LibraryPageName
        c={workspace}
        room={room}
        rooms={catalog.rooms}
        active={room.id === active}
        icon={icon}
        open={() => open(room.id)}
        refresh={refresh}
        actions={{
          subpage: subpage ? () => subpage(room) : undefined,
          favorite: {
            active: marked,
            disabled:
              history.remote.disabled ||
              (!favoritesContext && !marked && history.local.length >= 60),
            toggle: () => history.toggle(room.id),
          },
          sections,
          newSection: context ? () => beginSection(room) : undefined,
        }}
      />
    );
  }
  if (!book || cloud.mode === "revoked")
    return folderHost && context
      ? createPortal(
          <div className="lf-missing">
            <h2>Seção indisponível</h2>
            <button onClick={() => context.navigate(folderUrl(circle))}>
              Voltar à biblioteca
            </button>
          </div>,
          folderHost,
        )
      : (renderPages?.() ?? null);
  const rows = shelfTree(book.sections);
  const childCounts = new Map<string, number>();
  for (const s of book.sections)
    if (s.parentId)
      childCounts.set(s.parentId, (childCounts.get(s.parentId) ?? 0) + 1);
  return (
    <div ref={root} className="ls-root" data-compact={layout.compact}>
      {folderHost &&
        context &&
        sectionId &&
        refresh &&
        createPortal(
          !cloud.resolved ? (
            <p className="lf-missing" role="status">
              Abrindo seção…
            </p>
          ) : (
            <LibraryFolder
              key={sectionId}
              context={context}
              circle={circle}
              id={sectionId}
              layout={layout}
              rooms={byId}
              open={open}
              refresh={refresh}
              synced={cloud.mode === "cloud"}
              update={(next) =>
                save({
                  books: layout.books.map((b) => (b.id === next.id ? next : b)),
                })
              }
            />
          ),
          folderHost,
        )}
      {renderPages && <h2 className="kh-sidebar-heading">Atalhos</h2>}
      <div className="ls-switch">
        <BookOpen size={15} />
        <select
          aria-label="Biblioteca de atalhos"
          value={book.id}
          onChange={(e) => save({ active: e.target.value })}
        >
          {layout.books.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
        <button
          aria-label="Organizar bibliotecas"
          title="Organizar bibliotecas"
          onClick={() => dialog.current?.showModal()}
        >
          <Settings2 size={15} />
        </button>
      </div>
      {["failed", "conflict", "pending"].includes(cloud.mode) && (
        <button
          type="button"
          className="ls-sync-warning"
          onClick={() => dialog.current?.showModal()}
        >
          Revisar sincronização
        </button>
      )}
      <LibraryHistory
        folders={rows
          .filter((row) => row.s.favorite)
          .map(({ s, path }) => (
            <div className="ls-history-row" key={s.id}>
              <button
                type="button"
                className="co-item"
                aria-label={"Ir para seção " + path}
                title={path}
                onClick={() => reveal(s)}
              >
                <Folder
                  size={15}
                  style={{ color: colors[s.color ?? "default"][1] }}
                />
                <span className="ls-favorite-name">
                  {s.label}
                  {s.parentId && (
                    <small>{path.slice(0, -s.label.length - 3)}</small>
                  )}
                </span>
              </button>
              <button
                type="button"
                className="ls-quick"
                aria-label={"Desfavoritar seção " + path}
                onClick={() => changeShelf(s, { favorite: false })}
              >
                <Star size={14} fill="currentColor" />
              </button>
            </div>
          ))}
        key={JSON.stringify([
          scope,
          !!context && context.bootstrap.modules?.platform !== false,
          context?.bootstrap.authorizationRevision,
        ])}
        context={favoritesContext}
        history={history}
        pageRow={workspace ? pageRow : undefined}
        scope={scope}
        rooms={byId}
        open={open}
      />
      {rows
        .filter((row) => !row.hidden)
        .map(({ s, depth, path }) => (
          <section
            key={s.id}
            aria-label={path}
            className="ls-group ls-shelf"
            style={{ marginInlineStart: Math.min(depth, 5) * 12 }}
          >
            <SectionName
              s={s}
              drag={dragShelf(s)}
              selected={!!folderHost && sectionId === s.id}
              openFolder={
                context
                  ? () => context.navigate(folderUrl(circle, s.id))
                  : undefined
              }
              reorder={(key) => {
                const next = keyboardShelf(book.sections, s, key);
                if (next !== book.sections) replace(next);
              }}
              addChild={(label) =>
                replace([
                  ...book.sections.map((x) =>
                    x === s ? { ...x, folded: false } : x,
                  ),
                  { id: crypto.randomUUID(), label, parentId: s.id, links: [] },
                ])
              }
              count={
                (childCounts.get(s.id) ?? 0) +
                s.links.filter((l) => byId.has(l.id)).length
              }
              change={(patch) => changeShelf(s, patch)}
            />
            {!s.folded &&
              s.links.map((link) => {
                const room = byId.get(link.id),
                  Icon = icons[link.icon];
                if (!room) return null;
                if (room.kind === "page" && workspace && refresh) {
                  return (
                    <div className="ls-page-shortcut" key={room.id}>
                      {pageRow(room, link.icon === "page" ? undefined : Icon)}
                    </div>
                  );
                }
                return (
                  <button
                    key={room.id}
                    className="co-item"
                    aria-current={room.id === active ? "page" : undefined}
                    title={room.title}
                    onClick={() => open(room.id)}
                  >
                    <Icon size={16} />
                    <span>{room.title}</span>
                  </button>
                );
              })}
          </section>
        ))}
      {context && renderPages && (
        <div className="ls-create-section">
          {newSection ? (
            <form
              ref={inlineForm}
              onSubmit={(event) => {
                event.preventDefault();
                const label = newSection.value.trim();
                if (!label) return;
                const shelf = addSection(label, newSection.page);
                createInline(undefined);
                reveal(shelf);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  cancelSection();
                }
              }}
            >
              <label htmlFor="ls-new-section">Nome da seção</label>
              <input
                id="ls-new-section"
                required
                maxLength={60}
                placeholder="Ex. Leituras"
                value={newSection.value}
                onChange={(event) =>
                  createInline({ ...newSection, value: event.target.value })
                }
              />
              {newSection.page && (
                <small title={newSection.page.title}>
                  Atalho para {newSection.page.title}
                </small>
              )}
              <div>
                <button type="button" onClick={cancelSection}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="co-primary"
                  disabled={!newSection.value.trim()}
                >
                  Criar seção
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              ref={newSectionButton}
              className="ls-new-section"
              onClick={() => beginSection()}
            >
              <FolderPlus size={16} aria-hidden /> Nova seção
            </button>
          )}
        </div>
      )}
      {renderPages && (
        <div className="kh-catalog">
          <h2 className="kh-sidebar-heading">Páginas</h2>
          {renderPages(pageRow)}
        </div>
      )}
      <dialog
        ref={dialog}
        aria-label="Organizar bibliotecas"
        className="ls-dialog"
        onClose={() => {
          confirm("");
          setMoving("");
          label("");
          name("");
        }}
      >
        <header>
          <h2>Organizar bibliotecas</h2>
          <button
            aria-label="Fechar organização"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <p>
          {cloud.mode !== "offer" && cloud.mode !== "local"
            ? "Suas bibliotecas são pessoais"
            : "Seus atalhos ficam neste navegador"}
          {circle ? " para este círculo" : ""}. Remover atalhos mantém os
          originais e os acessos.
        </p>
        {cloud.controls(layout, byId)}
        {warning && <p role="alert">O navegador não guardou esta alteração.</p>}
        <label className="ls-density">
          <input
            type="checkbox"
            checked={layout.compact}
            onChange={(e) => save({ compact: e.target.checked })}
          />
          Navegação compacta
        </label>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!library.trim()) return;
            const id = crypto.randomUUID();
            save({
              active: id,
              books: [
                ...layout.books,
                { id, label: library.trim(), sections: [] },
              ],
            });
            name("");
          }}
        >
          <input
            aria-label="Nome da biblioteca"
            value={library}
            maxLength={60}
            onChange={(e) => name(e.target.value)}
            placeholder="Nova biblioteca"
          />
          <button disabled={!library.trim()}>
            <Plus size={15} />
            Criar
          </button>
        </form>
        <div className="ls-line">
          <select
            aria-label="Organizar biblioteca"
            value={book.id}
            onChange={(e) => save({ active: e.target.value })}
          >
            {layout.books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
          {book.id !== "home" && (
            <button
              onClick={() =>
                erase === book.id
                  ? save({
                      active: "home",
                      books: layout.books.filter((b) => b !== book),
                    })
                  : confirm(book.id)
              }
            >
              {erase === book.id ? "Confirmar remoção" : "Remover biblioteca"}
            </button>
          )}
        </div>
        {rows.map(({ s, index, depth, siblings, end }, position) => (
          <div
            className="ls-section"
            key={s.id}
            style={{ marginInlineStart: Math.min(depth, 5) * 12 }}
          >
            <div className="ls-line">
              <label className="ls-icon" title={"Cor da seção " + s.label}>
                <Folder
                  size={16}
                  style={{ color: colors[s.color ?? "default"][1] }}
                />
                <select
                  aria-label={"Cor da seção " + s.label}
                  value={s.color ?? "default"}
                  onChange={(e) =>
                    changeShelf(s, { color: e.target.value as Shelf["color"] })
                  }
                >
                  {Object.entries(colors).map(([key, [title]]) => (
                    <option key={key} value={key}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
              <strong>{s.label}</strong>
              <button
                type="button"
                aria-label={"Favoritar seção " + s.label}
                aria-pressed={!!s.favorite}
                title={s.favorite ? "Remover dos favoritos" : "Favoritar seção"}
                onClick={() => changeShelf(s, { favorite: !s.favorite })}
              >
                <Star size={15} fill={s.favorite ? "currentColor" : "none"} />
              </button>
              {rows.length > 1 && (
                <button
                  aria-label={"Mover seção " + s.label}
                  title="Mover para outra seção"
                  aria-expanded={moving === s.id}
                  onClick={() => setMoving(moving === s.id ? "" : s.id)}
                >
                  <FolderInput size={15} />
                  <span className="ls-place-text">Mover</span>
                </button>
              )}
              <button
                aria-label={"Subir seção " + s.label}
                disabled={index === 0}
                onClick={() => moveShelf(s, siblings[index - 1])}
              >
                <ArrowUp size={15} />
              </button>
              <button
                aria-label={"Descer seção " + s.label}
                disabled={index === siblings.length - 1}
                onClick={() => moveShelf(s, siblings[index + 1])}
              >
                <ArrowDown size={15} />
              </button>
              <button
                aria-label={"Remover seção " + s.label}
                onClick={() =>
                  erase === s.id
                    ? replace(removeShelf(book.sections, s))
                    : confirm(s.id)
                }
              >
                {erase === s.id ? "Confirmar remoção" : <X size={16} />}
              </button>
            </div>
            {moving === s.id && (
              <label className="ls-parent">
                Mover para
                <select
                  autoFocus
                  aria-label={"Destino da seção " + s.label}
                  value={s.parentId ?? ""}
                  onChange={(e) => {
                    replace(
                      placeShelf(book.sections, s, e.target.value || undefined),
                    );
                    setMoving("");
                  }}
                >
                  <option value="">Raiz da biblioteca</option>
                  {rows
                    .filter((_, i) => i < position || i >= end)
                    .map((row) => (
                      <option key={row.s.id} value={row.s.id}>
                        {row.path}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {erase === s.id && end > position + 1 && (
              <p>
                As subseções sobem um nível. Os atalhos desta seção serão
                removidos.
              </p>
            )}
            {s.links
              .filter((link) => byId.has(link.id))
              .map((l, i, visible) => {
                const room = byId.get(l.id);
                if (!room) return null;
                const Icon = icons[l.icon];
                return (
                  <div key={l.id} className="ls-line">
                    <label className="ls-icon">
                      <Icon size={16} />
                      <select
                        aria-label={"Ícone de " + room.title}
                        value={l.icon}
                        onChange={(e) =>
                          update(
                            s,
                            s.links.map((x) =>
                              x === l
                                ? {
                                    ...x,
                                    icon: e.target.value as Shortcut["icon"],
                                  }
                                : x,
                            ),
                          )
                        }
                      >
                        {Object.entries(iconLabels).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    <span>{room.title}</span>
                    <button
                      disabled={!i}
                      aria-label={"Subir " + room.title}
                      onClick={() => move(s, l, -1)}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      disabled={i === visible.length - 1}
                      aria-label={"Descer " + room.title}
                      onClick={() => move(s, l, 1)}
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      aria-label={"Remover atalho para " + room.title}
                      onClick={() =>
                        update(
                          s,
                          s.links.filter((x) => x !== l),
                        )
                      }
                    >
                      <X size={15} />
                    </button>
                  </div>
                );
              })}
            <select
              aria-label={"Adicionar atalho em " + s.label}
              value=""
              onChange={(e) => {
                const room = byId.get(e.target.value);
                if (room)
                  update(s, [...s.links, { id: room.id, icon: room.kind }]);
              }}
            >
              <option disabled value="">
                Adicionar atalho…
              </option>
              {allowed
                .filter((r) => !s.links.some((l) => l.id === r.id))
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {iconLabels[r.kind]} · {r.title}
                    {r.personal ? " · Pessoal" : ""}
                  </option>
                ))}
            </select>
          </div>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!section.trim()) return;
            addSection(section.trim());
            label("");
          }}
        >
          <input
            aria-label="Nome da seção"
            value={section}
            maxLength={60}
            onChange={(e) => label(e.target.value)}
            placeholder="Nova seção"
          />
          <button disabled={!section.trim()}>
            <Plus size={15} />
            Adicionar seção
          </button>
        </form>
      </dialog>
    </div>
  );
}
