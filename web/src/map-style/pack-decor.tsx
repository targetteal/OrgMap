import type { ReactElement } from "react";
import type { MapStyle } from "../../../packages/contracts/map-style";
import type { PlacedNode } from "../graph-layout";

/** Drawing layers that a map style adds to the circles view. Every color is a
 * Maré token, so styles follow the organization palette. Patterns are scaled
 * by 1/screenScale so their grain stays constant on screen while zooming. */
export const circleFill = (style: MapStyle, depth: number) => {
  const level = style.fill === "alternate" ? (depth % 2 === 0 ? 1 : 3)
    : style.fill === "flat" ? 2
    : style.fill === "light" ? 1
    : Math.min(5, depth + 1);
  return `var(--mare-map-level-${level})`;
};
export const motionFactor = (style: MapStyle) => style.motion === "quick" ? .6 : style.motion === "calm" ? 1.6 : 1;
export const showsPhotos = (style: MapStyle) => style.people === "photos" || style.people === "ringPhotos";
export const showsChips = (style: MapStyle) => style.people === "photos" || style.people === "initials" || style.people === "ringPhotos";
export const showsRing = (style: MapStyle) => style.people === "ring" || style.people === "ringPhotos";

export function PackStyleDefs({ style, screenScale, idPrefix }: { style: MapStyle; screenScale: number; idPrefix: string }) {
  const k = 1 / Math.max(.0001, screenScale);
  const transform = `scale(${k})`;
  return <defs>
    {style.texture === "dots" && <pattern id={idPrefix + "-texture"} width={9} height={9} patternUnits="userSpaceOnUse" patternTransform={transform}>
      <circle cx={2.5} cy={2.5} r={1.05} className="sx-texture-ink"/><circle cx={7} cy={7} r={.8} className="sx-texture-ink"/>
    </pattern>}
    {style.texture === "lines" && <pattern id={idPrefix + "-texture"} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform={transform + " rotate(35)"}>
      <line x1={0} y1={0} x2={0} y2={6} className="sx-texture-line"/>
    </pattern>}
    {style.texture === "grain" && <pattern id={idPrefix + "-texture"} width={14} height={14} patternUnits="userSpaceOnUse" patternTransform={transform}>
      {[[2, 3, .7], [8, 1.5, .5], [11, 8, .8], [4.5, 10, .55], [7, 6, .45], [12.5, 12.5, .5], [1, 12, .6]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} className="sx-texture-ink"/>)}
    </pattern>}
    {style.vacant === "hatch" && <pattern id={idPrefix + "-hatch"} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform={transform + " rotate(-45)"}>
      <line x1={0} y1={0} x2={0} y2={7} className="sx-hatch-line"/>
    </pattern>}
  </defs>;
}

/** Extra marks inside one node's group: texture, inner line, role ticks and
 * vacant hatching. Wrapped in a group so hover rules for the node circle
 * (`.sx-node > circle`) never apply to them. */
export function PackNodeDecor({ node, style, screenScale, idPrefix, roleCount, vacant }: {
  node: PlacedNode; style: MapStyle; screenScale: number; idPrefix: string; roleCount: number; vacant: boolean;
}) {
  const px = 1 / Math.max(.0001, screenScale);
  if (node.kind === "ROLE") {
    if (!vacant || style.vacant !== "hatch") return null;
    return <g className="sx-decor" pointerEvents="none" aria-hidden="true"><circle cx={node.x} cy={node.y} r={node.r} fill={`url(#${idPrefix}-hatch)`}/></g>;
  }
  const marks: ReactElement[] = [];
  if (style.texture !== "none") marks.push(<circle key="texture" cx={node.x} cy={node.y} r={node.r} fill={`url(#${idPrefix}-texture)`} opacity={style.textureStrength}/>);
  if (style.border === "double" && node.r * screenScale > 14) marks.push(<circle key="inner" cx={node.x} cy={node.y} r={node.r - 3.5 * px} className="sx-inner-line" style={{ strokeWidth: style.borderWeight * .9 }}/>);
  if (style.border === "ticks" && roleCount > 0 && node.r * screenScale > 18) {
    const length = Math.min(7 * px, node.r * .08);
    for (let i = 0; i < roleCount; i++) {
      const angle = -Math.PI / 2 + (i + .5) * 2 * Math.PI / roleCount, cos = Math.cos(angle), sin = Math.sin(angle);
      marks.push(<line key={"tick" + i} x1={node.x + cos * node.r} y1={node.y + sin * node.r} x2={node.x + cos * (node.r - length)} y2={node.y + sin * (node.r - length)} className="sx-tick" style={{ strokeWidth: 1.6 * style.borderWeight }}/>);
    }
  }
  return marks.length ? <g className="sx-decor" pointerEvents="none" aria-hidden="true">{marks}</g> : null;
}

// Coral is reserved for the selected entity, so rings never use it.
const ringTones = ["--mare-primary", "--mare-map-stroke", "--mare-primary-hover", "--mare-muted", "--mare-info"];
const tone = (id: string) => {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `var(${ringTones[hash % ringTones.length]})`;
};
/** One arc per person who fills the role, around its edge. */
export function PeopleRing({ node, memberIds, screenScale, opacity }: { node: PlacedNode; memberIds: string[]; screenScale: number; opacity: number }) {
  if (!memberIds.length || node.r * screenScale < 6) return null;
  const width = Math.min(3, Math.max(1.75, node.r * screenScale * .045)), r = node.r - width / 2 / screenScale;
  const gap = memberIds.length > 1 ? Math.min(.18, 4 / Math.max(1, r * screenScale)) : 0;
  const slice = 2 * Math.PI / memberIds.length;
  return <g className="sx-people-ring" pointerEvents="none" aria-hidden="true" opacity={opacity}>{memberIds.map((id, i) => {
    if (memberIds.length === 1) return <circle key={id} cx={node.x} cy={node.y} r={r} style={{ stroke: tone(id), strokeWidth: width }}/>;
    const a0 = -Math.PI / 2 + i * slice + gap / 2, a1 = a0 + slice - gap;
    const p = (a: number) => `${node.x + r * Math.cos(a)},${node.y + r * Math.sin(a)}`;
    return <path key={id} d={`M${p(a0)} A${r},${r} 0 ${slice - gap > Math.PI ? 1 : 0} 1 ${p(a1)}`} style={{ stroke: tone(id), strokeWidth: width }}/>;
  })}</g>;
}

/** The legend lists only what the current style makes visible. */
export function MapStyleLegend({ style, circle, role, people }: { style: MapStyle; circle: string; role: string; people: boolean }) {
  const rows: { key: string; swatch: ReactElement; label: string }[] = [
    { key: "circle", label: circle, swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={8} style={{ fill: circleFill(style, 1) }} className="sx-legend-stroke"/></svg> },
    { key: "role", label: role, swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={7} className="sx-legend-role"/></svg> },
  ];
  if (style.vacant !== "plain") rows.push({ key: "vacant", label: role + " sem ninguém", swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={7} className={"sx-legend-role sx-vacant-" + style.vacant}/>{style.vacant === "hatch" && <path d="M5 13 L13 5 M7 15 L15 7" className="sx-hatch-line"/>}</svg> });
  if (style.border === "ticks") rows.push({ key: "ticks", label: `Cada tracinho é um ${role.toLocaleLowerCase("pt-BR")}`, swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={8} className="sx-legend-stroke" fill="none"/><path d="M10 2 V5 M17 14 L14.5 12.5 M3 14 L5.5 12.5" className="sx-tick"/></svg> });
  if (people && showsRing(style)) rows.push({ key: "ring", label: "Cada cor do anel é uma pessoa", swatch: <svg viewBox="0 0 20 20"><path d="M10 2 A8 8 0 0 1 17 14" className="sx-legend-ring" style={{ stroke: "var(--mare-primary)" }}/><path d="M16 15.5 A8 8 0 0 1 3 13" className="sx-legend-ring" style={{ stroke: "var(--mare-map-stroke)" }}/></svg> });
  return <aside className="sx-style-legend" aria-label="Legenda do mapa">
    <strong>Legenda</strong>
    <ul>{rows.map(row => <li key={row.key}>{row.swatch}<span>{row.label}</span></li>)}</ul>
  </aside>;
}
