import { useState, useEffect, useCallback, useRef } from "react";
import type {
  RoundInbox,
  RoundPulse,
} from "../../../../packages/contracts/workshop-rounds";
import type { service } from "./model";

function unchanged({ latest }: RoundPulse, inbox: RoundInbox) {
  const previous = inbox.rounds[0];
  if (!latest || !previous) return !latest && !previous;
  return (
    latest.id === previous.id &&
    latest.closed === previous.closed &&
    latest.canClose === previous.canClose &&
    latest.mine.length === previous.mine.length &&
    previous.mine.every((id) => latest.mine.includes(id.toLowerCase()))
  );
}

export function useWorkshopRounds(
  api: ReturnType<typeof service>,
  path: string,
) {
  const [inbox, setInbox] = useState<RoundInbox | null>(null);
  const [serverOffset, setServerOffset] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const snapshot = useRef<RoundInbox | null>(null);
  const pending = useRef<AbortController | null>(null);
  const reload = useCallback(
    async (light = false) => {
      if (light && pending.current) return;
      pending.current?.abort();
      const request = new AbortController();
      const { signal } = request;
      pending.current = request;
      try {
        if (light && snapshot.current) {
          const pulse = await api.get<RoundPulse>(path + "/pulse", signal);
          if (signal.aborted || unchanged(pulse, snapshot.current)) return;
        }
        const next = await api.get<RoundInbox>(path, signal);
        if (signal.aborted) return;
        snapshot.current = next;
        setInbox(next);
        setServerOffset(Date.parse(next.serverTime) - Date.now());
        setError("");
      } catch {
        if (!signal.aborted)
          setError(
            "Não foi possível atualizar a votação. Tente atualizar novamente.",
          );
      } finally {
        if (pending.current === request) {
          pending.current = null;
          setLoading(false);
        }
      }
    },
    [api, path],
  );
  useEffect(() => {
    void reload();
    const resume = () => {
      if (document.visibilityState === "visible") void reload(true);
    };
    const timer = window.setInterval(resume, 3500);
    document.addEventListener("visibilitychange", resume);
    return () => {
      pending.current?.abort();
      pending.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [reload]);
  return { inbox, loading, error, setError, serverOffset, reload };
}
