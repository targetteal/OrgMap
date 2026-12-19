import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { PoolClient } from "pg";
import {
  LumeHistory,
  privateScope,
  type SavedTurn,
} from "../../server/modules/lume/history.js";
import type { Ctx } from "../../server/src/runtime.js";

const root = await mkdtemp(join(tmpdir(), "orgmap-lume-history-"));
after(async () => {
  await rm(root, { recursive: true, force: true });
});

function ctx(org: string, account: string, member: string): Ctx {
  return {
    c: {} as PoolClient,
    org: { id: org },
    account: { id: account },
    member: { id: member },
    mode: "read",
  };
}

function turn(question: string, at: string): SavedTurn {
  return { question, answer: `r:${question}`, context: "ctx", done: true, at };
}

test("privateScope é estável, deriva de org/conta/membro e separa escopos", async () => {
  const base = ctx("org-a", "acc-a", "mem-a");
  const scope = privateScope(base);
  assert.match(scope, /^[a-f0-9]{64}$/);
  assert.equal(scope, privateScope(ctx("org-a", "acc-a", "mem-a")));
  assert.equal(
    scope,
    createHash("sha256")
      .update(JSON.stringify(["org-a", "acc-a", "mem-a"]))
      .digest("hex"),
  );
  const variants = [
    privateScope(ctx("org-b", "acc-a", "mem-a")),
    privateScope(ctx("org-a", "acc-b", "mem-a")),
    privateScope(ctx("org-a", "acc-a", "mem-b")),
  ];
  for (const other of variants) {
    assert.notEqual(other, scope);
    assert.match(other, /^[a-f0-9]{64}$/);
  }
  assert.equal(new Set([scope, ...variants]).size, 4);
  assert.notEqual(
    privateScope(ctx("org-a", "acc-b", "mem-c")),
    privateScope(ctx("org-a", "acc-c", "mem-b")),
  );

  const directory = join(root, "separation");
  const history = new LumeHistory(directory);
  const scopes = [scope, ...variants];
  for (const [i, s] of scopes.entries()) {
    await history.append(s, "chat", 0, turn(`pergunta-${i}`, `2026-01-0${i + 1}T10:00:00.000Z`));
  }
  for (const [i, s] of scopes.entries()) {
    const book = await history.load(s);
    assert.equal(book.chats.length, 1);
    assert.equal(book.chats[0].messages.length, 1);
    assert.equal(book.chats[0].messages[0].question, `pergunta-${i}`);
  }
});

test("concorrência com versão conflitante: apenas um ganha e os demais recebem STALE_CHAT", async () => {
  const directory = join(root, "concurrency");
  const history = new LumeHistory(directory);
  const scope = privateScope(ctx("org-x", "acc-x", "mem-x"));
  const attempts = Array.from({ length: 6 }, (_, i) =>
    history.append(scope, "conversa", 0, turn(`tentativa-${i}`, `2026-02-0${i + 1}T10:00:00.000Z`)),
  );
  const results = await Promise.allSettled(attempts);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter(
    (r): r is PromiseRejectedResult => r.status === "rejected",
  );
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, attempts.length - 1);
  for (const failure of rejected) {
    assert.match(String(failure.reason instanceof Error ? failure.reason.message : failure.reason), /STALE_CHAT/);
  }
  const book = await history.load(scope);
  assert.equal(book.chats.length, 1);
  assert.equal(book.chats[0].id, "conversa");
  assert.equal(book.chats[0].version, 1);
  assert.equal(book.chats[0].messages.length, 1);
  assert.equal(book.chats[0].updated, book.chats[0].messages[0].at);
});

test("edição que falha conserva o livro e não envenena a fila de escrita", async () => {
  const directory = join(root, "failing-edit");
  const history = new LumeHistory(directory);
  const scope = privateScope(ctx("org-f", "acc-f", "mem-f"));
  await history.append(scope, "chat-a", 0, turn("inicial", "2026-03-01T10:00:00.000Z"));
  const before = await history.load(scope);

  await assert.rejects(
    history.edit(scope, (book) => {
      book.chats[0].messages.push(turn("parcial", "2026-03-02T10:00:00.000Z"));
      book.chats[0].version = 99;
      throw Error("ABORT_EDIT");
    }),
    /ABORT_EDIT/,
  );
  assert.deepEqual(await history.load(scope), before);

  await assert.rejects(
    history.append(scope, "chat-a", 0, turn("stale", "2026-03-03T10:00:00.000Z")),
    /STALE_CHAT/,
  );
  assert.deepEqual(await history.load(scope), before);

  await history.append(scope, "chat-a", 1, turn("seguinte", "2026-03-04T10:00:00.000Z"));
  const afterBook = await history.load(scope);
  assert.equal(afterBook.chats[0].version, 2);
  assert.equal(afterBook.chats[0].messages.length, 2);
  assert.equal(afterBook.chats[0].messages[1].question, "seguinte");
});

test("ordem das conversas: a mais recentemente atualizada fica na frente sem duplicar", async () => {
  const directory = join(root, "ordering");
  const history = new LumeHistory(directory);
  const scope = privateScope(ctx("org-o", "acc-o", "mem-o"));

  await history.append(scope, "a", 0, {
    ...turn("a1", "2026-04-01T10:00:00.000Z"),
    links: [{ kind: "role", id: "R1" }],
    record: { kind: "tension", id: "T1" },
  });
  await history.append(scope, "b", 0, turn("b1", "2026-04-01T11:00:00.000Z"));
  let book = await history.load(scope);
  assert.deepEqual(book.chats.map((c) => c.id), ["b", "a"]);

  await history.append(scope, "a", 1, turn("a2", "2026-04-01T12:00:00.000Z"));
  book = await history.load(scope);
  assert.deepEqual(book.chats.map((c) => c.id), ["a", "b"]);
  assert.equal(book.chats.length, 2);
  assert.equal(book.chats[0].version, 2);
  assert.equal(book.chats[0].messages.length, 2);
  assert.deepEqual(book.chats[0].messages[0].links, [{ kind: "role", id: "R1" }]);
  assert.deepEqual(book.chats[0].messages[0].record, { kind: "tension", id: "T1" });
  assert.equal(book.chats[0].updated, "2026-04-01T12:00:00.000Z");
  assert.equal(book.chats[1].updated, "2026-04-01T11:00:00.000Z");

  await history.append(scope, "b", 1, turn("b2", "2026-04-01T13:00:00.000Z"));
  book = await history.load(scope);
  assert.deepEqual(book.chats.map((c) => c.id), ["b", "a"]);
  assert.equal(book.chats.length, 2);
});

test("escopo inválido é rejeitado sem criar ou alterar arquivos", async () => {
  const directory = join(root, "invalid-scope");
  const history = new LumeHistory(directory);
  const invalid = [
    "",
    "../escape",
    "..",
    "a".repeat(63),
    "a".repeat(65),
    "A".repeat(64),
    "g".repeat(64),
    `${"a".repeat(64)}/../escape`,
    `${"a".repeat(64)}.json`,
    "a/b",
  ];
  for (const scope of invalid) {
    await assert.rejects(history.load(scope), /Invalid scope/);
    await assert.rejects(history.edit(scope, () => {}), /Invalid scope/);
    await assert.rejects(
      history.append(scope, "chat", 0, turn("x", "2026-05-01T10:00:00.000Z")),
      /Invalid scope/,
    );
  }
  const entries = await readdir(root);
  assert.equal(entries.includes("invalid-scope"), false);
});

test("arquivos privados usam 0600, diretório 0700 e não deixam temporários", async () => {
  const directory = join(root, "permissions");
  const history = new LumeHistory(directory);
  const scope = privateScope(ctx("org-p", "acc-p", "mem-p"));
  await history.append(scope, "chat", 0, turn("p", "2026-06-01T10:00:00.000Z"));

  const file = join(directory, `${scope}.json`);
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(directory), [`${scope}.json`]);
});
