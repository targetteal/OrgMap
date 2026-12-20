import type { Ctx } from "../../src/runtime.js";
import type { ResourceAccessPort } from "../platform/ports.js";

export type DeliberationUnitPort = (ctx: Ctx, id: string, includeChildren: boolean) =>
  Promise<{ name: string; members: string[] } | null>;

/** With messageId, resolve that exact message using the caller's channel authority. */
export type DeliberationSourcePort = (ctx: Ctx, roomId: string, messageId?: string) => Promise<boolean>;

export type ChannelCardResult = {
  ballots: number;
  eligible: number;
  metric: "count" | "points" | "average";
  options: { label: string; value: number }[];
  tied: boolean;
};
export type DeliberationChannelCard = {
  title: string;
  deliberationId: string;
  roundId: string;
  state?: { kind: "closed"; result: ChannelCardResult } | { kind: "cancelled" };
};

export interface DeliberationChannelPort {
  resolve(ctx: Ctx, roomId: string): Promise<{
    channelId: string;
    name: string;
    publish(card: DeliberationChannelCard): Promise<string>;
    edit(messageId: string, card: DeliberationChannelCard): Promise<void>;
  } | null>;
}

const likeEscape = (value: string) =>
  value.replace(/[\\%_]/g, (char) => "\\" + char);

/**
 * Platform registry adapter for notifications, search and generic resource checks.
 * The plugin has its own settings gate, so every entry sets the deliberation member GUC
 * before reading through RLS.
 */
export function createDeliberationResourceAdapter(): ResourceAccessPort {
  async function withMember<T>(ctx: Ctx, read: () => Promise<T>) {
    const { rows: [row] } = await ctx.c.query<{ previous: string | null }>(
      "SELECT current_setting('orgmap.deliberation_member_id',true) AS previous",
    );
    await ctx.c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [ctx.member.id]);
    const value = await read();
    await ctx.c.query("SELECT set_config('orgmap.deliberation_member_id',$1,true)", [row.previous ?? ""]);
    return value;
  }

  async function lookup(ctx: Ctx, resourceId: string) {
    const row = await withMember(ctx, async () => (
      await ctx.c.query(
        `SELECT d.id,d.title
           FROM deliberations d
           JOIN deliberation_settings s ON s.organization_id=d.organization_id AND s.enabled
          WHERE d.organization_id=$1 AND d.id=$2 AND d.published_at IS NOT NULL`,
        [ctx.org.id, resourceId],
      )
    ).rows[0]);
    return row
      ? { id: row.id, title: row.title, destination: "/deliberations/" + row.id }
      : null;
  }

  return {
    authorize: async (ctx, resourceId, action) =>
      ["read", "follow", "comment"].includes(action) && !!(await lookup(ctx, resourceId)),
    lookup,
    notificationEligible: async (ctx, resourceId) =>
      !!(await lookup(ctx, resourceId)),
    search: (ctx, query, limit) => withMember(ctx, async () => {
      const { rows } = await ctx.c.query(
        `SELECT d.id,d.title,d.description
           FROM deliberations d
           JOIN deliberation_settings s ON s.organization_id=d.organization_id AND s.enabled
          WHERE d.organization_id=$1 AND d.published_at IS NOT NULL
            AND (d.title ILIKE $2 ESCAPE '\\' OR d.description ILIKE $2 ESCAPE '\\')
          ORDER BY d.created_at DESC,d.id DESC
          LIMIT $3`,
        [ctx.org.id, "%" + likeEscape(query) + "%", Math.max(1, Math.min(limit, 50))],
      );
      return rows.map((row: any) => ({
        type: "deliberation",
        id: row.id,
        title: row.title,
        description: row.description?.slice(0, 500),
      }));
    }),
  };
}
