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

export function announceChannelSession() {
  const channel = sessionChannel();
  channel?.postMessage("verify");
  channel?.close();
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
) {
  const [access, setAccess] = useState<Access>("visible");
  const [attempt, retry] = useState(0);
  const { api, refreshSession, organizationId } = context;
  const grant = useMemo(() => grantKey(routes), [routes]);
  const [verified, confirm] = useState(grant);
  const previous = useRef(grant);
  const restore = useRef(false);
  const account = context.session.account.id;
  const member = context.bootstrap.membership.id;
  useEffect(() => {
    if (!started) return;
    let request: AbortController | undefined;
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
    const verify = async (fromPeer = false) => {
      if (changed || request || (document.hidden && !fromPeer)) return;
      const current = new AbortController();
      request = current;
      conceal();
      const timer = window.setTimeout(() => current.abort(), 6000);
      try {
        const { data } = await api<Session>("/me", { signal: current.signal });
        if (current !== request) return;
        if (
          data.account.id !== account ||
          !data.organizations.some(
            (o) => o.id === organizationId && o.memberId === member,
          )
        ) {
          changed = true;
          setAccess("changed");
          await refreshSession?.();
          return;
        }
        // A valid OrgMap login alone does not establish channel access.
        const { data: catalog } = await api<Catalog>(
          "/organizations/" + organizationId + "/collaboration",
          { signal: current.signal },
        );
        if (current !== request) return;
        const authorized = catalog.fluxerRoutes;
        if (
          verifiedViewer(catalog) !== viewer ||
          !authorized ||
          !Object.keys(authorized).length ||
          !retainsFluxerRoutes(Object.fromEntries(JSON.parse(grant)), authorized)
        ) {
          changed = true;
          setAccess("denied");
          return;
        }
        onVerifiedCatalog?.(catalog);
        confirm(onVerifiedCatalog ? grantKey(authorized) : grant);
        if (!document.hidden) setAccess("visible");
      } catch {
        if (current === request && !changed) setAccess("unavailable");
      } finally {
        window.clearTimeout(timer);
        if (current === request) request = undefined;
      }
    };
    const peer = sessionChannel();
    if (peer)
      peer.onmessage = (event) => {
        if (event.data !== "verify" || changed) return;
        hide();
        void verify(true);
      };
    const resume = () => void verify();
    const visibility = () => (document.hidden ? hide() : void verify());
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void verify();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", onShow);
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    if (document.hidden) hide();
    else if (attempt || previous.current !== grant) void verify();
    previous.current = grant;
    return () => {
      peer?.close();
      request?.abort();
      request = undefined;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
    };
  }, [
    started,
    grant,
    frame,
    onVerifiedCatalog,
    viewer,
    account,
    member,
    organizationId,
    api,
    refreshSession,
    attempt,
  ]);
  return {
    access: access === "visible" && verified !== grant ? "checking" : access,
    restore,
    verifyAgain: () => retry((n) => n + 1),
  };
}
