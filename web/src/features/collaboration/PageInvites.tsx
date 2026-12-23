import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { Avatar } from "./ConversationAvatar";
import { service, type Room } from "./model";
import "./PageInvites.css";

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLocaleLowerCase("pt-BR");
const limit = 20;

export function PageInvites({ c, room }: { c: FeatureContext; room: Room }) {
  const account = c.session.account;
  const me = c.bootstrap.membership.id;
  const [selected, select] = useState<string[]>([]);
  const [term, search] = useState("");
  const [expanded, show] = useState(false);
  const [cursor, highlight] = useState(0);
  const [busy, lock] = useState(false);
  const [notice, say] = useState("");
  const list = useId();
  const field = useRef<HTMLInputElement>(null);
  const request = useRef<string | undefined>(undefined);
  const members = (c.members ?? []).filter(
    (m) =>
      m.id !== me &&
      (!m.status || m.status === "ACTIVE") &&
      (!m.memberType || m.memberType === "MEMBER"),
  );
  const candidates = members.filter(
    (m) =>
      !selected.includes(m.id) &&
      normalize(m.displayName).includes(normalize(term)),
  );
  const index = Math.min(cursor, candidates.length - 1);
  function choose(ids: string[]) {
    request.current = undefined;
    say("");
    select(ids);
    search("");
    highlight(0);
    show(false);
    field.current?.focus({ preventScroll: true });
  }
  async function invite() {
    if (busy || !selected.length || room.personal || term.trim()) return;
    lock(true);
    say("");
    show(false);
    const key = (request.current ??= crypto.randomUUID());
    try {
      const { invited } = await service(c).post<{ invited: number }>(
        "/rooms/" + room.id + "/invites",
        { memberIds: selected },
        key,
      );
      if (invited !== selected.length) throw Error();
      request.current = undefined;
      select([]);
      say(
        invited === 1
          ? "Convite registrado."
          : invited + " convites registrados.",
      );
    } catch {
      say(
        "Não foi possível confirmar o convite. Confira os membros e tente novamente.",
      );
    } finally {
      lock(false);
    }
  }
  const open = expanded && selected.length < limit && !busy;
  return (
    <>
      {!room.personal && (
        <form
          className="ps-invites"
          onSubmit={(e) => {
            e.preventDefault();
            void invite();
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null))
              show(false);
          }}
        >
          <div className="psi-line">
            <div className="psi-field">
              {selected.map((id) => {
                const name =
                  members.find((m) => m.id === id)?.displayName ??
                  "Indisponível";
                return (
                  <button
                    className="psi-chip"
                    key={id}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      choose(selected.filter((value) => value !== id))
                    }
                    aria-label={"Remover " + name}
                  >
                    <span>{name}</span>
                    <X size={12} />
                  </button>
                );
              })}
              <input
                ref={field}
                role="combobox"
                aria-label="Convidar membros da organização"
                autoComplete="off"
                aria-expanded={open}
                aria-autocomplete="list"
                aria-controls={open ? list : undefined}
                aria-activedescendant={
                  open && index >= 0 ? list + "-" + index : undefined
                }
                placeholder={
                  selected.length ? "Adicionar…" : "Buscar membros pelo nome…"
                }
                disabled={busy || selected.length >= limit}
                value={term}
                onClick={() => show(true)}
                onChange={(e) => {
                  search(e.target.value);
                  highlight(0);
                  show(true);
                  say("");
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Escape" && open) {
                    e.preventDefault();
                    e.stopPropagation();
                    show(false);
                    search("");
                  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    show(true);
                    if (!candidates.length) return;
                    const next = open
                      ? (index +
                          (e.key === "ArrowDown" ? 1 : -1) +
                          candidates.length) %
                        candidates.length
                      : e.key === "ArrowDown"
                        ? 0
                        : candidates.length - 1;
                    highlight(next);
                    document
                      .getElementById(list + "-" + next)
                      ?.scrollIntoView?.({ block: "nearest" });
                  } else if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    if (open && index >= 0)
                      choose([...selected, candidates[index].id]);
                  } else if (e.key === "Backspace" && !term && selected.length)
                    choose(selected.slice(0, -1));
                }}
              />
            </div>
            <button
              type="submit"
              className="ps-primary"
              disabled={busy || !selected.length || !!term.trim()}
            >
              {busy ? "Enviando…" : "Convidar"}
            </button>
          </div>
          {open && (
            <div
              role="listbox"
              aria-label="Membros da organização"
              id={list}
              className="psi-results"
            >
              {candidates.map((member, i) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={index === i}
                  tabIndex={-1}
                  id={list + "-" + i}
                  key={member.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose([...selected, member.id])}
                >
                  <Avatar id={member.id} name={member.displayName} small />
                  {member.displayName}
                </button>
              ))}
              {!candidates.length && <small>Nenhum membro encontrado.</small>}
            </div>
          )}
          {(notice || selected.length > 0) && (
            <small role="status">
              {notice ||
                "Cada pessoa recebe o link conforme suas preferências de notificação."}
            </small>
          )}
        </form>
      )}
      <div className="ps-person">
        <Avatar id={me} name={account.displayName} />
        <div>
          <strong>
            {account.displayName} <span>(você)</span>
          </strong>
          <small>{account.email}</small>
        </div>
        <span>
          {room.personal ? "Proprietário" : room.locked ? "Leitura" : "Membro"}
        </span>
      </div>
    </>
  );
}
