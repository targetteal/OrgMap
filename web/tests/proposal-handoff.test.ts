import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareMessageDraft, prepareProposal, takeProposalTitle } from "../src/proposal-handoff.ts";
import type { FeatureContext } from "../src/feature-contract.ts";

test("reviewed titles stay out of URLs and are consumed once by the same membership", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const context = (
    org = "org",
    account = "user",
    member = "member",
    revision = 1,
  ) =>
    ({
      session: { account: { id: account } },
      organizationId: org,
      bootstrap: {
        membership: { id: member },
        authorizationRevision: revision,
      },
    }) as FeatureContext;
  const title = "Facilitação da oficina";
  const start = () => {
    const url = new URL(
      prepareProposal(context(), title, "circle"),
      "https://orgmap.invalid",
    );
    assert.equal(url.pathname, "/structure/proposals");
    assert.equal(url.searchParams.get("circleId"), "circle");
    assert(![...url.searchParams.values()].includes(title));
    return url.searchParams.get("suggestion");
  };
  const id = start();
  assert.equal(takeProposalTitle(context(), "invalid"), undefined);
  assert.equal(takeProposalTitle(context(), id), title);
  assert.equal(takeProposalTitle(context(), id), undefined);
  for (const other of [
    context("other"),
    context("org", "other"),
    context("org", "user", "other"),
    context("org", "user", "member", 2),
  ]) {
    const token = start();
    assert.equal(takeProposalTitle(other, token), undefined);
    assert.equal(takeProposalTitle(context(), token), undefined);
  }
  const expired = start();
  t.mock.timers.tick(60001);
  assert.equal(takeProposalTitle(context(), expired), undefined);
});

test("message draft navigation carries only exact source IDs and the chosen circle", () => {
  const source = "/channels/aaaacccc-1111-4222-8333-bbbbddddeeee?fluxerMessage=12345678901234567";
  for (const section of ["proposals", "tensions"] as const) {
    const url = new URL(prepareMessageDraft(section, source, "circle"), "https://orgmap.invalid");
    assert.equal(url.pathname, "/structure/" + section);
    assert.equal(url.searchParams.get("messageRoom"), "aaaacccc-1111-4222-8333-bbbbddddeeee");
    assert.equal(url.searchParams.get("messageId"), "12345678901234567");
    assert.equal(url.searchParams.get("circleId"), "circle");
    assert(!url.href.includes("fluxerMessage"));
  }
  assert.throws(() => prepareMessageDraft("tensions", "https://example.com", "circle"), /Origem/);
});
