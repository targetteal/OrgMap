import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { signWebhook } from "./webhook.js";

const blocked = new BlockList();
const v4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.31.196.0", 24], ["192.52.193.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["192.175.48.0", 24], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 3], ["168.63.129.16", 32],
] as const;
for (const [address, prefix] of v4) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3ffe::", 16], ["3fff::", 20],
] as const) blocked.addSubnet(address, prefix, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

function isPublicAddress(address: string, family = isIP(address)) {
  return family === 4 ? isIP(address) === 4 && !blocked.check(address, "ipv4") :
    family === 6 && isIP(address) === 6 && !address.includes("%") &&
    globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

function hostname(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, "");
}

export function parseBaseWebhookUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || /[\s\\]/.test(value) ||
      !/^https:\/\//i.test(value) || value.includes("#")) return null;
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || url.href.length > 2048)
    return null;
  const host = hostname(url);
  if (isIP(host)) return isPublicAddress(host) ? url : null;
  const dnsHost = host.replace(/\.$/, "");
  return dnsHost.includes(".") &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(dnsHost) &&
    !/\.(?:localhost|local|internal|invalid|test|onion|lan|home\.arpa)$/i.test(dnsHost) ? url : null;
}

type LookupAddress = { address: string; family: number };
type LookupAll = (host: string) => Promise<LookupAddress[]>;
const lookupAll: LookupAll = host => lookup(host, { all: true });

export async function resolveBaseWebhookAddress(url: URL, resolve: LookupAll = lookupAll) {
  const host = hostname(url);
  const family = isIP(host);
  const addresses = family ? [{ address: host, family }] : await resolve(host);
  if (!addresses.length || addresses.some(answer => !isPublicAddress(answer.address, answer.family)))
    return null;
  return addresses[0];
}

type BaseWebhookError = "destination_blocked" | "timeout" | "network_error";
export type BaseWebhookTestResult = {
  ok: boolean;
  status: number | null;
  durationMs: number;
  error: BaseWebhookError | null;
};
type WebhookResponse = BaseWebhookTestResult & { notSent: boolean };

export function webhookHeaders(secret: string, eventId: string, payload: Buffer) {
  const timestamp = Math.floor(Date.now() / 1000);
  return {
    "Content-Type": "application/vnd.orgmap.webhook+json",
    "X-OrgMap-Event-Id": eventId,
    "X-OrgMap-Timestamp": String(timestamp),
    "X-OrgMap-Signature": signWebhook(secret, eventId, timestamp, payload),
  };
}

export function createBaseWebhookTransport(resolve: LookupAll = lookupAll, send = request) {
  return async (endpoint: string, secret: string, eventId: string, payload: Buffer, custom?: Record<string, string>): Promise<WebhookResponse> => {
    const started = performance.now();
    const result = (status: number | null, error: BaseWebhookError | null, notSent: boolean): WebhookResponse => ({
      ok: status !== null && status >= 200 && status < 300,
      status, durationMs: Math.round(performance.now() - started), error, notSent,
    });
    const url = parseBaseWebhookUrl(endpoint);
    if (!url) return result(null, "destination_blocked", true);
    const controller = new AbortController();
    let attempted = false;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        new Promise<WebhookResponse>(resolveTimeout => {
          timer = setTimeout(() => {
            resolveTimeout(result(null, "timeout", !attempted));
            controller.abort();
          }, 5000);
        }),
        (async () => {
          const pinned = await resolveBaseWebhookAddress(url, resolve);
          if (!pinned) return result(null, "destination_blocked", true);
          if (controller.signal.aborted) return result(null, "timeout", true);
          return new Promise<WebhookResponse>((resolveResponse, reject) => {
            attempted = true;
            // Retain the validated URL as TLS/Host identity. The custom lookup
            // pins the exact validated address with no proxy, redirect, or shared socket.
            const outgoing = send(url, {
              method: "POST",
              agent: false,
              family: pinned.family,
              lookup: (_host, _options, callback) => callback(null, pinned.address, pinned.family),
              rejectUnauthorized: true,
              headers: { ...custom, ...webhookHeaders(secret, eventId, payload), "Content-Length": payload.length },
              signal: controller.signal,
            }, response => {
              resolveResponse(result(response.statusCode ?? null, null, false));
              response.destroy();
            });
            outgoing.once("error", reject);
            outgoing.end(payload);
          });
        })(),
      ]);
    } catch (error) {
      const notSent = !attempted || (error as NodeJS.ErrnoException)?.code === "ECONNREFUSED";
      return result(null, controller.signal.aborted ? "timeout" : "network_error", notSent);
    } finally {
      clearTimeout(timer);
    }
  };
}

export const sendBaseWebhook = createBaseWebhookTransport();
