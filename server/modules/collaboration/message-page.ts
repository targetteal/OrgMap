import type { EmitAutomation } from "./automations.js";
import * as Y from "yjs";
import type { Ctx } from "../../src/runtime.js";
import { fail, id, uuid } from "../../src/core.js";
import { mergeSnapshot } from "./documents.js";

export type Destination =
  | { pageId: string }
  | { title: string; personal: boolean; circleId: string | null };
export async function captureMessages(
  ctx: Ctx,
  channelId: string,
  requested: unknown,
  destination: Destination,
  emitAutomation?: EmitAutomation,
) {
  if (!Array.isArray(requested) || !requested.length || requested.length > 32)
    return fail(400, "INVALID_REQUEST");
  const ids = requested.map((value) => id(value).toLowerCase());
  if (new Set(ids).size !== ids.length) return fail(400, "INVALID_REQUEST");
  // Row locks require UPDATE under RLS, which excludes messages by other authors.
  // Capture visible IDs at read time. Content is always resolved under current access.
  const { rows } = await ctx.c.query<{ id: string; root: string }>(
    `
   SELECT id, COALESCE(parent_id,id) AS root FROM collaboration_messages
    WHERE organization_id=$1 AND room_id=$2 AND id=ANY($3::uuid[]) AND removed_at IS NULL
    ORDER BY created_at,id`,
    [ctx.org.id, channelId, ids],
  );
  if (rows.length !== ids.length) return fail(409, "VERSION_CONFLICT");
  if (new Set(rows.map((r) => r.root)).size !== 1)
    return fail(422, "DOMAIN_INVARIANT");

  const doc = new Y.Doc();
  try {
    let snapshot: Buffer | null = null;
    const pageId = "pageId" in destination ? destination.pageId : uuid();
    if ("pageId" in destination) {
      const page = await ctx.c.query<{ snapshot: Buffer | null; page_locked: boolean }>(
        `SELECT snapshot,page_locked FROM collaboration_rooms
       WHERE organization_id=$1 AND id=$2 AND kind='page' AND NOT archived FOR UPDATE`,
        [ctx.org.id, pageId],
      );
      if (!page.rows.length) return fail(404, "RESOURCE_NOT_FOUND");
      if (page.rows[0].page_locked) return fail(403, "ACTION_DENIED");
      snapshot = page.rows[0].snapshot;
      if (snapshot) Y.applyUpdate(doc, snapshot);
    }
    const fragment = doc.getXmlFragment("default");
    const existing = new Set<string>();
    for (const n of fragment.createTreeWalker(() => true)) {
      if (
        n instanceof Y.XmlElement &&
        n.nodeName === "roomReference" &&
        n.getAttribute("roomId") === channelId
      ) {
        const mid = n.getAttribute("messageId");
        if (typeof mid === "string") existing.add(mid);
      }
    }
    const missing = rows.filter((m) => !existing.has(m.id));
    if (!missing.length) return { id: pageId, added: 0 };
    const before = Y.encodeStateVector(doc);
    for (const message of missing) {
      const ref = new Y.XmlElement("roomReference");
      ref.setAttribute("roomId", channelId);
      ref.setAttribute("messageId", message.id);
      fragment.push([ref]);
    }
    fragment.push([new Y.XmlElement("paragraph")]);
    const bytes = mergeSnapshot(
      "page",
      snapshot,
      Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString("base64"),
      ctx.member.id,
    );
    if ("pageId" in destination) {
      await ctx.c.query(
        "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
        [ctx.org.id, pageId, bytes],
      );
      await emitAutomation?.(ctx, pageId, { before: snapshot, after: bytes });
    } else {
      await ctx.c.query(
        "INSERT INTO collaboration_rooms (organization_id,id,kind,title,personal_owner_id,circle_id,snapshot) VALUES ($1,$2,'page',$3,$4,$5,$6)",
        [
          ctx.org.id,
          pageId,
          destination.title,
          destination.personal ? ctx.member.id : null,
          destination.circleId,
          bytes,
        ],
      );
    }
    return { id: pageId, added: missing.length };
  } finally {
    doc.destroy();
  }
}
