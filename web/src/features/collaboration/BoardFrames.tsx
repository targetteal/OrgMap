import { Frame } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type * as Y from "yjs";
import {
  boardFrames,
  selectedFrame,
  nameFrame,
  dissolveFrame,
  type BoardFrame,
} from "./BoardFramesData";
import { translateSelection } from "./BoardSelection";
import { W, H, type Point } from "./boardModel";

export function BoardFrames({
  doc,
  zoom,
  onSelect,
  onPreview,
  onMove,
  disabled,
  preview,
}: {
  doc: Y.Doc;
  zoom: number;
  onSelect: (ids: string[]) => void;
  onPreview: (value: Record<string, Point> | null) => void;
  onMove: (value: Record<string, Point>) => void;
  disabled: boolean;
  preview: Record<string, Point> | null;
}) {
  const drag = useRef<{ frame: BoardFrame; x: number; y: number } | null>(null);
  function cancel() {
    drag.current = null;
    onPreview(null);
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  function bounds(frame: BoardFrame) {
    const points = frame.members.map((c) => preview?.[c.id] ?? c);
    const left = Math.min(...points.map((c) => c.x)) - 16,
      top = Math.min(...points.map((c) => c.y)) - 16;
    return {
      left,
      top,
      width: Math.max(...points.map((c) => c.x)) + W + 16 - left,
      height: Math.max(...points.map((c) => c.y)) + H + 16 - top,
    };
  }
  return (
    <>
      {boardFrames(doc).map((frame) => (
        <div key={frame.id} className="mare-frame" style={bounds(frame)}>
          <button
            className="mare-frametitle"
            disabled={disabled}
            title="Selecionar moldura; arraste ou use as setas para mover"
            onClick={() => onSelect(frame.members.map((c) => c.id))}
            onPointerDown={(e) => {
              if (e.button !== 0 || disabled) return;
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              onSelect(frame.members.map((c) => c.id));
              drag.current = { frame, x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d) {
                e.stopPropagation();
                onPreview(
                  translateSelection(
                    d.frame.members,
                    (e.clientX - d.x) / zoom,
                    (e.clientY - d.y) / zoom,
                  ),
                );
              }
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              if (d) {
                e.stopPropagation();
                if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3)
                  onMove(
                    translateSelection(
                      d.frame.members,
                      (e.clientX - d.x) / zoom,
                      (e.clientY - d.y) / zoom,
                    ),
                  );
                cancel();
              }
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                cancel();
                e.stopPropagation();
              }
              const keys: Record<string, Point> = {
                ArrowLeft: { x: -10, y: 0 },
                ArrowRight: { x: 10, y: 0 },
                ArrowUp: { x: 0, y: -10 },
                ArrowDown: { x: 0, y: 10 },
              };
              if (keys[e.key]) {
                e.preventDefault();
                e.stopPropagation();
                onMove(
                  translateSelection(
                    frame.members,
                    keys[e.key].x,
                    keys[e.key].y,
                  ),
                );
              }
            }}
          >
            {frame.name}
            <small>{frame.members.length}</small>
          </button>
        </div>
      ))}
    </>
  );
}
export function BoardFrameActions({
  doc,
  ids,
  operation,
}: {
  doc: Y.Doc;
  ids: string[];
  operation: (fn: () => void) => void;
}) {
  const frame = selectedFrame(doc, ids),
    [name, setName] = useState(""),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label="Moldura"
        title={frame ? "Editar moldura" : "Criar moldura"}
        onClick={() => {
          setName(frame?.name ?? "");
          setError("");
          dialog.current?.showModal();
        }}
      >
        <Frame size={17} />
      </button>
      <dialog
        ref={dialog}
        className="mare-framedialog"
        aria-label={frame ? "Editar moldura" : "Criar moldura"}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
      >
        <form
          className="mare-frameform"
          onSubmit={(e) => {
            e.preventDefault();
            operation(() => {
              const error = nameFrame(doc, ids, name, frame?.id);
              setError(error ?? "");
              if (!error) dialog.current?.close();
            });
          }}
        >
          <strong>{frame ? "Editar moldura" : "Criar moldura"}</strong>
          <label>
            Nome da moldura
            <input
              autoFocus
              aria-label="Nome da moldura"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {error && <span role="alert">{error}</span>}
          <div className="mare-frameform-actions">
            {frame && (
              <button
                type="button"
                onClick={() => {
                  operation(() => dissolveFrame(doc, frame.id));
                  dialog.current?.close();
                }}
              >
                Dissolver moldura
              </button>
            )}
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancelar
            </button>
            <button type="submit">
              {frame ? "Salvar nome" : "Criar moldura"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
