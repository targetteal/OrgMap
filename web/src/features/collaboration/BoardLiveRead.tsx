import { BookOpen, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { BoardPageCard } from "./BoardPageCard";
import type { PreviewWatch } from "./PreviewWatch";
import type { Card } from "./boardModel";
import { cardsInView, type Area } from "./BoardViewShare";
import type { Open, Room } from "./model";
import "./BoardLiveRead.css";

export type ReadingSource = {
  cards: Card[];
  rooms: Room[];
  frames: { get(id: string): string | undefined };
  watch?: PreviewWatch;
  open: Open;
};

export function BoardLiveRead({
  source,
  area,
  context,
  name,
  named,
}: {
  source: ReadingSource;
  area: Area | { frameId: string };
  context: FeatureContext;
  name: string;
  named?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  // Keep the reading order still while the guide moves. Only retain IDs, never stale content.
  const [selection, select] = useState<string[]>([]);
  const [openedFrame, setOpenedFrame] = useState<string>();
  const scroll = useRef<HTMLDivElement>(null);
  const frame = (card: Card) => String(card.map.get("frameId") ?? "");
  const stage = "frameId" in area;
  const visible = stage
    ? source.cards
        .filter((card) => frame(card) === area.frameId)
        .sort((a, b) => a.y - b.y || a.x - b.x)
    : cardsInView(source.cards, area, frame);
  function readVisible() {
    setOpenedFrame(stage ? area.frameId : undefined);
    select(visible.map((card) => card.id));
    scroll.current?.scrollTo(0, 0);
    dialog.current?.querySelector<HTMLButtonElement>("header button")?.focus();
  }
  const action = named
    ? "Ler área de " + name
    : stage
      ? "Ler cartões desta etapa"
      : "Ler cartões desta área";
  const byId = new Map(source.cards.map((card) => [card.id, card]));
  const reading = selection.flatMap((id) => byId.get(id) ?? []);
  const nextArea =
    !stage &&
    selection.length > 0 &&
    visible.length > 0 &&
    (visible.length !== selection.length ||
      visible.some((card, i) => card.id !== selection[i]));
  const changed =
    nextArea || (stage && openedFrame && area.frameId !== openedFrame);
  const pages = new Map(
    source.rooms
      .filter((room) => room.kind === "page")
      .map((room) => [room.id, room]),
  );

  if (!visible.length && !selection.length) return null;
  return (
    <>
      <button
        type="button"
        className="bl-trigger"
        aria-label={action}
        title={action}
        aria-haspopup="dialog"
        onClick={() => {
          readVisible();
          dialog.current?.showModal();
        }}
      >
        <BookOpen size={17} />
        {named && <span>{action}</span>}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        className="bl-read"
        onClose={() => select([])}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <strong id={title}>Cartões em foco</strong>
            <small
              role="status"
              title={stage ? source.frames.get(area.frameId) : name}
            >
              {changed
                ? stage
                  ? "Etapa atual · " + source.frames.get(area.frameId)
                  : "A área compartilhada mudou"
                : stage
                  ? "Leitura individual · a apresentação continua"
                  : "Na visão de " + name}
            </small>
          </div>
          {changed && (
            <button className="bl-update" type="button" onClick={readVisible}>
              Ver cartões
            </button>
          )}
          <button
            type="button"
            aria-label="Voltar à visão ao vivo"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        {selection.length > 0 && (
          <div
            ref={scroll}
            className="bl-scroll"
            tabIndex={0}
            role="region"
            aria-label="Notas e páginas"
          >
            {!reading.length && <p>Os cartões desta área foram removidos.</p>}
            {reading.map((card, index) => {
              const key = frame(card);
              const label = key && source.frames.get(key);
              const page = card.pageId ? pages.get(card.pageId) : undefined;
              return (
                <div key={card.id}>
                  {label && (!index || frame(reading[index - 1]) !== key) && (
                    <h3>{label}</h3>
                  )}
                  {card.pageId ? (
                    <button
                      className="bl-page"
                      type="button"
                      disabled={!page}
                      onClick={() => {
                        if (!page) return;
                        dialog.current?.close();
                        source.open(page.id, card.id);
                      }}
                    >
                      <BoardPageCard
                        context={context}
                        watch={source.watch}
                        page={page}
                      />
                    </button>
                  ) : (
                    <p className={"bl-note " + card.color}>
                      {card.body || "Nota vazia"}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </dialog>
    </>
  );
}
