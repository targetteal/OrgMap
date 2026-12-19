import { fail, id } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { drawingWorkshop } from "./drawing-workshop.js";
import { presentBoard } from "./presentation.js";

export async function changePresentation(
  ctx: Ctx,
  board: { id: string; personal: boolean; kind: string },
  input: Record<string, unknown>,
) {
  if (board.kind !== "board") return fail(422, "DOMAIN_INVARIANT");
  const { rows } = await ctx.c.query<{ snapshot: Buffer | null; drawing: Buffer | null }>(
    "SELECT snapshot,drawing_snapshot AS drawing FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 FOR UPDATE",
    [ctx.org.id, board.id],
  );
  if (!rows.length) return fail(404, "RESOURCE_NOT_FOUND");
  if (input.action === "transfer") {
    if (board.personal) return fail(403, "ACTION_DENIED");
    const recipient = await ctx.c.query(
      "SELECT id FROM members WHERE organization_id=$1 AND id=$2 AND member_type='MEMBER' AND status='ACTIVE'",
      [ctx.org.id, id(input.memberId)],
    );
    if (!recipient.rowCount) return fail(404, "RESOURCE_NOT_FOUND");
  }
  const result = presentBoard(
    rows[0].snapshot,
    input,
    ctx.member.id,
    ctx.member.org_role === "OWNER",
    Date.now(),
    new Set(drawingWorkshop(rows[0].drawing, board.id).frames.map(frame => frame.id)),
  );
  await ctx.c.query(
    "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
    [ctx.org.id, board.id, result.snapshot],
  );
  return { update: result.update };
}
