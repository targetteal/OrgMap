import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { FeatureContext } from "../../feature-contract";
import { channelCheckPending, useFluxerSession, verifiedViewer } from "./FluxerSession";

test("Fluxer resume requires a fresh grant, ignores stale responses and stops on a new account", async () => {
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  let account = "a",
    granted = false,
    refreshes = 0,
    slow = false;
  let release: (() => void) | undefined;
  let reported: Record<string,string> | undefined;
  let freshRoutes: Record<string,string> | undefined;
  const routes = { r: "/channels/12345678901234567/22345678901234567" };
  const c = {
    organizationId: "org",
    session: { account: { id: "a" } },
    bootstrap: { membership: { id: "m" } },
    refreshSession: async () => {
      refreshes++;
    },
    api: async (path: string) => {
      if (path === "/me")
        return {
          data: {
            account: { id: account },
            organizations: [{ id: "org", memberId: "m" }],
          },
        };
      assert.equal(path, "/organizations/org/collaboration");
      const reply = {
        data: {
          enabled: ["chat"],
          fluxerViewer: "b".repeat(64),
          fluxerRoutes: granted ? freshRoutes ?? routes : undefined,
        },
      };
      if (slow)
        await new Promise<void>((r) => {
          release = r;
        });
      return reply;
    },
  } as unknown as FeatureContext;
  const report = (catalog: import("./model").Catalog) => { reported = catalog.fluxerRoutes; };
  function View() {
    const { access } = useFluxerSession(c, true, routes, "b".repeat(64), undefined, report);
    return createElement("span", null, access);
  }
  const focus = async () => {
    await act(async () => {
      window.dispatchEvent(new dom.window.Event("focus"));
    });
  };
  try {
    await act(async () => root.render(createElement(View)));
    await focus();
    assert.equal(host.textContent, "denied");
    await act(async () => root.unmount());
    const additive = createRoot(host);
    try {
      granted = true;
      freshRoutes = { ...routes, extra: "/channels/12345678901234567/32345678901234567" };
      await act(async () => additive.render(createElement(View)));
      await focus();
      assert.deepEqual(reported, freshRoutes);
      // A route replacement still fails closed, even if the new channel remains.
      freshRoutes = { ...freshRoutes, r: "/channels/12345678901234567/42345678901234567" };
      await focus();
      assert.equal(host.textContent, "denied");
    } finally {
      await act(async () => additive.unmount());
    }
    freshRoutes = undefined;
    const next = createRoot(host);
    try {
      granted = true;
      slow = true;
      await act(async () => next.render(createElement(View)));
      await focus();
      assert.equal(host.textContent, "visible");
      assert.equal(channelCheckPending(c), true);
      await act(async () => {
        window.dispatchEvent(new dom.window.Event("pagehide"));
      });
      assert.equal(host.textContent, "checking");
      assert.equal(channelCheckPending(c), false);
      slow = false;
      account = "b";
      await focus();
      assert.equal(host.textContent, "changed");
      assert.equal(refreshes, 1);
      await act(async () => release!());
      assert.equal(host.textContent, "changed");
    } finally {
      await act(async () => next.unmount());
    }
  } finally {
    dom.window.close();
  }
});

test("an older or malformed catalog cannot authorize the embedded client", () => {
  for (const fluxerViewer of [
    undefined,
    null,
    false,
    1,
    "",
    "a".repeat(63),
    "x".repeat(64),
    "a".repeat(65),
  ])
    assert.equal(
      verifiedViewer({ fluxerViewer, fluxerRoutes: { r: "/channels/1/2" } }),
      undefined,
    );
  assert.equal(
    verifiedViewer({ fluxerViewer: "b".repeat(64) }),
    "b".repeat(64),
  );
});

test("a quick tab return verifies once, while a peer or reconnect immediately blocks stale access", async () => {
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  let peer!: { onmessage?: (event: { data: string }) => void };
  class Peer {
    onmessage?: (event: { data: string }) => void;
    constructor() { peer = this; }
    close() {}
  }
  Object.assign(dom.window, { BroadcastChannel: Peer });
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  const routes = { room: "/channels/12345678901234567/22345678901234567" };
  const viewer = "a".repeat(64);
  let account = "one";
  const calls: string[] = [];
  const releases: (() => void)[] = [];
  const context = {
    organizationId: "org",
    session: { account: { id: account }, csrfToken: "session" },
    bootstrap: { membership: { id: "member", orgRole: "OWNER" } },
    api: async (path: string) => {
      calls.push(path);
      if (path === "/me") {
        const data = { account: { id: account }, csrfToken: "session",
          organizations: [{ id: "org", memberId: "member", orgRole: "OWNER" }] };
        await new Promise<void>(resolve => releases.push(resolve));
        return { data };
      }
      return { data: { enabled: ["chat"], fluxerViewer: viewer, fluxerRoutes: routes } };
    },
  } as unknown as FeatureContext;
  function View() {
    return createElement("span", null, useFluxerSession(context, true, routes, viewer).access);
  }
  const visibility = (hidden: boolean) => act(async () => {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    document.dispatchEvent(new dom.window.Event("visibilitychange"));
  });
  const fire = (event: string) => act(async () => {
    window.dispatchEvent(new dom.window.Event(event));
  });
  try {
    await act(async () => root.render(createElement(View)));
    await visibility(true);
    assert.equal(host.textContent, "checking");
    await visibility(false);
    assert.equal(host.textContent, "checking");
    assert.equal(channelCheckPending(context), true);
    await act(async () => releases.shift()!());
    assert.equal(host.textContent, "visible");
    await fire("focus");
    assert.deepEqual(calls, ["/me", "/organizations/org/collaboration"]);
    // A separate window focus stays visually steady even on a slow connection.
    await fire("blur");
    await fire("focus");
    assert.equal(host.textContent, "visible");
    assert.equal(channelCheckPending(context), true);
    await fire("online");
    assert.equal(host.textContent, "checking");
    await act(async () => releases.shift()!());
    assert.equal(host.textContent, "checking");
    assert.equal(channelCheckPending(context), true);
    await act(async () => releases.shift()!());
    assert.equal(host.textContent, "visible");
    // A response started by a peer while hidden cannot unmask the next visit.
    await visibility(true);
    await act(async () => peer.onmessage!({ data: "verify" }));
    await visibility(false);
    await act(async () => releases.shift()!());
    assert.equal(host.textContent, "checking");
    // A peer signing in to a different account supersedes the pending return.
    account = "two";
    await act(async () => peer.onmessage!({ data: "verify" }));
    assert.equal(host.textContent, "checking");
    await act(async () => releases.pop()!());
    assert.equal(host.textContent, "changed");
    await act(async () => releases.shift()!());
    assert.equal(host.textContent, "changed");
    assert.equal(calls.filter(path => path !== "/me").length, 2);
    assert.equal(channelCheckPending(context), false);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test("creation refreshes in place once and does not repeat when returning from Base", async () => {
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  const viewer = "b".repeat(64);
  let routes: Record<string, string> = { r: "/channels/12345678901234567/22345678901234567" };
  const added = { ...routes, extra: "/channels/12345678901234567/32345678901234567" };
  const calls: string[] = [];
  let release!: () => void;
  let create!: () => void;
  let revoked = false;
  const c = {
    organizationId: "org",
    session: { account: { id: "a" } },
    bootstrap: { membership: { id: "m" } },
    api: async (path: string) => {
      calls.push(path);
      if (path === "/me") return { data: {
        account: { id: "a" }, organizations: [{ id: "org", memberId: "m" }],
      } };
      await new Promise<void>(resolve => { release = resolve; });
      return { data: {
        enabled: ["chat"], fluxerViewer: viewer, fluxerRoutes: revoked ? {} : added,
      } };
    },
  } as unknown as FeatureContext;
  const report = () => { routes = added; };
  function View({ active }: { active: boolean }) {
    const session = useFluxerSession(c, active, routes, viewer, undefined, report);
    create = session.refreshAfterCreation;
    return createElement("span", null, session.access);
  }
  const render = (active: boolean) => act(async () => root.render(createElement(View, { active })));
  try {
    await render(true);
    await act(async () => create());
    assert.equal(host.textContent, "visible");
    await act(async () => release());
    assert.equal(host.textContent, "visible");
    await render(false);
    await render(true);
    assert.equal(host.textContent, "visible");
    assert.deepEqual(calls, ["/me", "/organizations/org/collaboration"]);
    revoked = true;
    await act(async () => create());
    await act(async () => release());
    assert.equal(host.textContent, "denied");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
