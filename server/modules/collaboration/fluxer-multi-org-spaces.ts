import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { body, fail } from "../../src/core.js";
import { withWorkerContext } from "../../src/identity.js";
import type { Ctx, ModuleRuntime } from "../../src/runtime.js";
import { authorizeCreation, creation } from "./channel-policy.js";
import { eligibleFluxerMember } from "./fluxer-bridge.js";
import { fluxerLinkId } from "./fluxer-id.js";
import type { FluxerAdminClient, FluxerChannelOverwrite } from "./fluxer-admin-client.js";
import {
  ensureMemberFluxerIdentity,
  ensureOrganizationGuild,
  syncOrganizationCircleCategories,
} from "./fluxer-provisioner.js";

const ALLOWED_SPACE_TYPES = new Set([0, 2, 5, 15, 16, 998]);
const VIEW_CHANNEL_BIT = "1024";

type ActiveMemberRow = {
  id: string;
  account_id: string;
  display_name: string;
  org_role: string;
};

async function requireChatEnabled(ctx: Ctx) {
  const result = await ctx.c.query(
    "SELECT 1 FROM collaboration_settings WHERE organization_id = $1 AND 'chat' = ANY(enabled)",
    [ctx.org.id],
  );
  if (result.rowCount !== 1) fail(403, "MODULE_DISABLED");
}

function validateExternalUrl(raw: unknown, allowedShellOrigin?: string): string {
  if (typeof raw !== "string") return fail(400, "INVALID_REQUEST");
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return fail(400, "INVALID_REQUEST");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return fail(400, "INVALID_REQUEST");
  }
  const okProtocol =
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" &&
      !!allowedShellOrigin &&
      parsed.origin === allowedShellOrigin);
  if (!okProtocol || parsed.username || parsed.password) {
    return fail(400, "INVALID_REQUEST");
  }
  return parsed.href;
}

export function registerMultiOrgFluxerSpaces(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  client: FluxerAdminClient,
  shellOrigin?: string,
) {
  const authorize = (ctx: Ctx) => eligibleFluxerMember(ctx);

  async function readCreationOptions(ctx: Ctx) {
    await requireChatEnabled(ctx);
    const allowed = await creation(core, ctx);
    const circles = (
      await ctx.c.query<{ id: string; name: string; category_id: string | null }>(
        `SELECT e.id, e.name, cat.fluxer_category_id AS category_id
           FROM entities e
           LEFT JOIN collaboration_fluxer_categories cat
             ON cat.organization_id = e.organization_id
            AND cat.circle_id = e.id
            AND cat.archived_at IS NULL
          WHERE e.organization_id = $1
            AND e.kind = 'CIRCLE'
            AND e.parent_id IS NOT NULL
            AND NOT e.archived
          ORDER BY lower(e.name), e.id`,
        [ctx.org.id],
      )
    ).rows.filter((c) => allowed.all || allowed.circles.includes(c.id));

    const canCreate = allowed.all || circles.length > 0;
    const members = canCreate
      ? (
          await ctx.c.query<{ id: string; name: string }>(
            `SELECT m.id, a.display_name AS name
               FROM members m
               JOIN accounts a ON a.id = m.account_id
              WHERE m.organization_id = $1
                AND m.status = 'ACTIVE'
                AND m.member_type = 'MEMBER'
              ORDER BY lower(a.display_name), m.id`,
            [ctx.org.id],
          )
        ).rows
      : [];

    return {
      general: allowed.all,
      canCreate,
      selfMemberId: ctx.member.id,
      circles: circles.map((c) => ({
        id: c.id,
        name: c.name,
        ...(c.category_id ? { categoryId: c.category_id } : {}),
      })),
      members,
    };
  }

  app.get(base + "/fluxer-spaces/options", (request) =>
    core.tenant(request, { mode: "read", authorize }, (ctx) => readCreationOptions(ctx)),
  );

  app.post(base + "/fluxer-spaces", { bodyLimit: 16_384 }, async (request, reply) => {
    const input = body(request, ["name", "type", "url", "circleId", "isPrivate", "readerIds"]);
    const rawName = typeof input.name === "string" ? input.name.trim() : "";
    if (!rawName || rawName.length > 100 || /[\p{Cc}\p{Cf}]/u.test(rawName)) {
      return fail(400, "INVALID_REQUEST");
    }
    const spaceType = input.type;
    if (typeof spaceType !== "number" || !Number.isInteger(spaceType) || !ALLOWED_SPACE_TYPES.has(spaceType)) {
      return fail(400, "INVALID_REQUEST");
    }
    const circleId = input.circleId === undefined || input.circleId === null || input.circleId === ""
      ? null
      : typeof input.circleId === "string" && fluxerLinkId.test(input.circleId)
        ? input.circleId.toLowerCase()
        : fail(400, "INVALID_REQUEST");
    const isPrivate = spaceType !== 998 && input.isPrivate === true;
    const validatedUrl = spaceType === 998
      ? validateExternalUrl(input.url, shellOrigin)
      : undefined;

    let requestedReaderIds: string[] = [];
    if (isPrivate) {
      if (input.readerIds !== undefined) {
        if (
          !Array.isArray(input.readerIds) ||
          input.readerIds.length > 99 ||
          input.readerIds.some((v) => typeof v !== "string" || !fluxerLinkId.test(v))
        ) {
          return fail(400, "INVALID_REQUEST");
        }
        requestedReaderIds = [...new Set(input.readerIds.map((v) => v.toLowerCase()))];
      }
    } else if (input.readerIds !== undefined && (!Array.isArray(input.readerIds) || input.readerIds.length > 0)) {
      return fail(400, "INVALID_REQUEST");
    }

    // Step 1: Authorize & validate everything inside tenant transaction (no network I/O).
    const approved = await core.tenant(
      request,
      { mode: "write", authorize, moduleManagedCreateIdempotency: true },
      async (ctx) => {
        await requireChatEnabled(ctx);
        await authorizeCreation(core, ctx, { circleId, parentId: null });

        if (circleId !== null) {
          const circle = await ctx.c.query(
            `SELECT 1 FROM entities
              WHERE organization_id = $1 AND id = $2
                AND kind = 'CIRCLE' AND parent_id IS NOT NULL AND NOT archived`,
            [ctx.org.id, circleId],
          );
          if (circle.rowCount !== 1) return fail(403, "ACTION_DENIED");
        }

        const effectiveReaderSet = new Set<string>(requestedReaderIds);
        if (isPrivate) {
          effectiveReaderSet.add(ctx.member.id.toLowerCase());
        }
        const effectiveReaderIds = [...effectiveReaderSet];
        if (effectiveReaderIds.length > 99) return fail(400, "INVALID_REQUEST");

        let selectedMembers: ActiveMemberRow[] = [];
        if (isPrivate) {
          const { rows } = await ctx.c.query<ActiveMemberRow>(
            `SELECT m.id, m.account_id, a.display_name, m.org_role
               FROM members m
               JOIN accounts a ON a.id = m.account_id
              WHERE m.organization_id = $1
                AND m.id = ANY($2::uuid[])
                AND m.status = 'ACTIVE'
                AND m.member_type = 'MEMBER'
              ORDER BY lower(a.display_name), m.id`,
            [ctx.org.id, effectiveReaderIds],
          );
          if (rows.length !== effectiveReaderIds.length) {
            return fail(403, "ACTION_DENIED");
          }
          selectedMembers = rows;
        }

        const policyRow = (
          await ctx.c.query<{ channel_policy: { mode?: string; members?: string[] } | null }>(
            "SELECT channel_policy FROM collaboration_settings WHERE organization_id = $1",
            [ctx.org.id],
          )
        ).rows[0]?.channel_policy;

        return {
          organizationId: ctx.org.id,
          organizationName: ctx.org.name,
          actorMemberId: ctx.member.id,
          circleId,
          isPrivate,
          selectedMembers,
          policyRow,
        };
      },
    );

    const plan = approved.data;

    // Step 2: Provision guild, circle category, member identities & Fluxer channel outside PG locks.
    const guild = await ensureOrganizationGuild(
      plan.organizationId,
      plan.actorMemberId,
      plan.organizationName,
      client,
    );

    let parentCategoryId: string | null = null;
    if (plan.circleId) {
      const synced = await syncOrganizationCircleCategories(
        plan.organizationId,
        plan.actorMemberId,
        client,
        { force: true },
      );
      const cat = synced.get(plan.circleId);
      if (!cat) {
        return fail(503, "FLUXER_CATEGORY_UNAVAILABLE");
      }
      parentCategoryId = cat.categoryId;
    }

    let permissionOverwrites: FluxerChannelOverwrite[] | undefined;
    if (plan.isPrivate) {
      const overwrites: FluxerChannelOverwrite[] = [
        { id: guild.guildId, type: 0, allow: "0", deny: VIEW_CHANNEL_BIT },
      ];
      for (const member of plan.selectedMembers) {
        const canManage =
          member.org_role === "OWNER" ||
          member.org_role === "ADMIN" ||
          plan.policyRow?.mode === "members" ||
          (plan.policyRow?.mode === "selected" &&
            Array.isArray(plan.policyRow.members) &&
            plan.policyRow.members.includes(member.id));
        const identity = await ensureMemberFluxerIdentity({
          organizationId: plan.organizationId,
          actorMemberId: plan.actorMemberId,
          memberId: member.id,
          accountId: member.account_id,
          displayName: member.display_name || "Pessoa OrgMap",
          guildId: guild.guildId,
          canManageChannels: canManage,
          client,
        });
        overwrites.push({
          id: identity.fluxerUserId,
          type: 1,
          allow: VIEW_CHANNEL_BIT,
          deny: "0",
        });
      }
      permissionOverwrites = overwrites;
    }

    const created = await client.createChannel(guild.guildId, {
      name: rawName,
      type: spaceType,
      parentId: parentCategoryId,
      ...(validatedUrl ? { url: validatedUrl } : {}),
      ...(permissionOverwrites ? { permissionOverwrites } : {}),
    });

    // Step 3: Persist canonical collaboration room & channel link under tenant RLS.
    let roomId: string | null = null;
    if (spaceType !== 998) {
      roomId = randomUUID();
      const readerMemberIds = plan.isPrivate ? plan.selectedMembers.map((m: ActiveMemberRow) => m.id) : [];
      await withWorkerContext(plan.organizationId, plan.actorMemberId, async (wctx) => {
        await wctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [
          plan.actorMemberId,
        ]);
        await wctx.c.query(
          `INSERT INTO collaboration_rooms (organization_id, id, kind, title, forum, circle_id)
           VALUES ($1, $2, 'channel', $3, $4, $5)`,
          [plan.organizationId, roomId, rawName, spaceType === 15, plan.circleId],
        );
        await wctx.c.query(
          `INSERT INTO collaboration_fluxer_channels
             (organization_id, room_id, fluxer_guild_id, fluxer_channel_id, fluxer_category_id, circle_id, is_default, is_private, reader_member_ids, channel_type)
           VALUES ($1, $2, $3, $4, $5, $6, false, $7, $8::uuid[], $9)`,
          [
            plan.organizationId,
            roomId,
            guild.guildId,
            created.id,
            parentCategoryId,
            plan.circleId,
            plan.isPrivate,
            readerMemberIds,
            spaceType,
          ],
        );
      });
    }

    return reply.code(201).send({
      data: {
        channelId: created.id,
        guildId: guild.guildId,
        roomId,
        route: `/channels/${guild.guildId}/${created.id}`,
        categoryId: parentCategoryId,
        circleId: plan.circleId,
        isPrivate: plan.isPrivate,
        readers: plan.selectedMembers.map((m: ActiveMemberRow) => ({ id: m.id, name: m.display_name })),
      },
      meta: approved.meta,
    });
  });

  // Update nominal readers of an existing private Fluxer channel (owner or creator policy).
  app.post(base + "/rooms/:roomId/fluxer-audience", { bodyLimit: 8_192 }, async (request) => {
    const roomIdRaw = (request.params as { roomId?: unknown }).roomId;
    if (typeof roomIdRaw !== "string" || !fluxerLinkId.test(roomIdRaw)) {
      return fail(400, "INVALID_REQUEST");
    }
    const roomId = roomIdRaw.toLowerCase();
    const { readerIds } = body(request, ["readerIds"]);
    if (
      !Array.isArray(readerIds) ||
      readerIds.length === 0 ||
      readerIds.length > 99 ||
      readerIds.some((v) => typeof v !== "string" || !fluxerLinkId.test(v))
    ) {
      return fail(400, "INVALID_REQUEST");
    }
    const uniqueReaderIds = [...new Set(readerIds.map((v) => v.toLowerCase()))];

    const approved = await core.tenant(
      request,
      { mode: "write", authorize, moduleManagedCreateIdempotency: true },
      async (ctx) => {
        await requireChatEnabled(ctx);
        await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
        const chan = (
          await ctx.c.query<{
            fluxer_guild_id: string;
            fluxer_channel_id: string;
            circle_id: string | null;
            is_private: boolean;
            reader_member_ids: string[];
          }>(
            `SELECT c.fluxer_guild_id, c.fluxer_channel_id, c.circle_id, c.is_private, c.reader_member_ids
               FROM collaboration_fluxer_channels c
               JOIN collaboration_rooms r
                 ON r.organization_id = c.organization_id AND r.id = c.room_id AND NOT r.archived
              WHERE c.organization_id = $1 AND c.room_id = $2`,
            [ctx.org.id, roomId],
          )
        ).rows[0];
        if (!chan) return fail(404, "RESOURCE_NOT_FOUND");
        if (!chan.is_private) return fail(422, "DOMAIN_INVARIANT");
        await authorizeCreation(core, ctx, { circleId: chan.circle_id, parentId: null });
        if (ctx.member.org_role !== "OWNER" && !chan.reader_member_ids.includes(ctx.member.id)) {
          return fail(403, "ACTION_DENIED");
        }
        const { rows: selectedMembers } = await ctx.c.query<ActiveMemberRow>(
          `SELECT m.id, m.account_id, a.display_name, m.org_role
             FROM members m
             JOIN accounts a ON a.id = m.account_id
            WHERE m.organization_id = $1
              AND m.id = ANY($2::uuid[])
              AND m.status = 'ACTIVE'
              AND m.member_type = 'MEMBER'
            ORDER BY lower(a.display_name), m.id`,
          [ctx.org.id, uniqueReaderIds],
        );
        if (selectedMembers.length !== uniqueReaderIds.length) {
          return fail(403, "ACTION_DENIED");
        }
        const policyRow = (
          await ctx.c.query<{ channel_policy: { mode?: string; members?: string[] } | null }>(
            "SELECT channel_policy FROM collaboration_settings WHERE organization_id = $1",
            [ctx.org.id],
          )
        ).rows[0]?.channel_policy;
        return {
          organizationId: ctx.org.id,
          actorMemberId: ctx.member.id,
          guildId: chan.fluxer_guild_id,
          channelId: chan.fluxer_channel_id,
          selectedMembers,
          policyRow,
        };
      },
    );

    const plan = approved.data;
    const overwrites: FluxerChannelOverwrite[] = [
      { id: plan.guildId, type: 0, allow: "0", deny: VIEW_CHANNEL_BIT },
    ];
    for (const member of plan.selectedMembers) {
      const canManage =
        member.org_role === "OWNER" ||
        member.org_role === "ADMIN" ||
        plan.policyRow?.mode === "members" ||
        (plan.policyRow?.mode === "selected" &&
          Array.isArray(plan.policyRow.members) &&
          plan.policyRow.members.includes(member.id));
      const identity = await ensureMemberFluxerIdentity({
        organizationId: plan.organizationId,
        actorMemberId: plan.actorMemberId,
        memberId: member.id,
        accountId: member.account_id,
        displayName: member.display_name || "Pessoa OrgMap",
        guildId: plan.guildId,
        canManageChannels: canManage,
        client,
      });
      overwrites.push({
        id: identity.fluxerUserId,
        type: 1,
        allow: VIEW_CHANNEL_BIT,
        deny: "0",
      });
    }

    await client.updateChannel(plan.channelId, { permissionOverwrites: overwrites });

    await withWorkerContext(plan.organizationId, plan.actorMemberId, async (wctx) => {
      await wctx.c.query(
        `UPDATE collaboration_fluxer_channels
            SET reader_member_ids = $3::uuid[]
          WHERE organization_id = $1 AND room_id = $2`,
        [plan.organizationId, roomId, plan.selectedMembers.map((m: ActiveMemberRow) => m.id)],
      );
    });

    return {
      data: {
        roomId,
        channelId: plan.channelId,
        readers: plan.selectedMembers.map((m: ActiveMemberRow) => ({ id: m.id, name: m.display_name })),
      },
      meta: approved.meta,
    };
  });
}
