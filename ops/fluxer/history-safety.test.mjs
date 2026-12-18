import { test } from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { importHistory } from "./history.mjs";
import { adoptExisting, exportRooms } from "./history-export.mjs";

const one = {
  id: "a",
  channel: "c",
  author: "Ana",
  text: "Olá",
  sourceUrl: "http://localhost/channels/c/a",
};
const second = { ...one, id: "b", sourceUrl: "http://localhost/channels/c/b" };
const withState = (t) => {
  const folder = mkdtempSync(join(tmpdir(), "orgmap-history-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, "state.json");
};
test("rejects ambiguous or incomplete imports before any write", async (t) => {
  let writes = 0;
  for (const bad of [
    { ...one },
    { ...second, replyTo: "z" },
    { ...second, channel: "unknown" },
    { ...second, kind: "topic", title: "  " },
    { ...second, topic: "a" },
  ]) {
    const stateFile = withState(t);
    await assert.rejects(
      importHistory({
        records: [one, bad],
        guild: "1",
        channels: { c: "10" },
        stateFile,
        call: async () => {
          writes++;
          return { id: "1" };
        },
      }),
    );
  }
  assert.equal(writes, 0);
});
test("a receipt from another channel remains pending", async (t) => {
  const stateFile = withState(t);
  await assert.rejects(
    importHistory({
      records: [one],
      guild: "1",
      channels: { c: "10" },
      stateFile,
      call: async () => ({ id: "1", channel_id: "99" }),
    }),
    /Recibo/,
  );
  assert.equal(JSON.parse(readFileSync(stateFile)).pending.id, one.id);
});
test("adoption requires matching source and destination channels", () => {
  const args = {
    record: one,
    sourceUrl: one.sourceUrl,
    targetUrl: "http://localhost:18780/channels/1/10/3",
    expectedOrigin: "http://localhost:18780",
    expectedPublisherId: "22", expectedGuildId: "1", expectedChannelId: "10",
    message: {
      author: {id:"22"}, id: "3",
      channel_id: "99",
      content: one.text + " " + one.sourceUrl,
    },
  };
  assert.throws(
    () => adoptExisting({ ...args, state: { items: {} } }),
    /confere/,
  );
});
test("export rejects removed parents and truncated history and forbids redirects", async () => {
  const source = { id: "a", authorId: "m", text: "Olá" };
  for (const data of [
    { messages: [source], older: { offset: 128 } },
    {
      messages: [
        { ...source, removed: true },
        { ...source, id: "b", parentId: "a" },
      ],
    },
  ]) {
    let redirect;
    await assert.rejects(
      exportRooms({
        base: "http://localhost:18789",
        org: "/organizations/o",
        rooms: [{ id: "c" }],
        cookie: "qa",
        origin: "http://qa.orgmap.localhost:5289",
        fetcher: async (_, opts) => {
          redirect = opts.redirect;
          return { ok: true, json: async () => ({ data }) };
        },
      }),
    );
    assert.equal(redirect, "error");
  }
});

const topic = { ...one, kind: "topic", title: "Plano" };
const reply = { ...second, topic: one.id, replyTo: one.id };
for (const records of [[topic, reply], [reply]]) {
  test(
    "forum move rejects " +
      (records.length === 2 ? "full replay" : "incremental replies") +
      " before publication",
    async (t) => {
      const stateFile = withState(t);
      const ops = [];
      const args = {
        guild: "1",
        channels: { c: "10" },
        stateFile,
        call: async (method, path) => {
          ops.push([method, path]);
          return { id: "11", parent_id: "10" };
        },
      };
      await importHistory({ ...args, records: [topic] });
      await assert.rejects(
        importHistory({ ...args, channels: { c: "12" }, records }),
        /Destino alterado/,
      );
      assert.equal(ops.length, 1);
    },
  );
}
test("member replies cannot cross guilds through a previously saved parent", async (t) => {
  const stateFile = withState(t);
  let writes = 0;
  const args = {
    guild: "1",
    channels: { c: "10" },
    stateFile,
    call: async () => {
      writes++;
      return { id: "11" };
    },
  };
  await importHistory({ ...args, records: [one] });
  await assert.rejects(
    importHistory({
      ...args,
      guild: "2",
      records: [{ ...second, replyTo: "a" }],
    }),
    /Destino alterado/,
  );
  assert.equal(writes, 1);
});
test("before posting a partial batch check every existing parent", async (t) => {
  const stateFile = withState(t);
  let writes = 0;
  const args = {
    guild: "1",
    channels: { c: "10" },
    stateFile,
    call: async () => {
      writes++;
      return { id: "11" };
    },
  };
  await importHistory({ ...args, records: [one] });
  await assert.rejects(
    importHistory({
      ...args,
      channels: { c: "20" },
      records: [
        { ...one, id: "z" },
        { ...second, replyTo: "a" },
      ],
    }),
  );
  assert.equal(writes, 1);
});
test("legacy forum receipts require a verified upstream guild and parent", async (t) => {
  const stateFile = withState(t);
  const args = { guild: "1", channels: { c: "10" }, stateFile };
  const old = await importHistory({
    ...args,
    records: [topic],
    call: async () => ({ id: "11" }),
  });
  delete old.items.a.forumId;
  delete old.items.a.sourceChannel;
  writeFileSync(stateFile, JSON.stringify(old));
  for (const remote of [
    { id: "11", parent_id: "10", guild_id: "2" },
    { id: "11", parent_id: "20", guild_id: "1" },
    { id: "22", parent_id: "10", guild_id: "1" },
  ]) {
    await assert.rejects(
      importHistory({
        ...args,
        records: [reply],
        call: async (method) => {
          assert.equal(method, "GET");
          return remote;
        },
      }),
      /Destino alterado/,
    );
  }
  let reads = 0;
  const verified = await importHistory({
    ...args,
    records: [topic],
    call: async (method, path) => {
      assert.equal(method, "GET");
      assert.equal(path, "/channels/11");
      reads++;
      return { id: "11", parent_id: "10", guild_id: "1" };
    },
  });
  assert.deepEqual(verified, old);
  assert.equal(reads, 1);
});

test("only one import can publish through the same state file at once", async (t) => {
  const stateFile = withState(t);
  let sends = 0;
  const args = {
    records: [one, { ...second, replyTo: "a" }],
    stateFile,
    guild: "1",
    channels: { c: "10" },
    call: async (method, path, body) => ({ id: String(++sends), message_reference: body.message_reference }),
  };
  await importHistory({ ...args, records: [one] });
  sends = 0;
  const results = await Promise.allSettled([
    importHistory(args),
    importHistory(args),
  ]);
  assert.equal(sends, 1);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.match(
    results.find((x) => x.status === "rejected").reason.message,
    /em uso/,
  );
  await importHistory(args);
  assert.equal(sends, 1);
});

test("replaying old replies never pings the original author", async (t) => {
  const stateFile = withState(t);
  const calls = [];
  await importHistory({
    records: [one, { ...second, replyTo: "a" }],
    stateFile,
    guild: "1",
    channels: { c: "10" },
    call: async (method, url, body) => {
      calls.push(body);
      return { id: String(calls.length), message_reference: body.message_reference };
    },
  });
  assert.deepEqual(calls[1].allowed_mentions, {
    parse: [],
    replied_user: false,
  });
});
test("a completed concurrent write during a legacy check cannot be overwritten", async (t) => {
  const stateFile = withState(t);
  const args = { stateFile, guild: "1", channels: { c: "10" } };
  const map = await importHistory({
    ...args,
    records: [topic],
    call: async () => ({ id: "11" }),
  });
  delete map.items.a.forumId;
  writeFileSync(stateFile, JSON.stringify(map));
  const changed = JSON.stringify({ ...map, pending: { id: "other" } });
  await assert.rejects(
    importHistory({
      ...args,
      records: [reply],
      call: async (method) => {
        assert.equal(method, "GET");
        writeFileSync(stateFile, changed);
        return { id: "11", parent_id: "10", guild_id: "1" };
      },
    }),
    /alterado durante/,
  );
  assert.equal(readFileSync(stateFile, "utf8"), changed);
});

test("adoption binds exact historical text to the trusted publisher and destination", () => {
  const args = {
    record: one,
    sourceUrl: one.sourceUrl,
    targetUrl: "http://localhost:18780/channels/1/10/3",
    expectedOrigin: "http://localhost:18780",
    expectedGuildId: "1",
    expectedChannelId: "10",
    expectedPublisherId: "22",
  };
  const message = {
    id: "3",
    author: { id: "22" },
    channel_id: "10",
    content: `${one.text}\n-# Histórico OrgMap · Ana · [Ver original](${one.sourceUrl})`,
  };
  for (const invalid of [
    { message: { ...message, author: { id: "33" } } },
    { message: { ...message, webhook_id: "99" } },
    { message: { ...message, channel_id: undefined } },
    { message: { ...message, content: "Outra versão " + message.content } },
    { message: { ...message, content: message.content.replace("Ana", "Bia") } },
    { message: { ...message, content: message.content + "!" } },
    { expectedGuildId: "2" },
    { expectedOrigin: "http://localhost:18781" },
    { record: {...one,kind:"topic"} },
    { expectedChannelId: "11" },
    { expectedPublisherId: undefined },
    { targetUrl: args.targetUrl + "?extra" },
    { targetUrl: args.targetUrl.replace("http:", "ftp:") },
  ]) {
    const state = { items: {} };
    assert.throws(() => adoptExisting({ ...args, message, state, ...invalid }), /confere/);
    assert.deepEqual(state.items, {});
  }
  for (const content of [
    message.content,
    `${one.text}\n-# Histórico do OrgMap · [Ver original](${one.sourceUrl})`,
  ]) {
    const state = { items: {} };
    adoptExisting({ ...args, state, message: { ...message, content } });
    assert.equal(state.items.a.messageId, "3");
  }
});

test("replay refuses a changed destination origin or URL before publishing replies", async (t) => {
  const stateFile = withState(t);
  let writes = 0;
  const args = {
    guild: "1",
    channels: { c: "10" },
    stateFile,
    call: async () => ({ id: String(++writes) }),
  };
  const state = await importHistory({ ...args, records: [one] });
  const original = state.items.a.targetUrl;
  for (const targetUrl of [
    original.replace("localhost", "other.invalid"),
    original.replace("18780", "18781"),
    original.replace("localhost", "user@localhost"),
    original + "?next=other",
    original + "#fragment",
  ]) {
    state.items.a.targetUrl = targetUrl;
    writeFileSync(stateFile, JSON.stringify(state));
    await assert.rejects(
      importHistory({ ...args, records: [{ ...second, replyTo: one.id }] }),
      /Destino alterado/,
    );
    assert.equal(writes, 1);
  }
});

test("a conflicting reply receipt stays pending and cannot be replayed", async (t) => {
  for (const message_reference of [
    { channel_id: "10", message_id: "99" },
    { channel_id: "20", message_id: "1" },
    { channel_id: "10", message_id: "1", guild_id: "2" },
    null,
  ]) {
    const stateFile = withState(t);
    let writes = 0;
    const args = {
      records: [one, { ...second, replyTo: one.id }],
      guild: "1",
      channels: { c: "10" },
      stateFile,
      call: async () =>
        ++writes === 1
          ? { id: "1", channel_id: "10" }
          : { id: "2", channel_id: "10", message_reference },
    };
    await assert.rejects(importHistory(args), /Recibo de mensagem inválido/);
    const saved = JSON.parse(readFileSync(stateFile));
    assert.equal(saved.pending.id, second.id);
    assert.equal(saved.items.a.messageId, "1");
    assert.equal(saved.items.b, undefined);
    await assert.rejects(importHistory(args), /Resultado de envio incerto/);
    assert.equal(writes, 2);
  }
});

test("missing reply references require a readback of that exact message", async (t) => {
  const valid = { id: "2", channel_id: "10", message_reference: { message_id: "1" } };
  for (const response of [
    valid,
    { ...valid, id: "3" },
    { ...valid, channel_id: "20" },
    { ...valid, message_reference: { message_id: "99" } },
    { id: "2", channel_id: "10" },
    null,
  ]) {
    const stateFile = withState(t);
    const methods = [];
    const args = {
      stateFile, guild: "1", channels: { c: "10" },
      records: [one, { ...second, replyTo: one.id }],
      call: async (method, path) => {
        methods.push(method);
        if (method === "POST") return { id: String(methods.length) };
        assert.equal(path, "/channels/10/messages/2");
        return response;
      },
    };
    if (response === valid) {
      assert.equal((await importHistory(args)).items.b.messageId, "2");
      await importHistory(args);
    } else {
      await assert.rejects(importHistory(args), /Recibo de mensagem inválido/);
      await assert.rejects(importHistory(args), /Resultado de envio incerto/);
    }
    assert.deepEqual(methods, ["POST", "POST", "GET"]);
  }
});

test("attachment bytes must match at the source and after sending, with no implicit retry", async (t) => {
  const stateFile = withState(t);
  const original = Buffer.from("pauta");
  const changed = Buffer.from("PAUTA");
  const sha256 = createHash("sha256").update(original).digest("hex");
  const attachment = { id: "a1", filename: "pauta.txt", contentType: "text/plain", size: original.length, sha256 };
  const records = [{ ...one, authorId: "source-author", attachments: [attachment] }];
  let uploads = 0;
  const args = {
    stateFile, records, channels: { c: "12" }, guild: "1",
    readSourceAttachment: async () => original,
    readTargetAttachment: async () => changed,
    call: async (method, _, body) => {
      if (method === "POST") {
        uploads++;
        const payload = JSON.parse(body.get("payload_json"));
        assert.deepEqual(payload.attachments, [{ id: 0, filename: attachment.filename }]);
        assert.deepEqual(Buffer.from(await body.get("files[0]").arrayBuffer()), original);
        return { id: "101", channel_id: "12" };
      }
      return { id: "101", channel_id: "12", attachments: [{ id: "201", filename: attachment.filename, size: original.length }] };
    },
  };
  await assert.rejects(importHistory({ ...args, readSourceAttachment: async () => changed }), /Arquivo divergente/);
  assert.equal(uploads, 0);
  await assert.rejects(importHistory(args), /Arquivo divergente/);
  assert.equal(uploads, 1);
  const persisted = JSON.parse(readFileSync(stateFile, "utf8"));
  assert.equal(persisted.pending.id, one.id);
  assert.deepEqual(persisted.items, {});
  await assert.rejects(importHistory(args), /Resultado de envio incerto/);
  assert.equal(uploads, 1);
});
