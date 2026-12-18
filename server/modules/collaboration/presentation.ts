import * as Y from "yjs";
import { fail, id, uuid } from "../../src/core.js";

export function presentationState(doc: Y.Doc) {
  const workshop = doc.getMap("workshop");
  return JSON.stringify(
    [
      "presenting",
      "sessionId",
      "presenterId",
      "activeFrame",
      "inviteId",
      "inviteeId",
      "inviteUntil",
    ].map((k) => workshop.get(k) ?? null),
  );
}
export function presentBoard(
  snapshot: Buffer | null,
  input: Record<string, unknown>,
  actor: string,
  owner: boolean,
  now = Date.now(),
  drawingFrames: ReadonlySet<string> = new Set(),
) {
  const doc = new Y.Doc();
  try {
    if (snapshot) Y.applyUpdate(doc, snapshot);
    const before = Y.encodeStateVector(doc);
    const workshop = doc.getMap("workshop"),
      frames = doc.getMap("frames");
    const hasFrame = (value: unknown) => {
      const key = id(value);
      return frames.has(key) || drawingFrames.has(key);
    };
    const { action, frameId, memberId, sessionId, inviteId } = input;
    const clearInvitation = () => {
      for (const key of ["inviteId", "inviteeId", "inviteUntil"])
        workshop.delete(key);
    };
    const validInvitation = () =>
      typeof inviteId === "string" &&
      inviteId === workshop.get("inviteId") &&
      Number(workshop.get("inviteUntil")) > now;

    const live = workshop.get("presenting") === true;
    const leader = workshop.get("presenterId");
    if (action === "start") {
      if (live) return fail(409, "VERSION_CONFLICT");
      if (frameId !== undefined && !hasFrame(frameId))
        return fail(409, "VERSION_CONFLICT");
      clearInvitation();
      workshop.set("presenting", true);
      workshop.set("sessionId", uuid());
      workshop.set("presenterId", actor);
      if (frameId !== undefined) workshop.set("activeFrame", frameId);
      else workshop.delete("activeFrame");
    } else {
      if (!live || sessionId !== workshop.get("sessionId"))
        return fail(409, "VERSION_CONFLICT");
      if (action === "accept" || action === "decline" || action === "cancel") {
        if (!validInvitation()) return fail(409, "VERSION_CONFLICT");
        if (
          actor !== (action === "cancel" ? leader : workshop.get("inviteeId"))
        )
          return fail(403, "ACTION_DENIED");
        clearInvitation();
        if (action === "accept") {
          workshop.set("presenterId", actor);
          workshop.set("sessionId", uuid());
        }
      } else if (action === "recover") {
        clearInvitation();
        if (leader && !owner) return fail(403, "ACTION_DENIED");
        workshop.set("presenterId", actor);
        workshop.set("sessionId", uuid());
      } else {
        if (leader !== actor) return fail(403, "ACTION_DENIED");
        if (action === "transfer") {
          const recipient = id(memberId).toLowerCase();
          if (recipient === actor) return fail(422, "DOMAIN_INVARIANT");
          if (Number(workshop.get("inviteUntil")) > now)
            return fail(409, "VERSION_CONFLICT");
          workshop.set("inviteId", uuid());
          workshop.set("inviteeId", recipient);
          workshop.set("inviteUntil", now + 60_000);
        } else if (action === "go") {
          if (!hasFrame(frameId)) return fail(409, "VERSION_CONFLICT");
          workshop.set("activeFrame", frameId);
        } else if (action === "stop") {
          clearInvitation();
          workshop.set("presenting", false);
          for (const key of ["activeFrame", "sessionId", "presenterId"])
            workshop.delete(key);
        } else return fail(400, "INVALID_REQUEST");
      }
    }
    const bytes = Buffer.from(Y.encodeStateAsUpdate(doc));
    if (bytes.length > 2_000_000) return fail(422, "DOMAIN_INVARIANT");
    return {
      snapshot: bytes,
      update: Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString(
        "base64",
      ),
    };
  } finally {
    doc.destroy();
  }
}
