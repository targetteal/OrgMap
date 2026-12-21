/** Appearance of the circles map. The default reproduces the map as it was
 * before styles existed; every unknown or invalid value falls back to it. */
export const mapStyleChoices = {
  /** How circle fills change from one nesting level to the next. */
  fill: ["steps", "alternate", "flat", "light"],
  /** Circle outline: plain, double, one tick per role, or none. */
  border: ["line", "double", "ticks", "none"],
  /** Screen-constant pattern drawn inside circles (roles stay plain). */
  texture: ["none", "dots", "lines", "grain"],
  /** Roles nobody fills. */
  vacant: ["plain", "dashed", "hatch", "tint"],
  /** Who fills a role. */
  people: ["photos", "initials", "ring", "ringPhotos", "none"],
  /** Names of circles that contain other circles or roles. */
  circleNames: ["arc", "pill"],
  nameWeight: ["regular", "semibold", "bold"],
  legend: ["off", "corner"],
  motion: ["quick", "normal", "calm"],
} as const;
export const mapStyleRanges = {
  borderWeight: { min: 0.5, max: 2.5, step: 0.25 },
  textureStrength: { min: 0.1, max: 1, step: 0.05 },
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
