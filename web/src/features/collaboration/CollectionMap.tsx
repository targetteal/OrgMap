import { LayoutChoice } from "./LayoutChoice";
import { useLayoutEffect, useRef, useState } from "react";
import { LocateFixed, MapPin, Minus, Plus, Scan } from "lucide-react";
import { validLocation } from "../../../../packages/contracts/collection-location";
import type { Row } from "./CollectionData";
import "./collection-map.css";

export function PlaceInput({
  row,
  save,
  label,
}: {
  row: Pick<Row, "location">;
  save: (location?: string) => void;
  label?: string;
}) {
  const [draft, setText] = useState<string>();
  const text = draft ?? row.location ?? "";
  const [invalid, report] = useState(false);
  function accept() {
    const value = text.replace(/\s+/g, "");
    if (!value || validLocation(value)) {
      save(value || undefined);
      setText(undefined);
      report(false);
    } else report(true);
  }
  return (
    <label>
      {!label && "Localização"}
      <input
        aria-label={label ?? "Latitude e longitude"}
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
            e.stopPropagation();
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
        !label && <small>Exemplo brasileiro · -23.55, -46.63</small>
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
  const [camera, setCamera] = useState<{
    x: number;
    y: number;
    zoom: number;
  }>();
  const [highlight, highlightRow] = useState("");
  const points = located.map((row) => point(row.location!));
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const left = Math.min(...xs),
    right = Math.max(...xs);
  const top = Math.min(...ys),
    bottom = Math.max(...ys);
  const fitted = points.length
    ? {
        x: (left + right) / 2,
        y: (top + bottom) / 2,
        zoom: Math.min(16, 0.76 / Math.max(right - left, bottom - top)),
      }
    : { x: 0.5, y: 0.5, zoom: 1 };
  const center = camera ?? { ...fitted, zoom: Math.max(1, fitted.zoom) };
  const zoom = center.zoom;
  function scale(value: number) {
    select(undefined);
    setCamera({ ...pos, zoom: clamp(value, 1, 32) });
  }
  const drag = useRef<
    { x: number; y: number; origin: { x: number; y: number } } | undefined
  >(undefined);
  const pos = {
    x: clamp(center.x, 0.5 / zoom, 1 - 0.5 / zoom),
    y: clamp(center.y, 0.5 / zoom, 1 - 0.5 / zoom),
  };
  const current = rows.find((r) => r.id === placing);
  const atlas = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  const [selection, select] = useState<string>();
  useLayoutEffect(() => {
    const el = atlas.current;
    if (!el) return;
    const measure = () => resize(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Group by actual screen distance. Recompute on zoom, pan and split-view resize.
  const screen = (ratio: number, size: number) =>
    clamp(ratio * size, 16, size - 16);
  const pins: { x: number; y: number; rows: Row[]; index: number }[] = [];
  located.forEach((row, index) => {
    const p = point(row.location!);
    const x = 0.5 + (p.x - pos.x) * zoom,
      y = 0.5 + (p.y - pos.y) * zoom;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const pin =
      width &&
      pins.find(
        (other) =>
          Math.hypot(
            screen(x, width) - screen(other.x, width),
            screen(y, width / 2) - screen(other.y, width / 2),
          ) < 32,
      );
    if (pin) pin.rows.push(row);
    else pins.push({ x, y, rows: [row], index });
  });
  const cluster = pins.find(
    (pin) => pin.rows.length > 1 && pin.rows[0].id === selection,
  );
  const indexRows = [...located, ...rows.filter((r) => !r.location)];
  return (
    <div className="cm-map">
      <div className="cm-bar">
        <LayoutChoice
          label="Marcar item no mapa"
          selected={current?.id ?? ""}
          onChange={(id) => {
            select(undefined);
            pick(id);
          }}
          options={[
            ["", "Posicionar item…"],
            ...rows.map((row): [string, string] => [
              row.id,
              row.name || "Item sem nome",
            ]),
          ]}
        />
        <small role="status">
          {current
            ? "Clique no mapa para posicionar o item."
            : located.length + " de " + rows.length + " localizados"}
        </small>
        <button
          aria-label="Enquadrar locais"
          title="Enquadrar locais"
          disabled={!located.length}
          onClick={() => {
            setCamera(undefined);
            select(undefined);
          }}
        >
          <Scan size={15} />
        </button>
        <button
          aria-label="Reduzir mapa"
          title="Reduzir mapa"
          disabled={zoom === 1}
          onClick={() => scale(zoom / 2)}
        >
          <Minus size={15} />
        </button>
        <button
          aria-label="Centralizar mapa"
          title="Ver mapa inteiro"
          onClick={() => {
            select(undefined);
            setCamera({ x: 0.5, y: 0.5, zoom: 1 });
          }}
        >
          <LocateFixed size={15} />
        </button>
        <button
          aria-label="Ampliar mapa"
          title="Ampliar mapa"
          disabled={zoom >= 32}
          onClick={() => scale(zoom * 2)}
        >
          <Plus size={15} />
        </button>
      </div>
      <div
        ref={atlas}
        className="cm-atlas"
        data-placing={!!current}
        data-zoomed={zoom > 1}
        onPointerDown={(e) => {
          if (
            !e.isPrimary ||
            e.button !== 0 ||
            (e.target as HTMLElement).closest("button")
          )
            return;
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
          setCamera({
            zoom,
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
        {pins.map(({ x, y, rows: items, index }) => {
          const r = items[0],
            grouped = items.length > 1;
          const caption = grouped
            ? "Ver " +
              items.length +
              " itens próximos · " +
              (r.name || "Item sem nome")
            : "Abrir " + (r.name || "Item sem nome");
          return (
            <button
              type="button"
              className="cm-pin"
              key={r.id}
              title={caption}
              data-highlight={items.some((item) => item.id === highlight)}
              onMouseEnter={() => highlightRow(r.id)}
              onMouseLeave={() => highlightRow("")}
              onFocus={() => highlightRow(r.id)}
              onBlur={() => highlightRow("")}
              aria-label={caption}
              aria-pressed={grouped ? cluster?.rows === items : undefined}
              style={{
                left: "clamp(16px," + x * 100 + "%,100% - 16px)",
                top: "clamp(16px," + y * 100 + "%,100% - 16px)",
              }}
              onClick={() =>
                grouped
                  ? select(cluster?.rows === items ? undefined : r.id)
                  : edit(r.id)
              }
            >
              {grouped ? "×" + items.length : index + 1}
            </button>
          );
        })}
      </div>
      {cluster && (
        <div className="cm-selection">
          <strong>{cluster.rows.length} itens próximos</strong>
          <button type="button" onClick={() => select(undefined)}>
            Mostrar todos
          </button>
        </div>
      )}
      <div className="cm-index" role="group" aria-label="Itens do mapa">
        {indexRows.map((r, i) =>
          !cluster || cluster.rows.includes(r) ? (
            <button
              type="button"
              key={r.id}
              onClick={() => edit(r.id)}
              data-highlight={highlight === r.id}
              onMouseEnter={() => highlightRow(r.id)}
              onMouseLeave={() => highlightRow("")}
              onFocus={() => highlightRow(r.id)}
              onBlur={() => highlightRow("")}
            >
              {r.location ? <b>{i + 1}</b> : <MapPin size={14} />}
              <span>{r.name || "Item sem nome"}</span>
              <small>
                {r.location?.replace(",", ", ") ?? "Sem localização"}
              </small>
            </button>
          ) : null,
        )}
      </div>
    </div>
  );
}
