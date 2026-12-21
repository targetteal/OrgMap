import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createServer } from "vite";
import type { FeatureContext } from "../../feature-contract";
import { includesChannels, retentionMs } from "./FluxerRetention";
import { channelGrant, sameConversationAccess } from "./FluxerSession";
import type { Catalog } from "./model";

const route = "/channels/12345678901234567/22345678901234567";
const full = {
  enabled: ["chat", "pages", "boards"],
  rooms: [{ id: "r", title: "Oficina", kind: "channel" }],
  fluxerViewer: "b".repeat(64),
  fluxerRoutes: { r: route },
  fluxerOrigin: "https://chat.example.org",
} satisfies Catalog & { fluxerViewer: string };
const grant = channelGrant(full)!;

test("retention accepts additional channels but never replaces a previous grant", () => {
  assert.ok(grant);
  assert.ok(includesChannels(full, grant));
  assert.equal(includesChannels({ ...full, rooms: [] }, grant), false);
  assert.equal(channelGrant({ ...full, enabled: ["pages"] }), undefined);
  assert.equal(channelGrant({ ...full, fluxerRoutes: {} }), undefined);
  assert.ok(
    sameConversationAccess(grant, {
      ...grant,
      routes: { ...grant.routes, extra: "another" },
    }),
  );
  for (const invalid of [
    { ...grant, origin: "https://other.example.org" },
    { ...grant, viewer: "c".repeat(64) },
    { ...grant, routes: { r: "changed" } },
    { ...grant, routes: {} },
  ])
    assert.equal(sameConversationAccess(grant, invalid), false);
});

test("the shell keeps one confirmed iframe while tools replace each other", async () => {
  const dom = new JSDOM("<main></main>", {
    url: "https://orgmap.example.org",
    pretendToBeVisual: true,
  });
  const peers = new Set<Peer>();
  class Peer {
    onmessage?: (event: { data: string }) => void;
    constructor() { peers.add(this); }
    close() { peers.delete(this); }
    postMessage(data: string) {
      for (const peer of peers) if (peer !== this) peer.onmessage?.({ data });
    }
  }
  Object.assign(dom.window, { BroadcastChannel: Peer });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    MutationObserver: dom.window.MutationObserver,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 204 });
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  const vite = await createServer({
    root: new URL("../../../", import.meta.url).pathname,
    configFile: false,
    logLevel: "error",
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom",
  });
  const { FluxerMount, useFluxerOutlet } = await vite.ssrLoadModule("/src/features/collaboration/FluxerMount.tsx");
  const { Fluxer } = await vite.ssrLoadModule("/src/features/collaboration/Fluxer.tsx");
  const unsubscribers = new Map<number, () => void>();
  let expires: (() => void) | undefined;
  const setTimeout = dom.window.setTimeout.bind(dom.window);
  const clearTimeout = dom.window.clearTimeout.bind(dom.window);
  dom.window.setTimeout = ((fn: () => void, ms: number) => {
    if (ms <= retentionMs && ms > retentionMs - 300) {
      const id = setTimeout(() => {}, retentionMs);
      expires = fn;
      unsubscribers.set(id, () => { expires = undefined; });
      return id;
    }
    return setTimeout(fn, ms);
  }) as typeof dom.window.setTimeout;
  dom.window.clearTimeout = (id) => {
    if (id !== undefined) unsubscribers.get(id)?.();
    if (id !== undefined) unsubscribers.delete(id);
    clearTimeout(id);
  };

  let parked = false;
  let removeResources: (() => void) | undefined;
  function Space({ current }: { current?: typeof grant }) {
    const noop = () => {};
    const outlet = useFluxerOutlet(current ? {
      Component: Fluxer,
      grant: current,
      shellClass: "co-shell co-active",
      sidebarWidth: 0,
      props: {
        channels: full.rooms,
        resources: [],
        creationMode: "none",
        documentActive: false,
        initialRoute: route,
        onPage: noop,
        onBoard: noop,
        onLayout: noop,
        onResume: noop,
        onVerifiedCatalog: noop,
      },
    } : undefined);
    parked = !!outlet?.isParked();
    removeResources = () => outlet?.checkResources({ enabled: ["pages"], rooms: [] });
    return <div>{current ? "Editor de Canais" : "Outra ferramenta"}</div>;
  }
  function context(path: string, account = "a", organizationId = "org", authorizationRevision = 1) {
    return {
      path, organizationId, session: { account: { id: account } },
      bootstrap: { membership: { id: "member" }, authorizationRevision },
      api: async (path: string) => ({
        data: path === "/me"
          ? { account: { id: account }, organizations: [{ id: organizationId, memberId: "member" }] }
          : full,
      }),
    } as unknown as FeatureContext;
  }
  const render = (
    c: FeatureContext | null,
    current?: typeof grant,
  ) => act(async () => root.render(
    <FluxerMount context={c}>
      <Space key={c?.path} current={current} />
    </FluxerMount>,
  ));
  const iframe = () => host.querySelector("iframe");
  const confirm = async () => {
    for (let i = 0; i < 40 && !iframe(); i++)
      await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 25)));
    const current = iframe();
    assert.ok(current);
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.MessageEvent("message", {
        data: { type: "orgmap:viewer", value: grant.viewer },
        origin: grant.origin,
        source: current.contentWindow,
      }));
    });
    assert.equal(current.hidden, false);
    return current;
  };
  try {
    await render(context("/projects"));
    assert.equal(iframe(), null);
    await render(context("/channels"), grant);
    const first = await confirm();
    const originalWindow = first.contentWindow;
    const signal = (value: string) => act(async () => {
      dom.window.dispatchEvent(new dom.window.MessageEvent("message", {
        data: { type: "orgmap:painted", value }, origin: grant.origin, source: originalWindow,
      }));
    });
    assert.ok(host.querySelector(".fluxer-boot-overlay"));
    await signal("c".repeat(64));
    assert.ok(host.querySelector(".fluxer-boot-overlay"));
    await signal(grant.viewer);
    await act(async () => new Promise<void>(resolve => window.requestAnimationFrame(() => resolve())));
    assert.equal(host.querySelector(".fluxer-boot-overlay"), null);
    // Checking the final state alone misses a hide/show in one React commit.
    const changes: MutationRecord[] = [];
    const observer = new dom.window.MutationObserver(records => changes.push(...records));
    observer.observe(first, { attributes: true, attributeFilter: ["hidden", "src", "data-orgmap-sso"] });
    for (const path of ["/channels/page", "/channels/board", "/channels"]) {
      await render(context(path), grant);
      assert.equal(iframe(), first);
      assert.equal(first.contentWindow, originalWindow);
      assert.equal(first.hidden, false);
    }
    observer.disconnect();
    assert.deepEqual(changes.map(record => record.attributeName), []);
    // Focus checks must not unmount the form or expose its draft while hidden.
    const dialog = dom.window.HTMLDialogElement.prototype;
    dialog.showModal = function () { this.open = true; };
    dialog.close = function () { this.open = false; };
    const raf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
    try {
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.MessageEvent("message", {
          data: { type: "orgmap:open-space-modal", guildId: route.split("/")[2] },
          origin: grant.origin, source: originalWindow,
        }));
      });
      const draft = host.querySelector<HTMLInputElement>(".fluxer-space-modal input");
      assert.ok(draft);
      await act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!
          .set!.call(draft, "oficina");
        draft.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await act(async () => { window.dispatchEvent(new dom.window.Event("pagehide")); });
      assert.equal(draft.closest("dialog")?.style.visibility, "hidden");
      assert.equal(host.textContent?.includes("Verificando acesso"), false);
      await act(async () => { window.dispatchEvent(new dom.window.Event("focus")); });
      assert.equal(host.querySelector(".fluxer-space-modal input"), draft);
      assert.equal(draft.value, "oficina");
      assert.equal(draft.closest("dialog")?.style.visibility, "");
    } finally {
      globalThis.requestAnimationFrame = raf;
    }
    await render(context("/projects"));
    assert.equal(iframe(), first);
    assert.equal(first.hidden, true);
    assert.equal(document.querySelector(".fluxer-switcher"), null);
    const deadline = expires;
    assert.ok(deadline);
    await render(context("/meetings"));
    assert.equal(iframe(), first);
    assert.equal(expires, deadline);
    await render(context("/channels"));
    assert.equal(iframe(), first);
    assert.equal(first.hidden, true);
    assert.equal(parked, true);
    await render(context("/channels"), grant);
    assert.equal(iframe(), first);
    assert.equal(first.contentWindow, originalWindow);
    assert.equal(first.hidden, false);
    await render(context("/projects"));
    await act(async () => expires!());
    assert.equal(iframe(), null);

    await render(context("/channels"), grant);
    assert.notEqual(await confirm(), first);
    await render(context("/knowledge"));
    await act(async () => removeResources!());
    assert.equal(iframe(), null);

    await render(context("/channels"), grant);
    await confirm();
    await render(context("/projects"));
    const peer = new Peer();
    await act(async () => peer.postMessage("verify"));
    peer.close();
    assert.equal(iframe(), null);

    for (const changed of [
      context("/projects", "b"),
      context("/projects", "a", "other-org"),
      context("/projects", "a", "org", 2),
      null,
    ]) {
      await render(context("/channels"), grant);
      await confirm();
      await render(context("/projects"));
      await render(changed);
      assert.equal(iframe(), null);
    }

    await render(context("/channels"), grant);
    for (let i = 0; i < 40 && !iframe(); i++)
      await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 25)));
    assert.ok(iframe());
    await render(context("/projects"));
    assert.equal(iframe(), null);
  } finally {
    await act(async () => root.unmount());
    await vite.close();
    dom.window.close();
    globalThis.fetch = originalFetch;
  }
  assert.equal(peers.size, 0);
  assert.equal(expires, undefined);
});

test("a page automation request cannot follow a shared page into Canais", async () => {
  const { PageAutomationLaunch, usePageAutomationLaunch } =
    await import("./PageAutomationLaunch");
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("main")!);
  let launch!: ReturnType<typeof usePageAutomationLaunch>;
  function Consumer() {
    launch = usePageAutomationLaunch();
    return null;
  }
  const render = (path: string) =>
    act(async () => {
      root.render(
        <PageAutomationLaunch path={path}>
          <Consumer />
        </PageAutomationLaunch>,
      );
    });
  try {
    await render("/knowledge");
    await act(async () => launch.request("page"));
    await render("/knowledge/page");
    assert.equal(launch.roomId, "page");
    await render("/channels/page");
    assert.equal(launch.roomId, undefined);
    await render("/knowledge/page");
    assert.equal(launch.roomId, undefined);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test("leaving during a quiet focus check hides the panel, ignores stale results and denies a new origin", async () => {
  const { useFluxerSession } = await import("./FluxerSession");
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  let delayed = true;
  let release!: () => void;
  let reads = 0;
  const context = {
    organizationId: "org",
    session: { account: { id: "account" } },
    bootstrap: { membership: { id: "member" } },
    api: async (path: string) => {
      reads++;
      if (path === "/me") {
        if (delayed)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return {
          data: {
            account: { id: "account" },
            organizations: [{ id: "org", memberId: "member" }],
          },
        };
      }
      return { data: { ...full, fluxerOrigin: "https://other.example.org" } };
    },
  } as unknown as import("../../feature-contract").FeatureContext;
  function Session({ active }: { active: boolean }) {
    const { access } = useFluxerSession(
      context,
      active,
      grant.routes,
      grant.viewer,
      undefined,
      undefined,
      grant.origin,
    );
    return <span>{access}</span>;
  }
  const focus = () =>
    act(async () => {
      window.dispatchEvent(new dom.window.Event("focus"));
    });
  try {
    await act(async () => root.render(<Session active />));
    await focus();
    assert.equal(host.textContent, "visible");
    await act(async () => root.render(<Session active={false} />));
    await act(async () => release());
    await focus();
    assert.equal(reads, 1);
    assert.equal(host.textContent, "checking");
    delayed = false;
    await act(async () => root.render(<Session active />));
    await focus();
    assert.equal(host.textContent, "denied");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
