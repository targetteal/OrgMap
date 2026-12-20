export const settingsHome = "/administration";
export const modulesSettings = "/administration/settings#modules";

export const organizationSections = [
  "organization", "appearance", "welcome", "profile-display", "invitations",
  "security", "privacy", "modules", "notifications", "uploads", "closure",
] as const;
export type OrganizationSection = (typeof organizationSections)[number];

export function canonicalSettingsRoute(url: URL): string {
  if (url.pathname === "/plugins" || url.pathname === "/plugins/") return "/administration/settings" + url.search + "#modules";
  if (url.pathname === "/administration/") return settingsHome + url.search + url.hash;
  if (url.pathname.replace(/\/$/, "") === "/administration/settings") {
    if (url.hash === "#tools") return settingsHome + url.search;
    if (url.searchParams.get("section") === "invitations") {
      url.searchParams.delete("section");
      return "/administration/settings" + url.search + "#invitations";
    }
  }
  return url.pathname + url.search + url.hash;
}

export function organizationSection(path: string, hash = ""): OrganizationSection {
  const fragment = (hash || path.split("#")[1] || "").replace(/^#/, "");
  if (organizationSections.includes(fragment as OrganizationSection)) return fragment as OrganizationSection;
  if (new URLSearchParams(path.split("?")[1]?.split("#")[0]).get("section") === "invitations") return "invitations";
  return "organization";
}

export function usesOrganizationSettingsFrame(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0];
  if ((pathname === "/assistant" && path.endsWith("#preferences")) ||
      (pathname === "/interoperability" && path.endsWith("#personal"))) return false;
  return pathname === "/platform/jobs" || pathname === "/assistant" ||
    pathname === "/interoperability" || pathname.startsWith("/interoperability/");
}
