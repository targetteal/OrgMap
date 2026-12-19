import { existsSync, realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
// Public installation coordinates only. No secrets are exposed through Vite.
export function localOrigins(env = process.env) {
  if (env.ORGMAP_FLUXER_RUNTIME_CONFIG === "1" || env.runtime === true) {
    return { shell: "", client: "", issuer: "", legacy: false, runtime: true };
  }
  const {
    VITE_FLUXER_SHELL,
    VITE_FLUXER_URL,
    ORGMAP_FLUXER_ISSUER,
    ORGMAP_FLUXER_SHELL_ORIGIN,
  } = env;
  // Production installs pin the OrgMap shell with an explicit HTTPS origin.
  if (ORGMAP_FLUXER_SHELL_ORIGIN !== undefined) {
    try {
      const validateProduction = (raw) => {
        const url = new URL(raw);
        if (
          url.origin !== raw ||
          url.protocol !== "https:" ||
          url.username ||
          url.password
        )
          throw Error();
        return url;
      };
      const host = validateProduction(ORGMAP_FLUXER_SHELL_ORIGIN);
      const endpoint = validateProduction(VITE_FLUXER_URL);
      const idp = validateProduction(ORGMAP_FLUXER_ISSUER);
      if (
        host.hostname === endpoint.hostname ||
        new Set([host.href, endpoint.href, idp.href]).size !== 3
      )
        throw Error();
      return {
        shell: ORGMAP_FLUXER_SHELL_ORIGIN,
        client: VITE_FLUXER_URL,
        issuer: ORGMAP_FLUXER_ISSUER,
        legacy: false,
      };
    } catch {
      throw Error("FLUXER_ORIGINS_INVALID");
    }
  }
  const legacy = [
    VITE_FLUXER_SHELL,
    VITE_FLUXER_URL,
    ORGMAP_FLUXER_ISSUER,
    env.ORGMAP_FLUXER_CONFIG,
    env.ORGMAP_FLUXER_CA,
    env.ORGMAP_FLUXER_ORG,
    env.ORGMAP_FLUXER_UPSTREAM,
    env.ORGMAP_FLUXER_UPSTREAM_PORT,
    env.ORGMAP_FLUXER_CLIENT_ID,
    env.ORGMAP_FLUXER_TLS_DIR,
  ].every((v) => v === undefined);
  const shell = legacy ? "http://qa.orgmap.localhost:5289" : VITE_FLUXER_SHELL;
  const client = legacy ? "http://localhost:18780" : VITE_FLUXER_URL;
  const issuer = legacy
    ? "https://qa.orgmap.localhost:18443"
    : ORGMAP_FLUXER_ISSUER;
  const hosts = [
    "orgmap.localhost",
    "core.orgmap.localhost",
    "qa.orgmap.localhost",
    "localhost",
    "127.0.0.1",
    "[::1]",
  ];
  const validate = (raw, protocol, allowed) => {
    const url = new URL(raw);
    if (
      url.origin !== raw ||
      url.protocol !== protocol ||
      !allowed.includes(url.hostname) ||
      !url.port ||
      Number(url.port) < 1024
    )
      throw Error();
    return url;
  };
  try {
    const host = validate(shell, "http:", hosts);
    const endpoint = validate(client, "http:", ["localhost", "127.0.0.1"]);
    const idp = validate(issuer, "https:", hosts);
    if (
      host.hostname === endpoint.hostname ||
      endpoint.port === "18781" ||
      new Set([host.port, endpoint.port, idp.port]).size !== 3
    )
      throw Error();
    return { shell, client, issuer, legacy };
  } catch {
    throw Error("FLUXER_ORIGINS_INVALID");
  }
}

export function validateCallback(value, client, state) {
  try {
    const url = new URL(value);
    return (
      url.origin === client &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.pathname === "/auth/sso/callback" &&
      !!state &&
      url.searchParams.getAll("state").length === 1 &&
      url.searchParams.get("state") === state &&
      url.searchParams.getAll("code").length === 1 &&
      !!url.searchParams.get("code")
    );
  } catch {
    return false;
  }
}

// The fork contains fixed origins. Bind them at build time, never from referrer,
// URL parameters or messages received from another window.
export function bindOrigins(source, coordinates) {
  if (coordinates?.runtime) {
    const shellExpr = "((globalThis as any).__ORGMAP_FLUXER_CONFIG__?.shell || '')";
    const clientExpr = "((globalThis as any).__ORGMAP_FLUXER_CONFIG__?.client || location.origin)";
    const runtimeRegex =
      "new RegExp('^' + (" +
      shellExpr +
      ").replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&') + '/channels/[a-f0-9-]{36}(?:\\\\?fluxer(?:Thread|Message)=\\\\d{16,20}(?:&fluxerMessage=\\\\d{16,20})?)?$', 'i')";
    return source
      .replace(
        "/^http:\\/\\/qa\\.orgmap\\.localhost:5289\\/channels\\/[a-f0-9-]{36}(?:\\?fluxer(?:Thread|Message)=\\d{16,20}(?:&fluxerMessage=\\d{16,20})?)?$/i",
        () => runtimeRegex,
      )
      .replaceAll("'http://qa.orgmap.localhost:5289/channels/'", () => `(${shellExpr} + '/channels/')`)
      .replaceAll("'http://qa.orgmap.localhost:5289/boards/'", () => `(${shellExpr} + '/boards/')`)
      .replaceAll("'http://qa.orgmap.localhost:5289'", () => shellExpr)
      .replaceAll('"http://qa.orgmap.localhost:5289"', () => shellExpr)
      .replaceAll("'http://localhost:18780'", () => clientExpr)
      .replaceAll('"http://localhost:18780"', () => clientExpr);
  }
  const original = localOrigins({});
  const escape = (value) => value.replace(/[./]/g, (char) => "\\" + char);
  return source
    .replaceAll(escape(original.shell), escape(coordinates.shell))
    .replaceAll(original.shell, coordinates.shell)
    .replaceAll(original.client, coordinates.client);
}

// A second installation cannot overwrite the live Oficina checkout or serve
// its assets. The operator supplies an already provisioned, isolated source.
export function forkRoot(env = process.env) {
  const coords = localOrigins(env);
  const office = new URL("../../.orgmap/fluxer/upstream/", import.meta.url);
  if (coords.legacy) return office;
  const path = env.ORGMAP_FLUXER_UPSTREAM;
  if (
    !path ||
    !isAbsolute(path) ||
    realpathSync(path) ===
      (existsSync(office)
        ? realpathSync(office)
        : fileURLToPath(office).replace(/\/$/, ""))
  )
    throw Error("FLUXER_SEPARATE_UPSTREAM_REQUIRED");
  return pathToFileURL(realpathSync(path) + "/");
}

export function backendPort(env = process.env) {
  const { legacy, client, shell, issuer } = localOrigins(env);
  if (legacy) return 18781;
  const port = env.ORGMAP_FLUXER_UPSTREAM_PORT;
  if (
    !/^[1-9]\d{3,4}$/.test(port) ||
    +port < 1024 ||
    +port > 65535 ||
    [
      "18780",
      "18781",
      ...[client, shell, issuer].map((raw) => new URL(raw).port),
    ].includes(port)
  )
    throw Error("FLUXER_UPSTREAM_PORT_INVALID");
  return Number(port);
}

// Compiled into both reminder predicates. bindOrigins pins the actual client
// origin when applying the fork to a separate installation.
export const standalone = "(window.parent === window || location.origin !== 'http://localhost:18780' || !/^orgmap-guild-[1-9][0-9]{15,19}$/.test(window.name))";
