import { createHash } from "node:crypto";
import type { Ctx, OrgMapModule } from "../../src/runtime.js";
import { withWorkerContext } from "../../src/identity.js";
import type { Room } from "../../../packages/contracts/collaboration.js";
import {
  authorizeFluxerChannels,
  type FluxerChannelBinding,
  type FluxerAccessPort,
} from "./fluxer-access.js";
import { fluxerCatalog, parseFluxerRoutes, readManagedFluxerLinks } from "./fluxer-catalog.js";
import { fluxerLinkId } from "./fluxer-id.js";

export interface FluxerBridge {
  routes: string;
  /** Validated public origin (e.g. https://canais.example.com) when configured. */
  origin?: string;
  channelAdmission?: OrgMapModule;
  canReadLinkedChannel?: (
    viewer: { organizationId: string; memberId: string; accountId: string },
    channelId: string,
  ) => Promise<boolean>;
  identity: (
    organizationId: string,
    accountId: string,
    memberId: string,
  ) =>
    | {
        subject: string;
        port: Pick<FluxerAccessPort, "canReadChannel"> & {
          canReadChannels?: (bindings: readonly FluxerChannelBinding[]) => Promise<boolean[]>;
        } &
          Partial<import("./fluxer-events.js").FluxerMessagePort>;
      }
    | undefined;
}

export function eligibleFluxerMember(ctx: Pick<Ctx, "account" | "member" | "org" | "principal">) {
  return (
    !ctx.principal &&
    ctx.member.member_type === "MEMBER" &&
    ctx.member.account_id === ctx.account.id &&
    ctx.member.organization_id === ctx.org.id &&
    ctx.member.status === "ACTIVE"
  );
}
export function resolveFluxerIdentity(ctx: Ctx, bridge: FluxerBridge) {
  if (!eligibleFluxerMember(ctx)) return;
  try {
    return bridge.identity(ctx.org.id, ctx.account.id, ctx.member.id);
  } catch {
    return;
  }
}

export function prepareFixedFluxerAuthorization(ctx: Ctx, bridge: FluxerBridge) {
  if (!eligibleFluxerMember(ctx)) return;
  const config = parseFluxerRoutes(bridge.routes, ctx.org.id, ctx.member.id);
  if (!config) return;
  const mappedRoomIds = Object.keys(config.channels);
  if (!mappedRoomIds.length || !mappedRoomIds.every((id) => fluxerLinkId.test(id))) return;
  // These are candidates from the server configuration. prepareFluxerCatalog
  // requires every binding to pass the current OrgMap room and audience checks.
  return prepareFluxerCatalog(ctx, mappedRoomIds.map((id) => ({ id, kind: "channel" })), bridge);
}

// Resolve only server-owned mappings under the current RLS tenant. The caller runs
// the returned remote check after committing, outside OrgMap's account locks.
export async function prepareFluxerCatalog(
  ctx: Ctx,
  rooms: Pick<Room, "id" | "kind" | "personal">[],
  bridge: FluxerBridge,
) {
  if (!eligibleFluxerMember(ctx)) return;
  const catalog = fluxerCatalog(
    bridge.routes,
    ctx.org.id,
    ctx.member.id,
    rooms,
  );
  if (!catalog) return;
  const identity = resolveFluxerIdentity(ctx, bridge);
  if (!identity) return;
  const checks: FluxerChannelBinding[] = [];
  for (const [roomId, path] of Object.entries(catalog.fluxerRoutes)) {
    const [, , guildId, channelId] = path.split("/");
    const binding = {
      organizationId: ctx.org.id,
      roomId,
      guildId,
      channelId,
      memberId: ctx.member.id,
      accountId: ctx.account.id,
      subject: identity.subject,
    };
    checks.push(binding);
  }
  // A single embedded client can switch among all of its channels. Deny the entire
  // integration on a mismatch rather than hiding a single link in the outer shell.
  const config = parseFluxerRoutes(bridge.routes, ctx.org.id, ctx.member.id);
  if (!config || checks.length !== Object.keys(config.channels).length) return;
  if (!(await authorizeFluxerChannels(ctx, checks))) return;
  const canReadLinked = bridge.canReadLinkedChannel;
  const viewer = {
    organizationId: ctx.org.id, memberId: ctx.member.id, accountId: ctx.account.id,
  };
  const staticIds = new Set(Object.values(config.channels));
  const managed = canReadLinked
    ? (await readManagedFluxerLinks(ctx, config.guild)).filter((link) =>
        !Object.hasOwn(config.channels, link.id) && !staticIds.has(link.channel_id))
    : [];
  return async () => {
    try {
      // The server already enforced every local binding above. Only a definite
      // denial by Fluxer itself may narrow this list. Fail closed on ambiguity.
      const fluxerRoutes: Record<string, string> = {};
      const batch = identity.port.canReadChannels
        ? await identity.port.canReadChannels(checks)
        : undefined;
      if (identity.port.canReadChannels && (!Array.isArray(batch) || batch.length !== checks.length)) return;
      for (const [index, b] of checks.entries()) {
        const allowed = batch ? batch[index] : await identity.port.canReadChannel(b);
        if (allowed === false) continue;
        if (allowed !== true) return;
        fluxerRoutes[b.roomId] = catalog.fluxerRoutes[b.roomId];
      }
      if (canReadLinked && managed.length) {
        const accepted = new Map<string, string>();
        for (const link of managed) {
          try {
            if (await canReadLinked(viewer, link.channel_id) === true)
              accepted.set(link.id, link.channel_id);
          } catch {
            // An unavailable managed channel must leave legacy routes usable.
          }
        }
        if (accepted.size) {
          // The caller subsequently verifies the browser session. Independently
          // recheck the local link ACLs after the native network read.
          const current = await withWorkerContext(viewer.organizationId, viewer.memberId, (fresh) => {
            if (fresh.account.id !== viewer.accountId ||
                resolveFluxerIdentity(fresh, bridge)?.subject !== identity.subject)
              return Promise.resolve([]);
            return readManagedFluxerLinks(fresh, config.guild);
          });
          for (const link of current) {
            if (accepted.get(link.id) === link.channel_id)
              fluxerRoutes[link.id] = "/channels/" + config.guild + "/" + link.channel_id;
          }
        }
      }
      if (!Object.keys(fluxerRoutes).length) return;
      if (resolveFluxerIdentity(ctx, bridge)?.subject !== checks[0].subject)
        return;
      // For detecting a different locally restored Fluxer login only. This
      // fingerprint is not a credential and cannot authorize any operation.
      const fluxerViewer = fixedFluxerViewer(checks[0].guildId, identity.subject);
      return { fluxerRoutes, fluxerViewer };
    } catch {
      return;
    }
  };
}

function fixedFluxerViewer(guildId: string, subject: string) {
  return createHash("sha256").update(`orgmap-fluxer-v1:${guildId}:${subject}`).digest("hex");
}

export function currentFixedFluxerViewer(ctx: Ctx, bridge: FluxerBridge) {
  const config = parseFluxerRoutes(bridge.routes, ctx.org.id, ctx.member.id);
  const identity = resolveFluxerIdentity(ctx, bridge);
  if (config && identity) return fixedFluxerViewer(config.guild, identity.subject);
}
