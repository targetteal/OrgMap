import { useEffect, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { PreviewWatch } from "./PreviewWatch";

export type RecordSearchHit = {
  id: string;
  path: string;
  name: string;
  collection: string;
  excerpt: string;
};
type Response = { items: RecordSearchHit[]; cursor?: string };
export const recordSearchBatchSize = 24;
export const recordSearchKey = (hit: Pick<RecordSearchHit, "id" | "path">) =>
  JSON.stringify([hit.id, hit.path]);

export async function searchRecords(
  context: FeatureContext,
  ids: string[],
  query: string,
  signal: AbortSignal,
) {
  const hits = new Map<string, RecordSearchHit>();
  const queue = [...new Set(ids)];
  while (queue.length && !signal.aborted) {
    const pages = queue.splice(0, recordSearchBatchSize);
    const requested = new Set(pages);
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const { data } = await context.api<Response>(
        "/organizations/" +
          context.organizationId +
          "/collaboration/record-search",
        {
          method: "POST",
          body: { pages, query, ...(cursor ? { cursor } : {}) },
          signal,
        },
      );
      if (signal.aborted) return new Map<string, RecordSearchHit>();
      for (const item of data.items) {
        if (requested.has(item.id)) hits.set(recordSearchKey(item), item);
      }
      cursor = data.cursor;
      if (cursor) {
        if (seen.has(cursor)) throw new Error("Busca sem progresso");
        seen.add(cursor);
      }
    } while (cursor && !signal.aborted);
  }
  return signal.aborted ? new Map<string, RecordSearchHit>() : hits;
}

type Snapshot = {
  key: string;
  session: FeatureContext["session"];
  hits: Map<string, RecordSearchHit>;
  failed: boolean;
  loading: boolean;
};
export function useRecordSearch(
  context: FeatureContext,
  watch: PreviewWatch | undefined,
  ids: string[],
  raw: string,
  visibility = "",
) {
  const query = raw.trim();
  const pages = JSON.stringify([...new Set(ids)].sort());
  const key = JSON.stringify([
    context.organizationId,
    context.bootstrap.membership,
    pages,
    query,
    visibility,
  ]);
  const enabled = query.length >= 2 && query.length <= 160 && ids.length > 0;
  const session = context.session;
  const [snapshot, set] = useState<Snapshot>();
  useEffect(() => {
    if (!enabled) {
      set(undefined);
      return;
    }
    const list: string[] = JSON.parse(pages);
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      controller?.abort();
      clearTimeout(timer);
      // Remove obsolete snippets before rechecking access or changed content.
      set(undefined);
      if (document.hidden) return;
      controller = new AbortController();
      const request = controller;
      timer = setTimeout(async () => {
        try {
          const hits = await searchRecords(
            context,
            list,
            query,
            request.signal,
          );
          if (!request.signal.aborted)
            set({ key, session, hits, loading: false, failed: false });
        } catch {
          if (!request.signal.aborted)
            set({
              key,
              session,
              hits: new Map(),
              loading: false,
              failed: true,
            });
        }
      }, 260);
    };
    const release = watch?.observeSearch(list, refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const fallback = setInterval(refresh, 60000);
    refresh();
    return () => {
      controller?.abort();
      clearTimeout(timer);
      clearInterval(fallback);
      release?.();
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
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
