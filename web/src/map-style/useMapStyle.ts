import { useCallback, useEffect, useState } from "react";
import { DEFAULT_MAP_STYLE, DEFAULT_MAP_STYLE_SETTING, normalizeMapStyle, normalizeMapStyleSetting, type MapStyle, type MapStyleSetting } from "../../../packages/contracts/map-style";
import type { FeatureContext } from "../feature-contract";
import { useOrganizationAppearance } from "../WorkspaceBrand";
import { MAP_STYLE_CHANGED, readPersonalMapStyle, savePersonalMapStyle, type MapStyleScope } from "./storage";

type SettingsItem = { version: number; settings: Record<string, any> & { display?: Record<string, unknown> }; capabilities?: { manage?: boolean } };
export type MapStyleState = {
  /** The editor is released for this organization (ORGMAP_MAP_STYLE_ORGANIZATIONS). */
  released: boolean;
  /** What the map draws: the person's style when allowed, else the organization's. */
  style: MapStyle;
  organization: MapStyleSetting;
  personal: MapStyle | null;
  /** Unknown (null) until the editor asks; only admins may save for everyone. */
  canManageOrganization: boolean | null;
  checkManage: () => void;
  savePersonal: (style: MapStyle | null) => boolean;
  saveOrganization: (setting: MapStyleSetting) => Promise<void>;
};
/** Storage can be missing (tests, embedded views) or blocked by the browser. */
function browserStorage() {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
const settingsPath = (organizationId: string) => `/organizations/${organizationId}/administration/settings`;

/** The organization's style arrives with its appearance, which every member and
 * guest already loads; a person's own style lives in this browser. */
export function useMapStyle(context: Pick<FeatureContext, "organizationId" | "session" | "api" | "bootstrap">): MapStyleState {
  const accountId = context.session?.account?.id;
  const appearance = useOrganizationAppearance(context.organizationId, accountId);
  const released = appearance?.mapStyleReleased === true;
  const organization = released ? normalizeMapStyleSetting(appearance?.mapStyle) : DEFAULT_MAP_STYLE_SETTING;
  const scope: MapStyleScope | null = accountId ? { accountId, organizationId: context.organizationId } : null;
  const scopeKey = scope ? scope.accountId + ":" + scope.organizationId : "";
  const [canManageOrganization, setCanManage] = useState<boolean | null>(null);
  const [personal, setPersonal] = useState<MapStyle | null>(() => { const storage = browserStorage(); return scope && storage ? readPersonalMapStyle(storage, scope) : null; });
  const guest = context.bootstrap.membership.memberType === "GUEST";
  useEffect(() => {
    const storage = browserStorage();
    if (!scope || !storage) return;
    const sync = () => setPersonal(readPersonalMapStyle(storage, scope));
    sync();
    window.addEventListener(MAP_STYLE_CHANGED, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(MAP_STYLE_CHANGED, sync); window.removeEventListener("storage", sync); };
  }, [scopeKey]);
  useEffect(() => setCanManage(null), [context.organizationId]);
  const checkManage = useCallback(() => {
    if (guest) { setCanManage(false); return; }
    context.api<SettingsItem>(settingsPath(context.organizationId))
      .then(response => setCanManage(response.data.capabilities?.manage === true))
      .catch(() => setCanManage(false));
  }, [context.organizationId, context.api, guest]);
  const savePersonal = useCallback((style: MapStyle | null) => {
    const storage = browserStorage();
    if (!scope || !storage) return false;
    const saved = savePersonalMapStyle(storage, scope, style);
    if (saved) window.dispatchEvent(new Event(MAP_STYLE_CHANGED));
    return saved;
  }, [scopeKey]);
  const saveOrganization = useCallback(async (setting: MapStyleSetting) => {
    const path = settingsPath(context.organizationId);
    const current = await context.api<SettingsItem>(path);
    const settings = current.data.settings;
    await context.api(path, { method: "PUT", version: current.data.version,
      body: { settings: { ...settings, display: { ...settings.display, map: normalizeMapStyleSetting(setting) } } } });
    // The workspace shell reloads the appearance, which carries the new style to everyone.
    window.dispatchEvent(new Event("orgmap:branding-changed"));
  }, [context.organizationId, context.api]);
  const style = !released ? { ...DEFAULT_MAP_STYLE } : personal && organization.allowPersonal ? personal : normalizeMapStyle(organization.style);
  return { released, style, organization, personal, canManageOrganization, checkManage, savePersonal, saveOrganization };
}
