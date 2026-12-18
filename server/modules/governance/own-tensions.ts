import type { Ctx } from "../../src/runtime.js";
/** Private input for the local assistant, never another member's tensions. */
export async function ownOpenTensions(ctx: Ctx) {
  return (
    await ctx.c.query<{
      id: string;
      title: string;
      description: string;
      circleId: string;
    }>(
      "SELECT id,title,description,circle_id AS \"circleId\" FROM gov_tensions WHERE organization_id=$1 AND author_id=$2 AND state='OPEN' ORDER BY id LIMIT 40",
      [ctx.org.id, ctx.member.id],
    )
  ).rows;
}
