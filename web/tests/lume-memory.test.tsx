import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createServer } from "vite";

const dom = new JSDOM("<main></main>", { url: "http://localhost" });
Object.assign(globalThis, {
  React,
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const vite = await createServer({
  root: new URL("../", import.meta.url).pathname,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  appType: "custom",
});
const { MemoryPanel } = await vite.ssrLoadModule(
  "/src/features/lume/memory-panel.tsx",
);
test.after(async () => {
  await vite.close();
  dom.window.close();
});
const main = document.querySelector("main")!;
const original = global.fetch;
const secret = "SOMENTE-PRIVADO";
const base = {
  circleId: "c",
  circle: "Atendimento",
  canShare: true,
  personal: [{ id: "priv", text: secret }],
  collective: [
    {
      id: "pub",
      author: "Bia",
      mine: false,
      kind: "question",
      text: "Há um acordo?",
    },
  ],
};

function harness() {
  const root = createRoot(main);
  let changes = 0;
  const writes: any[] = [];
  const reads: string[] = [];
  let snapshot = structuredClone(base);
  global.fetch = async (url, init) => {
    if (init?.method === "POST") {
      const headers = new Headers(init.headers);
      assert.equal(headers.get("X-CSRF-Token"), "qa");
      assert.ok(headers.get("Idempotency-Key"));
      const body = JSON.parse(String(init.body));
      writes.push(body);
      if (body.action === "share")
        snapshot.collective.unshift({
          id: "mine",
          author: "Eva",
          mine: true,
          kind: body.kind,
          text: body.text,
        });
      if (body.action === "withdraw") snapshot.collective.shift();
    } else reads.push(String(url));
    return Response.json({
      data: { ...snapshot, revision: "r" + writes.length },
    });
  };
  const render = async (sharedMode = false, account = "a", seed?: string) => {
    const c = {
      organizationId: "org",
      path: "/structure",
      selectedEntity: { entityId: "role" },
      session: {
        account: { id: account, displayName: "Eva" },
        csrfToken: "qa",
      },
      bootstrap: { membership: { id: account }, authorizationRevision: 1 },
    };
    await act(async () => {
      root.render(
        <MemoryPanel
          c={c}
          sharedMode={sharedMode}
          seed={seed}
          onBack={() => {}}
          onChange={() => changes++}
        />,
      );
    });
  };
  return {
    render,
    writes,
    reads,
    changes: () => changes,
    empty: () => {
      snapshot.personal = [];
    },
    close: async () => {
      await act(async () => root.unmount());
      global.fetch = original;
    },
  };
}
const field = () => main.querySelector("textarea")!;
async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      dom.window.HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(field(), value);
    field().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}
async function click(name: string) {
  const button = Array.from(main.querySelectorAll("button")).find(
    (b) => b.textContent === name,
  );
  assert.ok(button, name);
  await act(async () => button.click());
}

test("a prévia não copia a origem e só o texto confirmado chega ao círculo", async () => {
  const h = harness();
  try {
    await h.render();
    assert.ok(main.textContent?.includes(secret));
    await click("Levar ao círculo");
    assert.equal(field().value, "");
    assert.doesNotMatch(main.textContent!, /SOMENTE-PRIVADO/);
    await type("Descartar?");
    await click("Revisar");
    await click("Cancelar");
    await click("Levar ao círculo");
    assert.equal(field().value, "");
    await type("  Outra prática  ");
    await click("Observação");
    await click("Revisar");
    assert.match(main.textContent!, /Eva · Atendimento/);
    assert.match(main.textContent!, /atuais e futuros/);
    assert.equal(main.querySelector("article p")?.textContent, "Outra prática");
    assert.deepEqual(h.writes, []);
    await click("Confirmar e compartilhar");
    assert.deepEqual(h.writes, [
      {
        action: "share",
        kind: "observation",
        text: "Outra prática",
        circleId: "c",
        revision: "r0",
      },
    ]);
    assert.equal(main.querySelectorAll("article button").length, 1);
    await click("Retirar");
    await click("Confirmar retirada");
    assert.equal(h.changes(), 2);
    assert.deepEqual(h.writes[1], {
      action: "withdraw",
      id: "mine",
      circleId: "c",
      revision: "r1",
    });
  } finally {
    await h.close();
  }
});
test("modo compartilhado oculta dados privados mesmo se o servidor os enviar e troca de conta descarta o rascunho", async () => {
  const h = harness();
  try {
    await h.render(false, "a", secret);
    assert.equal(field().value, secret);
    await h.render(true, "a", secret);
    assert.match(h.reads.at(-1)!, /memory\?selection=role&shared=1$/);
    assert.doesNotMatch(
      main.textContent!,
      /SOMENTE-PRIVADO|Levar ao círculo|Só para mim/,
    );
    assert.match(main.textContent!, /Há um acordo/);
    assert.equal(field(), null);
    h.empty();
    await h.render(false, "b", secret);
    assert.equal(field(), null);
    assert.doesNotMatch(main.textContent!, /SOMENTE-PRIVADO/);
    assert.deepEqual(h.writes, []);
  } finally {
    await h.close();
  }
});
test("semente requer salvar e edição e exclusão ficam no escopo pessoal", async () => {
  const h = harness();
  try {
    await h.render(false, "a", secret);
    assert.deepEqual(h.writes, []);
    await type("Versão curta");
    await click("Salvar lembrança");
    await click("Editar");
    await type("Revista");
    await click("Salvar lembrança");
    await click("Apagar");
    await click("Confirmar exclusão");
    assert.deepEqual(h.writes, [
      {
        circleId: "c",
        revision: "r0",
        action: "remember",
        text: "Versão curta",
      },
      {
        circleId: "c",
        revision: "r1",
        action: "edit",
        text: "Revista",
        id: "priv",
      },
      { circleId: "c", revision: "r2", action: "forget", id: "priv" },
    ]);
  } finally {
    await h.close();
  }
});

test("retomar foco revalida permissões e remove a prévia se a leitura for negada", async () => {
  const h = harness();
  try {
    await h.render();
    await click("Levar ao círculo");
    await type("Talvez?");
    await click("Revisar");
    global.fetch = async () => new Response(null, { status: 403 });
    await act(async () => {
      window.dispatchEvent(new dom.window.Event("focus"));
    });
    assert.doesNotMatch(
      main.textContent!,
      /Talvez|Confirmar e compartilhar|SOMENTE-PRIVADO/,
    );
    assert.ok(main.querySelector('[role="alert"]'));
  } finally {
    await h.close();
  }
});
