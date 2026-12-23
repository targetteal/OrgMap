import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ContractCommand, ContractPlan, ContractPlanSummary } from "../../../packages/contracts/goal-contracting.js";
import { fail, id, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime } from "../../src/runtime.js";
import { applyContractCommand, contractPending, currentOffer } from "./contracting-domain.js";
import { currentSelections, rosterMembers, sameOccupants, type GoalRosterInput, type GoalSource } from "../../../packages/contracts/goal-roster.js";
import { goalAccess } from "./ports.js";

const reason = z.string().trim().min(1).max(1000);
const note = z.string().trim().max(1000);
const terms = z.strictObject({
  title: z.string().trim().min(1).max(180),
  outcome: z.string().trim().min(1).max(4000),
  support: z.string().trim().max(2000),
  dueOn: z.iso.date(),
});
export type GoalStructurePort = (ctx: Ctx, core: ModuleRuntime) => Promise<GoalSource[]>;
const selections = z.array(z.strictObject({
  kind: z.enum(["UNIT", "POSITION", "ROLE", "CIRCLE"]),
  id: z.uuid(), duty: z.enum(["NEGOTIATE", "REVIEW"]), memberIds: z.array(z.uuid()).min(1).max(80),
})).max(60).refine(items => new Set(items.map(s => s.kind + s.id)).size === items.length);
const refreshInput = z.strictObject({
  version: z.number().int().positive(),
  selections: selections.refine(rows => rows.length > 0),
});
const planInput = z.strictObject({
  title: z.string().trim().min(1).max(180),
  periodId: z.uuid(),
  participantIds: z.array(z.uuid()).max(60),
  reviewerIds: z.array(z.uuid()).max(20),
  selections: selections.default([]),
});
const seq = z.number().int().positive();
const item = { itemId: z.uuid(), offerVersion: seq };
const commandInput: z.ZodType<ContractCommand> = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("ADD"), origin: z.enum(["DIRECTION", "TEAM", "PARTNERSHIP"]),
    rule: z.enum(["ACCEPT", "ACKNOWLEDGE", "CAPACITY"]), required: z.boolean(),
    recipientId: z.uuid(), goalId: z.uuid().nullable(), terms,
  }),
  z.strictObject({ action: z.literal("REVISE"), ...item, terms, note: reason }),
  z.strictObject({ action: z.literal("CONFIRM"), ...item, note }),
  z.strictObject({ action: z.enum(["DECLINE", "WITHDRAW"]), ...item, note: reason }),
  z.strictObject({ action: z.enum(["SUBMIT", "REOPEN"]), version: seq }),
  z.strictObject({ action: z.literal("APPROVE"), round: seq, note }),
  z.strictObject({ action: z.literal("RETURN"), round: seq, note: reason }),
]);
function parse<S extends z.ZodType>(schema: S, request: FastifyRequest): z.output<S> {
  const result = schema.safeParse(request.body);
  if (!result.success) return fail(400, "INVALID_REQUEST");
  return result.data;
}
function regularMember(ctx: Ctx) {
  return ctx.member.member_type !== "GUEST" && ctx.member.status === "ACTIVE";
}
function requireMember(ctx: Ctx) {
  if (!regularMember(ctx))
    fail(404, "RESOURCE_NOT_FOUND");
}
async function requireActive(ctx: Ctx, ids: string[]) {
  const { rowCount } = await ctx.c.query(
    "SELECT id FROM members WHERE organization_id=$1 AND id=ANY($2::uuid[]) AND status='ACTIVE' AND member_type<>'GUEST'",
    [ctx.org.id, ids],
  );
  if (rowCount !== new Set(ids).size) fail(422, "GOAL_CONTRACT_PARTICIPANT");
}
type StoredPlan = Omit<ContractPlan, "periodTitle">;
type Row = { document: StoredPlan; period_title: string };

async function sharePlan(ctx: Ctx, row: Row): Promise<ContractPlan> {
  const plan = row.document;
  const actor = ctx.member.id;
  const privileged = plan.coordinatorId === actor || (plan.reviewerIds.includes(actor) &&
    (!plan.currentSelections || !plan.roster || rosterMembers({ ...plan.roster, selections: plan.currentSelections }, plan.coordinatorId).reviewerIds.includes(actor)));
  const visible = privileged ? plan.items : plan.items.filter((entry) =>
    entry.authorId === actor || entry.recipientId === actor,
  );
  const itemIds = new Set(visible.map((entry) => entry.id));
  const goalIds = [...new Set(visible.flatMap((entry) => entry.goalId ? [entry.goalId] : []))];
  const readable = new Set<string>();
  if (goalIds.length) {
    const { rows } = await ctx.c.query(
      "SELECT * FROM goals WHERE organization_id=$1 AND id=ANY($2::uuid[])",
      [ctx.org.id, goalIds],
    );
    for (const goal of rows) if (await goalAccess(ctx, goal)) readable.add(goal.id);
  }
  return {
    ...plan, periodTitle: row.period_title,
    items: visible.map((entry) => ({ ...entry, goalId: entry.goalId && readable.has(entry.goalId) ? entry.goalId : null })),
    reviews: plan.reviews.map((review) => ({
      ...review,
      items: review.items.filter((entry) => itemIds.has(entry.itemId)),
      // Reasons for the collective decision are visible to its reviewers and coordinator.
      decisions: privileged ? review.decisions : [],
    })),
  };
}

function checkRoster(input: GoalRosterInput, coordinator: string, sources: GoalSource[]) {
  const resolved = currentSelections(input.selections, sources);
  if (!sameOccupants(input.selections, resolved)) fail(409, "GOAL_STRUCTURE_CHANGED");
  const roster = {
    reviewerIds: input.reviewerIds, participantIds: input.participantIds, selections: resolved,
  };
  const members = rosterMembers(roster, coordinator);
  if (members.reviewerIds.includes(coordinator) || !members.reviewerIds.length)
    fail(422, "GOAL_CONTRACT_PARTICIPANT");
  if (members.reviewerIds.length > 20 || members.participantIds.length > 81)
    fail(422, "GOAL_ROSTER_LIMIT");
  return { ...members, ...(resolved.length ? { roster } : {}) };
}

function changedRoster(plan: StoredPlan, source: GoalSource[]) {
  if (!plan.roster) return undefined;
  const current = currentSelections(plan.roster.selections, source);
  return sameOccupants(plan.roster.selections, current) ? undefined : current;
}

function retainedAccess(plan: StoredPlan, actor: string, sources: GoalSource[]) {
  if (!plan.roster || actor === plan.coordinatorId) return true;
  const members = rosterMembers({ ...plan.roster, selections: currentSelections(plan.roster.selections, sources) }, plan.coordinatorId);
  return members.participantIds.includes(actor) || plan.items.some(i => i.authorId === actor || i.recipientId === actor);
}

export function registerGoalContracting(app: FastifyInstance, core: ModuleRuntime, base: string, structuralRefs?: GoalStructurePort) {
  const path = base + "/goals/contracts";
  async function sources(ctx: Ctx) {
    requireMember(ctx);
    return structuralRefs ? structuralRefs(ctx, core) : [];
  }
  app.get(path + "/structure", request => core.tenant(request, false, async ctx => ({ refs: await sources(ctx) })));

  async function find(ctx: Ctx, planId: string, write = false): Promise<Row> {
    const { rows } = await ctx.c.query<Row>(
      `SELECT p.document, period.title AS period_title
       FROM goal_contract_plans p JOIN goal_periods period
       ON period.organization_id=p.organization_id AND period.id=p.period_id
       WHERE p.organization_id=$1 AND p.id=$2 AND p.participant_ids @> ARRAY[$3]::uuid[]
       ${write ? "FOR UPDATE OF p" : ""}`,
      [ctx.org.id, planId, ctx.member.id],
    );
    const row = rows[0] ?? fail(404, "RESOURCE_NOT_FOUND");
    if (row.document.roster) {
      const refs = await sources(ctx);
      if (!retainedAccess(row.document, ctx.member.id, refs)) fail(404, "RESOURCE_NOT_FOUND");
      const current = changedRoster(row.document, refs);
      if (current) row.document.currentSelections = current;
    }
    return row;
  }

  app.get(path, (request) => core.tenant(request, false, async (ctx) => {
    requireMember(ctx);
    const { rows } = await ctx.c.query<Row>(
      `SELECT p.document, period.title AS period_title
       FROM goal_contract_plans p JOIN goal_periods period
       ON period.organization_id=p.organization_id AND period.id=p.period_id
       WHERE p.organization_id=$1 AND p.participant_ids @> ARRAY[$2]::uuid[]
       ORDER BY p.updated_at DESC,p.id`,
      [ctx.org.id, ctx.member.id],
    );
    const refs = rows.some(r => r.document.roster) ? await sources(ctx) : [];
    const items: ContractPlanSummary[] = rows.filter(r => retainedAccess(r.document, ctx.member.id, refs)).map(({ document, period_title }) => ({
      id: document.id, title: document.title, periodTitle: period_title,
      state: document.state, pending: changedRoster(document, refs)
        ? Number(document.coordinatorId === ctx.member.id && document.state !== "ACTIVE")
        : contractPending(document, ctx.member.id),
    }));
    return { items };
  }));

  app.post(path, async (request, reply) => {
    const input = parse(planInput, request);
    const plan = await core.tenant(request, { mode: "write", authorize: regularMember }, async (ctx) => {
      requireMember(ctx);
      const coordinatorId = ctx.member.id;
      const membership = checkRoster(input, coordinatorId, input.selections.length ? await sources(ctx) : []);
      await requireActive(ctx, membership.participantIds);
      const { rows } = await ctx.c.query(
        "SELECT title FROM goal_periods WHERE organization_id=$1 AND id=$2 AND NOT archived",
        [ctx.org.id, input.periodId],
      );
      if (!rows[0]) fail(404, "RESOURCE_NOT_FOUND");
      const document: StoredPlan = {
        id: uuid(), title: input.title, periodId: input.periodId, coordinatorId,
        ...membership, version: 1, state: "DRAFT", items: [], reviews: [],
      };
      await ctx.c.query(
        "INSERT INTO goal_contract_plans (organization_id,id,period_id,participant_ids,document) VALUES ($1,$2,$3,$4,$5)",
        [ctx.org.id, document.id, document.periodId, document.participantIds, document],
      );
      await core.changed(ctx, request, document.id, "goal.contract.created");
      return { ...document, periodTitle: rows[0].title };
    });
    return reply.code(201).send(plan);
  });

  app.get<{ Params: { planId: string } }>(path + "/:planId", (request) =>
    core.tenant(request, false, async (ctx) => {
      requireMember(ctx);
      return sharePlan(ctx, await find(ctx, id(request.params.planId)));
    }),
  );

  app.post<{ Params: { planId: string } }>(path + "/:planId/refresh", request =>
    core.tenant(request, {
      mode: "write", authorize: regularMember,
      beforeReplay: async (ctx, result) => {
        Object.assign(result, await sharePlan(ctx, await find(ctx, id(request.params.planId))));
      },
    }, async ctx => {
      const input = parse(refreshInput, request);
      const row = await find(ctx, id(request.params.planId), true);
      const plan = row.document;
      if (ctx.member.id !== plan.coordinatorId) fail(403, "ACTION_DENIED");
      if (input.version !== plan.version) fail(409, "VERSION_CONFLICT");
      const original = plan.roster;
      if (!original || !plan.currentSelections || plan.state === "ACTIVE")
        return fail(409, "GOAL_CONTRACT_STATE");
      // A refresh can only confirm the new occupants of the same sources and duties.
      if (!sameOccupants(input.selections, plan.currentSelections)) fail(409, "GOAL_STRUCTURE_CHANGED");
      const membership = checkRoster({ ...original, selections: input.selections }, plan.coordinatorId, await sources(ctx));
      await requireActive(ctx, membership.participantIds);
      // Bilateral commitments remain personal. A successor never signs the former occupant's offer.
      const parties = plan.items.flatMap(entry => [entry.authorId, entry.recipientId]);
      Object.assign(plan, membership);
      plan.participantIds = [...new Set([...membership.participantIds, ...parties])];
      if (plan.participantIds.length > 81) fail(422, "GOAL_ROSTER_LIMIT");
      delete plan.currentSelections;
      if (plan.state === "REVIEW") plan.state = "NEGOTIATING";
      plan.version++;
      await ctx.c.query(
        "UPDATE goal_contract_plans SET document=$3, participant_ids=$4, updated_at=now() WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, plan.id, plan, plan.participantIds],
      );
      await core.changed(ctx, request, plan.id, "goal.contract.roster");
      return sharePlan(ctx, row);
    }),
  );

  app.post<{ Params: { planId: string } }>(path + "/:planId/actions", (request) =>
    core.tenant(request, {
      mode: "write",
      authorize: regularMember,
      beforeReplay: async (ctx, result) => {
        const row = await find(ctx, id(request.params.planId));
        Object.assign(result, await sharePlan(ctx, row));
      },
    }, async (ctx) => {
      requireMember(ctx);
      const row = await find(ctx, id(request.params.planId), true);
      const command = parse(commandInput, request);
      const plan = { ...row.document, periodTitle: row.period_title };
      if (plan.currentSelections && command.action !== "REOPEN") fail(409, "GOAL_STRUCTURE_CHANGED");
      delete plan.currentSelections;
      if (command.action === "ADD") {
        await requireActive(ctx, [command.recipientId]);
        if (command.goalId) {
          const { rows } = await ctx.c.query(
            `SELECT g.* FROM goals g JOIN goal_period_links l ON l.organization_id=g.organization_id AND l.goal_id=g.id
             WHERE g.organization_id=$1 AND g.id=$2 AND l.period_id=$3 AND g.lifecycle<>'ARCHIVED'`,
            [ctx.org.id, command.goalId, plan.periodId],
          );
          if (!rows[0] || !(await goalAccess(ctx, rows[0]))) fail(404, "RESOURCE_NOT_FOUND");
        }
      }
      if (command.action === "SUBMIT") {
        if (plan.coordinatorId !== ctx.member.id) fail(403, "ACTION_DENIED");
        const confirmed = plan.items.filter((entry) => currentOffer(entry).decision?.type === "CONFIRMED");
        await requireActive(ctx, [...new Set([...plan.reviewerIds,
          ...confirmed.flatMap((entry) => [entry.authorId, entry.recipientId])])]);
      }
      if (command.action === "APPROVE" && plan.state === "REVIEW" && plan.reviewerIds.includes(ctx.member.id)) {
        const round = plan.reviews.at(-1);
        if (round?.number === command.round && round.decisions.length + 1 === plan.reviewerIds.length) {
          const included = new Set(round.items.map((entry) => entry.itemId));
          await requireActive(ctx, [...plan.reviewerIds,
            ...plan.items.filter((entry) => included.has(entry.id)).flatMap((entry) => [entry.authorId, entry.recipientId])]);
        }
      }
      if (command.action === "CONFIRM") {
        const entry = plan.items.find((entry) => entry.id === command.itemId);
        if (entry?.rule === "CAPACITY" && currentOffer(entry).pendingFor === ctx.member.id && !command.note)
          fail(422, "GOAL_CONTRACT_CAPACITY_NOTE");
      }
      applyContractCommand(plan, command, ctx.member.id, new Date().toISOString(), uuid());
      const { periodTitle: _, ...document } = plan;
      await ctx.c.query(
        "UPDATE goal_contract_plans SET document=$3, updated_at=now() WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, plan.id, document],
      );
      await core.changed(ctx, request, plan.id, "goal.contract." + command.action.toLowerCase());
      return sharePlan(ctx, await find(ctx, plan.id));
    }),
  );
}
