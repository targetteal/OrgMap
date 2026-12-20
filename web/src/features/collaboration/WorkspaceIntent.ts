import { useEffect, useRef } from "react";
import { clientOrigin, readiness } from "./FluxerReadiness";
import { pluginOf } from "./metadata";

type Connection = { saveData?: boolean; effectiveType?: string };

// Only public code and service availability, never a catalog or an OAuth flow.
export function canPrepare(connection?: Connection) {
  return !document.hidden && navigator.onLine !== false && !connection?.saveData &&
    !["slow-2g", "2g"].includes(connection?.effectiveType ?? "");
}

// On a direct visit the rail has not mounted yet. The same single-use
// probe can run alongside the shell's session and organization checks.
export function prepareInitialChat(path: string) {
  if (pluginOf(path) !== "chat" ||
      !canPrepare((navigator as Navigator & { connection?: Connection }).connection)) return;
  const origin = clientOrigin();
  if (origin) readiness.warm(origin);
}

function prepare(path: string) {
  const plugin = pluginOf(path);
  if (!plugin || !canPrepare((navigator as Navigator & { connection?: Connection }).connection)) return;
  if (plugin === "chat") prepareInitialChat(path);
  void import("./index").catch(() => {});
  if (plugin !== "chat" && path.split("/")[2])
    void import("./RoomView").then(m => m.preloadRoomEditor(path)).catch(() => {});
}

export function useWorkspaceIntent() {
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);
  function schedule(path: string, delay = 160) {
    cancel();
    if (!delay) prepare(path);
    else timer.current = window.setTimeout(() => prepare(path), delay);
  }
  return { schedule, cancel };
}
