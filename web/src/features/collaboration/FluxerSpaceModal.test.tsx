import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { FluxerSpaceModal, type SpaceCreateRequest } from "./FluxerSpaceModal";
import type { Room } from "./model";

function setupDom() {
  const dom = new JSDOM("<div class='co-shell'><main></main></div>", {
    url: "https://orgmap.work/channels",
    pretendToBeVisual: true,
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLSelectElement: dom.window.HTMLSelectElement,
    HTMLDialogElement: dom.window.HTMLDialogElement,
    Event: dom.window.Event,
    requestAnimationFrame: (fn: FrameRequestCallback) => dom.window.setTimeout(() => fn(0), 0),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  if (!dom.window.HTMLDialogElement.prototype.showModal) {
    dom.window.HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
  }
  if (!dom.window.HTMLDialogElement.prototype.close) {
    dom.window.HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
    };
  }
  return dom;
}

const sampleRooms: Room[] = [
  { id: "11111111-1111-4111-8111-111111111111", kind: "page", title: "Manual de Onboarding", personal: false, parentId: null, circleId: null },
  { id: "22222222-2222-4222-8222-222222222222", kind: "board", title: "Mapa de Estratégia", personal: false, parentId: null, circleId: null },
];

test("FluxerSpaceModal submits circle category and nominal private audience", async () => {
  const dom = setupDom();
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  let submitted: SpaceCreateRequest | undefined;

  const options = {
    general: true,
    canCreate: true,
    selfMemberId: "m-ana",
    circles: [
      { id: "c-design", name: "Design & Produto", categoryId: "1480000000000000010" },
      { id: "c-eng", name: "Engenharia", categoryId: "1480000000000000011" },
    ],
    members: [
      { id: "m-ana", name: "Ana Gestora" },
      { id: "m-bruno", name: "Bruno Membro" },
      { id: "m-carla", name: "Carla Membro" },
    ],
  };

  try {
    await act(async () => {
      root.render(
        createElement(FluxerSpaceModal, {
          rooms: sampleRooms,
          options,
          onCreate: async (req) => {
            submitted = req;
            return { ok: true };
          },
          onClose: () => {},
        }),
      );
    });

    const nameInput = host.querySelector<HTMLInputElement>('input[type="text"]')!;
    const circleSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Local (Círculo)"]')!;
    const privateToggle = host.querySelector<HTMLInputElement>('.fsm-toggle input[type="checkbox"]')!;
    assert.ok(nameInput && circleSelect && privateToggle);

    const setValue = (el: HTMLInputElement | HTMLSelectElement, value: string) => {
      const proto = el instanceof dom.window.HTMLSelectElement
        ? dom.window.HTMLSelectElement.prototype
        : dom.window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
      el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      el.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    };

    await act(async () => {
      setValue(nameInput, "comite-produto");
      setValue(circleSelect, "c-design");
      privateToggle.click();
    });

    // Audience fieldset should now appear with Ana checked & disabled (self), plus Bruno & Carla
    const audienceBoxes = Array.from(host.querySelectorAll<HTMLInputElement>('.fsm-audience input[type="checkbox"]'));
    assert.equal(audienceBoxes.length, 3);
    assert.equal(audienceBoxes[0].checked, true);
    assert.equal(audienceBoxes[0].disabled, true);
    assert.equal(audienceBoxes[1].checked, false);

    await act(async () => {
      audienceBoxes[1].click(); // Select Bruno
    });

    const submitBtn = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => {
      submitBtn.click();
    });

    assert.deepEqual(submitted, {
      type: 0,
      name: "comite-produto",
      url: undefined,
      circleId: "c-design",
      isPrivate: true,
      readerIds: ["m-ana", "m-bruno"],
    });
  } finally {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
  }
});

test("FluxerSpaceModal blocks creation cleanly when governance denies channel creation", async () => {
  const dom = setupDom();
  const { createRoot } = await import("react-dom/client");
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(
        createElement(FluxerSpaceModal, {
          rooms: sampleRooms,
          options: {
            general: false,
            canCreate: false,
            selfMemberId: "m-bruno",
            circles: [],
            members: [],
          },
          onCreate: async () => ({ ok: true }),
          onClose: () => {},
        }),
      );
    });
    assert.match(host.textContent ?? "", /política atual desta organização restringe/i);
    assert.equal(host.querySelector('button[type="submit"]'), null);
  } finally {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
  }
});
