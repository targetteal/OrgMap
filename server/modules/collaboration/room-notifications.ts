import { createHash } from "node:crypto";
import type { Ctx } from "../../src/runtime.js";
import type { NotificationIntent } from "../../../packages/contracts/notifications.js";
import {
  roomPlugin,
  type RoomKind,
} from "../../../packages/contracts/collaboration.js";

const routes = {
  page: "knowledge",
  board: "boards",
  channel: "channels",
  dm: "channels",
};
const events = {
  page: "KnowledgePageUpdated",
  board: "BoardUpdated",
  channel: "ChannelMessagePosted",
  dm: "DirectMessagePosted",
} as const;

// Reads run under the recipient's tenant + RLS context, including during delivery.
export async function lookupRoom(ctx: Ctx, id: string) {
  if (ctx.member.member_type !== "MEMBER") return null;
  await ctx.c.query(
    "SELECT set_config('orgmap.collaboration_member_id',$1,true)",
    [ctx.member.id],
  );
  const { rows } = await ctx.c.query<{
    kind: RoomKind;
    title: string;
    enabled: string[];
  }>(
    `SELECT r.kind,r.title,s.enabled FROM collaboration_rooms r
   JOIN collaboration_settings s ON s.organization_id=r.organization_id
   WHERE r.organization_id=$1 AND r.id=$2 AND NOT r.archived AND r.personal_owner_id IS NULL`,
    [ctx.org.id, id],
  );
  const room = rows[0];
  if (!room || !room.enabled.includes(roomPlugin[room.kind])) return null;
  return {
    id,
    title: room.kind === "dm" ? "" : room.title,
    destination: "/" + routes[room.kind] + "/" + id,
  };
}

// Coalesce rapid edits by the same editor. Each validated batch of new comments
// has its own stable identity in the platform delivery queue.
export function roomNotice(
  roomId: string,
  kind: RoomKind,
  actor: string,
  commentIds: readonly string[] = [],
): NotificationIntent {
  const hash = createHash("sha256")
    .update((commentIds.length
      ? [roomId, "page-comments", ...[...commentIds].sort()]
      : [roomId, kind, actor, Math.floor(Date.now() / 1800000)]).join(":"))
    .digest("hex");
  const eventId = [
    hash.slice(0, 8),
    hash.slice(8, 12),
    "8" + hash.slice(13, 16),
    "a" + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join("-");
  return {
    eventId,
    event: events[kind],
    ref: { type: "collaboration-room", id: roomId },
    followers: true,
    recipients: [],
  };
}
