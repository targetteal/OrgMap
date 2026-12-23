import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { FeatureContext } from "../../feature-contract";
registerHooks({
  load(url, opts, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, opts);
  },
});
const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  FormData: window.FormData,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { ResponseOnlyForm, ResponseGrants } = await import("./ResponseOnlyForm");
test.after(() => window.close());
const name = "autorizado";
const member = "membro-a";
const fields = [
  { id: name, label: "Autorizado", kind: "checkbox", required: true },
];
function fixture() {
  const sent: unknown[] = [];
  const context = {
    organizationId: "org",
    bootstrap: { membership: { id: member }, authorizationRevision: 0 },
    members: [
      { id: member, displayName: "Ana", status: "ACTIVE" },
      { id: "outro", displayName: "Beto", status: "INACTIVE" },
    ],
    api: async (url: string, init: { method?: string; body?: unknown }) => {
      if (init.method === "POST") {
        sent.push(init.body);
        return { data: { id: "id" } };
      }
      return {
        data: url.includes("response-grants") ? { grants: [] } : { fields },
      };
    },
  } as unknown as FeatureContext;
  const root = createRoot(document.querySelector("main")!);
  const submit = () =>
    act(async () => document.querySelector("form")!.requestSubmit());
  const pick = async (label: string, text: string) => {
    const panel = document.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="' + label + '"]',
    )!;
    const trigger = panel.parentElement!.querySelector("button")!;
    await act(async () => trigger.click());
    const option = [...panel.querySelectorAll("button")].find(
      (el) => el.textContent === text,
    );
    assert.ok(option && !option.disabled);
    await act(async () => option.click());
  };
  return { sent, context, root, submit, pick };
}
test("exige escolha sem descartar o valor Não", async (t) => {
  const { context, root, sent, submit, pick } = fixture();
  t.after(async () => act(async () => root.unmount()));
  await act(async () =>
    root.render(<ResponseOnlyForm context={context} roomId="r" grantId="g" />),
  );
  document.querySelector<HTMLInputElement>('[name="name"]')!.value = "Revisão";
  await submit();
  assert.equal(sent.length, 0);
  assert.match(
    document.querySelector('[role="alert"]')!.textContent!,
    /Autorizado/,
  );
  await pick("Autorizado", "Não");
  await submit();
  assert.deepEqual(sent, [{ name: "Revisão", cells: { [name]: "false" } }]);
});
test("permissão de resposta exige membro ativo e só compartilha campos escolhidos", async (t) => {
  const { context, root, sent, submit, pick } = fixture();
  t.after(async () => act(async () => root.unmount()));
  await act(async () =>
    root.render(
      <ResponseGrants
        context={context}
        roomId="r"
        collectionId="c"
        data={{
          title: "Pautas",
          rows: [],
          fields: [
            { id: name, label: "Autorizado", rank: 0 },
            { id: "privado", label: "Interno", rank: 1 },
          ],
        }}
      />,
    ),
  );
  await act(async () => document.querySelector("button")!.click());
  await submit();
  assert.equal(sent.length, 0);
  assert.doesNotMatch(document.body.textContent!, /Beto/);
  await pick("Pessoa convidada", "Ana");
  await pick("Autorizado", "Obrigatório");
  await submit();
  assert.deepEqual(sent, [
    {
      collectionId: "c",
      recipient: member,
      fields: [{ id: name, required: true }],
    },
  ]);
});
