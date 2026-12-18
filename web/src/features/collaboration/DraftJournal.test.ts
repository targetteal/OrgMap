import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
  draftScope,
  sealDraft,
  openDraft,
  type Journal,
  type Batch,
} from "./DraftJournal";
import { writer, encode } from "./model";
import type { FeatureContext } from "../../feature-contract";

const c = {
  organizationId: "org",
  bootstrap: { membership: { id: "member" } },
  session: { account: { id: "user" }, csrfToken: crypto.randomUUID() },
} as unknown as FeatureContext;
test("a cópia local exige sessão, conta, membro, organização e sala de origem", async () => {
  const scope = await draftScope(c, "room");
  const batch = { data: "Conteúdo de trabalho", key: crypto.randomUUID() };
  const row = await sealDraft(scope, "one", batch);
  assert.deepEqual(await openDraft(scope, row), batch);
  for (const [context, room] of [
    [c, "different"],
    [{ ...c, organizationId: "other" }, "room"],
    [{ ...c, bootstrap: { membership: { id: "other" } } }, "room"],
    [{ ...c, session: { ...c.session, account: { id: "other" } } }, "room"],
    [
      { ...c, session: { ...c.session, csrfToken: crypto.randomUUID() } },
      "room",
    ],
  ] as [FeatureContext, string][]) {
    const other = await draftScope(context, room);
    await assert.rejects(openDraft(other, row));
    await assert.rejects(openDraft(other, { ...row, scope: other.scope }));
  }
  for (const edit of [
    { owner: "two" },
    { expires: 0 },
    { expires: row.expires + 1 },
    { key: "other" },
  ])
    await assert.rejects(openDraft(scope, { ...row, ...edit }));
  assert.ok(!Buffer.from(row.body).includes(batch.data));
});

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
test("restauração preserva lote, ordem e chave e aguarda revisão mesmo ao reconectar", async () => {
  const doc = new Y.Doc(),
    source = new Y.Doc(),
    pending: Batch[] = [];
  source.on("update", (data) =>
    pending.push({ data: encode(data), key: crypto.randomUUID() }),
  );
  source.getText().insert(0, "A");
  source.getText().insert(1, "B");
  const sent: Batch[] = [],
    ack: string[] = [];
  const journal: Journal = {
    restore: async () => pending,
    put: async () => {},
    ack: async (key) => {
      ack.push(key);
    },
    close() {},
  };
  const w = writer(
    async (data, key) => sent.push({ data, key }),
    () => {},
    { queued: [] },
    journal,
  );
  doc.on("update", w.push);
  w.recover(doc, await journal.restore());
  await w.flush();
  assert.equal(doc.getText().toString(), "AB");
  assert.deepEqual(sent, []);
  w.retry();
  await pause();
  assert.deepEqual(sent, pending);
  assert.deepEqual(
    ack,
    pending.map((v) => v.key),
  );
  assert.equal(w.dirty(), false);
  w.close();
  doc.destroy();
  source.destroy();
});

test("a confirmação anterior não limpa o lote seguinte e uma recusa bloqueia retentativas automáticas", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const saved: Batch[] = [],
    accepted: string[] = [],
    sent: string[] = [];
  const journal: Journal = {
    restore: async () => [],
    put: async (b) => {
      saved.push(b);
    },
    ack: async (k) => {
      accepted.push(k);
    },
    close() {},
  };
  const w = writer(
    async (data, key) => {
      assert.ok(saved.some((b) => b.key === key && b.data === data));
      sent.push(key);
      if (sent.length === 1) await gate;
      else throw { code: "ACTION_DENIED" };
    },
    () => {},
    { queued: [] },
    journal,
  );
  const doc = new Y.Doc();
  doc.on("update", w.push);
  doc.getText().insert(0, "A");
  const first = w.flush();
  await pause();
  doc.getText().insert(1, "B");
  await w.flush();
  assert.equal(saved.length, 2);
  assert.equal(sent.length, 1);
  release();
  await first;
  await pause();
  await w.flush();
  assert.equal(sent.length, 2);
  assert.deepEqual(accepted, [saved[0].key]);
  assert.equal(w.dirty(), true);
  w.close();
  doc.destroy();
});
