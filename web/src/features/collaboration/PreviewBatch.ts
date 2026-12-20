import {
  previewBatchSize,
  type PreviewItem,
  type PreviewResult,
} from "../../../../packages/content/page-preview";
import type { FeatureContext } from "../../feature-contract";

type Request = {
  id: string;
  known?: string;
  signal: AbortSignal;
  resolve: (value: PreviewItem | undefined) => void;
  reject: (reason: unknown) => void;
};
type Queue = {
  waiting: Request[];
  active: number;
  timer?: ReturnType<typeof setTimeout>;
};
const sessions = new WeakMap<FeatureContext["session"], Map<string, Queue>>();

// The preview refresh and a click on the same card can share a batch.
// Ask for a full preview unless every reader has the same revision.
function batchPages(pending: Request[]) {
  const revisions = new Map<string, string | undefined>();
  for (const { id, known } of pending) {
    if (!revisions.has(id)) revisions.set(id, known);
    else if (revisions.get(id) !== known) revisions.set(id, undefined);
  }
  return Array.from(revisions, ([id, known]) => ({ id, known }));
}

async function send(c: FeatureContext, group: Request[]) {
  const controller = new AbortController();
  const stop = () => {
    if (group.every((r) => r.signal.aborted)) controller.abort();
  };
  for (const r of group) r.signal.addEventListener("abort", stop);
  try {
    let pending = group;
    while (pending.length && !controller.signal.aborted) {
      const { data } = await c.api<PreviewResult>(
        "/organizations/" + c.organizationId + "/collaboration/page-previews",
        {
          method: "POST",
          body: { pages: batchPages(pending) },
          signal: controller.signal,
        },
      );
      const deferred = new Set(data.deferred);
      const items = new Map(data.items.map((item) => [item.id, item]));
      const next: Request[] = [];
      for (const r of pending) {
        if (r.signal.aborted) continue;
        if (deferred.has(r.id)) next.push(r);
        else r.resolve(items.get(r.id));
      }
      if (next.length >= pending.length)
        throw new Error("Lote de prévias sem progresso");
      pending = next;
    }
  } catch (error) {
    for (const r of group) r.reject(error);
  } finally {
    for (const r of group) r.signal.removeEventListener("abort", stop);
  }
}

export function readPreview(
  c: FeatureContext,
  id: string,
  known: string | undefined,
  signal: AbortSignal,
) {
  const scopes = sessions.get(c.session) ?? new Map<string, Queue>();
  sessions.set(c.session, scopes);
  const key = JSON.stringify([c.organizationId, c.bootstrap.membership.id]);
  const queue: Queue = scopes.get(key) ?? { waiting: [], active: 0 };
  scopes.set(key, queue);
  function drain() {
    if (queue.timer !== undefined) return;
    while (queue.active < 2 && queue.waiting.length) {
      const group = queue.waiting
        .splice(0, previewBatchSize)
        .filter((r) => !r.signal.aborted);
      if (!group.length) continue;
      queue.active++;
      void send(c, group).finally(() => {
        queue.active--;
        drain();
      });
    }
    if (!queue.waiting.length && !queue.active) scopes.delete(key);
  }
  return new Promise<PreviewItem | undefined>((resolve, reject) => {
    if (signal.aborted) {
      resolve(undefined);
      return;
    }
    const cancel = () => resolve(undefined);
    signal.addEventListener("abort", cancel, { once: true });
    const cleanup = () => signal.removeEventListener("abort", cancel);
    queue.waiting.push({
      id: id.toLowerCase(),
      known,
      signal,
      resolve: (value) => {
        cleanup();
        resolve(value);
      },
      reject: (reason) => {
        cleanup();
        reject(reason);
      },
    });
    queue.timer ??= setTimeout(() => {
      queue.timer = undefined;
      drain();
    }, 12);
  });
}
