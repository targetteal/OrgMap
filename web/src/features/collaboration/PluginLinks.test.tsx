import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { FeatureContext } from "../../feature-contract";
import { registerHooks } from "node:module";
import { canPrepare } from "./WorkspaceIntent";
import { resourceLocations } from "./RoomVisits";

test("desktop tools share the rail's destinations, hide disabled plugins and clear personal visits on account changes", async () => {
  const dom = new JSDOM('<main></main><div id="orgmap-workspace-links"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  registerHooks({
    load(url, options, next) {
      return url.endsWith(".css")
        ? { format: "module", source: "export {};", shortCircuit: true }
        : next(url, options);
    },
  });
  const { PluginLinks } = await import("./PluginLinks");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("main")!);
  const go: string[] = [];
  const context = {
    path: "/knowledge",
    bootstrap: { membership: {id: "member", orgRole: "MEMBER"} },
    session: { account: {id:"a"} }, organizationId: "org",
    navigate: (to:string) => go.push(to),
    api: async () => ({ data: { enabled: ["pages","chat"] } }),
  } as unknown as FeatureContext;
  const render = async (c: FeatureContext) => {
    await act(async () => root.render(createElement(PluginLinks, { context: c, close() {} })));
  };
  try {
    assert.ok(!canPrepare({saveData:true}));
    assert.ok(!canPrepare({effectiveType:"2g"}));
    await render(context);
    resourceLocations.get(context)?.("/knowledge/page-1");
    const next = { ...context, path:"/channels" };
    await render(next);
    const buttons = document.querySelectorAll<HTMLButtonElement>('button[title="Base de conhecimento"]');
    assert.equal(buttons.length, 2);
    assert.equal(document.querySelectorAll('[title="Quadros"]').length, 0);
    for (const button of buttons) button.click();
    assert.deepEqual(go, ["/knowledge/page-1", "/knowledge/page-1"]);
    await render({ ...next, session: { account: {id:"b"} } } as FeatureContext);
    document.querySelector<HTMLButtonElement>(".workspace-link:not(:disabled)")!.click();
    assert.equal(go.at(-1), "/knowledge");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
