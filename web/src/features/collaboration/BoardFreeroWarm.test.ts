import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { drawingFrames } from "./BoardFreeroWarm.ts";

function setup(t: test.TestContext) {
  const { window } = new JSDOM("<main></main>", { pretendToBeVisual: true });
  const { document } = window;
  Object.assign(globalThis, { window, document });
  t.after(() => {
    window.close();
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "window");
  });
  // JSDOM has no state-preserving move. Test adoption and signal ordering
  // here, leaving actual iframe navigation to the Chromium journey.
  const main = document.querySelector("main")!;
  Object.assign(window.HTMLElement.prototype, {
    moveBefore: window.HTMLElement.prototype.insertBefore,
  });
  const hide = () => window.dispatchEvent(new window.Event("pagehide"));
  return { main, hide, window, document };
}

test("Prepara um único motor sem sessão e só o entrega uma vez", async (t) => {
  const { main, hide, document, window } = setup(t);
  let requests = 0;
  const frames = drawingFrames(async () => {
    requests++;
    return "engine";
  });
  frames.warm();
  frames.warm();
  await Promise.resolve();
  assert.equal(requests, 1);
  const frame = document.querySelector("iframe")!;
  assert.equal(frame.getAttribute("sandbox"), "allow-scripts");
  assert.ok(frame.hidden && frame.inert);
  assert.equal(frame.title, "");
  frame.dispatchEvent(new window.Event("load"));
  const activated: HTMLIFrameElement[] = [];
  frames.mount(main, "engine", (f) => activated.push(f));
  assert.deepEqual(activated, [frame]);
  assert.ok(!frame.hidden && !frame.inert);
  hide();
  assert.equal(main.firstChild, frame);
  const other = document.createElement("div");
  frames.mount(other, "engine", () => {});
  assert.notEqual(other.firstChild, frame);
  assert.equal(main.firstChild, frame);
});

test("A entrega durante o carregamento aguarda o motor", async (t) => {
  const { main, document, window } = setup(t);
  const frames = drawingFrames(async () => "engine");
  frames.warm();
  await Promise.resolve();
  const frame = document.querySelector("iframe")!;
  let count = 0;
  frames.mount(main, "engine", () => count++);
  assert.equal(count, 0);
  frame.dispatchEvent(new window.Event("load"));
  assert.equal(count, 1);
});

test("Descarta o motor ao sair e impede preparação tardia após a montagem", async (t) => {
  const { main, hide, document } = setup(t);
  const frames = drawingFrames(async () => "engine");
  frames.warm();
  await Promise.resolve();
  hide();
  assert.equal(document.querySelector("iframe"), null);
  frames.warm();
  frames.mount(main, "engine", () => {});
  await Promise.resolve();
  assert.equal(document.querySelectorAll("iframe").length, 1);
  assert.equal(document.querySelector("iframe"), main.firstChild);
});

test("Prazo encerra a preparação sem descartar um quadro em uso", async (t) => {
  const { main, window, document } = setup(t);
  let expire: () => void = () => assert.fail();
  t.mock.method(window, "setTimeout", (callback: () => void, ms: number) => {
    assert.equal(ms, 5000);
    expire = callback;
    return 1;
  });
  const frames = drawingFrames(async () => "engine");
  frames.warm();
  await Promise.resolve();
  expire();
  assert.equal(document.querySelector("iframe"), null);
  frames.warm();
  await Promise.resolve();
  frames.mount(main, "engine", () => {});
  expire();
  assert.ok(main.querySelector("iframe"));
});

test("Sem suporte, falha ao mover ou sandbox alterado usam novo motor isolado", async (t) => {
  const { main, window, document } = setup(t);
  const frames = drawingFrames(async () => "engine");
  for (const reason of ["sandbox", "move", "unsupported"]) {
    if (reason === "unsupported")
      Reflect.deleteProperty(window.HTMLElement.prototype, "moveBefore");
    frames.warm();
    await Promise.resolve();
    const prepared = document.querySelector("iframe");
    if (reason === "unsupported") assert.equal(prepared, null);
    if (reason === "sandbox") prepared!.removeAttribute("sandbox");
    if (reason === "move")
      Object.assign(main, {
        moveBefore() {
          throw Error();
        },
      });
    frames.mount(main, "engine", () => {});
    const fresh = main.querySelector("iframe")!;
    assert.notEqual(fresh, prepared);
    assert.equal(fresh.getAttribute("sandbox"), "allow-scripts");
    assert.equal(fresh.srcdoc, "engine");
    assert.equal(document.querySelectorAll("iframe").length, 1);
    main.replaceChildren();
  }
});
