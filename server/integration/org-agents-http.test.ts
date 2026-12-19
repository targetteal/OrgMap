import test from "node:test";
import assert from "node:assert/strict";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { randomUUID as id } from "node:crypto";
import {
  orgAgentsHttpGateway,
  type OrgAgentsHttpOptions,
} from "./org-agents-http.js";
import { orgAgentsPort } from "./org-agents.js";
const identity = {
  organizationId: id(),
  memberId: id(),
  roomId: id(),
  agentId: "pesquisa",
};
const job = {
  ...identity,
  commandId: id(),
  revision: "synthetic-v1",
  source: "channel" as const,
  instruction: "Pergunta sintética",
};
const binding = {
  ...identity,
  tenantId: id(),
  ownerId: id(),
  projectId: id(),
  channelId: id(),
  botId: id(),
};
const channel = {
  id: binding.channelId,
  project_id: binding.projectId,
  kind: "project_subchannel",
  member_bot_ids: [binding.botId],
  state: "active",
};
const message = {
  id: id(),
  channel_id: binding.channelId,
  actor_kind: "human",
  actor_id: binding.ownerId,
  body: job.instruction,
  position: 10,
  routing: "queued",
};
const receipt = {
  id: id(),
  cause_message_id: message.id,
  target_bot_id: binding.botId,
  kind: "dispatch",
  origin_kind: "channel",
  parent_job_id: null,
  source_bot_id: null,
  topic_id: id(),
  thread_id: id(),
  status: "completed",
};
const reply = {
  id: id(),
  channel_id: binding.channelId,
  actor_kind: "bot",
  actor_id: binding.botId,
  body: "Proposta sintética",
  position: 60,
  cause_message_id: message.id,
  receipt_id: receipt.id,
  routing: "delivered",
};
const signal = new AbortController().signal;
function localGateway(
  origin: string,
  overrides: Partial<OrgAgentsHttpOptions> = {},
) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  try {
    return orgAgentsHttpGateway({
      origin,
      tenantId: binding.tenantId,
      ownerId: binding.ownerId,
      token: () => "synthetic-test-token",
      testOnlyAllowLoopbackHttp: true,
      ...overrides,
    });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
}
async function server(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
) {
  const http = createServer((req, res) => {
    void Promise.resolve(handler(req, res)).catch(() => res.destroy());
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  assert.ok(address && typeof address !== "string");
  return {
    origin: "http://127.0.0.1:" + address.port,
    close: async () => {
      http.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        http.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}
async function body(req: IncomingMessage) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}

test("HTTP sintético: retry idempotente, resultado tardio e paginação com recibo correlacionado", async () => {
  const bodies: unknown[] = [];
  let lost = true,
    complete = false,
    historyCalls = 0;
  const commands = new Set<string>();
  const lab = await server(async (req, res) => {
    assert.equal(req.headers.authorization, "Bearer synthetic-test-token");
    if (req.method === "POST") {
      const value = await body(req);
      bodies.push(value);
      commands.add(value.idempotency_key);
      if (lost) {
        lost = false;
        req.socket.destroy();
        return;
      }
      json(res, { message, receipts: [receipt] }, 201);
      return;
    }
    if (!req.url!.includes("/messages")) {
      json(res, channel);
      return;
    }
    historyCalls++;
    if (!complete) {
      json(res, {
        messages: [message],
        receipts: [{ ...receipt, status: "running" }],
        has_more: false,
      });
      return;
    }
    const after = new URL(req.url!, lab.origin).searchParams.get("after");
    if (after === "9") {
      json(res, {
        messages: [message, { ...message, id: id(), position: 59 }],
        receipts: [receipt],
        has_more: true,
      });
      return;
    }
    assert.equal(after, "59");
    json(res, { messages: [reply], receipts: [], has_more: false });
  });
  try {
    const api = localGateway(lab.origin);
    const port = orgAgentsPort({
      authorize: async () => binding,
      gateway: () => api,
    });
    assert.equal((await port.run(job, signal)).kind, "uncertain");
    const first = await port.run(job, signal);
    assert.equal(first.kind, "pending");
    assert.equal(first.receiptId, receipt.id);
    assert.equal(historyCalls, 0);
    const running = await port.run(job, signal, first.cursor);
    assert.equal(running.kind, "pending");
    complete = true;
    assert.deepEqual(await port.run(job, signal, first.cursor), {
      kind: "proposal",
      text: reply.body,
      revision: job.revision,
      commandId: job.commandId,
      receiptId: receipt.id,
    });
    assert.equal(commands.size, 1);
    assert.deepEqual(bodies[0], bodies[1]);
    assert.equal(bodies.length, 2);
    assert.equal(historyCalls, 3);
  } finally {
    await lab.close();
  }
});

test("HTTP sintético: revogação e recibo de outra causa nunca entregam proposta", async () => {
  let allowed = true,
    mismatch = false;
  const lab = await server(async (req, res) => {
    if (req.method === "POST") {
      await body(req);
      json(res, { message, receipts: [receipt] }, 201);
      return;
    }
    if (!req.url!.includes("/messages")) {
      json(res, channel);
      return;
    }
    if (!mismatch) allowed = false;
    json(res, {
      messages: [reply],
      receipts: [
        { ...receipt, cause_message_id: mismatch ? id() : message.id },
      ],
      has_more: false,
    });
  });
  try {
    const api = localGateway(lab.origin);
    const port = orgAgentsPort({
      authorize: async () => (allowed ? binding : null),
      gateway: () => api,
    });
    const admitted = await port.run(job, signal);
    assert.equal(admitted.kind, "pending");
    assert.equal((await port.run(job, signal, admitted.cursor)).kind, "denied");
    allowed = true;
    mismatch = true;
    assert.equal(
      (await port.run(job, signal, admitted.cursor)).kind,
      "uncertain",
    );
  } finally {
    await lab.close();
  }
});

test("cliente rejeita origens/paths e HTTP fora do opt-in de teste", async () => {
  const config = {
    tenantId: binding.tenantId,
    ownerId: binding.ownerId,
    token: () => "synthetic",
  };
  for (const origin of [
    "http://example.org",
    "https://example.org/api",
    "https://u:p@example.org",
    "https://example.org/?secret=x",
    "https://example.org/#x",
    "https://example.org/a/..",
  ])
    assert.throws(
      () => orgAgentsHttpGateway({ ...config, origin }),
      /configuration/,
    );
  assert.throws(
    () => orgAgentsHttpGateway({ ...config, origin: "http://127.0.0.1:1" }),
    /configuration/,
  );
  assert.throws(() => localGateway("http://localhost:1"), /configuration/);
  const environment = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.throws(
      () =>
        orgAgentsHttpGateway({
          ...config,
          origin: "http://127.0.0.1:1",
          testOnlyAllowLoopbackHttp: true,
        }),
      /configuration/,
    );
  } finally {
    if (environment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = environment;
  }
  let calls = 0;
  const api = orgAgentsHttpGateway({
    ...config,
    origin: "https://example.org",
    fetch: async () => {
      calls++;
      return Response.json({});
    },
  });
  for (const path of [
    "https://other.invalid",
    "//other.invalid",
    "/api/../private",
    "/api/persistent-channels/" +
      binding.channelId +
      "/messages?after=0&limit=999",
  ])
    await assert.rejects(
      api.request(path, { method: "GET", signal }),
      /unavailable/,
    );
  assert.equal(calls, 0);
});

test("HTTP sintético: bloqueia redirect, limite de bytes, transporte e corpo lento", async () => {
  let mode = "redirect",
    sink = 0;
  const lab = await server((req, res) => {
    if (req.url === "/sink") {
      sink++;
      json(res, {});
      return;
    }
    if (mode === "redirect") {
      res.writeHead(302, { location: "/sink" });
      res.end();
      return;
    }
    if (mode === "limit") {
      json(res, { data: "x".repeat(5000) });
      return;
    }
    if (mode === "transport") {
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.write("{");
  });
  try {
    const path = "/api/persistent-channels/" + binding.channelId;
    const api = localGateway(lab.origin, {
      timeoutMs: 150,
      maxResponseBytes: 1024,
    });
    await assert.rejects(
      api.request(path, { method: "GET", signal }),
      /unavailable/,
    );
    assert.equal(sink, 0);
    for (mode of ["limit", "transport", "slow"])
      await assert.rejects(
        api.request(path, { method: "GET", signal }),
        /unavailable/,
      );
    const credentials = localGateway(lab.origin, {
      token: async () => {
        throw new Error("SECRET_SYNTHETIC_MUST_NOT_LEAK");
      },
    });
    await assert.rejects(
      credentials.request(path, { method: "GET", signal }),
      (error) => error instanceof Error && !error.message.includes("SECRET"),
    );
    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      api.request(path, { method: "GET", signal: aborted.signal }),
      /unavailable/,
    );
  } finally {
    await lab.close();
  }
});

test("timeout cobre callback de token e fetch injetável sem expor credencial", async () => {
  let release: (value: string) => void = () => {};
  const token = new Promise<string>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const gateway = orgAgentsHttpGateway({
    origin: "https://example.invalid",
    tenantId: binding.tenantId,
    ownerId: binding.ownerId,
    timeoutMs: 10,
    token: () => token,
    fetch: async () => {
      calls++;
      return Response.json({});
    },
  });
  await assert.rejects(
    gateway.request("/api/persistent-channels/" + binding.channelId, {
      method: "GET",
      signal,
    }),
    /unavailable/,
  );
  release("synthetic-late-token");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(calls, 0);
  const trusted = orgAgentsHttpGateway({
    origin: "https://example.invalid",
    tenantId: binding.tenantId,
    ownerId: binding.ownerId,
    token: () => "synthetic",
    fetch: async (url, options) => {
      assert.equal(
        url,
        "https://example.invalid/api/persistent-channels/" + binding.channelId,
      );
      assert.equal(options?.redirect, "error");
      assert.equal(options?.credentials, "omit");
      return Response.json({ ok: true });
    },
  });
  assert.deepEqual(
    await (
      await trusted.request("/api/persistent-channels/" + binding.channelId, {
        method: "GET",
        signal,
      })
    ).json(),
    { ok: true },
  );
});

test("retoma após 200 mensagens sem reenviar e reconfirma a origem antes da leitura", async () => {
  const offsets: number[] = [];
  let posts = 0,
    wrong = false;
  const lab = await server(async (req, res) => {
    if (req.method === "POST") {
      posts++;
      await body(req);
      return json(res, { message, receipts: [receipt] }, 201);
    }
    if (!req.url!.includes("/messages")) return json(res, channel);
    const after = Number(
      new URL(req.url!, lab.origin).searchParams.get("after"),
    );
    offsets.push(after);
    const messages = Array.from({ length: 50 }, (_, i) => {
      const position = after + i + 1;
      if (position === 10) return message;
      if (position === 253) return { ...reply, position };
      return { ...message, position, id: id(), body: "outra mensagem" };
    });
    json(res, {
      messages,
      receipts:
        after === 9 ? [wrong ? { ...receipt, thread_id: id() } : receipt] : [],
      has_more: true,
    });
  });
  try {
    const connect = () =>
      orgAgentsPort({
        authorize: async () => binding,
        gateway: () => localGateway(lab.origin),
      });
    const admitted = await connect().run(job, signal);
    assert.equal(admitted.kind, "pending");
    const first = await connect().run(job, signal, admitted.cursor);
    assert.equal(first.kind, "pending");
    assert.equal(first.cursor.after, 209);
    const saved = JSON.parse(JSON.stringify(first.cursor));
    assert.ok(!JSON.stringify(saved).includes(job.instruction));
    assert.equal(
      (await connect().run({ ...job, commandId: id() }, signal, saved)).kind,
      "uncertain",
    );
    wrong = true;
    assert.equal((await connect().run(job, signal, saved)).kind, "uncertain");
    wrong = false;
    const result = await connect().run(job, signal, saved);
    assert.equal(result.kind, "proposal");
    assert.equal(result.text, reply.body);
    assert.equal(posts, 1);
    assert.deepEqual(offsets, [9, 59, 109, 159, 9, 9, 209]);
  } finally {
    await lab.close();
  }
});
