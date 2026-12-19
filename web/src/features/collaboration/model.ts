import { maxUpdateBytes } from "../../../../packages/contracts/collaboration";
import type { Batch, Journal } from "./DraftJournal";
import * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import type {
  Catalog as SharedCatalog,
  CollaborationPlugin,
  RoomKind,
  Room,
} from "../../../../packages/contracts/collaboration";
export { roomPlugin as pluginFor } from "../../../../packages/contracts/collaboration";
export type {
  Room,
  Message,
  Detail,
  RoomKind as Kind,
} from "../../../../packages/contracts/collaboration";
export type Catalog = SharedCatalog & { fluxerOrigin?: string };
export { pluginNames as plugins } from "./metadata";
export const kinds = {
  channel: "Canais",
  dm: "Mensagens diretas",
  page: "Páginas",
  board: "Quadros",
} satisfies Record<RoomKind, string>;
export type Open = (id: string, messageId?: string) => void;
export function canManageRoom(c: FeatureContext, room: Room) {
  return (
    room.kind !== "dm" &&
    (!!room.personal || c.bootstrap.membership.orgRole === "OWNER")
  );
}
export function service(c: FeatureContext) {
  const base = "/organizations/" + c.organizationId + "/collaboration";
  return {
    async get<T>(path = "", signal?: AbortSignal) {
      return (await c.api<T>(base + path, { signal })).data;
    },
    async post<T = { id: string }>(path: string, body: unknown, key?: string) {
      return (await c.api<T>(base + path, { method: "POST", body, key })).data;
    },
  };
}
export function encode(bytes: Uint8Array) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
export function hydrate(doc: Y.Doc, updates: string[]) {
  for (const update of updates)
    Y.applyUpdate(
      doc,
      Uint8Array.from(atob(update), (v) => v.charCodeAt(0)),
      "remote",
    );
}
// Keep an unacknowledged batch immutable across retries. Later edits wait behind it.
export type Outbox = {
  queued: Uint8Array[];
  batches?: Batch[];
  review?: boolean;
};
const recovery = new WeakMap<FeatureContext["session"], Map<string, Outbox>>();
export function outbox(c: FeatureContext, room: string) {
  let pending = recovery.get(c.session);
  if (!pending) {
    pending = new Map();
    recovery.set(c.session, pending);
  }
  const key = seenKey(c, room);
  if (!pending.has(key)) pending.set(key, { queued: [] });
  return pending.get(key)!;
}
export function writer(
  send: (data: string, key: string) => Promise<unknown>,
  status: (state: "saving" | "saved" | "error") => void,
  box: Outbox = { queued: [] },
  journal?: Journal,
  backup?: (
    state: "pending" | "protected" | "limited" | "review" | "clear",
  ) => void,
) {
  const queued = box.queued;
  const batches = (box.batches ??= []);
  const saving = new Map<string, Promise<boolean>>();
  let busy = false,
    closed = false,
    timer: ReturnType<typeof setTimeout> | undefined;
  // Metadata for a new field/view must follow its document batch. Later typing
  // should not keep an already acknowledged batch waiting.
  const waiters = new Map<string, Set<(ok: boolean) => void>>();
  function settle(ok: boolean, key?: string) {
    for (const [id, listeners] of waiters) {
      if (key && id !== key) continue;
      for (const resolve of listeners) resolve(ok);
      waiters.delete(id);
    }
  }
  let blocked = false;
  function stage(batch: Batch) {
    if (!journal || saving.has(batch.key)) return;
    const saved = journal.put(batch).then(
      () => true,
      () => false,
    );
    saving.set(batch.key, saved);
    void saved.then((ok) => {
      if (closed || !saving.has(batch.key)) return;
      if (!ok) blocked = true;
      if (!queued.length && batches.at(-1) === batch)
        backup?.(blocked ? "limited" : box.review ? "review" : "protected");
    });
  }
  function collect() {
    clearTimeout(timer);
    timer = undefined;
    if (!queued.length) return;
    // Keep Yjs transactions intact. Coalescing two valid updates must not
    // produce a single payload over the server limit.
    function enqueue(updates: Uint8Array[]) {
      const merged =
        updates.length === 1 ? updates[0] : Y.mergeUpdates(updates);
      if (merged.length > maxUpdateBytes && updates.length > 1) {
        const half = Math.floor(updates.length / 2);
        enqueue(updates.slice(0, half));
        enqueue(updates.slice(half));
        return;
      }
      const batch = { data: encode(merged), key: crypto.randomUUID() };
      batches.push(batch);
      stage(batch);
    }
    enqueue(queued.splice(0));
  }
  async function flush() {
    collect();
    if (busy || closed || box.review || !batches.length) return;
    busy = true;
    const flight = batches[0];
    try {
      stage(flight);
      if (saving.has(flight.key)) await saving.get(flight.key);
      if (closed) return;
      await send(flight.data, flight.key);
      if (batches[0] === flight) batches.shift();
      settle(true, flight.key);
      saving.delete(flight.key);
      if (journal)
        await journal.ack(flight.key).catch(() => {
          blocked = true;
        });
      busy = false;
      if (!closed) {
        if (batches.length || queued.length) void flush();
        else {
          status("saved");
          backup?.("clear");
        }
      }
    } catch (e) {
      settle(false);
      busy = false;
      const code = (e as { code?: string })?.code;
      if (code && code !== "NETWORK_ERROR" && code !== "INVALID_RESPONSE")
        box.review = true;
      if (!closed) {
        status("error");
        if (box.review) backup?.(blocked ? "limited" : "review");
      }
    }
  }
  return {
    push(update: Uint8Array, origin: unknown) {
      if (origin === "remote" || closed) return;
      queued.push(update);
      status(box.review ? "error" : "saving");
      backup?.("pending");
      timer ??= setTimeout(flush, 165);
    },
    flush,
    retry() {
      box.review = false;
      status("saving");
      void flush();
    },
    recover(doc: Y.Doc, stored: Batch[] = []) {
      const existing = new Set(batches.map((b) => b.key));
      const restored = stored.filter((b) => !existing.has(b.key));
      batches.unshift(...restored);
      if (restored.length) box.review = true;
      for (const b of batches) {
        hydrate(doc, [b.data]);
        stage(b);
      }
      for (const u of queued) Y.applyUpdate(doc, u, "remote");
      if (box.review) {
        status("error");
        backup?.("review");
        return;
      }
      if (batches.length || queued.length) {
        status("saving");
        void flush();
      }
    },
    acknowledged(): Promise<boolean> {
      if (closed || box.review) return Promise.resolve(false);
      collect();
      const target = batches.at(-1);
      if (!target) return Promise.resolve(true);
      const result = new Promise<boolean>((resolve) => {
        let listeners = waiters.get(target.key);
        if (!listeners) waiters.set(target.key, (listeners = new Set()));
        listeners.add(resolve);
      });
      void flush();
      return result;
    },
    dirty: () => !!batches.length || queued.length > 0,
    close() {
      closed = true;
      settle(false);
      clearTimeout(timer);
      if (journal) {
        collect();
        journal.close();
      }
    },
  };
}

export function seenKey(c: FeatureContext, roomId: string) {
  return [
    "orgmap",
    "seen",
    c.organizationId,
    c.bootstrap.membership.id,
    roomId,
  ].join(":");
}
export function hasUnread(room: Room) {
  return !!room.hasUnread;
}
