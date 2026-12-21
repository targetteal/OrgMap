import { normalizeMapStyleSetting, type MapStyleSetting } from "../../../packages/contracts/map-style.js";

/** Circles map style at `settings.display.map`. Any organization admin may
 * change it (settings.manage); older clients that omit it keep the saved one. */
export function mapStyleSetting(input: unknown, previous: unknown): MapStyleSetting | undefined {
  if (input !== undefined) return normalizeMapStyleSetting(input);
  return previous === undefined ? undefined : normalizeMapStyleSetting(previous);
}
/** Gradual release. `ORGMAP_MAP_STYLE_ORGANIZATIONS` lists organization ids
 * (comma separated) or `*` for all; unset keeps the editor off. Saved styles
 * stay stored and are drawn only where the editor is released. */
export function mapStyleReleased(organizationId: string, value = process.env.ORGMAP_MAP_STYLE_ORGANIZATIONS): boolean {
  const entries = (value ?? "").split(",").map(entry => entry.trim()).filter(Boolean);
  return entries.includes("*") || entries.includes(organizationId);
}
