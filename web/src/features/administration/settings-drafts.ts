import type { OrganizationSection } from "./settings-navigation";

export const settingsFields: Partial<Record<OrganizationSection, readonly string[]>> = {
  organization: ["name", "locale", "timezone", "vocabulary", "legal"],
  appearance: ["branding"],
  welcome: ["onboarding"],
  "profile-display": ["display"],
  modules: ["modules"],
  notifications: ["notifications"],
  privacy: ["oversight"],
};

export function changedSettings(draft: Record<string, unknown>, saved: Record<string, unknown>) {
  return Object.keys(settingsFields).filter(section => settingsFields[section as OrganizationSection]?.some(
    key => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]),
  )) as OrganizationSection[];
}

export function settingsWithSections(
  base: Record<string, unknown>,
  draft: Record<string, unknown>,
  sections: OrganizationSection[],
) {
  return { ...base, ...Object.fromEntries(sections.flatMap(section =>
    (settingsFields[section] ?? []).map(key => [key, draft[key]]))) };
}

/** The circles map style (`display.map`) is saved by its own controls. Leaving
 * it out lets the server keep the current one instead of a copy loaded earlier. */
export function withoutMapStyle(settings: Record<string, unknown>) {
  const display = settings.display as Record<string, unknown> | undefined;
  if (!display || !("map" in display)) return settings;
  const { map: _saved, ...rest } = display;
  return { ...settings, display: rest };
}
