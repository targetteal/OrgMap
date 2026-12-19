import type { MapBoard } from "./BoardMapAction";
import {
  ArrowUpRight,
  Network,
  FileText,
  PanelsLeftBottom,
  Link2,
  LockKeyhole,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { ConnectionMap } from "./ConnectionMap";
import { useState, useRef } from "react";
import type { FeatureContext } from "../../feature-contract";
import { type Room, type Open } from "./model";
import "./backlinks.css";
import { useBacklinks } from "./useBacklinks";
export function Backlinks({
  board,
  room,
  context,
  open,
}: {
  board?: MapBoard & { read: (id: string, opener: HTMLElement | null) => void };
  room: Room;
  context: FeatureContext;
  open: Open;
}) {
  const [host, mount] = useState<Element | null>(null);
  const panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const { sources, busy, error, after, load, reset } = useBacklinks(
    context,
    room,
  );
  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <>
      <button
        type="button"
        ref={trigger}
        aria-label="Ver referências recebidas"
        title="Ver referências recebidas"
        aria-haspopup="dialog"
        onClick={() => panel.current?.showPopover()}
      >
        <Link2 size={17} />
      </button>
      <div
        className="co-backlinks"
        ref={panel}
        popover="auto"
        role="dialog"
        aria-label="Referências recebidas"
        onToggle={(e) => {
          if (e.newState === "open") {
            void load();
            panel.current?.querySelector("button")?.focus();
          } else {
            reset();
          }
        }}
      >
        <header>
          <strong>Referências recebidas</strong>
          <button type="button" aria-label="Fechar referências" onClick={close}>
            <X size={16} />
          </button>
        </header>
        <button
          type="button"
          className="cm-trigger"
          onClick={() => {
            panel.current?.hidePopover();
            mount(trigger.current?.closest(".co-shell") ?? document.body);
          }}
        >
          <Network size={16} />
          Explorar mapa de conexões
          <ArrowUpRight size={15} />
        </button>
        {sources.map((source) => {
          const Icon = source.kind === "page" ? FileText : PanelsLeftBottom;
          return (source.hits ?? [undefined]).map((hit, index) => (
            <button
              className="co-backlink"
              key={source.id + (hit?.cardId ?? "")}
              onClick={() => {
                close();
                open(source.id, hit?.cardId);
              }}
            >
              <Icon size={17} />
              <span>
                {source.title}
                <small>
                  {source.kind === "page" ? "Página" : "Quadro"}
                  {hit?.frame && " · " + hit.frame}
                  {(source.hits?.length ?? 0) > 1 &&
                    " · " + (index + 1) + "/" + source.hits!.length}
                  {source.personal && (
                    <>
                      {" "}
                      · Só você <LockKeyhole size={11} />
                    </>
                  )}
                </small>
              </span>
              <ArrowUpRight size={15} />
            </button>
          ));
        })}
        {busy ? (
          <p role="status">Procurando referências…</p>
        ) : error ? (
          <button onClick={() => void load()}>Tentar novamente</button>
        ) : after ? (
          <button onClick={() => void load(after)}>Continuar busca</button>
        ) : !sources.length ? (
          <p>Nenhuma página ou quadro acessível cita este conteúdo.</p>
        ) : null}
      </div>
      {host &&
        createPortal(
          <ConnectionMap
            board={board}
            readPage={
              board ? (id) => board.read(id, trigger.current) : undefined
            }
            room={room}
            context={context}
            open={open}
            close={(restore = true) => {
              mount(null);
              if (!restore) return;
              requestAnimationFrame(() =>
                trigger.current?.focus({ preventScroll: true }),
              );
            }}
          />,
          host,
        )}
    </>
  );
}
