import { useRef, useState } from "react";
import { LocateFixed, MapPin, Minus, Plus } from "lucide-react";
import { validLocation } from "../../../../packages/contracts/collection-location";
import type { Row } from "./CollectionData";
import "./collection-map.css";

export function PlaceInput({
  row,
  save,
}: {
  row: Row;
  save: (location?: string) => void;
}) {
  const [text, setText] = useState(row.location ?? "");
  const [invalid, report] = useState(false);
  function accept() {
    const value = text.replace(/\s+/g, "");
    if (!value || validLocation(value)) {
      save(value || undefined);
      report(false);
    } else report(true);
  }
  return (
    <label>
      Localização
      <input
        aria-label="Latitude e longitude"
        aria-invalid={invalid}
        placeholder="Latitude, longitude"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          report(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            accept();
          }
        }}
        onBlur={accept}
      />
      {invalid ? (
        <small role="alert">
          Use latitude de −90 a 90 e longitude de −180 a 180, com ponto decimal.
        </small>
      ) : (
        <small>Exemplo brasileiro · -23.55, -46.63</small>
      )}
    </label>
  );
}
function point(coords: string) {
  const [lat, lon] = coords.split(",").map(Number);
  return { x: (lon + 180) / 360, y: (90 - lat) / 180 };
}
const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));
export function CollectionMap({
  rows,
  edit,
  locate,
}: {
  rows: Row[];
  edit: (id: string) => void;
  locate: (id: string, coords: string) => void;
}) {
  const located = rows.filter((r) => r.location);
  const [placing, pick] = useState("");
  const [zoom, scale] = useState(1);
  const [center, pan] = useState({ x: 0.5, y: 0.5 });
  const drag = useRef<
    { x: number; y: number; origin: typeof center } | undefined
  >(undefined);
  const pos = {
    x: clamp(center.x, 0.5 / zoom, 1 - 0.5 / zoom),
    y: clamp(center.y, 0.5 / zoom, 1 - 0.5 / zoom),
  };
  const current = rows.find((r) => r.id === placing);
  return (
    <div className="cm-map">
      <div className="cm-bar">
        <select
          aria-label="Marcar item no mapa"
          value={current?.id ?? ""}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Posicionar item…</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name || "Item sem nome"}
            </option>
          ))}
        </select>
        <small role="status">
          {current
            ? "Clique no mapa para posicionar o item."
            : located.length + " de " + rows.length + " localizados"}
        </small>
        <button
          aria-label="Reduzir mapa"
          disabled={zoom === 1}
          onClick={() => scale(zoom / 2)}
        >
          <Minus size={15} />
        </button>
        <button
          aria-label="Centralizar mapa"
          onClick={() => {
            scale(1);
            pan({ x: 0.5, y: 0.5 });
          }}
        >
          <LocateFixed size={15} />
        </button>
        <button
          aria-label="Ampliar mapa"
          disabled={zoom >= 32}
          onClick={() => scale(zoom * 2)}
        >
          <Plus size={15} />
        </button>
      </div>
      <div
        className="cm-atlas"
        data-placing={!!current}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          const box = e.currentTarget.getBoundingClientRect();
          if (current) {
            const lon = clamp(
              (pos.x +
                (e.clientX - box.left - box.width / 2) / box.width / zoom) *
                360 -
                180,
              -180,
              180,
            );
            const lat = clamp(
              90 -
                (pos.y +
                  (e.clientY - box.top - box.height / 2) / box.height / zoom) *
                  180,
              -90,
              90,
            );
            locate(current.id, lat.toFixed(5) + "," + lon.toFixed(5));
            pick("");
            return;
          }
          if (zoom > 1) {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, origin: pos };
          }
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (!start) return;
          pan({
            x:
              start.origin.x +
              (start.x - e.clientX) / e.currentTarget.clientWidth / zoom,
            y:
              start.origin.y +
              (start.y - e.clientY) / e.currentTarget.clientHeight / zoom,
          });
        }}
        onLostPointerCapture={() => {
          drag.current = undefined;
        }}
      >
        <div
          className="cm-world"
          style={{
            width: zoom * 100 + "%",
            height: zoom * 100 + "%",
            left: (0.5 - pos.x * zoom) * 100 + "%",
            top: (0.5 - pos.y * zoom) * 100 + "%",
          }}
        />
        {located.map((r, i) => {
          const p = point(r.location!),
            left = (0.5 + (p.x - pos.x) * zoom) * 100,
            top = (0.5 + (p.y - pos.y) * zoom) * 100;
          if (left < 0 || left > 100 || top < 0 || top > 100) return null;
          return (
            <button
              className="cm-pin"
              key={r.id}
              title={r.name}
              aria-label={"Abrir " + r.name}
              style={{ left: left + "%", top: top + "%" }}
              onClick={() => edit(r.id)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="cm-index">
        {[...located, ...rows.filter((r) => !r.location)].map((r, i) => (
          <button key={r.id} onClick={() => edit(r.id)}>
            {r.location ? <b>{i + 1}</b> : <MapPin size={14} />}
            {r.name || "Item sem nome"}
            <small>{r.location?.replace(",", ", ") ?? "Sem localização"}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
