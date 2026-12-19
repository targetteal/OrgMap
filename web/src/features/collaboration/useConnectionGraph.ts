import { useEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { service } from "./model";
import { readGraph, type LoadedGraph } from "./ConnectionGraph";

type View = {
  graph?: LoadedGraph;
  busy?: boolean;
  error?: boolean;
  offline?: boolean;
};
export function useConnectionGraph(context: FeatureContext, focus: string) {
  const [view, set] = useState<View>({ busy: true });
  const load = useRef<(extend?: boolean) => void>(() => {});
  useEffect(() => {
    let graph: LoadedGraph | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let current: AbortController | undefined;
    const get = service(context).get;
    function cancel() {
      clearTimeout(timer);
      current?.abort();
    }
    async function read(extend = false, quiet = false) {
      cancel();
      if (document.hidden) return;
      const controller = (current = new AbortController());
      if (!quiet) set({ graph, busy: true });
      let retry = false;
      try {
        const result = await readGraph(
          get,
          focus,
          controller.signal,
          graph,
          extend,
        );
        if (controller.signal.aborted) return;
        graph = result;
        set((old) =>
          old.graph === result && !old.busy && !old.offline
            ? old
            : { graph: result },
        );
        retry = true;
      } catch (e) {
        if (controller.signal.aborted) return;
        const network = (e as { code?: string }).code === "NETWORK_ERROR";
        if (!network) graph = undefined;
        set({ graph, error: !graph, offline: network });
        retry = network;
      } finally {
        if (retry && !controller.signal.aborted && !document.hidden)
          timer = setTimeout(() => void read(false, true), 4000);
      }
    }
    function visible() {
      if (document.hidden) {
        cancel();
        graph = undefined;
        set({ busy: true });
      } else void read();
    }
    load.current = read;
    visible();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", visible);
    };
  }, [
    focus,
    context.organizationId,
    context.bootstrap.membership.id,
    context.session.csrfToken,
  ]);
  return {
    ...view,
    active: view.graph?.center.id === focus ? view.graph : undefined,
    load: (extend = false) => load.current(extend),
  };
}
