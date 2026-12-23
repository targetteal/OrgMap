import * as Y from "yjs";
import { hydrate, writer, type Outbox } from "./model";
import type { Batch, Journal } from "./DraftJournal";
import type { BackupState } from "./DraftNotice";

export type RecordSnapshot = { updates: string[]; revision: string; locked?: boolean };
export type RecordView =
  | { state: "loading" | "error" }
  | { state: "unavailable"; hasDraft: boolean }
  | { state: "ready"; doc: Y.Doc; locked?: boolean };

const inaccessible = new Set([
  "ACTION_DENIED",
  "RESOURCE_NOT_FOUND",
  "MODULE_DISABLED",
  "ORG_CREDENTIAL_REQUIREMENT_UNMET",
  "UNAUTHENTICATED",
  "CSRF_INVALID",
]);

function errorCode(error: unknown) {
  return (error as { code?: string } | null)?.code;
}

export function connectRecord({
  read,
  send,
  parentAcknowledged,
  pendingOnClose,
  reportSave,
  publish,
  status,
  backup,
  box,
  journal,
}: {
  read: (
    revision: string | undefined,
    signal: AbortSignal,
  ) => Promise<RecordSnapshot>;
  send: (data: string, key: string) => Promise<unknown>;
  parentAcknowledged: () => Promise<boolean>;
  pendingOnClose?: () => void;
  reportSave?: (state: "saved" | "saving" | "error") => void;
  publish: (view: RecordView) => void;
  status: (state: "saving" | "saved" | "error") => void;
  backup: (state: BackupState) => void;
  box: Outbox;
  journal: Journal;
}) {
  const doc = new Y.Doc();
  const controller = new AbortController();
  const { signal } = controller;
  let revision: string | undefined;
  let ready = false;
  let locked = false;
  let reading: Promise<void> | undefined;
  let pendingRead = false;
  let missing = 0;
  const updates = writer(
    async (data, key) => {
      try {
        await send(data, key);
      } catch (error) {
        const code = errorCode(error);
        if (code === "ACTION_DENIED") void refresh();
        else if (inaccessible.has(code ?? "")) revoke();
        throw error;
      }
    },
    (state) => {
      reportSave?.(state);
      if (!signal.aborted) status(state);
    },
    box,
    journal,
    (state) => {
      if (!signal.aborted) backup(state);
    },
  );

  function revoke() {
    if (signal.aborted) return;
    controller.abort();
    const hasDraft = updates.dirty();
    if (hasDraft) {
      box.review = true;
      reportSave?.("error");
      pendingOnClose?.();
    }
    doc.off("update", updates.push);
    updates.close();
    publish({ state: "unavailable", hasDraft });
    doc.destroy();
  }

  async function pull() {
    try {
      // The parent update can still be in its debounce window when a freshly
      // added row is opened. Wait for it before resolving the body.
      if (!ready) await parentAcknowledged();
      if (signal.aborted) return;
      const next = await read(revision, signal);
      if (signal.aborted) return;
      hydrate(doc, next.updates);
      if (!ready) {
        let saved: Batch[] = [];
        try {
          saved = await journal.restore();
        } catch (error) {
          if (signal.aborted) return;
          if (
            (error as Error)?.message === "DRAFT_AUTH_CHANGED" ||
            inaccessible.has(errorCode(error) ?? "")
          ) {
            revoke();
            return;
          }
        }
        if (signal.aborted) return;
        doc.on("update", updates.push);
        ready = true;
        updates.recover(doc, saved);
        locked = !!next.locked;
        publish({ state: "ready", doc, ...(locked ? { locked } : {}) });
      } else {
        if (locked !== !!next.locked) {
          locked = !!next.locked;
          publish({ state: "ready", doc, ...(locked ? { locked } : {}) });
        }
        if (!locked && updates.dirty()) void updates.flush();
      }
      revision = next.revision;
    } catch (error) {
      if (signal.aborted) return;
      const code = errorCode(error);
      if (code === "RESOURCE_NOT_FOUND" && !ready && ++missing <= 3) return;
      if (inaccessible.has(code ?? "")) revoke();
      else if (!ready) publish({ state: "error" });
    }
  }

  function refresh() {
    if (signal.aborted) return Promise.resolve();
    if (reading) {
      pendingRead = true;
      return reading;
    }
    reading = pull().finally(() => {
      reading = undefined;
      if (pendingRead) {
        pendingRead = false;
        void refresh();
      }
    });
    return reading;
  }

  return {
    refresh,
    retry() {
      if (signal.aborted) return;
      if (ready) updates.retry();
      void refresh();
    },
    acknowledged: updates.acknowledged,
    dirty: updates.dirty,
    close() {
      if (signal.aborted) return;
      controller.abort();
      doc.off("update", updates.push);
      doc.destroy();
      // On a quick close, finish the last batch while keeping the durable
      // copy until the server acknowledges it.
      if (!updates.dirty()) return updates.close();
      if (box.review) {
        pendingOnClose?.();
        return updates.close();
      }
      void updates
        .acknowledged()
        .then((confirmed) => {
          reportSave?.(confirmed ? "saved" : "error");
          if (!confirmed) {
            box.review = true;
            pendingOnClose?.();
          }
        })
        .finally(updates.close);
    },
  };
}
