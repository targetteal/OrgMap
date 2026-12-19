import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  FileText,
  Hash,
  Image,
  LayoutGrid,
  Link2,
  LockKeyhole,
  Megaphone,
  MessagesSquare,
  Plus,
  Search,
  Volume2,
  X,
} from "lucide-react";
import type { Room } from "./model";
import "./FluxerSpaceModal.css";

export type SpaceCreateRequest = {
  type: 0 | 2 | 5 | 15 | 16 | 998;
  name: string;
  url?: string;
  isPrivate?: boolean;
};

type TabKind = "channel" | "page" | "board";
type ChannelKind = 0 | 15 | 5 | 2 | 16 | 998;

const CHANNEL_KINDS: ReadonlyArray<{
  type: ChannelKind;
  label: string;
  description: string;
  icon: typeof Hash;
}> = [
  { type: 0, label: "Texto", description: "Mensagens, arquivos e tópicos", icon: Hash },
  { type: 15, label: "Fórum", description: "Discussões organizadas por assunto", icon: MessagesSquare },
  { type: 5, label: "Anúncio", description: "Comunicados para a organização", icon: Megaphone },
  { type: 2, label: "Voz", description: "Áudio e compartilhamento de tela", icon: Volume2 },
  { type: 16, label: "Mídia", description: "Imagens e vídeos em destaque", icon: Image },
  { type: 998, label: "Link externo", description: "Atalho para um endereço web", icon: Link2 },
];

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function FluxerSpaceModal({
  rooms,
  onCreate,
  onClose,
}: {
  rooms: Room[];
  onCreate: (request: SpaceCreateRequest) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const listId = useId();

  const pages = rooms.filter((r) => r.kind === "page");
  const boards = rooms.filter((r) => r.kind === "board");

  const [tab, setTab] = useState<TabKind>("channel");
  const [channelType, setChannelType] = useState<ChannelKind>(0);
  const [channelName, setChannelName] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);

  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    nameInputRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    setError("");
    if (tab === "channel") {
      requestAnimationFrame(() => nameInputRef.current?.focus());
    } else {
      setQuery("");
      setSelectedId(undefined);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [tab]);

  const currentItems = tab === "page" ? pages : boards;
  const term = normalizeText(query.trim());
  const matches = term
    ? currentItems.filter((r) => normalizeText(r.title).includes(term))
    : currentItems;
  const activeItem = matches.find((r) => r.id === selectedId) ?? matches[0];

  async function submitChannel(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const trimmedName = channelName.trim().slice(0, 100);
    if (!trimmedName) {
      setError("Informe um nome para o canal.");
      nameInputRef.current?.focus();
      return;
    }
    let validatedUrl: string | undefined;
    if (channelType === 998) {
      const rawUrl = externalUrl.trim();
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          throw new Error("protocol");
        }
        validatedUrl = parsed.href;
      } catch {
        setError("Informe um endereço válido começando com https://.");
        return;
      }
    }
    setSubmitting(true);
    setError("");
    const result = await onCreate({
      type: channelType,
      name: trimmedName,
      url: validatedUrl,
      isPrivate: channelType !== 998 ? isPrivate : false,
    });
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error || "Não foi possível criar o espaço. Tente novamente.");
    }
  }

  async function attachResource(room: Room) {
    if (submitting) return;
    setSubmitting(true);
    setSubmittingId(room.id);
    setError("");
    const path = (room.kind === "board" ? "/boards/" : "/channels/") + room.id;
    const result = await onCreate({
      type: 998,
      name: room.title.trim().slice(0, 100) || (room.kind === "board" ? "Quadro" : "Página"),
      url: window.location.origin + path,
    });
    setSubmitting(false);
    setSubmittingId(null);
    if (!result.ok) {
      setError(result.error || "Não foi possível adicionar o atalho. Tente novamente.");
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="fluxer-space-modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="fsm-shell">
        <header className="fsm-header">
          <div>
            <h2 id={titleId}>Adicionar espaço</h2>
            <p className="fsm-subtitle">
              Crie um canal ou fixe uma página da Base ou um quadro na barra lateral.
            </p>
          </div>
          <button
            type="button"
            className="fsm-close"
            aria-label="Fechar"
            disabled={submitting}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="fsm-tabs" role="tablist" aria-label="Tipo de espaço">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "channel"}
            disabled={submitting}
            onClick={() => setTab("channel")}
          >
            <Hash size={15} />
            <span>Canal</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "page"}
            disabled={submitting}
            onClick={() => setTab("page")}
          >
            <FileText size={15} />
            <span>Página da Base</span>
            <span className="fsm-count">{pages.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "board"}
            disabled={submitting}
            onClick={() => setTab("board")}
          >
            <LayoutGrid size={15} />
            <span>Quadro</span>
            <span className="fsm-count">{boards.length}</span>
          </button>
        </div>

        {tab === "channel" ? (
          <form className="fsm-form" onSubmit={submitChannel}>
            <div className="fsm-section-label">Tipo de canal</div>
            <div className="fsm-kind-grid" role="radiogroup" aria-label="Tipo de canal">
              {CHANNEL_KINDS.map(({ type, label, description, icon: Icon }) => {
                const selected = channelType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`fsm-kind-card${selected ? " is-selected" : ""}`}
                    disabled={submitting}
                    onClick={() => setChannelType(type)}
                  >
                    <span className="fsm-kind-icon" aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <span className="fsm-kind-copy">
                      <strong>{label}</strong>
                      <small>{description}</small>
                    </span>
                  </button>
                );
              })}
            </div>

            <label className="fsm-field">
              <span>{channelType === 998 ? "Nome do atalho" : "Nome do canal"}</span>
              <input
                ref={nameInputRef}
                type="text"
                maxLength={100}
                value={channelName}
                disabled={submitting}
                placeholder={channelType === 998 ? "Ex.: Site da organização" : "Ex.: planejamento"}
                onChange={(e) => setChannelName(e.target.value)}
              />
            </label>

            {channelType === 998 ? (
              <label className="fsm-field">
                <span>Endereço (URL)</span>
                <input
                  type="url"
                  value={externalUrl}
                  disabled={submitting}
                  placeholder="https://exemplo.com.br"
                  onChange={(e) => setExternalUrl(e.target.value)}
                />
              </label>
            ) : (
              <label className="fsm-toggle">
                <span className="fsm-toggle-copy">
                  <LockKeyhole size={16} />
                  <span>
                    <strong>Canal privado</strong>
                    <small>Apenas gestores e pessoas adicionadas poderão ver este canal.</small>
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={isPrivate}
                  disabled={submitting}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                />
              </label>
            )}

            {error && (
              <p className="fsm-error" role="alert">
                {error}
              </p>
            )}

            <footer className="fsm-footer">
              <button type="button" className="fsm-btn-secondary" disabled={submitting} onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="fsm-btn-primary" disabled={submitting || !channelName.trim()}>
                {submitting ? "Criando..." : channelType === 998 ? "Adicionar link" : "Criar canal"}
              </button>
            </footer>
          </form>
        ) : (
          <div className="fsm-picker-body">
            <label className="fsm-search">
              <Search size={16} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                disabled={submitting}
                placeholder={
                  tab === "page" ? "Buscar páginas da Base..." : "Buscar quadros da organização..."
                }
                aria-label={tab === "page" ? "Buscar páginas da Base" : "Buscar quadros"}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedId(undefined);
                }}
                onKeyDown={(e) => {
                  if (!matches.length || submitting) return;
                  if (e.key === "Enter" && activeItem) {
                    e.preventDefault();
                    void attachResource(activeItem);
                  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const idx = activeItem ? matches.indexOf(activeItem) : 0;
                    const next =
                      (idx + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
                    setSelectedId(matches[next].id);
                  }
                }}
              />
            </label>

            {error && (
              <p className="fsm-error" role="alert">
                {error}
              </p>
            )}

            {matches.length > 0 ? (
              <ul className="fsm-list" id={listId} role="listbox" aria-label="Itens disponíveis">
                {matches.map((room) => {
                  const isBusy = submittingId === room.id;
                  return (
                    <li key={room.id} role="presentation">
                      <button
                        type="button"
                        role="option"
                        aria-selected={room.id === activeItem?.id}
                        disabled={submitting}
                        onClick={() => void attachResource(room)}
                      >
                        <span className="fsm-item-icon" aria-hidden="true">
                          {room.kind === "board" ? <LayoutGrid size={17} /> : <FileText size={17} />}
                        </span>
                        <span className="fsm-item-copy">
                          <strong>{room.title}</strong>
                          <small>{room.kind === "board" ? "Quadro" : "Página da Base"}</small>
                        </span>
                        <span className="fsm-item-action">
                          {isBusy ? (
                            "Adicionando..."
                          ) : (
                            <>
                              <Plus size={15} />
                              Adicionar
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="fsm-empty" role="status">
                {currentItems.length === 0
                  ? tab === "page"
                    ? "Nenhuma página da Base disponível ainda nesta organização."
                    : "Nenhum quadro disponível ainda nesta organização."
                  : "Nenhum item encontrado para essa busca."}
              </div>
            )}

            <p className="fsm-hint">
              O atalho aparece na barra lateral de Canais. Cada pessoa mantém suas permissões originais de acesso.
            </p>
          </div>
        )}
      </div>
    </dialog>
  );
}
