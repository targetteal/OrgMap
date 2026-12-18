import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { connectRecord, type RecordView } from "./RecordSync";
import { recordPath } from "./RecordContext";
import { encode, hydrate, type Outbox } from "./model";
import type { Batch } from "./DraftJournal";

const notFound = { code: "RESOURCE_NOT_FOUND" };
const denied = { code: "ACTION_DENIED" };

function fixture(send?: (data: string, key: string) => Promise<void>) {
  const server = new Y.Doc();
  const draft = new Map<string, Batch>();
  const reads: (string | undefined)[] = [];
  const writes: string[] = [];
  const box: Outbox = { queued: [] };
  const states: RecordView[] = [];
  let revision = "initial";
  let readError: { code: string } | undefined;
  let attemptsToAcknowledge = 0;
  const record = connectRecord({
    read: async (previous) => {
      reads.push(previous);
      if (readError) throw readError;
      return {
        revision,
        updates:
          previous === revision ? [] : [encode(Y.encodeStateAsUpdate(server))],
      };
    },
    send: async (data, key) => {
      writes.push(key);
      await send?.(data, key);
      hydrate(server, [data]);
      revision = "saved";
    },
    parentAcknowledged: async () => {
      attemptsToAcknowledge++;
      return true;
    },
    publish: (state) => states.push(state),
    status: () => {},
    backup: () => {},
    box,
    journal: {
      restore: async () => [...draft.values()],
      put: async (batch) => {
        draft.set(batch.key, batch);
      },
      ack: async (key) => {
        draft.delete(key);
      },
      close: () => {},
    },
  });
  return {
    ...record,
    server,
    draft,
    reads,
    writes,
    states,
    attempts: () => attemptsToAcknowledge,
    failRead: (error?: { code: string }) => {
      readError = error;
    },
    bump: () => {
      revision += "+";
    },
    doc: () => {
      const view = states.at(-1);
      assert.equal(view?.state, "ready");
      return view.doc;
    },
  };
}

test("record paths depend on ancestry, collection and row, up to eight levels", () => {
  const first = recordPath(undefined, "A", "B");
  assert.equal(first, "a.b");
  assert.equal(recordPath(first, "C", "D"), "a.b.c.d");
  assert.notEqual(recordPath(first, "C", "D"), recordPath(undefined, "C", "D"));
  const deepest = Array.from({ length: 7 }).reduce<string | undefined>(
    (parent) => recordPath(parent, "C", "D"),
    first,
  );
  assert.equal(deepest?.split(".").length, 16);
  assert.equal(recordPath(deepest, "E", "F"), undefined);
});

test("does not create a record on read and tolerates an unacknowledged parent", async (t) => {
  const record = fixture();
  t.after(() => {
    record.close();
    record.server.destroy();
  });
  record.failRead(notFound);
  await record.refresh();
  assert.deepEqual(record.states, []);
  assert.deepEqual(record.writes, []);
  record.failRead();
  await record.refresh();
  assert.equal(record.attempts(), 2);
  assert.equal(record.doc().getXmlFragment("default").length, 0);
  assert.deepEqual(record.writes, []);
});

test("persists local edits, and conditionally hydrates remote ones without resending them", async (t) => {
  const record = fixture();
  t.after(() => {
    record.close();
    record.server.destroy();
  });
  await record.refresh();
  record.doc().getText("example").insert(0, "pauta");
  assert.equal(await record.acknowledged(), true);
  assert.equal(record.server.getText("example").toString(), "pauta");
  assert.equal(record.draft.size, 0);

  record.server.getText("example").insert(5, " nova");
  record.bump();
  await record.refresh();
  await record.refresh();
  assert.deepEqual(record.reads, [undefined, "initial", "saved+"]);
  assert.equal(record.doc().getText("example").toString(), "pauta nova");
  assert.equal(record.writes.length, 1);
});

test("revocation removes the editor while retaining a pending draft for review", async (t) => {
  const record = fixture(async () => {
    throw { code: "NETWORK_ERROR" };
  });
  t.after(() => {
    record.close();
    record.server.destroy();
  });
  await record.refresh();
  const doc = record.doc();
  doc.getText("example").insert(0, "rascunho");
  assert.equal(await record.acknowledged(), false);
  assert.equal(record.draft.size, 1);
  record.failRead(denied);
  await record.refresh();
  assert.deepEqual(record.states.at(-1), {
    state: "unavailable",
    hasDraft: true,
  });
  assert.equal(doc.isDestroyed, true);
  assert.equal(record.draft.size, 1);
  assert.equal(record.writes.length, 1);
});

test("closing immediately after typing still sends and acknowledges the last edit", async (t) => {
  let notifySend!: () => void;
  const sent = new Promise<void>((resolve) => {
    notifySend = resolve;
  });
  const record = fixture(async () => {
    notifySend();
  });
  t.after(() => {
    record.close();
    record.server.destroy();
  });
  await record.refresh();
  record.doc().getText("example").insert(0, "última edição");
  record.close();
  await sent;
  // The writer settles the send and removes the staged batch afterwards.
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(record.server.getText("example").toString(), "última edição");
  assert.equal(record.draft.size, 0);
});

test("write permission can be denied while the record remains readable", async (t) => {
  const record = fixture(async () => {
    throw denied;
  });
  t.after(() => {
    record.close();
    record.server.destroy();
  });
  await record.refresh();
  record.doc().getText("example").insert(0, "edição sem confirmação");
  assert.equal(await record.acknowledged(), false);
  await record.refresh();
  assert.equal(
    record.doc().getText("example").toString(),
    "edição sem confirmação",
  );
  assert.equal(record.draft.size, 1);
  assert.equal(record.writes.length, 1);
});
