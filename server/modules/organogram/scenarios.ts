import { z } from "zod";
import { fail } from "../../src/core.js";

const optionalName = z.string().trim().min(1).max(180).optional();
const unitChange = z.strictObject({
  id: z.uuid(),
  name: optionalName,
  parentId: z.uuid().nullable().optional(),
});
const positionChange = z.strictObject({
  id: z.uuid(),
  label: optionalName,
  unitId: z.uuid().optional(),
  reportsTo: z.uuid().nullable().optional(),
});
export const scenarioInput = z
  .strictObject({
    label: z.string().trim().min(1).max(180),
    plannedFor: z.iso.date(),
    previousScenarioId: z.uuid().optional(),
    circleId: z.uuid().optional(),
    approvals: z.array(z.strictObject({
      id: z.uuid(), version: z.number().int().positive(), members: z.array(z.uuid()).max(10000),
    })).min(1).max(31).optional(),
    reason: z.string().trim().min(1).max(1000),
    units: z.array(unitChange).max(30).default([]),
    positions: z.array(positionChange).max(40).default([]),
  })
  .refine((data) => data.units.length + data.positions.length > 0);
export type ScenarioPlan = z.output<typeof scenarioInput>;

type Unit = {
  id: string;
  name: string;
  levelId: string;
  parentId: string | null;
  abbreviation: string;
  staff: boolean;
};
type Seat = {
  id: string;
  label: string;
  unitId: string;
  reportsTo: string | null;
  head: boolean;
  memberId: string | null;
  memberName: string | null;
};
export type StructureFrame = {
  revision: string;
  levels: { id: string; name: string; depth: number }[];
  units: Unit[];
  positions: Seat[];
};
export type ScenarioState = {
  mayApply?: boolean;
  structural?: boolean;
  id: string;
  state: string;
  revision: number;
  verdict: string | null;
  applyState: string;
};
export type ScheduleEvent = {
  action: "SCHEDULED" | "RESCHEDULED" | "CANCELLED" | "BLOCKED" | "APPLIED";
  at: string;
  memberId: string;
  dueAt: string;
  reason?: string;
};
export type StoredScenario = {
  schedule?: ScheduleEvent;
  scheduleHistory?: ScheduleEvent[];
  kind: "SCENARIO";
  proposalId: string;
  previousScenarioId?: string;
  structural?: boolean;
  plannedFor: string;
  baseRevision: string;
  before: StructureFrame;
  after: StructureFrame;
  changes: { units: string[]; positions: string[] };
  appliedAt?: string;
};

function applyRows<T extends { id: string }>(
  current: T[],
  changes: ReadonlyArray<{ id: string } & Partial<T>>,
) {
  const source = new Map(current.map((row) => [row.id, row]));
  const changed = new Set<string>(),
    seen = new Set<string>();
  for (const change of changes) {
    const prior = source.get(change.id);
    if (!prior || seen.has(change.id))
      return fail(422, "ORGANOGRAM_SCENARIO_TARGET");
    seen.add(change.id);
    const next = { ...prior, ...change };
    if (JSON.stringify(prior) !== JSON.stringify(next)) changed.add(change.id);
    source.set(change.id, next);
  }
  return { rows: [...source.values()], changed: [...changed] };
}
function forest<T extends { id: string }>(
  nodes: T[],
  parent: (node: T) => string | null,
) {
  const index = new Map(nodes.map((row) => [row.id, row]));
  for (const row of nodes) {
    const visited = new Set([row.id]);
    let target = parent(row);
    while (target) {
      const point = index.get(target);
      if (!point) return fail(422, "ORGANOGRAM_SCENARIO_TARGET");
      if (visited.has(target)) return fail(422, "HIERARCHY_CYCLE");
      visited.add(target);
      target = parent(point);
    }
  }
}
export function projectScenario(before: StructureFrame, plan: ScenarioPlan) {
  const units = applyRows(before.units, plan.units);
  const positions = applyRows(before.positions, plan.positions);
  const changed = { units: units.changed, positions: positions.changed };
  if (!changed.units.length && !changed.positions.length)
    fail(422, "ORGANOGRAM_SCENARIO_EMPTY");
  forest(units.rows, (row) => row.parentId);
  forest(positions.rows, (row) => row.reportsTo);
  const unitIndex = new Map(units.rows.map((row) => [row.id, row]));
  const depths = new Map(before.levels.map((row) => [row.id, row.depth]));
  const siblingNames = new Set<string>(),
    heads = new Set<string>();
  for (const unit of units.rows) {
    const parent = unit.parentId ? unitIndex.get(unit.parentId) : null;
    if (
      parent &&
      (depths.get(parent.levelId) ?? 0) >= (depths.get(unit.levelId) ?? 0)
    )
      fail(422, "INVALID_HIERARCHY_LEVEL");
    const key = JSON.stringify([unit.parentId, unit.name.toLowerCase()]);
    if (siblingNames.has(key)) fail(422, "ORGANOGRAM_SCENARIO_NAME");
    siblingNames.add(key);
  }
  for (const seat of positions.rows) {
    if (!unitIndex.has(seat.unitId)) fail(422, "ORGANOGRAM_SCENARIO_TARGET");
    if (!seat.head) continue;
    if (heads.has(seat.unitId)) fail(422, "ORGANOGRAM_HEAD_EXISTS");
    heads.add(seat.unitId);
  }
  const next = { ...before, units: units.rows, positions: positions.rows };
  return { after: next, changes: changed };
}

export function scenarioSummary(
  before: StructureFrame,
  after: StructureFrame,
  changed: StoredScenario["changes"],
) {
  const lines = [];
  const label = (
    rows: { id: string; name?: string; label?: string }[],
    id: string | null,
    empty: string,
  ) => {
    const target = rows.find((row) => row.id === id);
    return target?.name ?? target?.label ?? empty;
  };
  for (const id of changed.units) {
    const a = before.units.find((row) => row.id === id)!,
      b = after.units.find((row) => row.id === id)!;
    lines.push(
      `Unidade ${a.name}: ${a.name} (${label(before.units, a.parentId, "raiz")}) → ${b.name} (${label(after.units, b.parentId, "raiz")})`,
    );
  }
  for (const id of changed.positions) {
    const a = before.positions.find((row) => row.id === id)!,
      b = after.positions.find((row) => row.id === id)!;
    lines.push(
      `Posição ${a.label}: ${a.label} · ${label(before.units, a.unitId, "sem unidade")} · reporte: ${label(before.positions, a.reportsTo, "sem reporte")} → ${b.label} · ${label(after.units, b.unitId, "sem unidade")} · reporte: ${label(after.positions, b.reportsTo, "sem reporte")}`,
    );
  }
  return lines;
}
