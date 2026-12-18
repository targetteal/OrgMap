import { createHash } from "node:crypto";
import * as Y from "yjs";
import { fail } from "../../src/core.js";
import type { Ctx } from "../../src/runtime.js";
import { mergeSnapshot } from "./documents.js";
import {
  proposalLines,
  type AgentProfile,
} from "../../../packages/contracts/agent-jobs.js";
import type { AgentScope } from "./agent-directory.js";

export async function destination(ctx: Ctx, scope: AgentScope, lock = false) {
  if (scope.source !== "page") return fail(422, "DOMAIN_INVARIANT");
  const { rows } = await ctx.c.query<{
    snapshot: Buffer | null;
    page_locked: boolean;
  }>(
    "SELECT snapshot,page_locked FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND kind='page' AND NOT forum AND NOT archived AND personal_owner_id IS NULL" +
      (lock ? " FOR UPDATE" : ""),
    [scope.organizationId, scope.roomId],
  );
  const current = rows[0];
  if (!current) return fail(404, "RESOURCE_NOT_FOUND");
  if (lock && current.page_locked) return fail(403, "ACTION_DENIED");
  return {
    snapshot: current.snapshot,
    revision: createHash("sha256")
      .update(current.snapshot ?? "")
      .digest("hex"),
  };
}

export function appendReviewed(
  snapshot: Buffer | null,
  answer: string,
  tasks: boolean,
  memberId: string,
) {
  const doc = new Y.Doc();
  try {
    if (snapshot) Y.applyUpdate(doc, snapshot);
    const before = Y.encodeStateVector(doc);
    const fragment = doc.getXmlFragment("default");
    const lines = proposalLines(answer, tasks);
    if (!lines.length || lines.length > 120)
      return fail(400, "INVALID_REQUEST");
    const list = new Y.XmlElement("taskList");
    if (tasks) fragment.push([list]);
    for (const body of lines) {
      if (!body) return fail(400, "INVALID_REQUEST");
      const block = new Y.XmlElement("paragraph");
      if (tasks) {
        const task = new Y.XmlElement<Record<string, boolean>>("taskItem");
        task.setAttribute("checked", false);
        list.push([task as unknown as Y.XmlElement]);
        task.push([block]);
      } else fragment.push([block]);
      block.push([new Y.XmlText(body)]);
    }
    const update = Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString(
      "base64",
    );
    return mergeSnapshot("page", snapshot, update, memberId);
  } finally {
    doc.destroy();
  }
}
export async function publishReviewed(
  ctx: Ctx,
  scope: AgentScope,
  profile: AgentProfile,
  revision: string,
  answer: string,
) {
  const current = await destination(ctx, scope, true);
  if (current.revision !== revision) return fail(409, "VERSION_CONFLICT");
  const snapshot = appendReviewed(
    current.snapshot,
    answer,
    profile.id === "checklist",
    scope.memberId,
  );
  await ctx.c.query(
    "UPDATE collaboration_rooms SET snapshot=$3 WHERE organization_id=$1 AND id=$2",
    [scope.organizationId, scope.roomId, snapshot],
  );
  return { before: current.snapshot, after: snapshot };
}
