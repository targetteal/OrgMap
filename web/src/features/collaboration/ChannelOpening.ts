import type { Bootstrap, Session } from "../../api";
import type { FeatureContext } from "../../feature-contract";
import { sessionOwnsBootstrap } from "../../session-scope";
import type { Catalog } from "./model";
import { pluginOf } from "./metadata";

import { watchChannelSession } from "./FluxerSession";

// The first mount can claim the bootstrap's own catalog once. Dropping an
// unclaimed response is preferable to retaining grants across visits.
type Opening = {
  session: Session;
  path: string;
  signal: AbortSignal;
  result: Promise<Catalog>;
  clear: () => void;
  expires: number;
};
const pending = new WeakMap<Bootstrap, Opening>();

export function startChannelOpening(
  bootstrap: Bootstrap,
  session: Session,
  orgId: string,
  path: string,
  signal: AbortSignal,
  api: FeatureContext["api"],
) {
  if (
    signal.aborted ||
    pluginOf(path) !== "chat" ||
    bootstrap.organization.id !== orgId ||
    !sessionOwnsBootstrap(session, bootstrap) ||
    bootstrap.membership.memberType === "GUEST" ||
    pending.has(bootstrap)
  )
    return;
  const result = api<Catalog>("/organizations/" + orgId + "/collaboration", {
    signal,
    expectedSessionCsrf: session.csrfToken,
  });
  const lifetime = new AbortController();
  const stopWatching =
    typeof window === "undefined" ? () => {} : watchChannelSession(clear);
  const timer = setTimeout(clear, 1000);
  const entry: Opening = {
    session,
    path,
    signal,
    clear,
    expires: performance.now() + 1000,
    result: result.then((r) => r.data),
  };
  pending.set(bootstrap, entry);
  function clear() {
    if (pending.get(bootstrap) !== entry) return;
    pending.delete(bootstrap);
    clearTimeout(timer);
    stopWatching();
    lifetime.abort();
  }
  signal.addEventListener("abort", clear, {
    once: true,
    signal: lifetime.signal,
  });
  if (typeof window !== "undefined") {
    for (const event of [
      "pagehide",
      "blur",
      "popstate",
      "orgmap:plugins",
      "orgmap:session-expired",
    ])
      window.addEventListener(event, clear, { signal: lifetime.signal });
    document.addEventListener("visibilitychange", clear, {
      signal: lifetime.signal,
    });
  }
  // The catalog can arrive before the directory. Only matching authorization
  // revisions may survive that gap. Pending claims still use the normal checks.
  void result.then((r) => {
    if (
      typeof bootstrap.authorizationRevision !== "number" ||
      r.meta?.authorizationRevision !== bootstrap.authorizationRevision
    )
      clear();
  }, clear);
  void entry.result.catch(clear);
}

export function takeChannelOpening(c: FeatureContext) {
  const entry = pending.get(c.bootstrap);
  if (!entry) return;
  entry.clear();
  if (
    performance.now() >= entry.expires ||
    entry.session !== c.session ||
    entry.signal.aborted ||
    entry.path !== c.path ||
    c.bootstrap.organization.id !== c.organizationId ||
    !sessionOwnsBootstrap(c.session, c.bootstrap)
  )
    return;
  return entry.result;
}
