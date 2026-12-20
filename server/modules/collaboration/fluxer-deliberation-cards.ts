import type { DeliberationChannelPort } from "../deliberation/ports.js";
import type { FluxerBridge } from "./fluxer-bridge.js";
import { eventSource } from "./fluxer-events.js";

const voteAction: Record<string, string> = {
  "pt-BR": "Votar no OrgMap",
  "en-US": "Vote in OrgMap",
  "es-ES": "Votar en OrgMap",
  "fr-FR": "Voter dans OrgMap",
  "de-DE": "In OrgMap abstimmen",
  "it-IT": "Vota su OrgMap",
  "ja-JP": "OrgMap で投票",
  "nl-NL": "Stemmen in OrgMap",
};

export type FluxerDeliberationCardsConfig = {
  apiOrigin: string;
  publicOrigin: string;
  channels: {
    organizationId: string;
    roomId: string;
    guildId: string;
    channelId: string;
    webhookId: string;
    webhookToken: string;
  }[];
};

function origin(value: string, allowedLocalHosts: string[]) {
  const url = new URL(value);
  if (url.origin !== value ||
      (url.protocol !== "https:" &&
       !(url.protocol === "http:" && allowedLocalHosts.includes(url.hostname))))
    throw Error("FLUXER_CARD_ORIGIN_INVALID");
  return url;
}

export function createFluxerDeliberationCards(
  config?: FluxerDeliberationCardsConfig,
  localBridge?: FluxerBridge,
  transport = fetch,
): DeliberationChannelPort | undefined {
  if (!config) return;
  const api = origin(config.apiOrigin, ["localhost", "127.0.0.1", "[::1]"]);
  const shell = origin(config.publicOrigin, [
    "localhost", "127.0.0.1", "[::1]", "orgmap.localhost", "qa.orgmap.localhost", "core.orgmap.localhost",
  ]);
  const configured = new Map(config.channels.map(channel => [
    channel.organizationId + ":" + channel.roomId, channel,
  ]));
  if (configured.size !== config.channels.length) throw Error("FLUXER_CARD_CHANNEL_DUPLICATED");

  return {
    async resolve(ctx, roomId) {
      const grant = configured.get(ctx.org.id + ":" + roomId);
      if (!grant || ctx.principal || ctx.member.member_type !== "MEMBER" || ctx.member.status !== "ACTIVE")
        return null;
      await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
      const room = (await ctx.c.query<{ name: string }>(
        `SELECT r.title AS name FROM collaboration_rooms r
         JOIN collaboration_settings s ON s.organization_id=r.organization_id AND 'chat'=ANY(s.enabled)
         WHERE r.organization_id=$1 AND r.id=$2 AND r.kind='channel'
           AND NOT r.archived AND r.personal_owner_id IS NULL`,
        [ctx.org.id, roomId],
      )).rows[0];
      if (!room) return null;

      if (localBridge) {
        const source = await eventSource(ctx, localBridge, roomId);
        if (!source || source.binding.guildId !== grant.guildId || source.binding.channelId !== grant.channelId ||
            !(await source.port.canReadChannel(source.binding))) return null;
      } else {
        const matched = await ctx.c.query(
          `SELECT 1 FROM collaboration_fluxer_channels c
           JOIN collaboration_fluxer_guilds g
             ON g.organization_id=c.organization_id AND g.guild_id=c.fluxer_guild_id AND g.status='ACTIVE'
           WHERE c.organization_id=$1 AND c.room_id=$2 AND c.fluxer_guild_id=$3 AND c.fluxer_channel_id=$4
             AND (NOT c.is_private OR $5=ANY(c.reader_member_ids))`,
          [ctx.org.id, roomId, grant.guildId, grant.channelId, ctx.member.id],
        );
        if (!matched.rowCount) return null;
      }

      return {
        channelId: grant.channelId,
        name: room.name,
        async publish(card) {
          const endpoint = new URL("/api/v1/webhooks/" + grant.webhookId + "/" + grant.webhookToken, api);
          const bound = await transport(endpoint, { redirect: "error", signal: AbortSignal.timeout(4000) });
          if (!bound.ok) throw Error("FLUXER_CARD_WEBHOOK_UNAVAILABLE");
          const hook = await bound.json();
          if (hook.id !== grant.webhookId || hook.guild_id !== grant.guildId || hook.channel_id !== grant.channelId)
            throw Error("FLUXER_CARD_WEBHOOK_MISMATCH");
          const destination = new URL("/deliberations/" + card.deliberationId, shell);
          destination.searchParams.set("organizationId", grant.organizationId);
          endpoint.searchParams.set("wait", "true");
          const response = await transport(endpoint, {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(5000),
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              embeds: [{
                title: card.title, url: destination.href, color: 0x0b6e75,
                description: voteAction[ctx.org.locale] ?? voteAction["en-US"],
                footer: { text: "OrgMap" },
              }],
              nonce: card.roundId.replaceAll("-", ""),
              allowed_mentions: { parse: [] },
            }),
          });
          if (!response.ok) throw Error("FLUXER_CARD_DELIVERY_FAILED");
          const message = await response.json();
          if (typeof message.id !== "string" || !/^[1-9][0-9]{15,19}$/.test(message.id) ||
              message.channel_id !== grant.channelId || message.webhook_id !== grant.webhookId ||
              message.embeds?.[0]?.url !== destination.href) throw Error("FLUXER_CARD_RECEIPT_MISMATCH");
          return message.id;
        },
      };
    },
  };
}
