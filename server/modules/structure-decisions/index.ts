import {weeklyPlan} from "./capacity.js";
import { z } from "zod";
import type { FastifyRequest } from "fastify";
import { fail, id, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, OrgMapModule } from "../../src/runtime.js";
import { structuralRefs, type StructuralRef, type Actor } from "./ports.js";

type Options = {
  decisionPages: (
    ctx: Ctx,
    filter: { id: string; lock?: boolean } | { query: string },
  ) => Promise<{ id: string; title: string; revision: string }[]>;
  lockStructure: (ctx: Ctx) => Promise<void>;
  can: (ctx: Ctx, action: string) => Promise<boolean>;
  transfer: (
    ctx: Ctx,
    request: FastifyRequest,
    core: ModuleRuntime,
    input: {
      unitId: string;
      sourceId: string | null;
      destinationId: string;
      decisionId: string;
      apply: boolean;
    },
  ) => Promise<void>;
};
const ref = z.uuid();
const scope = ref.nullable().default(null);
const title = z.string().trim().min(1).max(180);
const description = z.string().trim().max(4000).default("");
const version = z.number().int().positive();
const mode = z.enum(["APPROVE", "CONSENT", "CONSULT", "INFORM"]);
const participant = z.strictObject({
  refId: ref,
  mode,
  expectedMemberIds: z.array(ref).max(10000).optional(),
});
const cents = z.number().int().min(0).max(999999999999).nullable().optional();
const today = (ctx: Ctx) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: ctx.org.time_zone }).format(
    new Date(),
  );
const rule = z.strictObject({
  kind: z.enum(["LINK", "AUTHORITY"]),
  subject: title,
  maxCents: cents,
  relation: z.enum(["COOPERATION", "DEPENDENCY", "REPRESENTATION", "ACCOUNTABILITY", "REPORTING"]).optional(),
  enforceTransfer: z.boolean().default(false),
  subunitReview: z.enum(["APPROVE","CONSENT"]).optional(),
  enforceScenario: z.boolean().default(false),
  scopeId: scope,
  refId: ref,
  description,
  startsOn: z.iso.date().nullable().default(null),
  endsOn: z.iso.date().nullable().default(null),
});
const proposal = z.strictObject({
  pageId: ref.optional(),
  title,
  description,
  scopeId: scope,
  destinationId: scope,
  followUp: z.strictObject({
    amountCents: z.number().int().positive().max(999999999999),
    task: title,
  }).optional(),
  sequential: z.boolean().optional(),
  areaRules: z.array(z.strictObject({id: ref, version})).max(2).optional(),
  basis: z.strictObject({ id: ref, version, amountCents: cents }).optional(),
  participants: z.array(participant).min(1).max(60),
});
const command = z.strictObject({
  version,
  action: z.enum(["AGREE", "OBJECT", "COMMENT", "REVISE", "CANCEL", "APPLY"]),
  note: z.string().trim().max(2000).default(""),
  description: description.optional(),
  amountCents: z.number().int().positive().max(999999999999).optional(),
  expectedSourceId: ref.nullable().optional(),
});
type Basis = z.output<typeof participant>;
type Participant = Basis & {
  people: Actor[];
  name: string;
  parentId: string | null;
  kind: StructuralRef["kind"];
};
type Response = {
  memberId: string;
  answer: "AGREE" | "OBJECT" | "COMMENT";
  note: string;
};
type Event = {
  actorId: string;
  actorName: string;
  at: string;
  action: string;
  note: string;
  round: number;
  sourceId?: string | null;
  sourceName?: string;
  amountCents?: number;
  carried?: boolean;
  participants?: Participant[];
  description?: string;
};
type Decision = Omit<z.output<typeof proposal>, "participants"> & {
  kind: "DECISION";
  pageRevision?: string;
  scenarioReview?: ScenarioReview;
  authorId: string;
  id: string;
  version: number;
  round: number;
  sourceId: string | null;
  sourceName?: string;
  ruleSubject?: string;
  status: "OPEN" | "BLOCKED" | "APPROVED" | "CANCELLED" | "READY" | "CHANGED";
  participants: Participant[];
  responses: Response[];
  events: Event[];
};
type Rule = z.output<typeof rule> & {
  id: string;
  version: number;
  retired?: boolean;
  history: (z.output<typeof rule> & {
    refName: string;
    scopeName: string | null;
    people: Actor[];
    at: string;
    actorId: string;
    version: number;
    retired?: boolean;
  })[];
};
type Entry = Rule | Decision;
type Directory = Map<string, StructuralRef>;
function parse<S extends z.ZodType>(schema: S, r: FastifyRequest): z.output<S> {
  const checked = schema.safeParse(r.body);
  return checked.success ? checked.data : fail(400, "INVALID_REQUEST");
}
const directory = async (ctx: Ctx, core: ModuleRuntime): Promise<Directory> =>
  new Map((await structuralRefs(ctx, core)).map((x) => [x.id, x]));
const required = (p: Basis) => p.mode === "APPROVE" || p.mode === "CONSENT";
const participates = (p: Participant, member: string) =>
  p.people.some((x) => x.id === member);
const authorOrParticipant = (x: Decision, member: string) =>
  x.authorId === member || x.participants.some((p) => participates(p, member));
function resolve(list: Basis[], refs: Directory): Participant[] {
  if (
    new Set(list.map((p) => p.refId)).size !== list.length ||
    !list.some(required)
  )
    fail(422, "INVALID_REQUEST");
  return list.map(({ mode, refId, expectedMemberIds }) => {
    const r = refs.get(refId);
    if (!r) return fail(404, "RESOURCE_NOT_FOUND");
    if (expectedMemberIds) {
      const expected = new Set(expectedMemberIds);
      if (
        expected.size !== r.people.length ||
        r.people.some((m) => !expected.has(m.id))
      )
        fail(409, "VERSION_CONFLICT");
    }
    if (!r.people.length) fail(422, "VACANT_REFERENCE");
    return {
      mode,
      refId,
      name: r.name,
      people: r.people,
      parentId: r.parentId,
      kind: r.kind,
    };
  });
}
function checkSequence(d: Decision) {
  if (!d.sequential) return;
  const stages = d.participants.filter(required);
  const people = stages.flatMap(stage => stage.people.map(m => m.id));
  if (stages.length < 2 || people.length !== new Set(people).size)
    fail(422, "DISTINCT_STAGES_REQUIRED");
}
function changed(d: Decision, refs: Directory) {
  if (d.status === "APPROVED" || d.status === "CANCELLED") return false;
  if (d.scopeId && !refs.has(d.scopeId)) return true;
  if (
    d.destinationId &&
    (!refs.has(d.destinationId) ||
      refs.get(d.scopeId!)?.parentId !== d.sourceId)
  )
    return true;
  return d.participants.some((p) => {
    const basis = refs.get(p.refId);
    const live = basis?.people;
    return (
      !live ||
      (p.parentId !== undefined && basis?.parentId !== p.parentId) ||
      live.length !== p.people.length ||
      live.some((m, i) => m.id !== p.people[i].id)
    );
  });
}
function history(ctx: Ctx, d: Decision, action: string, note: string) {
  d.events.push({
    actorId: ctx.member.id,
    actorName: ctx.account.display_name,
    at: new Date().toISOString(),
    round: d.round,
    action,
    note,
    ...(action === "CREATE" || action === "REVISE"
      ? {
          ...(d.followUp ? {amountCents:d.followUp.amountCents,carried:d.responses.length>0} : {}),
          participants: d.participants,
          description: d.description,
          ...(d.destinationId
            ? { sourceId: d.sourceId, sourceName: d.sourceName }
            : {}),
        }
      : {}),
  });
}
async function load(ctx: Ctx, r: FastifyRequest, expected: number) {
  const key = id((r.params as { id: string }).id);
  const { rows } = await ctx.c.query<{ document: Entry }>(
    "SELECT document FROM structure_decisions WHERE organization_id=$1 AND id=$2 FOR UPDATE",
    [ctx.org.id, key],
  );
  const item = rows[0]?.document;
  if (
    !item ||
    (item.kind === "DECISION" && !authorOrParticipant(item, ctx.member.id))
  )
    return fail(404, "RESOURCE_NOT_FOUND");
  if (item.version !== expected) fail(409, "VERSION_CONFLICT");
  return item;
}
async function save(
  ctx: Ctx,
  item: Entry,
  request: FastifyRequest,
  core: ModuleRuntime,
) {
  const input = [
    ctx.org.id,
    item.id,
    item.kind,
    JSON.stringify(item),
    item.version,
  ];
  const result =
    item.version === 1
      ? await ctx.c.query(
          "INSERT INTO structure_decisions(organization_id,id,kind,document,version) VALUES($1,$2,$3,$4,$5)",
          input,
        )
      : await ctx.c.query(
          "UPDATE structure_decisions SET document=$4,version=$5,updated_at=now() WHERE organization_id=$1 AND id=$2 AND kind=$3 AND version=$5::integer-1",
          input,
        );
  if (result.rowCount !== 1) fail(409, "VERSION_CONFLICT");
  await core.changed(
    ctx,
    request,
    item.id,
    item.kind === "DECISION"
      ? "structure.decision.changed"
      : "structure.rule.changed",
  );
  return { id: item.id, version: item.version };
}
// All callers hold the organization map lock through commit. The policy
// survives vacancy and module changes, even if the directory omits a reference.
async function transferPolicy(ctx: Ctx, unitId: string) {
  const result = await ctx.c.query<{ document: Rule }>(
    `SELECT document FROM structure_decisions WHERE organization_id=$1
     AND kind='AUTHORITY' AND document->>'scopeId'=$2
     AND document->>'enforceTransfer'='true'
     AND document->>'retired' IS DISTINCT FROM 'true'`,
    [ctx.org.id, unitId],
  );
  if (result.rows.length > 1) return fail(409, "TRANSFER_POLICY_CONFLICT");
  return result.rows[0]?.document;
}
async function areaPolicies(ctx: Ctx, parents: (string | null)[]) {
  const ids = [...new Set(parents.filter((id): id is string => !!id))];
  if (!ids.length) return [];
  const result = await ctx.c.query<{document: Rule}>(
    `SELECT document FROM structure_decisions WHERE organization_id=$1
     AND kind='AUTHORITY' AND document->>'scopeId'=ANY($2::text[])
     AND document->>'subunitReview' IS NOT NULL
     AND document->>'retired' IS DISTINCT FROM 'true'`, [ctx.org.id, ids]);
  return result.rows.map(row => row.document);
}
function sameAreaRules(d:Decision, policies:Rule[]) {
  const expected = d.areaRules ?? [];
  if (expected.length !== policies.length) return false;
  return policies.every(rule => expected.some(row => row.id === rule.id && row.version === rule.version) &&
    d.participants.some(p => p.refId === rule.refId && p.mode === rule.subunitReview));
}
export async function assertAreaTransferAllowed(ctx: Ctx, parents: (string | null)[]) {
  if ((await areaPolicies(ctx,parents)).length) fail(409, "AREA_REVIEW_REQUIRED");
}
export async function assertDirectTransferAllowed(ctx: Ctx, unitId: string) {
  if (await transferPolicy(ctx, unitId)) fail(409, "TRANSFER_REVIEW_REQUIRED");
}
type ScenarioRequirement = { id: string; version: number; refId: string };
type ScenarioReview = {
  id: string;
  movedUnits: string[];
  requirements: ScenarioRequirement[];
};

async function scenarioPolicy(ctx: Ctx) {
  const result = await ctx.c.query<{ document: Rule }>(
    `SELECT document FROM structure_decisions WHERE organization_id=$1
     AND kind='AUTHORITY' AND document->>'enforceScenario'='true'
     AND document->>'retired' IS DISTINCT FROM 'true'`,
    [ctx.org.id],
  );
  if (result.rows.length > 1) return fail(409, "SCENARIO_POLICY_CONFLICT");
  return result.rows[0]?.document;
}

async function requirements(ctx: Ctx, units: string[]) {
  const policy = await scenarioPolicy(ctx);
  if (!policy) return [];
  const rows = [policy];
  for (const unit of units) {
    const extra = await transferPolicy(ctx, unit);
    if (extra) rows.push(extra);
  }
  return rows.map(({ id, version, refId }) => ({ id, version, refId }));
}

async function policyChanged(ctx: Ctx, review: ScenarioReview) {
  const current = await requirements(ctx, review.movedUnits);
  return current.length !== review.requirements.length || current.some((row, index) => {
    const prior = review.requirements[index];
    return row.id !== prior.id || row.version !== prior.version || row.refId !== prior.refId;
  });
}

/** A scenario owns its exact decision. A client cannot attach an unrelated
 * approval or replace the terms through the ordinary proposal editor. */
export function scenarioReviewPort(core: ModuleRuntime) {
  return {
    async create(ctx: Ctx, r: FastifyRequest, input: {
      id: string; title: string; body: string; movedUnits: string[];
      expected: { id: string; version: number; members: string[] }[];
    }) {
      const rules = await requirements(ctx, input.movedUnits);
      if (!rules.length) return fail(409, "SCENARIO_POLICY_REQUIRED");
      if (rules.length !== input.expected.length ||
          new Set(input.expected.map(x => x.id)).size !== rules.length)
        return fail(409, "AUTHORITY_CHANGED");
      const refs = await directory(ctx, core);
      const participants = new Map<string, Participant>();
      for (const rule of rules) {
        const match = input.expected.find(x => x.id === rule.id && x.version === rule.version);
        if (!match) return fail(409, "AUTHORITY_CHANGED");
        const [participant] = resolve([{ refId: rule.refId, mode: "APPROVE",
          expectedMemberIds: match.members }], refs);
        participants.set(rule.refId, participant);
      }
      const decision: Decision = {
        kind: "DECISION", id: uuid(), sourceId: null, scopeId: null, destinationId: null,
        title: input.title, description: input.body, authorId: ctx.member.id,
        version: 1, round: 1, status: "OPEN", responses: [], events: [],
        participants: [...participants.values()],
        scenarioReview: { id: input.id, movedUnits: input.movedUnits, requirements: rules },
      };
      history(ctx, decision, "CREATE", "");
      return save(ctx, decision, r, core);
    },
    async state(ctx: Ctx, id: string, scenarioId: string) {
      const { rows } = await ctx.c.query<{ document: Decision }>(
        "SELECT document FROM structure_decisions WHERE organization_id=$1 AND id=$2 AND kind='DECISION'",
        [ctx.org.id, id]);
      const d = rows[0]?.document;
      if (!d || d.scenarioReview?.id !== scenarioId || !authorOrParticipant(d, ctx.member.id)) return null;
      const outdated = d.status !== "APPROVED" && d.status !== "CANCELLED" &&
        (changed(d, await directory(ctx, core)) || await policyChanged(ctx, d.scenarioReview));
      const ready = !outdated && (d.status === "READY" || d.status === "APPROVED");
      return { id, state: outdated ? "CHANGED" : d.status, revision: d.round,
        verdict: ready ? "ADOPT" : null, applyState: d.status === "APPROVED" ? "APPLIED" : "PENDING",
        structural: true, mayApply: d.authorId === ctx.member.id };
    },
    async apply(ctx: Ctx, r: FastifyRequest, id: string, scenarioId: string) {
      const { rows } = await ctx.c.query<{ document: Decision }>(
        "SELECT document FROM structure_decisions WHERE organization_id=$1 AND id=$2 AND kind='DECISION' FOR UPDATE",
        [ctx.org.id, id]);
      const d = rows[0]?.document;
      if (!d || d.scenarioReview?.id !== scenarioId || d.authorId !== ctx.member.id)
        return fail(403, "ACTION_DENIED");
      if (d.status !== "READY" || changed(d, await directory(ctx, core)) ||
          await policyChanged(ctx, d.scenarioReview)) return fail(409, "AUTHORITY_CHANGED");
      d.status = "APPROVED";
      d.version++;
      history(ctx, d, "APPLY", "");
      await save(ctx, d, r, core);
    },
  };
}

export function createStructureDecisions(options: Options): OrgMapModule {
  return async (app, core) => {
    const base = "/api/v1/organizations/:organizationId/structure-decisions";
    const regular = (ctx: Ctx) =>
      ctx.member.member_type === "MEMBER" && ctx.member.status === "ACTIVE";
    const write = {
      mode: "write" as const,
      authorize: async (ctx: Ctx) => {
        if (!regular(ctx)) return false;
        await options.lockStructure(ctx);
        return true;
      },
    };
    const manage = {
      mode: "write" as const,
      authorize: async (ctx: Ctx) => {
        if (!regular(ctx) || !(await options.can(ctx, "settings.manage")))
          return false;
        await options.lockStructure(ctx);
        return true;
      },
    };
    app.get(base + "/capacity", r=>core.tenant(r,false,async ctx=>{
      if(!regular(ctx)) return fail(403,"ACTION_DENIED");
      return weeklyPlan(ctx,core,r,await options.can(ctx,"settings.manage"));
    }));
    app.post(base + "/capacity",r=>core.tenant(r,write,async ctx=>
      weeklyPlan(ctx,core,r,await options.can(ctx,"settings.manage"),true)));
    app.get(base + "/sources", (r) =>
      core.tenant(r, false, async (ctx) => {
        if (!regular(ctx)) return fail(403, "ACTION_DENIED");
        const result = z
          .object({ query: z.string().max(180).default("") })
          .safeParse(r.query);
        if (!result.success) return fail(400, "INVALID_REQUEST");
        return { pages: (await options.decisionPages(ctx, result.data)).map(({id,title}) => ({id,title})) };
      }),
    );
    app.get(base + "/decisions/:id/source", (r) =>
      core.tenant(r, false, async (ctx) => {
        if (!regular(ctx)) return fail(403, "ACTION_DENIED");
        const key = id((r.params as { id: string }).id);
        const { rows } = await ctx.c.query<{ document: Decision }>(
          "SELECT document FROM structure_decisions WHERE organization_id=$1 AND id=$2 AND kind='DECISION'",
          [ctx.org.id, key],
        );
        const item = rows[0]?.document;
        if (!item || !authorOrParticipant(item, ctx.member.id) || !item.pageId)
          return fail(404, "RESOURCE_NOT_FOUND");
        const [page] = await options.decisionPages(ctx, { id: item.pageId });
        return { page: page ? {id:page.id,title:page.title} : null, ...(page && item.followUp ? {outdated:page.revision !== item.pageRevision} : {}) };
      }),
    );
    app.get(base, (r) =>
      core.tenant(r, { mode: "read", sharedRead: true }, async (ctx) => {
        const refs = await directory(ctx, core);
        const { rows } = await ctx.c.query<{ document: Entry }>(
          `SELECT document FROM structure_decisions WHERE organization_id=$1
    AND ((kind<>'DECISION' AND document->>'retired' IS DISTINCT FROM 'true') OR
       document->>'authorId'=$2 OR document->'participants' @> jsonb_build_array(jsonb_build_object('people',jsonb_build_array(jsonb_build_object('id',$2::text)))))
    ORDER BY updated_at DESC,id`,
          [ctx.org.id, ctx.member.id],
        );
        const decisions: Decision[] = [],
          rules: Rule[] = [];
        const authorities = rows.map(row => row.document).filter(
          (x): x is Rule => x.kind === "AUTHORITY");
        const byArea = new Map(authorities.filter(rule => rule.subunitReview && rule.scopeId)
          .map(rule => [rule.scopeId!, rule]));
        const scenarioRules = authorities.filter(x => x.enforceScenario || x.enforceTransfer);
        const byId = new Map(authorities.map(rule => [rule.id, rule]));
        const date = today(ctx);
        const activeSubjects = new Map<string, Rule[]>();
        for (const rule of authorities) {
          if ((rule.startsOn && rule.startsOn > date) || (rule.endsOn && rule.endsOn < date)) continue;
          const key = normalize(rule.subject);
          const list = activeSubjects.get(key) ?? [];
          list.push(rule);
          activeSubjects.set(key, list);
        }
        // Project holds onto the reader's existing queue. Never rewrite a
        // recorded round or grant access to the successor of a previous voter.
        function holdReason(d: Decision) {
          if (d.status === "APPROVED" || d.status === "CANCELLED") return;
          if (d.destinationId) {
            const policies = [d.sourceId, d.destinationId].flatMap(id => id && byArea.has(id) ? [byArea.get(id)!] : []);
            if (!sameAreaRules(d, policies)) return "AREA_CHANGED";
          }
          if (d.basis) {
            const authority = byId.get(d.basis.id);
            if (!authority) return "RETIRED";
            if (authority.endsOn && authority.endsOn < date) return "EXPIRED";
            if (authority.startsOn && authority.startsOn > date) return "NOT_STARTED";
            if (authority.version !== d.basis.version) return "REPLACED";
            const same = activeSubjects.get(normalize(authority.subject));
            if (same?.some(other => other.id !== authority.id &&
                (!other.scopeId || other.scopeId === d.scopeId))) return "OVERLAP";
          }
          if (d.participants.some(p => !refs.get(p.refId)?.people.length)) return "VACANT";
          if (d.status === "CHANGED") return "STRUCTURE";
        }
        for (const { document: d } of rows) {
          if (d.kind === "DECISION") {
            if (!authorOrParticipant(d, ctx.member.id)) continue;
            const review = d.scenarioReview;
            if (review && d.status !== "CANCELLED" && d.status !== "APPROVED") {
              const live = scenarioRules.filter(rule => rule.enforceScenario ||
                (rule.scopeId && review.movedUnits.includes(rule.scopeId)));
              if (live.length !== review.requirements.length ||
                  live.some(rule => !review.requirements.some(x => x.id === rule.id && x.version === rule.version)))
                d.status = "CHANGED";
            }
            if (changed(d, refs)) d.status = "CHANGED";
            decisions.push(d);
          } else if (d.enforceScenario || (refs.has(d.refId) && (!d.scopeId || refs.has(d.scopeId))))
            rules.push(d);
        }
        return {
          today: date,
          memberId: ctx.member.id,
          canManage: await options.can(ctx, "settings.manage"),
          canTransfer: await options.can(ctx, "organogram.manage"),
          refs: [...refs.values()],
          rules,
          decisions: decisions.map(({ pageId, pageRevision, ...rest }) => ({
            ...rest,
            hasSource: !!pageId,
            holdReason: holdReason(rest),
          })),
        };
      }),
    );
    const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
    // Writes hold the organization structure lock. Never choose a winner by
    // creation order, including for legacy rules that already overlap.
    async function checkAuthority(ctx: Ctx, candidate: z.output<typeof rule>, except?: string, day?: string, scopeId?: string | null) {
      const { rows } = await ctx.c.query<{document: Rule}>(
        `SELECT document FROM structure_decisions
         WHERE organization_id=$1 AND kind='AUTHORITY'
           AND document->>'retired' IS DISTINCT FROM 'true'
           AND id IS DISTINCT FROM $2::uuid`, [ctx.org.id, except ?? null],
      );
      const start = day ?? candidate.startsOn;
      const end = day ?? candidate.endsOn;
      const subject = normalize(candidate.subject);
      for (const {document: other} of rows) {
        if (other.scopeId && (day ? other.scopeId !== scopeId :
            candidate.scopeId && other.scopeId !== candidate.scopeId)) continue;
        if ((end && other.startsOn && other.startsOn > end) ||
            (start && other.endsOn && other.endsOn < start)) continue;
        if (normalize(other.subject) === subject) return fail(409, "AUTHORITY_OVERLAP");
      }
    }
    // A cycle is real only if every edge is in force on at least one common day.
    // Group reporting is structural. Accountability concerns a specific subject.
    async function checkChain(ctx: Ctx, edge: z.output<typeof rule>, except?: string) {
      const { rows } = await ctx.c.query<{document: Rule}>(
        `SELECT document FROM structure_decisions
          WHERE organization_id=$1 AND kind='LINK' AND document->>'relation'=$2
            AND document->>'retired' IS DISTINCT FROM 'true'
            AND id IS DISTINCT FROM $3::uuid`, [ctx.org.id, edge.relation, except ?? null],
      );
      const edges = new Map<string, Rule[]>();
      const start = edge.startsOn || "0000-01-01", end = edge.endsOn || "9999-12-31";
      const dates = new Set([start]);
      for (const { document: link } of rows) {
        if (!link.scopeId || (link.endsOn && link.endsOn < start) || (link.startsOn && link.startsOn > end)) continue;
        if (edge.relation === "ACCOUNTABILITY" && normalize(link.subject) !== normalize(edge.subject)) continue;
        if (link.startsOn && link.startsOn > start) dates.add(link.startsOn);
        const adjacent = edges.get(link.scopeId) ?? [];
        adjacent.push(link);
        edges.set(link.scopeId, adjacent);
      }
      for (const day of dates) {
        const reachable = new Set([edge.refId]);
        for (const current of reachable) {
          if (current === edge.scopeId) fail(422, edge.relation === "REPORTING" ? "REPORTING_CYCLE" : "ACCOUNTABILITY_CYCLE");
          for (const link of edges.get(current) ?? []) {
            if ((!link.startsOn || link.startsOn <= day) && (!link.endsOn || link.endsOn >= day))
              reachable.add(link.refId);
          }
        }
      }
    }
    async function saveRule(
      ctx: Ctx,
      r: FastifyRequest,
      values: z.output<typeof rule>,
      previous?: Rule,
      retired = false,
      known?: Directory,
    ) {
      const refs = known ?? await directory(ctx, core);
      if (
        (!refs.has(values.refId) && !(retired && previous?.enforceScenario)) ||
        (values.scopeId && !refs.has(values.scopeId))
      )
        fail(404, "RESOURCE_NOT_FOUND");
      if (
        (values.kind === "LINK" &&
          (!values.scopeId ||
            values.scopeId === values.refId ||
            values.maxCents != null)) ||
        (values.startsOn && values.endsOn && values.startsOn > values.endsOn)
      )
        fail(422, "INVALID_REQUEST");
      if (values.kind !== "LINK" && values.relation)
        return fail(422, "INVALID_REQUEST");
      if (values.kind === "LINK" && !retired) {
        values.relation ??= previous?.relation ?? "COOPERATION";
        const group = (key: string) =>
          ["UNIT", "CIRCLE"].includes(refs.get(key)!.kind);
        if (
          values.relation === "REPRESENTATION" &&
          (!group(values.scopeId!) || group(values.refId))
        )
          return fail(422, "REPRESENTATION_TARGET");
        if (
          values.relation === "DEPENDENCY" &&
          (!group(values.scopeId!) || !group(values.refId))
        )
          return fail(422, "DEPENDENCY_TARGET");
        if (values.relation === "ACCOUNTABILITY" || values.relation === "REPORTING") {
          if (!group(values.scopeId!) || !group(values.refId)) fail(422, "GROUP_RELATION_TARGET");
          await checkChain(ctx, values, previous?.id);
        }
      }
      if (previous?.subunitReview && !retired &&
          (!values.subunitReview || previous.scopeId !== values.scopeId))
        return fail(409, "TRANSFER_POLICY_RETIRE_FIRST");
      if (values.subunitReview && !retired) {
        if (values.kind !== "AUTHORITY" || values.enforceScenario || values.enforceTransfer ||
            !values.scopeId || refs.get(values.scopeId)?.kind !== "UNIT" ||
            values.maxCents != null || values.startsOn || values.endsOn)
          return fail(422, "INVALID_REQUEST");
        const existing = await areaPolicies(ctx,[values.scopeId]);
        if (existing.some(rule => rule.id !== previous?.id)) return fail(409, "AREA_POLICY_CONFLICT");
      }
      if (previous?.enforceScenario && !values.enforceScenario && !retired)
        return fail(409, "SCENARIO_POLICY_RETIRE_FIRST");
      if (values.enforceScenario && !retired) {
        if (values.kind !== "AUTHORITY" || values.scopeId || values.enforceTransfer ||
            values.startsOn || values.endsOn || values.maxCents != null)
          return fail(422, "INVALID_REQUEST");
        const existing = await scenarioPolicy(ctx);
        if (existing && existing.id !== previous?.id)
          return fail(409, "SCENARIO_POLICY_CONFLICT");
      }
      if (values.enforceTransfer && !retired) {
        if (
          values.kind !== "AUTHORITY" ||
          !values.scopeId ||
          refs.get(values.scopeId)?.kind !== "UNIT" ||
          values.maxCents != null ||
          values.startsOn ||
          values.endsOn
        )
          return fail(422, "INVALID_REQUEST");
        const existing = await transferPolicy(ctx, values.scopeId);
        if (existing && existing.id !== previous?.id)
          return fail(409, "TRANSFER_POLICY_CONFLICT");
      }
      // Releasing a mandatory policy requires an explicit revision, even
      // from clients that predate this option.
      if (
        previous?.enforceTransfer &&
        !retired &&
        (!values.enforceTransfer || values.scopeId !== previous.scopeId)
      )
        return fail(409, "TRANSFER_POLICY_RETIRE_FIRST");
      if (!retired && values.kind === "AUTHORITY")
        await checkAuthority(ctx, values, previous?.id);
      const next = (previous?.version ?? 0) + 1;
      const row = {
        ...values,
        id: previous?.id ?? uuid(),
        version: next,
        retired,
        history: [
          ...(previous?.history ?? []),
          {
            ...values,
            refName: refs.get(values.refId)?.name ?? previous?.history.at(-1)?.refName ?? "Função indisponível",
            scopeName: values.scopeId ? refs.get(values.scopeId)!.name : null,
            people: refs.get(values.refId)?.people ?? [],
            at: new Date().toISOString(),
            actorId: ctx.member.id,
            version: next,
            retired,
          },
        ],
      };
      return save(ctx, row, r, core);
    }
    // Confirm only recognised pairs. An ambiguous or stale row rejects the whole batch.
    const linkBatch=z.strictObject({
      rows:z.array(z.strictObject({
        scopeId:ref,refId:ref,from:title,to:title,subject:title,
        relation:z.enum(["COOPERATION","DEPENDENCY"]),
      })).min(1).max(30)
    });
    app.post(base+"/links/batch", r=>core.tenant(r,manage,async ctx=>{
      const {rows}=parse(linkBatch,r);
      const refs=await directory(ctx,core);
      const pairs=new Set<string>();
      for(const row of rows){
        const left=refs.get(row.scopeId), right=refs.get(row.refId);
        if(!left || !right || ![left,right].every(x=>x.kind==="CIRCLE"||x.kind==="UNIT"))
          return fail(404,"RESOURCE_NOT_FOUND");
        if(left.name!==row.from || right.name!==row.to)return fail(409,"VERSION_CONFLICT");
        const key=[row.scopeId,row.refId,row.relation,normalize(row.subject)].join(":");
        if(pairs.has(key)||row.scopeId===row.refId)return fail(422,"INVALID_REQUEST");
        pairs.add(key);
      }
      const saved=[];
      for(const {from,to,...row} of rows){
        const match=await ctx.c.query<{id:string}>(`SELECT id FROM structure_decisions WHERE organization_id=$1
          AND kind='LINK' AND document->>'scopeId'=$2 AND document->>'refId'=$3 AND document->>'relation'=$4
          AND document->>'subject'=$5 AND document->>'retired' IS DISTINCT FROM 'true' AND document->>'endsOn' IS NULL
          AND document->>'startsOn' IS NULL LIMIT 1`,[ctx.org.id,row.scopeId,row.refId,row.relation,row.subject]);
        saved.push(match.rows[0] ?? await saveRule(ctx,r,rule.parse({kind:"LINK",...row}),undefined,false,refs));
      }
      return {id:saved[0].id,items:saved};
    }));
    app.post(base + "/rules", (r) =>
      core.tenant(r, manage, (ctx) => saveRule(ctx, r, parse(rule, r))),
    );
    app.patch(base + "/rules/:id", (r) =>
      core.tenant(r, manage, async (ctx) => {
        const { version: n, ...values } = parse(rule.extend({ version }), r);
        const previous = await load(ctx, r, n);
        if (
          previous.kind === "DECISION" ||
          previous.retired ||
          previous.kind !== values.kind
        )
          return fail(404, "RESOURCE_NOT_FOUND");
        return saveRule(ctx, r, values, previous);
      }),
    );
    app.delete(base + "/rules/:id", (r) =>
      core.tenant(r, manage, async (ctx) => {
        const previous = await load(
          ctx,
          r,
          parse(z.strictObject({ version }), r).version,
        );
        if (previous.kind === "DECISION" || previous.retired)
          return fail(404, "RESOURCE_NOT_FOUND");
        const { history, version: n, id, retired, ...values } = previous;
        return saveRule(ctx, r, values, previous, true);
      }),
    );
    async function checkTransfer(
      ctx: Ctx,
      r: FastifyRequest,
      d: Decision,
      apply = false,
    ) {
      if (!d.destinationId) return;
      if (!d.scopeId || !(await options.can(ctx, "organogram.manage")))
        return fail(403, "ACTION_DENIED");
      await checkAreas(ctx,d);
      const policy = await transferPolicy(ctx, d.scopeId);
      if (
        policy &&
        (d.basis?.id !== policy.id ||
          d.basis.version !== policy.version ||
          !d.participants.some(
            (p) => p.refId === policy.refId && p.mode === "APPROVE",
          ))
      )
        return fail(409, "TRANSFER_REVIEW_REQUIRED");
      await options.transfer(ctx, r, core, {
        unitId: d.scopeId,
        sourceId: d.sourceId,
        destinationId: d.destinationId,
        decisionId: d.id,
        apply,
      });
    }
    async function checkAreas(ctx: Ctx, d: Decision) {
      if (!d.destinationId) {
        if (d.areaRules?.length) return fail(422, "INVALID_REQUEST");
        return;
      }
      const policies = await areaPolicies(ctx, [d.sourceId, d.destinationId]);
      if (!sameAreaRules(d, policies)) return fail(409, "AREA_REVIEW_REQUIRED");
    }
    async function checkBasis(ctx: Ctx, d: Decision) {
      if (!d.basis) return;
      const current = (
        await ctx.c.query<{ document: Entry }>(
          "SELECT document FROM structure_decisions WHERE organization_id=$1 AND id=$2 AND kind='AUTHORITY' FOR SHARE",
          [ctx.org.id, d.basis.id],
        )
      ).rows[0]?.document;
      const date = today(ctx);
      if (
        !current ||
        current.kind !== "AUTHORITY" ||
        current.enforceScenario ||
        current.subunitReview ||
        (current.enforceTransfer && !d.destinationId) ||
        current.retired ||
        current.version !== d.basis.version ||
        (current.startsOn && current.startsOn > date) ||
        (current.endsOn && current.endsOn < date) ||
        (current.scopeId && current.scopeId !== d.scopeId) ||
        (current.maxCents != null &&
          (d.basis.amountCents == null ||
            d.basis.amountCents > current.maxCents)) ||
        !d.participants.some((p) => p.refId === current.refId && required(p))
      )
        return fail(409, "AUTHORITY_CHANGED");
      await checkAuthority(ctx, current, current.id, date, d.scopeId);
      d.ruleSubject = current.subject;
    }
    app.post(base + "/decisions", (r) =>
      core.tenant(r, write, async (ctx) => {
        const values = parse(proposal, r);
        const refs = await directory(ctx, core);
        if (values.scopeId && !refs.has(values.scopeId))
          fail(404, "RESOURCE_NOT_FOUND");
        const d: Decision = {
          ...values,
          kind: "DECISION",
          id: uuid(),
          sourceId: values.scopeId
            ? (refs.get(values.scopeId)?.parentId ?? null)
            : null,
          version: 1,
          round: 1,
          status: "OPEN",
          authorId: ctx.member.id,
          participants: resolve(values.participants, refs),
          responses: [],
          events: [],
        };
        checkSequence(d);
        if (!d.destinationId && d.areaRules?.length) return fail(422,"INVALID_REQUEST");
        if (d.destinationId)
          d.sourceName = d.sourceId
            ? refs.get(d.sourceId)?.name
            : "Topo da estrutura";
        if (d.followUp && (!d.sequential || !d.pageId || d.destinationId || d.basis ||
            d.participants.length !== 2 || d.participants.some(p => p.mode !== "APPROVE")))
          return fail(422, "INVALID_REQUEST");
        if (d.pageId) {
          const [page] = await options.decisionPages(ctx, {id:d.pageId,lock:!!d.followUp});
          if (!page) return fail(404,"RESOURCE_NOT_FOUND");
          if (d.followUp) d.pageRevision = page.revision;
        }
        await checkBasis(ctx, d);
        await checkTransfer(ctx, r, d);
        history(ctx, d, "CREATE", "");
        return save(ctx, d, r, core);
      }),
    );
    app.post(base + "/decisions/:id/actions", (r) =>
      core.tenant(r, write, async (ctx) => {
        const { version, action, note, description, expectedSourceId, amountCents } = parse(
          command,
          r,
        );
        const d = await load(ctx, r, version);
        if (d.kind !== "DECISION") return fail(404, "RESOURCE_NOT_FOUND");
        if (d.status === "CANCELLED" || d.status === "APPROVED")
          return fail(409, "VERSION_CONFLICT");
        if (amountCents !== undefined && (action !== "REVISE" || !d.followUp)) return fail(422,"INVALID_REQUEST");
        let pageChanged = false;
        if (d.followUp && d.pageId && action !== "CANCEL") {
          if (!authorOrParticipant(d,ctx.member.id)) return fail(404,"RESOURCE_NOT_FOUND");
          const [page] = await options.decisionPages(ctx,{id:d.pageId,lock:true});
          if (!page) return fail(403,"ACTION_DENIED");
          pageChanged = d.pageRevision !== page.revision;
          if (pageChanged && action !== "REVISE") return fail(409,"REFERENCE_CHANGED");
          d.pageRevision = page.revision;
        }
        if (action !== "CANCEL") {
          await checkBasis(ctx, d);
          await checkAreas(ctx,d);
          if (d.scenarioReview && (action === "REVISE" ||
              await policyChanged(ctx, d.scenarioReview))) return fail(409, "AUTHORITY_CHANGED");
        }
        const actor = ctx.member.id;
        const refs = await directory(ctx, core);
        if (action === "REVISE" || action === "CANCEL" || action === "APPLY") {
          if (actor !== d.authorId) return fail(403, "ACTION_DENIED");
          if (action === "CANCEL") d.status = "CANCELLED";
          else if (action === "REVISE") {
            if (!note) fail(422, "INVALID_REQUEST");
            if (d.scopeId && !refs.has(d.scopeId))
              fail(404, "RESOURCE_NOT_FOUND");
            if (d.destinationId && d.scopeId) {
              const current = refs.get(d.scopeId)?.parentId ?? null;
              if (
                (expectedSourceId === undefined
                  ? d.sourceId
                  : expectedSourceId) !== current
              )
                return fail(409, "VERSION_CONFLICT");
              d.sourceId = current;
              d.sourceName = current
                ? refs.get(current)?.name
                : "Topo da estrutura";
            }
            await checkTransfer(ctx, r, d);
            const amountOnly = d.followUp && amountCents !== undefined &&
              amountCents !== d.followUp.amountCents && !pageChanged && !changed(d,refs) &&
              (description === undefined || description === d.description) &&
              d.participants[0].people.every(m => d.responses.some(r => r.memberId === m.id && r.answer === "AGREE"));
            if (d.followUp && amountCents !== undefined) d.followUp.amountCents = amountCents;
            d.participants = resolve(d.participants, refs);
            checkSequence(d);
            d.description = description ?? d.description;
            d.responses = amountOnly ? d.responses.filter(r =>
              r.answer === "AGREE" && participates(d.participants[0], r.memberId)) : [];
            d.round++;
            d.status = "OPEN";
          } else {
            if (d.status !== "READY" || (!d.destinationId && !d.followUp) || changed(d, refs))
              fail(409, "VERSION_CONFLICT");
            if (d.destinationId) await checkTransfer(ctx, r, d, true);
            d.status = "APPROVED";
          }
        } else {
          if (d.status !== "OPEN" || changed(d, refs))
            fail(409, "VERSION_CONFLICT");
          const modes = d.participants.filter((p) => participates(p, actor));
          if (
            !modes.some((p) =>
              action === "COMMENT" ? p.mode === "CONSULT" : required(p),
            )
          )
            fail(403, "ACTION_DENIED");
          if (action !== "AGREE" && !note) fail(422, "INVALID_REQUEST");
          if (
            d.responses.some(
              (a) =>
                a.memberId === actor &&
                (a.answer === "COMMENT") === (action === "COMMENT"),
            )
          )
            fail(409, "VERSION_CONFLICT");
          if (d.sequential && action !== "COMMENT") {
            const stage = d.participants.find(p => required(p) && p.people.some(member =>
              !d.responses.some(r => r.memberId === member.id && r.answer === "AGREE")));
            if (!stage || !participates(stage, actor)) fail(409, "WAIT_FOR_PREVIOUS_STAGE");
          }
          d.responses.push({ memberId: actor, answer: action, note });
          if (action === "OBJECT") d.status = "BLOCKED";
          else if (
            d.participants
              .filter(required)
              .every((p) =>
                p.people.every((m) =>
                  d.responses.some(
                    (a) => a.memberId === m.id && a.answer === "AGREE",
                  ),
                ),
              )
          )
            d.status = d.destinationId || d.scenarioReview || d.followUp ? "READY" : "APPROVED";
        }
        d.version++;
        history(ctx, d, action, note);
        return save(ctx, d, r, core);
      }),
    );
  };
}
