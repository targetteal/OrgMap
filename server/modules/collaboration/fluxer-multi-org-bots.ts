import type { FastifyInstance } from "fastify";
import { body, digest, fail, id } from "../../src/core.js";
import { pool } from "../../src/db.js";
import { withWorkerContext } from "../../src/identity.js";
import type { ModuleRuntime } from "../../src/runtime.js";
import type { FluxerAdminClient } from "./fluxer-admin-client.js";
import { ensureChannelWebhook, readChannelWebhook } from "./fluxer-channel-webhooks.js";

const BOT_BEARER = /^Bearer ombot_([a-f0-9-]{36})\.([0-9a-f]{64})$/;

type ResolvedBot = {
  botId: string;
  organizationId: string;
  roomId: string;
  memberId: string;
  label: string;
};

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

      const target = { roomId: bot.roomId, guildId: chan.fluxer_guild_id, channelId: chan.fluxer_channel_id };
      return { target, webhook: await readChannelWebhook(ctx, target) };
    });

    const ensure = (deletedWebhook?: string) => withWorkerContext(bot.organizationId, bot.memberId,
      ctx => ensureChannelWebhook(ctx, client, binding.target, deletedWebhook));
    let target = binding.webhook ?? await ensure();
    let delivered;
    try {
      delivered = await client.executeWebhook(target.id, target.token, {
        content,
        username: bot.label,
      });
    } catch (error) {
      // If the upstream webhook was deleted manually in Fluxer (404), recreate once.
      if (error instanceof Error && error.message.startsWith("FLUXER_EXECUTE_WEBHOOK_FAILED:404:")) {
        target = await ensure(target.id);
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
