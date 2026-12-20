import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import {
  channelGrant,
  retentionMs,
  sameConversationAccess,
  useFluxerRetention,
} from "./FluxerRetention";
import { announceChannelSession } from "./FluxerSession";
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

test("a single parked document expires, drops revoked rooms and only accepts signals from other tabs", async () => {
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  const peers = new Set<Peer>();
  class Peer {
    onmessage?: (event: { data: string }) => void;
    constructor() {
      peers.add(this);
    }
    close() {
      peers.delete(this);
    }
    postMessage(data: string) {
      for (const other of peers)
        if (other !== this) other.onmessage?.({ data });
    }
  }
  let expire: (() => void) | undefined;
  Object.assign(dom.window, {
    BroadcastChannel: Peer,
    setTimeout: (fn: () => void, ms: number) => {
      assert.equal(ms, retentionMs);
      expire = fn;
      return 1;
    },
    clearTimeout: () => {
      expire = undefined;
    },
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("main")!);
  let state!: ReturnType<typeof useFluxerRetention>;
  function Frame() {
    state = useFluxerRetention();
    return null;
  }
  const park = async () => {
    await act(async () => state.hold(grant));
    assert.equal(peers.size, 1);
    assert.equal(state.held, grant);
  };
  try {
    await act(async () => root.render(createElement(Frame)));
    const resources: Catalog = { enabled: full.enabled, rooms: full.rooms };
    await park();
    const originalDeadline = expire;
    await act(async () => state.accept(resources, false));
    await act(async () => announceChannelSession());
    assert.equal(state.held, grant);
    assert.equal(expire, originalDeadline);
    await act(async () => expire!());
    assert.equal(state.held, undefined);
    await park();
    const otherTab = new Peer();
    await act(async () => otherTab.postMessage("verify"));
    otherTab.close();
    assert.equal(state.held, undefined);
    await park();
    await act(async () => state.accept({ ...resources, rooms: [] }, false));
    assert.equal(state.held, undefined);
    await park();
    await act(async () =>
      state.accept({ ...resources, enabled: ["boards"] }, false),
    );
    assert.equal(state.held, undefined);
    await park();
    await act(async () => state.accept(full, true));
    assert.equal(state.generation, 0);
    await park();
    await act(async () =>
      state.accept({ ...full, fluxerRoutes: { r: "changed" } }, true),
    );
    assert.equal(state.generation, 1);
    assert.equal(state.held, undefined);
    await park();
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
  assert.equal(peers.size, 0);
  assert.equal(expire, undefined);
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

test("interrupting a focus check hides the panel, ignores stale results and denies a new origin", async () => {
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
    assert.equal(host.textContent, "checking");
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
