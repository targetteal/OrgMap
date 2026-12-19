import {
  MoveUpRight,
  Circle,
  RectangleHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { NoteColors } from "./BoardTools";
import type { Color, Shape } from "./boardModel";

export const shapeNames = {
  rect: "Retângulo",
  ellipse: "Elipse",
  text: "Texto",
  stroke: "Desenho livre",
};

function Size({
  label,
  value,
  commit,
}: {
  label: string;
  value: number;
  commit: (size: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  function applySize() {
    if (draft && Number(draft) > 0) commit(Number(draft));
    setDraft(undefined);
  }
  return (
    <label>
      {label}
      <input
        type="number"
        min={1}
        inputMode="numeric"
        value={draft ?? Math.round(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={applySize}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            applySize();
          }
          if (e.key === "Escape" && draft !== undefined) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(undefined);
          }
        }}
      />
    </label>
  );
}
export function BoardShapeInspector({
  shape,
  side,
  vertical,
  update,
  resize,
  startLink,
  remove,
  close,
}: {
  shape: Shape;
  side: boolean;
  vertical: boolean;
  update: (
    patch: { kind: "ellipse" | "rect" } | { color: Color } | { text: string },
  ) => void;
  resize: (axis: "width" | "height", value: number) => void;
  startLink: (keyboard: boolean) => void;
  remove: () => void;
  close: () => void;
}) {
  const geometric = shape.kind === "rect" || shape.kind === "ellipse";
  return (
    <div
      role="region"
      aria-label="Propriedades da forma"
      className="mare-shapeinspector bs-panel"
      data-geometric={geometric}
      data-left={side}
      data-top={vertical}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="bs-heading">
        <strong>{shapeNames[shape.kind]}</strong>
        <button
          type="button"
          title="Excluir forma"
          aria-label="Excluir forma"
          onClick={remove}
        >
          <Trash2 size={16} />
        </button>
        <button
          type="button"
          title="Fechar propriedades"
          aria-label="Fechar propriedades"
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      {geometric && (
        <div className="bs-types">
          {(["rect", "ellipse"] as const).map((kind) => {
            const Icon = kind === "rect" ? RectangleHorizontal : Circle;
            return (
              <button
                key={kind}
                type="button"
                aria-label={"Transformar em " + shapeNames[kind].toLowerCase()}
                aria-pressed={shape.kind === kind}
                onClick={() => update({ kind })}
              >
                <Icon size={18} />
                {shapeNames[kind]}
              </button>
            );
          })}
        </div>
      )}
      {shape.kind === "text" && (
        <input
          className="bs-text"
          autoFocus
          aria-label="Texto da forma"
          maxLength={1200}
          value={shape.text ?? ""}
          onChange={(e) => update({ text: e.target.value })}
        />
      )}
      {shape.kind !== "text" && (
        <div className="bs-paint">
          {geometric ? (
            <button
              type="button"
              className="bs-link"
              aria-label="Conectar forma"
              onClick={(e) => startLink(e.detail === 0)}
            >
              <MoveUpRight size={16} />
              Conectar
            </button>
          ) : (
            <span>Traço</span>
          )}
          <NoteColors
            label="Cor da forma"
            selected={[shape.color]}
            onPick={(color) => update({ color })}
          />
        </div>
      )}
      <div className="bs-size">
        {(["width", "height"] as const).map((axis) => (
          <Size
            key={axis}
            label={axis === "width" ? "Largura" : "Altura"}
            value={shape[axis]}
            commit={(value) => resize(axis, value)}
          />
        ))}
      </div>
    </div>
  );
}
