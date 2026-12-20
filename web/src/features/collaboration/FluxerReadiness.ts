import { resolveFluxerOrigin } from "./FluxerOrigin";

export function clientOrigin(configuredOrigin?: string) {
  const env = import.meta.env;
  return resolveFluxerOrigin(
    window.location.origin,
    !!env?.DEV,
    env?.VITE_FLUXER_SHELL,
    env?.VITE_FLUXER_URL,
    configuredOrigin ?? (!env?.DEV ? env?.VITE_FLUXER_URL : undefined),
  );
}

export type Readiness = "ready" | "unconfigured" | "offline";
export async function checkReadiness(origin: string, signal: AbortSignal): Promise<Readiness> {
  try {
    const response = await fetch(new URL("/orgmap-ready", origin), {
      credentials: "omit", cache: "no-store", redirect: "error",
      referrerPolicy: "no-referrer", signal,
    });
    return response.status === 204 ? "ready" : response.status === 409 ? "unconfigured" : "offline";
  } catch {
    return "offline";
  }
}

// One speculative, credential-free request. It has no route, grant or viewer.
// Only the first entry on exactly the same origin can consume it.
export function readinessSlot(probe = checkReadiness) {
  let slot: { origin: string; until: number; result: Promise<Readiness>; controller: AbortController } | undefined;
  function warm(origin: string) {
    if (slot?.origin === origin && slot.until > Date.now()) return;
    slot?.controller.abort();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const result = probe(origin, controller.signal).finally(() => clearTimeout(timer));
    slot = { origin, until: Date.now() + 1500, result, controller };
    void result.then(status => {
      if (status !== "ready" && slot?.result === result) slot = undefined;
    });
  }
  async function consume(origin: string, signal: AbortSignal) {
    const candidate = slot;
    slot = undefined;
    if (candidate && candidate.origin === origin && candidate.until > Date.now()) {
      const status = await candidate.result;
      if (status === "ready" || signal.aborted) return status;
    } else candidate?.controller.abort();
    return probe(origin, signal);
  }
  return { warm, consume };
}

export const readiness = readinessSlot();
