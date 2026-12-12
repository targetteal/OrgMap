import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { initials } from "./model";

type AvatarContext = { accountId: string; organizationId?: string; revision: number; viewId?: string };
export const AvatarScope = createContext<AvatarContext | null>(null);

export function AvatarProvider({ children, ...scope }: Omit<AvatarContext, "viewId"> & { children: ReactNode }) {
  const viewId = useId();
  return <AvatarScope.Provider value={{ ...scope, viewId }}>{children}</AvatarScope.Provider>;
}
export const PHOTO_CHANGED = "orgmap:photo-changed";

function useAvatarUrl(memberId?: string, own?: boolean, version?: number) {
  const scope = useContext(AvatarScope);
  if (!scope) return undefined;
  const path = own ? "/api/v1/account/media/photo" :
    scope.organizationId && memberId ? `/api/v1/organizations/${encodeURIComponent(scope.organizationId)}/members/${encodeURIComponent(memberId)}/avatar` : null;
  // Do not share an in-flight image request between different authenticated shells.
  const view = scope.viewId ? "&view=" + encodeURIComponent(scope.viewId) : "";
  return path ? `${path}?v=${scope.revision}.${version ?? 0}${view}` : undefined;
}

function AvatarImage({ url, fallback }: { url?: string; fallback: ReactNode }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  return <>
    <span className={state === "loaded" ? "person-avatar-hidden" : undefined}>{fallback}</span>
    {url && state !== "failed" && <img src={url} className={state === "loaded" ? "person-avatar-image" : "person-avatar-image person-avatar-hidden"} alt="" loading="lazy"
      onError={() => setState("failed")} onLoad={() => setState("loaded")} />}
  </>;
}

export function PersonAvatar({ name, className, memberId, own, version, title, fallback }: {
  name: string; className: string; memberId?: string; own?: boolean; version?: number; title?: string; fallback?: ReactNode;
}) {
  const url = useAvatarUrl(memberId, own, version);
  const scope = useContext(AvatarScope);
  return <span className={className + " person-avatar"} aria-hidden="true" title={title}>
    <AvatarImage key={scope?.accountId + ":" + url} url={url} fallback={fallback ?? initials(name)} />
  </span>;
}

export function MapAvatar({ memberId, x, y, r }: { memberId: string; x: number; y: number; r: number }) {
  const url = useAvatarUrl(memberId);
  const scope = useContext(AvatarScope);
  return url && <MapImage key={scope?.accountId + ":" + url} url={url} x={x} y={y} r={r} />;
}

function MapImage({ url, x, y, r }: { url: string; x: number; y: number; r: number }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  return state !== "failed" && <>
    {state === "loaded" && <circle cx={x} cy={y} r={r} fill="var(--mare-subtle)" pointerEvents="none"/>}
    <image href={url} x={x-r} y={y-r} width={2*r} height={2*r}
    preserveAspectRatio="xMidYMid slice" className={state === "loaded" ? "person-avatar-map-image" : "person-avatar-map-image person-avatar-hidden"} onError={() => setState("failed")} onLoad={() => setState("loaded")} />
  </>;
}
