import type { FeatureContext } from "../../feature-contract";
import type { Session } from "../../api";

export type Batch = { key: string; data: string };
export type Journal = {
  restore: () => Promise<Batch[]>;
  put: (batch: Batch) => Promise<void>;
  ack: (key: string) => Promise<void>;
  close: () => void;
};
type RecordRow = {
  key: string;
  owner: string;
  scope: string;
  expires: number;
  iv: Uint8Array<ArrayBuffer>;
  body: ArrayBuffer;
  order?: number;
};
const lifetime = 7 * 24 * 3600 * 1000;
const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text);
const storeName = "pending";

export async function draftScope(c: FeatureContext, room: string) {
  const session = c.session;
  if (!session.csrfToken || !session.account.id || !c.bootstrap.membership.id)
    throw Error("NO_SCOPE");
  const salt = bytes(
    JSON.stringify([
      "orgmap-draft-v1",
      session.account.id,
      c.organizationId,
      c.bootstrap.membership.id,
      room,
    ]),
  );
  const root = await crypto.subtle.importKey(
    "raw",
    bytes(session.csrfToken),
    "HKDF",
    false,
    ["deriveKey", "deriveBits"],
  );
  const settings = { name: "HKDF", hash: "SHA-256", salt };
  const key = await crypto.subtle.deriveKey(
    { ...settings, info: bytes("payload") },
    root,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const index = await crypto.subtle.deriveBits(
    { ...settings, info: bytes("lookup") },
    root,
    256,
  );
  return {
    key,
    scope: Array.from(new Uint8Array(index), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join(""),
  };
}

type Scope = Awaited<ReturnType<typeof draftScope>>;
function params(row: Omit<RecordRow, "body">) {
  return {
    name: "AES-GCM",
    iv: row.iv,
    additionalData: bytes(
      JSON.stringify([row.key, row.scope, row.owner, row.expires]),
    ),
  };
}
export async function sealDraft(
  scope: Scope,
  owner: string,
  batch: Batch,
): Promise<RecordRow> {
  const row = {
    key: batch.key,
    owner,
    scope: scope.scope,
    expires: Date.now() + lifetime,
    iv: crypto.getRandomValues(new Uint8Array(12)),
  };
  return {
    ...row,
    body: await crypto.subtle.encrypt(
      params(row),
      scope.key,
      bytes(batch.data),
    ),
  };
}
export async function openDraft(scope: Scope, row: RecordRow): Promise<Batch> {
  if (scope.scope !== row.scope || row.expires <= Date.now())
    throw Error("DRAFT_SCOPE");
  const plain = await crypto.subtle.decrypt(params(row), scope.key, row.body);
  return { key: row.key, data: new TextDecoder().decode(plain) };
}
function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("orgmap-drafts-v1", 1);
    req.onupgradeneeded = () => {
      const table = req.result.createObjectStore(storeName, {
        keyPath: "order",
        autoIncrement: true,
      });
      table.createIndex("scope", "scope");
      table.createIndex("key", "key", { unique: true });
      table.createIndex("expires", "expires");
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error("DRAFT_DB_BLOCKED"));
    req.onsuccess = () => resolve(req.result);
  });
}
function transaction<T>(
  db: IDBDatabase,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
) {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const request = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? Error("DRAFT_STORAGE"));
  });
}
export function draftJournal(c: FeatureContext, room: string): Journal {
  const owner = crypto.randomUUID();
  let unlock!: () => void;
  const held = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  const locked = new Set<string>();
  function claim(name: string) {
    if (locked.has(name)) return Promise.resolve(true);
    return new Promise<boolean>((resolve, reject) => {
      navigator.locks
        .request(
          "orgmap-draft:" + name,
          { ifAvailable: true },
          async (lock) => {
            if (!lock) {
              resolve(false);
              return;
            }
            locked.add(name);
            resolve(true);
            await held;
          },
        )
        .catch(reject);
    });
  }
  let db: IDBDatabase | undefined, scope: Scope | undefined;
  let closed = false;
  const known = new Set<string>();
  let pending = Promise.resolve();
  function enqueue(action: () => Promise<void>) {
    const op = pending.then(action);
    pending = op.catch(() => {});
    return op;
  }
  return {
    async restore() {
      scope = await draftScope(c, room);
      if (!(await claim(owner))) throw Error("DRAFT_BUSY");
      if (closed) return [];
      db ??= await database();
      if (closed) {
        db.close();
        return [];
      }
      const rows = await transaction(db, (table) => {
        const expired = table
          .index("expires")
          .openKeyCursor(IDBKeyRange.upperBound(Date.now()));
        expired.onsuccess = () => {
          const cursor = expired.result;
          if (cursor) {
            table.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
        return table.index("scope").getAll(scope!.scope) as IDBRequest<
          RecordRow[]
        >;
      });
      if (closed || !rows.length) return [];
      const { data } = await c.api<Session>("/me");
      if (
        data.csrfToken !== c.session.csrfToken ||
        data.account.id !== c.session.account.id ||
        !data.organizations.some(
          (o) =>
            o.id === c.organizationId &&
            o.memberId === c.bootstrap.membership.id,
        )
      )
        throw Error("DRAFT_AUTH_CHANGED");
      if (closed) return [];
      const saved: Batch[] = [];
      for (const group of new Set(rows.map((r) => r.owner))) {
        if (closed) return [];
        await claim(group);
      }
      // Check again after locking. A prior owner could have received an acknowledgement.
      const current = await transaction(
        db,
        (table) =>
          table.index("scope").getAll(scope!.scope) as IDBRequest<RecordRow[]>,
      );
      for (const row of current) {
        if (closed) return [];
        if (!locked.has(row.owner) || row.expires <= Date.now()) continue;
        saved.push(await openDraft(scope, row));
        known.add(row.key);
      }
      return saved;
    },
    put(batch) {
      return enqueue(async () => {
        if (known.has(batch.key)) return;
        if (!db || !scope || !locked.has(owner))
          throw Error("NO_DRAFT_STORAGE");
        const record = await sealDraft(scope, owner, batch);
        await transaction(db, (table) => table.add(record));
        known.add(batch.key);
      });
    },
    ack(key) {
      return enqueue(async () => {
        if (!db || !known.has(key)) return;
        await transaction(db, (table) => {
          const req = table.index("key").get(key);
          req.onsuccess = () => {
            const record = req.result as RecordRow | undefined;
            if (
              record &&
              record.scope === scope?.scope &&
              locked.has(record.owner)
            )
              table.delete(record.order!);
          };
          return req;
        });
        known.delete(key);
      });
    },
    close() {
      closed = true;
      void pending.finally(() => {
        db?.close();
        unlock();
      });
    },
  };
}
