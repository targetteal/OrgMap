import { fluxerLinkId, snowflake } from "./fluxer-id.js";
import { createHash } from "node:crypto";
import type { OrgMapModule, Ctx } from "../../src/runtime.js";
import { fail } from "../../src/core.js";
import { parseFluxerRoutes } from "./fluxer-catalog.js";
import { resolveFluxerIdentity, type FluxerBridge } from "./fluxer-bridge.js";
import {
  authorizeFluxerChannel,
  type FluxerChannelBinding,
} from "./fluxer-access.js";

function eventUUID(source: string[]) {
  const h = createHash("sha256")
    .update(["fluxer", "MESSAGE_CREATE", ...source].join(":"))
    .digest("hex");
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    "8" + h.slice(13, 16),
    "a" + h.slice(17, 20),
    h.slice(20, 32),
  ].join("-");
}
export type FluxerMessageRef = {
  id: string;
  channelId: string;
  author: string;
  mentions: string[];
};
export interface FluxerMessagePort {
  readSourceMessage?(
    binding: FluxerChannelBinding,
    messageId: string,
  ): Promise<{ id: string; channelId: string; text: string } | undefined>;
  // Read using this recipient's upstream session, never a guild-wide admin token.
  readMessages(
    binding: FluxerChannelBinding,
    after?: string,
  ): Promise<FluxerMessageRef[]>;
}

export async function eventSource(
  ctx: Ctx,
  bridge: FluxerBridge,
  roomId: string,
) {
  const config = parseFluxerRoutes(bridge.routes, ctx.org.id, ctx.member.id);
  if (!config) return;
  const { org, guild, channels } = config;
  const channelId = channels[roomId];
  if (
    !snowflake(channelId) ||
    Object.values(channels).filter((id) => id === channelId).length !== 1
  )
    return;
  const identity = resolveFluxerIdentity(ctx, bridge);
  if (!identity?.port.readMessages || !snowflake(identity.subject)) return;
  const binding = {
    organizationId: org,
    roomId,
    channelId,
    guildId: guild,
    subject: identity.subject,
    memberId: ctx.member.id,
    accountId: ctx.account.id,
  };
  if (!(await authorizeFluxerChannel(ctx, binding))) return;
  return { binding, port: identity.port };
}

// Fluxer scans forwards from "after", then returns that slice newest first.
// Without a cursor the API returns the latest window instead.
const pageSize = 50;
const maxResumePages = 3;
export async function readFluxerWindow(
  source: NonNullable<Awaited<ReturnType<typeof eventSource>>>,
  after?: string,
  revalidate?: () => Promise<void>,
  onDenied?: () => Promise<void>,
) {
  const { binding: b, port } = source;
  if (after !== undefined && !snowflake(after)) fail(400, "INVALID_CURSOR");
  if (!port.readMessages) return fail(403, "FORBIDDEN");
  const verify = async () => {
    const decision = await port.canReadChannel(b);
    if (decision === false) await onDenied?.();
    if (decision !== true) fail(403, "FORBIDDEN");
  };
  const unique = new Map<string, FluxerMessageRef>();
  let cursor = after;
  let mayHaveMore = false;
  for (let page = 0; page < maxResumePages; page++) {
    if (page > 0) await revalidate?.();
    await verify();
    const batch = await port.readMessages(b, cursor);
    if (!Array.isArray(batch) || batch.length > pageSize)
      throw Error("FLUXER_INVALID_BATCH");
    let newest = cursor;
    for (const m of batch) {
      if (
        !m ||
        m.channelId !== b.channelId ||
        !snowflake(m.id) ||
        !snowflake(m.author) ||
        !Array.isArray(m.mentions) ||
        !m.mentions.every(snowflake)
      )
        throw Error("FLUXER_INVALID_MESSAGE");
      const prior = unique.get(m.id);
      if (
        prior &&
        (prior.author !== m.author ||
          prior.mentions.includes(b.subject) !== m.mentions.includes(b.subject))
      )
        throw Error("FLUXER_INVALID_MESSAGE");
      if (!cursor || BigInt(m.id) > BigInt(cursor)) unique.set(m.id, m);
      if (!newest || BigInt(m.id) > BigInt(newest)) newest = m.id;
    }
    mayHaveMore = after !== undefined && batch.length === pageSize;
    if (mayHaveMore && newest === cursor) throw Error("FLUXER_STALLED_CURSOR");
    cursor = newest;
    if (!mayHaveMore) break;
  }
  if (unique.size) await verify();
  const events = [...unique.values()]
    .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
    .map((m) => ({
      eventId: eventUUID([b.organizationId, b.guildId, b.channelId, m.id]),
      organizationId: b.organizationId,
      roomId: b.roomId,
      messageId: m.id,
      own: m.author === b.subject,
      mentioned: m.mentions.includes(b.subject),
      href:
        "/channels/" + encodeURIComponent(b.roomId) + "?fluxerMessage=" + m.id,
    }));
  return {
    events,
    nextAfter: cursor ?? null,
    mayHaveMore,
    mode: after === undefined ? "latest" : "resume",
  };
}
export async function pullFluxerEvents(
  source: NonNullable<Awaited<ReturnType<typeof eventSource>>>,
  after?: string,
) {
  return (await readFluxerWindow(source, after)).events;
}

// Both reads resolve a current OrgMap member and server-owned mapping before
// making remote calls. The content route returns only the exact requested item.
export const fluxerEvents =
  (bridge: FluxerBridge): OrgMapModule =>
  async (app, core) => {
    const base = "/api/v1/organizations/:organizationId/collaboration/rooms/:roomId";
    async function sourceAccess(request: import("fastify").FastifyRequest, roomId: string) {
      const read = () => core.tenant(request, false, async (ctx) => {
        const source = await eventSource(ctx, bridge, roomId);
        if (!source) fail(403, "FORBIDDEN");
        return source;
      });
      const first = await read();
      const currentAccess = async () => {
        const current = await read();
        if (
          current.meta.authorizationRevision !== first.meta.authorizationRevision ||
          JSON.stringify(current.data.binding) !== JSON.stringify(first.data.binding)
        ) fail(403, "FORBIDDEN");
        return current.meta;
      };
      return { source: first.data, currentAccess };
    }

    app.get(base + "/fluxer-events", async (request) => {
      const { roomId } = request.params as { roomId: string };
      const { after } = request.query as { after?: string };
      const { source, currentAccess } = await sourceAccess(request, roomId);
      const data = await readFluxerWindow(source, after, async () => {
        await currentAccess();
      });
      return { meta: await currentAccess(), data };
    });

    app.get(base + "/fluxer-source/:messageId", async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const { roomId, messageId } = request.params as { roomId: string; messageId: string };
      if (!fluxerLinkId.test(roomId) || !snowflake(messageId)) fail(400, "INVALID_REQUEST");
      const { source, currentAccess } = await sourceAccess(request, roomId);
      const { binding, port } = source;
      let item;
      try {
        // The bound reader sends the exact message GET with this member's
        // credential. Fluxer applies its current channel ACL to that GET.
        item = await port.readSourceMessage?.(binding, messageId);
      } catch {
        return fail(503, "FLUXER_SOURCE_UNAVAILABLE");
      }
      if (!item || item.id !== messageId || item.channelId !== binding.channelId)
        return fail(404, "RESOURCE_NOT_FOUND");
      return {
        meta: await currentAccess(),
        data: {
          text: item.text,
          href: "/channels/" + encodeURIComponent(roomId) + "?fluxerMessage=" + messageId,
        },
      };
    });
  };


export function createDeliberationSourcePort(bridge?: FluxerBridge) {
  if (!bridge) return undefined;
  return async (ctx: Ctx, roomId: string, messageId?: string): Promise<boolean> => {
    const source = await eventSource(ctx, bridge, roomId);
    if (!source) return false;
    try {
      if (!messageId) return (await source.port.canReadChannel(source.binding)) === true;
      const item = await source.port.readSourceMessage?.(source.binding, messageId);
      return item?.id === messageId && item.channelId === source.binding.channelId;
    } catch {
      if (messageId) fail(503, "FLUXER_SOURCE_UNAVAILABLE");
      return false;
    }
  };
}
