import { useEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";

type List = { items: { resourceType: string; resourceId: string }[] };

export function useLibraryFavorites(context?: FeatureContext) {
  const api = context?.api;
  const base = context
    ? "/organizations/" + context.organizationId + "/platform"
    : "";
  const signalKey = context
    ? "orgmap:page-stars:" +
      context.organizationId +
      ":" +
      context.bootstrap.membership.id
    : "";
  const [ids, set] = useState<string[]>([]);
  const [ready, loaded] = useState(!context);
  const [busy, saving] = useState(false);
  const [error, report] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const refresh = useRef(() => {});
  const writing = useRef(false);
  useEffect(() => {
    if (!api) return;
    async function read() {
      if (!api || writing.current) return;
      operation.current?.abort();
      const req = (operation.current = new AbortController());
      try {
        const { data } = await api<List>(base + "/favorites", {
          signal: req.signal,
        });
        if (req.signal.aborted) return;
        set(
          data.items
            .filter((item) => item.resourceType === "knowledge-page")
            .map((item) => item.resourceId),
        );
        loaded(true);
        report(false);
      } catch {
        if (!req.signal.aborted) {
          set([]);
          loaded(false);
          report(true);
        }
      }
    }
    function sync(event: StorageEvent) {
      if (event.key === signalKey) void read();
    }
    refresh.current = read;
    void read();
    window.addEventListener("focus", read);
    window.addEventListener("online", read);
    window.addEventListener("storage", sync);
    return () => {
      operation.current?.abort();
      window.removeEventListener("focus", read);
      window.removeEventListener("online", read);
      window.removeEventListener("storage", sync);
    };
  }, [api, base, signalKey]);
  async function change(id: string, enabled: boolean) {
    if (!api || !ready || writing.current) return false;
    operation.current?.abort();
    const req = (operation.current = new AbortController());
    writing.current = true;
    saving(true);
    try {
      const { data } = await api<{ enabled: boolean }>(
        base +
          "/resources/knowledge-page/" +
          encodeURIComponent(id) +
          "/favorite",
        { method: "POST", body: { enabled }, signal: req.signal },
      );
      if (req.signal.aborted) return false;
      if (data.enabled !== enabled) throw Error("Unconfirmed favorite");
      set((old) =>
        enabled
          ? [id, ...old.filter((x) => x !== id)]
          : old.filter((x) => x !== id),
      );
      report(false);
      try {
        localStorage.setItem(signalKey, crypto.randomUUID());
      } catch {}
      return true;
    } catch {
      if (!req.signal.aborted) {
        report(true);
        loaded(false);
      }
      return false;
    } finally {
      writing.current = false;
      if (!req.signal.aborted) saving(false);
    }
  }
  return {
    ids,
    disabled: busy || !ready,
    error,
    change,
    retry: () => refresh.current(),
  };
}
