import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import {
  baseSnapshot,
  defaultSiteSettings,
} from "../../../../packages/content/base-site";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";

const { window } = new JSDOM("<main></main>", {
  url: "http://orgmap.localhost:5244",
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "requestAnimationFrame",
  "document",
  "navigator",
  "location",
  "HTMLElement",
  "Element",
  "Node",
] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: window[key],
  });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true });
registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const { createRoot } = await import("react-dom/client");
const { PageShare } = await import("./PageShare");

async function mount(
  mode:
    "published" | "draft" | "personal" | "restricted" | "owner" | "inherited",
) {
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  const doc = new Y.Doc();
  const text = new Y.XmlText("Texto de teste.");
  const paragraph = new Y.XmlElement("paragraph");
  doc.getXmlFragment("default").push([paragraph]);
  paragraph.push([text]);
  const room = {
    id: "demo",
    title: "Caderno",
    kind: "page" as const,
    personal: mode === "personal",
  };
  const row = {
    version: 2,
    snapshot: baseSnapshot(doc, room.title),
    settings: defaultSiteSettings,
    token: "demo-token",
  };
  const calls: string[] = [];
  let blocked = false;
  const c = {
    organizationId: "test",
    session: {
      account: { email: "teste@example.org", displayName: "Pessoa de Teste" },
    },
    bootstrap: { membership: { id: "dev" }, organization: { name: "Oficina" } },
    api: async (
      path: string,
      options?: { method?: string; body?: unknown },
    ) => {
      if (path.endsWith("/site/policy")) {
        assert.equal(mode, "owner");
        assert.deepEqual(options?.body, {
          version: 0,
          blocked: true,
          descendants: false,
        });
        blocked = true;
        return { data: { version: 1 } };
      }
      assert.equal(path, "/organizations/test/collaboration/rooms/demo/site");
      calls.push(options?.method ?? "GET");
      return {
        data: {
          tree: {
            revision: "initial",
            items: [
              { title: "Guia público", depth: 0, status: "included" },
              { title: "Planejamento interno", depth: 1, status: "private" },
              { title: "Site do grupo", depth: 0, status: "independent" },
            ],
          },
          site: mode === "published" ? row : null,
          allowed: !blocked && mode !== "restricted" && mode !== "inherited",
          policy: {
            canManage: mode === "owner",
            blocked,
            version: Number(blocked),
            descendants: false,
            inherited: mode === "inherited",
          },
        },
      };
    },
  } as unknown as FeatureContext;
  await act(async () =>
    root.render(
      <PageShare c={c} doc={doc} room={room} saved refresh={() => {}} />,
    ),
  );
  const settle = async () => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
  };
  await settle();
  const button = (name: string) => {
    const el = [...host.querySelectorAll("button")].find(
      (b) =>
        b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
    );
    assert.ok(el, name);
    return el;
  };
  const click = async (name: string) => {
    await act(async () => button(name).click());
    await settle();
  };
  const close = async () => {
    await act(async () => root.unmount());
    doc.destroy();
  };
  return { host, button, click, calls, close, text };
}
test("Publicado abre resumo, configurações e retirada com confirmação, sem publicar", async () => {
  const { host, click, button, calls, close } = await mount("published");
  try {
    await click("Compartilhar página");
    assert.ok(button("Copiar link interno"));
    assert.equal(button("Publicado").getAttribute("aria-expanded"), "false");
    await click("Fechar compartilhamento");
    await click("Publicado");
    assert.equal(host.querySelector("a")?.host, location.host);
    assert.ok(host.querySelector(".ps-sharing[data-quick]"));
    await click("Configurações do site");
    assert.equal(button("Publicar").getAttribute("aria-pressed"), "true");
    assert.equal(host.querySelector("article"), null);
    await click("Revisar e atualizar site");
    assert.ok(button("Atualizar site").disabled);
    await act(async () =>
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
    );
    assert.equal(button("Atualizar site").disabled, false);
    await click("Gerar novo link ao atualizar");
    assert.ok(button("Publicar e substituir o link").disabled);
    await click("Despublicar");
    assert.ok(button("Confirmar revogação"));
    await click("Cancelar");
    await click("Compartilhar");
    assert.ok(button("Copiar link interno"));
    await click("Fechar compartilhamento");
    assert.ok(!host.innerHTML.includes("demo-token"));
    assert.ok(calls.every((method) => method === "GET"));
  } finally {
    await close();
  }
});
test("uma edição local retira a confirmação da cópia revisada", async () => {
  const { host, click, button, text, close } = await mount("draft");
  try {
    await click("Compartilhar página");
    await click("Publicar");
    assert.match(host.querySelector("article")!.textContent!, /Texto de teste/);
    await act(async () =>
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
    );
    assert.equal(button("Publicar versão revisada").disabled, false);
    await act(async () => text.insert(0, "Novo trecho. "));
    assert.ok(button("Publicar versão revisada").disabled);
  } finally {
    await close();
  }
});
test("página pessoal mantém acesso fechado e exige confirmação ao mover", async () => {
  const { host, click, button, calls, close } = await mount("personal");
  try {
    await click("Compartilhar página");
    assert.equal(host.querySelector("form"), null);
    await click("Avançado");
    await click("Mover para a organização");
    assert.ok(button("Mover página").disabled);
    assert.deepEqual(calls, []);
  } finally {
    await close();
  }
});
test("sem permissão de publicação só há acesso ao link interno", async () => {
  const { click, button, close } = await mount("restricted");
  try {
    await click("Compartilhar página");
    assert.ok(button("Publicar").disabled);
    assert.ok(button("Copiar link interno"));
  } finally {
    await close();
  }
});

test("recorte publicado exclui o original e omite imagens sem recorte renderizado", () => {
  const doc = new Y.Doc(),
    pic = new Y.XmlElement("pageImage");
  doc.getXmlFragment("default").push([pic]);
  pic.setAttribute(
    "src",
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  );
  pic.setAttribute("crop", "10,10,80,80");
  assert.equal(baseSnapshot(doc, "Foto").omitted, 1);
  const visible =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  pic.setAttribute("cropPng", visible);
  const snapshot = baseSnapshot(doc, "Foto");
  assert.equal(
    snapshot.blocks[0]?.kind === "image" && snapshot.blocks[0].src,
    visible,
  );
  assert.ok(
    !JSON.stringify(snapshot).includes(String(pic.getAttribute("src"))),
  );
  doc.destroy();
});

test("proprietário pode bloquear só esta página e ver a consequência antes de salvar", async () => {
  const { host, button, click, close } = await mount("owner");
  try {
    await click("Compartilhar página");
    await click("Permissões de publicação");
    await click("Bloquear esta página");
    assert.equal(
      button("Bloquear todas as subpáginas").getAttribute("aria-checked"),
      "false",
    );
    assert.match(host.textContent!, /sairão do ar/);
    await click("Salvar permissões");
    assert.ok(button("Publicar").disabled);
    assert.match(host.textContent!, /proprietário bloqueou/);
  } finally {
    await close();
  }
});
test("membro vê o motivo do bloqueio herdado e mantém o compartilhamento interno", async () => {
  const { host, button, click, close } = await mount("inherited");
  try {
    await click("Compartilhar página");
    assert.ok(button("Publicar").disabled);
    assert.match(host.textContent!, /página superior/);
    assert.doesNotMatch(host.textContent!, /Permissões de publicação/);
    assert.ok(button("Copiar link interno"));
  } finally {
    await close();
  }
});

test("prévia distingue subpáginas herdadas, privadas e independentes antes de publicar", async () => {
  const { host, click, button, close } = await mount("draft");
  try {
    await click("Compartilhar página");
    await click("Publicar");
    await click("2 subpáginas ficarão públicas · 1 privada");
    assert.deepEqual(
      [...host.querySelectorAll(".ps-tree li")].map((li) => li.textContent),
      [
        "Guia públicoIncluída",
        "Planejamento internoPrivada",
        "Site do grupoIndependente",
      ],
    );
    assert.ok(button("Publicar versão revisada").disabled);
    assert.match(host.textContent!, /inclusive futuras/);
  } finally {
    await close();
  }
});

test("sugerir a partir de uma página pessoal não envia dados da página", async () => {
 const {click,calls,close}=await mount("personal");
 let received:unknown;
 const listener=(e:Event)=>{received=(e as CustomEvent).detail};
 window.addEventListener("orgmap-decision",listener);
 try{
   await click("Compartilhar página");
   await click("Enviar só uma sugestão");
   assert.deepEqual(received,{view:"propose",suggestion:true});
   assert.deepEqual(calls,[]);
 }finally{window.removeEventListener("orgmap-decision",listener);await close()}
});
