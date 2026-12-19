import { useEffect, useRef, useState } from "react";
import { readGraph, type LoadedGraph } from "./ConnectionGraph";
import { service } from "./model";
import type { FeatureContext } from "../../feature-contract";

class CatalogInMotion extends Error {}

// A cursor spans several authorized requests. Do not publish their combined
// titles if the authorized catalog changed while the batches were in flight.
export async function readCitations(...args: Parameters<typeof readGraph>) {
  const [get, id, signal, previous] = args;
  let result = await readGraph(...args);
  if (previous === result || (!result.sources.length && !result.after)) return result;
  for (let attempt = 0; attempt < 2; attempt++) {
    const checked = await readGraph(get, id, signal, result);
    if (checked === result) return result;
    result = checked;
  }
  throw new CatalogInMotion("Citation catalog changed repeatedly");
}

export function usePageCitations(
  context: FeatureContext,
  roomId: string,
  visible: boolean,
) {
  const previous = useRef<LoadedGraph | undefined>(undefined);
  const [view, set] = useState<{
    graph?: LoadedGraph;
    busy?: boolean;
    error?: boolean;
  }>({});
  const load = useRef<(extend?: boolean) => void>(() => {});
  const api = useRef(context);
  api.current = context;
  useEffect(() => {
    if (!visible) return;
    let timer: number;
    let retryDelay = 1000;
    let current: AbortController | undefined;
    function cancel() {
      window.clearTimeout(timer);
      current?.abort();
    }
    async function read(extend = false) {
      cancel();
      if (document.hidden) {
        set({});
        return;
      }
      const controller = (current = new AbortController());
      if (extend) set({ graph: previous.current, busy: true });
      try {
        const graph = await readCitations(
          service(api.current).get,
          roomId,
          controller.signal,
          previous.current,
          extend,
        );
        if (controller.signal.aborted) return;
        retryDelay = 1000;
        previous.current = graph;
        set({ graph });
        timer = window.setTimeout(refresh, 15000);
      } catch (error) {
        if (controller.signal.aborted) return;
        previous.current = undefined;
        if (error instanceof CatalogInMotion) {
          // Editing can advance the revision during every page of a scan.
          // Hide unverified titles and wait for a quiet period.
          set({ busy: true });
          timer = window.setTimeout(refresh, retryDelay);
          retryDelay = Math.min(15000, retryDelay * 2);
        } else {
          set({ error: true });
        }
      }
    }
    function refresh() {
      void read();
    }
    load.current = read;
    timer = window.setTimeout(refresh, 300);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [visible, roomId]);
  return {
    sources: view.graph?.sources ?? [],
    after: view.graph?.after,
    busy: view.busy,
    error: view.error,
    load: (extend = false) => load.current(extend),
  };
}
