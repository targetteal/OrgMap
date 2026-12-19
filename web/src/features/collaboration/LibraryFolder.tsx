import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  Hash,
  Link2,
  LockKeyhole,
  PanelsTopLeft,
  Plus,
  Star,
  X,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import type { Layout } from "./LibraryShelves";
import { service, type Room } from "./model";
import { urlFor } from "./metadata";
import "./LibraryFolder.css";

type Book = Layout["books"][number];
type Shelf = Book["sections"][number];
export function folderUrl(circle: string | null, folder?: string, page?: Room) {
  const params = new URLSearchParams();
  if (circle) params.set("circle", circle);
  if (folder) params.set("section", folder);
  return (
    (page ? urlFor(page) : "/knowledge") + (params.size ? "?" + params : "")
  );
}

export function folderPath(book: Book, id: string) {
  const all = new Map(book.sections.map((s) => [s.id, s]));
  const chain: Shelf[] = [];
  let node = all.get(id);
  while (node) {
    chain.push(node);
    all.delete(node.id);
    if (!node.parentId) return chain.reverse();
    node = all.get(node.parentId);
  }
  return [];
}

const kindName = {
  board: "Quadro",
  page: "Página",
  channel: "Canal",
  dm: "Conversa",
};
export function LibraryFolder({
  context,
  circle,
  id,
  layout,
  rooms,
  update,
  open,
  refresh,
  synced,
}: {
  context: FeatureContext;
  circle: string | null;
  id: string;
  layout: Layout;
  rooms: ReadonlyMap<string, Room>;
  update: (book: Book) => void;
  open: (id: string) => void;
  refresh: () => Promise<void>;
  synced: boolean;
}) {
  const [action, setAction] = useState<"child" | "page" | "link" | null>(null);
  const [notice, report] = useState("");
  const [busy, wait] = useState(false);
  const previous = useRef<{ body: string; key: string } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const book = layout.books.find((b) => b.sections.some((s) => s.id === id));
  const chain = book ? folderPath(book, id) : [];
  const folder = chain.at(-1);
  const latest = useRef({ book, folder, update });
  latest.current = { book, folder, update };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    title.current?.closest(".lf-host")?.scrollTo({ top: 0 });
    title.current?.focus({ preventScroll: true });
  }, [folder?.id]);
  const move = (key?: string) => context.navigate(folderUrl(circle, key));
  if (!book || !folder)
    return (
      <div className="lf-missing">
        <Folder />
        <h2>Seção indisponível</h2>
        <p>
          Confira se você está na conta e na organização em que salvou esta
          seção.
        </p>
        <button onClick={() => move()}>Voltar à biblioteca</button>
      </div>
    );
  const visible = (s: Shelf) =>
    s.links.map((l) => rooms.get(l.id)).filter((r): r is Room => !!r);
  const children = book.sections.filter((s) => s.parentId === id);
  const links = visible(folder);
  const existing = Array.from(rooms.values()).filter(
    (r) => !folder.links.some((l) => l.id === r.id),
  );
  const patch = (s: Shelf) =>
    update({
      ...book,
      sections: book.sections.map((x) => (x.id === id ? s : x)),
    });
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !book || !folder) return;
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    report("");
    if (action === "child" && name) {
      update({
        ...book,
        sections: [
          ...book.sections.map((s) =>
            s.id === id ? { ...s, folded: false } : s,
          ),
          { parentId: id, id: crypto.randomUUID(), label: name, links: [] },
        ],
      });
    } else if (action === "link") {
      const room = existing.find((r) => r.id === form.get("room"));
      if (!room || room.kind === "dm") return;
      patch({
        ...folder,
        links: [...folder.links, { id: room.id, icon: room.kind }],
      });
    } else if (action === "page" && name) {
      wait(true);
      const body = {
        kind: "page",
        title: name,
        personal: !circle && form.get("access") === "personal",
        circleId: circle,
      };
      const raw = JSON.stringify(body);
      if (previous.current?.body !== raw)
        previous.current = { body: raw, key: crypto.randomUUID() };
      try {
        const result = await service(context).post(
          "/rooms",
          body,
          previous.current.key,
        );
        previous.current = null;
        const state = latest.current;
        if (!mounted.current || !state.folder || !state.book) {
          context.notify(
            "Página criada na biblioteca. O atalho não foi adicionado.",
          );
          return;
        }
        if (!state.folder.links.some((x) => x.id === result.id)) {
          state.update({
            ...state.book,
            sections: state.book.sections.map((s) =>
              s.id === id
                ? { ...s, links: [...s.links, { id: result.id, icon: "page" }] }
                : s,
            ),
          });
        }
        await refresh();
        if (mounted.current)
          report("Página criada. Abra o título abaixo para escrever.");
      } catch {
        report(
          "Não foi possível confirmar a criação. Tente novamente sem alterar o título.",
        );
        return;
      } finally {
        if (mounted.current) wait(false);
      }
    } else return;
    setAction(null);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        new URL(folderUrl(circle, id), location.origin).href,
      );
      report(
        synced
          ? "Link pessoal copiado. Só abre na sua conta."
          : "Link pessoal copiado. Por enquanto, só abre neste navegador.",
      );
    } catch {
      report("O navegador não permitiu copiar. Use o endereço da página.");
    }
  }
  function toggle(next: typeof action) {
    setAction(action === next ? null : next);
    report("");
  }
  return (
    <div className="lf-view">
      <nav aria-label="Caminho da seção">
        <button
          title="Voltar à biblioteca"
          aria-label="Voltar à biblioteca"
          onClick={() => move()}
        >
          <ArrowLeft size={16} />
          {book.label}
        </button>
        {chain.map((s, i) => (
          <span key={s.id}>
            <ChevronRight size={14} />
            {i === chain.length - 1 ? (
              <strong aria-current="page">{s.label}</strong>
            ) : (
              <button onClick={() => move(s.id)}>{s.label}</button>
            )}
          </span>
        ))}
      </nav>
      <div className="lf-body">
        <div className="lf-heading">
          <Folder size={28} />
          <h1 tabIndex={-1} ref={title}>
            {folder.label}
          </h1>
          <button
            title="Favoritar seção"
            aria-label="Favoritar esta seção"
            aria-pressed={!!folder.favorite}
            onClick={() => patch({ ...folder, favorite: !folder.favorite })}
          >
            <Star size={18} fill={folder.favorite ? "currentColor" : "none"} />
          </button>
        </div>
        <p className="lf-context">
          <LockKeyhole size={13} />
          Seção pessoal <span>·</span> {children.length}{" "}
          {children.length === 1 ? "subseção" : "subseções"} <span>·</span>{" "}
          {links.length} {links.length === 1 ? "atalho" : "atalhos"}
        </p>
        <div className="lf-actions">
          <button
            disabled={busy}
            aria-expanded={action === "page"}
            onClick={() => toggle("page")}
          >
            <FilePlus size={16} />
            Nova página
          </button>
          <button
            disabled={busy}
            aria-expanded={action === "child"}
            onClick={() => toggle("child")}
          >
            <FolderPlus size={16} />
            Nova subseção
          </button>
          <button
            disabled={busy || !existing.length}
            aria-expanded={action === "link"}
            onClick={() => toggle("link")}
          >
            <Plus size={16} />
            Adicionar atalho
          </button>
          <button onClick={copy} title="Copiar link pessoal desta seção">
            <Link2 size={16} />
            Copiar link
          </button>
        </div>
        {action && (
          <form
            key={action}
            onSubmit={submit}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !busy) toggle(null);
            }}
          >
            {action === "link" ? (
              <select
                autoFocus
                name="room"
                aria-label="Objeto existente"
                required
                defaultValue=""
              >
                <option disabled value="">
                  Escolha um objeto
                </option>
                {existing.map((r) => (
                  <option key={r.id} value={r.id}>
                    {kindName[r.kind]} · {r.title}
                    {r.personal ? " · Só você" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <input
                disabled={busy}
                autoFocus
                required
                name="name"
                aria-label={
                  action === "child" ? "Nome da subseção" : "Título da página"
                }
                placeholder={
                  action === "child" ? "Nome da subseção" : "Título da página"
                }
                maxLength={action === "child" ? 60 : 120}
              />
            )}
            {action === "page" &&
              (circle ? (
                <small>
                  A página será criada no círculo selecionado com acesso da
                  organização.
                </small>
              ) : (
                <select
                  name="access"
                  aria-label="Acesso à página"
                  disabled={busy}
                >
                  <option value="personal">Só você</option>
                  <option value="team">Organização</option>
                </select>
              ))}
            <button disabled={busy}>
              {busy ? "Criando…" : action === "link" ? "Adicionar" : "Criar"}
            </button>
            <button
              type="button"
              aria-label="Cancelar"
              disabled={busy}
              onClick={() => toggle(null)}
            >
              <X size={16} />
            </button>
          </form>
        )}
        {notice && <p role="status">{notice}</p>}
        <div className="lf-list">
          {children.map((s) => (
            <button key={s.id} onClick={() => move(s.id)}>
              <Folder size={19} />
              <span>{s.label}</span>
              <small>Subseção</small>
              <ChevronRight size={15} />
            </button>
          ))}
          {links.map((r) => {
            const Icon =
              r.kind === "board"
                ? PanelsTopLeft
                : r.kind === "channel"
                  ? Hash
                  : FileText;
            return (
              <button
                key={r.id}
                onClick={() =>
                  r.kind === "page"
                    ? context.navigate(folderUrl(circle, id, r))
                    : open(r.id)
                }
              >
                <Icon size={18} />
                <span>{r.title}</span>
                <small>{r.personal ? "Só você" : kindName[r.kind]}</small>
                <ChevronRight size={15} />
              </button>
            );
          })}
          {!children.length && !links.length && (
            <p>Crie uma página ou adicione um atalho para começar.</p>
          )}
        </div>
      </div>
    </div>
  );
}
