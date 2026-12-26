import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { Ctx } from "../../src/runtime.js";
import { withWorkerContext } from "../../src/identity.js";
import { eligibleFluxerMember } from "./fluxer-bridge.js";
import {
  sanitizeFluxerUsername,
  slugifyFluxerChannelName,
  type FluxerAdminClient,
} from "./fluxer-admin-client.js";

export interface MultiOrgFluxerState {
  guildId: string;
  fluxerUserId: string;
  oidcSubject: string;
  fluxerOrigin: string;
  fluxerViewer: string;
  fluxerRoutes: Record<string, string>;
}

export function fluxerOidcSubject(organizationId: string, memberId: string): string {
  return `orgmap:v1:${organizationId}:${memberId}`;
}

export function fluxerViewerFingerprint(guildId: string, fluxerUserId: string): string {
  return createHash("sha256")
    .update(`orgmap-fluxer-v1:${guildId}:${fluxerUserId}`)
    .digest("hex");
}

// Per-organization/member lock to prevent duplicate Fluxer guilds, categories, or users.
const provisioningLocks = new Map<string, Promise<unknown>>();

async function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = provisioningLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  provisioningLocks.set(key, chained);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (provisioningLocks.get(key) === chained) {
      provisioningLocks.delete(key);
    }
  }
}

export interface ProvisionedOrgGuild {
  guildId: string;
  defaultChannelId: string;
  defaultRoomId: string;
}

export interface SyncedCircleCategory {
  circleId: string;
  categoryId: string;
  categoryName: string;
  defaultRoomId: string | null;
}

const circleSyncCache = new Map<string, { guildId: string; structureRevision: number; syncedAt: number }>();
const CIRCLE_SYNC_TTL_MS = 60_000;

/**
 * Ensures an OrgMap organization has a dedicated Fluxer guild and default #geral
 * room/channel link. Safe to call outside HTTP transactions (runs short worker
 * transactions around external Fluxer API calls so DB locks are never held over I/O).
 */
export async function ensureOrganizationGuild(
  organizationId: string,
  memberId: string,
  organizationName: string,
  client: FluxerAdminClient,
): Promise<ProvisionedOrgGuild> {
  return serialized(`guild:${organizationId}`, async () => {
    const existing = await withWorkerContext(organizationId, memberId, async (ctx) => {
      const chanRow = (
        await ctx.c.query<{ guild_id: string; room_id: string; fluxer_channel_id: string }>(
          `SELECT g.guild_id, c.room_id, c.fluxer_channel_id
             FROM collaboration_fluxer_guilds g
             JOIN collaboration_fluxer_channels c
               ON c.organization_id = g.organization_id AND c.fluxer_guild_id = g.guild_id
            WHERE g.organization_id = $1 AND g.status = 'ACTIVE' AND g.default_channel_id IS NOT NULL
            ORDER BY c.is_default DESC, c.created_at ASC
            LIMIT 1`,
          [organizationId],
        )
      ).rows[0];
      if (!chanRow) return null;
      return {
        guildId: chanRow.guild_id,
        defaultChannelId: chanRow.fluxer_channel_id,
        defaultRoomId: chanRow.room_id,
      };
    });
    if (existing) return existing;

    // Provision guild externally without holding any PostgreSQL lock.
    const created = await client.createGuild(organizationName);

    return withWorkerContext(organizationId, memberId, async (ctx) => {
      await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [memberId]);
      const already = (
        await ctx.c.query<{ guild_id: string; default_channel_id: string | null }>(
          `SELECT guild_id, default_channel_id
             FROM collaboration_fluxer_guilds
            WHERE organization_id = $1
            FOR UPDATE`,
          [organizationId],
        )
      ).rows[0];

      const guildId = already?.guild_id ?? created.guildId;
      const defaultChannelId = already?.default_channel_id ?? created.defaultChannelId;

      if (!already) {
        await ctx.c.query(
          `INSERT INTO collaboration_fluxer_guilds (organization_id, guild_id, default_channel_id, status)
           VALUES ($1, $2, $3, 'ACTIVE')
           ON CONFLICT (organization_id) DO UPDATE
             SET guild_id = EXCLUDED.guild_id,
                 default_channel_id = EXCLUDED.default_channel_id,
                 status = 'ACTIVE',
                 last_error = NULL,
                 updated_at = now()`,
          [organizationId, guildId, defaultChannelId],
        );
      }

      let chanRow = (
        await ctx.c.query<{ room_id: string; fluxer_channel_id: string }>(
          `SELECT room_id, fluxer_channel_id
             FROM collaboration_fluxer_channels
            WHERE organization_id = $1 AND fluxer_guild_id = $2
            ORDER BY is_default DESC, created_at ASC
            LIMIT 1`,
          [organizationId, guildId],
        )
      ).rows[0];

      if (!chanRow) {
        const roomId = randomUUID();
        await ctx.c.query(
          `INSERT INTO collaboration_rooms (organization_id, id, kind, title)
           VALUES ($1, $2, 'channel', 'Geral')`,
          [organizationId, roomId],
        );
        await ctx.c.query(
          `INSERT INTO collaboration_fluxer_channels
             (organization_id, room_id, fluxer_guild_id, fluxer_channel_id, is_default)
           VALUES ($1, $2, $3, $4, true)`,
          [organizationId, roomId, guildId, defaultChannelId],
        );
        chanRow = { room_id: roomId, fluxer_channel_id: defaultChannelId };
      }

      return {
        guildId,
        defaultChannelId: chanRow.fluxer_channel_id,
        defaultRoomId: chanRow.room_id,
      };
    });
  });
}

/**
 * Ensures a specific active OrgMap member has a per-(org, member) Fluxer identity
 * and belongs to the organization's Fluxer guild. Safe to call for both the active
 * caller and nominal private-channel recipients who haven't opened Canais yet.
 */
export async function ensureMemberFluxerIdentity(input: {
  organizationId: string;
  actorMemberId: string;
  memberId: string;
  accountId: string;
  displayName: string;
  guildId: string;
  canManageChannels: boolean;
  client: FluxerAdminClient;
}): Promise<{ fluxerUserId: string; oidcSubject: string }> {
  const { organizationId, actorMemberId, memberId, accountId, displayName, guildId, canManageChannels, client } = input;
  const oidcSubject = fluxerOidcSubject(organizationId, memberId);
  return serialized(`member:${organizationId}:${memberId}`, async () => {
    const stored = await withWorkerContext(organizationId, actorMemberId, async (wctx) => {
      const row = (
        await wctx.c.query<{
          fluxer_user_id: string | null;
          guild_member_synced_at: Date | null;
          revoked_at: Date | null;
        }>(
          `SELECT fluxer_user_id, guild_member_synced_at, revoked_at
             FROM collaboration_fluxer_identities
            WHERE organization_id = $1 AND member_id = $2`,
          [organizationId, memberId],
        )
      ).rows[0];
      return row ?? null;
    });

    let fluxerUserId = stored?.fluxer_user_id ?? null;
    if (!fluxerUserId) {
      fluxerUserId = await client.ensureSsoUser({
        subject: oidcSubject,
        username: sanitizeFluxerUsername(displayName, memberId),
        displayName,
      });
    }

    const needsSync = !stored?.guild_member_synced_at || stored.revoked_at !== null;
    if (needsSync) {
      await client.forceAddMember(guildId, fluxerUserId);
    }
    await client.syncMemberAccess?.({
      guildId,
      fluxerUserId,
      displayName,
      canManageChannels,
    });

    await withWorkerContext(organizationId, actorMemberId, async (wctx) => {
      await wctx.c.query(
        `INSERT INTO collaboration_fluxer_identities
           (organization_id, member_id, account_id, oidc_subject, fluxer_user_id, guild_member_synced_at, revoked_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, now(), NULL, now())
         ON CONFLICT (organization_id, member_id) DO UPDATE
           SET fluxer_user_id = EXCLUDED.fluxer_user_id,
               guild_member_synced_at = COALESCE(collaboration_fluxer_identities.guild_member_synced_at, now()),
               revoked_at = NULL,
               updated_at = now()`,
        [organizationId, memberId, accountId, oidcSubject, fluxerUserId],
      );
    });

    return { fluxerUserId, oidcSubject };
  });
}

/**
 * Synchronizes non-root OrgMap circles with Fluxer guild categories (type 4) and
 * a default text channel per circle. Handles creation, rename, and archival
 * without holding PostgreSQL locks over network I/O.
 */
export async function syncOrganizationCircleCategories(
  organizationId: string,
  actorMemberId: string,
  client: FluxerAdminClient,
  options: { force?: boolean } = {},
): Promise<Map<string, SyncedCircleCategory>> {
  return serialized(`circles:${organizationId}`, async () => {
    const snapshot = await withWorkerContext(organizationId, actorMemberId, async (wctx) => {
      const chatEnabled = (
        await wctx.c.query(
          "SELECT 1 FROM collaboration_settings WHERE organization_id = $1 AND 'chat' = ANY(enabled)",
          [organizationId],
        )
      ).rowCount === 1;
      if (!chatEnabled) return null;

      const guildRow = (
        await wctx.c.query<{ guild_id: string; status: string }>(
          "SELECT guild_id, status FROM collaboration_fluxer_guilds WHERE organization_id = $1",
          [organizationId],
        )
      ).rows[0];
      if (!guildRow || guildRow.status !== "ACTIVE") return null;

      const circles = (
        await wctx.c.query<{ id: string; name: string; archived: boolean }>(
          `SELECT id, name, archived
             FROM entities
            WHERE organization_id = $1 AND kind = 'CIRCLE' AND parent_id IS NOT NULL
            ORDER BY id`,
          [organizationId],
        )
      ).rows;

      const mapped = (
        await wctx.c.query<{
          circle_id: string;
          fluxer_category_id: string;
          category_name: string;
          default_room_id: string | null;
          archived_at: Date | null;
        }>(
          `SELECT circle_id, fluxer_category_id, category_name, default_room_id, archived_at
             FROM collaboration_fluxer_categories
            WHERE organization_id = $1 AND fluxer_guild_id = $2`,
          [organizationId, guildRow.guild_id],
        )
      ).rows;

      return {
        guildId: guildRow.guild_id,
        structureRevision: Number(wctx.org.structure_revision ?? 0),
        circles,
        mapped,
      };
    });

    const result = new Map<string, SyncedCircleCategory>();
    if (!snapshot) return result;

    const mappedByCircle = new Map(snapshot.mapped.map((m) => [m.circle_id, m]));
    for (const row of snapshot.mapped) {
      if (!row.archived_at) {
        result.set(row.circle_id, {
          circleId: row.circle_id,
          categoryId: row.fluxer_category_id,
          categoryName: row.category_name,
          defaultRoomId: row.default_room_id,
        });
      }
    }

    const cached = circleSyncCache.get(organizationId);
    const hasPending = snapshot.circles.some((c) => {
      const existing = mappedByCircle.get(c.id);
      if (!c.archived && !existing) return true;
      if (!c.archived && existing && (existing.category_name !== c.name.trim().slice(0, 100) || existing.archived_at !== null)) return true;
      if (c.archived && existing && existing.archived_at === null) return true;
      return false;
    });
    if (
      !options.force &&
      !hasPending &&
      cached &&
      cached.guildId === snapshot.guildId &&
      cached.structureRevision === snapshot.structureRevision &&
      Date.now() - cached.syncedAt < CIRCLE_SYNC_TTL_MS
    ) {
      return result;
    }

    for (const circle of snapshot.circles) {
      const cleanName = circle.name.trim().slice(0, 100) || "Círculo";
      const existing = mappedByCircle.get(circle.id);

      if (!circle.archived && !existing) {
        // Provision Fluxer category + default circle channel outside PG transaction.
        const category = await client.createChannel(snapshot.guildId, {
          name: cleanName,
          type: 4,
        });
        const defaultChan = await client.createChannel(snapshot.guildId, {
          name: slugifyFluxerChannelName(cleanName, "circulo"),
          type: 0,
          parentId: category.id,
        });
        const roomId = randomUUID();
        await withWorkerContext(organizationId, actorMemberId, async (wctx) => {
          await wctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [actorMemberId]);
          const race = (
            await wctx.c.query<{ fluxer_category_id: string; category_name: string; default_room_id: string | null }>(
              `SELECT fluxer_category_id, category_name, default_room_id
                 FROM collaboration_fluxer_categories
                WHERE organization_id = $1 AND circle_id = $2
                FOR UPDATE`,
              [organizationId, circle.id],
            )
          ).rows[0];
          if (race) {
            result.set(circle.id, {
              circleId: circle.id,
              categoryId: race.fluxer_category_id,
              categoryName: race.category_name,
              defaultRoomId: race.default_room_id,
            });
            return;
          }
          await wctx.c.query(
            `INSERT INTO collaboration_rooms (organization_id, id, kind, title, circle_id)
             VALUES ($1, $2, 'channel', $3, $4)`,
            [organizationId, roomId, cleanName, circle.id],
          );
          await wctx.c.query(
            `INSERT INTO collaboration_fluxer_channels
               (organization_id, room_id, fluxer_guild_id, fluxer_channel_id, fluxer_category_id, circle_id, is_default, is_private, channel_type)
             VALUES ($1, $2, $3, $4, $5, $6, false, false, 0)`,
            [organizationId, roomId, snapshot.guildId, defaultChan.id, category.id, circle.id],
          );
          await wctx.c.query(
            `INSERT INTO collaboration_fluxer_categories
               (organization_id, circle_id, fluxer_guild_id, fluxer_category_id, category_name, default_room_id, archived_at)
             VALUES ($1, $2, $3, $4, $5, $6, NULL)`,
            [organizationId, circle.id, snapshot.guildId, category.id, cleanName, roomId],
          );
          result.set(circle.id, {
            circleId: circle.id,
            categoryId: category.id,
            categoryName: cleanName,
            defaultRoomId: roomId,
          });
        });
      } else if (!circle.archived && existing && (existing.category_name !== cleanName || existing.archived_at !== null)) {
        await client.updateChannel(existing.fluxer_category_id, { name: cleanName }).catch(() => {});
        await withWorkerContext(organizationId, actorMemberId, async (wctx) => {
          await wctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [actorMemberId]);
          await wctx.c.query(
            `UPDATE collaboration_fluxer_categories
                SET category_name = $3, archived_at = NULL, updated_at = now()
              WHERE organization_id = $1 AND circle_id = $2`,
            [organizationId, circle.id, cleanName],
          );
          if (existing.default_room_id) {
            await wctx.c.query(
              `UPDATE collaboration_rooms
                  SET title = $3
                WHERE organization_id = $1 AND id = $2 AND NOT archived`,
              [organizationId, existing.default_room_id, cleanName],
            );
          }
        });
        result.set(circle.id, {
          circleId: circle.id,
          categoryId: existing.fluxer_category_id,
          categoryName: cleanName,
          defaultRoomId: existing.default_room_id,
        });
      } else if (circle.archived && existing && existing.archived_at === null) {
        const archivedLabel = `${existing.category_name.slice(0, 88)} (arquivado)`;
        await client.updateChannel(existing.fluxer_category_id, { name: archivedLabel }).catch(() => {});
        await withWorkerContext(organizationId, actorMemberId, async (wctx) => {
          await wctx.c.query(
            `UPDATE collaboration_fluxer_categories
                SET archived_at = now(), updated_at = now()
              WHERE organization_id = $1 AND circle_id = $2`,
            [organizationId, circle.id],
          );
        });
        result.delete(circle.id);
      }
    }

    circleSyncCache.set(organizationId, {
      guildId: snapshot.guildId,
      structureRevision: snapshot.structureRevision,
      syncedAt: Date.now(),
    });
    return result;
  });
}

/** Resolve the current policy inside RLS and run the repair/provisioning outside locks. */
export async function prepareMultiOrgFluxerProvisioning(
  ctx: Pick<Ctx, "c" | "account" | "member" | "org" | "principal">,
  client: FluxerAdminClient,
) {
  if (!eligibleFluxerMember(ctx)) return undefined;
  const organizationId = ctx.org.id;
  const organizationName = ctx.org.name;
  const memberId = ctx.member.id;
  const accountId = ctx.account.id;
  const displayName = ctx.account.display_name || "Pessoa OrgMap";
  let canManageChannels = ctx.member.org_role === "OWNER" || ctx.member.org_role === "ADMIN";
  if (!canManageChannels) {
    const policyRow = (
      await ctx.c.query<{ channel_policy: { mode?: string; members?: string[] } | null }>(
        "SELECT channel_policy FROM collaboration_settings WHERE organization_id=$1 AND 'chat'=ANY(enabled)",
        [organizationId],
      )
    ).rows[0]?.channel_policy;
    if (
      policyRow?.mode === "members" ||
      (policyRow?.mode === "selected" && Array.isArray(policyRow.members) && policyRow.members.includes(memberId))
    ) {
      canManageChannels = true;
    }
  }

  return async () => {
    const guild = await ensureOrganizationGuild(
      organizationId,
      memberId,
      organizationName,
      client,
    );

    // Sync active circles into Fluxer categories (cached by structure_revision).
    await syncOrganizationCircleCategories(organizationId, memberId, client).catch(() => {});

    const identity = await ensureMemberFluxerIdentity({
      organizationId,
      actorMemberId: memberId,
      memberId,
      accountId,
      displayName,
      guildId: guild.guildId,
      canManageChannels,
      client,
    });

    return { guildId: guild.guildId, ...identity };
  };
}

// Parameters are organization, guild and member. Both callers set the
// collaboration member scope before reading the channel's room under RLS.
export const accessibleFluxerChannels = `FROM collaboration_fluxer_channels c
  JOIN collaboration_rooms r
    ON r.organization_id = c.organization_id AND r.id = c.room_id AND NOT r.archived
 WHERE c.organization_id = $1 AND c.fluxer_guild_id = $2
   AND (NOT c.is_private OR $3::uuid = ANY(c.reader_member_ids))`;

export async function prepareMultiOrgFluxerCatalog(
  ctx: Ctx,
  client: FluxerAdminClient,
): Promise<(() => Promise<MultiOrgFluxerState | undefined>) | undefined> {
  const provision = await prepareMultiOrgFluxerProvisioning(ctx, client);
  if (!provision) return;
  const organizationId = ctx.org.id;
  const memberId = ctx.member.id;
  return async () => {
    try {
      const identity = await provision();
      const routes = await withWorkerContext(organizationId, memberId, async (wctx) => {
        if (!eligibleFluxerMember(wctx)) return null;
        await wctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [memberId]);
        const rows = (
          await wctx.c.query<{
            room_id: string;
            fluxer_guild_id: string;
            fluxer_channel_id: string;
          }>(
            `SELECT c.room_id, c.fluxer_guild_id, c.fluxer_channel_id ${accessibleFluxerChannels}
              ORDER BY c.is_default DESC, c.created_at ASC`,
            [organizationId, identity.guildId, memberId],
          )
        ).rows;
        const map: Record<string, string> = {};
        for (const row of rows) {
          map[row.room_id] = `/channels/${row.fluxer_guild_id}/${row.fluxer_channel_id}`;
        }
        return map;
      });

      if (!routes || !Object.keys(routes).length) return undefined;

      return {
        ...identity,
        fluxerOrigin: client.publicOrigin,
        fluxerViewer: fluxerViewerFingerprint(identity.guildId, identity.fluxerUserId),
        fluxerRoutes: routes,
      };
    } catch {
      return undefined;
    }
  };
}

/**
 * Records a member revocation inside the current tenant transaction, strips the
 * member from private nominal channel reader lists, and enqueues an idempotent
 * Fluxer kick job.
 */
export async function recordFluxerMemberRemoval(
  c: Pick<PoolClient, "query">,
  organizationId: string,
  memberId: string,
): Promise<{ guildId: string; fluxerUserId: string; jobId: string } | null> {
  // Foundation-only hosts do not install migration 951. A partial install
  // must fail closed so suspension cannot silently leave channel access.
  const { rows: [schema] } = await c.query<{ installed: number }>(
    `SELECT count(to_regclass(name))::int AS installed
       FROM unnest(ARRAY['public.collaboration_fluxer_channels',
                         'public.collaboration_fluxer_identities',
                         'public.collaboration_fluxer_guilds',
                         'public.collaboration_fluxer_sync_jobs']) AS tables(name)`,
  );
  if (schema.installed === 0) return null;
  if (schema.installed !== 4) throw Error("FLUXER_PROVISIONING_SCHEMA_INCOMPLETE");

  await c.query(
    `UPDATE collaboration_fluxer_channels
        SET reader_member_ids = array_remove(reader_member_ids, $2)
      WHERE organization_id = $1 AND $2 = ANY(reader_member_ids)`,
    [organizationId, memberId],
  );

  const identity = (
    await c.query<{ fluxer_user_id: string | null }>(
      `UPDATE collaboration_fluxer_identities
          SET revoked_at = now(), guild_member_synced_at = NULL, updated_at = now()
        WHERE organization_id = $1 AND member_id = $2
        RETURNING fluxer_user_id`,
      [organizationId, memberId],
    )
  ).rows[0];
  if (!identity?.fluxer_user_id) return null;

  const guild = (
    await c.query<{ guild_id: string }>(
      `SELECT guild_id FROM collaboration_fluxer_guilds WHERE organization_id = $1`,
      [organizationId],
    )
  ).rows[0];
  if (!guild?.guild_id) return null;

  const dedupeKey = `remove-member:${memberId}:${identity.fluxer_user_id}`;
  const job = (
    await c.query<{ id: string }>(
      `INSERT INTO collaboration_fluxer_sync_jobs
         (organization_id, kind, dedupe_key, payload, state, next_attempt_at, updated_at)
       VALUES ($1, 'REMOVE_MEMBER', $2, $3::jsonb, 'PENDING', now(), now())
       ON CONFLICT (organization_id, dedupe_key) DO UPDATE
         SET state = 'PENDING',
             payload = EXCLUDED.payload,
             next_attempt_at = now(),
             last_error = NULL,
             updated_at = now()
       RETURNING id`,
      [
        organizationId,
        dedupeKey,
        JSON.stringify({
          memberId,
          guildId: guild.guild_id,
          fluxerUserId: identity.fluxer_user_id,
        }),
      ],
    )
  ).rows[0];

  return {
    guildId: guild.guild_id,
    fluxerUserId: identity.fluxer_user_id,
    jobId: job.id,
  };
}

/**
 * Executes an already-enqueued REMOVE_MEMBER job against Fluxer and marks it
 * SUCCEEDED/FAILED under tenant RLS.
 */
export async function executeFluxerMemberRemoval(
  organizationId: string,
  actorMemberId: string,
  target: { guildId: string; fluxerUserId: string; jobId: string },
  client: FluxerAdminClient,
): Promise<boolean> {
  try {
    await client.kickMember(target.guildId, target.fluxerUserId);
    await withWorkerContext(organizationId, actorMemberId, async (ctx) => {
      await ctx.c.query(
        `UPDATE collaboration_fluxer_sync_jobs
            SET state = 'SUCCEEDED', attempts = attempts + 1, last_error = NULL, updated_at = now()
          WHERE organization_id = $1 AND id = $2`,
        [organizationId, target.jobId],
      );
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "FLUXER_KICK_FAILED";
    await withWorkerContext(organizationId, actorMemberId, async (ctx) => {
      await ctx.c.query(
        `UPDATE collaboration_fluxer_sync_jobs
            SET state = 'FAILED',
                attempts = attempts + 1,
                last_error = $3,
                next_attempt_at = now() + interval '30 seconds',
                updated_at = now()
          WHERE organization_id = $1 AND id = $2`,
        [organizationId, target.jobId, message],
      );
    }).catch(() => {});
    return false;
  }
}
