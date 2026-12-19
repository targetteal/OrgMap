import { draftJournal } from "./DraftJournal";
import * as Y from "yjs";
import { encode, hydrate, service } from "./model";
import type { DrawingWorkshopFrame } from "../../../../packages/contracts/workshop-rounds";
import type { FeatureContext } from "../../feature-contract";

type Snapshot = { revision: string; snapshot: string | null };
type Response = Snapshot | { revision: string; unchanged: true };
export type Drawing = { revision: string; bytes: Uint8Array };
const limit = 16 * 1024 * 1024;
const code = (err: unknown) => (err as { code?: string })?.code;
export const deniedDrawing = (err: unknown) =>
  /FORBIDDEN|NOT_FOUND|DENIED|UNAUTHENTICATED|PERMISSION|REVOKED|DISABLED/.test(
    code(err) ?? "",
  );

export function drawingService(ctx: FeatureContext, room: string) {
  const api = service(ctx);
  const roomPath = "/rooms/" + encodeURIComponent(room);
  const path = roomPath + "/drawing";
  async function sourceUpdates(signal: AbortSignal) {
    const data = await api.get<{ updates: string[]; revision: string }>(roomPath, signal);
    if (!Array.isArray(data.updates) || !/^[a-f0-9]{64}$/.test(data.revision))
      throw Error("Invalid board");
    return data;
  }
  async function read(signal: AbortSignal, since?: string) {
    const data = await api.get<Response>(
      path + (since ? "?since=" + encodeURIComponent(since) : ""),
      signal,
    );
    if ("unchanged" in data && data.revision === since) return undefined;
    if ("snapshot" in data) {
      if (data.snapshot === null && data.revision === "0") return null;
      return decode(data);
    }
    throw Error("Invalid drawing");
  }
  function decode(data: Snapshot): Drawing {
    if (
      !data.snapshot ||
      data.snapshot.length > 4 * Math.ceil(limit / 3) ||
      data.revision === "0"
    )
      throw Error("Invalid drawing");
    const bytes = Uint8Array.from(atob(data.snapshot), (c) => c.charCodeAt(0));
    if (!bytes.length || bytes.length > limit) throw Error("Invalid drawing");
    return { bytes, revision: data.revision };
  }
  const historyPath = path + "/history";
  const versionPath = (revision: string) => {
    if (!/^[1-9]\d*$/.test(revision)) throw Error("Invalid version");
    return historyPath + "/" + revision;
  };
  async function history(signal: AbortSignal) {
    return api.get<{
      revision: string;
      canRestore: boolean;
      items: { revision: string; authorId: string | null; at: string | null }[];
    }>(historyPath, signal);
  }
  async function version(revision: string, signal: AbortSignal) {
    const data = await api.get<Snapshot>(versionPath(revision), signal);
    if (data.revision !== revision) throw Error("Invalid version");
    return decode(data);
  }
  async function restoreVersion(version: string, revision: string) {
    return api.post<{ revision: string }>(versionPath(version) + "/restore", {
      revision,
    });
  }
  async function write(revision: string, bytes: Uint8Array, sourceRevision?: string) {
    if (!bytes.length || bytes.length > limit) throw Error("Invalid size");
    return (
      await api.post<{ revision: string }>(path, {
        revision,
        update: encode(bytes),
        ...(sourceRevision ? { sourceRevision } : {}),
      })
    ).revision;
  }
  async function create(
    seed: Uint8Array,
    sourceRevision: string,
    signal: AbortSignal,
  ): Promise<Drawing> {
    try {
      const revision = await write("0", seed, sourceRevision);
      return { revision, bytes: seed };
    } catch (e) {
      if (code(e) !== "VERSION_CONFLICT") throw e;
      // Another participant won first-write. Never apply our independent seed.
      const winner = await read(signal);
      if (!winner) throw e;
      return winner;
    }
  }
  const files = "/organizations/" + ctx.organizationId + "/platform";
  async function uploadImage(blob: Blob, personal: boolean) {
    const resource = personal
      ? "drawing-private-image/" + ctx.bootstrap.membership.id
      : "drawing-board-image/" + encodeURIComponent(room);
    const bytes = await blob.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    const { data } = await ctx.api<{ id: string }>(files + "/resources/" + resource + "/uploads", {
      method: "POST",
      key: "freero-image:" + resource + ":" + blob.type + ":" + hash,
      expectedSessionCsrf: ctx.session.csrfToken,
      body: {
        name: "imagem." + imageExtension(blob.type),
        mime: blob.type,
        base64: encode(new Uint8Array(bytes)),
      },
    });
    return "orgmap-file:" + data.id;
  }
  async function readImage(ref: string) {
    if (!/^orgmap-file:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ref)) throw Error("Invalid image");
    const { data } = await ctx.api<{ base64: string; mime: string }>(
      files + "/files/" + ref.slice("orgmap-file:".length) + "/download",
      { expectedSessionCsrf: ctx.session.csrfToken },
    );
    if (!imageExtension(data.mime) || data.base64.length > 4 * Math.ceil(imageLimit / 3))
      throw Error("Unsupported image");
    return "data:" + data.mime + ";base64," + data.base64;
  }
  return {
    sourceUpdates,
    frames: (signal: AbortSignal) => api.get<{ frames: DrawingWorkshopFrame[] }>(path + "/frames", signal),
    uploadImage,
    readImage,
    read,
    history,
    version,
    restoreVersion,
    write,
    create,
    journal: () => draftJournal(ctx, "freero-team-v1:" + room),
  };
}
const imageLimit = 4 * 1024 * 1024;
function imageExtension(mime: string) {
  return new Map([
    ["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"], ["image/gif", "gif"], ["image/svg+xml", "svg"],
  ]).get(mime);
}

export async function replyToDrawingImage(
  api: DrawingService,
  port: MessagePort,
  data: { type?: string; requestId?: number; ref?: string; blob?: Blob; personal?: boolean },
  allowUpload: boolean,
) {
  if (!["image-read", "image-upload"].includes(data?.type ?? "")) return false;
  if (!Number.isSafeInteger(data.requestId)) return true;
  let value: string | undefined;
  try {
    if (data.type === "image-read" && typeof data.ref === "string")
      value = await api.readImage(data.ref);
    if (allowUpload && data.type === "image-upload" && data.blob instanceof Blob &&
      data.blob.size <= imageLimit && imageExtension(data.blob.type))
      value = await api.uploadImage(data.blob, data.personal === true);
  } catch {
    // The editor shows a failed upload or a placeholder for an unreadable file.
  }
  port.postMessage({ type: "image-result", requestId: data.requestId, value });
  return true;
}

export type DrawingService = ReturnType<typeof drawingService>;
export function syncDrawing(
  api: DrawingService,
  initial: Drawing,
  port: MessagePort,
  status: (text: string, dirty: boolean, recoverable: boolean, revision?: string) => void,
  revoked: () => void,
) {
  const abort = new AbortController();
  let revision = initial.revision;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false,
    stopped = false,
    conflict = false;
  let connected = false;
  let pendingRead = false;
  // Only deltas from the authenticated team port belong here. Pending
  // batches keep their original keys until the server accepts their union.
  type Entry = { bytes: Uint8Array; keys: string[]; sequence?: number };
  const stored = new Set<string>();
  let merging = 0;
  let firstEdit = 0;
  let flushHead = false;
  // A domain rejection is deterministic for this batch and revision. Keep
  // polling for access and peer edits without replaying the same rejected POST.
  let rejected = false;
  let queue: Entry[] = [];
  const journal = api.journal();
  let storage = true;
  let label = "Conectando…";
  function report(text: string) {
    label = text;
    const safe =
      queue.length > 0 &&
      queue.every((row) => row.keys.every((key) => stored.has(key)));
    status(
      safe && text === "Sem sincronizar" ? "Envio pendente" : text,
      !!queue.length,
      safe,
      revision,
    );
  }
  const restore = journal.restore().catch(() => {
    storage = false;
    return [];
  });
  function enqueue(bytes: Uint8Array, sequence?: number) {
    const key = crypto.randomUUID();
    const row = { bytes, keys: [key], sequence };
    rejected = false;
    queue.push(row);
    if (storage)
      void journal
        .put({ key, data: encode(bytes) })
        .then(() => {
          if (stopped) return;
          stored.add(key);
          report(label);
        })
        .catch(() => {
          storage = false;
        });
  }
  let requestId = 0;
  let barrier: ((ready: boolean) => void) | undefined;
  function stop() {
    barrier?.(false);
    stopped = true;
    clearTimeout(timer);
    abort.abort();
    journal.close();
    port.postMessage("disconnect");
    port.close();
  }
  function schedule(ms: number) {
    if (stopped || busy) return;
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  }
  async function run() {
    if (stopped || busy) return;
    busy = true;
    let delay = 1500;
    let countAtWrite = 0;
    try {
      if (conflict || rejected || !queue.length) {
        pendingRead = false;
        const remote = await api.read(
          abort.signal,
          conflict ? undefined : revision,
        );
        if (stopped) return;
        if (remote === null) {
          stop();
          revoked();
          return;
        }
        if (remote) {
          rejected = false;
          revision = remote.revision;
          if (conflict || queue.length) {
            conflict = true;
            // Replies are ordered with outgoing edits on this same port.
            port.postMessage({ type: "rebase", bytes: remote.bytes });
            return;
          }
          port.postMessage({ type: "update", bytes: remote.bytes });
        }
      } else {
        // Keep untrusted Yjs parsing in the sandbox. Freeze the prefix
        // while merging so newer edits remain queued behind this batch.
        if (!flushHead && queue.length > 1) {
          let size = 0;
          merging = 0;
          for (const entry of queue) {
            size += entry.bytes.length;
            if (size > limit || merging >= 256) break;
            merging++;
          }
          if (merging > 1) {
            port.postMessage({
              type: "merge",
              parts: queue.slice(0, merging).map((x) => x.bytes),
            });
            return;
          }
          merging = 0;
        }
        flushHead = false;
        const sent = queue[0];
        countAtWrite = queue.length;
        revision = await api.write(revision, sent.bytes);
        // Retrying the same Yjs delta is safe if the tab exits before ack.
        if (!stopped)
          for (const key of sent.keys)
            void journal
              .ack(key)
              .then(() => stored.delete(key))
              .catch(() => {});
        if (stopped) return;
        queue.shift();
        if (sent.sequence)
          port.postMessage({ type: "saved", sequence: sent.sequence });
      }
      busy = false;
      report(
        rejected ? "Envio recusado" : queue.length ? "Salvando…" : "Em equipe",
      );
      if (queue.length && !rejected) delay = 10;
      else if (pendingRead) delay = 0;
    } catch (e) {
      if (stopped) return;
      busy = false;
      if (deniedDrawing(e)) {
        stop();
        revoked();
        return;
      }
      if (code(e) === "DOMAIN_INVARIANT" && countAtWrite > 0) {
        // An undo may already have arrived during the rejected write.
        rejected = queue.length === countAtWrite;
        report(rejected ? "Envio recusado" : "Salvando…");
        schedule(rejected ? 1500 : 10);
        return;
      }
      conflict = code(e) === "VERSION_CONFLICT";
      report(conflict ? "Unindo edições…" : "Sem sincronizar");
      delay = conflict ? 100 : 4000;
    }
    schedule(delay);
  }
  // MessagePort buffers incoming edits while Web Locks establishes ownership.
  void restore.then((rows) => {
    if (stopped) return;
    port.onmessage = ({ data }) => {
      if (stopped) return;
      if (data?.type === "settled") {
        if (data.requestId !== requestId) return;
        barrier?.(!conflict && !queue.length && !rows.length && !stopped);
        return;
      }
      if (data?.type === "connected") {
        connected = true;
        if (!rows.length) {
          schedule(pendingRead ? 0 : 500);
          return;
        }
        for (const row of rows) stored.add(row.key);
        queue = rows.map((row) => ({
          bytes: Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0)),
          keys: [row.key],
        }));
        busy = conflict = true;
        report("Recuperando…");
        port.postMessage({
          type: "rebase",
          bytes: initial.bytes,
          pending: queue.map((x) => x.bytes),
        });
        return;
      }
      if (data?.type === "invalid" || data?.type === "resync") {
        stop();
        status("Falha ao sincronizar", true, false);
        return;
      }
      if (data?.type === "merged") {
        if (!busy || merging < 2) return;
        if (
          data.bytes instanceof Uint8Array &&
          data.bytes.length &&
          data.bytes.length <= limit
        ) {
          const sequence = queue[merging - 1].sequence;
          const keys = queue.splice(0, merging).flatMap((x) => x.keys);
          queue.unshift({ keys, bytes: data.bytes, sequence });
        }
        busy = false;
        merging = 0;
        flushHead = true;
        schedule(0);
        return;
      }
      if (data?.type === "rebased") {
        if (!busy || !conflict) return;
        busy = conflict = false;
      } else if (data?.type !== "update") return;
      if (!(data.bytes instanceof Uint8Array) || data.bytes.length > limit) {
        stop();
        status("Limite excedido", true, false);
        return;
      }
      if (data.type === "rebased") {
        queue = [
          {
            bytes: data.bytes,
            keys: queue.flatMap((x) => x.keys),
            sequence: data.sequence,
          },
        ];
        rows = [];
      } else enqueue(data.bytes, data.sequence);
      report("Salvando…");
      const now = performance.now();
      if (queue.length === 1) firstEdit = now;
      if (!conflict)
        schedule(Math.min(130, Math.max(0, firstEdit + 600 - now)));
    };
  });
  return Object.assign(stop, {
    // The stream only hints that a revision may be available. The conditional
    // GET still checks authorization and also covers missed or cross-worker hints.
    wake() {
      if (stopped) return;
      pendingRead = true;
      if (connected && !queue.length) schedule(0);
    },
    // Acknowledge all edits up to the frozen editor's last text commit
    // on the same ordered port used to publish deltas.
    settled(): Promise<boolean> {
      if (stopped || barrier || queue.length || conflict)
        return Promise.resolve(false);
      return new Promise((resolve) => {
        const timeout = setTimeout(() => barrier?.(false), 4000);
        barrier = (ok) => {
          clearTimeout(timeout);
          barrier = undefined;
          resolve(ok);
        };
        port.postMessage({ type: "settle", requestId: ++requestId });
      });
    },
    retry() {
      if (stopped || busy) return;
      rejected = false;
      report("Reconectando…");
      schedule(0);
    },
  });
}

// Compare deletion sets too. A delete-only edit need not advance a state vector.
// Do not hydrate the live room from here or replay its private pending batches.
export function matchesSavedBoard(doc: Y.Doc, updates: string[]) {
  const saved = new Y.Doc();
  try {
    hydrate(saved, updates);
    return Y.equalSnapshots(Y.snapshot(doc), Y.snapshot(saved));
  } finally {
    saved.destroy();
  }
}
