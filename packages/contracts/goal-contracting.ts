import type { GoalRoster, ResolvedGoalSelection } from "./goal-roster.js";
export type ContractOrigin = "DIRECTION" | "TEAM" | "PARTNERSHIP";
export type ContractRule = "ACCEPT" | "ACKNOWLEDGE" | "CAPACITY";
export type ContractTerms = { title: string; outcome: string; support: string; dueOn: string };
export type ContractOffer = {
  version: number;
  sentBy: string;
  pendingFor: string;
  terms: ContractTerms;
  note: string;
  sentAt: string;
  decision?: { type: "CONFIRMED" | "DECLINED" | "WITHDRAWN"; by: string; note: string; at: string };
};
export type ContractItem = {
  id: string;
  authorId: string;
  recipientId: string;
  origin: ContractOrigin;
  rule: ContractRule;
  required: boolean;
  goalId: string | null;
  offers: ContractOffer[];
};
export type ContractSnapshot = { itemId: string; offerVersion: number; terms: ContractTerms };
export type ContractReview = {
  number: number;
  openedAt: string;
  roster?: GoalRoster;
  items: ContractSnapshot[];
  decisions: { reviewerId: string; type: "APPROVE" | "RETURN"; note: string; at: string }[];
  publishedAt?: string;
};
export type ContractPlanState = "DRAFT" | "NEGOTIATING" | "REVIEW" | "ACTIVE";
export type ContractPlan = {
  id: string;
  title: string;
  periodId: string;
  periodTitle: string;
  coordinatorId: string;
  participantIds: string[];
  reviewerIds: string[];
  version: number;
  state: ContractPlanState;
  items: ContractItem[];
  reviews: ContractReview[];
  roster?: GoalRoster;
  /** Read-only preview. Only the coordinator can replace a stale review. */
  currentSelections?: ResolvedGoalSelection[];
};
export type ContractPlanSummary = Pick<ContractPlan, "id" | "title" | "periodTitle" | "state"> & { pending: number };

export type ContractCommand =
  | { action: "ADD"; origin: ContractOrigin; rule: ContractRule; required: boolean; recipientId: string; goalId: string | null; terms: ContractTerms }
  | { action: "REVISE"; itemId: string; offerVersion: number; terms: ContractTerms; note: string }
  | { action: "CONFIRM" | "DECLINE" | "WITHDRAW"; itemId: string; offerVersion: number; note: string }
  | { action: "SUBMIT" | "REOPEN"; version: number }
  | { action: "APPROVE" | "RETURN"; round: number; note: string };
