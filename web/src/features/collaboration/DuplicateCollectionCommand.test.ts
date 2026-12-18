import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  duplicateCollectionCommand,
  focusCollectionCopy,
  UnsavedCollectionError,
} from "./DuplicateCollectionCommand";

const collectionId = "11111111-1111-4111-8111-111111111111";
const copyId = "22222222-2222-4222-8222-222222222222";
test("duplication waits for page acknowledgement, then checks all record writes", async () => {
  let resolve!: (ok: boolean) => void;
  let saved = false,
    requests = 0;
  const command = duplicateCollectionCommand({
    collectionId,
    acknowledged: () =>
      new Promise<boolean>((done) => {
        resolve = done;
      }),
    saved: () => saved,
    current: () => true,
    post: async () => {
      requests++;
      return { id: copyId, records: 2 };
    },
  });
  const flight = command.execute();
  assert.equal(requests, 0);
  resolve(true);
  await assert.rejects(flight, UnsavedCollectionError);
  assert.equal(requests, 0);
  saved = true;
  const next = command.execute();
  resolve(false);
  await assert.rejects(next, UnsavedCollectionError);
  assert.equal(requests, 0);
});

test("uncertain retries keep the same payload and key; simultaneous clicks share a flight", async () => {
  const sent: { body: unknown; key: string }[] = [];
  const parentPath = collectionId + "." + copyId;
  const command = duplicateCollectionCommand({
    collectionId,
    parentPath,
    acknowledged: async () => true,
    saved: () => true,
    current: () => true,
    post: async (body, key) => {
      sent.push({ body, key });
      if (sent.length === 1) throw Error("response lost after commit");
      return { id: copyId, records: 3 };
    },
  });
  const first = command.execute();
  assert.equal(command.execute(), first);
  await assert.rejects(first);
  assert.deepEqual(await command.execute(), { id: copyId, records: 3 });
  assert.deepEqual(sent[0], sent[1]);
  assert.deepEqual(sent[0].body, { collectionId, parentPath });
  await command.execute();
  assert.notEqual(sent[1].key, sent[2].key);
});

test("root requests omit parentPath and stale pages never issue or receive a result", async () => {
  let current = false,
    requests = 0;
  const command = duplicateCollectionCommand({
    collectionId,
    acknowledged: async () => true,
    saved: () => true,
    current: () => current,
    post: async (body) => {
      requests++;
      assert.deepEqual(body, { collectionId });
      current = false;
      return { id: copyId, records: 0 };
    },
  });
  assert.equal(await command.execute(), undefined);
  assert.equal(requests, 0);
  current = true;
  assert.equal(await command.execute(), undefined);
  assert.equal(requests, 1);
});

test("definitive capacity errors allow a new attempt, malformed responses keep the original key", async () => {
  const keys: string[] = [];
  const command = duplicateCollectionCommand({
    collectionId,
    acknowledged: async () => true,
    saved: () => true,
    current: () => true,
    post: async (_body, key) => {
      keys.push(key);
      if (keys.length === 1)
        throw Object.assign(Error("capacity"), { code: "DOMAIN_INVARIANT" });
      if (keys.length === 2) return { id: "bad response", records: 0 };
      return { id: copyId, records: 0 };
    },
  });
  await assert.rejects(command.execute());
  await assert.rejects(command.execute());
  await command.execute();
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[1], keys[2]);
});

test("focus waits for the new title in its own editor, and cleanup cancels stale focus", async () => {
  const dom = new JSDOM(
    '<main><div id="source"></div><div id="other"></div></main>',
  );
  const previous = globalThis.MutationObserver;
  globalThis.MutationObserver = dom.window.MutationObserver;
  try {
    const source = dom.window.document.getElementById("source")!;
    const other = dom.window.document.getElementById("other")!;
    other.innerHTML = `<div data-search-collection="${copyId}"><input class="collab-collection-title"></div>`;
    const stop = focusCollectionCopy(source, copyId);
    assert.equal(dom.window.document.activeElement, dom.window.document.body);
    source.innerHTML = other.innerHTML;
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(
      dom.window.document.activeElement,
      source.querySelector("input"),
    );
    stop();
    source.innerHTML = "";
    const cancel = focusCollectionCopy(source, copyId);
    cancel();
    source.innerHTML = other.innerHTML;
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(dom.window.document.activeElement, dom.window.document.body);
  } finally {
    globalThis.MutationObserver = previous;
    dom.window.close();
  }
});
