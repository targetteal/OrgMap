import type { ReactElement } from "react";
import type { MapStyle } from "../../../packages/contracts/map-style";
import type { PlacedNode } from "../graph-layout";

/** Drawing layers that a map style adds to the circles view. Every color is a
 * Maré token, so styles follow the organization palette. Patterns are scaled
 * by 1/screenScale so their grain stays constant on screen while zooming. */
export const circleLevel = (style: MapStyle, depth: number) =>
  style.fill === "alternate" ? (depth % 2 === 0 ? 1 : 3)
    : style.fill === "flat" ? 2
    : style.fill === "light" ? 1
    : Math.min(5, depth + 1);
/** A level color, washed toward the surface when the style lowers the color strength. */
export const levelFill = (style: MapStyle, level: number) => style.fillStrength >= 1 ? `var(--mare-map-level-${level})`
  : `color-mix(in srgb, var(--mare-map-level-${level}) ${Math.round(style.fillStrength * 100)}%, var(--mare-surface))`;
export const circleFill = (style: MapStyle, depth: number) => levelFill(style, circleLevel(style, depth));
/** Whether the texture covers circles at `depth`. */
export const texturedAt = (style: MapStyle, depth: number) => style.texture !== "none" &&
  (style.textureWhere === "all" || (style.textureWhere === "inner" ? depth > 0 : depth % 2 === 1));
/** Role fill by the tonal level of its circle. `undefined` keeps today's white. */
export function roleFillAtLevel(style: MapStyle, level: number): string | undefined {
  if (style.roleFill === "neutral") return "var(--mare-neutral)";
  if (style.roleFill === "level") return levelFill(style, level);
  if (style.roleFill === "tint") return `color-mix(in srgb, ${levelFill(style, level)} ${Math.round(style.roleTint * 100)}%, var(--mare-surface))`;
  return undefined;
}
/** Role fill, before vacancy and highlight rules. `undefined` keeps today's white. */
export const roleFill = (style: MapStyle, depth: number) => roleFillAtLevel(style, circleLevel(style, Math.max(0, depth - 1)));
/** Role fills that depend on the circle get one pattern per circle level; the others share one. */
const roleFollowsCircle = (style: MapStyle) => style.roleFill === "level" || style.roleFill === "tint";
/** Paint for a role: its fill, or the role texture pattern when roles are textured too. */
export const rolePaint = (style: MapStyle, depth: number, idPrefix: string) =>
  style.texture !== "none" && style.textureRoles === "on" ? `url(#${idPrefix}-role-${roleFollowsCircle(style) ? circleLevel(style, Math.max(0, depth - 1)) : 0})` : roleFill(style, depth);
export const strokeColor = (style: MapStyle) => ({ soft: undefined, ink: "var(--mare-ink)", primary: "var(--mare-primary-ink)", surface: "var(--mare-surface)" })[style.strokeColor];
/** Outline scale for a circle at `depth`: inner circles get thinner as `strokeFall` grows. */
export const depthStroke = (style: MapStyle, depth: number) => style.strokeFall ? 1 - style.strokeFall * .7 * Math.min(depth, 4) / 4 : 1;
export const motionFactor = (style: MapStyle) => style.motion === "quick" ? .6 : style.motion === "calm" ? 1.6 : 1;
export const showsPhotos = (style: MapStyle) => style.people === "photos" || style.people === "ringPhotos";
export const showsChips = (style: MapStyle) => style.people === "photos" || style.people === "initials" || style.people === "ringPhotos";
export const showsRing = (style: MapStyle) => style.people === "ring" || style.people === "ringPhotos";

/** Pattern scale moves in quarter-octave steps instead of every camera frame:
 * the grain stays within ±9% of its screen size and the browser re-rasterizes
 * the patterns a few times per zoom instead of on every frame. */
export const patternScale = (screenScale: number) => 2 ** (Math.round(Math.log2(1 / Math.max(.0001, screenScale)) * 4) / 4);
function TextureMarks({ texture, strength }: { texture: MapStyle["texture"]; strength: number }) {
  return <g opacity={strength}>
    {texture === "dots" && <><circle cx={2.5} cy={2.5} r={1.05} className="sx-texture-ink"/><circle cx={7} cy={7} r={.8} className="sx-texture-ink"/></>}
    {texture === "lines" && <line x1={0} y1={0} x2={0} y2={6} className="sx-texture-line"/>}
    {texture === "grain" && [[2, 3, .7], [8, 1.5, .5], [11, 8, .8], [4.5, 10, .55], [7, 6, .45], [12.5, 12.5, .5], [1, 12, .6]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} className="sx-texture-ink"/>)}
    {texture === "checks" && <path d="M0 0 L8 8 M8 0 L0 8" className="sx-texture-line"/>}
    {texture === "grid" && <path d="M0 0 H8 M0 0 V8" className="sx-texture-line"/>}
    {texture === "waves" && <path d="M0 5 Q3 2 6 5 T12 5" className="sx-texture-line" fill="none"/>}
  </g>;
}
const textureTile = { none: 0, dots: 9, lines: 6, grain: 14, checks: 8, grid: 8, waves: 12 } as const;
/** Textured circles and hatched roles are painted by their own fill: one
 * pattern per tonal level, with the level as background, so a texture adds no
 * element per circle. */
export function PackStyleDefs({ style, screenScale, idPrefix, levels }: { style: MapStyle; screenScale: number; idPrefix: string; levels: number[] }) {
  const k = patternScale(screenScale) * style.textureScale, tile = textureTile[style.texture];
  const roleLevels = style.textureRoles === "on" && tile > 0 ? (roleFollowsCircle(style) ? [...new Set(levels)] : [0]) : [];
  const transform = `scale(${k})` + (style.texture === "lines" ? " rotate(35)" : "");
  if (!tile && style.vacant !== "hatch") return null;
  return <defs>
    {tile > 0 && [...new Set(levels)].map(level => <pattern key={level} id={`${idPrefix}-texture-${level}`} width={tile} height={tile} patternUnits="userSpaceOnUse" patternTransform={transform}>
      <rect width={tile} height={tile} style={{ fill: levelFill(style, level) }}/>
      <TextureMarks texture={style.texture} strength={style.textureStrength}/>
    </pattern>)}
    {roleLevels.map(level => <pattern key={"role" + level} id={`${idPrefix}-role-${level}`} width={tile} height={tile} patternUnits="userSpaceOnUse" patternTransform={transform}>
      <rect width={tile} height={tile} style={{ fill: (level ? roleFillAtLevel(style, level) : roleFillAtLevel(style, 1)) ?? "var(--mare-surface)" }}/>
      <TextureMarks texture={style.texture} strength={style.textureStrength * .7}/>
    </pattern>)}
    {style.vacant === "hatch" && <pattern id={idPrefix + "-hatch"} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform={`scale(${patternScale(screenScale)}) rotate(-45)`}>
      <rect width={7} height={7} className="sx-hatch-bg"/>
      <line x1={0} y1={0} x2={0} y2={7} className="sx-hatch-line"/>
    </pattern>}
  </defs>;
}
/** Paint for a circle at `depth`: the tonal level, or its textured pattern. */
export const circlePaint = (style: MapStyle, depth: number, idPrefix: string) =>
  texturedAt(style, depth) ? `url(#${idPrefix}-texture-${circleLevel(style, depth)})` : circleFill(style, depth);

/** Extra marks inside one circle's group: inner line and role ticks. Wrapped in a group so hover rules for the node circle
 * (`.sx-node > circle`) never apply to them. */
export function PackNodeDecor({ node, style, screenScale, roleCount, itemCount }: {
  node: PlacedNode; style: MapStyle; screenScale: number; roleCount: number; itemCount: number;
}) {
  const px = 1 / Math.max(.0001, screenScale);
  if (node.kind === "ROLE") return null;
  const marks: ReactElement[] = [];
  // A thin light line just inside the edge gives volume without a shadow.
  if (style.rim > 0 && node.r * screenScale > 10) marks.push(<circle key="rim" cx={node.x} cy={node.y} r={node.r - 1.6 * px} className="sx-rim" style={{ strokeWidth: 2.2, opacity: style.rim * .8 }}/>);
  if (style.border === "segments" && itemCount > 1 && node.r * screenScale > 14) {
    // One arc per item inside, separated by small gaps.
    const gap = Math.min(.3, 5 * px / node.r), slice = 2 * Math.PI / itemCount;
    let d = "";
    for (let i = 0; i < itemCount; i++) {
      const a0 = -Math.PI / 2 + i * slice + gap / 2, a1 = a0 + slice - gap, p = (a: number) => `${node.x + node.r * Math.cos(a)},${node.y + node.r * Math.sin(a)}`;
      d += `M${p(a0)}A${node.r},${node.r} 0 ${slice - gap > Math.PI ? 1 : 0} 1 ${p(a1)}`;
    }
    marks.push(<path key="segments" d={d} className="sx-segments" style={{ strokeWidth: 1.6 * style.borderWeight * depthStroke(style, node.depth) }}/>);
  }
  if (style.border === "double" && node.r * screenScale > 14) marks.push(<circle key="inner" cx={node.x} cy={node.y} r={node.r - 3.5 * px} className="sx-inner-line" style={{ strokeWidth: style.borderWeight * .9 }}/>);
  if (style.border === "ticks" && roleCount > 0 && node.r * screenScale > 18) {
    // All ticks of a circle in one path: one element per circle, not per role.
    const length = Math.min(7 * px, node.r * .08);
    let d = "";
    for (let i = 0; i < roleCount; i++) {
      const angle = -Math.PI / 2 + (i + .5) * 2 * Math.PI / roleCount, cos = Math.cos(angle), sin = Math.sin(angle);
      d += `M${node.x + cos * node.r},${node.y + sin * node.r}L${node.x + cos * (node.r - length)},${node.y + sin * (node.r - length)}`;
    }
    marks.push(<path key="ticks" d={d} className="sx-tick" style={{ strokeWidth: 1.6 * style.borderWeight }}/>);
  }
  return marks.length ? <g className="sx-decor" pointerEvents="none" aria-hidden="true">{marks}</g> : null;
}

// Coral is reserved for the selected entity, so rings never use it.
/** One arc per person who fills the role, separated by gaps, so the count
 * reads without color; adjacent arcs alternate two tones. Who each arc is
 * appears in the role tooltip. */
export function PeopleRing({ node, count, screenScale, opacity }: { node: PlacedNode; count: number; screenScale: number; opacity: number }) {
  if (!count || node.r * screenScale < 6) return null;
  const width = Math.min(3, Math.max(1.75, node.r * screenScale * .045)), r = node.r - width / 2 / screenScale;
  const gap = count > 1 ? Math.min(.35, 6 / Math.max(1, r * screenScale)) : 0;
  const slice = 2 * Math.PI / count;
  if (count === 1) return <circle cx={node.x} cy={node.y} r={r} className="sx-people-ring sx-ring-a" pointerEvents="none" aria-hidden="true" opacity={opacity} style={{ strokeWidth: width }}/>;
  // Two paths per role, one per tone, whatever the number of people.
  const arcs = ["", ""];
  for (let i = 0; i < count; i++) {
    const a0 = -Math.PI / 2 + i * slice + gap / 2, a1 = a0 + slice - gap;
    const p = (a: number) => `${node.x + r * Math.cos(a)},${node.y + r * Math.sin(a)}`;
    arcs[i % 2] += `M${p(a0)}A${r},${r} 0 ${slice - gap > Math.PI ? 1 : 0} 1 ${p(a1)}`;
  }
  return <g className="sx-people-ring" pointerEvents="none" aria-hidden="true" opacity={opacity}>
    <path d={arcs[0]} className="sx-ring-a" style={{ strokeWidth: width }}/>
    {arcs[1] && <path d={arcs[1]} className="sx-ring-b" style={{ strokeWidth: width }}/>}
  </g>;
}

/** The legend lists only what the current style makes visible. */
export function MapStyleLegend({ style, circle, role, roles = role, people }: { style: MapStyle; circle: string; role: string; roles?: string; people: boolean }) {
  const rows: { key: string; swatch: ReactElement; label: string }[] = [
    { key: "circle", label: circle, swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={8} style={{ fill: circleFill(style, 1) }} className="sx-legend-stroke"/></svg> },
    { key: "role", label: style.roleSize === "people" ? role + ": maior com mais pessoas" : role, swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={7} className="sx-legend-role" style={{ fill: roleFill(style, 2) }}/></svg> },
  ];
  if (style.vacant !== "plain") rows.push({ key: "vacant", label: role + " sem ninguém", swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={7} className={"sx-legend-role sx-vacant-" + style.vacant}/>{style.vacant === "hatch" && <path d="M5 13 L13 5 M7 15 L15 7" className="sx-hatch-line"/>}</svg> });
  if (style.border === "segments") rows.push({ key: "segments", label: "Cada pedaço da linha é um item de dentro", swatch: <svg viewBox="0 0 20 20"><path d="M10 2 A8 8 0 0 1 17 13 M15.5 15.5 A8 8 0 0 1 4.5 15.5 M3 13 A8 8 0 0 1 8.5 2.2" className="sx-segments" fill="none"/></svg> });
  if (style.count === "badge") rows.push({ key: "count", label: `Número de ${roles.toLocaleLowerCase("pt-BR")} no círculo`, swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={7} className="sx-count-badge-bg"/><text x={10} y={10.5} textAnchor="middle" dominantBaseline="central" className="sx-count-badge-text" style={{ fontSize: 8 }}>3</text></svg> });
  if (style.border === "ticks") rows.push({ key: "ticks", label: `Cada tracinho é um ${role.toLocaleLowerCase("pt-BR")}`, swatch: <svg viewBox="0 0 20 20"><circle cx={10} cy={10} r={8} className="sx-legend-stroke" fill="none"/><path d="M10 2 V5 M17 14 L14.5 12.5 M3 14 L5.5 12.5" className="sx-tick"/></svg> });
  if (people && showsRing(style)) rows.push({ key: "ring", label: "Cada trecho do anel é uma pessoa", swatch: <svg viewBox="0 0 20 20"><path d="M11.5 2.2 A8 8 0 0 1 16.4 14.8" className="sx-legend-ring sx-ring-a"/><path d="M14.2 16.8 A8 8 0 0 1 3.6 14.8" className="sx-legend-ring sx-ring-b"/><path d="M2.4 12 A8 8 0 0 1 8.5 2.2" className="sx-legend-ring sx-ring-a"/></svg> });
  return <aside className="sx-style-legend" aria-label="Legenda do mapa">
    <strong>Legenda</strong>
    <ul>{rows.map(row => <li key={row.key}>{row.swatch}<span>{row.label}</span></li>)}</ul>
  </aside>;
}
