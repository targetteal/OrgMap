import { useEffect, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { PreviewWatch } from "./PreviewWatch";
import { previewBatchSize } from "../../../../packages/content/page-preview";

type SearchResult = {
  items: { id: string; excerpt: string }[];
  deferred: string[];
};
export async function searchPages(
  context: FeatureContext,
  ids: string[],
  query: string,
  signal: AbortSignal,
) {
  const hits = new Map<string, string>();
  const queue = [...new Set(ids)];
  while (queue.length && !signal.aborted) {
    const pages = queue.splice(0, previewBatchSize);
    const { data } = await context.api<SearchResult>(
      "/organizations/" + context.organizationId + "/collaboration/page-search",
      { method: "POST", body: { pages, query }, signal },
    );
    if (signal.aborted) break;
    const requested = new Set(pages);
    for (const item of data.items)
      if (requested.has(item.id)) hits.set(item.id, item.excerpt);
    const remaining = [...new Set(data.deferred)].filter((id) =>
      requested.has(id),
    );
    if (remaining.length >= pages.length)
      throw new Error("Busca sem progresso");
    queue.unshift(...remaining);
  }
  return hits;
}
type Snapshot = {
  key: string;
  session: FeatureContext["session"];
  hits: Map<string, string>;
  failed: boolean;
  loading: boolean;
};
export function usePageSearch(
  context: FeatureContext | undefined,
  watch: PreviewWatch | undefined,
  ids: string[],
  raw: string,
  visibility = "",
) {
  const query = raw.trim();
  const pages = JSON.stringify([...new Set(ids)].sort());
  const key = JSON.stringify([
    context?.organizationId,
    context?.bootstrap.membership,
    visibility,
    pages,
    query,
  ]);
  const enabled =
    !!context && query.length >= 2 && query.length <= 160 && ids.length > 0;
  const [snapshot, set] = useState<Snapshot>();
  const session = context?.session;
  useEffect(() => {
    if (!enabled || !context) {
      set(undefined);
      return;
    }
    const list: string[] = JSON.parse(pages);
    const controller = new AbortController();
    const pending = new Set<string>(),
      hits = new Map<string, string>(),
      failed = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined,
      busy = false;
    function publish() {
      if (!controller.signal.aborted)
        set({
          key,
          session: context!.session,
          hits: new Map(hits),
          failed: !!failed.size,
          loading: busy || !!pending.size,
        });
    }
    function schedule() {
      if (
        timer !== undefined ||
        busy ||
        !pending.size ||
        controller.signal.aborted
      )
        return;
      timer = setTimeout(async () => {
        timer = undefined;
        const batch = [...pending];
        pending.clear();
        busy = true;
        try {
          const result = await searchPages(
            context!,
            batch,
            query,
            controller.signal,
          );
          for (const id of batch) {
            if (pending.has(id)) continue;
            failed.delete(id);
            const excerpt = result.get(id);
            if (excerpt) hits.set(id, excerpt);
            else hits.delete(id);
          }
        } catch {
          for (const id of batch) {
            hits.delete(id);
            failed.add(id);
          }
        } finally {
          busy = false;
          publish();
          schedule();
        }
      }, 260);
    }
    const invalidate = (changed: string[]) => {
      for (const id of changed) {
        hits.delete(id);
        pending.add(id);
      }
      publish();
      schedule();
    };
    const resume = () => {
      if (!document.hidden) invalidate(list);
    };
    const release = watch?.observeSearch(list, invalidate);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    const fallback = setInterval(() => {
      if (!document.hidden && !busy) {
        for (const id of list) pending.add(id);
        schedule();
      }
    }, 60000);
    invalidate(list);
    return () => {
      clearTimeout(timer);
      clearInterval(fallback);
      controller.abort();
      release?.();
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [key, enabled, session, watch]);
  const current =
    enabled && snapshot?.key === key && snapshot.session === session
      ? snapshot
      : undefined;
  return {
    hits: current?.hits,
    loading: enabled && (!current || current.loading),
    failed: current?.failed,
  };
}
