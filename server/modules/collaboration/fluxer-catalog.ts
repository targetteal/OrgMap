import { fluxerLinkId, snowflake } from "./fluxer-id.js";
import type { Ctx } from "../../src/runtime.js";
import type { Room } from "../../../packages/contracts/collaboration.js";

export function parseFluxerRoutes(
  raw: string | undefined,
  organizationId: string,
  memberId: string,
) {
  if (!raw) return;
  try {
    const { org, guild, members, channels } = JSON.parse(raw);
    if (
      org !== organizationId ||
      !Array.isArray(members) ||
      !members.includes(memberId) ||
      !snowflake(guild) ||
      !channels ||
      typeof channels !== "object" ||
      Array.isArray(channels)
    )
      return;
    return {
      org: organizationId,
      guild,
      channels: channels as Record<string, unknown>,
    };
  } catch {
    return;
  }
}

// Opt-in development routing. Only map active channels already returned by the tenant catalog.
// Never accept an arbitrary target URL, expose the mapping of another workspace, or route a DM.
export function fluxerCatalog(
  raw: string | undefined,
  organizationId: string,
  memberId: string,
  rooms: Pick<Room, "id" | "kind" | "personal">[],
) {
  const config = parseFluxerRoutes(raw, organizationId, memberId);
  if (!config) return;
  const { guild, channels } = config;
  const routes: Record<string, string> = {};
  const targets = new Set<string>();
  for (const room of rooms) {
    const id = channels[room.id];
    if (room.kind !== "channel" || room.personal || !snowflake(id)) continue;
    if (targets.has(id)) return;
    targets.add(id);
    routes[room.id] = "/channels/" + guild + "/" + id;
  }
  return Object.keys(routes).length ? { fluxerRoutes: routes } : undefined;
}

type ChannelLink = { id: string; channel_id: string };

export async function managedFluxerStorageReady(ctx: Ctx) {
  const migration = await ctx.c.query<{ ready: boolean }>(
    "SELECT to_regclass('public.collaboration_fluxer_channel_links') IS NOT NULL AND " +
    "to_regclass('public.collaboration_fluxer_channel_intents') IS NOT NULL AS ready",
  );
  return migration.rows[0]?.ready === true;
}

export async function readManagedFluxerLinks(ctx: Ctx, guildId: string) {
  if (!(await managedFluxerStorageReady(ctx))) return [];
  await ctx.c.query("SELECT set_config('orgmap.collaboration_member_id',$1,true)", [ctx.member.id]);
  const result = await ctx.c.query<ChannelLink>(
    `SELECT id,channel_id FROM collaboration_fluxer_channel_links
       WHERE organization_id=$1 AND guild_id=$2 ORDER BY id`,
    [ctx.org.id, guildId],
  );
  return result.rows.filter((row) => fluxerLinkId.test(row.id) && snowflake(row.channel_id));
}
