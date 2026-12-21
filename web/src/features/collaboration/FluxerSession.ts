import { retainsFluxerRoutes } from "./FluxerRoutes";
import { useEffect, useState, useMemo, useRef } from "react";
import type { Catalog } from "./model";
import type { Session } from "../../api";
import type { FeatureContext } from "../../feature-contract";

type Access = "visible" | "checking" | "unavailable" | "changed" | "denied";

// The signal contains no identity or grant. Only a fresh server response can
// authorize the session. Keep normal focus and catalog checks as the fallback.
function sessionChannel() {
  try {
    return new window.BroadcastChannel("orgmap:channels:session");
  } catch {
    return undefined;
  }
}

// Reuse this tab's receiving endpoint when broadcasting. A second endpoint
// would receive our own announcement and evict the frame we are resuming.
let localPeer: BroadcastChannel | undefined;
export function announceChannelSession() {
  if (localPeer) {
    localPeer.postMessage("verify");
    return;
  }
  const channel = sessionChannel();
  channel?.postMessage("verify");
  channel?.close();
}

export function watchChannelSession(onChange: () => void) {
  const peer = sessionChannel();
  localPeer = peer;
  if (peer)
    peer.onmessage = (event) => {
      if (event.data === "verify") onChange();
    };
  return () => {
    if (localPeer === peer) localPeer = undefined;
    peer?.close();
  };
}

export async function matchesChannelSession(
  context: FeatureContext,
  signal?: AbortSignal,
) {
  const { data } = await context.api<Session>("/me", { signal });
  return (
    data.account.id === context.session.account.id &&
    data.csrfToken === context.session.csrfToken &&
    data.organizations.some(
      (o) =>
        o.id === context.organizationId &&
        o.memberId === context.bootstrap.membership.id &&
        o.orgRole === context.bootstrap.membership.orgRole,
    )
  );
}

// A missing or malformed identity must never open a frame.
export function verifiedViewer(catalog: unknown) {
  if (!catalog || typeof catalog !== "object" || !("fluxerViewer" in catalog))
    return;
  const viewer = catalog.fluxerViewer;
  return typeof viewer === "string" && /^[a-f0-9]{64}$/.test(viewer)
    ? viewer
    : undefined;
}

export type Grant = {
  viewer: string;
  routes: Record<string, string>;
  origin?: string;
};

export function channelGrant(catalog?: Catalog): Grant | undefined {
  const viewer = verifiedViewer(catalog);
  const routes = catalog?.fluxerRoutes;
  if (
    viewer &&
    routes &&
    Object.keys(routes).length &&
    catalog?.enabled.includes("chat")
  )
    return { viewer, routes, origin: catalog.fluxerOrigin };
}

export function sameConversationAccess(previous: Grant, current: Grant) {
  return (
    previous.viewer === current.viewer &&
    previous.origin === current.origin &&
    retainsFluxerRoutes(previous.routes, current.routes)
  );
}

// Focus and return from another workspace use the same ordered checks.
// Never start a provisioning request for a mismatched account.
export async function resumeCatalog(
  context: FeatureContext,
  signal: AbortSignal,
  authorizationChanged?: () => void,
) {
  if (!(await matchesChannelSession(context, signal))) return;
  signal.throwIfAborted();
  const result = await context.api<Catalog>(
    "/organizations/" + context.organizationId + "/collaboration", { signal },
  );
  signal.throwIfAborted();
  const revision = result.meta?.authorizationRevision;
  if (typeof revision === "number" && typeof context.bootstrap.authorizationRevision === "number" &&
      revision !== context.bootstrap.authorizationRevision) authorizationChanged?.();
  return result.data;
}

// The workspace polls independently of the embedded client. It must not
// start a second grant request while this visit is checking the account.
const checking = new WeakMap<FeatureContext["bootstrap"], AbortSignal>();
export function channelCheckPending(context: FeatureContext) {
  return checking.get(context.bootstrap)?.aborted === false;
}

function grantKey(routes: Record<string, string>) {
  return JSON.stringify(
    Object.entries(routes).sort(([a], [b]) => a.localeCompare(b)),
  );
}

// Keep the iframe alive while a tab is hidden so returning to the same
// membership preserves drafts. Never reveal it on resume until /me agrees.
export function useFluxerSession(
  context: FeatureContext,
  started: boolean,
  routes: Record<string, string>,
  viewer: string,
  frame?: { current: HTMLIFrameElement | null },
  onVerifiedCatalog?: (catalog: Catalog) => void,
  origin?: string,
) {
  const [access, setAccess] = useState<Access>("visible");
  const [attempt, retry] = useState<{ background: boolean }>();
  const completed = useRef<typeof attempt>(undefined);
  const { api, refreshSession, organizationId, bootstrap } = context;
  const grant = useMemo(() => grantKey(routes), [routes]);
  const [verified, confirm] = useState(grant);
  const previous = useRef(grant);
  const restore = useRef(false);
  const account = context.session.account.id;
  const member = context.bootstrap.membership.id;
  useEffect(() => {
    if (!started) {
      // A click outside the frame may have begun a focus check just before
      // navigation cancelled it. The inactive panel stays hidden and its
      // owner verifies /me and the catalog before it can become active.
      setAccess((previous) => (previous === "checking" ? "visible" : previous));
      completed.current = attempt;
      restore.current = false;
      return;
    }
    let request: AbortController | undefined;
    let startedHidden = false;
    let changed = false;
    const conceal = () => {
      if (frame?.current && !frame.current.hidden)
        restore.current = document.activeElement === frame.current;
      setAccess("checking");
    };
    const hide = () => {
      request?.abort();
      request = undefined;
      if (!changed) conceal();
    };
    const verify = async (reason: "return" | "background" | "peer" = "return") => {
      if (changed || request || (document.hidden && reason !== "peer")) return;
      const current = new AbortController();
      request = current;
      startedHidden = document.hidden;
      checking.set(bootstrap, current.signal);
      // A visible window can lose focus without ever leaving the screen.
      // Keep its existing contents steady while checking in the background.
      // Never unmask a hidden document, a reconnect or a peer's session change
      // until both the account and the live conversation grant match.
      if (reason !== "background") conceal();
      const timer = window.setTimeout(() => current.abort(), 6000);
      try {
        const catalog = await resumeCatalog(context, current.signal);
        if (current !== request) return;
        if (!catalog) {
          changed = true;
          setAccess("changed");
          await refreshSession?.();
          return;
        }
        const fresh = channelGrant(catalog);
        const original = { viewer, origin, routes: Object.fromEntries(JSON.parse(grant)) };
        if (!fresh || !sameConversationAccess(original, fresh)) {
          changed = true;
          setAccess("denied");
          return;
        }
        onVerifiedCatalog?.(catalog);
        const verifiedGrant = onVerifiedCatalog ? grantKey(fresh.routes) : grant;
        completed.current = attempt;
        previous.current = verifiedGrant;
        confirm(verifiedGrant);
        if (!document.hidden) setAccess("visible");
      } catch {
        if (current === request && !changed) setAccess("unavailable");
      } finally {
        window.clearTimeout(timer);
        if (checking.get(bootstrap) === current.signal) checking.delete(bootstrap);
        if (current === request) request = undefined;
      }
    };
    const unsubscribe = watchChannelSession(() => {
      if (changed) return;
      hide();
      void verify("peer");
    });
    // Going from the conversation iframe to the toolbar also fires window
    // focus. The top-level document retains focus throughout that transfer.
    let internal = false;
    let returnFocusUntil = 0;
    const blur = () => {
      returnFocusUntil = 0;
      internal = false;
      queueMicrotask(() => {
        internal = !!frame?.current && document.activeElement === frame.current &&
          document.hasFocus() && !document.hidden;
      });
    };
    const focus = () => {
      const fromFrame = internal;
      internal = false;
      // Some browsers deliver the matching focus after the visible event's
      // requests have already finished. Only coalesce that single focus; blur
      // and all security signals remain independent.
      const paired = performance.now() < returnFocusUntil;
      returnFocusUntil = 0;
      if (!fromFrame && !paired) void verify("background");
    };
    const resume = () => {
      internal = false;
      if (document.hidden) return;
      // A peer check started while hidden can revoke access, never authorize
      // a later visit. Recheck even if the old account's reply is in flight.
      if (request && startedHidden) hide();
      returnFocusUntil = performance.now() + 250;
      void verify();
    };
    const visibility = () => {
      if (document.hidden) hide();
      else resume();
    };
    const reconnect = () => {
      hide();
      resume();
    };
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) resume();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", onShow);
    window.addEventListener("blur", blur);
    window.addEventListener("focus", focus);
    window.addEventListener("online", reconnect);
    if (document.hidden) hide();
    else if (previous.current !== grant) void verify();
    // A successful creation refreshes the catalog without masking the current
    // conversation. Consume the request once, even if new routes re-run this
    // effect or the workspace later restores the frame from Base.
    else if (attempt && completed.current !== attempt)
      void verify(attempt.background ? "background" : "return");
    previous.current = grant;
    return () => {
      unsubscribe();
      request?.abort();
      request = undefined;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", reconnect);
    };
  }, [
    started,
    bootstrap,
    grant,
    frame,
    onVerifiedCatalog,
    origin,
    viewer,
    account,
    member,
    organizationId,
    api,
    refreshSession,
    attempt,
  ]);
  return {
    access:
      access === "visible" && (!started || verified !== grant)
        ? "checking"
        : access,
    restore,
    verifyAgain: () => retry({ background: false }),
    refreshAfterCreation: () => retry({ background: true }),
  };
}
