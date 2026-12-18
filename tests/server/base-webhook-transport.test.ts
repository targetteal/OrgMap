import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type { request, RequestOptions } from "node:https";
import { test } from "node:test";
import {
  createBaseWebhookTransport, parseBaseWebhookUrl, resolveBaseWebhookAddress,
} from "../../server/modules/interoperability/base-webhook-transport.js";
import { verifyWebhook } from "../../server/modules/interoperability/webhook.js";

test("managed URLs require public HTTPS and DNS answers are checked for both families", async () => {
  for (const value of [
    "http://receiver.example",
    "https://receiver.example:8443",
    "https://name:password@receiver.example",
    "https://receiver.example/#fragment",
    "https://service.internal/",
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://[fc00::1]/",
    "https://[::ffff:127.0.0.1]/",
  ]) assert.equal(parseBaseWebhookUrl(value), null, value);
  const url = parseBaseWebhookUrl("https://receiver.example/hook")!;
  const v4 = { address: "93.184.215.14", family: 4 };
  const v6 = { address: "2606:4700:4700::1111", family: 6 };
  assert.deepEqual(await resolveBaseWebhookAddress(url, async () => [v4, v6]), v4);
  for (const answer of [
    { address: "10.0.0.1", family: 4 },
    { address: "100.64.0.1", family: 4 },
    { address: "169.254.169.254", family: 4 },
    { address: "fd00::1", family: 6 },
    { address: "::ffff:10.0.0.1", family: 6 },
    { address: "2001:db8::1", family: 6 },
  ]) assert.equal(await resolveBaseWebhookAddress(url, async () => [v4, answer]), null);
});

test("managed transport pins the validated address and observes redirect status without following it", async () => {
  let requests = 0;
  let resolutionCount = 0;
  let closed = false;
  const secret = "synthetic-signing-key";
  const id = "base.webhook.test:synthetic";
  const bytes = Buffer.from('{"event":"webhook.test","test":true}');
  const sender = ((url: URL, options: RequestOptions, respond: (response: IncomingMessage) => void) => {
    requests++;
    assert.equal(url.host, "receiver.example");
    assert.equal(options.agent, false);
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.family, 6);
    assert.equal(options.method, "POST");
    const headers = options.headers as Record<string, string>;
    const outgoing = new EventEmitter();
    return Object.assign(outgoing, { end(body: Buffer) {
      options.lookup!("receiver.example", { family: 6 }, (error, ip, family) => {
        assert.ifError(error);
        assert.equal(ip, "2606:4700:4700::1111");
        assert.equal(family, 6);
      });
      assert.deepEqual(body, bytes);
      assert.equal(headers["X-OrgMap-Event-Id"], id);
      assert.equal(headers["X-Api-Key"], "fixture");
      verifyWebhook(secret, id, Number(headers["X-OrgMap-Timestamp"]), body, headers["X-OrgMap-Signature"]);
      respond({
        statusCode: 302,
        headers: { location: "https://other.example" },
        destroy() { closed = true; },
      } as unknown as IncomingMessage);
    } });
  }) as unknown as typeof request;
  const send = createBaseWebhookTransport(async () => {
    resolutionCount++;
    return [{ address: "2606:4700:4700::1111", family: 6 }];
  }, sender);
  const result = await send("https://receiver.example/hook", secret, id, bytes, { "X-Api-Key": "fixture" });
  assert.deepEqual({ ...result, durationMs: 0 }, { status: 302, ok: false, error: null, notSent: false, durationMs: 0 });
  assert.equal(requests, 1);
  assert.equal(resolutionCount, 1);
  assert.equal(closed, true);

  const refused = createBaseWebhookTransport(async () => [{ address: "10.2.3.4", family: 4 }], sender);
  assert.equal((await refused("https://receiver.example/hook", secret, id, bytes)).error, "destination_blocked");
  assert.equal(requests, 1);
});

test("the deadline covers DNS and a late answer never starts a request", async () => {
  let resolveDns!: (addresses: { address: string; family: number }[]) => void;
  const pendingDns = new Promise<{ address: string; family: number }[]>(resolve => { resolveDns = resolve; });
  let requests = 0;
  const sender = (() => {
    requests++;
    throw Error("A late DNS result must not start a request");
  }) as typeof request;
  const send = createBaseWebhookTransport(() => pendingDns, sender);
  const result = await send("https://receiver.example/hook", "synthetic", "event", Buffer.from("{}"));
  assert.equal(result.error, "timeout");
  assert.equal(result.notSent, true);
  resolveDns([{ address: "93.184.215.14", family: 4 }]);
  await pendingDns;
  assert.equal(requests, 0);
});

test("custom credentials cannot replace signed or routing headers", async () => {
  const { webhookHeaderError } = await import("../../packages/contracts/base-webhook-headers.js");
  const header = (name: string, value = "token") => ({ name, value });
  assert.equal(webhookHeaderError([header("Authorization"), header("X-Api-Key")]), null);
  for (const invalid of [
    [header("Host")], [header("Content-Length")], [header("x-orgMap-signature")],
    [header("X-Forwarded-Host")], [header("Authorization", "a\r\nb")],
    [header("X-A"), header("x-a")], [header("X-Auth", "")], null, {},
  ]) assert.ok(webhookHeaderError(invalid));
});
