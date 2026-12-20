// Runs in the isolated Fluxer origin. Exchange only navigation, never tokens or document bodies.
// Production builds can pin the shell through ORGMAP_FLUXER_SHELL_ORIGIN.
const shell =
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.ORGMAP_FLUXER_SHELL_ORIGIN || "http://qa.orgmap.localhost:5289";
let sourceRoom: {
  path: string; native: string; deliberationLabel?: string; deliberationOrganization?: string;
} | undefined;
export function orgMapJump(
  channel: {
    id: string;
    guildId?: string | null;
    parentId?: string | null;
    isThread(): boolean;
  },
  messageId?: string,
) {
  if (!sourceRoom || location.pathname !== sourceRoom.native) return;
  const root = channel.isThread() ? channel.parentId : channel.id;
  if (
    sourceRoom.native.split("/").slice(0, 4).join("/") !=
    "/channels/" + channel.guildId + "/" + root
  )
    return;
  if (
    !/^[1-9]\d{15,19}$/.test(channel.id) ||
    (messageId && !/^[1-9]\d{15,19}$/.test(messageId))
  )
    return;
  const url = new URL(sourceRoom.path, shell);
  if (channel.isThread()) url.searchParams.set("fluxerThread", channel.id);
  if (messageId) url.searchParams.set("fluxerMessage", messageId);
  return url.href;
}
function orgMapDeliberationLabel(channel: Parameters<typeof orgMapJump>[0]) {
  if (window.parent === window || channel.isThread() || !orgMapJump(channel)) return;
  return sourceRoom?.deliberationLabel;
}

function startOrgMapDeliberation(
  channel: Parameters<typeof orgMapJump>[0],
  replyTo?: string,
) {
  if (!orgMapDeliberationLabel(channel)) return false;
  const href = orgMapJump(channel, replyTo);
  if (!href) return false;
  window.parent.postMessage({
    type: "orgmap:deliberation-draft",
    href: href.slice(shell.length),
  }, shell);
  return true;
}

export function orgMapDeliberationAction(channel: Parameters<typeof orgMapJump>[0]) {
  const label = orgMapDeliberationLabel(channel);
  if (label) return { label, onClick: () => { startOrgMapDeliberation(channel); } };
}

export function orgMapGovernanceCommand(
  text: string,
  channel: Parameters<typeof orgMapJump>[0],
  replyTo?: string,
) {
  if (window.parent === window) return false;
  const command = text.trim();
  if (command === "/deliberacao" || command === "/deliberação")
    return startOrgMapDeliberation(channel, replyTo);
  const kind = command === "/tensao" ? "tensions" : command === "/proposta" ? "proposals" : undefined;
  if (!kind) return false;
  const messageId = replyTo ?? /^\/channels\/\d+\/\d+\/(\d+)$/.exec(location.pathname)?.[1];
  const href = messageId && !channel.isThread() ? orgMapJump(channel,messageId) : undefined;
  window.parent.postMessage({ type:"orgmap:governance-draft", kind, href:href?.slice(shell.length) },shell);
  return true;
}
export function connectOrgMap() {
  if (window.parent !== window) {
    const send = (type: string, detail: Record<string, unknown> = {}) =>
      window.parent.postMessage({ type, ...detail }, shell);
    const rootElement = document.documentElement;
    let deliberationTrigger: HTMLAnchorElement | undefined;
    let deliberationAck: number | undefined;
    function setDeliberationPanel(open: boolean) {
      clearTimeout(deliberationAck);
      deliberationAck = undefined;
      rootElement.toggleAttribute("data-orgmap-deliberation-panel", open);
    }
    window.addEventListener("click", (event) => {
      const organization = sourceRoom?.deliberationOrganization;
      if (!organization || sourceRoom?.native !== location.pathname ||
          event.defaultPrevented || event.button !== 0 || event.altKey ||
          event.ctrlKey || event.metaKey || event.shiftKey ||
          !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) return;
      const target = new URL(anchor.href);
      if (target.origin !== shell || target.hash || target.username || target.password) return;
      const id = /^\/deliberations\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(target.pathname)?.[1];
      const requested = target.searchParams.getAll("organizationId");
      if (!id || [...target.searchParams.keys()].some(key => key !== "organizationId") ||
          requested.length > 1 || (requested.length && requested[0] !== organization)) return;
      deliberationTrigger = anchor;
      setDeliberationPanel(true);
      deliberationAck = window.setTimeout(() => setDeliberationPanel(false), 1500);
      event.preventDefault();
      event.stopImmediatePropagation();
      send("orgmap:open-deliberation", { id, organization, nativePath: location.pathname });
    }, true);
    rootElement.setAttribute("data-orgmap-shell", "");
    const memberButton =
      'button[data-flx="channel.channel-header.channel-header-icon.toggle-members"]';
    const threadPanel = '[data-flx="threads.thread-side-panel.panel"]';
    const activityPanel =
      '[data-flx="channel.active-now.active-now-sidebar.sidebar"]';
    const rightPanel = () =>
      window.innerWidth > 800
        ? document.querySelector<HTMLElement>(threadPanel + "," + activityPanel)
        : null;
    let lastState = "",
      collapsedPanel: Element | null = null;
    let lastPath = "";
    let conversation = "",
      direct: boolean | undefined;
    let lastThread: string | undefined;
    type Topic = { threadId: string; parentPath?: string };
    let lastParent: string | undefined;
    let currentThread: () => Topic | undefined = () => undefined;
    function reportLocation() {
      const path = location.pathname;
      const topic = currentThread();
      if (path === lastPath && topic?.threadId === lastThread &&
          topic?.parentPath === lastParent) return;
      if (path !== lastPath) sourceRoom = undefined;
      lastPath = path;
      lastThread = topic?.threadId;
      lastParent = topic?.parentPath;
      send("orgmap:location", {
        path: /^\/channels\/\d+\/\d+/.test(path) ? path : "",
        ...topic,
      });
    }
    // Load after bootstrap. Auth and navigation also import the embedded bridge.
    void Promise.all([
      import("mobx"),
      import("@app/features/navigation/state/Navigation"),
      import("@app/features/threads/state/ChannelThreads"),
    ]).then(([{ autorun }, { default: navigation }, { default: threads }]) => {
      currentThread = () => {
        const [, guild, channel] =
          /^\/channels\/(\d+)\/(\d+)(?:\/|$)/.exec(location.pathname) ?? [];
        if (!guild || !channel || window.name !== "orgmap-guild-" + guild ||
            navigation.guildId !== guild || navigation.channelId !== channel) return;
        const id = navigation.threadId ?? channel;
        if (!/^[1-9]\d{15,19}$/.test(id)) return;
        const thread = threads.getThread(id);
        if (thread?.guildId !== guild || thread.id !== id ||
            !thread.parentId || !/^[1-9]\d{15,19}$/.test(thread.parentId) ||
            thread.parentId === id) return;
        if (thread.parentId === channel) return { threadId: id };
        if (id === channel) return {
          threadId: id,
          parentPath: `/channels/${guild}/${thread.parentId}`,
        };
      };
      autorun(reportLocation);
    }).catch(() => {
      // The original path bridge stays available during a failed chunk load.
      currentThread = () => undefined;
      reportLocation();
    });
    function rightState() {
      reportLocation();
      if (/^\/channels\/\d+\/\d+/.test(location.pathname))
        conversation = location.pathname;
      const inDirect = location.pathname.startsWith("/channels/@me");
      if (inDirect !== direct && location.pathname.startsWith("/channels/")) {
        direct = inDirect;
        send("orgmap:section", { direct });
      }
      if (collapsedPanel && window.innerWidth <= 800) {
        collapsedPanel.removeAttribute("data-orgmap-folded");
        collapsedPanel = null;
      }
      const thread = rightPanel();
      const members = document.querySelector<HTMLButtonElement>(memberButton);
      if (thread !== collapsedPanel) collapsedPanel = null;
      const kind = thread
        ? thread.matches(activityPanel)
          ? "activity"
          : "thread"
        : members && !members.disabled
          ? "members"
          : "none";
      const open = thread
        ? !collapsedPanel
        : members?.getAttribute("aria-pressed") === "true";
      const state = kind + open;
      if (state !== lastState) {
        send("orgmap:right", { kind, open });
        lastState = state;
      }
    }
    // Retain only local DOM references. Draft content never leaves this origin.
    let editor: HTMLElement | null = null;
    let caret: Range | null = null;
    document.addEventListener("focusin", (event) => {
      const target = event.target;
      editor =
        target instanceof HTMLElement &&
        target.isContentEditable &&
        target.closest(
          '[data-flx="channel.lexical-channel-textarea-content.textarea-outer"]',
        )
          ? target
          : null;
      caret = null;
    });
    document.addEventListener("selectionchange", () => {
      const selection = window.getSelection();
      if (
        editor &&
        selection?.rangeCount &&
        editor.contains(selection.anchorNode) &&
        editor.contains(selection.focusNode)
      )
        caret = selection.getRangeAt(0).cloneRange();
    });
    let activeCreation = "";
    window.addEventListener("message", (e) => {
      if (e.source !== window.parent || e.origin !== shell) return;
      if (e.data?.type === "orgmap:deliberation-panel" && typeof e.data.open === "boolean") {
        setDeliberationPanel(e.data.open);
        return;
      }
      if (e.data?.type === "orgmap:restore-deliberation-focus") {
        if (deliberationTrigger?.isConnected) deliberationTrigger.focus({ preventScroll: true });
        deliberationTrigger = undefined;
        return;
      }
      if (e.data?.type === "orgmap:switch-account") {
        // A stale frame must never log out a newer identity. The parent can
        // request a fresh OIDC login, but cannot choose the next user.
        const previous = reportedViewer;
        if (!previous || e.data.previous !== previous || switching ||
            !/^orgmap-guild-[1-9]\d{15,19}$/.test(window.name)) return;
        switching = true;
        void import("@app/features/auth/state/Accounts").then(async ({ default: accounts }) => {
          if (reportedViewer !== previous) return;
          await accounts.logout({ redirectPath: "/login?sso=1" });
        }).catch(() => {
          send("orgmap:viewer", { value: "unavailable" });
        }).finally(() => { switching = false; });
        return;
      }
      if (e.data?.type === "orgmap:channel-create") {
        const { operationId, guildId, draft } = e.data;
        const id = /^[1-9]\d{15,19}$/;
        if (activeCreation || typeof operationId !== "string" ||
            !/^[a-f0-9-]{36}$/.test(operationId) || !id.test(guildId) ||
            window.name !== "orgmap-guild-" + guildId ||
            draft?.type !== 0 || typeof draft.name !== "string" ||
            !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(draft.name) ||
            (draft.parent_id !== null && !id.test(draft.parent_id)) ||
            !Array.isArray(draft.permission_overwrites) || draft.permission_overwrites.length > 100)
          return;
        activeCreation = operationId;
        void import("@app/features/platform/transport/RestTransport").then(async ({ http }) => {
          const response = await http.post("/guilds/" + guildId + "/channels", {
            body: {name:draft.name,type:0,parent_id:draft.parent_id,
              permission_overwrites:draft.permission_overwrites},
            headers: {"X-Audit-Log-Reason": "orgmap-create:" + operationId},
            mode: "strict", retries: 0, timeoutMs: 9000,
          });
          send("orgmap:channel-result", {
            operationId, refused: [400, 401, 403, 404, 422].includes(response.status),
          });
        }).catch((error: unknown) => {
          const status = (error as { status?: number } | null)?.status;
          send("orgmap:channel-result", {
            operationId, refused: typeof status === "number" && [400, 401, 403, 404, 422].includes(status),
          });
        }).finally(() => { activeCreation = ""; });
        return;
      }
      if (e.data?.type === "orgmap:space-create") {
        const { requestId, guildId, space } = e.data;
        const id = /^[1-9]\d{15,19}$/;
        const allowedTypes = new Set([0, 2, 5, 15, 16, 998]);
        if (
          activeCreation ||
          typeof requestId !== "string" ||
          !/^[a-f0-9-]{36}$/i.test(requestId) ||
          !id.test(guildId) ||
          window.name !== "orgmap-guild-" + guildId ||
          !space ||
          !allowedTypes.has(space.type) ||
          typeof space.name !== "string"
        )
          return;
        const name = space.name.trim().slice(0, 100);
        if (!name) {
          send("orgmap:space-result", { requestId, ok: false, error: "Informe um nome válido." });
          return;
        }
        const body: Record<string, unknown> = { name, type: space.type };
        if (space.type === 998) {
          if (typeof space.url !== "string") {
            send("orgmap:space-result", { requestId, ok: false, error: "Endereço inválido." });
            return;
          }
          let validUrl = false;
          try {
            const parsed = new URL(space.url);
            validUrl =
              parsed.protocol === "https:" ||
              (parsed.origin === shell &&
                (/^\/channels\/[a-f0-9-]{36}$/i.test(parsed.pathname) ||
                  /^\/boards\/[a-f0-9-]{36}$/i.test(parsed.pathname)));
          } catch {
            validUrl = false;
          }
          if (!validUrl) {
            send("orgmap:space-result", { requestId, ok: false, error: "Endereço não permitido." });
            return;
          }
          body.url = space.url;
        } else if (space.isPrivate === true) {
          body.permission_overwrites = [{ id: guildId, type: 0, allow: "0", deny: "1024" }];
        }
        activeCreation = requestId;
        void import("@app/features/platform/transport/RestTransport")
          .then(async ({ http }) => {
            const response = await http.post("/guilds/" + guildId + "/channels", {
              body,
              mode: "strict",
              retries: 0,
              timeoutMs: 9000,
            });
            const created = response.body as { id?: unknown } | undefined;
            const channelId = typeof created?.id === "string" && id.test(created.id) ? created.id : undefined;
            if (response.ok && channelId && space.type !== 998 && space.type !== 2) {
              const target = "/channels/" + guildId + "/" + channelId;
              history.pushState(null, "", target);
              window.dispatchEvent(new PopStateEvent("popstate"));
              requestAnimationFrame(rightState);
            }
            send("orgmap:space-result", {
              requestId,
              ok: !!response.ok,
              channelId,
              error: response.ok ? undefined : "Não foi possível criar o espaço.",
            });
          })
          .catch(() => {
            send("orgmap:space-result", {
              requestId,
              ok: false,
              error: "Não foi possível criar o espaço.",
            });
          })
          .finally(() => {
            activeCreation = "";
          });
        return;
      }
      if (e.data?.type === "orgmap:restore-editor") {
        if (
          document.hidden ||
          !editor?.isConnected ||
          !editor.getClientRects().length ||
          (document.activeElement !== document.body &&
            document.activeElement !== editor)
        )
          return;
        const saved = caret;
        const input = editor;
        input.focus({ preventScroll: true });
        if (saved && input.contains(saved.commonAncestorContainer)) {
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(saved);
        }
        return;
      }
      if (
        e.data?.type === "orgmap:room" &&
        e.data.nativePath === location.pathname
      ) {
        sourceRoom =
          typeof e.data.roomPath === "string" &&
          /^\/channels\/[a-f0-9-]{36}$/i.test(e.data.roomPath)
            ? {
                path: e.data.roomPath,
                native: e.data.nativePath,
                deliberationLabel: typeof e.data.deliberationLabel === "string" ? e.data.deliberationLabel : undefined,
                deliberationOrganization: typeof e.data.deliberationOrganization === "string" ? e.data.deliberationOrganization : undefined,
              }
            : undefined;
        return;
      }
      if (
        e.data?.type === "orgmap:navigate" &&
        typeof e.data.path === "string"
      ) {
        const navMatch = /^\/channels\/([1-9]\d{15,19})\/([1-9]\d{15,19})$/.exec(e.data.path);
        if (navMatch && window.name === "orgmap-guild-" + navMatch[1]) {
          conversation = e.data.path;
          if (e.data.path !== location.pathname) {
            history.pushState(null, "", e.data.path);
            window.dispatchEvent(new PopStateEvent("popstate"));
            requestAnimationFrame(rightState);
          }
        }
        return;
      }
      if (
        e.data?.type === "orgmap:switch" &&
        typeof e.data.direct === "boolean"
      ) {
        const path = e.data.direct
          ? "/channels/@me"
          : conversation || e.data.fallback;
        if (
          path !== "/channels/@me" &&
          !(
            typeof path === "string" &&
            /^\/channels\/\d+\/\d+(?:\/threads\/\d+)?(?:\/\d+)?$/.test(path)
          )
        )
          return;
        if (
          path !== location.pathname &&
          location.pathname.startsWith("/channels/")
        ) {
          history.pushState(null, "", path);
          window.dispatchEvent(new PopStateEvent("popstate"));
          requestAnimationFrame(rightState);
        }
        return;
      }
      if (e.data?.type === "orgmap:toggle-right") {
        const panel = rightPanel();
        if (panel) {
          collapsedPanel = collapsedPanel === panel ? null : panel;
          panel.toggleAttribute("data-orgmap-folded", !!collapsedPanel);
        } else document.querySelector<HTMLButtonElement>(memberButton)?.click();
        requestAnimationFrame(rightState);
      }
      if (
        e.data?.type !== "orgmap:theme" ||
        !["dark", "light"].includes(e.data.mode)
      )
        return;
      rootElement.dataset.orgmapTheme = e.data.mode;
      for (const name of [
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
      ]) {
        const color = e.data.colors?.[name];
        if (typeof color === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color))
          rootElement.style.setProperty("--om-" + name, color);
      }
      if (typeof e.data.locale === "string" && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(e.data.locale)) {
        const requestedLocale = e.data.locale;
        void import("@app/app/I18n")
          .then(({ applyLocaleChange }) => {
            applyLocaleChange(requestedLocale);
          })
          .catch(() => {});
      }
      window.dispatchEvent(new Event("orgmap:theme"));
    });
    const layout = '[data-flx="app.guild-layout.guild-main-content--8"]';
    let selected = "",
      observed: HTMLElement | null = null,
      previous = -1;
    const sync = () => {
      const main = document.querySelector<HTMLElement>(layout);
      if (main !== observed) {
        if (observed) {
          observer.unobserve(observed);
          observed.inert = false;
        }
        observed = main;
        if (main) observer.observe(main);
      }
      const x = main ? Math.round(main.getBoundingClientRect().left) : 0;
      if (x !== previous) {
        send("orgmap:layout", { left: x });
        previous = x;
      }
      if (main) main.inert = !!selected;
      rightState();
    };
    const observer = new ResizeObserver(sync);
    const init = () => {
      const root = document.getElementById("root");
      if (!root) return;
      let queued = false;
      let lastChannel: Element | null = null;
      const schedule = () => {
        if (!queued) {
          queued = true;
          requestAnimationFrame(() => {
            queued = false;
            sync();
          });
        }
      };
      new MutationObserver(schedule).observe(root, {
        childList: true,
        attributes: true,
        attributeFilter: ["aria-pressed", "disabled"],
        subtree: true,
      });
      window.addEventListener("resize", schedule);
      document.addEventListener(
        "click",
        (event) => {
          if (!(event.target instanceof Element)) return;
          if (
            collapsedPanel &&
            event.target.closest(
              '[data-flx*="thread"],[data-flx*="forum-post"],[data-scroll-id^="channel-"]',
            )
          ) {
            collapsedPanel.removeAttribute("data-orgmap-folded");
            collapsedPanel = null;
            schedule();
          }
          lastChannel = event.target.closest("[data-scroll-id^=channel-]");
          if (!selected) return;
          if (
            event.target.closest(
              '[data-flx="app.generic-channel-item.long-pressable.click"],[data-flx*="sidebar-thread-list"],[data-flx*="guild-list-item"],[data-flx*="home-button"]',
            )
          )
            send("orgmap:resume");
        },
        true,
      );
      window.addEventListener("message", (event) => {
        if (
          event.origin !== shell ||
          event.source !== window.parent ||
          event.data?.type !== "orgmap:document"
        )
          return;
        selected = event.data.active ? "yes" : "";
        if (!selected || lastChannel) {
          document
            .querySelectorAll("[data-orgmap-selected]")
            .forEach((n) => n.removeAttribute("data-orgmap-selected"));
          if (selected && lastChannel)
            lastChannel.setAttribute("data-orgmap-selected", "");
        }
        document.documentElement.toggleAttribute(
          "data-orgmap-document",
          !!selected,
        );
        sync();
      });
      send("orgmap:ready");
      sync();
    };
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", init, { once: true });
    else init();
  }
}

// A cached login in this origin may not belong to the current OrgMap account.
// Report only a guild-scoped fingerprint. The host never receives a token.
let reportedViewer: string | undefined;
let switching = false;
let viewerRevision = 0;
let loginVisible = false;
export async function reportOrgMapViewer(userId: string | null) {
  if (window.parent === window) return;
  const guild = /^orgmap-guild-([1-9]\d{15,19})$/.exec(window.name)?.[1];
  if (!guild) return;
  const revision = ++viewerRevision;
  reportedViewer = undefined;
  const send = (value: string) =>
    window.parent.postMessage({ type: "orgmap:viewer", value }, shell);
  send(!userId && loginVisible ? "login" : "checking");
  if (!userId) return;
  try {
    const bytes = new TextEncoder().encode(
      "orgmap-fluxer-v1:" + guild + ":" + userId,
    );
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    if (revision === viewerRevision) {
      reportedViewer = Array.from(new Uint8Array(digest), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      send(reportedViewer);
    }
  } catch {
    if (revision === viewerRevision) send("unavailable");
  }
}
export function reportOrgMapLogin() {
  if (window.parent === window || !window.name.startsWith("orgmap-guild-"))
    return;
  loginVisible = true;
  window.parent.postMessage({ type: "orgmap:viewer", value: "login" }, shell);
  return () => {
    loginVisible = false;
    window.parent.postMessage(
      { type: "orgmap:viewer", value: "checking" },
      shell,
    );
  };
}
