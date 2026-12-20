import type {
  PositionCatalogPort,
  CatalogPosition,
} from "../collaboration/position-catalog.js";
import type { ResourceAccessPort } from "../platform/ports.js";
import { z } from "zod";
import type { FastifyRequest } from "fastify";
import {
  fromPlainText,
  toPlainText,
  validateRichDocument,
} from "../../../packages/content/index.js";
import { fail, id, uuid, version, camel } from "../../src/core.js";
import type { Ctx, ModuleRuntime, OrgMapModule } from "../../src/runtime.js";
import type { FormalPositionReader } from "../organogram/index.js";

export const formalGrants = [
  "organogram.manage",
  "organogram.import",
  "positions.manage",
  "positions.salary",
  "positions.practice",
] as const;
const short = z.string().trim().min(1).max(180);
const ref = z.uuid();
const rich = z.unknown().transform((value, ctx) => {
  try {
    return validateRichDocument(value);
  } catch {
    ctx.addIssue({ code: "custom", message: "Documento inválido" });
    return z.NEVER;
  }
});
const definition = z.strictObject({
  purpose: rich,
  responsibilities: z
    .array(z.strictObject({ id: ref, text: short }))
    .max(30)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
  requirements: rich,
  specialization: z
    .strictObject({ kind: z.enum(["COMPETENCIES", "PUBLIC"]), content: rich })
    .optional(),
});
const profileInput = z.strictObject({
  title: short,
  family: short,
  grade: z.string().trim().max(40).default(""),
  template: z.enum(["CLASSIC", "COMPETENCIES", "PUBLIC"]).default("CLASSIC"),
  definition,
  fields: z
    .record(
      ref,
      z.union([z.string().max(500), z.number(), z.boolean(), z.null()]),
    )
    .default({}),
  salary: z
    .strictObject({
      minimum: z.number().min(0),
      maximum: z.number().min(0),
      currency: z.string().regex(/^[A-Z]{3}$/),
    })
    .refine((value) => value.maximum >= value.minimum)
    .nullable()
    .optional(),
  archived: z.boolean().default(false),
  successorId: ref.nullable().optional(),
  basePageId: ref.nullable().optional(),
});
const fieldInput = z
  .strictObject({
    label: short,
    type: z.enum(["TEXT", "NUMBER", "DATE", "CHOICE", "BOOLEAN"]),
    required: z.boolean().default(false),
    options: z.array(short).max(30).default([]),
  })
  .refine((field) =>
    field.type === "CHOICE"
      ? field.options.length > 0 &&
        new Set(field.options).size === field.options.length
      : !field.options.length,
  );
const fieldChange = z.strictObject({
  definition: fieldInput,
  clearInvalid: z.boolean().default(false),
});
type FieldDefinition = z.output<typeof fieldInput>;
function fieldAccepts(
  field: Pick<FieldDefinition, "type" | "options">,
  value: unknown,
) {
  if (value == null) return true;
  switch (field.type) {
    case "TEXT":
      return typeof value === "string";
    case "NUMBER":
      return typeof value === "number";
    case "BOOLEAN":
      return typeof value === "boolean";
    case "DATE":
      return z.iso.date().safeParse(value).success;
    case "CHOICE":
      return typeof value === "string" && field.options.includes(value);
  }
}
function convertField(
  field: FieldDefinition,
  value: string | number | boolean,
) {
  if (fieldAccepts(field, value)) return value;
  if (field.type === "TEXT") return String(value);
  if (
    field.type === "NUMBER" &&
    typeof value === "string" &&
    /^-?\d+(?:[.,]\d+)?$/.test(value.trim())
  ) {
    const numeric = Number(value.trim().replace(",", "."));
    if (Number.isFinite(numeric)) return numeric;
  }
  if (field.type === "BOOLEAN" && typeof value === "string") {
    if (/^(sim|true|1)$/i.test(value.trim())) return true;
    if (/^(não|nao|false|0)$/i.test(value.trim())) return false;
  }
  return null;
}
const cycleInput = z.strictObject({
  profileId: ref,
  title: short,
  topics: z.array(short).max(12).default([]),
});
const answerInput = z.strictObject({
  answers: z.record(ref, z.number().int().min(0).max(2)),
  otherTopics: z.array(z.string().trim().min(1).max(100)).max(5).default([]),
});
const proposalInput = z.strictObject({
  circleId: ref,
  definition,
  reason: z.string().trim().min(1).max(1000),
});
const MIN_RESPONSES = 5;
type Grant = (
  ctx: Ctx,
  action: string,
  resourceId?: string,
) => Promise<boolean>;
type GovernancePort = {
  create(
    ctx: Ctx,
    r: FastifyRequest,
    input: { circleId: string; title: string; body: string },
  ): Promise<{ id: string }>;
  state(
    ctx: Ctx,
    r: FastifyRequest,
    id: string,
  ): Promise<{
    id: string;
    state: string;
    verdict: string | null;
    applyState: string;
    revision: number;
  } | null>;
};
type Options = {
  can: Grant;
  positions: FormalPositionReader;
  governance: GovernancePort;
  catalog: PositionCatalogPort;
  readBasePage: (
    ctx: Ctx,
    id: string,
  ) => Promise<{ id: string; title: string; destination: string } | null>;
};
function parse<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail(400, "INVALID_REQUEST");
  return parsed.data;
}
function regular(ctx: Ctx) {
  if (ctx.member.member_type === "GUEST") fail(404, "RESOURCE_NOT_FOUND");
}
function rid(r: FastifyRequest) {
  return id((r.params as { itemId: string }).itemId);
}
async function read(ctx: Ctx, sql: string, params: unknown[] = []) {
  return (await ctx.c.query(sql, [ctx.org.id, ...params])).rows.map(camel);
}
async function current(ctx: Ctx, profileId: string) {
  const [profile] = await read(
    ctx,
    "SELECT * FROM position_profiles WHERE organization_id=$1 AND id=$2",
    [profileId],
  );
  if (!profile) fail(404, "RESOURCE_NOT_FOUND");
  return profile;
}
export function positionProfilePort(core: ModuleRuntime) {
  return async (ctx: Ctx, id: string) => {
    if (
      ctx.member.member_type === "GUEST" ||
      (await core.organizationSettings(ctx)).settings.modules.positions !== true
    )
      return null;
    const [profile] = await read(
      ctx,
      "SELECT id,title,archived FROM position_profiles WHERE organization_id=$1 AND id=$2",
      [id],
    );
    return profile
      ? { id: profile.id, title: profile.title, archived: profile.archived }
      : null;
  };
}
export function positionProfileSearch(core: ModuleRuntime): ResourceAccessPort {
  const readProfile = positionProfilePort(core);
  return {
    async authorize(ctx, id, action) {
      return action === "read" && !!(await readProfile(ctx, id));
    },
    async lookup(ctx, id) {
      const profile = await readProfile(ctx, id);
      return profile
        ? { id, title: profile.title, destination: "/cargos/" + id }
        : null;
    },
    async search(ctx, query, limit) {
      if (
        ctx.member.member_type === "GUEST" ||
        (await core.organizationSettings(ctx)).settings.modules.positions !==
          true
      )
        return [];
      const rows = await read(
        ctx,
        `SELECT id,title,family FROM position_profiles WHERE organization_id=$1 AND NOT archived
        AND (strpos(lower(title),lower($2))>0 OR strpos(lower(family),lower($2))>0) ORDER BY title,id LIMIT $3`,
        [query, limit],
      );
      return rows.map((row) => ({
        type: "position-profile",
        id: row.id,
        title: row.title,
        description: row.family,
      }));
    },
  };
}

async function recordRevision(ctx: Ctx, profile: any) {
  const {
    salary: _,
    definition: { basePageId: __, ...definition },
    ...fields
  } = profile;
  const data = { ...fields, definition };
  await ctx.c.query(
    "INSERT INTO position_profile_revisions(organization_id,profile_id,version,actor_id,data) VALUES($1,$2,$3,$4,$5)",
    [ctx.org.id, profile.id, profile.version, ctx.member.id, data],
  );
}
export function createPositions(options: Options): OrgMapModule {
  return async (app, core) => {
    const root = "/api/v1/organizations/:organizationId/positions";
    async function lockCatalog(ctx: Ctx) {
      await ctx.c.query(
        "SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))",
        ["position-base-catalog", ctx.org.id],
      );
    }
    const manage = {
      mode: "write" as const,
      async authorize(ctx: Ctx) {
        const allowed = await options.can(ctx, "positions.manage");
        if (allowed) await lockCatalog(ctx);
        return allowed;
      },
    };
    const practice = {
      mode: "write" as const,
      authorize: (ctx: Ctx) => options.can(ctx, "positions.practice"),
    };
    async function projection(ctx: Ctx, profile: any) {
      const {
        salary,
        definition: { basePageId, ...definition },
        ...rest
      } = profile;
      return {
        ...rest,
        definition,
        basePage: basePageId
          ? await options.readBasePage(ctx, basePageId)
          : null,
        ...((await options.can(ctx, "positions.salary", profile.id))
          ? { salary }
          : {}),
        occupancy: await options.positions(ctx, profile.id),
      };
    }
    async function syncCatalog(ctx: Ctx, initialize = false) {
      if (!initialize && !(await options.catalog.status(ctx)).pages.length)
        return [];
      const rows = await read(
        ctx,
        `SELECT p.id,p.title,p.family,p.grade,p.template,p.version,p.archived,p.field_values,p.definition
        FROM position_profiles p JOIN position_profile_revisions first ON first.organization_id=p.organization_id
        AND first.profile_id=p.id AND first.version=1 WHERE p.organization_id=$1 ORDER BY first.at,p.id`,
      );
      const fields = await read(
        ctx,
        "SELECT id,label,type FROM position_profile_fields WHERE organization_id=$1 ORDER BY label,id",
      );
      const publicRows: CatalogPosition[] = rows.map((row) => ({
        id: row.id,
        title: row.title,
        family: row.family,
        grade: row.grade,
        template: row.template,
        version: row.version,
        archived: row.archived,
        values: row.fieldValues,
        description: [
          "Ficha de " + row.title + " · versão " + row.version,
          "Propósito",
          toPlainText(row.definition.purpose),
          "Responsabilidades",
          ...row.definition.responsibilities.map(
            (item: { text: string }) => item.text,
          ),
          "Requisitos",
          toPlainText(row.definition.requirements),
          ...(row.definition.specialization
            ? [toPlainText(row.definition.specialization.content)]
            : []),
        ].join("\n"),
      }));
      return options.catalog.sync(
        ctx,
        publicRows,
        fields.map((f) => ({ id: f.id, label: f.label, type: f.type })),
        initialize,
      );
    }
    app.get(root + "/base-catalog", (r) =>
      core.tenant(r, false, (ctx) => options.catalog.status(ctx)),
    );
    app.post(root + "/base-catalog", (r) =>
      core.tenant(r, true, async (ctx) => {
        await lockCatalog(ctx);
        return { pages: await syncCatalog(ctx, true) };
      }),
    );
    async function validateFields(
      ctx: Ctx,
      fields: z.output<typeof profileInput>["fields"],
    ) {
      const definitions = await read(
        ctx,
        "SELECT * FROM position_profile_fields WHERE organization_id=$1",
      );
      const index = new Map(definitions.map((def) => [def.id, def]));
      for (const [key, value] of Object.entries(fields)) {
        const field = index.get(key);
        if (!field) return fail(422, "UNKNOWN_POSITION_FIELD");
        if (value === null) continue;
        if (!fieldAccepts({ type: field.type, options: field.options }, value))
          fail(422, "INVALID_POSITION_FIELD");
      }
    }
    app.get(root, (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        const rows = await read(
          ctx,
          "SELECT * FROM position_profiles WHERE organization_id=$1 ORDER BY family,title,grade,id",
        );
        return {
          items: await Promise.all(rows.map((row) => projection(ctx, row))),
          fields: await read(
            ctx,
            "SELECT id,label,type,required,options FROM position_profile_fields WHERE organization_id=$1 ORDER BY label,id",
          ),
          capabilities: {
            manage: await options.can(ctx, "positions.manage"),
            salary: await options.can(ctx, "positions.salary"),
            practice: await options.can(ctx, "positions.practice"),
          },
        };
      }),
    );
    app.get(root + "/profiles/:itemId", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        return projection(ctx, await current(ctx, rid(r)));
      }),
    );
    app.get(root + "/profiles/:itemId/history", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        return {
          items: await read(
            ctx,
            "SELECT version,actor_id,at,data FROM position_profile_revisions WHERE organization_id=$1 AND profile_id=$2 ORDER BY version DESC LIMIT 100",
            [rid(r)],
          ),
        };
      }),
    );
    app.post(root + "/fields", (r) =>
      core.tenant(r, manage, async (ctx) => {
        const data = parse(fieldInput, r.body),
          field = uuid();
        await ctx.c.query(
          "INSERT INTO position_profile_fields(organization_id,id,label,type,required,options) VALUES($1,$2,$3,$4,$5,$6)",
          [
            ctx.org.id,
            field,
            data.label,
            data.type,
            data.required,
            JSON.stringify(data.options),
          ],
        );
        await syncCatalog(ctx);
        await core.changed(ctx, r, field, "position.profile.field.created");
        return { id: field, ...data };
      }),
    );
    async function fieldPlan(ctx: Ctx, id: string, data: FieldDefinition) {
      const [prior] = await read(
        ctx,
        "SELECT * FROM position_profile_fields WHERE organization_id=$1 AND id=$2",
        [id],
      );
      if (!prior) fail(404, "RESOURCE_NOT_FOUND");
      const profiles = await read(
        ctx,
        "SELECT id,title,version,field_values FROM position_profiles WHERE organization_id=$1 AND (field_values ? $2 OR $3)",
        [id, data.required],
      );
      return profiles
        .map((profile) => {
          const before = profile.fieldValues[id] ?? null;
          const after = before === null ? null : convertField(data, before);
          return {
            id: profile.id,
            title: profile.title,
            version: profile.version,
            before,
            after,
          };
        })
        .filter(
          (row) =>
            row.before !== row.after || (data.required && row.after === null),
        );
    }
    const fieldPreview = (items: Awaited<ReturnType<typeof fieldPlan>>) => ({
      items,
      incompatible: items.filter(
        (row) => row.before !== null && row.after === null,
      ).length,
    });
    app.post(root + "/fields/:itemId/preview", (r) =>
      core.tenant(r, manage, async (ctx) =>
        fieldPreview(
          await fieldPlan(ctx, rid(r), parse(fieldChange, r.body).definition),
        ),
      ),
    );
    app.patch(root + "/fields/:itemId", (r) =>
      core.tenant(r, manage, async (ctx) => {
        const request = parse(fieldChange, r.body),
          id = rid(r),
          data = request.definition;
        const items = await fieldPlan(ctx, id, data);
        if (!request.clearInvalid && fieldPreview(items).incompatible)
          fail(409, "POSITION_FIELD_CONVERSION_REVIEW");
        for (const row of items.filter((item) => item.before !== item.after)) {
          const [updated] = await read(
            ctx,
            `UPDATE position_profiles SET field_values=jsonb_set(field_values,ARRAY[$3],$4::jsonb),version=version+1
           WHERE organization_id=$1 AND id=$2 AND version=$5 RETURNING *`,
            [row.id, id, JSON.stringify(row.after), row.version],
          );
          if (!updated) fail(409, "VERSION_CONFLICT");
          await recordRevision(ctx, updated);
        }
        await ctx.c.query(
          `UPDATE position_profile_fields SET label=$3,type=$4,required=$5,options=$6
        WHERE organization_id=$1 AND id=$2`,
          [
            ctx.org.id,
            id,
            data.label,
            data.type,
            data.required,
            JSON.stringify(data.options),
          ],
        );
        await syncCatalog(ctx);
        await core.changed(ctx, r, id, "position.profile.field.changed");
        return { id, ...data };
      }),
    );
    for (const method of ["POST", "PATCH"] as const) {
      const create = method === "POST";
      app.route({
        method,
        url: root + "/profiles" + (create ? "" : "/:itemId"),
        handler: (r) =>
          core.tenant(r, manage, async (ctx) => {
            const data = parse(profileInput, r.body),
              profileId = create ? uuid() : rid(r);
            const before = create ? null : await current(ctx, profileId);
            if (before) version(r, before.version);
            if (
              data.salary !== undefined &&
              !(await options.can(ctx, "positions.salary", profileId))
            )
              fail(403, "ACTION_DENIED");
            await validateFields(ctx, data.fields);
            const oldPage = before?.definition?.basePageId ?? null;
            if (
              data.basePageId &&
              data.basePageId !== oldPage &&
              !(await options.readBasePage(ctx, data.basePageId))
            )
              fail(404, "RESOURCE_NOT_FOUND");
            const basePageId =
              data.basePageId === undefined ? oldPage : data.basePageId;
            const successorId = data.archived
              ? data.successorId === undefined
                ? (before?.successorId ?? null)
                : data.successorId
              : null;
            if (
              successorId &&
              (successorId === profileId ||
                (await current(ctx, successorId)).archived)
            )
              fail(422, "INVALID_POSITION_SUCCESSOR");
            const [profile] = await read(
              ctx,
              `INSERT INTO position_profiles(organization_id,id,title,family,grade,definition,field_values,salary,template,archived,successor_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          ON CONFLICT (organization_id,id) DO UPDATE SET title=excluded.title,family=excluded.family,grade=excluded.grade,
          definition=excluded.definition,field_values=excluded.field_values,salary=excluded.salary,template=excluded.template,
          archived=excluded.archived,successor_id=excluded.successor_id,version=position_profiles.version+1 RETURNING *`,
              [
                profileId,
                data.title,
                data.family,
                data.grade,
                { ...data.definition, ...(basePageId ? { basePageId } : {}) },
                data.fields,
                data.salary === undefined
                  ? (before?.salary ?? null)
                  : data.salary,
                data.template,
                data.archived,
                successorId,
              ],
            );
            await recordRevision(ctx, profile);
            await syncCatalog(ctx);
            await core.changed(ctx, r, profileId, "position.profile.changed");
            // Keep the idempotent response free of separately authorized salary data.
            return { id: profileId, version: profile.version };
          }),
      });
    }
    app.get(root + "/practice", (r) =>
      core.tenant(r, false, async (ctx) => {
        regular(ctx);
        const analyst = await options.can(ctx, "positions.practice");
        const rows = await read(
          ctx,
          `SELECT id,profile_id,profile_version,title,questions,closed,
        $2=ANY(eligible) AS eligible_member FROM position_practice_cycles WHERE organization_id=$1
        AND ($3 OR $2=ANY(eligible)) ORDER BY title,id`,
          [ctx.member.id, analyst],
        );
        return { items: rows };
      }),
    );
    app.post(root + "/practice", (r) =>
      core.tenant(r, practice, async (ctx) => {
        const data = parse(cycleInput, r.body),
          profile = await current(ctx, data.profileId),
          cycle = uuid();
        if (profile.archived) fail(409, "STATE_CONFLICT");
        const occupations = await options.positions(ctx, data.profileId);
        if (!occupations?.members.length)
          return fail(422, "NO_ELIGIBLE_PARTICIPANTS");
        const questions = [
          ...profile.definition.responsibilities.map(
            (row: { id: string; text: string }) => ({
              ...row,
              described: true,
            }),
          ),
          ...data.topics.map((text) => ({
            id: uuid(),
            text,
            described: false,
          })),
        ];
        if (!questions.length) fail(422, "EMPTY_PRACTICE_CYCLE");
        await ctx.c.query(
          `INSERT INTO position_practice_cycles(organization_id,id,profile_id,profile_version,title,questions,eligible)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [
            ctx.org.id,
            cycle,
            data.profileId,
            profile.version,
            data.title,
            JSON.stringify(questions),
            occupations.members,
          ],
        );
        return { id: cycle };
      }),
    );
    app.post(root + "/practice/:itemId/answer", (r) =>
      core.tenant(
        r,
        {
          mode: "write",
          authorize: async (ctx) =>
            ctx.member.member_type !== "GUEST" &&
            !!(
              await ctx.c.query(
                "SELECT 1 FROM position_practice_cycles WHERE organization_id=$1 AND id=$2 AND $3=ANY(eligible)",
                [ctx.org.id, rid(r), ctx.member.id],
              )
            ).rowCount,
        },
        async (ctx) => {
          const data = parse(answerInput, r.body),
            cycle = rid(r);
          const [item] = await read(
            ctx,
            "SELECT questions,closed FROM position_practice_cycles WHERE organization_id=$1 AND id=$2",
            [cycle],
          );
          if (item.closed) fail(409, "STATE_CONFLICT");
          const keys: string[] = item.questions.map(
            (row: { id: string }) => row.id,
          );
          if (
            keys.length !== Object.keys(data.answers).length ||
            keys.some((key) => !Object.hasOwn(data.answers, key))
          )
            fail(422, "INCOMPLETE_PRACTICE_RESPONSE");
          await ctx.c.query(
            `INSERT INTO position_practice_answers(organization_id,cycle_id,member_id,answers) VALUES($1,$2,$3,$4)
        ON CONFLICT (organization_id,cycle_id,member_id) DO UPDATE SET answers=excluded.answers`,
            [
              ctx.org.id,
              cycle,
              ctx.member.id,
              {
                ratings: data.answers,
                otherTopics: [
                  ...new Set(
                    data.otherTopics.map((topic) =>
                      topic
                        .normalize("NFC")
                        .toLocaleLowerCase("pt-BR")
                        .replace(/\s+/g, " "),
                    ),
                  ),
                ],
              },
            ],
          );
          return { accepted: true };
        },
      ),
    );
    app.post(root + "/practice/:itemId/close", (r) =>
      core.tenant(r, practice, async (ctx) => {
        if (
          !(
            await ctx.c.query(
              "UPDATE position_practice_cycles SET closed=true WHERE organization_id=$1 AND id=$2",
              [ctx.org.id, rid(r)],
            )
          ).rowCount
        )
          fail(404, "RESOURCE_NOT_FOUND");
        return { closed: true };
      }),
    );
    async function result(ctx: Ctx, cycleId: string) {
      const [cycle] = await read(
        ctx,
        "SELECT id,profile_id,profile_version,questions,closed FROM position_practice_cycles WHERE organization_id=$1 AND id=$2",
        [cycleId],
      );
      if (!cycle) fail(404, "RESOURCE_NOT_FOUND");
      if (!cycle.closed) return { cycle, available: false, items: [] };
      const [summary] = await read(
        ctx,
        "SELECT count(*)::int AS total FROM position_practice_answers WHERE organization_id=$1 AND cycle_id=$2",
        [cycleId],
      );
      if (summary.total < MIN_RESPONSES)
        return { cycle, available: false, items: [] };
      const items = await read(
        ctx,
        `SELECT answer.key AS id,
        round(avg((answer.value::numeric))*50/20)*20 AS frequency
        FROM position_practice_answers a CROSS JOIN LATERAL jsonb_each_text(coalesce(a.answers->'ratings',a.answers)) AS answer
        WHERE a.organization_id=$1 AND a.cycle_id=$2 GROUP BY answer.key`,
        [cycleId],
      );
      const otherTopics = await read(
        ctx,
        `SELECT topic.value AS topic FROM position_practice_answers a
        CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(a.answers->'otherTopics','[]')) topic
        WHERE a.organization_id=$1 AND a.cycle_id=$2 GROUP BY topic.value
        HAVING count(DISTINCT a.member_id)>=$3 ORDER BY topic.value LIMIT 25`,
        [cycleId, MIN_RESPONSES],
      );
      return {
        cycle,
        available: true,
        items,
        otherTopics: otherTopics.map((row) => row.topic),
      };
    }
    app.get(root + "/practice/:itemId/result", (r) =>
      core.tenant(
        r,
        {
          mode: "read",
          authorize: (ctx) => options.can(ctx, "positions.practice"),
        },
        async (ctx) => {
          const data = await result(ctx, rid(r));
          const pending = await read(
            ctx,
            "SELECT id,proposal_id,applied FROM position_profile_proposals WHERE organization_id=$1 AND cycle_id=$2",
            [rid(r)],
          );
          const proposals = await Promise.all(
            pending.map(async (row) => ({
              ...row,
              state: await options.governance.state(ctx, r, row.proposalId),
            })),
          );
          return { ...data, proposals };
        },
      ),
    );
    app.post(root + "/practice/:itemId/proposals", (r) =>
      core.tenant(r, practice, async (ctx) => {
        const data = parse(proposalInput, r.body),
          cycleId = rid(r),
          summary = await result(ctx, cycleId);
        if (!summary.available) fail(422, "PRACTICE_RESULT_UNAVAILABLE");
        const profile = await current(ctx, summary.cycle.profileId);
        if (
          profile.version !== summary.cycle.profileVersion ||
          profile.archived
        )
          fail(409, "VERSION_CONFLICT");
        const name = ("Revisar ficha de " + profile.title).slice(0, 180);
        const describe = (value: z.output<typeof definition>) =>
          [
            toPlainText(value.purpose),
            ...value.responsibilities.map((item) => item.text),
            toPlainText(value.requirements),
            ...(value.specialization
              ? [toPlainText(value.specialization.content)]
              : []),
          ].join("\n");
        const proposal = await options.governance.create(ctx, r, {
          title: name,
          circleId: data.circleId,
          body: [
            "Justificativa",
            data.reason,
            "Ficha atual",
            describe(profile.definition),
            "Ficha proposta",
            describe(data.definition),
          ].join("\n\n"),
        });
        const localId = uuid();
        await ctx.c.query(
          "INSERT INTO position_profile_proposals(organization_id,id,cycle_id,proposal_id,definition) VALUES($1,$2,$3,$4,$5)",
          [ctx.org.id, localId, cycleId, proposal.id, data.definition],
        );
        await core.changed(
          ctx,
          r,
          proposal.id,
          "position.profile.proposal.created",
        );
        return { id: localId, proposalId: proposal.id };
      }),
    );
    app.post(root + "/revisions/:itemId/apply", (r) =>
      core.tenant(r, manage, async (ctx) => {
        const [draft] = await read(
          ctx,
          `SELECT p.*,c.profile_id,c.profile_version FROM position_profile_proposals p
        JOIN position_practice_cycles c ON c.organization_id=p.organization_id AND c.id=p.cycle_id
        WHERE p.organization_id=$1 AND p.id=$2`,
          [rid(r)],
        );
        if (!draft) fail(404, "RESOURCE_NOT_FOUND");
        if (draft.applied) return { applied: true, profileId: draft.profileId };
        const approved = await options.governance.state(
          ctx,
          r,
          draft.proposalId,
        );
        if (
          approved?.verdict !== "ADOPT" ||
          approved.applyState !== "APPLIED" ||
          approved.revision !== 1
        )
          fail(409, "PROPOSAL_REVISION_NOT_ADOPTED");
        const profile = await current(ctx, draft.profileId);
        if (profile.version !== draft.profileVersion || profile.archived)
          fail(409, "VERSION_CONFLICT");
        const [updated] = await read(
          ctx,
          "UPDATE position_profiles SET definition=$3,version=version+1 WHERE organization_id=$1 AND id=$2 RETURNING *",
          [
            draft.profileId,
            {
              ...draft.definition,
              ...(profile.definition.basePageId
                ? { basePageId: profile.definition.basePageId }
                : {}),
            },
          ],
        );
        await recordRevision(ctx, updated);
        await syncCatalog(ctx);
        await ctx.c.query(
          "UPDATE position_profile_proposals SET applied=true WHERE organization_id=$1 AND id=$2",
          [ctx.org.id, draft.id],
        );
        await core.changed(
          ctx,
          r,
          updated.id,
          "position.profile.proposal.applied",
        );
        return { applied: true, profileId: updated.id };
      }),
    );
  };
}
export { fromPlainText };
