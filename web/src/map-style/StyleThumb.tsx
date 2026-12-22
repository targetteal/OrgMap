import { useId } from "react";
import type { MapStyle } from "../../../packages/contracts/map-style";
import { circleFill, levelFill, roleFill, roleFillAtLevel, showsChips, showsRing, strokeColor, texturedAt } from "./pack-decor";

/** A miniature of the map in a style: an outer circle, an inner circle and two
 * roles (one without people). Drawn from the same rules as the map, so every
 * option shows what it changes. */
export function StyleThumb({ style, size = 48, focus }: { style: MapStyle; size?: number; focus?: keyof MapStyle }) {
  // An option miniature magnifies what the option changes.
  const textureEverywhere = focus === "texture";
  const id = useId().replace(/:/g, "");
  const line = style.border === "none" || style.border === "segments" ? "transparent" : strokeColor(style) ?? "var(--mare-map-stroke)";
  const mark = strokeColor(style) ?? "var(--mare-map-stroke)";
  const width = Math.max(.8, style.borderWeight) * (focus === "border" || focus === "strokeColor" ? 1.8 : 1);
  const inner = Math.max(.6, width * (1 - style.strokeFall * .35));
  const role = roleFill(style, 2) ?? "var(--mare-surface)";
  if (focus === "roleFill" || focus === "vacant" || focus === "people" || focus === "roleSize") return <RoleCloseup style={style} focus={focus} size={size}/>;
  const background = { plain: "var(--mare-neutral)", dots: "var(--mare-neutral)", grid: "var(--mare-neutral)", paper: "color-mix(in srgb,#f3ead8 55%,var(--mare-surface))", white: "var(--mare-surface)" }[style.background];
  return <svg className="sx-style-thumb" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
    <defs>
      <clipPath id={id + "o"}><circle cx={24} cy={24} r={21}/></clipPath>
      <clipPath id={id + "i"}><circle cx={19} cy={28} r={10}/></clipPath>
    </defs>
    <rect width={48} height={48} rx={8} style={{ fill: background }}/>
    {style.background === "dots" && [6, 18, 30, 42].flatMap(x => [6, 42].map(y => <circle key={x + "-" + y} cx={x} cy={y} r={.8} style={{ fill: "var(--mare-map-stroke)" }} opacity={.5}/>))}
    {style.background === "grid" && <path d="M0 8H48M0 40H48M8 0V48M40 0V48" style={{ stroke: "var(--mare-map-stroke)", strokeWidth: .5 }} opacity={.35}/>}
    <circle cx={24} cy={24} r={21} style={{ fill: circleFill(style, 0), stroke: line, strokeWidth: width }}/>
    {(texturedAt(style, 0) || textureEverywhere) && <g clipPath={`url(#${id}o)`}><Texture texture={style.texture} strength={textureEverywhere ? 1 : style.textureStrength} zoom={textureEverywhere ? 2 : 1}/></g>}
    {style.border === "double" && <circle cx={24} cy={24} r={18.6} fill="none" style={{ stroke: line, strokeWidth: width * .8 }}/>}
    {style.border === "ticks" && [0, 1, 2, 3].map(i => { const a = -Math.PI / 2 + (i + .5) * Math.PI / 2; return <line key={i} x1={24 + 21 * Math.cos(a)} y1={24 + 21 * Math.sin(a)} x2={24 + 17.5 * Math.cos(a)} y2={24 + 17.5 * Math.sin(a)} style={{ stroke: mark, strokeWidth: 1.6 * width }}/>; })}
    {style.border === "segments" && <path d="M26 3.1 A21 21 0 0 1 44.6 28 M42.2 33.5 A21 21 0 0 1 9.5 39 M6.4 35 A21 21 0 0 1 21 3.2" fill="none" style={{ stroke: mark, strokeWidth: 1.5 * width, strokeLinecap: "round" }}/>}
    {style.rim > 0 && <circle cx={24} cy={24} r={19.8} fill="none" style={{ stroke: "var(--mare-surface)", strokeWidth: 1.6 }} opacity={style.rim * .8}/>}
    <circle cx={19} cy={28} r={10} style={{ fill: circleFill(style, 1), stroke: line, strokeWidth: inner }}/>
    {texturedAt(style, 1) && !textureEverywhere && <g clipPath={`url(#${id}i)`}><Texture texture={style.texture} strength={style.textureStrength}/></g>}
    {style.count === "below" && <rect x={20} y={7.5} width={8} height={2} rx={1} style={{ fill: "var(--mare-muted)" }}/>}
    {style.count === "badge" && <><circle cx={38.8} cy={38.8} r={4} style={{ fill: "var(--mare-surface)", stroke: mark, strokeWidth: .8 }}/><text x={38.8} y={39.2} textAnchor="middle" dominantBaseline="central" style={{ fontSize: 5.5, fontWeight: 700, fill: "var(--mare-ink)" }}>3</text></>}
    <circle cx={16} cy={29} r={4.2} style={{ fill: role, stroke: "var(--mare-map-stroke)", strokeWidth: .8 }}/>
    {showsRing(style) && <circle cx={16} cy={29} r={4.2} fill="none" style={{ stroke: "var(--mare-primary-ink)", strokeWidth: 1.4 }}/>}
    {showsChips(style) && <circle cx={16} cy={31} r={1.5} style={{ fill: style.people === "initials" ? "var(--mare-subtle)" : "var(--mare-primary-ink)", stroke: "var(--mare-map-stroke)", strokeWidth: .4 }}/>}
    <circle cx={23} cy={25} r={3.6} style={{ fill: style.vacant === "tint" ? "var(--mare-warning-bg)" : style.vacant === "hatch" ? "var(--mare-surface)" : role, stroke: style.vacant === "plain" || style.vacant === "dashed" ? "var(--mare-map-stroke)" : "var(--mare-warning)", strokeWidth: .8, strokeDasharray: style.vacant === "dashed" ? "1.6 1.2" : undefined }}/>
    {style.vacant === "hatch" && <path d="M20.8 26.6 L25 22.4 M21.8 28 L26 23.8" style={{ stroke: "var(--mare-warning)", strokeWidth: .7 }}/>}
    {style.faces === "on" && [0, 1, 2].map(i => <circle key={"f" + i} cx={20 + i * 4} cy={41.5} r={1.8} style={{ fill: "var(--mare-subtle)", stroke: "var(--mare-map-stroke)", strokeWidth: .5 }}/>)}
  </svg>;
}

function Texture({ texture, strength, zoom = 1 }: { texture: MapStyle["texture"]; strength: number; zoom?: number }) {
  const ink = { stroke: "var(--mare-map-stroke)", strokeWidth: .7 * zoom, fill: "none" };
  const dots = (step: number, r: number) => Array.from({ length: Math.ceil(48 / step) ** 2 }, (_, i) => <circle key={i} cx={(i % Math.ceil(48 / step)) * step + 2} cy={Math.floor(i / Math.ceil(48 / step)) * step + 2} r={r} style={{ fill: "var(--mare-map-stroke)" }}/>);
  return <g opacity={Math.min(1, .35 + strength * .65)} transform={zoom !== 1 ? `scale(${zoom})` : undefined}>
    {texture === "dots" && dots(5, .6)}
    {texture === "grain" && dots(7, .4)}
    {texture === "lines" && <path d={Array.from({ length: 12 }, (_, i) => `M${i * 5 - 10} 48 L${i * 5 + 10} 0`).join(" ")} style={ink}/>}
    {texture === "checks" && <path d={Array.from({ length: 12 }, (_, i) => `M${i * 5 - 20} 0 L${i * 5 + 28} 48 M${i * 5 - 20} 48 L${i * 5 + 28} 0`).join(" ")} style={ink}/>}
    {texture === "grid" && <path d={Array.from({ length: 10 }, (_, i) => `M0 ${i * 5} H48 M${i * 5} 0 V48`).join(" ")} style={ink}/>}
    {texture === "waves" && <path d={Array.from({ length: 10 }, (_, i) => `M0 ${i * 5} Q3 ${i * 5 - 2} 6 ${i * 5} T12 ${i * 5} T18 ${i * 5} T24 ${i * 5} T30 ${i * 5} T36 ${i * 5} T42 ${i * 5} T48 ${i * 5}`).join(" ")} style={ink}/>}
  </g>;
}

/** Close-up of two roles inside their circle, for options about roles and people. */
function RoleCloseup({ style, focus, size }: { style: MapStyle; focus: keyof MapStyle; size: number }) {
  // A deeper circle tone, so white, tinted and gray roles read apart in a light palette.
  const role = roleFillAtLevel(style, 3) ?? "var(--mare-surface)";
  const vacant = focus === "vacant";
  const big = { cx: 24, cy: 24, r: 15 };
  const vacantFill = style.vacant === "tint" ? "var(--mare-warning-bg)" : style.vacant === "hatch" ? "var(--mare-surface)" : role;
  const vacantStroke = style.vacant === "plain" || style.vacant === "dashed" ? "var(--mare-map-stroke)" : "var(--mare-warning)";
  return <svg className="sx-style-thumb" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
    <rect width={48} height={48} rx={8} style={{ fill: levelFill(style, 3) }}/>
    {focus === "roleSize" ? <>
      <circle cx={17} cy={26} r={style.roleSize === "people" ? 12 : 9} style={{ fill: role, stroke: "var(--mare-map-stroke)", strokeWidth: 1 }}/>
      <circle cx={36} cy={20} r={style.roleSize === "people" ? 6 : 9} style={{ fill: role, stroke: "var(--mare-map-stroke)", strokeWidth: 1 }}/>
    </> : <>
      <circle {...big} style={{ fill: vacant ? vacantFill : role, stroke: vacant ? vacantStroke : "var(--mare-map-stroke)", strokeWidth: 1.2, strokeDasharray: vacant && style.vacant === "dashed" ? "3 2" : undefined }}/>
      {vacant && style.vacant === "hatch" && <path d="M14 28 L28 14 M15 33 L33 15 M20 34 L34 20" style={{ stroke: "var(--mare-warning)", strokeWidth: 1.1 }}/>}
      {focus === "people" && showsRing(style) && <><path d="M24 9 A15 15 0 0 1 37 31.5" fill="none" style={{ stroke: "var(--mare-primary-ink)", strokeWidth: 2.4 }}/><path d="M34.5 34.6 A15 15 0 0 1 10.5 30.5" fill="none" style={{ stroke: "var(--mare-map-stroke)", strokeWidth: 2.4 }}/></>}
      {focus === "people" && showsChips(style) && [0, 1].map(i => <g key={i}><circle cx={20 + i * 8} cy={30} r={3.6} style={{ fill: style.people === "initials" ? "var(--mare-subtle)" : "var(--mare-primary-ink)", stroke: "var(--mare-surface)", strokeWidth: .8 }}/>{style.people === "initials" && <text x={20 + i * 8} y={30.3} textAnchor="middle" dominantBaseline="central" style={{ fontSize: 3.6, fontWeight: 700, fill: "var(--mare-ink)" }}>{i ? "LR" : "AB"}</text>}</g>)}
      <rect x={16} y={19} width={16} height={2.6} rx={1.3} style={{ fill: "var(--mare-ink)" }} opacity={.75}/>
    </>}
  </svg>;
}
