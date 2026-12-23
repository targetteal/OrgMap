import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { FeatureContext } from "../../feature-contract";

const { window } = new JSDOM("<main></main>", { pretendToBeVisual: true });
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "Node",
  "Element",
] as const)
  Object.defineProperty(globalThis, key, {
    value: window[key],
    configurable: true,
  });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true });
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, context);
  },
});
const { createRoot } = await import("react-dom/client");
const { PageInvites } = await import("./PageInvites");

test("seleção busca membros, preserva a tentativa após falha e só envia na confirmação", async () => {
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  const calls: { body: unknown; key: string }[] = [];
  const c = {
    organizationId: "org",
    session: {
      account: { displayName: "Pessoa atual", email: "teste@example.org" },
    },
    bootstrap: { membership: { id: "me" } },
    members: [
      { id: "me", displayName: "Pessoa atual" },
      { id: "ana", displayName: "Âna" },
      { id: "inactive", displayName: "Ana inativa", status: "SUSPENDED" },
      { id: "guest", displayName: "Ana convidada", memberType: "GUEST" },
    ],
    api: async (path: string, options: { body: unknown; key: string }) => {
      assert.equal(path, "/organizations/org/collaboration/rooms/page/invites");
      calls.push(options);
      if (calls.length === 1) throw Error();
      return { data: { invited: 1 } };
    },
  } as unknown as FeatureContext;
  const render = async (personal: boolean) =>
    act(async () =>
      root.render(
        <PageInvites
          c={c}
          room={{ id: "page", kind: "page", personal, title: "Teste" }}
        />,
      ),
    );
  try {
    await render(false);
    const field = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(field, "ana");
      field.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    assert.equal(host.querySelectorAll('[role="option"]').length, 1);
    await act(async () => {
      field.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          bubbles: true,
          key: "Enter",
          cancelable: true,
        }),
      );
    });
    assert.equal(calls.length, 0);
    assert.ok(host.querySelector('[aria-label="Remover Âna"]'));
    const submit = host.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    )!;
    await act(async () => submit.click());
    assert.match(host.textContent!, /Não foi possível confirmar/);
    assert.ok(host.querySelector('[aria-label="Remover Âna"]'));
    await act(async () => submit.click());
    assert.deepEqual(calls[0].body, { memberIds: ["ana"] });
    assert.equal(calls[1].key, calls[0].key);
    assert.match(host.textContent!, /Convite registrado/);
    assert.equal(submit.disabled, true);
    await render(true);
    assert.equal(host.querySelector("form"), null);
  } finally {
    await act(async () => root.unmount());
  }
});
