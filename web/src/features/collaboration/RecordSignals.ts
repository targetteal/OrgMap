import type { Doc } from "yjs";

// Open records share their root page's authorized event stream. The signal
// carries no document identifiers, and every read rechecks the entire path.
const subscriptions = new WeakMap<Doc, Set<() => void>>();

export function onRecordChange(root: Doc, refresh: () => void) {
  const listeners = subscriptions.get(root) ?? new Set<() => void>();
  subscriptions.set(root, listeners);
  listeners.add(refresh);
  return () => {
    listeners.delete(refresh);
    if (!listeners.size && subscriptions.get(root) === listeners)
      subscriptions.delete(root);
  };
}

export function signalRecordChange(root: Doc) {
  subscriptions.get(root)?.forEach((refresh) => refresh());
}
