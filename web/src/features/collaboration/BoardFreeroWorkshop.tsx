import { useRef, useState, useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Timer, Users, Vote, X } from "lucide-react";

import type { Card } from "./boardModel";
export type WorkshopControl = (
  showCard: (card?: Card) => void,
  synced?: boolean,
  locateDrawing?: (id: string) => void,
) => ReactNode;
export function BoardFreeroWorkshop({
  synced,
  board,
  children,
  picker,
  peers,
  areas,
  remaining,
}: {
  synced?: boolean;
  board: () => Element | null;
  peers: string[];
  areas?: (close: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  picker?: (close: () => void) => ReactNode;
  remaining?: string;
}) {
  const [target, setTarget] = useState<Element | null>(null);
  const voteNow = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (!target) return;
    const el = dialog.current!;
    el.showModal();
    if (voteNow.current) {
      voteNow.current = false;
      el.querySelector<HTMLButtonElement>(".bv-start")?.click();
    }
    return () => el.close();
  }, [target]);
  return (
    <>
      <button
        aria-label="Oficina compartilhada"
        title="Oficina compartilhada"
        aria-haspopup="dialog"
        onClick={() => setTarget(board())}
      >
        <Timer size={18} />
        {remaining && <span className="bf-countdown">{remaining}</span>}
      </button>
      <button
        aria-label="Votar"
        title="Votar"
        aria-haspopup="dialog"
        onClick={() => {
          voteNow.current = true;
          setTarget(board());
        }}
      >
        <Vote size={19} />
        <span>Votar</span>
      </button>
      {target &&
        createPortal(
          <dialog
            ref={dialog}
            aria-label="Oficina compartilhada"
            className="bf-workshop"
            onCancel={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setTarget(null);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="bf-workshop-title">
              <strong>Oficina compartilhada</strong>
              <button
                aria-label="Voltar ao desenho"
                onClick={() => setTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            {peers.length > 0 && (
              <details className="bf-room-peers">
                <summary>
                  <Users size={16} aria-hidden />
                  Na sala com você · {peers.length}
                </summary>
                <ul>
                  {peers.map((name, i) => (
                    <li key={i}>{name}</li>
                  ))}
                </ul>
              </details>
            )}
            {areas && (
              <div className="bf-live-areas">
                {areas(() => setTarget(null))}
              </div>
            )}
            <p>
              {synced
                ? "O desenho é compartilhado. As votações usam os cartões do quadro original."
                : "Só você vê este rascunho. O temporizador e as votações usam o quadro original."}
            </p>
            <div className="mare-workshopoptions">
              {picker && (
                <div className="bf-link-page">
                  <span>
                    <strong>Páginas da Base</strong>
                    <small>Localize ou adicione ao quadro compartilhado</small>
                  </span>
                  {picker(() => setTarget(null))}
                </div>
              )}
              {children(() => setTarget(null))}
            </div>
          </dialog>,
          target,
        )}
    </>
  );
}
