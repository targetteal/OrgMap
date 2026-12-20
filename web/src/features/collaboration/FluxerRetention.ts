import { useCallback, useEffect, useState } from "react";
import type { Catalog } from "./model";
import { retainsFluxerRoutes } from "./FluxerRoutes";
import { verifiedViewer, watchChannelSession } from "./FluxerSession";

// Only keep the information needed to preserve a single iframe. In particular,
// this is never the catalog used to render a page, board or conversation.
export const retentionMs = 60_000;
type Grant = {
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

export function includesChannels(catalog: Catalog, grant: Grant) {
  if (!catalog.enabled.includes("chat")) return false;
  const ids = new Set(
    catalog.rooms.filter((r) => r.kind === "channel").map((r) => r.id),
  );
  return Object.keys(grant.routes).every((id) => ids.has(id));
}

export function sameConversationAccess(previous: Grant, current: Grant) {
  return (
    previous.viewer === current.viewer &&
    previous.origin === current.origin &&
    retainsFluxerRoutes(previous.routes, current.routes)
  );
}

export function useFluxerRetention() {
  const [held, hold] = useState<Grant>();
  const [generation, replace] = useState(0);
  const discard = useCallback(() => hold(undefined), []);
  useEffect(() => {
    if (!held) return;
    const timer = window.setTimeout(discard, retentionMs);
    const unsubscribe = watchChannelSession(discard);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [held, discard]);

  function accept(catalog: Catalog, chat: boolean, displayed?: Grant) {
    const previous = held ?? displayed;
    if (!previous) return;
    if (!chat) {
      if (!includesChannels(catalog, previous)) discard();
      return;
    }
    const fresh = channelGrant(catalog);
    if (!fresh || !sameConversationAccess(previous, fresh))
      replace((n) => n + 1);
    discard();
  }

  return { held, hold, discard, accept, generation };
}
