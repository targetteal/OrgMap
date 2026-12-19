import type { Gateway } from "./org-agents.js";

export type OrgAgentsHttpOptions = {
  origin: string;
  tenantId: string;
  ownerId: string;
  token: () => string | Promise<string>;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  maxResponseBytes?: number;
  // Both this flag and NODE_ENV=test are required. Literal loopback only, no DNS.
  testOnlyAllowLoopbackHttp?: boolean;
};
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const endpoint =
  /^\/api\/persistent-channels\/[a-f\d-]{36}(?:\/messages(?:\?after=\d+&limit=50)?)?$/i;
const unavailable = () => new Error("OrgAgents gateway unavailable");
export function orgAgentsHttpGateway(options: OrgAgentsHttpOptions): Gateway {
  const {
    tenantId,
    ownerId,
    token,
    fetch: transport = globalThis.fetch,
    timeoutMs = 8000,
    maxResponseBytes = 262144,
  } = options;
  let origin: URL;
  try {
    origin = new URL(options.origin);
  } catch {
    throw new Error("Invalid trusted OrgAgents configuration");
  }
  const localTest =
    options.testOnlyAllowLoopbackHttp === true &&
    process.env.NODE_ENV === "test" &&
    origin.protocol === "http:" &&
    ["127.0.0.1", "[::1]"].includes(origin.hostname);
  if (
    !/^https?:\/\/[^/?#]+\/?$/.test(options.origin) ||
    (!localTest && origin.protocol !== "https:") ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    origin.username ||
    origin.password ||
    !uuid.test(tenantId) ||
    !uuid.test(ownerId) ||
    typeof token !== "function" ||
    typeof transport !== "function" ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 60000 ||
    !Number.isSafeInteger(maxResponseBytes) ||
    maxResponseBytes < 1 ||
    maxResponseBytes > 1048576
  )
    throw new Error("Invalid trusted OrgAgents configuration");
  const base = origin.origin;
  return Object.freeze({
    tenantId,
    ownerId,
    async request(path, request) {
      // This narrow client cannot follow arbitrary paths, origins or redirects.
      if (
        !endpoint.test(path) ||
        (request.method === "POST" && !path.endsWith("/messages")) ||
        (request.method !== "GET" && request.method !== "POST")
      )
        throw unavailable();
      const controller = new AbortController();
      const abort = () => controller.abort();
      request.signal.addEventListener("abort", abort, { once: true });
      const timeout = setTimeout(abort, timeoutMs);
      if (request.signal.aborted) abort();
      let onAbort: () => void = () => {};
      const aborted = new Promise<never>((_, reject) => {
        onAbort = () => reject(unavailable());
        controller.signal.addEventListener("abort", onAbort, { once: true });
        if (controller.signal.aborted) onAbort();
      });
      const operation = async () => {
        if (controller.signal.aborted) throw unavailable();
        const secret = await token();
        if (
          controller.signal.aborted ||
          typeof secret !== "string" ||
          !secret.trim() ||
          /[\r\n]/.test(secret)
        )
          throw unavailable();
        const response = await transport(base + path, {
          method: request.method,
          redirect: "error",
          credentials: "omit",
          signal: controller.signal,
          headers: {
            authorization: "Bearer " + secret,
            accept: "application/json",
            ...(request.body === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(request.body === undefined
            ? {}
            : { body: JSON.stringify(request.body) }),
        });
        if (
          response.redirected ||
          (response.status >= 300 && response.status < 400)
        ) {
          void response.body?.cancel().catch(() => {});
          throw unavailable();
        }
        const declared = response.headers.get("content-length");
        if (declared && Number(declared) > maxResponseBytes) {
          void response.body?.cancel().catch(() => {});
          throw unavailable();
        }
        if (!response.body)
          return new Response(null, { status: response.status });
        const reader = response.body.getReader();
        const cancel = () => {
          void reader.cancel().catch(() => {});
        };
        controller.signal.addEventListener("abort", cancel, { once: true });
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          while (true) {
            if (controller.signal.aborted) throw unavailable();
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxResponseBytes) {
              cancel();
              throw unavailable();
            }
            chunks.push(value);
          }
        } finally {
          controller.signal.removeEventListener("abort", cancel);
          reader.releaseLock();
        }
        if (controller.signal.aborted) throw unavailable();
        const body = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          body.set(chunk, offset);
          offset += chunk.length;
        }
        return new Response(size ? body : null, {
          status: response.status,
          headers: { "content-type": "application/json" },
        });
      };
      try {
        return await Promise.race([operation(), aborted]);
      } catch {
        throw unavailable();
      } finally {
        clearTimeout(timeout);
        request.signal.removeEventListener("abort", abort);
        controller.signal.removeEventListener("abort", onAbort);
      }
    },
  });
}
