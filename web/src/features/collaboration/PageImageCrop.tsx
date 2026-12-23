import { Check, RotateCcw, X } from "lucide-react";
import { useRef, useState } from "react";
import {
  fullImage,
  type ImageCrop,
} from "../../../../packages/contracts/page-image";

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b));
export function changeCrop(
  [x, y, w, h]: ImageCrop,
  handle: string,
  dx: number,
  dy: number,
): ImageCrop {
  const right = x + w,
    bottom = y + h;
  if (handle === "move")
    return [clamp(x + dx, 0, 100 - w), clamp(y + dy, 0, 100 - h), w, h];
  const left = handle.includes("w") ? clamp(x + dx, 0, right - 5) : x;
  const top = handle.includes("n") ? clamp(y + dy, 0, bottom - 5) : y;
  return [
    left,
    top,
    (handle.includes("e") ? clamp(right + dx, left + 5, 100) : right) - left,
    (handle.includes("s") ? clamp(bottom + dy, top + 5, 100) : bottom) - top,
  ];
}
const corners: Record<string, string> = {
  nw: "Ajustar canto superior esquerdo",
  ne: "Ajustar canto superior direito",
  sw: "Ajustar canto inferior esquerdo",
  se: "Ajustar canto inferior direito",
};
export function ImageCropControl({
  src,
  alt,
  ratio,
  original,
  cancel,
  save,
}: {
  src: string;
  alt: string;
  ratio: number;
  original: ImageCrop;
  cancel: () => void;
  save: (value: ImageCrop) => void;
}) {
  const [crop, update] = useState(original);
  const [x, y, w, h] = crop;
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    value: ImageCrop;
    handle: string;
  } | null>(null);
  const confirm = () =>
    save(crop.map((n) => Math.round(n * 1000) / 1000) as ImageCrop);
  return (
    <div
      className="pim-crop"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        } else if (
          e.key === "Enter" &&
          (e.target as HTMLElement).dataset.handle
        ) {
          e.preventDefault();
          confirm();
        } else if (e.key.startsWith("Arrow")) {
          const handle = (e.target as HTMLElement).dataset.handle;
          if (!handle) return;
          e.preventDefault();
          const n = e.shiftKey ? 5 : 1;
          update(
            changeCrop(
              crop,
              handle,
              e.key === "ArrowLeft" ? -n : e.key === "ArrowRight" ? n : 0,
              e.key === "ArrowUp" ? -n : e.key === "ArrowDown" ? n : 0,
            ),
          );
        }
      }}
    >
      <div
        ref={box}
        className="pim-crop-area"
        style={{ aspectRatio: String(ratio) }}
        onPointerDown={(e) => {
          const handle = (e.target as HTMLElement).closest<HTMLElement>(
            "[data-handle]",
          )?.dataset.handle;
          if (e.button !== 0 || !handle) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, value: crop, handle };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          update(
            changeCrop(
              d.value,
              d.handle,
              Math.round((1000 * (e.clientX - d.x)) / rect.width) / 10,
              Math.round((1000 * (e.clientY - d.y)) / rect.height) / 10,
            ),
          );
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <img src={src} alt={alt} draggable={false} />
        <div
          className="pim-crop-rect"
          style={{
            left: x + "%",
            top: y + "%",
            width: w + "%",
            height: h + "%",
          }}
        >
          <button
            autoFocus
            type="button"
            data-handle="move"
            aria-label="Mover recorte com as setas"
          />
          {Object.entries(corners).map(([handle, label]) => (
            <button
              type="button"
              key={handle}
              data-handle={handle}
              aria-label={label}
            />
          ))}
        </div>
      </div>
      <div className="pim-crop-bar">
        <button
          type="button"
          title="Restaurar imagem inteira"
          aria-label="Restaurar imagem inteira"
          onClick={() => update([...fullImage])}
        >
          <RotateCcw />
        </button>
        <button type="button" aria-label="Cancelar recorte" onClick={cancel}>
          <X />
        </button>
        <button type="button" aria-label="Aplicar recorte" onClick={confirm}>
          <Check />
          Aplicar
        </button>
      </div>
    </div>
  );
}
