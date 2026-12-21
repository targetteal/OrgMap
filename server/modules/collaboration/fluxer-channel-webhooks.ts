import type { Ctx } from "../../src/runtime.js";
import type { FluxerAdminClient } from "./fluxer-admin-client.js";

export type FluxerChannelBinding = { roomId: string; guildId: string; channelId: string };

export async function readChannelWebhook(ctx: Ctx, binding: FluxerChannelBinding) {
  return (await ctx.c.query<{ id: string; token: string }>(
    `SELECT fluxer_webhook_id AS id,fluxer_webhook_token AS token
       FROM collaboration_fluxer_webhooks
      WHERE organization_id=$1 AND room_id=$2 AND fluxer_guild_id=$3 AND fluxer_channel_id=$4 AND revoked_at IS NULL`,
    [ctx.org.id, binding.roomId, binding.guildId, binding.channelId],
  )).rows[0];
}

export async function ensureChannelWebhook(
  ctx: Ctx, client: FluxerAdminClient, binding: FluxerChannelBinding, deletedWebhook?: string,
) {
  // Serialize across dispatcher processes and the existing channel-bot endpoint.
  await ctx.c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
    ["fluxer-webhook:" + ctx.org.id + ":" + binding.roomId]);
  const saved = await readChannelWebhook(ctx, binding);
  if (saved && saved.id !== deletedWebhook) return saved;

  const label = "OrgMap Bot";
  // Recover an externally created webhook if the preceding DB write never committed.
  const recovered = await client.findServiceChannelWebhook(binding.channelId, label);
  const hook = recovered && recovered.id !== deletedWebhook
    ? recovered : await client.createChannelWebhook(binding.channelId, label);
  if (hook.guildId !== binding.guildId || hook.channelId !== binding.channelId) {
    throw Error("FLUXER_WEBHOOK_MISMATCH");
  }
  await ctx.c.query(
    `INSERT INTO collaboration_fluxer_webhooks
       (organization_id,room_id,fluxer_guild_id,fluxer_channel_id,fluxer_webhook_id,fluxer_webhook_token,label)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (organization_id,room_id) DO UPDATE
       SET fluxer_guild_id=EXCLUDED.fluxer_guild_id,fluxer_channel_id=EXCLUDED.fluxer_channel_id,
           fluxer_webhook_id=EXCLUDED.fluxer_webhook_id,fluxer_webhook_token=EXCLUDED.fluxer_webhook_token,
           label=EXCLUDED.label,revoked_at=NULL,updated_at=clock_timestamp()`,
    [ctx.org.id, binding.roomId, binding.guildId, binding.channelId, hook.id, hook.token, hook.name],
  );
  return { id: hook.id, token: hook.token };
}
