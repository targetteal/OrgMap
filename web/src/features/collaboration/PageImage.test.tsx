import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import type { Editor } from "@tiptap/core";

import { Doc } from "yjs";

const dom = new JSDOM("<!doctype html><main></main>", {
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "navigator",
  "DOMParser",
  "HTMLElement",
  "Element",
  "MutationObserver",
  "KeyboardEvent",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});
dom.window.Range.prototype.getClientRects = () =>
  document.querySelector("main")!.getClientRects();
dom.window.Range.prototype.getBoundingClientRect = () =>
  document.querySelector("main")!.getBoundingClientRect();

registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});

const { createRoot } = await import("react-dom/client");
const { Page } = await import("./Page.tsx");
const container = document.querySelector("main")!;
const { changeCrop } = await import("./PageImageCrop");
const src =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
test("imagem permite cortar, alinhar, redimensionar e editar dados no bloco", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={[]} open={() => {}} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const editor = field.editor;
    await act(async () => {
      editor.commands.setContent({
        type: "doc",
        content: [
          { type: "pageImage", attrs: { src, alt: "Foto" } },
          { type: "paragraph" },
        ],
      });
    });
    const attrs = () => editor.state.doc.firstChild!.attrs;
    const click = async (label: string) => {
      const el = container.querySelector<HTMLButtonElement>(
        'button[aria-label="' + label + '"]',
      );
      assert.ok(el, label);
      await act(async () => el.click());
    };
    const command = async (action: string) =>
      act(async () => {
        editor.view.nodeDOM(0)!.dispatchEvent(
          new dom.window.CustomEvent("page-image-command", {
            bubbles: true,
            detail: { action },
          }),
        );
      });
    await click("Alinhar imagem");
    await click("Alinhar à direita");
    assert.equal(attrs().align, "right");
    const key = async (label: string, value: string) =>
      act(async () => {
        container
          .querySelector<HTMLElement>('[aria-label="' + label + '"]')!
          .dispatchEvent(
            new KeyboardEvent("keydown", { bubbles: true, key: value }),
          );
      });
    await key("Redimensionar pela direita", "ArrowLeft");
    assert.equal(attrs().widthPct, 99);
    await click("Cortar imagem");
    await key("Ajustar canto superior esquerdo", "ArrowRight");
    await click("Aplicar recorte");
    assert.equal(attrs().crop, "[1,0,99,100]");
    assert.equal(attrs().cropPng, null);
    assert.equal(attrs().src, src);
    await click("Cortar imagem");
    const sourceImage =
      container.querySelector<HTMLImageElement>(".pim-crop-area img")!;
    Object.defineProperties(sourceImage, {
      naturalWidth: { value: 200 },
      naturalHeight: { value: 100 },
    });
    const proto = dom.window.HTMLCanvasElement.prototype;
    const get = proto.getContext,
      exportPng = proto.toDataURL;
    const cropped =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    let coordinates: number[] = [];
    try {
      Object.defineProperty(proto, "getContext", {
        value: () => ({
          drawImage: (_: unknown, ...args: number[]) => {
            coordinates = args;
          },
        }),
        configurable: true,
      });
      proto.toDataURL = () => cropped;
      await click("Aplicar recorte");
      assert.deepEqual(coordinates, [2, 0, 198, 100, 0, 0, 198, 100]);
      assert.equal(attrs().cropPng, cropped);
      assert.equal(attrs().src, src);
    } finally {
      Object.defineProperty(proto, "getContext", {
        value: get,
        configurable: true,
        writable: true,
      });
      proto.toDataURL = exportPng;
    }
    await click("Cortar imagem");
    await click("Restaurar imagem inteira");
    await click("Aplicar recorte");
    assert.equal(attrs().cropPng, null);
    assert.equal(attrs().crop, null);
    await command("caption");
    const set = async (selector: string, value: string) =>
      act(async () => {
        const control = container.querySelector<
          HTMLTextAreaElement | HTMLInputElement
        >(selector)!;
        assert.ok(control, selector);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(control),
          "value",
        )!.set!.call(control, value);
        control.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    await set("figcaption textarea", "Uma legenda");
    await key("Legenda da imagem", "Enter");
    assert.equal(attrs().caption, "Uma legenda");
    await command("alt");
    await set(".pim-setting textarea", "Detalhes da fotografia");
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(".pim-setting [type=submit]")!
        .click(),
    );
    assert.equal(attrs().alt, "Detalhes da fotografia");
    await command("link");
    await set(".pim-setting input", "https://example.org/");
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(".pim-setting [type=submit]")!
        .click(),
    );
    assert.equal(attrs().href, "https://example.org/");
    let result: unknown;
    field.addEventListener(
      "page-image-block",
      (event) => (result = (event as CustomEvent).detail),
    );
    await click("Comentar imagem");
    assert.ok(attrs().imageId);
    assert.deepEqual(result, { action: "comment", pos: 0 });
    await command("menu");
    assert.equal(
      document.activeElement,
      container.querySelector(".pim-menu input"),
    );
    assert.ok(container.querySelector(".pim-menu input"));
    await key("Buscar ações da imagem", "Escape");
    assert.equal(container.querySelector(".pim-menu input"), null);
    await click("Opções da imagem");
    await set(".pim-menu input", "baixar");
    assert.equal(
      container.querySelectorAll(".pim-menu [data-popover-option]").length,
      1,
    );
    assert.match(editor.getHTML(), /data-caption="Uma legenda"/);
    const html = editor.getHTML(),
      id = attrs().imageId;
    await act(async () => {
      editor.commands.setContent(html);
    });
    assert.equal(attrs().caption, "Uma legenda");
    assert.notEqual(attrs().imageId, id);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});
test("mover e cortar não ultrapassa os limites da imagem", () => {
  assert.deepEqual(
    changeCrop([10, 10, 60, 70], "move", 100, -100),
    [40, 0, 60, 70],
  );
  assert.deepEqual(changeCrop([0, 0, 100, 100], "se", -98, -98), [0, 0, 5, 5]);
  assert.deepEqual(changeCrop([0, 0, 100, 100], "nw", 95, 95), [95, 95, 5, 5]);
});
test("o comando /imagem e a colagem inserem um novo bloco com identidade própria", async () => {
  const { loadPageImage } = await import("./PageImageFile");
  const file = new File(
    [Buffer.from(src.split(",")[1], "base64")],
    "foto.png",
    { type: "image/png" },
  );
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={[]} open={() => {}} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const editor = field.editor;
    await act(async () => {
      editor.commands.setContent("<p>/imagem</p><p>Fim</p>");
      editor.commands.setTextSelection(8);
    });
    await act(async () => {
      assert.equal(loadPageImage(editor, { from: 1, to: 8 }, file), true);
      await new Promise((resolve) => setTimeout(resolve, 24));
    });
    assert.equal(editor.state.doc.firstChild?.type.name, "pageImage");
    assert.equal(editor.state.doc.lastChild?.textContent, "Fim");
    const imageId = editor.state.doc.firstChild?.attrs.imageId;
    assert.ok(imageId);
    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      const paste = new dom.window.Event("paste", {
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(paste, "clipboardData", {
        value: { files: [file], getData: () => "" },
      });
      field.dispatchEvent(paste);
      await new Promise((resolve) => setTimeout(resolve, 24));
    });
    const images = editor.state.doc.content.content.filter(
      (node) => node.type.name === "pageImage",
    );
    assert.equal(images.length, 2);
    assert.notEqual(images[1].attrs.imageId, imageId);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("comentário acompanha a imagem e aceitar sugestão muda apenas a legenda", async () => {
  const doc = new Doc(),
    root = createRoot(container);
  const imageId = crypto.randomUUID(),
    author = crypto.randomUUID();
  const context = {
    organizationId: "org",
    path: "/knowledge/document",
    members: [],
    session: {},
    structure: { nodes: [] },
    bootstrap: { membership: { id: author } },
    notify() {},
    api: async () => ({ data: {} }),
  } as unknown as import("../../feature-contract").FeatureContext;
  try {
    await act(async () =>
      root.render(
        <Page
          doc={doc}
          rooms={[
            {
              id: "document",
              kind: "page",
              title: "Revisão",
              pageStudio: true,
            },
          ]}
          roomId="document"
          context={context}
          open={() => {}}
        />,
      ),
    );
    const { editor } = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    await act(async () => {
      editor.commands.setContent({
        type: "doc",
        content: [
          { type: "pageImage", attrs: { src, imageId, caption: "Mapa" } },
          { type: "paragraph" },
        ],
      });
    });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Comentar imagem"]',
        )!
        .click(),
    );
    assert.ok(container.querySelector(".rv-panel form textarea"));
    const { preparePageDecision } = await import("./PageDecision");
    const result = preparePageDecision(
      doc,
      editor,
      author,
      crypto.randomUUID(),
      "accept",
      { from: 0, to: 1, imageId, text: "Mapa de decisões" },
    );
    await act(async () => result.apply());
    const after = editor.state.doc.firstChild!.attrs;
    assert.equal(after.caption, "Mapa de decisões");
    assert.equal(after.imageId, imageId);
    assert.equal(after.src, src);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});
