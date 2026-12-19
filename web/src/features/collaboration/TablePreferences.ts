import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  changedSettings,
  emptyPreferences,
  type TableChange,
  type TablePreferences,
} from "../../../../packages/contracts/table-preferences";
import type { FeatureContext } from "../../feature-contract";
import { collectionStore, childMap } from "./CollectionData";
import type { Doc } from "yjs";
import { service } from "./model";

type Transport = {
  removed?: (column: string) => boolean;
  read: () => Promise<TablePreferences>;
  save: (change: TableChange, key: string) => Promise<TablePreferences>;
};
type Status = "loading" | "ready" | "saving" | "error";
// One queue per view for the lifetime of the open page. Switching tabs never
// races a previous view's save, even if the network response is delayed.
export function preferenceQueue(transport?: Transport) {
  let saved = emptyPreferences(),
    skipped = false,
    busy = false,
    failed = false,
    loaded = !transport;
  const pending: { change: TableChange; key: string }[] = [];
  const listeners = new Set<() => void>();
  function snapshot() {
    const settings = pending.reduce(
      (layout, item) => changedSettings(layout, item.change),
      saved as ReturnType<typeof changedSettings>,
    );
    const status: Status = failed
      ? "error"
      : pending.length
        ? "saving"
        : !loaded
          ? "loading"
          : "ready";
    return { settings, status, skipped };
  }
  let current = snapshot();
  function publish() {
    current = snapshot();
    listeners.forEach((fn) => fn());
  }
  async function flush(refresh = false) {
    if (!transport || busy) return;
    const retrying = failed && pending.length > 0;
    failed = false;
    busy = true;
    publish();
    try {
      if (refresh && !pending.length) {
        const incoming = await transport.read();
        if (incoming.version >= saved.version) saved = incoming;
        loaded = true;
      }
      while (pending.length) {
        const item = pending[0];
        if (transport.removed?.(item.change.column)) {
          skipped = true;
          pending.shift();
          continue;
        }
        const next = await transport.save(item.change, item.key);
        if (next.version >= saved.version) saved = next;
        loaded = true;
        pending.shift();
        publish();
        if (retrying && !pending.length) {
          // A replayed idempotency receipt may predate another device's edit.
          const incoming = await transport.read();
          if (incoming.version >= saved.version) saved = incoming;
        }
      }
    } catch {
      failed = true;
    } finally {
      busy = false;
      publish();
    }
  }
  return {
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    get: () => current,
    refresh: () => flush(true),
    change(change: TableChange) {
      if (transport) {
        const last = pending.at(-1);
        if (
          pending.length > 1 &&
          last?.change.column === change.column &&
          last.change.kind === change.kind
        )
          pending.pop();
        pending.push({ change, key: crypto.randomUUID() });
      } else
        saved = {
          ...changedSettings(saved, change),
          version: saved.version + 1,
        };
      publish();
      if (!failed) void flush();
    },
    dismiss() {
      skipped = false;
      publish();
    },
    copyFrom(settings: ReturnType<typeof changedSettings>) {
      for (const [column, value] of Object.entries(settings.widths))
        this.change({ column, kind: "width", value });
      for (const [column, value] of Object.entries(settings.calculations))
        this.change({ column, kind: "calculation", value });
    },
    discard() {
      if (!failed) return;
      pending.splice(0);
      void flush(true);
    },
  };
}
export function pageTablePreferences(
  doc: Doc,
  c?: FeatureContext,
  roomId?: string,
  acknowledged?: { current: () => Promise<boolean> },
) {
  const cache = new Map<string, ReturnType<typeof preferenceQueue>>();
  const client = c && roomId ? service(c) : undefined;
  return (collectionId: string, view: string) => {
    const path =
      "/rooms/" +
      roomId +
      "/tables/" +
      collectionId +
      "/" +
      view +
      "/preferences";
    let queue = cache.get(path);
    if (!queue) {
      queue = preferenceQueue(
        client && {
          removed: (column) =>
            !["name", "status", "period"].includes(column) &&
            !childMap(collectionStore(doc).get(collectionId), "fields")?.has(
              column,
            ),
          read: () => client.get<TablePreferences>(path),
          save: async (change, key) => {
            if (acknowledged && !(await acknowledged.current()))
              throw Error("Document pending");
            return client.post<TablePreferences>(path, change, key);
          },
        },
      );
      cache.set(path, queue);
    }
    return queue;
  };
}
export const TableScope = createContext<ReturnType<
  typeof pageTablePreferences
> | null>(null);
export function usePreferences(collectionId: string, view: string) {
  const scope = useContext(TableScope);
  const queue = useMemo(
    () => scope?.(collectionId, view) ?? preferenceQueue(),
    [scope, collectionId, view],
  );
  const snapshot = useSyncExternalStore(queue.subscribe, queue.get, queue.get);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void queue.refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [queue]);
  return {
    ...snapshot,
    change: queue.change,
    retry: queue.refresh,
    discard: queue.discard,
    dismiss: queue.dismiss,
  };
}
