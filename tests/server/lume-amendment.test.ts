import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { changes } from "../../server/modules/governance/domain.js";
import { visibleProposal } from "../../server/modules/governance/lume-context.js";
import { amendment, type Snapshot } from "../../server/modules/lume/agent.js";
import { fromPlainText } from "../../packages/content/index.js";

const target = randomUUID(),
  circleId = randomUUID(),
  itemId = randomUUID(),
  documentId = randomUUID();
const next = "Indicar na tarefa o link da peça revisada.";
async function fixture(entityKind: string, allowed = true, marked = false) {
  const creation = changes([
    {
      kind: "CREATE",
      entityId: target,
      entityKind,
      name: "Design",
      parentCircleId: circleId,
      purposeRich: fromPlainText("Peças prontas para divulgação."),
      responsibilities: [{ id: itemId, text: "Publicar o texto revisado." }],
    },
  ]);
  const p = {
    id: randomUUID(),
    title: "Entregar as peças",
    kind: "GOVERNANCE",
    state: "DRAFT",
    version: 6,
    revision: 3,
    circle_id: circleId,
    author_id: "ana",
  };
  const payload = {
    changes: creation,
    documents: [{ documentId, documentVersion: 5 }],
  };
  const content = "Usar apenas o canal da campanha.";
  const rich = fromPlainText(content);
  if (marked)
    Object.assign((rich.doc.content[0] as any).content[0], {
      marks: [{ type: "link", attrs: { href: "https://example.org" } }],
    });
  const ctx = {
    org: { id: "org" },
    member: { id: "ana", member_type: "MEMBER" },
    c: {
      query: async (sql: string) => {
        if (sql.includes("FROM gov_revisions"))
          return { rows: [{ number: 3, payload }] };
        if (sql.includes("FROM gov_history")) return { rows: [] };
        if (sql.includes("FROM gov_documents")) {
          assert(allowed);
          return {
            rows: [
              {
                version: 7,
                number: 5,
                title: "Canal",
                content,
                rich_content: rich,
              },
            ],
          };
        }
        assert.fail("unexpected query");
      },
    },
  };
  const g = {
    row: async () => p,
    isGuest: () => false,
    isDraftHidden: async () => false,
    canAmendProposal: async () => allowed,
  };
  const proposal = await visibleProposal(ctx as any, g as any, {} as any, p.id);
  const data: Snapshot = {
    scope: "scope",
    access: "MEMBER",
    person: "Ana",
    org: "Oficina",
    method: "O2 · reunião",
    mine: [],
    participant: [circleId],
    tensions: [],
    cards: [
      {
        kind: "CIRCLE",
        id: circleId,
        circleId,
        name: "Comunicação",
        circle: "Oficina",
        holders: [],
        purpose: "",
        artifacts: [],
        responsibilities: [],
        version: 9,
      },
    ],
    proposal,
  };
  return data;
}
for (const kind of ["ROLE", "CIRCLE"]) {
  test(
    "amend " + kind + " from proposal CREATE · no structure entity yet",
    async () => {
      const data = await fixture(kind);
      const result = amendment(data, target, "purpose", "", next);
      assert.equal(result?.targetId, target);
      assert.equal(result?.roleId, circleId);
      assert.equal(result?.entityKind, kind);
      assert.equal(result?.operation, "CREATE");
      assert.equal(result?.before, "Peças prontas para divulgação.");
      assert.equal(result?.version, 9);
      assert.equal(result?.proposalVersion, 6);
      assert.equal(result?.revision, 3);
      assert.equal(
        amendment(data, target, "responsibilities", itemId, next)?.before,
        "Publicar o texto revisado.",
      );
      assert.equal(
        amendment(data, target, "artifacts", itemId, next),
        undefined,
      );
      data.proposal!.changes[0].parentCircleId = "another";
      assert.equal(amendment(data, target, "purpose", "", next), undefined);
    },
  );
}
test("restriction amendment requires editable pinned content and versions", async () => {
  const data = await fixture("ROLE");
  const result = amendment(data, documentId, "restriction", "", next);
  assert.equal(result?.targetId, documentId);
  assert.equal(result?.documentVersion, 7);
  assert.equal(result?.documentRevision, 5);
  assert.equal(result?.before, "Usar apenas o canal da campanha.");
  for (const unsafe of [
    await fixture("ROLE", false),
    await fixture("CIRCLE", true, true),
  ]) {
    assert.deepEqual(unsafe.proposal?.documents, []);
    assert.equal(
      amendment(unsafe, documentId, "restriction", "", next),
      undefined,
    );
  }
  data.proposal!.state = "DECIDED";
  assert.equal(amendment(data, documentId, "restriction", "", next), undefined);
});
