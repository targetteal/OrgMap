import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MemoryStore,
  memoryChange,
  type MemoryView,
} from "../../server/modules/lume/memory.js";

const ana = {
  org: "org",
  circleId: randomUUID(),
  scope: "ana-scope",
  memberId: "ana-id",
  name: "Ana",
  participant: true,
  sharedMode: false,
};
const bia = { ...ana, scope: "bia-scope", memberId: "bia-id", name: "Bia" };
const outsider = { ...bia, participant: false };
const screen = { ...ana, sharedMode: true };
const privateText = "Relato pessoal nº 438";
const remember = { action: "remember", text: privateText } as const;
const share = {
  action: "share",
  text: "Como decidimos as férias?",
  kind: "question",
} as const;
function version({ circleId, revision }: MemoryView) {
  return { circleId, revision };
}
async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "lume-memory-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, store: new MemoryStore(dir) };
}

test("strict commands cannot supply authors, source links, empty or oversized content", () => {
  const rev = { circleId: ana.circleId, revision: "a".repeat(64) };
  for (const extra of [
    { author: "Bia" },
    { authorId: ana.memberId },
    { memberId: bia.memberId },
    { id: randomUUID() },
    { sourceId: randomUUID() },
    { kind: "decision" },
    { text: "   " },
    { text: "x".repeat(601) },
  ])
    assert.equal(
      memoryChange.safeParse({ ...rev, ...share, ...extra }).success,
      false,
    );
  assert.equal(
    memoryChange.safeParse({ ...rev, ...remember, text: "x".repeat(600) })
      .success,
    true,
  );
});

test("private edits are invisible across members, circles, organizations, accounts and presentation mode", async (t) => {
  const { store, dir } = await setup(t);
  const peers = [
    bia,
    { ...ana, scope: "another-account" },
    { ...ana, memberId: "another-member" },
    { ...ana, org: "other" },
    { ...ana, circleId: randomUUID() },
    screen,
  ];
  const before = await Promise.all(peers.map((p) => store.resolve(p)));
  const saved = await store.resolve(ana, {
    ...version(await store.resolve(ana)),
    ...remember,
  });
  assert.deepEqual(await new MemoryStore(dir).resolve(ana), saved);
  assert.deepEqual(
    await Promise.all(peers.map((p) => store.resolve(p))),
    before,
  );
  const id = saved.personal[0].id;
  for (const action of ["edit", "forget"] as const) {
    const op =
      action === "edit" ? { action, id, text: "not mine" } : { action, id };
    await assert.rejects(store.resolve(bia, { ...version(before[0]), ...op }), {
      status: 404,
    });
  }
  const edited = await store.resolve(ana, {
    ...version(saved),
    action: "edit",
    id,
    text: "Novo relato",
  });
  assert.equal(edited.personal[0].text, "Novo relato");
  assert.equal(edited.personal[0].id, id);
  const empty = await store.resolve(ana, {
    ...version(edited),
    action: "forget",
    id,
  });
  assert.deepEqual(empty.personal, []);
  assert.deepEqual(await store.resolve(screen), before.at(-1));
});

test("only reviewed copy is shared, contrary observations coexist, author alone may withdraw", async (t) => {
  const { store, dir } = await setup(t);
  const original = await store.resolve(ana, {
    ...version(await store.resolve(ana)),
    ...remember,
  });
  const unrelated = await store.resolve(outsider);
  const observation = {
    ...share,
    kind: "observation",
    text: "Cada pessoa escolhe as próprias datas de férias.",
  } as const;
  const posted = await store.resolve(ana, {
    ...version(original),
    ...observation,
  });
  assert.deepEqual(posted.personal, original.personal);
  const publicId = posted.collective[0].id;
  assert.notEqual(publicId, original.personal[0].id);
  assert.equal(posted.collective[0].mine, true);
  const other = await new MemoryStore(dir).resolve(bia);
  assert.deepEqual(other.personal, []);
  assert.deepEqual(other.collective, [
    {
      id: publicId,
      text: observation.text,
      at: posted.collective[0].at,
      author: "Ana",
      kind: observation.kind,
      mine: false,
    },
  ]);
  assert.deepEqual(unrelated, await store.resolve(outsider));
  for (const p of [
    { ...bia, org: "other" },
    { ...bia, circleId: randomUUID() },
  ])
    assert.deepEqual((await store.resolve(p)).collective, []);
  const files = await readdir(dir);
  assert.equal(files.length, 2);
  for (const file of files) {
    const path = join(dir, file);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    const raw = await readFile(path, "utf8");
    if (raw.includes(observation.text)) {
      for (const marker of [ana.scope, privateText, original.personal[0].id])
        assert.ok(!raw.includes(marker));
    } else assert.ok(raw.includes(privateText));
  }
  await assert.rejects(
    store.resolve(bia, { ...version(other), action: "withdraw", id: publicId }),
    { status: 403 },
  );
  const second = await store.resolve(bia, {
    ...version(other),
    action: "share",
    kind: "observation",
    text: "Aqui a liderança define as datas.",
  });
  assert.deepEqual(
    second.collective.map((x) => x.text),
    ["Aqui a liderança define as datas.", observation.text],
  );
  const forgot = await store.resolve(ana, {
    ...version(await store.resolve(ana)),
    action: "forget",
    id: original.personal[0].id,
  });
  assert.deepEqual(await store.resolve(bia), second);
  const withdrawn = await store.resolve(ana, {
    ...version(forgot),
    action: "withdraw",
    id: publicId,
  });
  assert.equal(withdrawn.collective.length, 1);
  assert.equal((await store.resolve(bia)).collective[0].mine, true);
});

test("no collective access for outsiders, no personal reads or mutations in shared mode", async (t) => {
  const { store, dir } = await setup(t);
  const saved = await store.resolve(ana, {
    ...version(await store.resolve(ana)),
    ...remember,
  });
  const [personalFile] = await readdir(dir);
  const posted = await store.resolve(ana, { ...version(saved), ...share });
  const withdraw = { action: "withdraw", id: posted.collective[0].id } as const;
  const view = await store.resolve(screen);
  assert.equal(view.canShare, false);
  assert.deepEqual(view.personal, []);
  assert.deepEqual(view.collective, posted.collective);
  for (const change of [
    remember,
    share,
    withdraw,
    { action: "edit", id: saved.personal[0].id, text: "x" } as const,
    { action: "forget", id: saved.personal[0].id } as const,
  ]) {
    await assert.rejects(
      store.resolve(screen, { ...version(view), ...change }),
      { status: 403 },
    );
  }
  const guest = await store.resolve(outsider);
  assert.equal(guest.canShare, false);
  assert.deepEqual(guest.collective, []);
  for (const change of [share, withdraw])
    await assert.rejects(
      store.resolve(outsider, { ...version(guest), ...change }),
      { status: 403 },
    );
  await writeFile(join(dir, personalFile), privateText);
  assert.deepEqual(await store.resolve(screen), view);
  await assert.rejects(store.resolve(ana), {
    message: "Could not read Lume memory",
  });
});

test("concurrent writes serialize, independent private notes succeed and stale revisions fail even after ABA", async (t) => {
  const { store, dir } = await setup(t);
  const another = new MemoryStore(dir);
  const initial = version(await store.resolve(ana));
  const peer = version(await another.resolve(bia));
  await assert.rejects(store.resolve(bia, { ...initial, ...remember }), {
    status: 409,
  });
  await assert.rejects(
    store.resolve(ana, { ...initial, circleId: randomUUID(), ...remember }),
    { status: 409 },
  );
  const [a, b] = await Promise.all([
    store.resolve(ana, { ...initial, ...remember }),
    another.resolve(bia, { ...peer, ...remember }),
  ]);
  const reset = await store.resolve(ana, {
    ...version(a),
    action: "forget",
    id: a.personal[0].id,
  });
  assert.notEqual(reset.revision, initial.revision);
  await assert.rejects(store.resolve(ana, { ...initial, ...remember }), {
    status: 409,
  });
  const results = await Promise.allSettled([
    store.resolve(ana, { ...version(reset), ...share }),
    another.resolve(bia, { ...version(b), ...share }),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const rejected = results.find((x) => x.status === "rejected");
  assert.equal(rejected?.reason.status, 409);
  const current = await store.resolve(ana);
  const author = current.collective[0].mine ? ana : bia;
  const latest = await store.resolve(author);
  await store.resolve(author, {
    ...version(latest),
    action: "withdraw",
    id: current.collective[0].id,
  });
  assert.deepEqual((await store.resolve(ana)).collective, []);
  await assert.rejects(store.resolve(ana, { ...version(reset), ...share }), {
    status: 409,
  });
});
