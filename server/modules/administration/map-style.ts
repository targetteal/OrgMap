import { normalizeMapStyleSetting, type MapStyleSetting } from "../../../packages/contracts/map-style.js";

/** Circles map style at `settings.display.map`. Any organization admin may
 * change it (settings.manage); older clients that omit it keep the saved one. */
export function mapStyleSetting(input: unknown, previous: unknown): MapStyleSetting | undefined {
  if (input !== undefined) return normalizeMapStyleSetting(input);
  return previous === undefined ? undefined : normalizeMapStyleSetting(previous);
}
