import type { FastifyInstance } from "fastify";
import { body, digest, fail, id } from "../../src/core.js";
import { pool } from "../../src/db.js";
import { withWorkerContext } from "../../src/identity.js";
import type { ModuleRuntime } from "../../src/runtime.js";
import type { FluxerAdminClient } from "./fluxer-admin-client.js";

const BOT_BEARER = /^Bearer ombot_([a-f0-9-]{36})\.([0-9a-f]{64})$/;

type ResolvedBot = {
  botId: string;
  organizationId: string;
  roomId: string;
  memberId: string;
  label: string;
};

const webhookLocks = new Map<string, Promise<unknown>>();
async function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = webhookLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  webhookLocks.set(key, chained);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (webhookLocks.get(key) === chained) {
      webhookLocks.delete(key);
    }
  }
}

/**
 * Multi-organization bot message delivery to Fluxer channels.
 * Authenticates solely with the channel-scoped `ombot_<id>.<secret>` token
 * issued via FluxerBots (never accepts browser cookies or ambient org access).
 */
export function registerMultiOrgFluxerBots(
  app: FastifyInstance,
  core: ModuleRuntime,
  client: FluxerAdminClient,
) {
  const path = "/api/v1/bots/fluxer-messages";

  core.registerFederatedCallback({
    path,
    method: "POST",
    async verify(request) {
      if (request.headers.cookie) return fail(401, "UNAUTHENTICATED");
      const match = BOT_BEARER.exec(request.headers.authorization ?? "");
      if (!match) return fail(401, "UNAUTHENTICATED");
      const botId = id(match[1]).toLowerCase();
      const secretHash = digest(match[2]);
      const row = (
        await pool.query<{
          organization_id: string;
          room_id: string;
          member_id: string;
          label: string;
        }>("SELECT organization_id, room_id, member_id, label FROM orgmap_resolve_fluxer_bot($1, $2)", [
          botId,
          secretHash,
        ])
      ).rows[0];
      if (!row) return fail(401, "UNAUTHENTICATED");
      return {
        verified: true,
        bot: {
          botId,
          organizationId: row.organization_id,
          roomId: row.room_id,
          memberId: row.member_id,
          label: row.label,
        } satisfies ResolvedBot,
      };
    },
  });

  app.post(path, { bodyLimit: 16_384 }, async (request, reply) => {
    const proof = core.federatedCallbackProof(request) as { bot?: ResolvedBot };
    const bot = proof.bot;
    if (!bot) return fail(401, "UNAUTHENTICATED");

    const input = body(request, ["content"]);
    if (
      typeof input.content !== "string" ||
      !input.content.trim() ||
      input.content.length > 2000 ||
      input.content.includes("\0")
    ) {
      return fail(400, "INVALID_REQUEST");
    }
    const content = input.content.trim();

    // Verify channel binding, private audience, and active webhook under tenant RLS.
    const binding = await withWorkerContext(bot.organizationId, bot.memberId, async (ctx) => {
      await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [bot.memberId]);
      const chan = (
        await ctx.c.query<{
          fluxer_guild_id: string;
          fluxer_channel_id: string;
          is_private: boolean;
          reader_member_ids: string[];
        }>(
          `SELECT c.fluxer_guild_id, c.fluxer_channel_id, c.is_private, c.reader_member_ids
             FROM collaboration_fluxer_channels c
             JOIN collaboration_rooms r
               ON r.organization_id = c.organization_id AND r.id = c.room_id AND NOT r.archived
             JOIN collaboration_fluxer_guilds g
               ON g.organization_id = c.organization_id AND g.guild_id = c.fluxer_guild_id AND g.status = 'ACTIVE'
            WHERE c.organization_id = $1 AND c.room_id = $2`,
          [bot.organizationId, bot.roomId],
        )
      ).rows[0];
      if (!chan) return fail(404, "RESOURCE_NOT_FOUND");
      if (chan.is_private && !chan.reader_member_ids.includes(bot.memberId)) {
        return fail(403, "ACTION_DENIED");
      }

      const webhook = (
        await ctx.c.query<{
          fluxer_webhook_id: string;
          fluxer_webhook_token: string;
          fluxer_channel_id: string;
        }>(
          `SELECT fluxer_webhook_id, fluxer_webhook_token, fluxer_channel_id
             FROM collaboration_fluxer_webhooks
            WHERE organization_id = $1 AND room_id = $2 AND revoked_at IS NULL`,
          [bot.organizationId, bot.roomId],
        )
      ).rows[0];

      return {
        guildId: chan.fluxer_guild_id,
        channelId: chan.fluxer_channel_id,
        webhook:
          webhook && webhook.fluxer_channel_id === chan.fluxer_channel_id
            ? { id: webhook.fluxer_webhook_id, token: webhook.fluxer_webhook_token }
            : null,
      };
    });

    async function ensureChannelWebhook(forceRecreate = false): Promise<{ id: string; token: string }> {
      return serialized(`webhook:${bot!.organizationId}:${bot!.roomId}`, async () => {
        if (!forceRecreate) {
          const existing = await withWorkerContext(bot!.organizationId, bot!.memberId, async (ctx) => {
            const row = (
              await ctx.c.query<{ fluxer_webhook_id: string; fluxer_webhook_token: string }>(
                `SELECT fluxer_webhook_id, fluxer_webhook_token
                   FROM collaboration_fluxer_webhooks
                  WHERE organization_id = $1 AND room_id = $2 AND fluxer_channel_id = $3 AND revoked_at IS NULL`,
                [bot!.organizationId, bot!.roomId, binding.channelId],
              )
            ).rows[0];
            return row ? { id: row.fluxer_webhook_id, token: row.fluxer_webhook_token } : null;
          });
          if (existing) return existing;
        }

        const created = await client.createChannelWebhook(binding.channelId, "OrgMap Bot");
        if (created.guildId !== binding.guildId || created.channelId !== binding.channelId) {
          return fail(502, "FLUXER_WEBHOOK_MISMATCH");
        }
        await withWorkerContext(bot!.organizationId, bot!.memberId, async (ctx) => {
          await ctx.c.query(
            `INSERT INTO collaboration_fluxer_webhooks
               (organization_id, room_id, fluxer_guild_id, fluxer_channel_id, fluxer_webhook_id, fluxer_webhook_token, label, revoked_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, now())
             ON CONFLICT (organization_id, room_id) DO UPDATE
               SET fluxer_guild_id = EXCLUDED.fluxer_guild_id,
                   fluxer_channel_id = EXCLUDED.fluxer_channel_id,
                   fluxer_webhook_id = EXCLUDED.fluxer_webhook_id,
                   fluxer_webhook_token = EXCLUDED.fluxer_webhook_token,
                   label = EXCLUDED.label,
                   revoked_at = NULL,
                   updated_at = now()`,
            [
              bot!.organizationId,
              bot!.roomId,
              binding.guildId,
              binding.channelId,
              created.id,
              created.token,
              created.name,
            ],
          );
        });
        return { id: created.id, token: created.token };
      });
    }

    let target = binding.webhook ?? (await ensureChannelWebhook(false));
    let delivered;
    try {
      delivered = await client.executeWebhook(target.id, target.token, {
        content,
        username: bot.label,
      });
    } catch (error) {
      // If the upstream webhook was deleted manually in Fluxer (404), recreate once.
      if (error instanceof Error && error.message.startsWith("FLUXER_EXECUTE_WEBHOOK_FAILED:404:")) {
        target = await ensureChannelWebhook(true);
        delivered = await client.executeWebhook(target.id, target.token, {
          content,
          username: bot.label,
        });
      } else {
        throw fail(502, "FLUXER_DELIVERY_FAILED");
      }
    }

    return reply.code(201).send({
      data: {
        messageId: delivered.id,
        channelId: delivered.channelId,
        webhookId: delivered.webhookId,
        authorBot: delivered.authorBot,
      },
      meta: { requestId: request.id },
    });
  });
}
