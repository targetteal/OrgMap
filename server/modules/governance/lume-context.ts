import type { Ctx } from "../../src/runtime.js";
import { Failure, fail } from "../../src/core.js";
import type { Governance, GovernancePorts } from "./service.js";
import { tensionDestinations } from "./trace.js";
export async function originMeeting(
  ctx: Ctx,
  ports: GovernancePorts,
  p: { id: string },
) {
  if (ctx.member.member_type === "GUEST" || !ports.agenda?.proposalMeeting)
    return null;
  try {
    return await ports.agenda.proposalMeeting(ctx, p.id);
  } catch (e) {
    if (e instanceof Failure && e.code === "MODULE_DISABLED") return null;
    throw e;
  }
}
export async function scheduledPlacement(
  ctx: Ctx,
  ports: GovernancePorts,
  p: { id: string; circle_id: string; state: string },
) {
  if (
    p.state !== "DRAFT" ||
    ctx.member.member_type === "GUEST" ||
    !ports.agenda?.proposalPlacements
  )
    return;
  try {
    return (await ports.agenda.proposalPlacements(ctx, [p.id])).find(
      (a) => a.circleId === p.circle_id && a.proposalId === p.id,
    );
  } catch (e) {
    if (!(e instanceof Failure && e.code === "MODULE_DISABLED")) throw e;
  }
}
type Change = {
  kind: string;
  entityId: string;
  baseVersion: number;
  entityKind?: "ROLE" | "CIRCLE";
  parentCircleId?: string;
  name?: string;
  purpose?: string;
  responsibilities?: { id: string; text: string }[];
  artifacts?: { id: string; text: string }[];
};
export async function visibleProposal(
  ctx: Ctx,
  g: Governance,
  ports: GovernancePorts,
  id: string,
) {
  const p = await g.row("gov_proposals", id);
  if (g.isGuest() || (await g.isDraftHidden(p)))
    fail(404, "RESOURCE_NOT_FOUND");
  const origin =
    p.tension_id ?? (await ports.agenda?.proposalSourceTension?.(ctx, p.id));
  const tension =
    origin && (await ports.trace?.tension(ctx, origin))
      ? await g.row("gov_tensions", origin)
      : null;
  const revisions = (
    await ctx.c.query(
      "SELECT number,payload FROM gov_revisions WHERE organization_id=$1 AND proposal_id=$2 ORDER BY number DESC LIMIT 12",
      [ctx.org.id, id],
    )
  ).rows;
  const history = (
    await ctx.c.query(
      "SELECT action,at,snapshot->>'revision' as revision FROM gov_history WHERE organization_id=$1 AND resource_id=$2 ORDER BY at DESC LIMIT 24",
      [ctx.org.id, id],
    )
  ).rows;
  const canAmend = await g.canAmendProposal(p);
  const payload = revisions.find((r) => r.number === p.revision)?.payload;
  const documents: {
    documentId: string;
    number: number;
    title: string;
    content: string;
    editableDocumentVersion: number;
  }[] = [];
  // Only a current, editable item may be supplied to the amendment tool.
  // Bound the text sent to the model and never flatten multi-block documents or links.
  if (
    canAmend &&
    p.state === "DRAFT" &&
    ["GOVERNANCE", "DOCUMENT"].includes(p.kind)
  ) {
    for (const part of payload?.documents ??
      (payload?.documentId ? [payload] : [])) {
      if (
        !part.documentId ||
        !part.documentVersion ||
        part.documentAction === "ARCHIVE"
      )
        continue;
      const doc = (
        await ctx.c.query(
          `SELECT d.title,d.version,v.number,v.content,v.rich_content
        FROM gov_documents d JOIN gov_document_versions v ON v.organization_id=d.organization_id AND v.document_id=d.id
        WHERE d.organization_id=$1 AND d.id=$2 AND v.number=$3 AND d.draft_version=v.number AND NOT d.archived
        AND length(v.content) BETWEEN 1 AND 1500 AND d.visibility='ORGANIZATION'
        AND (d.workflow='GOVERNANCE' OR EXISTS(SELECT 1 FROM entities e WHERE e.organization_id=d.organization_id AND e.id=d.owner_id AND e.kind='CIRCLE'))`,
          [ctx.org.id, part.documentId, part.documentVersion],
        )
      ).rows[0];
      if (!doc) continue;
      const blocks = doc.rich_content?.doc?.content,
        first = blocks?.[0]?.content?.[0];
      if (
        doc.rich_content &&
        (blocks?.length !== 1 ||
          blocks[0]?.type !== "paragraph" ||
          blocks[0]?.content?.length !== 1 ||
          first?.type !== "text" ||
          first.text !== doc.content ||
          first.marks?.some((m: { type: string }) => m.type === "link"))
      )
        continue;
      documents.push({
        documentId: part.documentId,
        number: doc.number,
        title: doc.title,
        content: doc.content,
        editableDocumentVersion: doc.version,
      });
    }
  }
  const changes = (revisions.find((r) => r.number === p.revision)?.payload
    ?.changes ?? []) as Change[];
  const plain = (items?: { id: string; text: string }[]) =>
    items?.map(({ id, text }) => ({ id, text }));
  const previous = revisions.find((r) => r.number === p.revision - 1)?.payload
    ?.changes as Change[] | undefined;
  const meeting =
    (await scheduledPlacement(ctx, ports, p)) ??
    (await originMeeting(ctx, ports, p));
  return {
    id: p.id as string,
    title: p.title as string,
    version: p.version as number,
    revision: p.revision as number,
    circleId: p.circle_id as string,
    state: p.state as string,
    verdict: p.verdict,
    application: p.apply_state,
    mine: p.author_id === ctx.member.id,
    canAmend,
    documents,
    tension: tension
      ? {
          id: tension.id,
          title: tension.title,
          description: tension.description,
        }
      : null,
    changes: changes.map(
      ({
        kind,
        entityId,
        baseVersion,
        entityKind,
        parentCircleId,
        name,
        purpose,
        responsibilities,
        artifacts,
      }) => ({
        kind,
        entityId,
        baseVersion,
        entityKind,
        parentCircleId,
        name,
        purpose,
        responsibilities: plain(responsibilities),
        artifacts: plain(artifacts),
      }),
    ),
    previousRevision: previous
      ? {
          number: p.revision - 1,
          changes: previous.map(
            ({ entityId, name, purpose, responsibilities, artifacts }) => ({
              entityId,
              name,
              purpose,
              responsibilities: plain(responsibilities),
              artifacts: plain(artifacts),
            }),
          ),
        }
      : undefined,
    revisions: revisions.map((r) => r.number),
    history,
    meeting,
  };
}
export async function myWork(
  ctx: Ctx,
  g: Governance,
  ports: GovernancePorts,
  tensionId?: string,
) {
  if (g.isGuest()) fail(403, "ACTION_DENIED");
  const rows = (
    await ctx.c.query(
      'SELECT id,circle_id AS "circleId",title,revision,version,state,verdict,apply_state AS application,tension_id AS origin FROM gov_proposals WHERE organization_id=$1 AND author_id=$2 ORDER BY created_at DESC LIMIT 30',
      [ctx.org.id, ctx.member.id],
    )
  ).rows;
  const meetings = rows.length
    ? await ports.agenda?.proposalPlacements?.(
        ctx,
        rows.filter((p) => p.state === "DRAFT").map((p) => p.id),
      )
    : [];
  const proposals = [];
  for (const { origin, ...p } of rows) {
    const tension = origin
      ? await ports.trace?.tension(ctx, origin)
      : undefined;
    proposals.push({
      ...p,
      tension,
      meeting: meetings?.find((m) => m.proposalId === p.id),
    });
  }
  if (!tensionId) return { proposals };
  const t = await g.row("gov_tensions", tensionId);
  if (t.author_id !== ctx.member.id) fail(404, "RESOURCE_NOT_FOUND");
  const destinations =
    ports.trace && (await ports.trace.tension(ctx, tensionId))
      ? await tensionDestinations(ctx, tensionId, ports.trace)
      : [];
  const available =
    t.state !== "CLOSED" && ports.agenda?.targets
      ? (await ports.agenda.targets(ctx, t.circle_id, true)).items
      : [];
  return {
    proposals,
    tension: {
      id: t.id,
      title: t.title,
      description: t.description,
      circleId: t.circle_id,
      state: t.state,
    },
    destinations,
    available,
  };
}
