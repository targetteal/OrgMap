import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { roomEditor } from "./RoomEditor";

function Sample({ id }: { id: string }) {
  return <p>{id}</p>;
}

test("editor já antecipado renderiza na primeira passagem sem suspender e compartilha apenas o código", async () => {
  let loads = 0;
  const { Editor, preload } = roomEditor(async () => {
    loads++;
    return Sample;
  });
  await Promise.all([preload(), preload()]);
  assert.equal(renderToStaticMarkup(<Editor id="first" />), "<p>first</p>");
  assert.equal(renderToStaticMarkup(<Editor id="second" />), "<p>second</p>");
  assert.equal(loads, 1);
});

test("falha de antecipação permite repetir e a montagem pendente acompanha a sala atual", async () => {
  const dom = new JSDOM("<main></main>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  let loads = 0;
  let release!: (editor: typeof Sample) => void;
  const { Editor, preload } = roomEditor(async () => {
    if (++loads === 1) throw Error("offline");
    return new Promise<typeof Sample>((resolve) => {
      release = resolve;
    });
  });
  try {
    await assert.rejects(preload(), /offline/);
    await act(async () => root.render(<Editor key="first" id="first" />));
    assert.match(host.textContent!, /Abrindo/);
    await act(async () => root.render(<Editor key="second" id="second" />));
    await act(async () => release(Sample));
    assert.equal(host.textContent, "second");
    assert.equal(loads, 2);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
