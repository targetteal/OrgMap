import { deliberationTranslator } from "../deliberation/messages";
import { ChannelDeliberationPanel } from "../deliberation/ChannelDeliberationPanel";
import { ChannelLoading } from "./ChannelLoading";
import { listenForInlineSso } from "./FluxerInlineSso";
import { fromFluxer, toFluxer, type FluxerMessage } from "../../../../packages/contracts/fluxer-bridge";
import { useFluxerSession } from "./FluxerSession";
import { FluxerBots } from "./FluxerBots";
import type { FeatureContext } from "../../feature-contract";
import { channelLocations } from "./channelReturn";
import { conversationLink, fluxerAnchor, visibleConversationLink } from "./FluxerRoutes";
import { createPortal, flushSync } from "react-dom";
import { FluxerPicker } from "./FluxerPicker";
import { FluxerSpaceModal, type SpaceCreateRequest, type SpaceCreationOptions } from "./FluxerSpaceModal";
import { FluxerDirectory } from "./FluxerDirectory";
import { FluxerGovernanceDraft } from "./FluxerGovernanceDraft";
import { FluxerChannelComposer, type ChannelCreationChoices } from "./FluxerChannelComposer";
import type { Catalog, Room } from "./model";
import { useEffect, useLayoutEffect, useState, useRef } from "react";
import {
  Bot,
  Bell,
  Star,
  Settings2,
  FilePlus2,
  LockKeyhole,
  WifiOff,
  Link2,
  PanelRightClose,
  PanelRightOpen,
  Mail,
  Hash,
  Ellipsis,
  ChevronLeft,
  MessagesSquare,
  RefreshCw,
  ListFilter,
  Waypoints,
  Plus,
} from "lucide-react";
import "./Fluxer.css";
import "./FluxerSpaceModal.css";

import { clientOrigin, readiness } from "./FluxerReadiness";
import { WorkspaceSurface } from "../../WorkspaceSurface";
import { ChannelRelated } from "./ChannelRelated";

export function fluxerAvailable(configuredOrigin?: string) {
  return !!clientOrigin(configuredOrigin);
}

export function Fluxer({
  viewer,
  context,
  channels,
  routes,
  active,
  onPolicy,
  onPage,
  resources,
  onBoard,
  onLayout,
  onResume,
  onVerifiedCatalog,
  onConfirmation,
  onNote,
  documentActive,
  initialRoute,
  route,
  configuredOrigin,
  creationMode = "both",
}: {
  viewer: string;
  context: FeatureContext;
  channels: Room[];
  routes: Record<string, string>;
  active: boolean;
  initialRoute?: string;
  route?: string;
  onPolicy?: () => void;
  onPage: (id: string) => void;
  resources: Room[];
  onBoard: (id: string) => void;
  onLayout: (left: number) => void;
  onResume: (path?: string) => void;
  onVerifiedCatalog: (catalog: Catalog) => void;
  onConfirmation: (confirmed: boolean) => void;
  onNote?: (link: string) => void;
  documentActive: boolean;
  configuredOrigin?: string;
  creationMode?: Catalog["fluxerCreation"];
}) {
  const [pick, choose] = useState("");
  const [spaceGuild, setSpaceGuild] = useState("");
  const [nativeSpace, setNativeSpace] = useState<Extract<FluxerMessage, { type: "orgmap:open-space-modal" }>>();
  const [painted, setPainted] = useState(false);
  const pendingSpace = useRef<{
    requestId: string;
    resolve: (result: { ok: boolean; error?: string }) => void;
    timer: number;
  } | null>(null);
  useEffect(() => {
    if (!active) return;
    return () => {
      const pending = pendingSpace.current;
      if (!pending) return;
      pendingSpace.current = null;
      window.clearTimeout(pending.timer);
      pending.resolve({ ok: false });
    };
  }, [active]);
  const [direct, setDirect] = useState(false);
  const [right, setRight] = useState<{
    kind: "thread" | "activity" | "members" | "none";
    open: boolean;
  }>({ kind: "none", open: false });
  const [nativePath, setNativePath] = useState("");
  const [openThread, setOpenThread] = useState<{
    id: unknown;
    parent: unknown;
  }>();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "manual">(
    "idle",
  );
  const copyRequest = useRef(0);
  const liveLink =
    !direct &&
    visibleConversationLink(
      routes,
      nativePath,
      openThread?.id,
      openThread?.parent,
    );
  const sharePath = !documentActive && liveLink;
  const governanceLink = sharePath && context.bootstrap.membership.memberType === "MEMBER" &&
    /^\/channels\/[0-9a-f-]{36}\?fluxerMessage=[1-9][0-9]{15,19}$/.test(sharePath) ? sharePath : undefined;
  const [governanceDraft, showGovernanceDraft] = useState<{
    link: string;
    preferred?: "tensions" | "proposals";
  }>();
  const [deliberationsEnabled, setDeliberationsEnabled] = useState(false);
  const [deliberationPanel, setDeliberationPanel] = useState<{ id: string; room: string; scope: string }>();
  const { organizationId, api } = context;
  useEffect(() => {
    const control = new AbortController();
    setDeliberationsEnabled(false);
    if (context.bootstrap.membership.memberType !== "GUEST") {
      void api<{enabled:boolean}>("/organizations/" + organizationId + "/deliberations/plugins", {signal:control.signal})
        .then(({data}) => { if (!control.signal.aborted) setDeliberationsEnabled(data.enabled); })
        .catch(() => {});
    }
    return () => control.abort();
  },[organizationId,api,context.bootstrap.membership.memberType]);
  const deliberationCopy = deliberationTranslator(document.documentElement.lang);
  const newDeliberationLabel = deliberationCopy("Nova deliberação");
  const originCircle = channels.find((room) => "/channels/" + room.id === governanceDraft?.link.split("?")[0])?.circleId;
  const [bots, openBots] = useState("");
  const channel =
    sharePath &&
    !sharePath.includes("fluxerThread=") &&
    context.bootstrap.membership.memberType === "MEMBER"
      ? channels.find(
          (r) =>
            r.kind === "channel" &&
            !r.forum &&
            !r.personal &&
            "/channels/" + encodeURIComponent(r.id) === sharePath.split("?")[0],
        )
      : undefined;
  function prepareDeliberation(link: string, sourceChannel?: (typeof channels)[number]) {
    const match = /^\/channels\/([0-9a-f-]{36})(?:\?fluxerMessage=([1-9][0-9]{15,19}))?$/.exec(link);
    if (!deliberationsEnabled || !sourceChannel || match?.[1] !== sourceChannel.id ||
        (match[2] && !fluxerAnchor(link, routes))) return;
    const query = new URLSearchParams();
    query.set("channel", sourceChannel.id);
    if (match[2]) {
      query.set("room", sourceChannel.id);
      query.set("message", match[2]);
    }
    if (sourceChannel.circleId) query.set("unit", sourceChannel.circleId);
    context.navigate("/deliberations/new" + (query.size ? "?" + query : ""));
  }
  useEffect(() => {
    if (!active || bots !== channel?.id) openBots("");
  }, [active, bots, channel?.id]);
  const copyLabel =
    sharePath && sharePath.includes("fluxerMessage=")
      ? "Copiar link da mensagem"
      : sharePath && sharePath.includes("fluxerThread=")
        ? "Copiar link do tópico"
        : "Copiar link do canal";
  const [menu, setMenu] = useState(false);
  const [integratedNav, setIntegratedNav] = useState(false);
  const [trigger, setTrigger] = useState<Extract<FluxerMessage, {type: "orgmap:action"}>>();
  const optionsRef = useRef<HTMLDivElement>(null);
  const [mobileList, setMobileList] = useState(false);
  const [compactMobile, setCompactMobile] = useState(false);
  const anchored = integratedNav && !documentActive;
  function channelCommand(action: "favorite" | "favorite-options" | "notifications" | "focus-menu") {
    if (!url || !trigger || !interactive.current) return;
    setMenu(false);
    toFluxer(frame.current?.contentWindow, {
      type: "orgmap:channel-command", action, request: trigger.request,
    }, new URL(url).origin);
  }
  function focusMenu() {
    if (anchored) channelCommand("focus-menu");
    else menuTrigger.current?.focus({preventScroll: true});
  }
  const [loginSlow, setLoginSlow] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [directory, showDirectory] = useState(false);
  const [directoryCircle, setDirectoryCircle] = useState("");
  function closeDirectory() {
    showDirectory(false);
    requestAnimationFrame(focusMenu);
  }
  const tools = document.getElementById("orgmap-page-tools");
  useEffect(() => {
    copyRequest.current++;
    setCopyStatus("idle");
    if (!menu) return;
    const close = () => setMenu(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        focusMenu();
      }
    };
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !optionsRef.current?.contains(event.target) &&
        !menuTrigger.current?.contains(event.target)
      )
        close();
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [menu, trigger, anchored]);
  const [started, start] = useState(active);
  const frame = useRef<HTMLIFrameElement>(null);
  const { access, verifyAgain, refreshAfterCreation, restore } = useFluxerSession(
    context,
    started && active,
    routes,
    viewer,
    frame,
    onVerifiedCatalog,
    configuredOrigin,
  );
  const previousViewer = useRef<string | undefined>(undefined);
  const [verification, setVerification] = useState<
    "checking" | "login" | "confirmed" | "mismatch" | "unavailable"
  >("checking");
  const url = clientOrigin(configuredOrigin);
  const visible =
    active && access === "visible" && verification === "confirmed";
  const interactive = useRef(false);
  useLayoutEffect(() => {
    interactive.current = visible;
    return () => { interactive.current = false; };
  }, [visible]);
  // A session or viewer failure reported while hidden makes the document ineligible.
  const confirmed = verification === "confirmed" && (access === "visible" || access === "checking");
  useLayoutEffect(() => {
    onConfirmation(confirmed);
  }, [confirmed, onConfirmation]);
  const deliberationScope = organizationId + ":" + context.bootstrap.membership.id;
  const activeDeliberation = active && deliberationsEnabled && channel && !documentActive &&
    access !== "changed" && access !== "denied" && access !== "unavailable" &&
    verification !== "mismatch" && verification !== "unavailable" &&
    deliberationPanel?.scope === deliberationScope && deliberationPanel.room === channel.id
    ? deliberationPanel.id : undefined;
  useEffect(() => {
    if (deliberationPanel && (channel?.id !== deliberationPanel.room ||
      deliberationScope !== deliberationPanel.scope || documentActive || !active ||
      access === "denied" || access === "changed" || access === "unavailable" ||
      verification === "mismatch" || verification === "unavailable"))
      setDeliberationPanel(undefined);
  }, [channel?.id, deliberationPanel, deliberationScope, documentActive, active, access, verification]);
  useEffect(() => {
    if (!url) return;
    toFluxer(frame.current?.contentWindow,
      { type: "orgmap:deliberation-panel", open: !!activeDeliberation },
      new URL(url).origin,
    );
  }, [url, activeDeliberation]);
  function closeDeliberation() {
    setDeliberationPanel(undefined);
    if (!url) return;
    requestAnimationFrame(() => {
      frame.current?.focus({ preventScroll: true });
      toFluxer(frame.current?.contentWindow, { type: "orgmap:restore-deliberation-focus" }, new URL(url).origin);
    });
  }
  useEffect(() => {
    if (!active || documentActive) return;
    if (
      access === "denied" ||
      access === "changed" ||
      verification === "mismatch"
    ) {
      channelLocations.get(context)?.(undefined);
      return;
    }
    if (!visible || (!nativePath && !direct)) return;
    channelLocations.get(context)?.(sharePath || undefined);
  }, [
    context,
    active,
    access,
    verification,
    visible,
    documentActive,
    nativePath,
    direct,
    sharePath,
  ]);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<"checking" | "offline" | "ready" | "unconfigured">(
    "checking",
  );
  function reconnect() {
    setMenu(false);
    setVerification("checking");
    setStatus("checking");
    setNativePath("");
    setOpenThread(undefined);
    choose("");
    verifyAgain();
    retry((n) => n + 1);
  }
  useEffect(() => {
    if (!restore.current || access === "checking") return;
    restore.current = false;
    if (
      !visible ||
      !url ||
      documentActive ||
      document.hidden ||
      !frame.current ||
      (document.activeElement !== document.body &&
        document.activeElement !== frame.current)
    )
      return;
    toFluxer(frame.current.contentWindow,
      { type: "orgmap:restore-editor" },
      new URL(url).origin,
    );
  }, [visible, access, documentActive, restore, url]);
  // Change the cached identity once per mount. Never render a mismatched
  // account, and do not loop if the provider returns the wrong identity.
  const switched = useRef(false);
  const restoreChannel = useRef(false);
  useEffect(() => {
    if (verification !== "mismatch" || access !== "visible" || !active ||
        !url || switched.current || !previousViewer.current || !frame.current?.contentWindow) return;
    switched.current = true;
    restoreChannel.current = true;
    setNativePath("");
    setDirect(false);
    setVerification("checking");
    toFluxer(frame.current.contentWindow, {
      type: "orgmap:switch-account",
      previous: previousViewer.current,
    }, url);
  }, [verification, access, active, url]);
  const [destination, navigate] = useState(route ?? initialRoute);
  const guild = destination?.split("/")[2];
  const awaitingLogin = verification === "checking" || verification === "login";
  useEffect(() => {
    if (import.meta.env?.VITE_ORGMAP_INLINE_SSO !== "1" || !active ||
        access !== "visible" || status !== "ready" || !url || !frame.current ||
        !awaitingLogin) return;
    return listenForInlineSso(frame.current, new URL(url).origin);
  }, [active, access, status, url, guild, attempt, awaitingLogin]);
  useEffect(() => {
    if (!url || status !== "ready") return;
    const origin = new URL(url).origin;
    let paint = 0;
    const receive = (event: MessageEvent) => {
      const data = fromFluxer(event, frame.current?.contentWindow, origin);
      if (data?.type === "orgmap:painted" && data.value === viewer) {
        window.cancelAnimationFrame(paint);
        paint = window.requestAnimationFrame(() => setPainted(true));
      }
      if (data?.type !== "orgmap:viewer") return;
      window.cancelAnimationFrame(paint);
      setPainted(false);
      const { value } = data;
      if (value === "login" || value === "checking" || value === "unavailable")
        setVerification(value);
      else {
        previousViewer.current = value === viewer ? undefined : value;
        setVerification(value === viewer ? "confirmed" : "mismatch");
      }
    };
    window.addEventListener("message", receive);
    return () => {
      window.cancelAnimationFrame(paint);
      window.removeEventListener("message", receive);
    };
  }, [viewer, url, status]);
  useEffect(() => {
    if (verification !== "checking" || status !== "ready") return;
    const timer = window.setTimeout(
      () => setVerification("unavailable"),
      12000,
    );
    return () => window.clearTimeout(timer);
  }, [viewer, verification, status]);
  // The embedded conversation stays mounted behind a page or board. Restore
  // its canonical URL without reloading the frame and losing an unsent draft.
  const resumedLink = useRef<string | undefined>(undefined);
  const [resumePending, setResumePending] = useState(false);
  function resumeConversation() {
    if (access === "checking") {
      setResumePending(true);
      return;
    }
    const link = visible && liveLink ? liveLink : undefined;
    resumedLink.current = link;
    onResume(link);
  }
  useEffect(() => {
    if (!resumePending || access === "checking") return;
    setResumePending(false);
    if (documentActive && visible) resumeConversation();
  }, [resumePending, access, documentActive, visible]);
  useEffect(() => {
    const resumed = resumedLink.current;
    resumedLink.current = undefined;
    if (active && route) {
      // A native channel switch changes history inside the frame, not its src.
      // Changing src to the same live destination would reload the whole app.
      const link = conversationLink(routes, route);
      if (link && (link === resumed || link === liveLink)) return;
      setDirect(false);
      navigate(route);
    }
  }, [route, active]);
  useEffect(() => {
    if (!url || !nativePath) return;
    const roomPath = conversationLink(routes, nativePath)?.split("?")[0];
    const deliberationLabel =
      visible && deliberationsEnabled && channel ? newDeliberationLabel : undefined;
    toFluxer(frame.current?.contentWindow,
      {
        type: "orgmap:room", nativePath, roomPath, deliberationLabel,
        deliberationOrganization: deliberationLabel ? organizationId : undefined,
      },
      new URL(url).origin,
    );
  }, [visible, nativePath, routes, url, deliberationsEnabled, channel, newDeliberationLabel, organizationId]);
  useEffect(() => {
    if (!restoreChannel.current || !visible || !url || !destination) return;
    if (!direct && !nativePath) return;
    restoreChannel.current = false;
    if (direct) toFluxer(frame.current?.contentWindow,
      { type: "orgmap:switch", direct: false, fallback: destination }, url,
    );
  }, [visible, direct, nativePath, destination, url]);
  function switchSection(next: boolean) {
    if (url && next !== direct)
      toFluxer(frame.current?.contentWindow,
        { type: "orgmap:switch", direct: next, fallback: destination },
        new URL(url).origin,
      );
  }
  useEffect(() => {
    if (!active || !url || status !== "ready") return;
    const theme = () => {
      const node = frame.current;
      if (!node) return;
      const css = getComputedStyle(node);
      const colors = Object.fromEntries(
        [
          "primary",
          "on-primary",
          "primary-ink",
          "primary-hover",
          "surface",
          "neutral",
          "subtle",
          "line",
          "ink",
          "muted",
        ].map((name) => [name, css.getPropertyValue("--mare-" + name).trim()]),
      );
      toFluxer(node.contentWindow,
        {
          type: "orgmap:theme",
          mode:
            document.documentElement.dataset.accountTheme === "dark"
              ? "dark"
              : "light",
          locale: document.documentElement.lang || "pt-BR",
          colors,
        },
        new URL(url).origin,
      );
    };
    const observer = new MutationObserver(theme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-account-theme", "data-org-theme"],
    });
    const host = frame.current?.closest("[data-org-theme],.app-shell");
    if (host)
      observer.observe(host, {
        attributes: true,
        attributeFilter: ["style", "data-org-theme", "class"],
      });
    theme();
    const update = () =>
      toFluxer(frame.current?.contentWindow,
        { type: "orgmap:document", active: documentActive },
        new URL(url).origin,
      );
    update();
    function receive(event: MessageEvent) {
      const data = fromFluxer(event, frame.current?.contentWindow, new URL(url!).origin);
      if (!data) return;
      if (data.type === "orgmap:location") {
        setNativePath(data.path);
        setOpenThread({ id: data.threadId, parent: data.parentPath });
        copyRequest.current++;
        setCopyStatus("idle");
      }
      // Geometry can arrive before the viewer. Retain it for the first
      // embedded document without granting any access to frame actions.
      if (data.type === "orgmap:layout") onLayout(data.left);
      // The client reports its route once, often before login verification.
      // Keep it private until the viewer is confirmed. Gate every action.
      if (data.type === "orgmap:section")
        setDirect(data.direct);
      if (
        data.type === "orgmap:space-result" &&
        pendingSpace.current &&
        data.requestId === pendingSpace.current.requestId
      ) {
        const pending = pendingSpace.current;
        pendingSpace.current = null;
        window.clearTimeout(pending.timer);
        pending.resolve({
          ok: data.ok,
          error: data.error,
        });
      }
      if (!visible) return;
      if (data.type === "orgmap:open-deliberation" && deliberationsEnabled && channel && !documentActive &&
          data.organization === organizationId && data.nativePath === nativePath) {
        setDeliberationPanel({ id: data.id, room: channel.id, scope: deliberationScope });
      }
      if (data.type === "orgmap:deliberation-draft" && !documentActive)
        prepareDeliberation(data.href, channel);
      if (data.type === "orgmap:governance-draft" && !documentActive) {
        const link = data.href;
        if (link && /^\/channels\/[0-9a-f-]{36}\?fluxerMessage=[1-9][0-9]{15,19}$/.test(link) &&
          fluxerAnchor(link, routes)) showGovernanceDraft({link,preferred:data.kind});
        else context.notify("Responda à mensagem que você quer usar como origem.");
      }
      if (
        data.type === "orgmap:pick" &&
        data.guildId === guild
      )
        choose(data.request);
      if (
        data.type === "orgmap:open-space-modal" &&
        data.guildId === guild
      ) {
        setNativeSpace(data.request ? data : undefined);
        if (data.request) toFluxer(frame.current?.contentWindow, {
          type: "orgmap:space-dialog", action: "accept", request: data.request,
        }, new URL(url!).origin);
        setSpaceGuild(data.guildId);
      }
      if (data.type === "orgmap:ready") {
        update();
        theme();
      }
      if (data.type === "orgmap:right")
        setRight({ kind: data.kind, open: data.open });
      if (data.type === "orgmap:resume" && documentActive) onResume();
      if (data.type === "orgmap:open-board") onBoard(data.boardId);
      if (data.type === "orgmap:open-channel-page") onPage(data.pageId);
    }
    window.addEventListener("message", receive);
    return () => {
      observer.disconnect();
      window.removeEventListener("message", receive);
    };
  }, [
    active,
    visible,
    url,
    status,
    onPage,
    onBoard,
    onLayout,
    onResume,
    documentActive,
    routes,
    deliberationsEnabled,
    deliberationScope,
    organizationId,
    nativePath,
    channel,
    context.navigate,
    context.notify,
    destination,
  ]);
  useEffect(() => {
    if (active) start(true);
  }, [active]);
  useEffect(() => {
    if (!started || !url) return;
    const controller = new AbortController();
    let live = true;
    setMenu(false);
    setNativePath("");
    setOpenThread(undefined);
    setDirect(false);
    setRight({ kind: "none", open: false });
    openBots("");
    setStatus("checking");
    setIntegratedNav(false);
    setCompactMobile(false);
    setMobileList(false);
    setTrigger(undefined);
    const timer = window.setTimeout(() => controller.abort(), 6000);
    void readiness.consume(url, controller.signal)
      .then(result => { if (live) setStatus(result); })
      .finally(() => window.clearTimeout(timer));
    return () => {
      live = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [started, url, attempt]);
  // Moving focus out of the frame can revalidate the session between
  // pointerdown and click. Keep static controls mounted, but never expose
  // conversation links or dispatch commands until verification succeeds.
  const rechecking =
    active && access === "checking" && verification === "confirmed";
  const [pendingNote, requestNote] = useState<string>();
  useEffect(() => {
    if (rechecking || !pendingNote) return;
    requestNote(undefined);
    if (visible && pendingNote === sharePath) onNote?.(pendingNote);
  }, [pendingNote, rechecking, visible, sharePath, onNote]);
  const [pendingTab, setPendingTab] = useState<boolean>();
  useEffect(() => {
    if (rechecking || pendingTab === undefined) return;
    if (visible && !documentActive) switchSection(pendingTab);
    setPendingTab(undefined);
  }, [rechecking, pendingTab, visible, documentActive]);
  useEffect(() => {
    if (!visible && !rechecking) {
      if (!active) choose("");
      if (spaceGuild && nativeSpace?.request && url && !pendingSpace.current) {
        toFluxer(frame.current?.contentWindow, {
          type: "orgmap:space-dialog", request: nativeSpace.request, action: "cancel",
        }, new URL(url).origin);
      }
      setMenu(false);
      setSpaceGuild("");
      showDirectory(false);
      showGovernanceDraft(undefined);
    }
  }, [active, visible, rechecking, nativeSpace, spaceGuild, url]);
  const creationScope = [context.organizationId, context.bootstrap.membership.id,
    context.bootstrap.authorizationRevision, viewer].join(":");
  const pendingScope = ["orgmap-fluxer-creation",context.organizationId,
    context.bootstrap.membership.id,viewer].join(":");
  const [creationChoices, setCreationChoices] = useState<{
    scope: string; value: ChannelCreationChoices;
  }>();
  const [spaceOptionsState, setSpaceOptionsState] = useState<{
    scope: string; value: SpaceCreationOptions;
  }>();
  const [openCreation, setOpenCreation] = useState("");
  const newChannelTrigger = useRef<HTMLButtonElement>(null);
  const choices = creationChoices?.scope === creationScope ? creationChoices.value : undefined;
  const spaceOptions = spaceOptionsState?.scope === creationScope ? spaceOptionsState.value : undefined;
  useEffect(() => {
    if (!active) {
      setOpenCreation("");
      setSpaceOptionsState(undefined);
      setCreationChoices(undefined);
      return;
    }
    if (documentActive || direct || access === "denied" || access === "changed" ||
        verification === "login" || verification === "mismatch" || verification === "unavailable") {
      setOpenCreation("");
      return;
    }
    if (!visible) return;
    const controller = new AbortController();
    if (creationMode === "none" || creationMode === "channels") setSpaceOptionsState(undefined);
    else void context.api<SpaceCreationOptions>(
      "/organizations/" + context.organizationId + "/collaboration/fluxer-spaces/options",
      { signal: controller.signal },
    ).then(({ data }) => {
      if (!controller.signal.aborted) setSpaceOptionsState({ scope: creationScope, value: data });
    }).catch(() => {
      if (!controller.signal.aborted) setSpaceOptionsState(undefined);
    });
    if (creationMode === "none" || creationMode === "spaces") setCreationChoices(undefined);
    else void context.api<ChannelCreationChoices>(
      "/organizations/" + context.organizationId + "/collaboration/fluxer-channel-creation",
      { signal: controller.signal },
    ).then(({ data }) => {
      if (!controller.signal.aborted) setCreationChoices({scope:creationScope,value:data});
    }).catch(() => {
      if (!controller.signal.aborted) setCreationChoices(undefined);
    });
    return () => controller.abort();
  }, [active, access, verification, visible, documentActive, direct, creationMode, creationScope, context.api, context.organizationId]);
  function closeCreation() {
    setOpenCreation("");
    requestAnimationFrame(() => newChannelTrigger.current?.focus());
  }
  // Keep the trigger mounted through the focus check, like the conversation
  // tabs. An activation during that check only records the current scope.
  const showSpaceTrigger = (visible || rechecking) && !documentActive && !direct && !!spaceOptions?.canCreate && !!guild;
  const showCreationTrigger = !showSpaceTrigger && (visible || rechecking) && !documentActive && !direct &&
    !!choices && ((choices.general || !!choices.circles.length) || !!sessionStorage.getItem(pendingScope));
  const canOpenCreation = visible && showCreationTrigger;

  useEffect(() => {
    if (verification !== "login") {
      setLoginSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setLoginSlow(true), 10000);
    return () => window.clearTimeout(timer);
  }, [verification, attempt]);

  // Only delegate controls after the exact embedded client confirms its
  // toolbar is mounted. Older clients and compact layouts keep the host UI.
  const creation = showSpaceTrigger ? "space" : showCreationTrigger ? "channel" : "none";
  useEffect(() => {
    if (!url || !active || status !== "ready") return;
    const origin = new URL(url).origin;
    const sync = () => toFluxer(frame.current?.contentWindow, {
      type: "orgmap:navigation", creation: visible ? creation : "none",
      menuOpen: visible && menu && anchored, compact: true,
    }, origin);
    function receive(event: MessageEvent) {
      const client = frame.current;
      const data = fromFluxer(event, client?.contentWindow, origin);
      if (!client || !data) return;
      if (data.type === "orgmap:mobile-tools") {
        setMobileList(!!data.list);
        setCompactMobile(data.compact);
        if (data.compact) setMenu(false);
        return;
      }
      if (data.type === "orgmap:navigation-ready") {
        setIntegratedNav(data.enabled);
        if (!data.enabled) { setMenu(false); setTrigger(undefined); }
        sync();
        return;
      }
      if (data.type === "orgmap:ready") sync();
      if (!visible || data.type !== "orgmap:action" || documentActive || !integratedNav) return;
      switch (data.action) {
        case "channels": switchSection(false); break;
        case "direct": switchSection(true); break;
        case "create":
          if (showSpaceTrigger && guild) { setNativeSpace(undefined); setSpaceGuild(guild); }
          else if (showCreationTrigger) setOpenCreation(creationScope);
          break;
        case "menu": {
          const rect = client.getBoundingClientRect();
          setTrigger({...data, x: rect.left + data.x, y: rect.top + data.y});
          setMenu(true);
          break;
        }
      }
    }
    window.addEventListener("message", receive);
    sync();
    return () => window.removeEventListener("message", receive);
  }, [url, active, status, visible, direct, destination, documentActive, integratedNav, creation,
    guild, creationScope, menu, anchored]);
  useLayoutEffect(() => {
    const panel = optionsRef.current;
    if (!menu || !anchored || !trigger || !panel) return;
    panel.style.left = Math.max(8, Math.min(window.innerWidth - 8, trigger.x) - panel.offsetWidth) + "px";
    panel.style.top = Math.max(8, Math.min(trigger.y + 6, window.innerHeight - panel.offsetHeight - 8)) + "px";
    panel.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({preventScroll:true});
  }, [menu, anchored, trigger]);
  useEffect(() => { setMenu(false); }, [nativePath, documentActive, active]);
  // Compatibility with a previously cached client that lacks the paint signal.
  useEffect(() => {
    if (verification !== "confirmed" || painted) return;
    const timer = window.setTimeout(() => setPainted(true), 3200);
    return () => window.clearTimeout(timer);
  }, [verification, painted, attempt]);
  const showBootOverlay =
    active && !!url &&
    (status === "checking" || status === "ready") &&
    (access === "visible" || access === "checking") &&
    (verification === "checking" || verification === "login" || (verification === "confirmed" && !painted));

  const navigation = (
    <nav className="fluxer-switcher" data-anchored={anchored || undefined} aria-label="Navegação das conversas">
      {documentActive ? (
        <button
          className="fluxer-tab"
          aria-label="Voltar à conversa"
          onClick={resumeConversation}
        >
          <ChevronLeft size={17} />
          <span>
            Voltar<span className="fluxer-return-detail"> à conversa</span>
          </span>
        </button>
      ) : (
        <>
          <button
            className="fluxer-tab fluxer-channel-tab"
            aria-pressed={!direct}
            onClick={() =>
              visible ? switchSection(false) : setPendingTab(false)
            }
          >
            <Hash size={16} />
            <span>Canais</span>
          </button>
          <button
            className="fluxer-tab"
            aria-pressed={direct}
            onClick={() =>
              visible ? switchSection(!direct) : setPendingTab(!direct)
            }
          >
            <Mail size={16} />
            <span>Diretas</span>
          </button>
        </>
      )}
      <div
        className="fluxer-actions"
        style={
          !visible && documentActive ? { visibility: "hidden" } : undefined
        }
      >
        {(visible || rechecking) && sharePath && onNote && (
          <button className="fluxer-note-shortcut" type="button"
            title="Anotar na Base pessoal" aria-label="Criar anotação da conversa"
            onClick={() => { setMenu(false); requestNote(sharePath); }}>
            <FilePlus2 size={17} />
          </button>
        )}
        {showSpaceTrigger && (
          <button ref={newChannelTrigger} className="fluxer-new-channel" title="Adicionar espaço"
            aria-label="Adicionar espaço" onClick={() => { setNativeSpace(undefined); if (guild) setSpaceGuild(guild); }}>
            <Plus size={17} />
          </button>
        )}
        {showCreationTrigger && (
          <button ref={newChannelTrigger} className="fluxer-new-channel" title="Novo canal"
            aria-label="Novo canal" onClick={() => setOpenCreation(creationScope)}>
            <Plus size={17} />
          </button>
        )}
        {!documentActive && right.kind !== "none" && url && (
          <button
            style={!visible ? { visibility: "hidden" } : undefined}
            title={
              right.open ? "Recolher painel direito" : "Mostrar painel direito"
            }
            aria-label={
              (right.open ? "Recolher" : "Mostrar") +
              (right.kind === "thread"
                ? " painel do tópico"
                : right.kind === "activity"
                  ? " atividade recente"
                  : " lista de membros")
            }
            aria-expanded={right.open}
            onClick={() =>
              toFluxer(frame.current?.contentWindow,
                { type: "orgmap:toggle-right" },
                new URL(url).origin,
              )
            }
          >
            {right.open ? (
              <PanelRightClose size={18} />
            ) : (
              <PanelRightOpen size={18} />
            )}
          </button>
        )}
        <button
          ref={menuTrigger}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            flushSync(() => setMenu(true));
            const items =
              menuTrigger.current?.parentElement?.querySelectorAll<HTMLButtonElement>(
                ".fluxer-options button:not(:disabled)",
              );
            if (items)
              items[event.key === "ArrowUp" ? items.length - 1 : 0]?.focus();
          }}
          aria-label="Mais opções de Canais"
          aria-expanded={visible && menu}
          onClick={() => setMenu(!menu)}
        >
          <Ellipsis size={18} />
        </button>
        {visible && menu && (
          <div
            ref={optionsRef}
            className="fluxer-options"
            role="group"
            aria-label="Opções de Canais"
            onKeyDown={(event) => {
              if (event.target instanceof HTMLTextAreaElement) return;
              if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key))
                return;
              event.preventDefault();
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
              );
              const step = event.key === "ArrowDown" ? 1 : -1;
              const current = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              items[
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? items.length - 1
                    : (current + step + items.length) % items.length
              ]?.focus();
            }}
          >
            {sharePath && (
              <button
                onClick={async () => {
                  const request = ++copyRequest.current;
                  try {
                    await navigator.clipboard.writeText(
                      new URL(sharePath, window.location.origin).href,
                    );
                    if (request === copyRequest.current)
                      setCopyStatus("copied");
                  } catch {
                    if (request === copyRequest.current)
                      setCopyStatus("manual");
                  }
                }}
              >
                <Link2 size={15} />
                <span aria-live="polite">
                  {copyStatus === "copied"
                    ? "Link copiado"
                    : copyStatus === "manual"
                      ? "Tentar copiar novamente"
                      : copyLabel}
                </span>
              </button>
            )}
            {sharePath && onNote && (
              <ChannelRelated context={context} path={sharePath} close={() => setMenu(false)} />
            )}
            {sharePath && onNote && (
              <button onClick={() => {
                setMenu(false);
                onNote(sharePath);
              }}>
                <FilePlus2 size={15} />
                Anotar na Base pessoal
              </button>
            )}
            {anchored && trigger?.favorite !== undefined && (
              <button className="fluxer-preferences"
                onClick={() => channelCommand("favorite")}
                onContextMenu={event => { event.preventDefault(); channelCommand("favorite-options"); }}
              >
                <Star size={18} fill={trigger.favorite ? "currentColor" : "none"} />
                {trigger.favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
              </button>
            )}
            {anchored && trigger?.notifications && (
              <button onClick={() => channelCommand("notifications")}>
                <Bell size={18} /> Notificações deste canal
              </button>
            )}
            {channel && (
              <button
                onClick={() => {
                  setMenu(false);
                  openBots(channel.id);
                }}
              >
                <Bot size={15} />
                Bots do OrgMap
              </button>
            )}
            {sharePath && copyStatus === "manual" && (
              <label className="fluxer-copy-manual">
                Copie o link selecionado
                <textarea
                  rows={5}
                  spellCheck={false}
                  readOnly
                  autoFocus
                  value={new URL(sharePath, window.location.origin).href}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => {
                    const field = e.currentTarget;
                    if (field.selectionStart === field.selectionEnd)
                      field.select();
                  }}
                />
              </label>
            )}
            {governanceLink && deliberationsEnabled && (
              <button onClick={() => {
                setMenu(false);
                const source = channels.find(({ id }) => governanceLink.startsWith("/channels/" + id + "?"));
                prepareDeliberation(governanceLink, source);
              }}>
                <MessagesSquare size={15} />
                {deliberationCopy("Criar deliberação a partir desta mensagem")}
              </button>
            )}
            {governanceLink && (
              <button onClick={() => {
                setMenu(false);
                showGovernanceDraft({link:governanceLink});
              }}>
                <Waypoints size={15} />
                Preparar na governança
              </button>
            )}
            {!documentActive && (
              <button onClick={() => {
                setMenu(false);
                showDirectory(true);
              }}>
                <ListFilter size={15} />
                Explorar canais
              </button>
            )}
            <button className="fluxer-maintenance" onClick={reconnect}>
              <RefreshCw size={15} />
              Recarregar conversas
            </button>
            {onPolicy && (
              <button onClick={() => { setMenu(false); onPolicy(); }}>
                <Settings2 size={18} /> Permissões de criação de canais
              </button>
            )}
          </div>
        )}
      </div>
    </nav>
  );
  return (
    <section
      className="fluxer-panel"
      data-deliberation-open={activeDeliberation ? "true" : undefined}
      data-reading={active && (visible || rechecking) && compactMobile && !documentActive || undefined}
      data-expanded="true"
      data-resource-blocked={
        documentActive && access !== "visible" ? true : undefined
      }
      hidden={!active}
      aria-label="Conversas da organização"
    >
      {active && (visible || rechecking) && mobileList && !compactMobile && !documentActive && tools && url &&
        createPortal(<button type="button" className="fluxer-close-tools" aria-label="Voltar aos atalhos de conversas"
          onClick={() => toFluxer(frame.current?.contentWindow, {type:"orgmap:close-tools"}, new URL(url).origin)}>
          <ChevronLeft size={20}/>
        </button>, tools)}
      {((active && documentActive) ||
        ((visible || rechecking) &&
          status === "ready" &&
          (nativePath || direct))) &&
        (anchored ? (menu && navigation) : tools ? createPortal(navigation, tools) : navigation)}
      {visible && channel && bots === channel.id && (
        <FluxerBots
          key={bots}
          c={context}
          room={channel}
          close={() => {
            openBots("");
            requestAnimationFrame(focusMenu);
          }}
        />
      )}
      {active && choices && openCreation === creationScope && url && guild && frame.current && (
        <FluxerChannelComposer key={creationScope} context={context} choices={choices}
          frame={frame.current} origin={new URL(url).origin} guild={guild} scopeKey={pendingScope}
          suspended={!canOpenCreation}
          onClose={closeCreation}
          onConfirmed={() => {
            closeCreation();
            refreshAfterCreation();
            context.notify("Canal criado.");
          }}
        />
      )}
      {visible && !documentActive && governanceDraft && fluxerAnchor(governanceDraft.link, routes) && (
        <FluxerGovernanceDraft key={governanceDraft.link} context={context} link={governanceDraft.link}
          preferred={governanceDraft.preferred} defaultCircle={originCircle}
          close={() => {
            showGovernanceDraft(undefined);
            requestAnimationFrame(focusMenu);
          }} />
      )}
      {visible && !documentActive && directory && (
        <FluxerDirectory context={context} viewer={viewer} routes={routes}
          filter={directoryCircle} onFilter={setDirectoryCircle} close={closeDirectory}
          open={(path) => {
            const link = conversationLink(routes, path);
            if (link) {
              closeDirectory();
              onResume(link);
            }
          }} />
      )}
      {(visible || rechecking) && spaceGuild && url && (
        <FluxerSpaceModal
          key={creationScope + spaceGuild + (nativeSpace?.request ?? "")}
          paused={rechecking}
          native={nativeSpace}
          rooms={resources}
          options={nativeSpace ? undefined : spaceOptions}
          onClose={() => {
            if (pendingSpace.current) return;
            if (nativeSpace?.request) toFluxer(frame.current?.contentWindow, {
              type: "orgmap:space-dialog", request: nativeSpace.request, action: "cancel",
            }, new URL(url).origin);
            flushSync(() => setSpaceGuild(""));
            frame.current?.focus();
          }}
          onCreate={async (space: SpaceCreateRequest) => {
            if (!interactive.current) return { ok: false };
            if (spaceOptions && !nativeSpace) {
              try {
                const { data } = await context.api<{
                  channelId: string;
                  guildId: string;
                  roomId: string | null;
                  route: string;
                }>(
                  "/organizations/" + context.organizationId + "/collaboration/fluxer-spaces",
                  {
                    method: "POST",
                    body: space,
                    expectedSessionCsrf: context.session.csrfToken,
                  },
                );
                flushSync(() => setSpaceGuild(""));
                if (!interactive.current) return { ok: true };
                if (space.type !== 998 && space.type !== 2 && data.route) {
                  toFluxer(frame.current?.contentWindow,
                    { type: "orgmap:navigate", path: data.route },
                    new URL(url).origin,
                  );
                }
                frame.current?.focus();
                refreshAfterCreation();
                context.notify(
                  space.type === 998 && space.url?.startsWith(window.location.origin)
                    ? "Atalho adicionado aos Canais."
                    : space.isPrivate
                      ? "Canal privado criado."
                      : "Espaço criado.",
                );
                return { ok: true };
              } catch {
                return { ok: false, error: "Não foi possível criar o espaço. Confira suas permissões e tente novamente." };
              }
            }
            const kind = space.type;
            const nativeRequest = nativeSpace?.request;
            if (kind === 13 && !nativeRequest) return { ok: false, error: "Palco indisponível." };
            return new Promise((resolve) => {
              const requestId = crypto.randomUUID();
              const timer = window.setTimeout(() => {
                if (pendingSpace.current?.requestId === requestId) {
                  pendingSpace.current = null;
                  resolve({ ok: false, error: "Tempo esgotado ao criar espaço." });
                }
              }, 10000);
              pendingSpace.current = {
                requestId,
                timer,
                resolve: (result) => {
                  resolve(result);
                  if (result.ok) {
                    flushSync(() => setSpaceGuild(""));
                    if (!interactive.current) return;
                    frame.current?.focus();
                    if (!(nativeSpace && space.isPrivate)) context.notify(
                      space.type === 998 && space.url?.startsWith(window.location.origin)
                        ? "Atalho adicionado aos Canais."
                        : "Espaço criado.",
                    );
                  }
                },
              };
              const target = frame.current?.contentWindow;
              const origin = new URL(url).origin;
              if (nativeRequest) toFluxer(target, {
                type: "orgmap:space-dialog", action: "submit", request: nativeRequest, requestId, space,
              }, origin);
              else if (kind !== 13) toFluxer(target, {
                type: "orgmap:space-create", requestId, guildId: spaceGuild, space: { ...space, type: kind },
              }, origin);
            });
          }}
        />
      )}
      {visible && pick && url && (
        <FluxerPicker
          rooms={resources}
          onPick={(room) => {
            // Return keyboard ownership before the embedded modal renders the choice.
            flushSync(() => choose(""));
            frame.current?.focus();
            toFluxer(frame.current?.contentWindow,
              {
                type: "orgmap:resource",
                request: pick,
                id: room?.id,
                kind: room?.kind,
                title: room?.title,
              },
              new URL(url).origin,
            );
          }}
        />
      )}
      {showBootOverlay && (
        <div className="fluxer-boot-overlay">
          <div className="fluxer-status">
            <ChannelLoading />
            {loginSlow && (
              <button type="button" onClick={reconnect}>
                <RefreshCw size={14} /> Reiniciar entrada
              </button>
            )}
          </div>
        </div>
      )}
      {rechecking && painted && (
        <div className="conversation-privacy" data-panel={right.open || undefined} aria-hidden="true">
          <WorkspaceSurface area="chat" />
        </div>
      )}
      {access !== "visible" && access !== "checking" && (
          <div className="fluxer-status fluxer-session" role="status">
            {access === "unavailable" ? (
              <WifiOff size={24} aria-hidden />
            ) : (
              <LockKeyhole size={24} aria-hidden />
            )}
            <strong>
              {access === "changed"
                  ? "Sua sessão mudou"
                  : access === "denied"
                    ? "O acesso aos canais mudou"
                    : "Não foi possível confirmar seu acesso"}
            </strong>
            {access === "denied" && (
              <p>
                Recarregue para ver as conversas disponíveis para sua conta.
              </p>
            )}
            {access === "unavailable" && (
              <p>
                Confira sua conexão. O conteúdo fica oculto até confirmarmos seu
                acesso.
              </p>
            )}
            {access === "unavailable" && (
              <button onClick={verifyAgain}>Tentar novamente</button>
            )}
            {(access === "changed" || access === "denied") && (
              <button onClick={() => window.location.reload()}>
                Recarregar Canais
              </button>
            )}
          </div>
        )}
      {(verification === "mismatch" || verification === "unavailable") && (
        <div className="fluxer-status fluxer-session" role="alert">
          <LockKeyhole size={24} aria-hidden />
          <strong>
            {verification === "mismatch"
              ? "Há outra conta conectada"
              : "Não foi possível verificar a conta"}
          </strong>
          <p>
            As conversas continuam ocultas. Confirme a conta usada para entrar
            no OrgMap.
          </p>
          {verification === "mismatch" && url && access === "visible" ? (
            <button onClick={() => {
              const target = frame.current?.contentWindow;
              if (!target || !previousViewer.current) return reconnect();
              setVerification("checking");
              toFluxer(target, {
                type: "orgmap:switch-account",
                previous: previousViewer.current,
              }, url);
            }}>Usar minha conta do OrgMap</button>
          ) : <button onClick={reconnect}>Tentar entrar novamente</button>}
        </div>
      )}
      {verification !== "unavailable" && access !== "changed" &&
        access !== "denied" &&
        status === "ready" &&
        url ? (
        <iframe
          hidden={!active || access !== "visible" || (verification !== "confirmed" && verification !== "login")}
          data-orgmap-sso={active && access === "visible" ? "ready" : undefined}
          name={"orgmap-guild-" + guild}
          ref={frame}
          key={attempt}
          title="Conversas da organização"
          referrerPolicy="no-referrer"
          allow={import.meta.env.VITE_FLUXER_VOICE === "1" ? "microphone 'src'" : undefined}
          src={
            destination &&
            /^\/channels\/\d{16,20}\/\d{16,20}(?:\/threads\/[1-9]\d{15,19})?(?:\/[1-9]\d{15,19})?$/.test(
              destination,
            )
              ? new URL(destination, url).href
              : url
          }
        />
      ) : (
        verification !== "unavailable" && access === "visible" && !showBootOverlay && (
          <div className="fluxer-status" role="status">
            <MessagesSquare size={30} aria-hidden />
            <strong>
              {!url
                ? "Endereço local inválido"
                : status === "checking"
                  ? "Abrindo conversas…"
                  : "Conversas indisponíveis"}
            </strong>
            {status === "unconfigured" && (
              <p>O login pelo OrgMap ainda não está configurado no Fluxer. Peça a quem administra a instalação para conferir o acesso único.</p>
            )}
            {(status === "offline" || status === "unconfigured") && (
              <>
                <button onClick={reconnect}>Tentar novamente</button>
              </>
            )}
          </div>
        )
      )}
      {activeDeliberation && <ChannelDeliberationPanel
        context={context} id={activeDeliberation} verified={visible} onClose={closeDeliberation}
      />}
    </section>
  );
}
