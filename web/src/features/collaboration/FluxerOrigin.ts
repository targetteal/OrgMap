// Two explicit origins, never a suffix match or a URL taken from a route.
export function localFluxerOrigin(
  current: string,
  development: boolean,
  shell?: string,
  endpoint?: string,
): string | null {
  if (!development) return null;
  try {
    const host = new URL(current);
    // Preserve the existing isolated installation. A custom pair must be complete.
    if (
      shell === undefined &&
      endpoint === undefined &&
      current === "http://qa.orgmap.localhost:5289"
    ) {
      return "http://localhost:18780";
    }
    if (
      !shell ||
      !endpoint ||
      current !== shell ||
      host.origin !== shell ||
      ![
        "orgmap.localhost",
        "core.orgmap.localhost",
        "qa.orgmap.localhost",
        "localhost",
        "127.0.0.1",
        "[::1]",
      ].includes(host.hostname) ||
      host.protocol !== "http:" ||
      !host.port
    )
      return null;
    const target = new URL(endpoint);
    return target.origin === endpoint &&
      target.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) &&
      target.hostname !== host.hostname &&
      target.port
      ? target.origin
      : null;
  } catch {
    return null;
  }
}

// A configured origin (catalog or production env) can point at the hosted
// Fluxer. Only a bare origin is accepted: never a path, a script URL or the
// OrgMap origin itself.
export function resolveFluxerOrigin(
  current: string,
  development: boolean,
  shell?: string,
  endpoint?: string,
  configuredOrigin?: string,
): string | null {
  const local = localFluxerOrigin(current, development, shell, endpoint);
  if (local) return local;
  if (!configuredOrigin) return null;
  try {
    const currentOrigin = new URL(current).origin;
    const target = new URL(configuredOrigin);
    if (target.origin !== configuredOrigin) return null;
    if (target.origin === currentOrigin) return null;
    if (target.protocol === "https:") return target.origin;
    if (
      target.protocol === "http:" &&
      (target.hostname === "localhost" ||
        target.hostname.endsWith(".localhost") ||
        target.hostname === "127.0.0.1")
    )
      return target.origin;
    return null;
  } catch {
    return null;
  }
}
