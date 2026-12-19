import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { ContextPanel } from "../src/features/lume/context-panel";
import { contextPath } from "../src/features/lume/transport";
const id = "12345678-1234-4234-8234-123456789abc";
const c = {
  path: "/structure",
  organizationId: "org",
  session: { csrfToken: "qa" },
  selectedEntity: { entityId: "role" },
} as any;
test("o foco da rota prevalece sobre a ficha anterior", () => {
  for (const [path, key] of [
    ["/meetings/" + id, "meetingId"],
    ["/structure/proposals/" + id, "proposalId"],
    ["/structure/tensions?tensionId=" + id, "tensionId"],
  ]) {
    assert.equal(
      contextPath({ ...c, path }),
      "/api/v1/organizations/org/lume/context?" + key + "=" + id,
    );
  }
  assert.match(contextPath(c), /context\?selection=role$/);
});
test("a declaração compartilhada e o relato privado usam comandos distintos e preservam erros de versão", async () => {
  const dom = new JSDOM("<main></main>", { url: "http://localhost" });
  Object.assign(globalThis, {
    React,
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const main = document.querySelector("main")!,
    root = createRoot(main);
  const api = global.fetch;
  let data = {
    circleId: id,
    circle: "Atendimento",
    configuration: "Facilitada",
    declared: "unknown",
    agreement: "",
    practice: "",
    access: "Membro",
    guide: "",
    canManage: false,
    participant: true,
    revision: "v1",
  };
  const bodies: any[] = [];
  let conflict = false;
  global.fetch = async (url, init) => {
    assert.equal(url, contextPath(c));
    if (init?.method === "POST") {
      assert.equal(new Headers(init.headers).get("X-CSRF-Token"), "qa");
      assert.ok(new Headers(init.headers).get("Idempotency-Key"));
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (conflict) return new Response(null, { status: 409 });
      data = { ...data, ...body, revision: "v" + (bodies.length + 1) };
    }
    return Response.json({ data });
  };
  const click = async (s: string) => {
    const b = [...main.querySelectorAll("button")].find(
      (el) => el.textContent === s,
    );
    assert.ok(b, s);
    await act(async () => b.click());
  };
  try {
    await act(async () => root.render(<ContextPanel c={c} />));
    assert.doesNotMatch(main.textContent!, /Editar declaração/);
    await click("Adicionar relato");
    main.querySelector("textarea")!.value = "Consultamos a direção.";
    await click("Salvar relato");
    assert.deepEqual(bodies[0], {
      circleId: id,
      revision: "v1",
      practice: "Consultamos a direção.",
    });
    data.canManage = true;
    await act(async () => root.render(<ContextPanel key="admin" c={c} />));
    await click("Editar declaração");
    main.querySelector("select")!.value = "hybrid";
    main.querySelector("textarea")!.value = "Escopo local";
    await click("Salvar declaração");
    assert.deepEqual(bodies[1], {
      circleId: id,
      revision: "v2",
      declared: "hybrid",
      agreement: "Escopo local",
    });
    await click("Editar relato");
    conflict = true;
    main.querySelector("textarea")!.value = "Mudou!";
    await click("Salvar relato");
    assert.match(
      main.querySelector('[role="alert"]')!.textContent!,
      /contexto mudou/,
    );
    assert.equal(main.querySelector("textarea")!.value, "Mudou!");
  } finally {
    global.fetch = api;
    await act(async () => root.unmount());
    dom.window.close();
  }
});
