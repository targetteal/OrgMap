import type { MapStyle } from "../../../packages/contracts/map-style";
import { circleLevel, texturedAt } from "./pack-decor";

/** Legibility floor for map names. Every style is drawn through `guardStyle`,
 * so no combination of fill, texture and weight can push circle names below
 * WCAG AA contrast with the organization palette in use. */
export type MapPalette = { ink: string; stroke: string; levels: string[]; surface?: string };
export type Legibility = { ratio: number; grade: "ótima" | "boa"; adjusted: ("texture" | "weight")[] };

/** Share of a circle's area that each texture paints. */
const coverage: Record<MapStyle["texture"], number> = { none: 0, dots: .068, lines: .183, grain: .04, checks: .26, grid: .26, waves: .14 };
/** Glyphs fall on texture marks; weight the average toward the marks. */
const LOCAL_NOISE = 3;
export const MIN_CONTRAST = 4.5;
const minimumFor = (style: MapStyle) => style.nameWeight === "regular" ? 6 : MIN_CONTRAST;

function rgb(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
function luminance([r, g, b]: [number, number, number]) {
  const [R, G, B] = [r, g, b].map(v => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
  return .2126 * R + .7152 * G + .0722 * B;
}
export function contrast(a: [number, number, number], b: [number, number, number]) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + .05) / (y + .05);
}
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] =>
  [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t)) as [number, number, number];

/** Worst contrast of names over the circle fills this style uses at `depths`. */
export function nameContrast(style: MapStyle, palette: MapPalette, depths: number[], strength = style.textureStrength) {
  const ink = rgb(palette.ink), stroke = rgb(palette.stroke), surface = rgb(palette.surface ?? "#ffffff") ?? [255, 255, 255] as [number, number, number];
  if (!ink || !stroke) return Infinity;
  const share = Math.min(1, coverage[style.texture] * LOCAL_NOISE * strength);
  let worst = Infinity;
  for (const depth of new Set(depths.length ? depths : [0])) {
    const level = rgb(palette.levels[circleLevel(style, depth) - 1] ?? "");
    if (!level) continue;
    const fill = mix(surface, level, style.fillStrength);
    worst = Math.min(worst, contrast(ink, texturedAt(style, depth) ? mix(fill, stroke, share) : fill));
  }
  return worst;
}
export function guardStyle(style: MapStyle, palette: MapPalette | null, depths: number[]): { style: MapStyle; legibility: Legibility | null } {
  if (!palette) return { style, legibility: null };
  const adjusted: Legibility["adjusted"] = [];
  let safe = style;
  if (nameContrast(safe, palette, depths, 0) < minimumFor(safe) && safe.nameWeight === "regular") {
    safe = { ...safe, nameWeight: "semibold" };
    adjusted.push("weight");
  }
  if (safe.texture !== "none" && nameContrast(safe, palette, depths) < minimumFor(safe)) {
    let low = 0, high = safe.textureStrength;
    for (let i = 0; i < 12; i++) { const mid = (low + high) / 2; if (nameContrast(safe, palette, depths, mid) >= minimumFor(safe)) low = mid; else high = mid; }
    const strength = Math.floor(low * 20) / 20;
    safe = strength < .1 ? { ...safe, texture: "none" } : { ...safe, textureStrength: strength };
    adjusted.push("texture");
  }
  const ratio = nameContrast(safe, palette, depths);
  return { style: safe, legibility: { ratio, grade: ratio >= 7 ? "ótima" : "boa", adjusted } };
}
/** Reads the Maré tokens of the palette currently applied around `element`. */
export function readMapPalette(element: Element | null): MapPalette | null {
  if (!element || typeof getComputedStyle === "undefined") return null;
  const css = getComputedStyle(element), read = (name: string) => css.getPropertyValue(name).trim();
  const palette = { ink: read("--mare-ink"), stroke: read("--mare-map-stroke"), surface: read("--mare-surface"), levels: [1, 2, 3, 4, 5].map(level => read(`--mare-map-level-${level}`)) };
  if (!rgb(palette.surface)) palette.surface = "#ffffff";
  return rgb(palette.ink) && rgb(palette.stroke) && palette.levels.every(level => rgb(level)) ? palette : null;
}
