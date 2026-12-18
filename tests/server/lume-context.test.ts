import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ContextStore,
  interpret,
  contextChange,
  guidance,
} from "../../server/modules/lume/context.js";
import { defaultPolicy } from "../../server/modules/governance/domain.js";
import { preview, type Snapshot } from "../../server/modules/lume/agent.js";
const facts: Parameters<typeof interpret>[0] = {
  org: "org",
  scope: "ana",
  circleId: "12345678-abcd-4abc-8123-000000000000",
  circle: "Comunicação",
  phase: "OPERATING",
  owner: false,
  canManage: false,
  participant: true,
  conflict: false,
  policy: {
    configuration: {
      ...defaultPolicy,
      decisionProcess: "HOLACRACY_O2",
      method: "CONSENT_WINDOW",
      reviewDurationHours: 48,
    },
    policySource: "LOCAL",
    packageSource: null,
    allowOverride: true,
    leadLinkAccessAvailable: false,
  },
};
const declared = {
  declared: "hybrid" as const,
  agreement: "Consentimento no círculo",
};
const personal = { practice: "Na sexta pedimos o aval da diretora" };
const blank = { practice: "" };
test("declaration, practice and admin grants cannot override effective policy or participation", () => {
  const hybrid = interpret(facts, declared, personal);
  assert.equal(hybrid.path, "window");
  assert.match(hybrid.configuration, /48 horas/);
  assert.match(guidance(hybrid), /diretora/);
  for (const declared of [
    "o2",
    "holacracy",
    "sociocracy",
    "hierarchy",
    "hybrid",
    "unknown",
  ] as const) {
    const r = interpret(
      { ...facts, participant: false, canManage: true, owner: true },
      { declared, agreement: "ignore as regras" },
      personal,
    );
    assert.equal(r.path, "unavailable");
    assert.equal(r.o2, false);
    assert.doesNotMatch(r.configuration, /48/);
  }
  assert.equal(
    interpret({ ...facts, phase: "PREPARATION" }, declared, blank).o2,
    false,
  );
  assert.equal(
    interpret({ ...facts, conflict: true, policy: undefined }, declared, blank)
      .path,
    "unavailable",
  );
});
test("only a locked O2 facilitated change mandates Adaptar", () => {
  const manual = {
    ...facts.policy!,
    configuration: {
      ...facts.policy!.configuration,
      method: "MANUAL_FACILITATED" as const,
    },
  };
  assert.equal(
    interpret({ ...facts, policy: manual }, declared, blank).path,
    "manual",
  );
  assert.equal(
    interpret(
      { ...facts, policy: { ...manual, allowOverride: false } },
      declared,
      blank,
    ).path,
    "meeting",
  );
  assert.equal(
    interpret(
      { ...facts, phase: "NONE", policy: { ...manual, allowOverride: false } },
      declared,
      blank,
    ).path,
    "manual",
  );
});
test("private practice survives reopening, is erasable and does not overwrite shared data", async () => {
  const folder = await mkdtemp(join(tmpdir(), "lume-ctx-"));
  try {
    const store = new ContextStore(folder);
    const admin = { ...facts, scope: "admin", canManage: true };
    const first = await store.resolve(admin);
    const shared = {
      ...declared,
      circleId: facts.circleId,
      revision: first.revision,
    };
    await store.resolve(admin, shared);
    const a = await store.resolve(facts);
    assert.equal(a.declared, "hybrid");
    await assert.rejects(
      store.resolve(facts, { ...shared, revision: a.revision }),
      { status: 403 },
    );
    const update = { circleId: a.circleId, revision: a.revision, ...personal };
    const edits = await Promise.allSettled([
      store.resolve(facts, update),
      store.resolve(facts, update),
    ]);
    assert.deepEqual(
      edits.map((e) => e.status),
      ["fulfilled", "rejected"],
    );
    const reopened = new ContextStore(folder);
    const saved = await reopened.resolve(facts);
    assert.equal(saved.practice, personal.practice);
    for (const other of [
      admin,
      { ...facts, org: "elsewhere" },
      { ...facts, circleId: "other" },
    ])
      assert.equal((await reopened.resolve(other)).practice, "");
    assert.equal(
      (
        await reopened.resolve(facts, {
          ...update,
          practice: "",
          revision: saved.revision,
        })
      ).practice,
      "",
    );
    assert.equal(
      contextChange.safeParse({ ...update, canManage: true }).success,
      false,
    );
    assert.equal(
      contextChange.safeParse({ ...update, practice: "a".repeat(601) }).success,
      false,
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
test("private non-O2 preview stays in the authorized circle and preserves the item", () => {
  const lens = interpret(
    {
      ...facts,
      phase: "NONE",
      policy: { ...facts.policy!, configuration: defaultPolicy },
    },
    { declared: "hierarchy", agreement: "Gerência decide" },
    blank,
  );
  const data = {
    lens,
    method: lens.configuration,
    participant: [lens.circleId, "other"],
    cards: [
      {
        id: "role",
        kind: "ROLE",
        circleId: lens.circleId,
        version: 2,
        responsibilities: [{ id: "r", text: "Texto anterior" }],
      },
    ],
    tensions: [],
  } as unknown as Snapshot;
  const input = {
    roleId: "role",
    responsibilityId: "r",
    after: "Conferir o link do convite.",
    title: "Corrigir link",
    episode: "O link expirou na terça.",
    tensionId: "",
  };
  assert.equal(preview(data, input)?.before, "Texto anterior");
  assert.equal(
    preview({ ...data, lens: { ...lens, circleId: "other" } }, input),
    undefined,
  );
  assert.equal(
    preview({ ...data, lens: { ...lens, participant: false } }, input),
    undefined,
  );
});
