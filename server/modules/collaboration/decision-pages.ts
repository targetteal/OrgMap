import type { Ctx } from "../../src/runtime.js";
import { visibleRoomAudience } from "./room-search.js";

/** Resolves shared pages at read time. Personal notes never become decision
 * sources, even for an author who can read them in their personal space. */
export async function decisionPages(
  ctx: Ctx,
  filter: { id: string; lock?: boolean } | { query: string },
) {
  if (ctx.member.member_type !== "MEMBER" || ctx.member.status !== "ACTIVE")
    return [];
  await ctx.c.query(
    "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
    [ctx.member.id],
  );
  const { rows } = await ctx.c.query<{ id: string; title: string; revision: string }>(
    `SELECT r.id,r.title,r.xmin::text AS revision FROM collaboration_rooms r
       JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE r.organization_id=$1 AND r.kind='page' AND 'pages'=ANY(s.enabled)
        AND r.personal_owner_id IS NULL AND NOT r.archived AND ${visibleRoomAudience}
        AND ($2::uuid IS NULL OR r.id=$2)
        AND strpos(lower(r.title),lower($3::text))>0
      ORDER BY r.title,r.id LIMIT 25 ${"id" in filter && filter.lock ? "FOR SHARE OF r" : ""}`,
    [
      ctx.org.id,
      "id" in filter ? filter.id : null,
      "query" in filter ? filter.query : "",
    ],
  );
  return rows;
}
