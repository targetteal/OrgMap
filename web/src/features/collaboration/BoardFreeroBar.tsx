import { useRef, useState, type ReactNode } from "react";
import {
  Shapes,
  Move,
  SmilePlus,
  Share2,
  MonitorPlay,
  Link2,
  Check,
  Download,
} from "lucide-react";
import { NotificationDropdown } from "../../NotificationDropdown";
import type { PageHost } from "./BoardFreeroPages";
import { urlFor } from "./metadata";
import "./BoardFreeroBar.css";

export function BoardFreeroBar({
  synced,
  shareDrawing,
  host,
  children,
  present,
  join,
  download,
  review,
  geometry,
  guard,
  stamp,
}: {
  synced: boolean;
  shareDrawing?: () => void;
  host: PageHost;
  children: ReactNode;
  present: () => void;
  join: () => void;
  download: () => void;
  review?: () => void;
  geometry?: () => void;
  guard: boolean;
  stamp: (value: string) => void;
}) {
  const room = host.rooms.find(
    (r) => r.id === host.roomId && r.kind === "board",
  );
  const ctx = host.context;
  const guide = host.guide;
  const [choosing, choose] = useState(false);
  const presentButton = useRef<HTMLButtonElement>(null);
  const shared = guide?.available && (guide.present || guide.frames.length > 0);
  const [emojis, showEmojis] = useState(false);
  const emojiButton = useRef<HTMLButtonElement>(null);
  const [open, toggle] = useState(false);
  const [copy, setCopy] = useState<"copied" | "error">();
  const share = useRef<HTMLButtonElement>(null);
  const name = ctx?.session?.account?.displayName;
  return (
    <div className="bf-topright">
      <div className="bf-social">
        {name && (
          <span className="bf-me" title={name} aria-label={name}>
            {name
              .trim()
              .split(/\s+/)
              .filter((_, i, all) => !i || i === all.length - 1)
              .map((s) => s[0])
              .join("")
              .toUpperCase()}
          </span>
        )}
        <div
          className="bf-emojis"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) showEmojis(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && emojis) {
              e.preventDefault();
              showEmojis(false);
              emojiButton.current?.focus();
            }
          }}
        >
          <button
            aria-label="Adicionar emoji"
            title="Adicionar emoji ao desenho"
            ref={emojiButton}
            aria-expanded={emojis}
            onClick={() => showEmojis(!emojis)}
          >
            <SmilePlus size={20} />
          </button>
          {emojis && (
            <div className="bf-emoji-picker" role="group" aria-label="Emojis">
              <strong>Adicionar ao desenho</strong>
              {["👍", "❤️", "🔥", "🤔", "🎉", "👋"].map((value, i) => (
                <button
                  key={value}
                  aria-label={
                    [
                      "Apoio",
                      "Coração",
                      "Fogo",
                      "Reflexão",
                      "Celebração",
                      "Aceno",
                    ][i]
                  }
                  onClick={() => {
                    showEmojis(false);
                    stamp(value);
                    emojiButton.current?.focus();
                  }}
                >
                  {value}
                </button>
              ))}
            </div>
          )}
        </div>
        {children}
        <div
          className="bf-present-choice"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) choose(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && choosing) {
              e.preventDefault();
              choose(false);
              presentButton.current?.focus();
            }
          }}
        >
          <button
            ref={presentButton}
            aria-label={
              shared
                ? guide.present
                  ? "Acompanhar apresentação"
                  : "Apresentar"
                : "Apresentar neste dispositivo"
            }
            title={guide?.present ? "Acompanhar apresentação" : "Apresentar"}
            aria-expanded={shared ? choosing : undefined}
            onClick={() => (shared ? choose(!choosing) : present())}
          >
            <MonitorPlay size={19} />
            <span>{guide?.present ? "Ao vivo" : "Apresentar"}</span>
          </button>
          {shared && choosing && (
            <div
              className="bf-share-card"
              role="group"
              aria-label="Modo de apresentação"
            >
              <strong>Quadro da sala</strong>
              <p>
                {guide.present
                  ? guide.presenterName + " conduz a apresentação."
                  : synced
                    ? "O grupo acompanha as molduras do desenho em equipe."
                    : "Abra o desenho em equipe para apresentar. Seu rascunho fica reservado."}
              </p>
              <button
                disabled={guide.busy}
                onClick={() => {
                  choose(false);
                  join();
                }}
              >
                {guide.present
                  ? "Acompanhar ao vivo"
                  : "Apresentar para a sala"}
              </button>
              <strong>Apresentar nesta tela</strong>
              <p>Apenas você acompanha a troca de molduras.</p>
              <button
                onClick={() => {
                  choose(false);
                  present();
                }}
              >
                Apresentar neste dispositivo
              </button>
            </div>
          )}
        </div>
      </div>
      {!host.dock?.board && ctx?.session?.account && (
        <NotificationDropdown
          context={{
            ...ctx,
            navigate: (path) => {
              if (
                !guard ||
                window.confirm(
                  "Sair do desenho com alterações ainda não salvas?",
                )
              )
                ctx.navigate(path);
            },
          }}
        />
      )}
      <div
        className="bf-sharing"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            toggle(false);
            share.current?.focus();
          }
        }}
      >
        <button
          className="bf-share"
          ref={share}
          aria-expanded={open}
          aria-label="Compartilhar"
          title="Compartilhar"
          onClick={() => {
            setCopy(undefined);
            toggle(!open);
          }}
        >
          <Share2 size={18} />
          <span>Compartilhar</span>
        </button>
        {open && (
          <div className="bf-share-card bf-share-actions">
            <strong>
              {synced
                ? room?.personal ? "Desenho pessoal" : "Desenho em equipe"
                : (room?.title ?? "Compartilhar desenho")}
            </strong>
            {room && !room.personal && (
              <p>
                {synced
                  ? "O link abre o desenho para quem já tem acesso ao quadro."
                  : "O link do quadro não inclui seu rascunho privado."}
              </p>
            )}
            {shareDrawing && (
              <button
                className="bf-team-start"
                onClick={() => {
                  toggle(false);
                  shareDrawing();
                }}
              >
                {room?.personal ? "Salvar no quadro pessoal" : "Editar em equipe"}
              </button>
            )}
            {room && !room.personal && (
              <>
                <button
                  aria-label={
                    synced ? "Copiar link do desenho" : "Copiar link do quadro"
                  }
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        new URL(
                          urlFor(room) + (synced ? "?drawing=team" : ""),
                          location.origin,
                        ).href,
                      );
                      setCopy("copied");
                    } catch {
                      setCopy("error");
                    }
                  }}
                >
                  {copy === "copied" ? (
                    <Check size={17} />
                  ) : (
                    <Link2 size={17} />
                  )}
                  <span role="status">
                    {copy === "copied"
                      ? "Link copiado"
                      : copy === "error"
                        ? "Falha ao copiar. Tentar de novo"
                        : synced
                          ? "Copiar link do desenho"
                          : "Copiar link do quadro"}
                  </span>
                </button>
              </>
            )}
            <strong>Arquivo editável</strong>
            <p>As páginas vinculadas ficam sem título e conteúdo na cópia.</p>
            <button
              onClick={() => {
                toggle(false);
                download();
              }}
            >
              <Download size={17} /> Baixar arquivo editável
            </button>
            {(geometry || review) && <strong>Quadro original</strong>}
            {geometry && (
              <button
                onClick={() => {
                  toggle(false);
                  geometry();
                }}
              >
                <Shapes size={17} /> Revisar formas do quadro
              </button>
            )}
            {review && (
              <button
                onClick={() => {
                  toggle(false);
                  review();
                }}
              >
                <Move size={17} /> Revisar posições dos cartões
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
