import type { FastifyInstance, FastifyRequest } from "fastify";
import { body, fail, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime } from "../../src/runtime.js";
import { authorizeCreation, creation } from "./channel-policy.js";
import { eligibleFluxerMember } from "./fluxer-bridge.js";
import { managedFluxerStorageReady } from "./fluxer-catalog.js";
import { fluxerLinkId, snowflake } from "./fluxer-id.js";

export type FluxerCreationConfiguration = {
  recipients: readonly { memberId: string; accountId: string; subject: string }[];
  circleCategories: Readonly<Record<string, string>>;
};

const base = "/api/v1/organizations/:organizationId/collaboration";
const viewChannel = "1024";

export function registerFluxerCreation(
  app: FastifyInstance,
  core: ModuleRuntime,
  installation: { organizationId: string; guildId: string },
  config: FluxerCreationConfiguration,
) {
  const recipients = new Map(config.recipients.map((entry) => [entry.memberId, entry]));
  const categories = new Map(Object.entries(config.circleCategories));
  if (
    recipients.size !== config.recipients.length ||
    new Set(config.recipients.map((entry) => entry.subject)).size !== recipients.size ||
    new Set(categories.values()).size !== categories.size ||
    config.recipients.some(({ memberId, accountId, subject }) =>
      !fluxerLinkId.test(memberId) || !fluxerLinkId.test(accountId) || !snowflake(subject)) ||
    [...categories].some(([circleId, categoryId]) =>
      !fluxerLinkId.test(circleId) || !snowflake(categoryId))
  ) throw Error("FLUXER_CHANNEL_CREATION_CONFIG_INVALID");

  const authorize = (ctx: Ctx) =>
    ctx.org.id === installation.organizationId && eligibleFluxerMember(ctx) &&
    recipients.get(ctx.member.id)?.accountId === ctx.account.id;

  async function requireChat(ctx: Ctx) {
    const result = await ctx.c.query(
      "SELECT 1 FROM collaboration_settings WHERE organization_id=$1 AND 'chat'=ANY(enabled)",
      [ctx.org.id],
    );
    if (result.rowCount !== 1) fail(403, "MODULE_DISABLED");
    if (!(await managedFluxerStorageReady(ctx))) fail(503, "FLUXER_ADMISSION_UNAVAILABLE");
  }

  async function roster(ctx: Ctx, ids: string[]) {
    const { rows } = await ctx.c.query<{ id: string; account_id: string; name: string }>(
      `SELECT m.id,m.account_id,a.display_name AS name
         FROM members m JOIN accounts a ON a.id=m.account_id
         WHERE m.organization_id=$1 AND m.id=ANY($2::uuid[])
           AND m.status='ACTIVE' AND m.member_type='MEMBER'
         ORDER BY a.display_name,m.id`,
      [ctx.org.id, ids],
    );
    return rows.filter((row) => recipients.get(row.id)?.accountId === row.account_id);
  }

  app.get(base + "/fluxer-channel-creation", (request) =>
    core.tenant(request, { mode: "read", authorize }, async (ctx) => {
      await requireChat(ctx);
      const allowed = await creation(core, ctx);
      const circleIds = [...categories.keys()].filter((circleId) =>
        allowed.all || allowed.circles.includes(circleId),
      );
      const circles = await ctx.c.query<{ id: string; name: string }>(
        `SELECT id,name FROM entities WHERE organization_id=$1 AND id=ANY($2::uuid[])
           AND kind='CIRCLE' AND NOT archived ORDER BY name,id`,
        [ctx.org.id, circleIds],
      );
      const available = allowed.all || circles.rows.length > 0;
      return {
        general: allowed.all,
        circles: circles.rows,
        readers: available
          ? (await roster(ctx, [...recipients.keys()])).map(({ id, name }) => ({ id, name }))
          : [],
      };
    }),
  );

  async function approved(request: FastifyRequest, ctx: Ctx) {
    await requireChat(ctx);
    const { name, circleId, readerIds } = body(request, ["name", "circleId", "readerIds"]);
    if (
      typeof name !== "string" || !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(name) ||
      (circleId !== null && (typeof circleId !== "string" || !fluxerLinkId.test(circleId))) ||
      !Array.isArray(readerIds) || !readerIds.length || readerIds.length > 99 ||
      readerIds.some((id) => typeof id !== "string" || !fluxerLinkId.test(id)) ||
      new Set(readerIds).size !== readerIds.length
    ) return fail(400, "INVALID_REQUEST");
    await authorizeCreation(core, ctx, { circleId, parentId: null });
    const parentId = circleId === null ? null : categories.get(circleId);
    if (circleId !== null) {
      const circle = await ctx.c.query(
        "SELECT 1 FROM entities WHERE organization_id=$1 AND id=$2 AND kind='CIRCLE' AND NOT archived",
        [ctx.org.id, circleId],
      );
      if (!parentId || circle.rowCount !== 1) return fail(403, "ACTION_DENIED");
    }
    const selected = await roster(ctx, readerIds);
    if (selected.length !== readerIds.length) return fail(403, "ACTION_DENIED");
    const overwrites = [
      { id: installation.guildId, type: 0, allow_: "0", deny_: viewChannel },
      ...selected.map(({ id }) => ({
        id: recipients.get(id)!.subject, type: 1, allow_: viewChannel, deny_: "0",
      })),
    ];
    return {
      intent: {
        circleId, parentId, type: 0, name, overwrites,
        readers: selected.map(({ id: memberId, account_id: accountId }) => ({
          memberId, accountId, subject: recipients.get(memberId)!.subject,
        })),
      },
      readers: selected.map(({ id, name }) => ({ id, name })),
    };
  }

  app.post(base + "/fluxer-channel-intents", async (request, reply) => {
    const result = await core.tenant(request, {
      mode: "write", authorize,
      beforeReplay: async (ctx) => { await approved(request, ctx); },
    }, async (ctx) => {
      const { intent, readers } = await approved(request, ctx);
      const operationId = uuid();
      const subject = recipients.get(ctx.member.id)!.subject;
      await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
      await ctx.c.query(
        `INSERT INTO collaboration_fluxer_channel_intents
           (organization_id,member_id,operation_id,guild_id,subject,intent,expires_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,clock_timestamp()+interval '5 minutes')`,
        [ctx.org.id, ctx.member.id, operationId, installation.guildId, subject, JSON.stringify(intent)],
      );
      return {
        operationId, readers, guildId: installation.guildId,
        auditReason: "orgmap-create:" + operationId,
        draft: {
          name: intent.name, type: intent.type, parent_id: intent.parentId,
          permission_overwrites: intent.overwrites.map(({id,type,allow_,deny_}) =>
            ({ id, type, allow: allow_, deny: deny_ })),
        },
      };
    });
    return reply.code(201).send(result);
  });
}
