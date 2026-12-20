import { useSyncExternalStore } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { NotificationItem } from "./notification-presentation";

export type NotificationPage = { items: NotificationItem[]; locale?: string };
type Snapshot = { data?: NotificationPage; loading: boolean; error: string };
const empty: Snapshot = { loading: true, error: "" };

// The header and the notifications page belong to the same authenticated
// workspace. There is no persistent cache or cross-window broadcast of items.
function createFeed(api: FeatureContext["api"], endpoint: string) {
  const listeners = new Set<() => void>();
  let state = empty;
  let timer: number | undefined;
  let pending: AbortController | undefined;
  const publish = (next: Snapshot) => {
    state = next;
    listeners.forEach((notify) => notify());
  };
  const refresh = async () => {
    if (pending || !listeners.size) return;
    const request = new AbortController();
    pending = request;
    publish({ data: state.data, loading: true, error: "" });
    try {
      const { data } = await api<NotificationPage>(endpoint, {
        signal: request.signal,
      });
      if (!request.signal.aborted) publish({ data, loading: false, error: "" });
    } catch (error) {
      if (!request.signal.aborted)
        publish({
          data:
            (error as { code?: string } | null)?.code === "NETWORK_ERROR"
              ? state.data
              : undefined,
          loading: false,
          error: "notificationFailed",
        });
    } finally {
      if (pending === request) pending = undefined;
    }
  };
  const resume = () => {
    if (!document.hidden) void refresh();
  };
  const cancel = () => {
    pending?.abort();
    pending = undefined;
  };
  function subscribe(notify: () => void) {
    listeners.add(notify);
    if (listeners.size === 1) {
      window.addEventListener("focus", resume);
      window.addEventListener("online", resume);
      document.addEventListener("visibilitychange", resume);
      timer = window.setInterval(resume, 30_000);
    }
    void refresh();
    return () => {
      listeners.delete(notify);
      if (listeners.size) return;
      cancel();
      state = empty;
      window.clearInterval(timer);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }
  const confirmRead = (id: string) => {
    // An older GET must not turn the item back into an unread notification.
    if (!state.data) return;
    cancel();
    const readAt = new Date().toISOString();
    const items = state.data.items.map((item) =>
      item.id === id ? { ...item, readAt } : item,
    );
    publish({ data: { ...state.data, items }, loading: false, error: "" });
  };
  return { subscribe, snapshot: () => state, refresh, confirmRead };
}

type Feed = ReturnType<typeof createFeed>;
const feeds = new WeakMap<
  FeatureContext["bootstrap"],
  {
    scope: string;
    api: FeatureContext["api"];
    feed: Feed;
  }
>();
const disabled = {
  subscribe: () => () => {},
  snapshot: () => empty,
  refresh: async () => {},
  confirmRead: (_id: string) => {},
};

export function notificationScope(c: FeatureContext) {
  const { membership, authorizationRevision } = c.bootstrap;
  return JSON.stringify([
    c.organizationId,
    c.session?.account?.id,
    membership.id,
    membership.memberType,
    membership.orgRole,
    authorizationRevision,
  ]);
}

function feedFor(c: FeatureContext) {
  const scope = notificationScope(c);
  const current = feeds.get(c.bootstrap);
  if (current && current.scope === scope && current.api === c.api)
    return current.feed;
  const feed = createFeed(
    c.api,
    "/organizations/" + c.organizationId + "/platform/notifications",
  );
  feeds.set(c.bootstrap, { scope, api: c.api, feed });
  return feed;
}

export function useNotificationFeed(context: FeatureContext, enabled = true) {
  const feed = enabled ? feedFor(context) : disabled;
  const state = useSyncExternalStore(
    feed.subscribe,
    feed.snapshot,
    feed.snapshot,
  );
  return { ...state, refresh: feed.refresh, confirmRead: feed.confirmRead };
}
