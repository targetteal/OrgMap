// Read-only access for authorized exports and existing references.
import { fail, id } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";

export async function readArchivedMessages(
  ctx: Ctx,
  roomId: string,
  after: unknown,
  skip = 0,
) {
  const cursor = after === undefined ? null : id(after);
  const args = [ctx.org.id, roomId, cursor];
  if (cursor) {
    const { rowCount } = await ctx.c.query(
      "SELECT 1 FROM collaboration_messages WHERE organization_id=$1 AND room_id=$2 AND id=$3",
      args,
    );
    if (!rowCount) return fail(404, "RESOURCE_NOT_FOUND");
  }

  const { rows } = await ctx.c.query<{
    id: string;
    unread: boolean;
    author_id: string;
    text: string;
    parent_id: string | null;
    quote_id: string | null;
    created_at: Date;
    edited_at: Date | null;
    removed_at: Date | null;
    assistant_id: string | null;
    assistant_label: string | null;
    reactions: Record<string, string[]> | null;
  }>(
    `SELECT m.id,m.author_id,m.text,m.parent_id,m.quote_id,m.created_at,m.edited_at,m.removed_at,
            m.assistant_id,m.assistant_label,reactions.members AS reactions,
            (m.removed_at IS NULL AND (m.author_id<>$4 OR m.assistant_id IS NOT NULL)
             AND NOT EXISTS (SELECT 1 FROM collaboration_message_reads seen
               WHERE seen.organization_id=m.organization_id AND seen.room_id=m.room_id
                 AND seen.member_id=$4 AND seen.message_id=m.id)) AS unread
     FROM (
       SELECT * FROM collaboration_messages
       WHERE organization_id=$1 AND room_id=$2
         AND ($3::uuid IS NULL OR (created_at,id) > (
           SELECT created_at,id FROM collaboration_messages
           WHERE organization_id=$1 AND room_id=$2 AND id=$3
         ))
       ORDER BY created_at,id OFFSET $5
     ) m
     LEFT JOIN LATERAL (
       SELECT jsonb_object_agg(emoji,member_ids) AS members FROM (
         SELECT r.emoji,array_agg(r.member_id ORDER BY r.member_id) AS member_ids
         FROM collaboration_reactions r
         WHERE r.organization_id=m.organization_id AND r.room_id=m.room_id AND r.message_id=m.id
         GROUP BY r.emoji
       ) by_emoji
     ) reactions ON m.removed_at IS NULL
     ORDER BY m.created_at,m.id`,
    [...args, ctx.member.id, skip],
  );
  return {
    messages: rows.map((message) => ({
      id: message.id,
      ...(message.quote_id && !message.removed_at
        ? { quoteId: message.quote_id }
        : {}),
      authorId: message.author_id,
      ...(message.unread ? { unread: true } : {}),
      text: message.text,
      ...(message.parent_id ? { parentId: message.parent_id } : {}),
      createdAt: message.created_at.toISOString(),
      ...(message.edited_at
        ? { editedAt: message.edited_at.toISOString() }
        : {}),
      ...(message.removed_at ? { removed: true } : {}),
      ...(message.assistant_id
        ? {
            assistantId: message.assistant_id,
            assistantLabel: message.assistant_label,
          }
        : {}),
      ...(message.reactions ? { reactions: message.reactions } : {}),
    })),
    updates: [],
  };
}
