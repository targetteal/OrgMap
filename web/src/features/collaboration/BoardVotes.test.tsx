import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { act } from "react";
import { JSDOM } from "jsdom";
import type { FeatureContext } from "../../feature-contract";

registerHooks({
  load(url, options, next) {
    return url.endsWith(".css")
      ? { format: "module", source: "export {}", shortCircuit: true }
      : next(url, options);
  },
});
const dom = new JSDOM("<main></main>", {
  pretendToBeVisual: true,
  url: "http://localhost",
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
});
const { createRoot } = await import("react-dom/client");
const { BoardVotes } = await import("./BoardVotes");

test("a abertura aguarda a consulta, protege o voto reservado e não memoriza a opção pública ao sair", async () => {
  const main = document.querySelector("main")!;
  const root = createRoot(main);
  const round = {
    id: "active",
    closed: false,
    canClose: false,
    title: "Escolher a próxima etapa",
    area: "",
    items: [],
    mine: [],
    limit: 1,
    endsAt: null,
  };
  let state = "active";
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const context = {
    organizationId: "org",
    api: async (path: string) => {
      if (path.endsWith("/pulse")) {
        await pending;
        if (state === "offline") throw Error("offline");
        return { data: { latest: state === "active" ? round : null } };
      }
      return {
        data: { rounds: [round], serverTime: new Date().toISOString() },
      };
    },
  } as unknown as FeatureContext;
  const click = async (selector: string) =>
    act(async () => {
      const button = main.querySelector<HTMLButtonElement>(selector);
      assert.ok(button, selector);
      button.click();
    });
  try {
    await act(async () => {
      root.render(
        <BoardVotes
          context={context}
          roomId="board"
          cards={[]}
          frames={new Map()}
          rooms={[]}
          tally={new Map()}
        />,
      );
    });
    await click(".bv-start");
    assert.ok(main.querySelector(".bv-check"));
    assert.equal(main.querySelector(".bv-switch"), null);
    await act(async () => release());
    assert.match(main.textContent!, /Escolher a próxima etapa/);
    await click(".bv-public");
    assert.ok(main.querySelector(".bv-switch"));
    await click("header button");
    await click(".bv-start");
    assert.ok(main.querySelector(".wr-current-round"));
    await click("header button");
    state = "offline";
    await click(".bv-start");
    assert.ok(main.querySelector('[role="alert"]'));
    assert.equal(main.querySelector(".bv-switch"), null);
    state = "empty";
    await click(".bv-check button");
    assert.ok(main.querySelector(".bv-switch"));
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
