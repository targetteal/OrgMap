import type { DeliberationChannelCard, DeliberationChannelPort } from "../deliberation/ports.js";
import type { FluxerBridge } from "./fluxer-bridge.js";
import { eventSource } from "./fluxer-events.js";

const cardCopy = {
  "pt-BR": ["Votar no OrgMap", "Votação encerrada", "Votação cancelada", "Participação", "Sem votos", "Empate entre as primeiras opções", "Votos", "Pontos", "Nota média", "Ver resultado no OrgMap"],
  "en-US": ["Vote in OrgMap", "Voting closed", "Voting cancelled", "Participation", "No votes", "Tie among the leading options", "Votes", "Points", "Average score", "See results in OrgMap"],
  "es-ES": ["Votar en OrgMap", "Votación cerrada", "Votación cancelada", "Participación", "Sin votos", "Empate entre las opciones más votadas", "Votos", "Puntos", "Nota media", "Ver resultado en OrgMap"],
  "fr-FR": ["Voter dans OrgMap", "Vote clôturé", "Vote annulé", "Participation", "Aucun vote", "Égalité entre les options en tête", "Votes", "Points", "Note moyenne", "Voir le résultat dans OrgMap"],
  "de-DE": ["In OrgMap abstimmen", "Abstimmung geschlossen", "Abstimmung abgesagt", "Beteiligung", "Keine Stimmen", "Gleichstand an der Spitze", "Stimmen", "Punkte", "Durchschnitt", "Ergebnis in OrgMap ansehen"],
  "it-IT": ["Vota su OrgMap", "Votazione chiusa", "Votazione annullata", "Partecipazione", "Nessun voto", "Parità tra le opzioni in testa", "Voti", "Punti", "Media", "Vedi il risultato su OrgMap"],
  "ja-JP": ["OrgMap で投票", "投票終了", "投票中止", "投票参加", "投票なし", "首位の選択肢は同点", "票数", "ポイント", "平均点", "OrgMap で結果を見る"],
  "nl-NL": ["Stemmen in OrgMap", "Stemming gesloten", "Stemming geannuleerd", "Deelname", "Geen stemmen", "Gelijke stand voor de koplopers", "Stemmen", "Punten", "Gemiddelde score", "Resultaat bekijken in OrgMap"],
} as const;

type FluxerCardEmbed = {
  title: string;
  url: string;
  color: number;
  description: string;
  footer: { text: string };
  fields?: { name: string; value: string; inline: boolean }[];
};

function embedForCard(card: DeliberationChannelCard, url: string, locale: string): FluxerCardEmbed {
  const language = Object.hasOwn(cardCopy, locale) ? locale as keyof typeof cardCopy : "en-US";
  const [vote, closed, cancelled, participation, empty, tie, votes, points, average, details] = cardCopy[language];
  const embed = { title: card.title, url, color: 0x0b6e75, footer: { text: "OrgMap" } };
  if (!card.state) return { ...embed, description: vote };
  if (card.state.kind === "cancelled") return { ...embed, description: cancelled };
  const { result } = card.state;
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 4 });
  const description = [
    closed,
    participation + ": " + number.format(result.ballots) + "/" + number.format(result.eligible),
    result.ballots === 0 ? empty : result.tied ? tie : undefined,
  ].filter(Boolean).join("\n");
  const metric = result.metric === "average" ? average : result.metric === "points" ? points : votes;
  const lines = result.options.map(({ label, value }) => {
    const plainLabel = [...label].slice(0, 96).join("").replace(/\s+/g, " ").replace(/[\\*_`~|<>\[\]()]/g, "\\$&");
    return plainLabel + " · **" + number.format(value) + "**";
  });
  return {
    ...embed, description, footer: { text: details },
    ...(lines.length ? { fields: [{ name: metric, value: lines.join("\n"), inline: false }] } : {}),
  };
}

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

type FluxerCardReceipt = {
  id?: string;
  channel_id?: string;
  webhook_id?: string;
  embeds?: { url?: string; description?: string; fields?: { value?: string }[] }[];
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

      const deliver = async (card: DeliberationChannelCard, messageId?: string) => {
        const endpoint = new URL("/api/v1/webhooks/" + grant.webhookId + "/" + grant.webhookToken, api);
        const bound = await transport(endpoint, { redirect: "error", signal: AbortSignal.timeout(4000) });
        if (!bound.ok) throw Error("FLUXER_CARD_WEBHOOK_UNAVAILABLE");
        const hook = await bound.json();
        if (hook.id !== grant.webhookId || hook.guild_id !== grant.guildId || hook.channel_id !== grant.channelId)
          throw Error("FLUXER_CARD_WEBHOOK_MISMATCH");
        const destination = new URL("/deliberations/" + card.deliberationId, shell);
        destination.searchParams.set("organizationId", grant.organizationId);
        const matchesReceipt = (message: FluxerCardReceipt): message is FluxerCardReceipt & { id: string } => {
          return typeof message.id === "string" && /^[1-9][0-9]{15,19}$/.test(message.id) &&
            message.channel_id === grant.channelId && message.webhook_id === grant.webhookId &&
            message.embeds?.[0]?.url === destination.href;
        };
        if (messageId) {
          if (!/^[1-9][0-9]{15,19}$/.test(messageId)) throw Error("FLUXER_CARD_RECEIPT_MISMATCH");
          endpoint.pathname += "/messages/" + messageId;
          const before = await transport(endpoint, { redirect: "error", signal: AbortSignal.timeout(4000) });
          if (!before.ok) throw Error("FLUXER_CARD_MESSAGE_UNAVAILABLE");
          const message = await before.json() as FluxerCardReceipt;
          if (!matchesReceipt(message) || message.id !== messageId) throw Error("FLUXER_CARD_RECEIPT_MISMATCH");
        } else {
          endpoint.searchParams.set("wait", "true");
        }
        const embed = embedForCard(card, destination.href, ctx.org.locale);
        const response = await transport(endpoint, {
          method: messageId ? "PATCH" : "POST",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            embeds: [embed],
            ...(messageId ? {} : { nonce: card.roundId.replaceAll("-", "") }),
            allowed_mentions: { parse: [] },
          }),
        });
        if (!response.ok) throw Error("FLUXER_CARD_DELIVERY_FAILED");
        const message = await response.json() as FluxerCardReceipt;
        if (!matchesReceipt(message) ||
            (messageId && (message.id !== messageId || message.embeds?.[0]?.description !== embed.description ||
              embed.fields?.some((field, index) => message.embeds?.[0]?.fields?.[index]?.value !== field.value))))
          throw Error("FLUXER_CARD_RECEIPT_MISMATCH");
        return message.id;
      };

      return {
        channelId: grant.channelId,
        name: room.name,
        publish: card => deliver(card),
        async edit(messageId, card) { await deliver(card, messageId); },
      };
    },
  };
}
