import assert from "node:assert/strict";
import test from "node:test";
import { proposalChanges } from "./ProposalChanges";
import { proposalLines } from "../../../../packages/contracts/agent-jobs";
test("a revisão preserva ordem, repetições e marcadores literais fora de listas", () => {
  const before = proposalLines("☐ A\n☐ B\n☐ A", true);
  const after = proposalLines("A\r\n\n  C\nA", true);
  assert.deepEqual(proposalLines("☐ A", false), ["☐ A"]);
  assert.deepEqual(
    proposalChanges(before, after).map((c) => c.kind),
    ["same", "remove", "add", "same"],
  );
  for (const arr of [[], after, before, Array(120).fill("A")]) {
    const diff = proposalChanges(before, arr);
    assert.deepEqual(
      diff.filter((c) => c.kind !== "add").map((c) => c.text),
      before,
    );
    assert.deepEqual(
      diff.filter((c) => c.kind !== "remove").map((c) => c.text),
      arr,
    );
  }
  assert.throws(
    () => proposalChanges(before, Array(121).fill("A")),
    RangeError,
  );
});
