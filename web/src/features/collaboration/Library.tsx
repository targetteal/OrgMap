import { recent } from "./RoomVisits";
export { recent, visit } from "./RoomVisits";
import {PageActions} from "./PageStudio";
import type * as Y from "yjs";
import { useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Hash,
  MessageCircle,
  FileText,
  PanelsTopLeft,
  Ellipsis,
  X,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { Placement } from "./Placement";
import { paths } from "./metadata";
import {
  canManageRoom,
  pluginFor,
  kinds,
  service,
  hasUnread,
  type Room,
  type Kind,
  type Catalog,
  type Open,
} from "./model";
import "./library.css";
export const icon = {
  channel: Hash,
  dm: MessageCircle,
  page: FileText,
  board: PanelsTopLeft,
};
export const action = {
  channel: "Criar canal",
  dm: "Iniciar conversa",
  page: "Criar página",
  board: "Criar quadro",
};
export function Library({
  c,
  catalog,
  available,
  open,
  launch,
  heading,
}: {
  heading: string;
  c: FeatureContext;
  catalog: Catalog;
  available: Kind[];
  open: Open;
  launch: (kind: Kind) => void;
}) {
  const ids = recent(c);
  const visited = ids.flatMap((id) => catalog.rooms.filter((r) => r.id === id));
  const unread = catalog.rooms.filter((r) => hasUnread(r));
  function section(title: string, rooms: Room[]) {
    return rooms.length ? (
      <section>
        <h3>{title}</h3>
        {rooms.slice(0, 7).map((r) => {
          const Icon = icon[r.kind];
          return (
            <button key={r.id} onClick={() => open(r.id)}>
              <Icon size={17} />
              <span>{r.title}</span>
              <small>{kinds[r.kind]}</small>
              <ArrowUpRight size={15} />
            </button>
          );
        })}
      </section>
    ) : null;
  }
  return (
    <div className="co-home">
      <h2>{heading}</h2>
      <div className="co-shortcuts">
        {available.map((k) => {
          const Icon = icon[k];
          return (
            <button key={k} onClick={() => launch(k)}>
              <Icon size={17} />
              {action[k]}
            </button>
          );
        })}
      </div>
      {section("Novas mensagens", unread)}
      {section(
        visited.length ? "Abertos recentemente" : "Espaços disponíveis",
        (visited.length ? visited : catalog.rooms).filter(
          (r) => !unread.includes(r),
        ),
      )}
      {!catalog.rooms.length && <p>Crie o primeiro espaço para começar.</p>}
    </div>
  );
}
export function Manage({
  studio,
  c,
  room,
  refresh,
  archived = false,
  disabled = false,
  rooms = [],
  trigger,
}: {
  studio?:Y.Doc;
  trigger?: (organize: () => void) => React.ReactNode;
  rooms?: Room[];
  c: FeatureContext;
  room: Room;
  refresh: () => void;
  archived?: boolean;
  disabled?: boolean;
}) {
  const modal = useRef<HTMLDialogElement>(null),
    [busy, set] = useState(false),
    [error, report] = useState("");
  const [stage, change] = useState<"edit" | "archive" | "context" | "audience">("edit");
  const [expected, expectTitle] = useState(room.title);
  const [draft, rename] = useState(room.title);
  const conflict = stage === "edit" && expected !== room.title;
  const canManage=canManageRoom(c,room);
  if (!canManage && !studio) return null;
  async function submit(title?: string, form?: FormData) {
    if (busy || conflict) return;
    set(true);
    report("");
    try {
      if (stage === "audience" && form) {
        await service(c).post("/rooms/" + room.id + "/share-with-organization", {
          parentId: form.get("parentId") || null,
          confirmedAudience: form.get("confirmAudience") === "on" ? "organization" : null,
        });
      } else if (form)
        await service(c).post("/rooms/" + room.id + "/context", {
          circleId: form.get("circleId") || null,
          parentId: form.get("parentId") || null,
        });
      else
        await service(c).post(
          "/rooms/" + room.id + (title === undefined ? "/archive" : "/rename"),
          title === undefined
            ? { archived: !archived }
            : { title: title.trim(), expectedTitle: expected },
        );
      modal.current?.close();
      if (stage === "archive" && !archived)
        c.navigate(paths[pluginFor[room.kind]]);
      refresh();
    } catch (e) {
      if ((e as { code?: string })?.code === "VERSION_CONFLICT") {
        report("O nome mudou. Atualizando a lista…");
        refresh();
        return;
      }
      if (stage === "audience" && (e as { code?: string })?.code === "DOMAIN_INVARIANT") {
        report("Organize as subpáginas antes de compartilhar esta página.");
        return;
      }
      report(
        "Não foi possível confirmar a alteração. Recarregue e confira as permissões.",
      );
    } finally {
      set(false);
    }
  }
  return (
    <>
      {studio ? <PageActions personal={room.personal} key={room.id} c={c} refresh={refresh} disabled={disabled} locked={room.locked} managed={room.managedBy === "positions"} shared={room.studioV2} doc={studio} roomId={room.id} title={room.title} manage={canManage && !disabled ? action=>{
        expectTitle(room.title);rename(room.title);change(action);report("");modal.current?.showModal()
      }:undefined}/> : trigger ? trigger(() => {
        change("context");
        report("");
        modal.current?.showModal();
      }) : <button
        disabled={disabled}
        aria-label={archived ? "Restaurar " + room.title : "Gerenciar espaço"}
        onClick={() => {
          expectTitle(room.title);
          rename(room.title);
          change(archived ? "archive" : "edit");
          report("");
          modal.current?.showModal();
        }}
      >
        {archived ? <ArchiveRestore size={16} /> : <Ellipsis size={18} />}
      </button>}
      <dialog
        ref={modal}
        aria-label="Gerenciar espaço"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          key={stage}
          onSubmit={(e) => {
            e.preventDefault();
            void submit(
              stage === "edit"
                ? String(new FormData(e.currentTarget).get("title"))
                : undefined,
              stage === "context" || stage === "audience" ? new FormData(e.currentTarget) : undefined,
            );
          }}
        >
          <div className="co-title">
            <h2>
              {stage === "context"
                ? "Organizar"
                : stage === "audience" ? "Mover para a organização"
                : stage === "edit"
                  ? "Gerenciar espaço"
                  : archived
                    ? "Restaurar espaço"
                    : "Arquivar espaço"}
            </h2>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => modal.current?.close()}
              disabled={busy}
            >
              <X size={18} />
            </button>
          </div>
          {stage === "context" ? (
            <>
            <Placement
              c={c}
              rooms={rooms}
              current={room.id}
              personal={!!room.personal}
              circleId={room.circleId}
              parentId={room.parentId}
              kind={room.kind}
            />
            {room.kind === "page" && room.personal && !room.locked && (
              <button type="button" onClick={() => { report(""); change("audience"); }}>
                Mover para a organização
              </button>
            )}
            </>
          ) : stage === "audience" ? (
            <>
              <p>
                Membros da organização poderão acessar esta página, seu conteúdo,
                histórico e registros. O endereço da página será mantido.
              </p>
              <label>
                Página de destino
                <select name="parentId" defaultValue="">
                  <option value="">Raiz da biblioteca da organização</option>
                  {rooms.filter(item => item.kind === "page" && !item.personal).map(item =>
                    <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
              </label>
              <label>
                <input type="checkbox" name="confirmAudience" required />
                Confirmo o acesso para os membros da organização
              </label>
              <button type="button" onClick={() => modal.current?.close()} disabled={busy}>Cancelar</button>
            </>
          ) : stage === "edit" ? (
            <>
              <label>
                Nome
                <input
                  name="title"
                  value={draft}
                  onChange={(event) => rename(event.target.value)}
                  required
                  maxLength={400}
                  pattern=".*\S.*"
                />
              </label>
              {(!room.personal || room.kind === "page") && (
                <button type="button" onClick={() => change("context")}>
                  Organizar
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => change("archive")}
              >
                <Archive size={16} />
                Arquivar espaço
              </button>
            </>
          ) : (
            <p>
              {room.personal
                ? archived
                  ? "Restaurar no seu espaço pessoal?"
                  : "Arquivar no seu espaço pessoal?"
                : archived
                  ? "O conteúdo de “" +
                    room.title +
                    "” voltará a ficar disponível para a organização."
                  : "“" +
                    room.title +
                    "” ficará indisponível para todos. Você pode restaurar o conteúdo nos espaços arquivados."}
            </p>
          )}
          {conflict ? (
            <div>
              <p role="alert">
                O nome mudou para <strong>{room.title}</strong>. Seu texto
                continua no campo.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  report("");
                  expectTitle(room.title);
                  modal.current?.querySelector("input")?.focus();
                }}
              >
                Revisar meu texto
              </button>
            </div>
          ) : (
            error && <p role="alert">{error}</p>
          )}
          {stage === "edit" && [...draft.trim()].length > 200 && (
            <p role="alert">Use até 200 caracteres.</p>
          )}
          <button
            className="co-primary"
            disabled={
              busy ||
              conflict ||
              (stage === "edit" && [...draft.trim()].length > 200)
            }
          >
            {stage === "context"
              ? "Salvar posição"
              : stage === "audience" ? "Confirmar mudança de audiência"
              : stage === "edit"
                ? "Salvar nome"
                : archived
                  ? "Restaurar"
                  : "Confirmar arquivamento"}
          </button>
        </form>
      </dialog>
    </>
  );
}
