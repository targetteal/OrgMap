import { pluginOf } from "./metadata";
import { createContext, useContext, useState, type ReactNode } from "react";

// Keep a sidebar request alive while the selected page loads its editor.
// Scope it to the current workspace and discard it on unrelated navigation.
const Launch = createContext<{
  roomId?: string;
  request: (id?: string) => void;
}>({ request: () => {} });
export function PageAutomationLaunch({
  children,
  path,
}: {
  children: ReactNode;
  path: string;
}) {
  const [pending, set] = useState<{ id: string; from: string }>();
  const current = path.split("?")[0].split("/")[2];
  if (
    pending &&
    (pluginOf(pending.from) !== pluginOf(path) ||
      (current !== pending.id && pending.from !== path))
  )
    set(undefined);
  return (
    <Launch.Provider
      value={{
        roomId: pending?.id === current ? current : undefined,
        request: (id) => set(id ? { id, from: path } : undefined),
      }}
    >
      {children}
    </Launch.Provider>
  );
}
export const usePageAutomationLaunch = () => useContext(Launch);
