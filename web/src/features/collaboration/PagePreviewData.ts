import type { FeatureContext } from "../../feature-contract";
import type { PagePreview as Summary } from "../../../../packages/content/page-preview";
import { readPreview } from "./PreviewBatch";
export type PagePreview = Summary & { offline?: boolean };

export function previewFallback(value: PagePreview) {
  const count = value.messageReferences;
  if (!count) return "Página sem texto";
  return count === 1 ? "1 mensagem citada" : count + " mensagens citadas";
}

type Entry = {
  listeners: Set<(value: PagePreview) => void>;
  value: PagePreview;
  controller?: AbortController;
  revision?: string;
  pending?: boolean;
  retry?: ReturnType<typeof setTimeout>;
  failures?: number;
  disconnect?: () => void;
};
const scopes = new WeakMap<FeatureContext["session"], Map<string, Entry>>();
// Only live subscribers retain previews. Neither text nor Y.Doc enters the board.
export function subscribePagePreview(
  c: FeatureContext,
  id: string,
  notify: (value: PagePreview) => void,
) {
  let scope = scopes.get(c.session);
  if (!scope) {
    scope = new Map();
    scopes.set(c.session, scope);
  }
  const key = JSON.stringify([c.organizationId, c.bootstrap.membership.id, id]);
  let entry = scope.get(key);
  if (!entry) {
    entry = { listeners: new Set(), value: { state: "loading" } };
    scope.set(key, entry);
  }
  const current = entry;
  function publish(value: PagePreview) {
    current.value = value;
    for (const listener of current.listeners) listener(value);
  }
  function refresh(quiet = false) {
    if (!current.listeners.size) return;
    if (current.controller) {
      if (quiet) current.pending = true;
      return;
    }
    clearTimeout(current.retry);
    const known =
      quiet && current.value.state === "ready" ? current.revision : undefined;
    const controller = new AbortController();
    current.controller = controller;
    if (!quiet) publish({ state: "loading" });
    void readPreview(c, id, known, controller.signal)
      .then((item) => {
        if (controller.signal.aborted) return;
        current.failures = 0;
        if (!item) {
          current.revision = undefined;
          publish({ state: "unavailable" });
          return;
        }
        if (known && item.revision === known && !item.preview) {
          if (current.value.offline)
            publish({ ...current.value, offline: false });
          return;
        }
        current.revision =
          item.preview?.state === "ready" ? item.revision : undefined;
        publish(item.preview ?? { state: "unavailable" });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error?.code === "NETWORK_ERROR") {
          offline();
          const attempt = current.failures ?? 0;
          current.failures = Math.min(attempt + 1, 4);
          current.retry = setTimeout(
            () => {
              if (typeof document === "undefined" || !document.hidden)
                refresh(true);
            },
            Math.min(1000 * 3 ** attempt, 30000),
          );
          return;
        }
        current.revision = undefined;
        publish({ state: "unavailable" });
      })
      .finally(() => {
        if (current.controller !== controller) return;
        current.controller = undefined;
        if (current.pending) {
          current.pending = false;
          refresh(true);
        }
      });
  }
  function offline() {
    if (!current.value.offline) publish({ ...current.value, offline: true });
  }
  if (!current.listeners.size && typeof window !== "undefined") {
    const resume = () => {
      if (!document.hidden) refresh(true);
    };
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    const timer = window.setInterval(resume, 60000);
    current.disconnect = () => {
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      window.clearInterval(timer);
    };
  }
  current.listeners.add(notify);
  notify(current.value);
  if (current.value.state === "loading") refresh();
  let released = false;
  return {
    refresh: () => refresh(),
    invalidate: () => refresh(true),
    release() {
      if (released) return;
      released = true;
      current.listeners.delete(notify);
      if (!current.listeners.size) {
        current.disconnect?.();
        clearTimeout(current.retry);
        current.controller?.abort();
        scope!.delete(key);
        current.value = { state: "unavailable" };
      }
    },
  };
}
