import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { FeatureContext } from "../../feature-contract";
import { useFluxerSession, verifiedViewer } from "./FluxerSession";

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
      assert.equal(host.textContent, "checking");
      await act(async () => {
        window.dispatchEvent(new dom.window.Event("pagehide"));
      });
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
