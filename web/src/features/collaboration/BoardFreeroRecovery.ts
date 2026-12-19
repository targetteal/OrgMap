import { draftJournal, type Batch } from "./DraftJournal";
import { encode } from "./model";
import type { FeatureContext } from "../../feature-contract";

export type DrawingCopy = Batch & { name?: string };
// Separate scope: a Freero snapshot must never enter the legacy room update queue.
export function nativeRecovery(context: FeatureContext, roomId: string) {
  const journal = draftJournal(context, "freero-v1:" + roomId);
  // Keep named snapshots separate from rolling autosaves. Both the name
  // and the drawing are sealed by the journal, never part of a lookup key.
  const versions = draftJournal(context, "freero-versions-v1:" + roomId);
  let available = false;
  let current: string | undefined;
  let tail = Promise.resolve();
  function queue(action: () => Promise<void>) {
    const next = tail.then(action);
    tail = next.catch(() => {});
    return next;
  }
  return {
    async restore(): Promise<DrawingCopy[]> {
      const autosaves = await journal.restore();
      let named: DrawingCopy[] = [];
      try {
        named = (await versions.restore()).map((row) => {
          const { name, data } = JSON.parse(row.data);
          if (typeof name !== "string" || !name || typeof data !== "string")
            throw Error("VERSION_INVALID");
          return { key: row.key, name, data };
        });
        available = true;
      } catch {
        // A broken version store must not hide working drafts.
        available = false;
      }
      return [...autosaves, ...named].sort((a, b) =>
        a.key.localeCompare(b.key),
      );
    },
    get canSaveVersion() {
      return available;
    },
    pin(name: string, bytes: Uint8Array) {
      return queue(async () => {
        if (!available || !name.trim() || name.length > 80)
          throw Error("VERSION_UNAVAILABLE");
        await versions.put({
          key: Date.now() + ":" + crypto.randomUUID(),
          data: JSON.stringify({ name, data: encode(bytes) }),
        });
      });
    },
    select(batch: DrawingCopy) {
      const bytes = Uint8Array.from(atob(batch.data), (c) => c.charCodeAt(0));
      current = batch.name ? undefined : batch.key;
      return bytes;
    },
    write(bytes: Uint8Array) {
      return queue(async () => {
        const key = Date.now() + ":" + crypto.randomUUID();
        // Never retire the last usable copy until the next transaction commits.
        await journal.put({ key, data: encode(bytes) });
        const prior = current;
        current = key;
        if (prior) await journal.ack(prior);
      });
    },
    detach() {
      return queue(async () => {
        current = undefined;
      });
    },
    remove(row: DrawingCopy) {
      return (row.name ? versions : journal).ack(row.key);
    },
    discard() {
      return queue(async () => {
        if (current) await journal.ack(current);
        current = undefined;
      });
    },
    close() {
      void tail.then(() => {
        journal.close();
        versions.close();
      });
    },
  };
}
