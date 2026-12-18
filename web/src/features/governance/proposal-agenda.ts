import type { FeatureContext } from "../../feature-contract";
import type { Detail } from "./index";

export type AgendaMeeting = {
  id: string;
  circleId: string;
  title: string;
  state: string;
  startAt: string;
  version: number;
  method: string;
};
type Page = { items: AgendaMeeting[]; page?: { nextCursor?: string | null } };
export async function proposalTargets(
  c: FeatureContext,
  circleId: string,
  signal: AbortSignal,
  tensionId?: string,
) {
  const base = "/organizations/" + c.organizationId;
  const [legacy, meetings] = await Promise.all([
    c.api<Page>(base + "/meeting-agenda-items/targets", { signal }),
    c.api<Page>(base + "/meetings?circleId=" + encodeURIComponent(circleId), {
      signal,
    }),
  ]);
  const map = new Map<string, AgendaMeeting>();
  const byId = new Map(meetings.data.items.map((m) => [m.id, m]));
  for (const m of legacy.data.items) {
    if (m.circleId !== circleId) continue;
    const detail = byId.get(m.id);
    map.set(m.id, {
      ...m,
      method: detail?.method ?? m.method,
      startAt: detail?.startAt ?? m.startAt ?? "",
    });
  }
  if (tensionId) {
    let cursor: string | null = null;
    do {
      const response: { data: Page } = await c.api(
        base +
          "/tensions/" +
          encodeURIComponent(tensionId) +
          "/agenda-meetings" +
          (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
        { signal },
      );
      for (const m of response.data.items)
        if (m.circleId === circleId && m.method === "HOLACRACY")
          map.set(m.id, m);
      cursor = response.data.page?.nextCursor ?? null;
    } while (cursor && !signal.aborted);
  } else {
    // A new tension has no authorized target list until its proposal is saved.
    // Use only visible meetings here. The attach endpoint independently checks
    // authorship, membership, presence and all three versions in one transaction.
    for (const m of meetings.data.items)
      if (
        m.circleId === circleId &&
        m.method === "HOLACRACY" &&
        ["SCHEDULED", "RUNNING"].includes(m.state)
      )
        map.set(m.id, m);
  }
  return [...map.values()].sort((a, b) => a.startAt.localeCompare(b.startAt));
}

export async function attachPrepared(
  c: FeatureContext,
  proposalId: string,
  meetingId: string,
  meetingVersion: number,
  expectedVersion: number,
  known?: Detail,
) {
  const base = "/organizations/" + c.organizationId;
  const { proposal, originTension } =
    known ?? (await c.api<Detail>(base + "/proposals/" + proposalId)).data;
  if (
    !originTension ||
    proposal.id !== proposalId ||
    proposal.version !== expectedVersion ||
    proposal.scheduledMeeting ||
    originTension.circleId !== proposal.circleId
  )
    throw new Error("STALE_PROPOSAL");
  return c.api(base + "/meetings/" + meetingId + "/panel/actions/attach", {
    method: "POST",
    version: meetingVersion,
    body: {
      proposalId,
      tensionId: originTension.id,
      tensionVersion: originTension.version,
      proposalVersion: expectedVersion,
    },
  });
}
