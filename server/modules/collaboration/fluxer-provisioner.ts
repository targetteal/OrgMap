import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { Ctx } from "../../src/runtime.js";
import { withWorkerContext } from "../../src/identity.js";
import { eligibleFluxerMember } from "./fluxer-bridge.js";
import {
  sanitizeFluxerUsername,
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

// Per-organization lock to prevent duplicate Fluxer guilds under concurrent requests.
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
      const guildRow = (
        await ctx.c.query<{ guild_id: string; default_channel_id: string | null; status: string }>(
          `SELECT guild_id, default_channel_id, status
             FROM collaboration_fluxer_guilds
            WHERE organization_id = $1`,
          [organizationId],
        )
      ).rows[0];
      if (!guildRow || guildRow.status !== "ACTIVE" || !guildRow.default_channel_id) {
        return null;
      }
      const chanRow = (
        await ctx.c.query<{ room_id: string; fluxer_channel_id: string }>(
          `SELECT room_id, fluxer_channel_id
             FROM collaboration_fluxer_channels
            WHERE organization_id = $1 AND fluxer_guild_id = $2
            ORDER BY is_default DESC, created_at ASC
            LIMIT 1`,
          [organizationId, guildRow.guild_id],
        )
      ).rows[0];
      if (!chanRow) return null;
      return {
        guildId: guildRow.guild_id,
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
 * Ensures the active OrgMap member has a per-(org, member) Fluxer identity bound
 * to their deterministic OIDC subject and is a member of the organization's guild.
 */
export async function prepareMultiOrgFluxerCatalog(
  ctx: Ctx,
  client: FluxerAdminClient,
): Promise<(() => Promise<MultiOrgFluxerState | undefined>) | undefined> {
  if (!eligibleFluxerMember(ctx)) return undefined;
  const organizationId = ctx.org.id;
  const organizationName = ctx.org.name;
  const memberId = ctx.member.id;
  const accountId = ctx.account.id;
  const displayName = ctx.account.display_name || "Pessoa OrgMap";
  const oidcSubject = fluxerOidcSubject(organizationId, memberId);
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
    try {
      const guild = await ensureOrganizationGuild(
        organizationId,
        memberId,
        organizationName,
        client,
      );

      const identity = await serialized(`member:${organizationId}:${memberId}`, async () => {
        const stored = await withWorkerContext(organizationId, memberId, async (wctx) => {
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
          await client.forceAddMember(guild.guildId, fluxerUserId);
        }
        await client.syncMemberAccess?.({
          guildId: guild.guildId,
          fluxerUserId,
          displayName,
          canManageChannels,
        });

        await withWorkerContext(organizationId, memberId, async (wctx) => {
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

        return { fluxerUserId };
      });

      const routes = await withWorkerContext(organizationId, memberId, async (wctx) => {
        if (!eligibleFluxerMember(wctx)) return null;
        await wctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [memberId]);
        const rows = (
          await wctx.c.query<{ room_id: string; fluxer_guild_id: string; fluxer_channel_id: string }>(
            `SELECT c.room_id, c.fluxer_guild_id, c.fluxer_channel_id
               FROM collaboration_fluxer_channels c
               JOIN collaboration_rooms r
                 ON r.organization_id = c.organization_id AND r.id = c.room_id AND NOT r.archived
              WHERE c.organization_id = $1 AND c.fluxer_guild_id = $2
              ORDER BY c.is_default DESC, c.created_at ASC`,
            [organizationId, guild.guildId],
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
        guildId: guild.guildId,
        fluxerUserId: identity.fluxerUserId,
        oidcSubject,
        fluxerOrigin: client.publicOrigin,
        fluxerViewer: fluxerViewerFingerprint(guild.guildId, identity.fluxerUserId),
        fluxerRoutes: routes,
      };
    } catch {
      return undefined;
    }
  };
}

/**
 * Records a member revocation inside the current tenant transaction and enqueues
 * an idempotent Fluxer kick job. Returns data needed for immediate async execution
 * after the caller's transaction commits.
 */
export async function recordFluxerMemberRemoval(
  c: Pick<PoolClient, "query">,
  organizationId: string,
  memberId: string,
): Promise<{ guildId: string; fluxerUserId: string; jobId: string } | null> {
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
