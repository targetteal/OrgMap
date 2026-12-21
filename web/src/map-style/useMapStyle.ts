import { useCallback, useEffect, useState } from "react";
import { DEFAULT_MAP_STYLE_SETTING, normalizeMapStyle, normalizeMapStyleSetting, type MapStyle, type MapStyleSetting } from "../../../packages/contracts/map-style";
import type { FeatureContext } from "../feature-contract";
import { MAP_STYLE_CHANGED, readPersonalMapStyle, savePersonalMapStyle, type MapStyleScope } from "./storage";

type SettingsItem = { version: number; settings: Record<string, any> & { display?: Record<string, unknown> }; capabilities?: { manage?: boolean } };
export type MapStyleState = {
  /** What the map draws: the person's style when allowed, else the organization's. */
  style: MapStyle;
  organization: MapStyleSetting;
  personal: MapStyle | null;
  canManageOrganization: boolean;
  savePersonal: (style: MapStyle | null) => boolean;
  saveOrganization: (setting: MapStyleSetting) => Promise<void>;
};
/** Storage can be missing (tests, embedded views) or blocked by the browser. */
function browserStorage() {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
const settingsPath = (organizationId: string) => `/organizations/${organizationId}/administration/settings`;

export function useMapStyle(context: Pick<FeatureContext, "organizationId" | "session" | "api" | "bootstrap">): MapStyleState {
  const accountId = context.session?.account?.id;
  const scope: MapStyleScope | null = accountId ? { accountId, organizationId: context.organizationId } : null;
  const scopeKey = scope ? scope.accountId + ":" + scope.organizationId : "";
  const [organization, setOrganization] = useState<MapStyleSetting>(DEFAULT_MAP_STYLE_SETTING);
  const [canManageOrganization, setCanManage] = useState(false);
  const [personal, setPersonal] = useState<MapStyle | null>(() => { const storage = browserStorage(); return scope && storage ? readPersonalMapStyle(storage, scope) : null; });
  const guest = context.bootstrap.membership.memberType === "GUEST";
  useEffect(() => {
    if (guest) return;
    const controller = new AbortController();
    const load = () => context.api<SettingsItem>(settingsPath(context.organizationId), { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) return;
      setOrganization(normalizeMapStyleSetting(response.data.settings.display?.map));
      setCanManage(response.data.capabilities?.manage === true);
    }).catch(() => { /* Without settings the map keeps the default style. */ });
    load();
    window.addEventListener(MAP_STYLE_CHANGED, load);
    return () => { controller.abort(); window.removeEventListener(MAP_STYLE_CHANGED, load); };
  }, [context.organizationId, context.api, guest]);
  useEffect(() => {
    const storage = browserStorage();
    if (!scope || !storage) return;
    const sync = () => setPersonal(readPersonalMapStyle(storage, scope));
    sync();
    window.addEventListener(MAP_STYLE_CHANGED, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(MAP_STYLE_CHANGED, sync); window.removeEventListener("storage", sync); };
  }, [scopeKey]);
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
    window.dispatchEvent(new Event(MAP_STYLE_CHANGED));
  }, [context.organizationId, context.api]);
  const style = personal && organization.allowPersonal ? personal : normalizeMapStyle(organization.style);
  return { style, organization, personal, canManageOrganization, savePersonal, saveOrganization };
}
