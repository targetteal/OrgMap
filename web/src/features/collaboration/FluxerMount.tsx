import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import type { FeatureContext } from "../../feature-contract";
import type { Catalog } from "./model";
import { paths, pluginOf } from "./metadata";
import { includesChannels, retentionMs } from "./FluxerRetention";
import { matchesChannelSession, sameConversationAccess, watchChannelSession, type Grant } from "./FluxerSession";
import type { Fluxer } from "./Fluxer";

type Presentation = {
  Component: typeof Fluxer;
  grant: Grant;
  shellClass: string;
  props: Omit<ComponentProps<typeof Fluxer>, "context" | "active" | "viewer" | "configuredOrigin" | "routes" | "onConfirmation">;
  sidebarWidth: number;
};
type Visit = { scope: string | undefined; path: string | undefined };
type Offer = Presentation & { visit: Visit };
type FrameSession = {
  id: number;
  scope: string;
  visit: Visit;
  grant: Grant;
  confirmed: boolean;
  Component: typeof Fluxer;
};
const Outlet = createContext<{
  publish: (presentation?: Presentation) => void;
  isParked: () => boolean;
  checkResources: (catalog?: Catalog) => void;
  discardFrame: () => void;
} | null>(null);

export function useFluxerOutlet(presentation?: Presentation) {
  const outlet = useContext(Outlet);
  useLayoutEffect(() => () => outlet?.publish(undefined), [outlet]);
  useLayoutEffect(() => {
    outlet?.publish(presentation);
  });
  return outlet;
}

const empty = () => {};
const emptyRooms: Catalog["rooms"] = [];

function workspaceScope(c: FeatureContext) {
  return JSON.stringify([
    c.session.account.id,
    c.organizationId,
    c.bootstrap.membership.id,
    c.bootstrap.membership.orgRole,
    c.bootstrap.membership.memberType,
    c.bootstrap.authorizationRevision,
  ]);
}

export function FluxerMount({ context, children }: { context: FeatureContext | null; children: ReactNode }) {
  const scope = context ? workspaceScope(context) : undefined;
  const path = context?.path;
  // A linked document changes the content pane, not the channel session.
  // Parking the iframe even for one layout effect makes the browser discard
  // its painted surface. Keep the owner stable only within this chat scope.
  const plugin = path && pluginOf(path);
  const ownerPath = plugin === "chat" ? paths.chat : path;
  const visit = useMemo<Visit>(() => ({ scope, path: ownerPath }), [scope, ownerPath]);
  const [offer, setOffer] = useState<Offer>();
  const [frame, setFrame] = useState<FrameSession>();
  const sequence = useRef(0);
  const active = offer?.visit === visit ? offer : undefined;
  const current = frame?.scope === scope ? frame : undefined;
  const parked = current?.confirmed && !active ? current : undefined;
  const reusable = useRef(parked);
  const parkedDeadline = useRef(0);
  const contextRef = useRef(context);

  // Do not hold workspace callbacks, catalogue, or DOM while another tool is open.
  useLayoutEffect(() => {
    contextRef.current = context;
    reusable.current = parked;
    if (!parked) parkedDeadline.current = 0;
    else if (!parkedDeadline.current) parkedDeadline.current = performance.now() + retentionMs;
    if (offer && !active) setOffer(previous => previous?.visit === visit ? previous : undefined);
    if (frame && (!current || (!active && !parked))) {
      setFrame(previous => previous?.id === frame.id && previous.visit === frame.visit ? undefined : previous);
    }
  });

  const discard = useCallback((id: number) => {
    setFrame(previous => previous?.id === id ? undefined : previous);
  }, []);
  const outlet = useMemo(() => ({
    publish(presentation?: Presentation) {
      const scoped = visit.scope;
      if (!presentation || !scoped) {
        setOffer(previous => previous?.visit === visit ? undefined : previous);
        return;
      }
      const nextId = ++sequence.current;
      const expired = parkedDeadline.current > 0 && performance.now() >= parkedDeadline.current;
      setFrame(previous => !expired && previous && previous.scope === visit.scope &&
          sameConversationAccess(previous.grant, presentation.grant)
        ? { ...previous, visit, grant: presentation.grant }
        : { id: nextId, scope: scoped, visit, grant: presentation.grant, confirmed: false, Component: presentation.Component });
      setOffer({ ...presentation, visit });
    },
    isParked() {
      const frame = reusable.current;
      return !!frame && frame.scope === visit.scope && performance.now() < parkedDeadline.current;
    },
    discardFrame() {
      setFrame(previous => previous?.scope === visit.scope ? undefined : previous);
    },
    checkResources(catalog?: Catalog) {
      const frame = reusable.current;
      if (frame && frame.scope === visit.scope && (!catalog || !includesChannels(catalog, frame.grant))) {
        discard(frame.id);
      }
    },
  }), [visit, discard]);

  useEffect(() => {
    if (!parked) return;
    const timer = window.setTimeout(() => discard(parked.id), Math.max(0, parkedDeadline.current - performance.now()));
    const unsubscribe = watchChannelSession(() => discard(parked.id));
    const check = () => {
      if (performance.now() >= parkedDeadline.current) discard(parked.id);
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [parked, discard]);

  useEffect(() => {
    if (!parked) return;
    const { id, grant } = parked;
    let request: AbortController | undefined;
    // Base and Quadros already poll their resource catalog. For other tools a
    // sparse, local ACL check keeps parked documents away from provisioning.
    async function verify() {
      const c = contextRef.current;
      if (!c || request || document.hidden) return;
      const controller = new AbortController();
      request = controller;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]);
      try {
        if (!await matchesChannelSession(c, signal)) {
          if (!controller.signal.aborted) discard(id);
          return;
        }
        if (plugin === "pages" || plugin === "boards") return;
        const { data, meta } = await c.api<Catalog>(
          "/organizations/" + c.organizationId + "/collaboration?scope=resources", { signal },
        );
        if (!controller.signal.aborted &&
            (!includesChannels(data, grant) ||
              (typeof meta?.authorizationRevision === "number" && typeof c.bootstrap.authorizationRevision === "number" &&
                meta.authorizationRevision !== c.bootstrap.authorizationRevision))) {
          discard(id);
        }
      } catch {
        if (!controller.signal.aborted) discard(id);
      } finally {
        if (request === controller) request = undefined;
      }
    }
    const timer = window.setInterval(() => void verify(), 15_000);
    const check = () => void verify();
    window.addEventListener("orgmap:plugins", check);
    window.addEventListener("online", check);
    const offline = () => discard(parked.id);
    window.addEventListener("offline", offline);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      window.removeEventListener("orgmap:plugins", check);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", offline);
    };
  }, [parked, plugin, discard]);

  const presentation = active?.props;
  const Frame = current?.Component;
  const onConfirmation = useCallback((confirmed: boolean) => {
    const id = current?.id;
    setFrame(previous => previous?.id !== id || previous?.confirmed === confirmed
      ? previous
      : previous && { ...previous, confirmed });
  }, [current?.id]);

  return (
    <Outlet.Provider value={outlet}>
      <div
        className={active?.shellClass}
        style={active
          ? { "--fluxer-left": active.sidebarWidth + "px" } as React.CSSProperties
          : { display: "contents" }}
        data-plugin={active ? "chat" : undefined}
        data-embedded={presentation?.documentActive || undefined}
      >
        {context && current && Frame && (active || parked) && (
          <Frame
            {...presentation}
            key={current.id}
            context={context}
            active={!!presentation}
            documentActive={presentation?.documentActive ?? false}
            viewer={current.grant.viewer}
            configuredOrigin={current.grant.origin}
            routes={current.grant.routes}
            channels={presentation?.channels ?? emptyRooms}
            resources={presentation?.resources ?? emptyRooms}
            onPage={presentation?.onPage ?? empty}
            onBoard={presentation?.onBoard ?? empty}
            onLayout={presentation?.onLayout ?? empty}
            onResume={presentation?.onResume ?? empty}
            onVerifiedCatalog={presentation?.onVerifiedCatalog ?? empty}
            onConfirmation={onConfirmation}
          />
        )}
        {children}
      </div>
    </Outlet.Provider>
  );
}
