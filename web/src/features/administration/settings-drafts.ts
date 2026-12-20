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
