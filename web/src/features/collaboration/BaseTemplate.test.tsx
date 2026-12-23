import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";
import { act } from "react";
import * as Y from "yjs";
import {
  baseSnapshot,
  defaultSiteSettings,
  type BaseSnapshot,
} from "../../../../packages/content/base-site";
import {
  collectionStore,
  readCollection,
} from "../../../../packages/content/collection-data";
import { styleRoot } from "../../../../packages/contracts/page-studio";
import type { FeatureContext } from "../../feature-contract";
import { routeParts } from "../../navigation";
import { hydrate } from "./model";
import {
  prepareTemplate,
  readTemplate,
  templateRoute,
} from "./BaseTemplateData";

const token = "m".repeat(41) + "_-";
const settings = {
  ...defaultSiteSettings,
  template: true,
  wide: true,
  font: "serif" as const,
};
const snapshot: BaseSnapshot = {
  title: "Pautas de teste",
  cover: "mata",
  icon: "🌿",
  omitted: 0,
  blocks: [
    { kind: "text", style: "h2", text: "Em revisão" },
    { kind: "text", style: "blockquote", text: "Texto sem HTML <script>" },
    { kind: "text", style: "hr", text: "" },
    { kind: "text", style: "pre", text: "a\nb" },
    {
      kind: "image",
      src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/ajji9kAAAAASUVORK5CYII=",
      align: "left",
      alt: "Imagem",
      width: 70,
      caption: "Crédito",
    },
    {
      kind: "table",
      title: "",
      rows: [
        ["Nome", "Status"],
        ["Tabela comum", "Texto"],
      ],
    },
    {
      kind: "table",
      title: "Edição",
      rows: [
        ["Nome", "Status"],
        ["Artigo", "Conferir"],
        ["Entrevista", "Conferir"],
        ["Revisão", "Concluído"],
      ],
      phases: ["doing", "doing", "done"],
    },
  ],
};

test("a rota da biblioteca mantém o fragmento e recusa parâmetros extras", async () => {
  const parts = routeParts("/knowledge#base-template-" + token);
  assert.equal(parts.matchPath, "/knowledge");
  assert.equal(templateRoute.exec(parts.hash)?.[1], token);
  await assert.rejects(
    readTemplate(token + "/alvo", new AbortController().signal),
  );
});
test("a cópia reproduz a projeção pública, separa bases de tabelas e renova identidades", () => {
  const ids = new Set<string>();
  for (let i = 0; i < 2; i++) {
    const doc = new Y.Doc();
    try {
      const plan = prepareTemplate({ snapshot, settings });
      hydrate(doc, [plan.update]);
      assert.deepEqual(doc.getMap(styleRoot).toJSON(), {
        icon: "🌿",
        cover: "mata",
        font: "serif",
        width: "wide",
      });
      assert.deepEqual(baseSnapshot(doc, snapshot.title), snapshot);
      const store = collectionStore(doc);
      assert.equal(store.size, 1);
      const [id, base] = [...store][0];
      const b = readCollection(base)!;
      assert.equal(b.statusOptions?.length, 1);
      assert.equal(b.rows[0].stage, b.rows[1].stage);
      assert.equal(b.rows[0].status, "doing");
      for (const key of [
        id,
        b.statusOptions![0].id,
        ...b.rows.map((r) => r.id),
      ]) {
        assert.ok(!ids.has(key));
        ids.add(key);
      }
      assert.ok(!b.rows.some((row) => row.pageId || row.protectedRoomId));
    } finally {
      doc.destroy();
    }
  }
});
test("bloqueia HTML, conteúdo remoto, excesso de dados e modelos desativados antes de criar a página", () => {
  assert.throws(() =>
    prepareTemplate({ settings: { ...settings, template: false }, snapshot }),
  );
  for (const block of [
    { kind: "text", style: "script", text: "alert()" },
    {
      kind: "image",
      src: "https://example.invalid/img",
      alt: "",
      caption: "",
      width: 20,
      align: "left",
    },
    { kind: "text", style: "p", text: "x".repeat(1_000_001) },
    { kind: "table", title: "", rows: [["Nome", "Status"]], phases: ["doing"] },
  ] as BaseSnapshot["blocks"])
    assert.throws(() =>
      prepareTemplate({ settings, snapshot: { ...snapshot, blocks: [block] } }),
    );
});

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
const { default: BaseTemplate } = await import("./BaseTemplate");

test("prévia exige confirmação da versão atual e repete só a escrita que falhou, sem sobrescrever", async (t) => {
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  const roomId = crypto.randomUUID();
  const calls: {
    path: string;
    options: {
      key: string;
      expectedSessionCsrf: string;
      body: Record<string, unknown>;
    };
  }[] = [];
  const routes: string[] = [];
  const c = {
    organizationId: "org",
    session: { csrfToken: "csrf" },
    bootstrap: {
      organization: { name: "Oficina" },
      membership: { id: "pessoa" },
    },
    api: async (path: string, options: (typeof calls)[number]["options"]) => {
      calls.push({ path, options });
      if (calls.length === 2) throw Error();
      return { data: { id: roomId } };
    },
    navigate: (path: string) => routes.push(path),
  } as unknown as FeatureContext;
  let source = { snapshot, settings };
  let revoked = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/v1/public/bases/" + token);
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    return Response.json({ data: source }, { status: revoked ? 404 : 200 });
  });
  const duplicate = () =>
    act(async () => host.querySelector<HTMLButtonElement>(".bt-copy")!.click());
  try {
    await act(async () =>
      root.render(
        <BaseTemplate c={c} token={token} refresh={async () => {}} />,
      ),
    );
    assert.equal(host.querySelector("h1")!.textContent, "🌿 Pautas de teste");
    assert.equal(host.querySelector("script"), null);
    assert.equal(calls.length, 0);
    revoked = true;
    await duplicate();
    assert.equal(calls.length, 0);
    revoked = false;
    source = { settings, snapshot: { ...snapshot, title: "Nova versão" } };
    await duplicate();
    assert.match(host.textContent!, /O modelo mudou/);
    assert.equal(calls.length, 0);
    await duplicate();
    assert.match(host.textContent!, /A página foi criada/);
    assert.equal(calls.length, 2);
    await duplicate();
    assert.equal(calls.length, 3);
    assert.equal(calls[0].path, "/organizations/org/collaboration/rooms");
    assert.deepEqual(calls[0].options.body, {
      kind: "page",
      personal: true,
      title: "Nova versão",
      circleId: null,
      parentId: null,
    });
    assert.equal(calls[1].path, calls[0].path + "/" + roomId + "/updates");
    assert.equal(calls[1].options.body.memberId, "pessoa");
    assert.equal(
      calls[1].options.body.expectedRevision,
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    assert.equal(calls[1].options.expectedSessionCsrf, "csrf");
    assert.deepEqual(calls[1], calls[2]);
    assert.deepEqual(routes, ["/knowledge/" + roomId]);
  } finally {
    await act(async () => root.unmount());
  }
});
