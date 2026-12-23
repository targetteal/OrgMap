import type { ContractCommand, ContractItem, ContractOffer, ContractPlan } from "../../../packages/contracts/goal-contracting.js";
import { fail } from "../../src/core.js";

export function currentOffer(item: ContractItem) {
  return item.offers[item.offers.length - 1];
}

export function contractReviewBlockers(plan: Pick<ContractPlan, "items">) {
  return plan.items.filter((item) => item.required &&
    !["CONFIRMED", "WITHDRAWN"].includes(currentOffer(item).decision?.type ?? ""));
}

export function contractPending(plan: Pick<ContractPlan, "state" | "items" | "coordinatorId" | "reviewerIds" | "reviews">, memberId: string) {
  if (plan.state === "REVIEW")
    return Number(plan.reviewerIds.includes(memberId) &&
      !plan.reviews.at(-1)?.decisions.some((entry) => entry.reviewerId === memberId));
  if (plan.state !== "NEGOTIATING") return 0;
  const replies = plan.items.filter((item) => {
    const offer = currentOffer(item);
    return !offer.decision ? offer.pendingFor === memberId
      : offer.decision.type === "DECLINED" && item.authorId === memberId;
  }).length;
  const readyForReview = memberId === plan.coordinatorId && !contractReviewBlockers(plan).length &&
    plan.items.some((item) => currentOffer(item).decision?.type === "CONFIRMED");
  return replies + Number(readyForReview);
}

export function applyContractCommand(
  plan: ContractPlan, command: ContractCommand, actor: string, now: string, newItemId: string,
) {
  const coordinator = actor === plan.coordinatorId;
  const open = plan.state === "NEGOTIATING" || plan.state === "DRAFT";
  function requireCoordinator() {
    if (!coordinator) fail(403, "ACTION_DENIED");
  }
  function requireNegotiation() {
    if (!open) fail(409, "GOAL_CONTRACT_STATE");
  }
  function requirePlanVersion(expected: number) {
    if (plan.version !== expected) fail(409, "VERSION_CONFLICT");
  }
  switch (command.action) {
    case "ADD": {
      requireNegotiation();
      if (command.recipientId === actor || !plan.participantIds.includes(command.recipientId))
        fail(422, "GOAL_CONTRACT_PARTICIPANT");
      if (plan.items.length >= 100) fail(422, "GOAL_CONTRACT_LIMIT");
      plan.items.push({
        id: newItemId, authorId: actor, recipientId: command.recipientId, goalId: command.goalId,
        origin: command.origin, rule: command.rule, required: command.required,
        offers: [{
          version: 1, terms: command.terms, sentBy: actor, pendingFor: command.recipientId, note: "", sentAt: now,
        }],
      });
      plan.state = "NEGOTIATING";
      break;
    }
    case "CONFIRM":
    case "DECLINE":
    case "REVISE":
    case "WITHDRAW": {
      requireNegotiation();
      const item = plan.items.find((entry) => entry.id === command.itemId);
      if (!item || (actor !== item.authorId && actor !== item.recipientId))
        return fail(404, "RESOURCE_NOT_FOUND");
      const offer = currentOffer(item);
      if (offer.version !== command.offerVersion) fail(409, "VERSION_CONFLICT");
      if (offer.decision?.type === "WITHDRAWN") fail(409, "GOAL_CONTRACT_STATE");
      if (command.action === "REVISE") {
        if ((!offer.decision && offer.pendingFor !== actor) ||
            (offer.decision?.type === "DECLINED" && item.authorId !== actor))
          fail(403, "ACTION_DENIED");
        const next: ContractOffer = {
          version: offer.version + 1, terms: command.terms, sentBy: actor,
          pendingFor: item.authorId === actor ? item.recipientId : item.authorId, note: command.note, sentAt: now,
        };
        item.offers.push(next);
      } else if (command.action === "WITHDRAW") {
        if (item.authorId !== actor) fail(403, "ACTION_DENIED");
        // Keep the previous decision intact in the historical version.
        item.offers.push({
          ...offer, version: offer.version + 1, sentBy: actor, sentAt: now, note: command.note,
          decision: { type: "WITHDRAWN", by: actor, note: command.note, at: now },
        });
      } else {
        if (offer.decision) fail(409, "GOAL_CONTRACT_STATE");
        if (offer.pendingFor !== actor) fail(403, "ACTION_DENIED");
        offer.decision = {
          type: command.action === "CONFIRM" ? "CONFIRMED" : "DECLINED", by: actor, note: command.note, at: now,
        };
      }
      break;
    }
    case "SUBMIT": {
      requireCoordinator();
      requirePlanVersion(command.version);
      if (plan.state !== "NEGOTIATING") fail(409, "GOAL_CONTRACT_STATE");
      const items = plan.items.flatMap((item) => {
        const offer = currentOffer(item);
        return offer.decision?.type === "CONFIRMED"
          ? [{ itemId: item.id, offerVersion: offer.version, terms: offer.terms }] : [];
      });
      if (!items.length || contractReviewBlockers(plan).length) fail(422, "GOAL_CONTRACT_PENDING");
      plan.reviews.push({ number: plan.reviews.length + 1, openedAt: now, items, decisions: [], ...(plan.roster ? { roster: plan.roster } : {}) });
      plan.state = "REVIEW";
      break;
    }
    case "APPROVE":
    case "RETURN": {
      if (!plan.reviewerIds.includes(actor)) fail(403, "ACTION_DENIED");
      const round = plan.reviews.at(-1);
      if (!round || round.number !== command.round) return fail(409, "VERSION_CONFLICT");
      if (plan.state !== "REVIEW" || round.decisions.some((entry) => entry.reviewerId === actor))
        fail(409, "GOAL_CONTRACT_STATE");
      round.decisions.push({ reviewerId: actor, type: command.action, note: command.note, at: now });
      if (command.action === "RETURN") plan.state = "NEGOTIATING";
      else if (round.decisions.length === plan.reviewerIds.length) {
        round.publishedAt = now;
        plan.state = "ACTIVE";
      }
      break;
    }
    case "REOPEN": {
      requireCoordinator();
      requirePlanVersion(command.version);
      if (plan.state !== "ACTIVE") fail(409, "GOAL_CONTRACT_STATE");
      plan.state = "NEGOTIATING";
      break;
    }
  }
  plan.version++;
}
