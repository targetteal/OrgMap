import type { Ctx } from "../../src/runtime.js";
import { roomPlugin } from "../../../packages/contracts/collaboration.js";

// The rooms policy covers tenant membership, personal rooms and DMs. The
// nominal audience of a private Fluxer channel lives on the channel link.
// Both readers set the transaction-local member under the tenant guard.
export const visibleRoomAudience = `NOT EXISTS (
  SELECT 1 FROM collaboration_fluxer_channels fc
   WHERE fc.organization_id = r.organization_id AND fc.room_id = r.id
     AND fc.is_private
     AND (nullif(current_setting('orgmap.collaboration_member_id', true), '')::uuid
          = ANY(fc.reader_member_ids)) IS NOT TRUE
)`;

type SearchKind = Exclude<keyof typeof roomPlugin, "dm">;

// Scope before ordering or limiting. Personal titles belong only to their
// active membership. Direct conversations have no searchable room title.
async function titles(
  ctx: Ctx,
  kind: SearchKind,
  id: string | null,
  query: string,
  limit: number,
) {
  if (ctx.member.member_type !== "MEMBER") return [];
  await ctx.c.query(
    "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
    [ctx.member.id],
  );
  const { rows } = await ctx.c.query<{
    id: string;
    title: string;
    personal: boolean;
  }>(
    `SELECT r.id, r.title, r.personal_owner_id IS NOT NULL AS personal FROM collaboration_rooms r
     JOIN collaboration_settings s ON s.organization_id=r.organization_id
     WHERE r.organization_id=$1 AND r.kind=$2 AND $3=ANY(s.enabled)
       AND NOT r.archived AND (r.personal_owner_id IS NULL OR r.personal_owner_id=$4)
       AND ${visibleRoomAudience}
       AND ($5::uuid IS NULL OR r.id=$5)
       AND strpos(lower(r.title), lower($6)) > 0
     ORDER BY lower(r.title)=lower($6) DESC, lower(r.title), r.id LIMIT $7`,
    [ctx.org.id, kind, roomPlugin[kind], ctx.member.id, id, query, limit],
  );
  return rows;
}

// Search projections are read-only. Subscriptions still use collaboration-room
// and must never start following a private page via its search result.
function projection(kind: SearchKind, type: string) {
  return {
    async search(ctx: Ctx, query: string, limit: number) {
      if (!query.trim()) return [];
      return (await titles(ctx, kind, null, query.trim(), limit)).map(
        (row) => ({ ...row, type }),
      );
    },
    async authorize(ctx: Ctx, id: string, action: string) {
      return (
        action === "read" && (await titles(ctx, kind, id, "", 1)).length === 1
      );
    },
  };
}

export const roomSearchAdapters = {
  "knowledge-page": {
    ...projection("page", "knowledge-page"),
    async lookup(ctx: Ctx, id: string) {
      const [page] = await titles(ctx, "page", id, "", 1);
      return page ? { id: page.id, title: page.title } : null;
    },
  },
  "workspace-board": projection("board", "workspace-board"),
  "workspace-channel": projection("channel", "workspace-channel"),
};
