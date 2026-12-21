import { fail, text } from "../../src/core.js";

/** Deliberation methods supported in slice A1. */
export const DELIBERATION_METHODS = [
  "POSITION",
  "CHOOSE",
  "SCORE",
  "ALLOCATE",
  "RANK",
] as const;
export type DeliberationMethod = (typeof DELIBERATION_METHODS)[number];

export type DeliberationOption = {
  key: string;
  label: string;
  description: string;
  requireReason: boolean;
};

export type PositionConfig = { reason: "OPTIONAL" | "REQUIRED" };
export type ChooseConfig = { min: number; max: number };
export type ScoreConfig = { min: number; max: number };
export type AllocateConfig = { budget: number };
export type RankConfig = Record<string, never>;
export type DeliberationConfig =
  | PositionConfig
  | ChooseConfig
  | ScoreConfig
  | AllocateConfig
  | RankConfig;

const isRecord = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const invalid = (): never => fail(400, "INVALID_REQUEST");

export function parseMethod(value: unknown): DeliberationMethod {
  if (typeof value !== "string" || !DELIBERATION_METHODS.includes(value as DeliberationMethod))
    return invalid();
  return value as DeliberationMethod;
}

/**
 * Accepts the caller-facing shape ({label, description?, requireReason?}) and
 * generates stable server-side keys. Options are immutable after a round opens.
 */
export function parseOptions(value: unknown): DeliberationOption[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 30)
    return invalid();
  return value.map((raw, index) => {
    if (!isRecord(raw)) return invalid();
    if (Object.keys(raw).some((key) => !["label", "description", "requireReason"].includes(key)))
      return invalid();
    const label = text(raw.label, 160);
    let description = "";
    if (raw.description !== undefined && raw.description !== null) {
      if (typeof raw.description !== "string" || [...raw.description].length > 600)
        return invalid();
      description = raw.description.trim();
    }
    if (raw.requireReason !== undefined && typeof raw.requireReason !== "boolean")
      return invalid();
    return {
      key: "o" + (index + 1),
      label,
      description,
      requireReason: raw.requireReason === true,
    };
  });
}

/** Validates and normalizes method configuration. Unknown keys are rejected. */
export function parseConfig(
  method: DeliberationMethod,
  raw: unknown,
  options: DeliberationOption[],
): DeliberationConfig {
  if (raw === undefined || raw === null) raw = {};
  if (!isRecord(raw)) return invalid();
  const keys = Object.keys(raw);
  const only = (allowed: string[]) => {
    if (keys.some((key) => !allowed.includes(key))) return invalid();
  };

  switch (method) {
    case "POSITION": {
      only(["reason"]);
      const reason = raw.reason ?? "OPTIONAL";
      if (reason !== "OPTIONAL" && reason !== "REQUIRED") return invalid();
      return { reason };
    }
    case "CHOOSE": {
      only(["min", "max"]);
      const max = raw.max;
      if (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > options.length)
        return invalid();
      const min = raw.min ?? 1;
      if (typeof min !== "number" || !Number.isInteger(min) || min < 0 || min > max)
        return invalid();
      return { min, max };
    }
    case "SCORE": {
      only(["min", "max"]);
      const min = raw.min ?? 0;
      const max = raw.max ?? 10;
      if (
        typeof min !== "number" || !Number.isInteger(min) ||
        typeof max !== "number" || !Number.isInteger(max) ||
        min < 0 || max > 100 || min >= max
      )
        return invalid();
      return { min, max };
    }
    case "ALLOCATE": {
      only(["budget"]);
      const budget = raw.budget;
      if (
        typeof budget !== "number" || !Number.isInteger(budget) ||
        budget < 1 || budget > 1000
      )
        return invalid();
      return { budget };
    }
    case "RANK": {
      only([]);
      return {};
    }
    default:
      return invalid();
  }
}

/** Validates a ballot against its method, config and options; returns a normalized response. */
export function parseResponse(
  method: DeliberationMethod,
  config: DeliberationConfig,
  options: DeliberationOption[],
  value: unknown,
): Record<string, unknown> {
  if (!isRecord(value)) return invalid();
  const keys = Object.keys(value);
  const optionKeys = options.map((option) => option.key);
  const only = (allowed: string[]) => {
    if (keys.some((key) => !allowed.includes(key))) return invalid();
  };

  switch (method) {
    case "POSITION": {
      only(["option", "reason"]);
      if (typeof value.option !== "string" || !optionKeys.includes(value.option))
        return invalid();
      const option = options.find((item) => item.key === value.option)!;
      let reason = "";
      if (value.reason !== undefined && value.reason !== null) {
        if (typeof value.reason !== "string" || [...value.reason].length > 1000)
          return invalid();
        reason = value.reason.trim();
      }
      const reasonRequired =
        option.requireReason || (config as PositionConfig).reason === "REQUIRED";
      if (reasonRequired && !reason) return invalid();
      return reason ? { option: option.key, reason } : { option: option.key };
    }
    case "CHOOSE": {
      only(["choices"]);
      const choose = config as ChooseConfig;
      if (!Array.isArray(value.choices)) return invalid();
      if (value.choices.some((key) => typeof key !== "string" || !optionKeys.includes(key)))
        return invalid();
      const selected = new Set(value.choices as string[]);
      if (
        selected.size !== value.choices.length ||
        selected.size < choose.min || selected.size > choose.max
      )
        return invalid();
      return { choices: optionKeys.filter((key) => selected.has(key)) };
    }
    case "SCORE": {
      only(["scores"]);
      const score = config as ScoreConfig;
      if (!isRecord(value.scores)) return invalid();
      const scoreKeys = Object.keys(value.scores);
      if (
        scoreKeys.length !== optionKeys.length ||
        scoreKeys.some((key) => !optionKeys.includes(key))
      )
        return invalid();
      const scores: Record<string, number> = {};
      for (const key of optionKeys) {
        const entry = value.scores[key];
        if (
          typeof entry !== "number" || !Number.isInteger(entry) ||
          entry < score.min || entry > score.max
        )
          return invalid();
        scores[key] = entry;
      }
      return { scores };
    }
    case "ALLOCATE": {
      only(["points"]);
      const allocate = config as AllocateConfig;
      if (!isRecord(value.points)) return invalid();
      if (Object.keys(value.points).some((key) => !optionKeys.includes(key)))
        return invalid();
      const points: Record<string, number> = {};
      let total = 0;
      for (const key of optionKeys) {
        const entry = value.points[key] === undefined ? 0 : value.points[key];
        if (
          typeof entry !== "number" || !Number.isInteger(entry) ||
          entry < 0 || entry > allocate.budget
        )
          return invalid();
        points[key] = entry;
        total += entry;
      }
      if (total < 1 || total > allocate.budget) return invalid();
      return { points };
    }
    case "RANK": {
      only(["order"]);
      if (!Array.isArray(value.order) || value.order.length !== optionKeys.length)
        return invalid();
      if (value.order.some((key) => typeof key !== "string" || !optionKeys.includes(key)))
        return invalid();
      if (new Set(value.order).size !== optionKeys.length) return invalid();
      return { order: [...(value.order as string[])] };
    }
    default:
      return invalid();
  }
}

const round4 = (value: number) => Math.round(value * 10000) / 10000;

export type BallotInput = {
  memberId: string;
  response: Record<string, unknown>;
};

/**
 * Deterministic result snapshot. Called only when a round is closing; it has no
 * access to option presentation beyond what the round already froze.
 */
export function tally(
  method: DeliberationMethod,
  _config: DeliberationConfig,
  options: DeliberationOption[],
  ballots: BallotInput[],
): Record<string, unknown> {
  const optionKeys = options.map((option) => option.key);

  switch (method) {
    case "POSITION": {
      const counts = new Map(optionKeys.map((key) => [key, 0]));
      const reasons: { memberId: string; option: string; reason: string }[] = [];
      for (const ballot of ballots) {
        const option = ballot.response.option;
        if (typeof option === "string" && counts.has(option))
          counts.set(option, counts.get(option)! + 1);
        const reason = ballot.response.reason;
        if (typeof option === "string" && typeof reason === "string" && reason.trim())
          reasons.push({ memberId: ballot.memberId, option, reason: reason.trim() });
      }
      return {
        method,
        totalBallots: ballots.length,
        options: options.map((option) => ({
          key: option.key,
          label: option.label,
          count: counts.get(option.key)!,
        })),
        reasons,
      };
    }
    case "CHOOSE": {
      const counts = new Map(optionKeys.map((key) => [key, 0]));
      let totalSelections = 0;
      for (const ballot of ballots) {
        const choices = ballot.response.choices;
        if (!Array.isArray(choices)) continue;
        for (const choice of choices) {
          if (typeof choice === "string" && counts.has(choice)) {
            counts.set(choice, counts.get(choice)! + 1);
            totalSelections++;
          }
        }
      }
      return {
        method,
        totalBallots: ballots.length,
        totalSelections,
        options: options.map((option) => ({
          key: option.key,
          label: option.label,
          count: counts.get(option.key)!,
        })),
      };
    }
    case "SCORE": {
      const sums = new Map(optionKeys.map((key) => [key, 0]));
      const voters = new Map(optionKeys.map((key) => [key, 0]));
      for (const ballot of ballots) {
        const scores = ballot.response.scores;
        if (!isRecord(scores)) continue;
        for (const key of optionKeys) {
          const entry = scores[key];
          if (typeof entry === "number" && Number.isFinite(entry)) {
            sums.set(key, sums.get(key)! + entry);
            voters.set(key, voters.get(key)! + 1);
          }
        }
      }
      return {
        method,
        totalBallots: ballots.length,
        options: options.map((option) => {
          const sum = sums.get(option.key)!;
          const count = voters.get(option.key)!;
          return {
            key: option.key,
            label: option.label,
            sum,
            voters: count,
            mean: count ? round4(sum / count) : 0,
          };
        }),
      };
    }
    case "ALLOCATE": {
      const points = new Map(optionKeys.map((key) => [key, 0]));
      const givers = new Map(optionKeys.map((key) => [key, 0]));
      let totalPoints = 0;
      for (const ballot of ballots) {
        const allocation = ballot.response.points;
        if (!isRecord(allocation)) continue;
        for (const key of optionKeys) {
          const entry = allocation[key];
          if (typeof entry === "number" && Number.isFinite(entry) && entry > 0) {
            points.set(key, points.get(key)! + entry);
            givers.set(key, givers.get(key)! + 1);
            totalPoints += entry;
          }
        }
      }
      return {
        method,
        totalBallots: ballots.length,
        totalPoints,
        options: options.map((option) => {
          const total = points.get(option.key)!;
          const count = givers.get(option.key)!;
          return {
            key: option.key,
            label: option.label,
            points: total,
            givers: count,
            mean: count ? round4(total / count) : 0,
          };
        }),
      };
    }
    case "RANK": {
      const points = new Map(optionKeys.map((key) => [key, 0]));
      const voters = new Map(optionKeys.map((key) => [key, 0]));
      for (const ballot of ballots) {
        const order = ballot.response.order;
        if (!Array.isArray(order)) continue;
        order.forEach((key, index) => {
          if (typeof key === "string" && points.has(key)) {
            const awarded = Math.max(optionKeys.length - index, 0);
            points.set(key, points.get(key)! + awarded);
            voters.set(key, voters.get(key)! + 1);
          }
        });
      }
      let totalPoints = 0;
      for (const value of points.values()) totalPoints += value;
      return {
        method,
        totalBallots: ballots.length,
        totalPoints,
        options: options.map((option) => {
          const total = points.get(option.key)!;
          const count = voters.get(option.key)!;
          return {
            key: option.key,
            label: option.label,
            points: total,
            voters: count,
            mean: count ? round4(total / count) : 0,
          };
        }),
      };
    }
    default:
      return invalid();
  }
}
