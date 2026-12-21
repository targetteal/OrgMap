import { normalizeMapStyle, type MapStyle } from "../../../packages/contracts/map-style";

/** A person's own map style, per account and organization, kept in this
 * browser. Absent means "use the organization's style". */
export type MapStyleScope = { accountId: string; organizationId: string };
export type MapStyleStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const MAP_STYLE_CHANGED = "orgmap:map-style-changed";
export function personalMapStyleKey(scope: MapStyleScope) {
  return `orgmap.map-style.v1:${encodeURIComponent(scope.accountId)}:org:${encodeURIComponent(scope.organizationId)}`;
}
export function readPersonalMapStyle(storage: MapStyleStorage, scope: MapStyleScope): MapStyle | null {
  try {
    const raw = storage.getItem(personalMapStyleKey(scope));
    return raw ? normalizeMapStyle(JSON.parse(raw)) : null;
  } catch { return null; }
}
export function savePersonalMapStyle(storage: MapStyleStorage, scope: MapStyleScope, style: MapStyle | null): boolean {
  try {
    if (style) storage.setItem(personalMapStyleKey(scope), JSON.stringify(normalizeMapStyle(style)));
    else storage.removeItem(personalMapStyleKey(scope));
    return true;
  } catch { return false; }
}
