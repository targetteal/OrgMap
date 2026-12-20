import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { FeatureContext } from "../../feature-contract";

registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { ChannelRelated } = await import("./ChannelRelated");
const channel = "c4ef3730-2ecd-4392-bdad-eec44b0d70a4";
const path = "/channels/" + channel + "?fluxerThread=12345678901234567";

test("channel references load on demand, keep board scope on pagination and open the selected occurrence", async () => {
  const host = document.querySelector("main")!,
    root = createRoot(host);
  const routes: string[] = [],
    calls: string[] = [];
  const context = {
    organizationId: "org",
    bootstrap: { membership: { id: "reader" } },
    navigate: (route: string) => routes.push(route),
    api: async (url: string) => {
      calls.push(url);
      if (url.endsWith("?viaPage=note"))
        return { data: { sources: [], after: "cursor" } };
      const source = url.includes("viaPage")
        ? {
            kind: "board",
            id: "board",
            title: "Plano",
            hits: [{ cardId: "first" }, { cardId: "next" }],
          }
        : { kind: "page", id: "note", title: "Caderno", personal: true };
      return { data: { sources: [source] } };
    },
  } as unknown as FeatureContext;
  const close = () => routes.push("close");
  const click = async (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await act(async () =>
      root.render(
        <ChannelRelated context={context} path={path} close={close} />,
      ),
    );
    assert.deepEqual(calls, []);
    await click(".channel-related > button");
    assert.match(host.textContent!, /CadernoBase · Só você/);
    assert.equal(calls.length, 1);
    await click(".channel-related-boards > button");
    assert.equal(
      calls[2],
      "/organizations/org/collaboration/rooms/" +
        channel +
        "/backlinks?viaPage=note&after=cursor",
    );
    await click(
      ".channel-related-boards .channel-related-list button:last-child",
    );
    assert.deepEqual(routes, ["close", "/boards/board/next"]);
    const trigger = host.querySelector<HTMLButtonElement>(
      ".channel-related-boards > button",
    )!;
    await act(async () => {
      trigger.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
        }),
      );
    });
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(document.activeElement, trigger);
    await click(".channel-related-source > button");
    assert.equal(routes.at(-1), "/knowledge/note");
    await act(async () =>
      root.render(
        <ChannelRelated
          context={{ ...context, organizationId: "other" }}
          path={path}
          close={close}
        />,
      ),
    );
    assert.ok(!host.textContent?.includes("Caderno"));
  } finally {
    await act(async () => root.unmount());
  }
});

test("a denied lookup clears results and a change of member cancels the pending retry", async () => {
  const host = document.querySelector("main")!,
    root = createRoot(host);
  let pending: AbortSignal | undefined;
  const context = {
    organizationId: "org",
    bootstrap: { membership: { id: "first" } },
    api: async (_url: string, { signal }: { signal: AbortSignal }) => {
      if (!pending) {
        pending = signal;
        throw Error("denied");
      }
      pending = signal;
      return new Promise(() => {});
    },
  } as unknown as FeatureContext;
  const render = async (c: FeatureContext) =>
    act(async () =>
      root.render(<ChannelRelated context={c} path={path} close={() => {}} />),
    );
  try {
    await render(context);
    await act(async () => host.querySelector("button")!.click());
    assert.ok(host.querySelector('[role="alert"]'));
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(".channel-related-list button")!
        .click(),
    );
    assert.equal(pending?.aborted, false);
    context.bootstrap.membership.id = "next";
    await render(context);
    assert.equal(pending?.aborted, true);
    assert.equal(host.querySelector(".channel-related-list"), null);
  } finally {
    await act(async () => root.unmount());
  }
});
