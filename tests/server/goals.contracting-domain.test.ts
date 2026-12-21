import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContractCommand, ContractPlan } from "../../packages/contracts/goal-contracting.js";
import { applyContractCommand, contractPending } from "../../server/modules/goals/contracting-domain.js";

const terms = { title: "Triagem", outcome: "Publicar roteiro", dueOn: "2027-07-01", support: "Duas horas" };
const when = "2027-06-01T15:00:00Z";

function scenario() {
  const plan: ContractPlan = {
    id: "plan", periodId: "period", periodTitle: "Semestre", title: "Plano",
    coordinatorId: "leader", participantIds: ["leader", "delivery", "other", "reviewer1", "reviewer2"],
    reviewerIds: ["reviewer1", "reviewer2"], state: "DRAFT", version: 1, items: [], reviews: [],
  };
  function command(actor: string, input: ContractCommand, id = "") {
    applyContractCommand(plan, input, actor, when, id);
  }
  function add(id: string, recipientId: string, required: boolean) {
    command("leader", { action: "ADD", recipientId, required, terms, origin: "DIRECTION", rule: "ACCEPT", goalId: null }, id);
  }
  function submit() {
    command("leader", { action: "SUBMIT", version: plan.version });
  }
  return { plan, command, add, submit };
}

test("decline, replacement by a fresh version, and withdrawal retain independent histories", () => {
  const { plan, command, add, submit } = scenario();
  add("required", "delivery", true);
  add("optional", "other", false);
  command("other", { action: "CONFIRM", itemId: "optional", offerVersion: 1, note: "" });
  command("delivery", { action: "DECLINE", itemId: "required", offerVersion: 1, note: "No capacity" });
  assert.throws(submit, /GOAL_CONTRACT_PENDING/);
  assert.equal(contractPending(plan, "leader"), 1);
  command("leader", { action: "REVISE", itemId: "required", offerVersion: 1, terms, note: "Reduced scope" });
  assert.throws(() => command("delivery", { action: "CONFIRM", itemId: "required", offerVersion: 1, note: "" }), /VERSION_CONFLICT/);
  command("leader", { action: "WITHDRAW", itemId: "required", offerVersion: 2, note: "Agreed alternative covers the requirement" });
  assert.equal(contractPending(plan, "leader"), 1);
  submit();
  assert.deepEqual(plan.reviews[0].items.map((item) => item.itemId), ["optional"]);
  assert.equal(plan.items[0].offers[0].decision?.type, "DECLINED");
  assert.equal(plan.items[0].offers[2].decision?.type, "WITHDRAWN");
});

test("only listed reviewers approve a specific round; reopening keeps the published snapshot", () => {
  const { plan, command, add, submit } = scenario();
  add("required", "delivery", true);
  command("delivery", { action: "CONFIRM", itemId: "required", offerVersion: 1, note: "" });
  submit();
  assert.throws(() => command("leader", { action: "APPROVE", round: 1, note: "" }), /ACTION_DENIED/);
  command("reviewer1", { action: "APPROVE", round: 1, note: "" });
  assert.equal(plan.state, "REVIEW");
  assert.throws(() => command("reviewer1", { action: "APPROVE", round: 1, note: "" }), /GOAL_CONTRACT_STATE/);
  command("reviewer2", { action: "RETURN", round: 1, note: "Needs a date change" });
  submit();
  assert.throws(() => command("reviewer1", { action: "APPROVE", round: 1, note: "" }), /VERSION_CONFLICT/);
  for (const reviewer of plan.reviewerIds) command(reviewer, { action: "APPROVE", round: 2, note: "" });
  assert.equal(plan.state, "ACTIVE");
  command("leader", { action: "REOPEN", version: plan.version });
  command("leader", {
    action: "REVISE", itemId: "required", offerVersion: 1,
    terms: { ...terms, dueOn: "2027-07-22" }, note: "Agreed to review a later date",
  });
  assert.equal(plan.reviews[1].items[0].terms.dueOn, "2027-07-01");
  assert.equal(plan.reviews[1].publishedAt, when);
  assert.equal(plan.items[0].offers[1].terms.dueOn, "2027-07-22");
});
