import { ArrowUpRight } from "lucide-react";
import type { Detail } from "./index";
import type { FeatureContext } from "../../feature-contract";
import { traceRoute } from "../../traceability";
import { useGovernanceLocalization } from "./state-messages";

export function ProposalJourney({
  detail,
  c,
  disabled,
  onVersions,
  onDecision,
}: {
  detail: Detail;
  c: FeatureContext;
  disabled: boolean;
  onVersions: () => void;
  onDecision: () => void;
}) {
  const { locale, d, ui, label, formatInstant } = useGovernanceLocalization();
  const pt = locale.startsWith("pt");
  const { proposal, originTension, revisions } = detail;
  const meeting =
    c.bootstrap.modules.meetings !== false
      ? (proposal.scheduledMeeting ?? proposal.originMeeting)
      : null;
  const back = "/structure/proposals/" + proposal.id;
  const route =
    meeting &&
    traceRoute(
      { kind: "MEETING", id: meeting.meetingId, title: meeting.title },
      back,
    );
  const source =
    originTension &&
    traceRoute(
      { kind: "TENSION", id: originTension.id, title: originTension.title },
      back,
    );
  const outcome = [
    proposal.verdict
      ? label(proposal.verdict)
      : proposal.scheduledMeeting && proposal.state === "DRAFT"
        ? pt
          ? "Aguardando decisão"
          : "Awaiting decision"
        : label(proposal.state),
    (proposal.verdict === "ADOPT" || proposal.applyState === "APPLIED") &&
    proposal.applyState
      ? label(proposal.applyState)
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  if (!source && !route && revisions.length < 2) return null;
  return (
    <ol
      className="gov-journey"
      aria-label={pt ? "Percurso da proposta" : "Proposal history"}
    >
      {source && originTension && (
        <li>
          <strong>{pt ? "Tensão" : "Tension"}</strong>
          <button
            type="button"
            disabled={disabled}
            onClick={() => c.navigate(source)}
          >
            {originTension.title} <ArrowUpRight size={14} />
          </button>
        </li>
      )}
      <li>
        <strong>{pt ? "Proposta" : "Proposal"}</strong>
        <button type="button" disabled={disabled} onClick={onVersions}>
          {d("revision")} {proposal.revision} <ArrowUpRight size={14} />
        </button>
      </li>
      {meeting && route && (
        <li>
          <strong>
            {proposal.scheduledMeeting
              ? pt
                ? "Na pauta"
                : "On the agenda"
              : pt
                ? "Reunião"
                : "Meeting"}
          </strong>
          <button
            className="gov-meeting-link"
            type="button"
            disabled={disabled}
            onClick={() => c.navigate(route)}
          >
            {meeting.title} <ArrowUpRight size={14} />
          </button>
          {meeting.startAt && (
            <time dateTime={meeting.startAt}>
              {formatInstant(meeting.startAt)}
            </time>
          )}
        </li>
      )}
      {outcome && (
        <li>
          <strong>{proposal.verdict ? d("decision") : ui("state")}</strong>
          <button type="button" disabled={disabled} onClick={onDecision}>
            {outcome} <ArrowUpRight size={14} />
          </button>
        </li>
      )}
    </ol>
  );
}
