import type { FastifyInstance } from "fastify";
import { body, fail, id, uuid } from "../../src/core.js";
import type { Ctx, ModuleRuntime, TenantOptions } from "../../src/runtime.js";

type ReadRoom = (
  ctx: Ctx,
  id: string,
) => Promise<{ kind: string; personal: boolean }>;

// Use the same RLS-scoped room lookup as the editor, including for idempotent replays.
// An invitation is a nominal notification. It never modifies room visibility.
export async function pageInviteRecipients(
  ctx: Ctx,
  room: ReadRoom,
  roomId: string,
  input: unknown,
) {
  if (ctx.member.member_type !== "MEMBER") return fail(403, "ACTION_DENIED");
  const page = await room(ctx, roomId);
  if (page.kind !== "page" || page.personal) return fail(403, "ACTION_DENIED");
  if (!Array.isArray(input) || !input.length || input.length > 20)
    return fail(400, "INVALID_REQUEST");
  const members = [...new Set(input.map((value) => id(value).toLowerCase()))];
  if (members.includes(ctx.member.id)) return fail(400, "INVALID_REQUEST");
  const { rowCount } = await ctx.c.query(
    `SELECT id FROM members WHERE organization_id=$1 AND id=ANY($2::uuid[])
      AND status='ACTIVE' AND member_type='MEMBER'`,
    [ctx.org.id, members],
  );
  if (rowCount !== members.length) return fail(404, "RESOURCE_NOT_FOUND");
  return members.map((memberId) => ({ memberId, nominal: true }));
}

export function registerPageInvites(
  app: FastifyInstance,
  core: ModuleRuntime,
  base: string,
  scope: (mode: TenantOptions["mode"]) => TenantOptions,
  room: ReadRoom,
) {
  app.post(
    base + "/rooms/:roomId/invites",
    { bodyLimit: 2048 },
    async (request) => {
      const roomId = id((request.params as { roomId: string }).roomId);
      const check = (ctx: Ctx) =>
        pageInviteRecipients(
          ctx,
          room,
          roomId,
          body(request, ["memberIds"]).memberIds,
        );
      const guard = scope("write");
      guard.beforeReplay = async (ctx) => {
        await check(ctx);
      };
      return core.tenant(request, guard, async (ctx) => {
        const recipients = await check(ctx);
        await core.publishNotification(ctx, {
          eventId: uuid(),
          event: "KnowledgePageInvitation",
          ref: { type: "collaboration-room", id: roomId },
          recipients,
        });
        return { invited: recipients.length };
      });
    },
  );
}
