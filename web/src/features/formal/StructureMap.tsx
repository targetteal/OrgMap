import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Focus, Minus, Plus } from "lucide-react";
import type { OrganogramData, Unit, Seat } from "./shared";

export type MapNode = {
  id: string;
  parentId: string | null;
  title: string;
  abbreviation?: string;
  type: string;
  subtitle?: string | null;
  staff?: boolean;
  occupied?: number;
  vacant?: number;
  goals?: number;
  hidden?: number;
  kind?: "position";
  draft?: boolean;
  reportsTo?: string | null;
};

const width = 248;
const gap = 28;

function columns(nodes: MapNode[], detail: string) {
  const children = new Map<string | null, MapNode[]>();
  const ids = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    const parent =
      node.parentId && ids.has(node.parentId) ? node.parentId : null;
    const group = children.get(parent) ?? [];
    group.push(node);
    children.set(parent, group);
  }
  const height = detail === "detail" ? 112 : 80;
  const boxes: {
    node: MapNode;
    x: number;
    y: number;
    w: number;
    root?: boolean;
  }[] = [];
  const edges: { path: string; staff?: boolean }[] = [];
  let left = 24;
  let bottom = 168;
  const roots = [...(children.get(null) ?? [])].sort(
    (a, b) =>
      (children.get(b.id)?.length ?? 0) - (children.get(a.id)?.length ?? 0),
  );
  for (const root of roots) {
    const next = children.get(root.id) ?? [];
    const staff = next.filter((node) => node.staff);
    const peers = next.filter((node) => !node.staff);
    const span = Math.max(
      width,
      peers.length * (width + gap) - gap,
      staff.length ? width * 2 + gap : 0,
    );
    const middle = left + span / 2;
    boxes.push({
      node: root,
      x: middle - width / 2,
      y: 28,
      w: width,
      root: true,
    });
    const y = 28 + height + 54 + staff.length * (height + 12);

    function placeBranch(
      node: MapNode,
      x: number,
      top: number,
      indent: number,
    ) {
      const w = width - indent;
      boxes.push({ node, x, y: top, w });
      let nextTop = top + height + 12;
      const offset = Math.min(14, 56 - indent);
      for (const child of children.get(node.id) ?? []) {
        edges.push({
          path: `M${x + 5},${top + height} V${nextTop + 25} H${x + offset}`,
        });
        nextTop = placeBranch(child, x + offset, nextTop, indent + offset);
      }
      bottom = Math.max(bottom, nextTop);
      return nextTop;
    }
    let staffY = 28 + height + 18;
    for (const node of staff) {
      const x = middle + 30;
      edges.push({
        path: `M${middle},${staffY + height / 2} H${x}`,
        staff: true,
      });
      staffY = placeBranch(node, x, staffY, 0);
    }
    const peerTop = Math.max(y, staffY + 28);
    if (next.length)
      edges.push({ path: `M${middle},${28 + height} V${peerTop - 26}` });
    const peerStart = left + (span - peers.length * (width + gap) + gap) / 2;
    peers.forEach((node, index) => {
      const x = peerStart + index * (width + gap);
      edges.push({
        path: `M${middle},${peerTop - 26} H${x + width / 2} V${peerTop}`,
      });
      placeBranch(node, x, peerTop, 0);
    });
    left += span + gap + 18;
  }
  return {
    boxes,
    edges,
    width: left + 8,
    height: bottom + 24,
    cardHeight: height,
  };
}

export function StructureMap({
  nodes,
  selected,
  detail,
  onDetail,
  onChoose,
  onMove,
  focusNode,
  focusBranch = false,
  drawReports = false,
  onAdd,
  empty,
}: {
  nodes: MapNode[];
  selected: string | null;
  detail: string;
  onDetail: (detail: string) => void;
  onMove?: (scope:string,dest:string)=>void;
  onChoose: (id: string, source: HTMLElement) => void;
  focusNode?: string | null;
  focusBranch?: boolean;
  drawReports?: boolean;
  onAdd?: (id: string, source: HTMLElement) => void;
  empty?: ReactNode;
}) {
  const dragging=useRef<string|null>(null);
  const layout = columns(nodes, detail);
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const centered = useRef(false);
  const [camera, setCamera] = useState({ left: 0, top: 0, height: 0 });
  const [magnification, setMagnification] = useState<number | null>(null);
  const [origin, setOrigin] = useState<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const fit = Math.min(focusBranch && size < 460 ? 0.76 : 1, Math.max(0.72, (size - 16) / layout.width));
  const scale = magnification ?? fit;
  const target = layout.boxes.find((box) => box.node.id === focusNode);
  const parent = focusBranch && target?.node.parentId
    ? layout.boxes.find((box) => box.node.id === target.node.parentId) : undefined;
  const tx = target?.x, ty = target?.y, tw = target?.w;
  const parentTop = parent?.y;
  useEffect(() => {
    const view = viewport.current;
    if (!view || !size || tx === undefined || ty === undefined || tw === undefined) return;
    const bottom = (ty + layout.cardHeight) * scale;
    const canShowParent = parentTop !== undefined && (bottom - parentTop * scale) <= view.clientHeight;
    const top = (canShowParent ? parentTop : ty) * scale;
    view.scrollTo({
      left: Math.max(0, (tx + tw / 2) * scale - view.clientWidth / 2),
      top: Math.max(0, (top + bottom - view.clientHeight) / 2),
    });
  }, [focusNode, tx, ty, tw, parentTop, size, scale, layout.cardHeight]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize(entry.contentRect.width);
      setCamera({
        left: element.scrollLeft,
        top: element.scrollTop,
        height: entry.contentRect.height,
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const surface = viewport.current;
    const root = layout.boxes.find((box) => box.root);
    if (focusNode || centered.current || !surface || !root || !size || size > 720) return;
    centered.current = true;
    surface.scrollLeft = Math.max(0, (root.x + root.w / 2) * scale - size / 2);
  }, [layout.boxes, scale, size, focusNode]);
  const zoomTo = (value: number) => {
    const next = Math.max(0.58, Math.min(1.4, value));
    setMagnification(next);
    onDetail(next < 0.7 ? "map" : next < 0.82 ? "names" : "detail");
  };
  return (
    <section className="formal-map-shell" aria-label="Mapa da estrutura">
      <div
        className="formal-map-viewport"
        ref={viewport}
        tabIndex={0}
        aria-label="Mapa navegável. Use as setas para rolar."
        data-panning={!!origin}
        onScroll={(event) =>
          setCamera({
            left: event.currentTarget.scrollLeft,
            top: event.currentTarget.scrollTop,
            height: event.currentTarget.clientHeight,
          })
        }
        onPointerDown={(event) => {
          if (
            event.button ||
            (event.target as Element).closest("button") ||
            event.pointerType === "touch"
          )
            return;
          const element = event.currentTarget;
          element.setPointerCapture(event.pointerId);
          setOrigin({
            x: event.clientX,
            y: event.clientY,
            left: element.scrollLeft,
            top: element.scrollTop,
          });
        }}
        onPointerMove={(event) => {
          if (!origin) return;
          event.currentTarget.scrollLeft =
            origin.left + origin.x - event.clientX;
          event.currentTarget.scrollTop = origin.top + origin.y - event.clientY;
        }}
        onLostPointerCapture={() => setOrigin(null)}
      >
        {nodes.length === 0 && empty}
        {nodes.length > 0 && <div
          className="formal-map-frame"
          style={{ width: layout.width * scale, height: layout.height * scale }}
        >
          <div
            className="formal-map-layout"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${scale})`,
            }}
          >
            <svg
              className="formal-map-edges"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              {layout.edges.map(({ path, staff }, index) => (
                <path
                  key={index}
                  d={path}
                  strokeDasharray={staff ? "4 5" : undefined}
                />
              ))}
              {drawReports && target?.node.reportsTo && (() => {
                const report = layout.boxes.find((box) => box.node.id === target.node.reportsTo);
                if (!report) return null;
                const x = target.x + target.w, y = target.y + layout.cardHeight / 2;
                const end = report.x + report.w, mid = report.y + layout.cardHeight / 2;
                const bend = Math.max(x, end) + 12;
                return <path className="formal-map-report" d={`M${x},${y} H${bend} V${mid} H${end}`} />;
              })()}
            </svg>
            {layout.boxes.map(({ node, x, y, w, root }) => (
              <Fragment key={node.id}>
                <button
                  className="formal-map-node"
                  draggable={!!onMove&&!node.draft&&!node.kind}
                  onDragStart={e=>{dragging.current=node.id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",node.title)}}
                  onDragOver={e=>{if(onMove&&dragging.current&&dragging.current!==node.id){e.preventDefault();e.currentTarget.dataset.receiving="true"}}}
                  onDragLeave={e=>{delete e.currentTarget.dataset.receiving}}
                  onDragEnd={()=>{dragging.current=null;viewport.current?.querySelectorAll("[data-receiving]").forEach(el=>el.removeAttribute("data-receiving"))}}
                  onDrop={e=>{e.preventDefault();delete e.currentTarget.dataset.receiving;if(dragging.current&&dragging.current!==node.id)onMove?.(dragging.current,node.id);dragging.current=null}}
                  data-root={root}
                  data-detail={detail}
                  data-kind={node.kind}
                  data-draft={node.draft}
                  data-report-target={drawReports && node.id === target?.node.reportsTo ? true : undefined}
                  aria-current={node.id === selected}
                  aria-disabled={node.draft || undefined}
                  title={[node.type, node.title].filter(Boolean).join(" · ")}
                  style={{ left: x, top: y, width: w, height: layout.cardHeight }}
                  onClick={(event) => { if (!node.draft) onChoose(node.id, event.currentTarget); }}
                >
                  <small>
                    {node.type}
                    {node.staff && " · Staff"}
                    {node.draft && " · Rascunho"}
                  </small>
                  <strong>
                    {detail === "map" && node.abbreviation
                      ? node.abbreviation
                      : node.title}
                  </strong>
                  {detail === "detail" && node.subtitle && (
                    <span>{node.subtitle}</span>
                  )}
                  {detail !== "names" && node.occupied !== undefined && (
                    <span className="formal-map-counts">
                      {node.occupied} {node.occupied === 1 ? "pessoa" : "pessoas"}
                      {!!node.vacant && (
                        <b>
                          {node.vacant} {node.vacant === 1 ? "vaga" : "vagas"}
                        </b>
                      )}
                      {node.goals !== undefined && <b>{node.goals} objetivos</b>}
                      {!!node.hidden && <b>+{node.hidden} unidades</b>}
                    </span>
                  )}
                </button>
                {onAdd && !node.kind && !node.draft && (
                  <button type="button" className="formal-map-node-add"
                    style={{ left: x + w - 33, top: y + 7 }}
                    title={"Adicionar em " + node.title} aria-label={"Adicionar em " + node.title}
                    onClick={(event) => onAdd(node.id, event.currentTarget)}><Plus size={17} aria-hidden="true" /></button>
                )}
              </Fragment>
            ))}
          </div>
        </div>}
      </div>
      {layout.width * scale > size && (
        <button
          className="formal-map-overview"
          aria-label="Minimapa da estrutura. Centralizar mapa."
          onClick={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const ratio = event.detail
              ? (event.clientX - bounds.left) / bounds.width
              : 0.5;
            viewport.current?.scrollTo({
              left: ratio * layout.width * scale - size / 2,
            });
          }}
        >
          <svg
            width="126"
            height="68"
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {layout.boxes.map(({ node, x, y, w }) => (
              <rect
                key={node.id}
                x={x}
                y={y}
                width={w}
                height={layout.cardHeight}
                rx="7"
                fill={
                  node.id === selected
                    ? "var(--mare-selected)"
                    : "var(--mare-map-level-3)"
                }
              />
            ))}
            <rect
              x={camera.left / scale}
              y={camera.top / scale}
              width={size / scale}
              height={Math.max(
                0,
                Math.min(
                  camera.height / scale,
                  layout.height - camera.top / scale,
                ),
              )}
              fill="none"
              stroke="var(--mare-primary-ink)"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </button>
      )}
      {nodes.length > 0 && <div className="formal-map-zoom" aria-label="Zoom">
        <button
          aria-label="Afastar"
          title="Afastar"
          onClick={() => zoomTo(scale - 0.14)}
        >
          <Minus size={16} />
        </button>
        <span>{Math.round(scale * 100)}%</span>
        <button
          aria-label="Aproximar"
          title="Aproximar"
          onClick={() => zoomTo(scale + 0.14)}
        >
          <Plus size={16} />
        </button>
        <button
          aria-label="Enquadrar"
          title="Enquadrar"
          onClick={() => {
            setMagnification(null);
            onDetail("detail");
            viewport.current?.scrollTo(0, 0);
          }}
        >
          <Focus size={16} />
        </button>
      </div>}
    </section>
  );
}

export function CapacityMap({
  units,
  levels,
  positions,
  rollup,
  goalsFor,
  overlay,
  selected,
  onChoose,
}: {
  units: Unit[];
  levels: OrganogramData["levels"];
  positions: Seat[];
  rollup: (id: string) => Seat[];
  goalsFor: (id: string) => number;
  overlay: string;
  selected: string | null;
  onChoose: (id: string, source: HTMLElement) => void;
}) {
  const ids = new Set(units.map((unit) => unit.id));
  const children = new Map<string | null, Unit[]>();
  for (const unit of units) {
    const parent =
      unit.parentId && ids.has(unit.parentId) ? unit.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), unit]);
  }
  const roots = children.get(null) ?? [];
  const weights = new Map<string, number>();
  function weight(unit: Unit): number {
    const stored = weights.get(unit.id);
    if (stored !== undefined) return stored;
    const result = Math.max(
      1,
      rollup(unit.id).length,
      (children.get(unit.id) ?? []).reduce(
        (sum, child) => sum + weight(child),
        0,
      ),
    );
    weights.set(unit.id, result);
    return result;
  }
  const total = roots.reduce((sum, unit) => sum + weight(unit), 0);
  const slices: { unit: Unit; start: number; length: number }[] = [];
  function slice(list: Unit[], start: number) {
    for (const unit of list) {
      const length = weight(unit);
      slices.push({ unit, start, length });
      slice(children.get(unit.id) ?? [], start);
      start += length;
    }
  }
  slice(roots, 0);
  const visibleLevels = levels.filter((level) =>
    slices.some(({ unit }) => unit.levelId === level.id),
  );
  const visibleSeats = positions;
  const occupied = visibleSeats.filter((seat) => seat.memberId).length;
  const vacancies = visibleSeats.length - occupied;
  return (
    <section className="formal-capacity" aria-label="Capacidade por nível">
      <header className="formal-row">
        <strong>{occupied} {occupied === 1 ? "ocupada" : "ocupadas"}</strong>
        <span>{vacancies} {vacancies === 1 ? "vaga" : "vagas"}</span>
        <span>{slices.length} {slices.length === 1 ? "unidade" : "unidades"}</span>
      </header>
      {visibleLevels.map((level, index) => (
        <div className="formal-capacity-row" key={level.id}>
          <div>
            <small>{index + 1}</small> <strong>{level.name}</strong>
          </div>
          <div className="formal-capacity-band">
            {slices
              .filter(({ unit }) => unit.levelId === level.id)
              .map(({ unit, start, length }) => {
                const seats = rollup(unit.id);
                const filled = seats.filter((seat) => seat.memberId).length;
                const empty = seats.length - filled;
                const goals = goalsFor(unit.id);
                const occupiedLabel = filled + (filled === 1 ? " ocupada" : " ocupadas");
                const vacancyLabel = empty + (empty === 1 ? " vaga" : " vagas");
                const narrow = length / total < 0.09;
                return (
                  <button
                    key={unit.id}
                    aria-current={selected === unit.id}
                    title={`${unit.name} · ${occupiedLabel} · ${vacancyLabel}`}
                    aria-label={unit.name}
                    data-narrow={narrow}
                    style={{
                      left: `${(100 * start) / total}%`,
                      width: `${(100 * length) / total}%`,
                      background: `var(--mare-map-level-${Math.max(1, 5 - index)})`,
                    }}
                    onClick={(event) => onChoose(unit.id, event.currentTarget)}
                  >
                    <strong>{unit.name}</strong>
                    <span>
                      {overlay === "vacant"
                        ? vacancyLabel
                        : overlay === "goals"
                          ? goals + (goals === 1 ? " objetivo" : " objetivos")
                          : occupiedLabel}
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      ))}
      {!!visibleSeats.length && (
        <div className="formal-capacity-row formal-capacity-bottom">
          <strong>Posições</strong>
          <div className="formal-seat-strip">
            {visibleSeats.map((seat) => (
              <i
                key={seat.id}
                data-vacant={!seat.memberId}
                title={seat.label + (seat.memberId ? " · ocupada" : " · vaga")}
              />
            ))}
          </div>
        </div>
      )}
      <footer>Largura proporcional às posições de cada unidade.</footer>
    </section>
  );
}
