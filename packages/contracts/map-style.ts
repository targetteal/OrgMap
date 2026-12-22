/** Appearance of the circles map. The default reproduces the map as it was
 * before styles existed; every unknown or invalid value falls back to it.
 * Keys are only ever added, with today's look as their default, so a style
 * saved by an earlier version keeps drawing the same map. */
export const mapStyleChoices = {
  /** How circle fills change from one nesting level to the next. */
  fill: ["steps", "alternate", "flat", "light"],
  /** Circle outline: plain, double, one tick per role, none, or one segment per item inside. */
  border: ["line", "double", "ticks", "none", "segments"],
  /** Screen-constant pattern drawn inside circles. */
  texture: ["none", "dots", "lines", "grain", "checks", "grid", "waves"],
  /** Roles nobody fills. */
  vacant: ["plain", "dashed", "hatch", "tint"],
  /** Who fills a role. */
  people: ["photos", "initials", "ring", "ringPhotos", "none"],
  /** Names of circles that contain other circles or roles. */
  circleNames: ["arc", "pill"],
  nameWeight: ["regular", "semibold", "bold"],
  legend: ["off", "corner"],
  motion: ["quick", "normal", "calm"],
  /** Outline color: the map line, ink, the accent or white. */
  strokeColor: ["soft", "ink", "primary", "surface"],
  /** Behind the map. */
  background: ["plain", "dots", "grid", "paper", "white"],
  /** Which circles carry the texture. */
  textureWhere: ["all", "inner", "alternate"],
  textureRoles: ["off", "on"],
  /** Role fill: white, a light tint of its circle, light gray, or its circle's own color. */
  roleFill: ["white", "tint", "neutral", "level"],
  /** Every role the same size, or larger with more people. */
  roleSize: ["uniform", "people"],
  /** Photos of the circle's people along its edge. */
  faces: ["off", "on"],
  nameCase: ["normal", "upper"],
  /** Number of roles in a circle: under its name or on a tag at its edge. */
  count: ["none", "below", "badge"],
  /** What the count line includes: roles, roles and circles, or also people. */
  countOf: ["roles", "rolesCircles", "all"],
  /** Large title in the map corner with the open circle's name. */
  header: ["none", "title"],
  /** Items inside an opened circle appear one after another. */
  cascade: ["off", "on"],
} as const;
export const mapStyleRanges = {
  borderWeight: { min: 0.5, max: 2.5, step: 0.25 },
  textureStrength: { min: 0.1, max: 1, step: 0.05 },
  /** 0 = white circles, 1 = the level color. */
  fillStrength: { min: 0, max: 1, step: 0.05 },
  /** How much thinner the outline gets on inner circles. */
  strokeFall: { min: 0, max: 1, step: 0.05 },
  /** Light reflection inside the edge. */
  rim: { min: 0, max: 1, step: 0.05 },
  textureScale: { min: 0.6, max: 2.5, step: 0.1 },
  /** Color in a tinted role. */
  roleTint: { min: 0.1, max: 1, step: 0.05 },
  /** Space between circles, as a multiple of today's. */
  spacing: { min: 0.5, max: 3, step: 0.1 },
  /** Room above a circle's contents for its name, as a multiple of today's. */
  nameSpace: { min: 0.6, max: 1.6, step: 0.05 },
  nameScale: { min: 0.7, max: 1.6, step: 0.05 },
  roleScale: { min: 0.7, max: 1.4, step: 0.05 },
} as const;
type Choices = typeof mapStyleChoices;
type Ranges = typeof mapStyleRanges;
export type MapStyle = { version: 1 } & { -readonly [K in keyof Choices]: Choices[K][number] } & { -readonly [K in keyof Ranges]: number };
export type MapStyleChoiceKey = keyof Choices;
export type MapStyleRangeKey = keyof Ranges;
export const DEFAULT_MAP_STYLE: Readonly<MapStyle> = Object.freeze({
  version: 1,
  fill: "steps",
  border: "line",
  texture: "none",
  vacant: "plain",
  people: "photos",
  circleNames: "arc",
  nameWeight: "semibold",
  legend: "off",
  motion: "normal",
  borderWeight: 1,
  textureStrength: 0.5,
  strokeColor: "soft",
  background: "plain",
  textureWhere: "all",
  textureRoles: "off",
  roleFill: "white",
  roleSize: "uniform",
  faces: "off",
  nameCase: "normal",
  count: "none",
  countOf: "roles",
  header: "none",
  cascade: "off",
  fillStrength: 1,
  strokeFall: 0,
  rim: 0,
  textureScale: 1,
  roleTint: 0.45,
  spacing: 1,
  nameSpace: 1,
  nameScale: 1,
  roleScale: 1,
});
export function normalizeMapStyle(value: unknown): MapStyle {
  const result: MapStyle = { ...DEFAULT_MAP_STYLE };
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(mapStyleChoices) as MapStyleChoiceKey[]) {
    const allowed = mapStyleChoices[key] as readonly string[];
    if (typeof record[key] === "string" && allowed.includes(record[key])) (result as Record<string, unknown>)[key] = record[key];
  }
  for (const key of Object.keys(mapStyleRanges) as MapStyleRangeKey[]) {
    const { min, max, step } = mapStyleRanges[key], raw = record[key];
    if (typeof raw === "number" && Number.isFinite(raw)) result[key] = Number((Math.round(Math.min(max, Math.max(min, raw)) / step) * step).toFixed(2));
  }
  return result;
}
export function sameMapStyle(a: MapStyle, b: MapStyle) {
  return (Object.keys(DEFAULT_MAP_STYLE) as (keyof MapStyle)[]).every(key => a[key] === b[key]);
}
/** Organization setting stored at `settings.display.map`. */
export type MapStyleSetting = { style: MapStyle; allowPersonal: boolean };
export const DEFAULT_MAP_STYLE_SETTING: Readonly<MapStyleSetting> = Object.freeze({ style: DEFAULT_MAP_STYLE, allowPersonal: true });
export function normalizeMapStyleSetting(value: unknown): MapStyleSetting {
  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return { style: normalizeMapStyle(record.style), allowPersonal: record.allowPersonal !== false };
}
