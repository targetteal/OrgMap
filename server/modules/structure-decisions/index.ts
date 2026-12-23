import { z } from "zod";
import type { FastifyRequest } from "fastify";
import { fail, id, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, OrgMapModule } from "../../src/runtime.js";
import { structuralRefs, type StructuralRef, type Actor } from "./ports.js";

type Options = {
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
  scopeId: scope,
  refId: ref,
  description,
  startsOn: z.iso.date().nullable().default(null),
  endsOn: z.iso.date().nullable().default(null),
});
const proposal = z.strictObject({
  title,
  description,
  scopeId: scope,
  destinationId: scope,
  basis: z.strictObject({ id: ref, version, amountCents: cents }).optional(),
  participants: z.array(participant).min(1).max(60),
});
const command = z.strictObject({
  version,
  action: z.enum(["AGREE", "OBJECT", "COMMENT", "REVISE", "CANCEL", "APPLY"]),
  note: z.string().trim().max(2000).default(""),
  description: description.optional(),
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
  participants?: Participant[];
  description?: string;
};
type Decision = Omit<z.output<typeof proposal>, "participants"> & {
  kind: "DECISION";
  authorId: string;
  id: string;
  version: number;
  round: number;
  sourceId: string | null;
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
      ? { participants: d.participants, description: d.description }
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
export function createStructureDecisions(options: Options): OrgMapModule {
  return async (app, core) => {
    const base = "/api/v1/organizations/:organizationId/structure-decisions";
    const regular = (ctx: Ctx) =>
      ctx.member.member_type === "MEMBER" && ctx.member.status === "ACTIVE";
    const write = {
      mode: "write" as const,
      authorize: async (ctx: Ctx) => regular(ctx),
    };
    const manage = {
      mode: "write" as const,
      authorize: async (ctx: Ctx) =>
        regular(ctx) && options.can(ctx, "settings.manage"),
    };
    app.get(base, (r) =>
      core.tenant(r, false, async (ctx) => {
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
        for (const { document: d } of rows) {
          if (d.kind === "DECISION") {
            if (!authorOrParticipant(d, ctx.member.id)) continue;
            if (changed(d, refs)) d.status = "CHANGED";
            decisions.push(d);
          } else if (refs.has(d.refId) && (!d.scopeId || refs.has(d.scopeId)))
            rules.push(d);
        }
        return {
          today: today(ctx),
          memberId: ctx.member.id,
          canManage: await options.can(ctx, "settings.manage"),
          canTransfer: await options.can(ctx, "organogram.manage"),
          refs: [...refs.values()],
          rules,
          decisions,
        };
      }),
    );
    async function saveRule(
      ctx: Ctx,
      r: FastifyRequest,
      values: z.output<typeof rule>,
      previous?: Rule,
      retired = false,
    ) {
      const refs = await directory(ctx, core);
      if (
        !refs.has(values.refId) ||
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
            refName: refs.get(values.refId)!.name,
            scopeName: values.scopeId ? refs.get(values.scopeId)!.name : null,
            people: refs.get(values.refId)!.people,
            at: new Date().toISOString(),
            actorId: ctx.member.id,
            version: next,
            retired,
          },
        ],
      };
      return save(ctx, row, r, core);
    }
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
      await options.transfer(ctx, r, core, {
        unitId: d.scopeId,
        sourceId: d.sourceId,
        destinationId: d.destinationId,
        decisionId: d.id,
        apply,
      });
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
        await checkBasis(ctx, d);
        await checkTransfer(ctx, r, d);
        history(ctx, d, "CREATE", "");
        return save(ctx, d, r, core);
      }),
    );
    app.post(base + "/decisions/:id/actions", (r) =>
      core.tenant(r, write, async (ctx) => {
        const { version, action, note, description } = parse(command, r);
        const d = await load(ctx, r, version);
        if (d.kind !== "DECISION") return fail(404, "RESOURCE_NOT_FOUND");
        if (d.status === "CANCELLED" || d.status === "APPROVED")
          return fail(409, "VERSION_CONFLICT");
        if (action !== "CANCEL") await checkBasis(ctx, d);
        const actor = ctx.member.id;
        const refs = await directory(ctx, core);
        if (action === "REVISE" || action === "CANCEL" || action === "APPLY") {
          if (actor !== d.authorId) return fail(403, "ACTION_DENIED");
          if (action === "CANCEL") d.status = "CANCELLED";
          else if (action === "REVISE") {
            if (!note) fail(422, "INVALID_REQUEST");
            if (d.scopeId && !refs.has(d.scopeId))
              fail(404, "RESOURCE_NOT_FOUND");
            await checkTransfer(ctx, r, d);
            d.participants = resolve(d.participants, refs);
            d.description = description ?? d.description;
            d.responses = [];
            d.round++;
            d.status = "OPEN";
          } else {
            if (d.status !== "READY" || !d.destinationId || changed(d, refs))
              fail(409, "VERSION_CONFLICT");
            await checkTransfer(ctx, r, d, true);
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
            d.status = d.destinationId ? "READY" : "APPROVED";
        }
        d.version++;
        history(ctx, d, action, note);
        return save(ctx, d, r, core);
      }),
    );
  };
}
