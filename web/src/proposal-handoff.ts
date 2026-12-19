import type { FeatureContext } from "./feature-contract";

type Scope = Pick<FeatureContext, "session" | "organizationId" | "bootstrap">;
function identity(c: Scope) {
  return JSON.stringify([
    c.organizationId,
    c.session.account.id,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
  ]);
}

// A short-lived, one-use suggestion in this JS realm. Never put reviewed text
// in history, URLs or browser storage. Governance still resolves eligibility.
let pending:
  { key: string; scope: string; title: string; expires: number } | undefined;
export function prepareProposal(
  c: Scope,
  title: string,
  circleId?: string | null,
) {
  const key = crypto.randomUUID();
  const params = new URLSearchParams({ new: "1", suggestion: key });
  if (circleId) params.set("circleId", circleId);
  pending = {
    key,
    scope: identity(c),
    title: title.trim().slice(0, 200),
    expires: Date.now() + 60000,
  };
  setTimeout(() => {
    if (pending?.key === key) pending = undefined;
  }, 60000);
  return "/structure/proposals?" + params;
}
export function takeProposalTitle(c: Scope, key: string | null) {
  if (!pending || pending.key !== key) return;
  const entry = pending;
  pending = undefined;
  if (entry.expires > Date.now() && entry.scope === identity(c))
    return entry.title;
}

export function prepareMessageDraft(section: "proposals" | "tensions", source: string, circleId: string) {
  const match = /^\/channels\/([0-9a-f-]{36})\?fluxerMessage=([1-9][0-9]{15,19})$/.exec(source);
  if (!match) throw Error("Origem de mensagem inválida");
  const params = new URLSearchParams({ new: "1", messageRoom: match[1], messageId: match[2], circleId });
  return "/structure/" + section + "?" + params;
}
