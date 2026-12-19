import { createHash, timingSafeEqual } from "node:crypto";
import type { Ctx, ModuleRuntime, OrgMapModule } from "../../src/runtime.js";
import { body, fail } from "../../src/core.js";
import { authorizeCreation } from "./channel-policy.js";
import { eligibleFluxerMember } from "./fluxer-bridge.js";
import { fluxerLinkId as uuid, snowflake } from "./fluxer-id.js";
import { managedFluxerStorageReady, readManagedFluxerLinks } from "./fluxer-catalog.js";
import { registerFluxerCreation, type FluxerCreationConfiguration } from "./fluxer-creation.js";

const permissions = /^(?:0|[1-9][0-9]{0,30})$/;
const token = /^[a-f0-9]{64}$/;
const digest = (text: string) => createHash("sha256").update(text).digest();

type Actor = { memberId: string; accountId: string };
type Viewer = Actor & { organizationId: string };
type Overwrite = { id: string; type: number; allow_: string | null; deny_: string | null };
type Intent = {
  circleId: string | null;
  parentId: string | null;
  name: string;
  type: number;
  overwrites: Overwrite[];
  readers?: { memberId: string; accountId: string; subject: string }[];
};
type Draft = Omit<Intent, "circleId"> & {
  guildId: string;
  subject: string;
  channelId: string;
  operationId: string;
};

export type FluxerAdmissionInstallation = {
  organizationId: string;
  guildId: string;
  serviceToken: string;
  resolveActor(subject: string): Actor | undefined;
  creation?: FluxerCreationConfiguration;
  readReservedChannel?: (guildId: string, channelId: string) => Promise<unknown>;
  canReadLinkedChannel?: (viewer: Viewer, channelId: string) => Promise<boolean>;
};

function record(raw: unknown): Record<string, unknown> | undefined {
  if (raw && typeof raw === "object" && !Array.isArray(raw))
    return raw as Record<string, unknown>;
}

function overwriteList(raw: unknown): Overwrite[] | undefined {
  if (!Array.isArray(raw) || raw.length > 100) return;
  const result: Overwrite[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    const entry = record(value);
    if (!entry) return;
    const { id, type, allow_, deny_ } = entry;
    if (
      !snowflake(id) || seen.has(id) || (type !== 0 && type !== 1) ||
      (allow_ !== null && (typeof allow_ !== "string" || !permissions.test(allow_))) ||
      (deny_ !== null && (typeof deny_ !== "string" || !permissions.test(deny_)))
    ) return;
    seen.add(id);
    result.push({ id, type, allow_: allow_ ?? "0", deny_: deny_ ?? "0" });
  }
  return result.sort((a, b) => a.id.localeCompare(b.id));
}

function readDraft(raw: unknown): Draft | undefined {
  const data = record(raw);
  if (!data) return;
  const { guildId, subject, channelId, operationId, parentId, name, type } = data;
  const overwrites = overwriteList(data.overwrites);
  if (
    data.explicitAudience !== true || !overwrites ||
    !snowflake(guildId) || !snowflake(subject) || !snowflake(channelId) ||
    typeof operationId !== "string" || !uuid.test(operationId) ||
    (parentId !== null && !snowflake(parentId)) ||
    typeof name !== "string" || !name.trim() || name.length > 256 ||
    typeof type !== "number" || !Number.isInteger(type) || type < 0 || type > 255
  ) return;
  return { guildId, subject, channelId, operationId, parentId, name, type, overwrites };
}

async function readIntent(ctx: Ctx, draft: Draft) {
  const result = await ctx.c.query<{ intent: Intent }>(
    `SELECT intent FROM collaboration_fluxer_channel_intents
       WHERE organization_id=$1 AND member_id=$2 AND operation_id=$3 AND guild_id=$4
         AND subject=$5 AND channel_id IS NULL AND expires_at>clock_timestamp()
       FOR UPDATE`,
    [ctx.org.id, ctx.member.id, draft.operationId, draft.guildId, draft.subject],
  );
  const intent = result.rows[0]?.intent;
  if (!intent) return;
  if (
    (intent.circleId !== null && (typeof intent.circleId !== "string" || !uuid.test(intent.circleId))) ||
    intent.parentId !== draft.parentId || intent.name !== draft.name ||
    intent.type !== draft.type ||
    JSON.stringify(overwriteList(intent.overwrites)) !== JSON.stringify(draft.overwrites)
  ) return;
  return intent;
}

type Receipt = { channel_id: string; intent: Intent };

async function categoryStillCurrent(
  ctx: Ctx, options: FluxerAdmissionInstallation, intent: Intent,
) {
  const configured = options.creation;
  if (!configured) return true;
  if (intent.circleId === null) return intent.parentId === null;
  if (configured.circleCategories[intent.circleId] !== intent.parentId) return false;
  const result = await ctx.c.query(
    "SELECT 1 FROM entities WHERE organization_id=$1 AND id=$2 AND kind='CIRCLE' AND NOT archived",
    [ctx.org.id, intent.circleId],
  );
  return result.rowCount === 1;
}

async function audienceStillCurrent(
  ctx: Ctx, options: FluxerAdmissionInstallation, intent: Intent,
) {
  const audience = intent.readers;
  if (!audience) return !options.creation;
  if (!Array.isArray(audience) || !audience.length || audience.length > 99) return false;
  for (const reader of audience) {
    if (!reader || !snowflake(reader.subject) || !uuid.test(reader.memberId) || !uuid.test(reader.accountId))
      return false;
    const current = options.resolveActor(reader.subject);
    if (current?.memberId !== reader.memberId || current?.accountId !== reader.accountId)
      return false;
  }
  const valid = await ctx.c.query(
    `SELECT id FROM members WHERE organization_id=$1 AND id=ANY($2::uuid[])
       AND status='ACTIVE' AND member_type='MEMBER'`,
    [ctx.org.id, audience.map(({ memberId }) => memberId)],
  );
  return valid.rowCount === audience.length;
}

async function inActorContext<T>(
  core: ModuleRuntime,
  options: FluxerAdmissionInstallation,
  subject: string,
  work: (ctx: Ctx) => Promise<T>,
) {
  const actor = options.resolveActor(subject);
  if (!actor) return;
  return core.withWorkerContext(options.organizationId, actor.memberId, async (ctx) => {
    if (!eligibleFluxerMember(ctx) || ctx.account.id !== actor.accountId)
      return;
    const chat = await ctx.c.query(
      "SELECT 1 FROM collaboration_settings WHERE organization_id=$1 AND 'chat'=ANY(enabled)",
      [ctx.org.id],
    );
    if (chat.rowCount !== 1 || !(await managedFluxerStorageReady(ctx))) return;
    await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
    return work(ctx);
  });
}

function matchesReceipt(raw: unknown, guildId: string, receipt: Receipt) {
  const channel = record(raw);
  if (!channel || !Array.isArray(channel.permission_overwrites)) return false;
  const { intent, channel_id } = receipt;
  const overwrites = overwriteList(channel.permission_overwrites.map((rawEntry: unknown) => {
    const entry = record(rawEntry);
    if (!entry) return;
    return { id: entry.id, type: entry.type, allow_: entry.allow, deny_: entry.deny };
  }));
  return (
    channel.id === channel_id && channel.guild_id === guildId &&
    (channel.parent_id ?? null) === intent.parentId &&
    channel.type === intent.type && channel.name === intent.name &&
    overwrites !== undefined &&
    JSON.stringify(overwrites) === JSON.stringify(overwriteList(intent.overwrites))
  );
}

const viewChannel = 1n << 10n;

async function publishLink(
  ctx: Ctx,
  options: FluxerAdmissionInstallation,
  operationId: string,
  receipt: Receipt,
) {
  const overwrites = overwriteList(receipt.intent.overwrites);
  const everyone = overwrites?.find(({ id }) => id === options.guildId);
  if (!everyone || everyone.type !== 0 ||
      !(BigInt(everyone.deny_ ?? "0") & viewChannel) ||
      (BigInt(everyone.allow_ ?? "0") & viewChannel))
    return;
  const readers = new Set<string>();
  for (const entry of overwrites ?? []) {
    if (!(BigInt(entry.allow_ ?? "0") & viewChannel)) continue;
    if (entry.type !== 1 || (BigInt(entry.deny_ ?? "0") & viewChannel)) return;
    const actor = options.resolveActor(entry.id);
    if (!actor || !uuid.test(actor.memberId)) return;
    readers.add(actor.memberId);
  }
  if (!readers.size) return;
  const active = await ctx.c.query(
    `SELECT id FROM members WHERE organization_id=$1 AND id=ANY($2::uuid[])
       AND status='ACTIVE' AND member_type='MEMBER'`,
    [ctx.org.id, [...readers]],
  );
  if (active.rowCount !== readers.size) return;
  await ctx.c.query(
    `INSERT INTO collaboration_fluxer_channel_links
       (organization_id,creator_id,operation_id,guild_id,channel_id,readers)
       VALUES ($1,$2,$3,$4,$5,$6::uuid[])`,
    [ctx.org.id, ctx.member.id, operationId, options.guildId, receipt.channel_id, [...readers]],
  );
}

async function readLinks(ctx: Ctx, options: FluxerAdmissionInstallation) {
  if (ctx.org.id !== options.organizationId || !eligibleFluxerMember(ctx)) return [];
  return readManagedFluxerLinks(ctx, options.guildId);
}

// Installation configuration and approved intents are supplied by the OrgMap
// control plane. An HTTP request from Fluxer can never pick an OrgMap member.
export function fluxerChannelAdmission(options: FluxerAdmissionInstallation): OrgMapModule {
  if (!uuid.test(options.organizationId) || !snowflake(options.guildId) || !token.test(options.serviceToken))
    throw Error("FLUXER_CHANNEL_ADMISSION_INVALID");
  const expected = digest("Bearer " + options.serviceToken);
  return async (app, core) => {
    if (options.creation) registerFluxerCreation(app, core, options, options.creation);
    const path = "/internal/fluxer/channel-admission";
    // Reuse the per-route server callback hook. The browser Origin policy
    // remains in effect for ordinary OrgMap routes.
    const authorizeService = (callbackPath: string) => core.registerFederatedCallback({
      path: callbackPath,
      method: "POST",
      async verify(request) {
        const authorization = request.headers.authorization;
        if (!authorization || !timingSafeEqual(digest(authorization), expected))
          return fail(403, "FORBIDDEN");
        return { verified: true };
      },
    });
    authorizeService(path);
    app.post(path, { bodyLimit: 32_768 }, async (request, reply) => {
      core.federatedCallbackProof(request);
      reply.header("Cache-Control", "no-store");
      const draft = readDraft(request.body);
      if (!draft || draft.guildId !== options.guildId)
        return reply.code(403).send();
      const claimed = await inActorContext(core, options, draft.subject, async (ctx) => {
        const intent = await readIntent(ctx, draft);
        if (!intent || !(await categoryStillCurrent(ctx, options, intent)) ||
            !(await audienceStillCurrent(ctx, options, intent))) return false;
        await authorizeCreation(core, ctx, { circleId: intent.circleId, parentId: null });
        const write = await ctx.c.query(
          `UPDATE collaboration_fluxer_channel_intents SET channel_id=$4
             WHERE organization_id=$1 AND member_id=$2 AND operation_id=$3
               AND channel_id IS NULL AND expires_at>clock_timestamp()`,
          [ctx.org.id, ctx.member.id, draft.operationId, draft.channelId],
        );
        return write.rowCount === 1;
      });
      // withWorkerContext commits before returning. A failed or uncertain
      // Fluxer write cannot turn a claimed intent into another create request.
      return reply.code(claimed ? 204 : 403).send();
    });
    const readChannel = options.readReservedChannel;
    if (!readChannel) return;
    async function recover(subject: string, operationId: string) {
      if (!readChannel) return {status: 503};
      const receipt = await inActorContext(core, options, subject, async (ctx) => {
        const result = await ctx.c.query<Receipt>(
          `SELECT channel_id,intent FROM collaboration_fluxer_channel_intents
             WHERE organization_id=$1 AND member_id=$2 AND operation_id=$3
               AND guild_id=$4 AND subject=$5 AND channel_id IS NOT NULL`,
          [ctx.org.id, ctx.member.id, operationId, options.guildId, subject],
        );
        return result.rows[0];
      });
      if (!receipt || !snowflake(receipt.channel_id)) return {status: 404};
      let remote;
      try {
        remote = await readChannel(options.guildId, receipt.channel_id);
      } catch {
        return {status: 503};
      }
      if (remote === undefined) return {status: 202};
      if (!matchesReceipt(remote, options.guildId, receipt)) return {status: 409};

      // Local ownership is checked again after the remote read. Keep the first
      // observation immutable, including when the receiver repeats verification.
      const verified = await inActorContext(core, options, subject, async (ctx) => {
        const current = await ctx.c.query<{ verified_at: Date | null }>(
          `SELECT verified_at FROM collaboration_fluxer_channel_intents
             WHERE organization_id=$1 AND member_id=$2 AND operation_id=$3
               AND guild_id=$4 AND subject=$5 AND channel_id=$6 AND intent=$7::jsonb FOR UPDATE`,
          [ctx.org.id, ctx.member.id, operationId, options.guildId, subject,
            receipt.channel_id, JSON.stringify(receipt.intent)],
        );
        if (current.rowCount !== 1) return false;
        if (current.rows[0].verified_at) return true;
        await ctx.c.query(
          `UPDATE collaboration_fluxer_channel_intents SET verified_at=clock_timestamp()
             WHERE organization_id=$1 AND member_id=$2 AND operation_id=$3`,
          [ctx.org.id, ctx.member.id, operationId],
        );
        if (options.canReadLinkedChannel && await audienceStillCurrent(ctx, options, receipt.intent))
          await publishLink(ctx, options, operationId, receipt);
        return true;
     });
      if (!verified) return {status: 409};
      return { status: 200, channelId: receipt.channel_id };
    }

    const receiptPath = "/internal/fluxer/channel-receipt";
    authorizeService(receiptPath);
    app.post(receiptPath, { bodyLimit: 2048 }, async (request, reply) => {
      core.federatedCallbackProof(request);
      reply.header("Cache-Control", "no-store");
      const { operationId, subject } = record(request.body) ?? {};
      if (!snowflake(subject) || typeof operationId !== "string" || !uuid.test(operationId))
        return reply.code(403).send();
      const result = await recover(subject, operationId);
      return reply.code(result.status).send(result.channelId ? { channelId: result.channelId } : undefined);
    });
    const creation = options.creation;
    if (creation) {
      app.post("/api/v1/organizations/:organizationId/collaboration/fluxer-channel-recovery",
        { bodyLimit: 2048 }, async (request) => {
          const { operationId } = body(request, ["operationId"]);
          if (typeof operationId !== "string" || !uuid.test(operationId))
            return fail(400, "INVALID_REQUEST");
          const authorize = (ctx: Ctx) =>
            ctx.org.id === options.organizationId && eligibleFluxerMember(ctx);
          const { data: subject } = await core.tenant(
            request, { mode: "write", authorize, moduleManagedCreateIdempotency: true },
            async (ctx) => {
              const recipient = creation.recipients.find((entry) =>
                entry.memberId === ctx.member.id && entry.accountId === ctx.account.id);
              if (!recipient) return fail(403, "FORBIDDEN");
              return recipient.subject;
            },
          );
          const receipt = await recover(subject, operationId);
          return core.tenant(request, { mode: "read", authorize }, async (ctx) => {
            const current = options.resolveActor(subject);
            if (current?.memberId !== ctx.member.id || current?.accountId !== ctx.account.id)
              return fail(403, "FORBIDDEN");
            if (receipt.status === 404) return fail(404, "RESOURCE_NOT_FOUND");
            if (receipt.status === 409) return fail(409, "FLUXER_RECEIPT_MISMATCH");
            if (receipt.status === 503) return fail(503, "FLUXER_RECEIPT_UNAVAILABLE");
            return { confirmed: receipt.status === 200 };
          });
        });
    }

    const canRead = options.canReadLinkedChannel;
    if (!canRead) return;
    app.get("/api/v1/organizations/:organizationId/collaboration/fluxer-links", async (request) => {
      const scope = { mode: "read" as const, authorize: eligibleFluxerMember };
      const first = await core.tenant(request, scope,
        (ctx) => readLinks(ctx, options).then((links) => ({ links, viewer: {
          organizationId: ctx.org.id, accountId: ctx.account.id, memberId: ctx.member.id,
        } })));
      const accepted = new Map<string, string>();
      for (const link of first.data.links) {
        try {
          if (await canRead(first.data.viewer, link.channel_id) === true)
            accepted.set(link.id, link.channel_id);
        } catch {
          // A failure to confirm access must leave this link hidden.
        }
      }
      const current = await core.tenant(request, scope, async (ctx) => {
        const routes: Record<string, string> = {};
        if (ctx.account.id === first.data.viewer.accountId &&
            ctx.member.id === first.data.viewer.memberId &&
            ctx.org.id === first.data.viewer.organizationId) {
          for (const link of await readLinks(ctx, options)) {
            if (accepted.get(link.id) === link.channel_id)
              routes[link.id] = "/channels/" + options.guildId + "/" + link.channel_id;
          }
        }
        return { fluxerRoutes: routes };
      });
      if (current.meta.authorizationRevision !== first.meta.authorizationRevision)
        return { ...current, data: { fluxerRoutes: {} } };
      return current;
    });
  };
}
