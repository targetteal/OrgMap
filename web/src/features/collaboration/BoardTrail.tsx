import { previewNeighbor } from "./BoardInspection";
import { useEffect, useState, useRef, useLayoutEffect } from "react";
import {
  PanelsLeftBottom,
  Columns2,
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  ChevronDown,
  FileText,
  StickyNote,
  LocateFixed,
  Waypoints,
} from "lucide-react";
import type { Doc } from "yjs";
import { neighbors, type Visit } from "./BoardNeighbors";
import type { Room } from "./model";
import "./BoardTrail.css";
export function BoardTrail({
  doc,
  rooms,
  source,
  close,
  initialExpanded,
  focused,
  actions,
  paired,
  compare,
  eligible,
  visit,
  previous,
  back,
  follow,
  locate,
}: {
  doc: Doc;
  rooms: Room[];
  source: string;
  close: () => void;
  initialExpanded?: boolean;
  focused?: string;
  actions?: React.ReactNode;
  paired?: boolean;
  compare?: (id: string, cardId: string) => void;
  eligible: Room[];
  visit: Visit;
  previous?: string;
  back: () => void;
  follow: (next: Visit) => void;
  locate: (id: string) => void;
}) {
  const [, refresh] = useState(0);
  const [expanded, expand] = useState(!!initialExpanded);
  useEffect(() => {
    const frames = doc.getMap("frames"),
      cards = doc.getMap("cards"),
      edges = doc.getMap("edges");
    const update = () => refresh((n) => n + 1);
    frames.observe(update);
    cards.observeDeep(update);
    edges.observeDeep(update);
    return () => {
      frames.unobserve(update);
      cards.unobserveDeep(update);
      edges.unobserveDeep(update);
    };
  }, [doc]);
  const links = neighbors(doc, visit, rooms);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focused) return;
    const frame = requestAnimationFrame(() => {
      Array.from(
        nav.current?.querySelectorAll<HTMLElement>("[data-neighbor]") ?? [],
      )
        .find((el) => el.dataset.neighbor === focused)
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [focused]);
  const resetPreview = useRef<(() => void) | undefined>(undefined);
  const [hover, highlight] = useState<string>();
  const shown =
    !paired && expanded && links.some((link) => link.cardId === hover)
      ? hover
      : undefined;
  useLayoutEffect(() => {
    if (!shown) return;
    const stage = nav.current?.closest(".co-board-stage");
    const card = Array.from(
      stage?.querySelectorAll<HTMLElement>("[data-connector-card]") ?? [],
    ).find((el) => el.dataset.connectorCard === shown);
    if (!card) return;
    card.dataset.related = "true";
    let restore: (() => void) | undefined;
    const timer = setTimeout(() => {
      restore = previewNeighbor(card);
    }, 240);
    const reset = () => {
      clearTimeout(timer);
      restore?.();
      restore = undefined;
    };
    resetPreview.current = reset;
    return () => {
      reset();
      resetPreview.current = undefined;
      delete card.dataset.related;
    };
  }, [shown]);
  return (
    <nav ref={nav} className="mare-trail" aria-label="Conexões no quadro">
      {previous ? (
        <button className="mare-trail-back" onClick={back} title={previous}>
          <ArrowLeft size={15} />
          <span>Voltar a {previous}</span>
        </button>
      ) : paired ? null : (
        <button className="mare-trail-back" onClick={close} title={source}>
          <PanelsLeftBottom size={15} />
          <span>{"Voltar a " + source}</span>
        </button>
      )}
      {actions}
      {!!links.length && (
        <>
          <button
            className="mare-trail-count"
            aria-expanded={expanded}
            onClick={() => {
              highlight(undefined);
              expand(!expanded);
            }}
          >
            <Waypoints size={15} />
            {links.length} {links.length === 1 ? "conexão" : "conexões"}
            <ChevronDown size={14} />
          </button>
          {expanded && (
            <div className="mare-trail-list">
              {links.map((link) => {
                const Icon = link.pageId ? FileText : StickyNote;
                const Arrow =
                  link.incoming && link.outgoing
                    ? ArrowLeftRight
                    : link.incoming
                      ? ArrowLeft
                      : ArrowRight;
                const direction =
                  link.incoming && link.outgoing
                    ? "Nos dois sentidos"
                    : link.incoming
                      ? "Chega de"
                      : "Leva a";
                const target = link.pageId;
                return (
                  <div className="mare-trail-row" key={link.cardId}>
                    <button
                      data-neighbor={link.cardId}
                      title={link.title}
                      // Reappearing beneath a stationary pointer after inspection
                      // must not start a second camera preview.
                      onPointerMove={(e) => {
                        if (e.pointerType !== "touch") highlight(link.cardId);
                      }}
                      onPointerLeave={() => highlight(undefined)}
                      onFocus={(e) => {
                        if (
                          e.currentTarget.matches(":focus-visible") &&
                          !e.currentTarget.hasAttribute("data-resuming")
                        )
                          highlight(link.cardId);
                      }}
                      onBlur={() => highlight(undefined)}
                      aria-label={
                        direction +
                        " · " +
                        (link.pageId ? "Abrir página " : "Localizar nota ") +
                        link.title +
                        (link.frame ? " · " + link.frame : "")
                      }
                      onClick={() => {
                        resetPreview.current?.();
                        highlight(undefined);
                        return link.pageId
                          ? follow({ pageId: link.pageId, cardId: link.cardId })
                          : locate(link.cardId);
                      }}
                    >
                      <Arrow size={15} />
                      <Icon size={15} />
                      <span>
                        {link.title}
                        {link.frame && <small>{link.frame}</small>}
                      </span>
                      {!link.pageId && <LocateFixed size={15} />}
                    </button>
                    {compare &&
                      target &&
                      eligible.some((r) => r.id === target) && (
                        <button
                          type="button"
                          className="mare-trail-compare"
                          title={"Comparar com " + link.title}
                          aria-label={"Comparar com " + link.title}
                          onClick={() => {
                            resetPreview.current?.();
                            highlight(undefined);
                            compare(target, link.cardId);
                          }}
                        >
                          <Columns2 size={16} />
                          Comparar
                        </button>
                      )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </nav>
  );
}
