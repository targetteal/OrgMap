import type { DeliberationFormat } from "../../../../packages/contracts/deliberation";
import type { FeatureContext } from "../../feature-contract";

export type DeliberationMethod =
  | "POSITION"
  | "CHOOSE"
  | "SCORE"
  | "ALLOCATE"
  | "RANK";

export type DeliberationOption = {
  key: string;
  label: string;
  description?: string;
  requireReason?: boolean;
};

export type DeliberationOutcome = {
  id: string;
  roundId: string;
  authorId: string;
  content: string;
  contentRich?: unknown;
  reviewAt: string | null;
  publishedAt: string;
  version: number;
};

export type DeliberationResultOption = {
  key: string;
  label: string;
  count?: number;
  points?: number;
  givers?: number;
  sum?: number;
  voters?: number;
  mean?: number;
};

export type DeliberationResult = {
  method: DeliberationMethod;
  totalBallots: number;
  totalSelections?: number;
  totalPoints?: number;
  options: DeliberationResultOption[];
  reasons?: { memberId: string; option: string; reason: string }[];
};

export type DeliberationBallot = {
  response: Record<string, any>;
  version: number;
  castAt: string;
  updatedAt: string;
};

export type DeliberationRound = {
  id: string;
  deliberationId: string;
  ordinal: number;
  method: DeliberationMethod;
  format: DeliberationFormat | "custom";
  cancelled: boolean;
  closedByDeadline: boolean;
  isEligible: boolean;
  eligibleCount: number;
  submittedCount: number;
  eligible: { id: string; name: string; voted: boolean }[];
  config: Record<string, any>;
  options: DeliberationOption[];
  state: "DRAFT" | "OPEN" | "CLOSED";
  createdBy: string;
  openedAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  expired: boolean;
  effectiveClosed: boolean;
  voterCount: number;
  myBallot: DeliberationBallot | null;
  result: DeliberationResult | null;
  outcome: DeliberationOutcome | null;
  channelCardStatus?: "PENDING" | "SENT" | "UNCONFIRMED";
  channelCardResultStatus?: "PENDING" | "UPDATED" | "UNCONFIRMED" | null;
  channelCardHref?: string | null;
};

export type Deliberation = {
  id: string;
  title: string;
  description: string;
  createdByName: string;
  managedBy: string;
  targetId: string | null;
  restricted?: boolean;
  targetName?: string;
  includeChildren: boolean;
  sourceHref?: string | null;
  publicationChannel?: string;
  createdBy: string;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
};

export type DeliberationRoundSummary = {
  id: string;
  ordinal: number;
  method: DeliberationMethod;
  format: DeliberationFormat | "custom";
  isEligible: boolean;
  hasVoted: boolean;
  eligibleCount: number;
  submittedCount: number;
  cancelled: boolean;
  closedByDeadline: boolean;
  state: "DRAFT" | "OPEN" | "CLOSED";
  effectiveClosed: boolean;
  expired?: boolean;
  openedAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
};

export type DeliberationListItem = Deliberation & {
  rounds: DeliberationRoundSummary[];
};

export type DeliberationDetail = {
  deliberation: Deliberation;
  rounds: DeliberationRound[];
  canManage: boolean;
};

export function deliberationService(c: FeatureContext) {
  const base = "/organizations/" + c.organizationId + "/deliberations";
  return {
    async get<T>(path = "", signal?: AbortSignal) {
      return (await c.api<T>(base + path, { signal })).data;
    },
    async post<T = any>(path: string, body: unknown) {
      return (await c.api<T>(base + path, { method: "POST", body })).data;
    },
    async put<T = any>(path: string, body: unknown) {
      return (await c.api<T>(base + path, { method: "PUT", body })).data;
    },
    async patch<T = any>(path: string, body: unknown, version?: number) {
      return (await c.api<T>(base + path, { method: "PATCH", body, version })).data;
    },
    async delete<T = any>(path: string) {
      return (await c.api<T>(base + path, { method: "DELETE" })).data;
    },
  };
}
