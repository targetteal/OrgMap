import { useCallback, useEffect, useState } from "react";
import { DEFAULT_MAP_STYLE, DEFAULT_MAP_STYLE_SETTING, normalizeMapStyle, normalizeMapStyleSetting, type MapStyle, type MapStyleSetting } from "../../../packages/contracts/map-style";
import type { FeatureContext } from "../feature-contract";
import { RequestError } from "../api";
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
  /** Saved to the member's account in this organization; null returns to the organization's style. */
  savePersonal: (style: MapStyle | null) => Promise<void>;
  saveOrganization: (setting: MapStyleSetting) => Promise<void>;
};
/** Storage can be missing (tests, embedded views) or blocked by the browser. */
function browserStorage() {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
const settingsPath = (organizationId: string) => `/organizations/${organizationId}/administration/settings`;
const personalPath = (organizationId: string) => `/organizations/${organizationId}/administration/map-style/personal`;
type PersonalItem = { style: unknown; version: number };

/** The organization's style arrives with its appearance, which every member and
 * guest already loads. A member's own style is stored in their account for this
 * organization, so it follows them across devices; guests have none. A style
 * kept in this browser by an earlier version is moved to the account once. */
export function useMapStyle(context: Pick<FeatureContext, "organizationId" | "session" | "api" | "bootstrap">): MapStyleState {
  const accountId = context.session?.account?.id;
  const appearance = useOrganizationAppearance(context.organizationId, accountId);
  const released = appearance?.mapStyleReleased === true;
  const organization = released ? normalizeMapStyleSetting(appearance?.mapStyle) : DEFAULT_MAP_STYLE_SETTING;
  const scope: MapStyleScope | null = accountId ? { accountId, organizationId: context.organizationId } : null;
  const scopeKey = scope ? scope.accountId + ":" + scope.organizationId : "";
  const [canManageOrganization, setCanManage] = useState<boolean | null>(null);
  const [personal, setPersonal] = useState<{ scope: string; style: MapStyle | null; version: number } | null>(null);
  const guest = context.bootstrap.membership.memberType === "GUEST";
  const personalEnabled = released && !guest && !!scope;
  useEffect(() => {
    if (!personalEnabled || !scope) return;
    const controller = new AbortController();
    const path = personalPath(context.organizationId);
    const load = async () => {
      try {
        let item = (await context.api<PersonalItem>(path, { signal: controller.signal })).data;
        const storage = browserStorage(), legacy = storage ? readPersonalMapStyle(storage, scope) : null;
        if (legacy && storage) {
          if (!item.style) item = (await context.api<PersonalItem>(path, { method: "PUT", version: item.version, body: { style: legacy }, signal: controller.signal })).data;
          savePersonalMapStyle(storage, scope, null);
        }
        if (!controller.signal.aborted) setPersonal({ scope: scopeKey, style: item.style ? normalizeMapStyle(item.style) : null, version: item.version });
      } catch { /* Without the account style the map draws the organization's. */ }
    };
    load();
    window.addEventListener(MAP_STYLE_CHANGED, load);
    return () => { controller.abort(); window.removeEventListener(MAP_STYLE_CHANGED, load); };
  }, [scopeKey, personalEnabled, context.api]);
  const personalStyle = personal?.scope === scopeKey ? personal.style : null;
  useEffect(() => setCanManage(null), [context.organizationId]);
  const checkManage = useCallback(() => {
    if (guest) { setCanManage(false); return; }
    context.api<SettingsItem>(settingsPath(context.organizationId))
      .then(response => setCanManage(response.data.capabilities?.manage === true))
      .catch(() => setCanManage(false));
  }, [context.organizationId, context.api, guest]);
  const savePersonal = useCallback(async (style: MapStyle | null) => {
    if (!personalEnabled) throw new Error("Estilos pessoais não estão disponíveis aqui.");
    const path = personalPath(context.organizationId);
    const put = (version: number) => context.api<PersonalItem>(path, { method: "PUT", version, body: { style } });
    let saved: PersonalItem;
    try { saved = (await put(personal?.scope === scopeKey ? personal.version : 0)).data; }
    catch (error) {
      // Another device saved in between: this choice is the newest, so it wins.
      if (!(error instanceof RequestError) || error.code !== "VERSION_CONFLICT") throw error;
      saved = (await put((await context.api<PersonalItem>(path)).data.version)).data;
    }
    setPersonal({ scope: scopeKey, style: saved.style ? normalizeMapStyle(saved.style) : null, version: saved.version });
    window.dispatchEvent(new Event(MAP_STYLE_CHANGED));
  }, [scopeKey, personalEnabled, personal, context.organizationId, context.api]);
  const saveOrganization = useCallback(async (setting: MapStyleSetting) => {
    const path = settingsPath(context.organizationId);
    const current = await context.api<SettingsItem>(path);
    const settings = current.data.settings;
    await context.api(path, { method: "PUT", version: current.data.version,
      body: { settings: { ...settings, display: { ...settings.display, map: normalizeMapStyleSetting(setting) } } } });
    // The workspace shell reloads the appearance, which carries the new style to everyone.
    window.dispatchEvent(new Event("orgmap:branding-changed"));
  }, [context.organizationId, context.api]);
  const style = !released ? { ...DEFAULT_MAP_STYLE } : personalStyle && organization.allowPersonal ? personalStyle : normalizeMapStyle(organization.style);
  return { released, style, organization, personal: personalStyle, canManageOrganization, checkManage, savePersonal, saveOrganization };
}
