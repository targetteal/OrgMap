import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import type { Editor } from "@tiptap/core";
import { childMap, collectionStore, readCollection } from "./CollectionData";
import { applyUpdate, Doc, encodeStateAsUpdate, XmlElement } from "yjs";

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
const { Page, appendReference } = await import("./Page.tsx");
const container = document.querySelector("main")!;
const rooms = [
  { id: "channel-1", kind: "channel", title: "Decisões" },
  { id: "board-1", kind: "board", title: "Decisões do trimestre" },
  { id: "dm-1", kind: "dm", title: "Decisões privadas" },
];

test("mostra revisão contextual e preserva a âncora ao abrir o rascunho", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  const context = {
    organizationId: "org", path: "/knowledge/document", members: [], session: {}, structure: { nodes: [] },
    bootstrap: { membership: { id: crypto.randomUUID() } }, notify() {}, api: async () => ({ data: {} }),
  } as unknown as import("../../feature-contract").FeatureContext;
  try {
    await act(async () => root.render(<Page doc={doc} rooms={[{ id: "document", kind: "page", title: "Revisão", pageStudio: true }]}
      roomId="document" context={context} open={() => {}} />));
    const field = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    await act(async () => {
      field.focus();
      field.editor.commands.insertContent("Texto para revisar.");
      field.editor.commands.setTextSelection({ from: 7, to: 19 });
    });
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Comentar trecho"]');
    assert.ok(button);
    await act(async () => button.click());
    const draft = container.querySelector(".rv-panel form");
    assert.ok(draft?.closest(".rv-context"));
    assert.equal(container.querySelector(".rv-tabs"), null);
    assert.equal(draft?.getAttribute("aria-label"), "Comentário neste trecho · para revisar");
    assert.equal(draft?.querySelector("textarea")?.rows, 1);
    assert.equal(container.querySelector(".rv-context :is(header, blockquote)"), null);
    assert.ok(draft?.querySelector('button[aria-label="Enviar"]:disabled'));
    assert.equal(field.querySelector(".rv-mark")?.textContent, "para revisar");
    const input = draft!.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,"value")!.set!.call(input,"Conferir fonte");
      input.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
    });
    await act(async () => draft!.querySelector<HTMLButtonElement>('[type=submit]')!.click());
    await act(async () => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    const pin = container.querySelector<HTMLButtonElement>(".rv-pins button");
    assert.ok(pin);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Fechar revisão"]')!.click());
    await act(async () => pin.click());
    assert.match(container.querySelector(".rv-context article")!.textContent!,/Conferir fonte/);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("proposta mantém as ações fora do texto e abre apenas a conversa correspondente", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  const context = {
    organizationId: "org", path: "/knowledge/document", members: [], session: {}, structure: { nodes: [] },
    bootstrap: { membership: { id: crypto.randomUUID() } }, notify() {}, api: async () => ({ data: {} }),
  } as unknown as import("../../feature-contract").FeatureContext;
  try {
    await act(async () => root.render(<Page doc={doc} rooms={[{ id: "document", kind: "page", title: "Revisão", pageStudio: true, inlineReview: true }]}
      roomId="document" context={context} open={() => {}} />));
    const field = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    const click = async (selector: string) => {
      const element = container.querySelector<HTMLElement>(selector);
      assert.ok(element, selector);
      await act(async () => element.click());
    };
    await act(async () => { field.editor.commands.insertContent("Original"); });
    await act(async () => {
      field.focus();
      field.editor.commands.setTextSelection({from:1,to:9});
    });
    await click('[aria-label="Sugerir edição no trecho"]');
    const initial = field.querySelector<HTMLSpanElement>(".rv-writing")!;
    assert.equal(initial.textContent,"");
    await act(async () => initial.blur());
    assert.equal(field.querySelector(".rv-changed"),null);
    await click(".rv-mode");
    await click(".rv-mode-list button:nth-child(2)");
    assert.match(container.querySelector(".rv-mode")!.textContent!, /Sugerindo/);
    const key = (key: string) => new KeyboardEvent("keydown", {key, bubbles:true, cancelable:true});
    await act(async () => {
      field.editor.commands.setTextSelection(9);
      field.dispatchEvent(key("Backspace"));
    });
    const deletion = field.querySelector<HTMLSpanElement>(".rv-writing")!;
    assert.equal(deletion.textContent,"");
    await act(async () => { deletion.dispatchEvent(key("Backspace")); });
    assert.equal(field.querySelector(".rv-changed")?.textContent,"al");
    await act(async () => { deletion.dispatchEvent(key("Escape")); });
    assert.equal(field.querySelector(".rv-changed"),null);
    await act(async () => {
      field.editor.commands.setTextSelection({from:1,to:9});
      field.dispatchEvent(new KeyboardEvent("keydown", {key:"A", bubbles:true, cancelable:true}));
    });
    assert.equal(field.querySelector(".rv-compose button"),null);
    const proposal = field.querySelector<HTMLSpanElement>(".rv-writing")!;
    await act(async () => { assert.equal(proposal.dispatchEvent(key("Enter")), false); });
    assert.equal(document.activeElement,proposal);
    assert.equal(field.querySelector<HTMLSpanElement>(".rv-writing")?.textContent,"A\n\u200b");
    assert.equal(container.querySelector('[aria-label="Enviar sugestão"]'), null);
    await act(async () => field.querySelector<HTMLSpanElement>(".rv-writing")!.blur());
    assert.equal(field.editor.getText(),"Original");
    assert.equal(field.querySelector(".rv-inline")?.textContent,"A\n");
    assert.equal(container.querySelector(".rv-context"),null);
    await click(".rv-inline");
    assert.equal(container.querySelectorAll(".rv-context article").length,1);
    await click('[aria-label="Fechar revisão"]');
    await click(".rv-inline");
    await click('[aria-label="Ver todas as conversas"]');
    assert.ok(container.querySelector(".rv-tabs"));
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("referências sincronizam e resolvem o acesso, o título e a mensagem atuais", async () => {
  const source = new Doc();
  const doc = new Doc();
  const root = createRoot(container);
  const calls: [string, string | undefined][] = [];
  const open = (id: string, messageId?: string) => calls.push([id, messageId]);
  try {
    appendReference(source, "channel-1", "message-1");
    appendReference(source, "dm-1");
    applyUpdate(doc, encodeStateAsUpdate(source));
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={open} />),
    );
    const references = () => [
      ...container.querySelectorAll<HTMLButtonElement>(
        ".collab-page-reference-target",
      ),
    ];
    assert.equal(references().length, 2);
    assert.match(references()[0].textContent!, /Decisões.*Mensagem de origem/);
    assert.equal(references()[1].disabled, true);
    assert.doesNotMatch(container.textContent!, /Decisões privadas/);
    references()[0].click();
    assert.deepEqual(calls, [["channel-1", "message-1"]]);

    const renamed = [
      { id: "channel-1", kind: "channel", title: "Decisões recentes" },
    ];
    await act(async () =>
      root.render(<Page doc={doc} rooms={renamed} open={open} />),
    );
    assert.match(references()[0].textContent!, /Decisões recentes/);
    await act(async () =>
      root.render(<Page doc={doc} rooms={[]} open={open} />),
    );
    assert.equal(references()[0].disabled, true);
    assert.equal(doc.getXmlFragment("default").length, 2);
  } finally {
    await act(async () => root.unmount());
    source.destroy();
    doc.destroy();
  }
});

test("seleciona blocos pelo teclado e grava referências apenas por ID", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={() => {}} />),
    );
    assert.equal(doc.getXmlFragment("default").length, 0);
    const field = container.querySelector(".tiptap")! as HTMLElement & {
      editor: Editor;
    };
    const view = field.editor.view;
    const press = (key: string) =>
      field.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        }),
      );
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".collab-page-tools button")!
        .click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    assert.deepEqual(
      Array.from(container.querySelectorAll('[role="listbox"] [role="group"]'),g=>g.getAttribute("aria-label")),
      ["Texto e títulos","Páginas e incorporações","Listas","Estrutura e destaque","Bases de dados","Menções e referências"],
    );
    assert.match(
      container.querySelector('[aria-selected="true"]')!.textContent!,
      /Texto/,
    );
    await act(async () => {
      press("ArrowDown");
    });
    assert.match(
      container.querySelector('[aria-selected="true"]')!.textContent!,
      /Título 1/,
    );
    await act(async () => {
      press("Enter");
    });
    assert.ok(field.querySelector("h1"));
    assert.equal(container.querySelector('[role="listbox"]'), null);

    await act(async () => {
      field.focus();
      view.dispatch(view.state.tr.insertText("/referencia decisoes"));
    });
    assert.equal(container.querySelectorAll('[role="option"]').length, 2);
    assert.doesNotMatch(container.textContent!, /Decisões privadas/);
    await act(async () => {
      press("Escape");
    });
    assert.equal(container.querySelector('[role="listbox"]'), null);

    await act(async () => {
      view.dispatch(view.state.tr.delete(1, view.state.selection.from));
      view.dispatch(view.state.tr.insertText("/referencia decisoes"));
      press("Enter");
    });
    const reference = doc
      .getXmlFragment("default")
      .toArray()
      .find(
        (node) =>
          node instanceof XmlElement && node.nodeName === "roomReference",
      );
    assert.ok(reference instanceof XmlElement);
    assert.deepEqual({ ...reference.getAttributes() }, { roomId: "channel-1" });
    assert.match(field.textContent!, /Decisões/);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("formata a seleção e reorganiza blocos conservando a posição do cursor", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={() => {}} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const { editor } = field;
    const select = (from: number, to = from) =>
      editor.commands.setTextSelection({ from, to });
    const control = (label: string) =>
      container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    await act(async () => {
      editor.commands.setContent(
        "<p>Primeiro</p><p>Segundo</p><p>Terceiro</p>",
      );
      select(11, 18);
    });
    await act(async () => control("Negrito").click());
    assert.equal(field.querySelector("strong")!.textContent, "Segundo");
    assert.equal(control("Negrito").getAttribute("aria-pressed"), "true");
    await act(async () => control("Mover bloco para cima").click());
    assert.deepEqual(
      [...field.querySelectorAll("p")].map((p) => p.textContent),
      ["Segundo", "Primeiro", "Terceiro"],
    );
    assert.equal(
      editor.state.doc.textBetween(
        editor.state.selection.from,
        editor.state.selection.to,
      ),
      "Segundo",
    );

    await act(async () => {
      field.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "ArrowDown",
          altKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    assert.deepEqual(
      [...field.querySelectorAll("p")].map((p) => p.textContent),
      ["Primeiro", "Segundo", "Terceiro"],
    );
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("permite escrever logo abaixo de uma referência sem duplicar linha vazia", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  appendReference(doc, "channel-1");
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={() => {}} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const control = container.querySelector<HTMLButtonElement>(
      '[aria-label="Escrever abaixo da referência"]',
    )!;
    await act(async () => control.click());
    await act(async () => control.click());
    assert.equal(doc.getXmlFragment("default").length, 2);
    assert.equal(
      field.editor.state.selection.$from.parent.type.name,
      "paragraph",
    );
    await act(async () => {
      field.editor.commands.insertContent("Continuação");
    });
    assert.equal(field.querySelector("p")?.textContent, "Continuação");
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("edita links HTTP(S) pela seleção e remove destinos inseguros no HTML da página", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={() => {}} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const { editor } = field;
    await act(async () => {
      editor.commands.setContent("<p>Guia da organização</p>");
      editor.commands.setTextSelection({ from: 1, to: 5 });
    });
    const open = container.querySelector<HTMLButtonElement>(
      '[aria-label="Editar link"]',
    )!;
    await act(async () => open.click());
    const input = container.querySelector<HTMLInputElement>(
      ".collab-page-link input",
    )!;
    function editLink(value: string) {
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    }
    const submit = container.querySelector<HTMLButtonElement>(
      '.collab-page-link [type="submit"]',
    )!;
    await act(async () => {
      editLink("javascript:alert(1)");
    });
    await act(async () => submit.click());
    assert.match(
      container.querySelector('[role="alert"]')!.textContent!,
      /Informe um endereço/,
    );
    assert.equal(field.querySelector("a"), null);
    await act(async () => {
      editLink("https://example.com/guia");
    });
    await act(async () => submit.click());
    assert.equal(
      field.querySelector("a")?.getAttribute("href"),
      "https://example.com/guia",
    );
    assert.equal(field.querySelector("a")?.textContent, "Guia");

    await act(async () => {
      editor.commands.setMark("link", { href: "javascript:alert(1)" });
    });
    assert.equal(field.querySelector("a"), null);
    await act(async () => {
      editor.commands.setMark("link", {
        href: "https://example.com/",
        target: "_self",
        rel: "opener",
      });
    });
    assert.equal(field.querySelector("a")?.target, "_blank");
    assert.match(field.querySelector("a")?.rel ?? "", /noopener/);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("carrega um trecho autorizado em memória e aborta a consulta após perder acesso", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  const open = () => {};
  const calls: {
    roomId: string;
    messageId: string;
    signal: AbortSignal;
    answer: (excerpt: string) => void;
  }[] = [];
  const resolveMessage = (
    roomId: string,
    messageId: string,
    signal: AbortSignal,
  ) =>
    new Promise<string>((answer) => {
      calls.push({ roomId, messageId, signal, answer });
    });
  appendReference(doc, "channel-1", "message-1");
  appendReference(doc, "channel-1");
  appendReference(doc, "dm-1", "private-message");
  appendReference(doc, "missing", "other-message");
  const originalUpdate = encodeStateAsUpdate(doc);
  try {
    await act(async () =>
      root.render(
        <Page
          doc={doc}
          rooms={rooms}
          open={open}
          resolveMessage={resolveMessage}
        />,
      ),
    );
    assert.deepEqual(
      calls.map(({ roomId, messageId }) => [roomId, messageId]),
      [["channel-1", "message-1"]],
    );
    await act(async () =>
      calls[0].answer("Lia Santos · Texto\n de teste <b>" + "a".repeat(180)),
    );
    const excerpt = container.querySelector(".collab-page-reference-excerpt")!;
    assert.match(excerpt.textContent!, /^Lia Santos · Texto de teste <b>/);
    assert.match(excerpt.textContent!, /…$/);
    assert.equal(excerpt.querySelector("b"), null);
    const expand = container.querySelector<HTMLButtonElement>(".cr-expand")!;
    await act(async () => expand.click());
    assert.equal(expand.getAttribute("aria-expanded"), "true");
    assert.ok(excerpt.textContent!.endsWith("a".repeat(180)));
    await act(async () => expand.click());
    assert.match(excerpt.textContent!, /…$/);
    assert.deepEqual(encodeStateAsUpdate(doc), originalUpdate);

    await act(async () =>
      document.dispatchEvent(new dom.window.Event("visibilitychange")),
    );
    assert.equal(calls.length, 2);
    await act(async () =>
      root.render(
        <Page
          doc={doc}
          rooms={[]}
          open={open}
          resolveMessage={resolveMessage}
        />,
      ),
    );
    assert.ok(calls[1].signal.aborted);
    await act(async () => calls[1].answer("Trecho de acesso revogado"));
    assert.doesNotMatch(
      container.textContent!,
      /Trecho de acesso revogado|Lia Santos/,
    );
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("mantém a referência clicável quando o trecho não pode ser carregado", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  const opened: [string, string | undefined][] = [];
  appendReference(doc, "channel-1", "message-1");
  try {
    await act(async () =>
      root.render(
        <Page
          doc={doc}
          rooms={rooms}
          open={(roomId, messageId) => {
            opened.push([roomId, messageId]);
          }}
          resolveMessage={async () => {
            throw new Error("indisponível");
          }}
        />,
      ),
    );
    assert.equal(
      container.querySelector(".collab-page-reference-excerpt"),
      null,
    );
    const target = container.querySelector<HTMLButtonElement>(
      ".collab-page-reference-target",
    )!;
    assert.match(target.textContent!, /Mensagem de origem/);
    target.click();
    assert.deepEqual(opened, [["channel-1", "message-1"]]);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("menciona papel, círculo e restrição com títulos atuais e grava apenas identificadores", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  const roleId = "00000000-0000-4000-8000-000000000001";
  const circleId = "00000000-0000-4000-8000-000000000002";
  const restrictionId = "00000000-0000-4000-8000-000000000003";
  const draftId = "00000000-0000-4000-8000-000000000004";
  const navigated: string[] = [];
  const requests: string[] = [];
  const org = "00000000-0000-4000-8000-000000000005";
  const open = () => {};
  const context = {
    organizationId: org,
    api: async (path: string) => {
      requests.push(path);
      return {
        data: {
          items: [
            {
              id: restrictionId,
              title: "Política de plantão",
              workflow: "GOVERNANCE",
              publishedVersion: 1,
            },
            {
              id: draftId,
              title: "Rascunho de plantão",
              workflow: "GOVERNANCE",
            },
          ],
        },
      };
    },
    bootstrap: { membership: { id: "m" }, authorizationRevision: 1 },
    structure: {
      nodes: [
        { kind: "ROLE", entityId: roleId, name: "Conciliação" },
        { kind: "CIRCLE", entityId: circleId, name: "Cuidado" },
      ],
    },
    navigate: (path: string) => {
      navigated.push(path);
    },
  } as unknown as import("../../feature-contract").FeatureContext;
  try {
    await act(async () =>
      root.render(
        <Page doc={doc} rooms={rooms} open={open} context={context} />,
      ),
    );
    assert.deepEqual(requests, ["/organizations/" + org + "/documents"]);
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const { editor } = field;
    async function query(text: string) {
      await act(async () => {
        field.focus();
        editor.commands.insertContent(text);
      });
      return [
        ...container.querySelectorAll<HTMLElement>('[role="option"]'),
      ].map((option) => option.textContent);
    }
    const press = (key: string) =>
      field.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        }),
      );
    assert.deepEqual(await query("Consulte @papéis conciliacao"), [
      "ConciliaçãoPapel",
    ]);
    await act(async () => {
      press("Enter");
    });
    assert.deepEqual(await query("@circulos cuidado"), ["CuidadoCírculo"]);
    await act(async () => {
      press("Enter");
    });
    assert.deepEqual(await query("@politicas plantao"), [
      "Política de plantãoRestrição",
    ]);
    await act(async () => {
      press("Enter");
    });
    const nodes = (doc.getXmlFragment("default").get(0) as XmlElement)
      .toArray()
      .filter(
        (item) => item instanceof XmlElement && item.nodeName === "orgMention",
      ) as XmlElement[];
    assert.deepEqual(
      nodes.map((node) => ({ ...node.getAttributes() })),
      [
        { kind: "role", id: roleId },
        { kind: "circle", id: circleId },
        { kind: "restriction", id: restrictionId },
      ],
    );
    const buttons = () => [
      ...container.querySelectorAll<HTMLButtonElement>(
        ".collab-page-mention-link",
      ),
    ];
    buttons()[0].click();
    buttons()[1].click();
    buttons()[2].click();
    assert.deepEqual(navigated, [
      "/roles/" + roleId,
      "/circles/" + circleId,
      "/structure/working-agreements/" + restrictionId,
    ]);
    assert.doesNotMatch(
      doc.getXmlFragment("default").toString(),
      /Política|Conciliação|Cuidado/,
    );

    const updated = {
      ...context,
      structure: { ...context.structure, nodes: [] },
    };
    await act(async () =>
      root.render(
        <Page doc={doc} rooms={rooms} open={open} context={updated} />,
      ),
    );
    assert.equal(buttons().length, 1);
    assert.doesNotMatch(field.textContent!, /Conciliação|Cuidado/);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("insere checklist, código, divisor e tabela pelo mesmo menu de blocos", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={() => {}} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    for (const [query, selector] of [
      ["/lista de tarefas", 'input[type="checkbox"]'],
      ["/codigo", "pre > code"],
      ["/divisor", "hr"],
      ["/tabela", "table th"],
    ]) {
      await act(async () => {
        field.focus();
        field.editor.commands.setContent("<p></p>");
        field.editor.commands.insertContent(query);
      });
      assert.ok(container.querySelector('[role="option"]'), query);
      await act(async () => {
        field.dispatchEvent(
          new dom.window.KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.ok(field.querySelector(selector), selector);
    }
    const addRow = [
      ...container.querySelectorAll<HTMLButtonElement>(
        ".collab-page-table-tools button",
      ),
    ].find((button) => button.textContent === "Adicionar linha")!;
    await act(async () => addRow.click());
    assert.equal(field.querySelectorAll("table tr").length, 4);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("tabela e kanban editam a mesma coleção e filtram sem apagar itens", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  const open = () => {};
  const button = (label: string) =>
    [
      ...container.querySelectorAll<HTMLButtonElement>(
        ".collab-collection button",
      ),
    ].find((element) => element.textContent?.trim() === label)!;
  const input = (label: string) =>
    container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const type = (element: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      "value",
    )!.set!.call(element, value);
    element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };

  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={open} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    await act(async () => {
      field.focus();
      field.editor.commands.insertContent("/colecao");
    });
    assert.match(
      container.querySelector('[role="option"]')!.textContent!,
      /Base de dados/,
    );
    await act(async () =>
      field.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await act(async () => type(input("Nome da base de dados"), "Plano editorial"));
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Novo item"]')!.click());
    await act(async () => type(input("Nome do item"), "Pauta"));
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Adicionar coluna"]')!.click());
    await act(async () => type(container.querySelector<HTMLInputElement>(".cv-property-create > label input")!, "Responsável"));
    await act(async () => button("Texto").click());
    await act(async () => type(input("Responsável de Pauta"), "Lia"));
    await act(async () => button("Kanban").click());
    assert.equal(input("Nome do item").value, "Pauta");
    assert.equal(input("Responsável de Pauta").value, "Lia");
    assert.match(container.querySelector(".cb-properties")!.textContent!, /Responsável.*Lia/);
    assert.equal(container.querySelector<HTMLDetailsElement>(".cb-edit")!.open, false);
    await act(async () => container.querySelector<HTMLButtonElement>('.cv-actions button[aria-label="Adicionar coluna"]')!.click());
    await act(async () => type(container.querySelector<HTMLInputElement>(".cv-property-create > label input")!, "Prioridade"));
    await act(async () => button("Texto").click());
    assert.ok(input("Prioridade de Pauta"));

    const status = container.querySelector<HTMLButtonElement>(
      'button[aria-label^="Status de Pauta ·"]',
    )!;
    await act(async () => status.click());
    const option = [...container.querySelectorAll<HTMLButtonElement>(".status-popover button")]
      .find(button => button.textContent === "Em andamento")!;
    await act(async () => option.click());
    assert.ok(container.querySelector('[data-status="doing"] article'));
    await act(async()=>button("Condição").click());
    await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label^="Valor do filtro ·"]')!.click());
    await act(async()=>[...container.querySelectorAll<HTMLButtonElement>(".vq-condition [aria-label='Valor do filtro'] button")].find(b=>b.textContent==="Concluído")!.click());
    assert.match(
      container.querySelector(".collab-collection-empty")!.textContent!,
      /Nenhum item/,
    );
    assert.equal(
      readCollection([...collectionStore(doc).values()][0])!.rows.length,
      1,
    );
    await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="Remover condição"]')!.click());
    await act(async () => button("Tabela").click());
    assert.ok(input("Prioridade de Pauta"));
    assert.equal(
      container.querySelector<HTMLButtonElement>(
        'button[aria-label^="Status de Pauta ·"]',
      )!.textContent,
      "Em andamento",
    );
    const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true,
      value: class {
        observe() {}
        disconnect() {}
      },
    });
    try {
      for (const layout of ["Galeria", "Lista", "Calendário", "Timeline", "Gráfico", "Mapa", "Formulário"]) {
        await act(async () => button(layout).click());
        assert.equal(container.querySelector('[aria-label="Escolher visualização"]')?.textContent?.trim(), layout);
        assert.ok(container.querySelector('.cv-actions button[aria-label="Adicionar coluna"]:not(:disabled)'));
      }
    } finally {
      if (previousObserver) Object.defineProperty(globalThis, "ResizeObserver", previousObserver);
      else Reflect.deleteProperty(globalThis, "ResizeObserver");
    }
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("copia dados entre documentos, preserva a identidade no recorte local e sincroniza campos independentes", async () => {
  const from = new Doc();
  const to = new Doc();
  const peer = new Doc();
  const sourceRoot = createRoot(container);
  const copyContainer = document.createElement("div");
  document.body.append(copyContainer);
  const copyRoot = createRoot(copyContainer);
  const open = () => {};
  const data = new Map<string, string>();
  function clipboard(type: string) {
    const event = new dom.window.Event(type, {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, "clipboardData", {
      value: {
        getData: (key: string) => data.get(key) ?? "",
        setData: (key: string, value: string) => data.set(key, value),
        clearData: () => data.clear(),
      },
    });
    return event as ClipboardEvent;
  }

  try {
    await act(async () =>
      sourceRoot.render(<Page doc={from} rooms={rooms} open={open} />),
    );
    await act(async () =>
      copyRoot.render(<Page doc={to} rooms={rooms} open={open} />),
    );
    const sourceField = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const targetField = copyContainer.querySelector(
      ".tiptap",
    ) as HTMLElement & { editor: Editor };
    await act(async () => {
      sourceField.focus();
      sourceField.editor.commands.insertContent("/colecao");
      sourceField.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    assert.equal(collectionStore(from).size, 1);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(".collab-collection-add")!
        .click(),
    );
    const [sourceId, sourceCollection] = [...collectionStore(from)][0];
    const [rowId, row] = [...childMap(sourceCollection, "rows")!][0];
    await act(async () => row.set("name", "Pauta inicial"));
    applyUpdate(peer, encodeStateAsUpdate(from));
    const peerRow = childMap(collectionStore(peer).get(sourceId), "rows")!.get(
      rowId,
    )!;
    await act(async () => row.set("name", "Pauta revisada"));
    peerRow.set("status", "doing");
    await act(async () => applyUpdate(from, encodeStateAsUpdate(peer)));
    assert.equal(row.get("name"), "Pauta revisada");
    assert.equal(row.get("status"), "doing");

    const copyBlock = (type: "copy" | "cut") => {
      sourceField.editor.commands.setNodeSelection(0);
      sourceField.dispatchEvent(clipboard(type));
    };
    await act(async () => copyBlock("copy"));
    const html = data.get("text/html")!;
    assert.match(html, /data-orgmap-collections/);
    data.delete("application/x-orgmap-collection+json");
    await act(async () =>
      targetField.editor.view.pasteHTML(html, clipboard("paste")),
    );
    const [copyId, copyCollection] = [...collectionStore(to)][0];
    assert.notEqual(copyId, sourceId);
    assert.equal(targetField.editor.state.doc.firstChild!.attrs.id, copyId);
    const copyRow = childMap(copyCollection, "rows")!.get(rowId)!;
    assert.equal(copyRow.get("name"), "Pauta revisada");
    assert.equal(copyRow.get("status"), "doing");
    await act(async () => copyRow.set("name", "Independente"));
    assert.equal(row.get("name"), "Pauta revisada");

    await act(async () => copyBlock("cut"));
    assert.equal(
      sourceField.editor.state.doc.firstChild!.type.name,
      "paragraph",
    );
    await act(async () =>
      sourceField.editor.view.pasteHTML(
        data.get("text/html")!,
        clipboard("paste"),
      ),
    );
    assert.equal(sourceField.editor.state.doc.firstChild!.attrs.id, sourceId);
    assert.equal(collectionStore(from).size, 1);
  } finally {
    await act(async () => {
      sourceRoot.unmount();
      copyRoot.unmount();
    });
    copyContainer.remove();
    from.destroy();
    to.destroy();
    peer.destroy();
  }
});

test("reviewing a concurrent title change keeps the draft and never submits it implicitly", async () => {
  const { PageTitle } = await import("./PageTitle");
  const root = createRoot(container);
  const requests: unknown[] = [];
  const context = {
    organizationId: "organization",
    bootstrap: { membership: { orgRole: "OWNER" } },
    api: async (_path: string, options: { body: unknown }) => {
      requests.push(options.body);
      return { data: { id: "page" } };
    },
  } as unknown as React.ComponentProps<typeof PageTitle>["c"];
  const render = (title: string) =>
    act(async () => {
      const room = { id: "page", kind: "page", title } as React.ComponentProps<
        typeof PageTitle
      >["room"];
      root.render(<PageTitle c={context} room={room} refresh={() => {}} />);
    });
  try {
    await render("Antes");
    await act(async () => container.querySelector("button")!.click());
    const field = container.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(field, "Minha versão");
      field.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    await render("Outra versão");
    assert.match(container.textContent!, /O título mudou para/);
    const review =
      container.querySelector<HTMLButtonElement>("button:last-child")!;
    await act(async () => review.click());
    assert.equal(field.value, "Minha versão");
    assert.equal(document.activeElement, field);
    assert.deepEqual(requests, []);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>("button[type=submit]")!
        .click(),
    );
    assert.deepEqual(requests, [
      { title: "Minha versão", expectedTitle: "Outra versão" },
    ]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("a barra evita os limites da área visível e troca de lado no topo", async () => {
  const { palettePosition } = await import("./PagePalette");
  const view = { left: 300, top: 100, right: 660, bottom: 600 };
  assert.deepEqual(
    palettePosition(
      view,
      { left: 302, right: 350, top: 109, bottom: 130 },
      320,
      44,
    ),
    { left: 308, top: 138 },
  );
  assert.deepEqual(
    palettePosition(
      view,
      { left: 620, right: 640, top: 521, bottom: 560 },
      320,
      44,
    ),
    { left: 332, top: 469 },
  );
  assert.deepEqual(
    palettePosition(
      view,
      { left: 315, right: 650, top: 900, bottom: 922 },
      320,
      44,
    ),
    { left: 322.5, top: 550 },
  );
});

test("Ctrl+K preserves the URL draft if the selected text changes before submission", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  let globalCalls = 0;
  const globalSearch = () => {
    globalCalls++;
  };
  document.addEventListener("keydown", globalSearch);
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={() => {}} />),
    );
    const field = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    const { editor } = field;
    await act(async () => {
      editor.commands.setContent("<p>Guia da organização</p>");
      editor.commands.setTextSelection({ from: 1, to: 5 });
    });
    await act(async () => {
      field.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "k",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    assert.equal(globalCalls, 0);
    const input = container.querySelector<HTMLInputElement>(
      ".collab-page-link input",
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "https://example.com/notas");
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      editor.view.dispatch(editor.state.tr.insertText("X", 3));
    });
    const apply = container.querySelector<HTMLButtonElement>(
      '.collab-page-link button[type="submit"]',
    )!;
    await act(async () => apply.click());
    assert.equal(field.querySelector("a"), null);
    assert.equal(apply.disabled, true);
    assert.equal(input.value, "https://example.com/notas");
    assert.match(
      container.querySelector('[role="alert"]')!.textContent!,
      /destino mudou/,
    );
  } finally {
    document.removeEventListener("keydown", globalSearch);
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("moves formatted text, references and collections across a page without rewriting intermediate blocks", async () => {
  const { movePageBlock, blockIndex } = await import("./PageMove");
  const { writeCollection } = await import("./CollectionData");
  const { NodeSelection, TextSelection } = await import("@tiptap/pm/state");
  const doc = new Doc(),
    peer = new Doc();
  const root = createRoot(container);
  const id = crypto.randomUUID(),
    fieldId = crypto.randomUUID(),
    rowId = crypto.randomUUID();
  writeCollection(doc, id, {
    title: "Agenda",
    fields: [{ id: fieldId, label: "Responsável", rank: 0 }],
    rows: [
      {
        id: rowId,
        name: "Acolhimento",
        rank: 0,
        status: "doing",
        cells: { [fieldId]: "Ana" },
      },
    ],
  });
  try {
    await act(async () =>
      root.render(<Page doc={doc} rooms={rooms} open={() => {}} />),
    );
    const { editor } = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    await act(async () => {
      editor.commands.setContent({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Abertura", marks: [{ type: "bold" }] },
            ],
          },
          {
            type: "roomReference",
            attrs: { roomId: "channel-1", messageId: "message-1" },
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Intermediário" }],
          },
          { type: "knowledgeCollection", attrs: { id } },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Fechamento" }],
          },
        ],
      });
      editor.view.dispatch(
        editor.state.tr.setSelection(
          TextSelection.create(editor.state.doc, 7, 2),
        ),
      );
    });
    const initial = editor.getJSON();
    const store = collectionStore(doc).get(id)!;
    applyUpdate(peer, encodeStateAsUpdate(doc));
    const move = async (from: number, to: number) => {
      const original = editor.state.doc;
      const order = original.content.content.slice();
      const shared = doc.getXmlFragment("default").toArray();
      shared.splice(to, 0, ...shared.splice(from, 1));
      const [block] = order.splice(from, 1);
      order.splice(to, 0, block);
      await act(async () => {
        assert.equal(movePageBlock(editor, from, to), true);
      });
      assert.equal(blockIndex(editor.state), to);
      assert.deepEqual(
        editor.getJSON().content,
        order.map((n) => n.toJSON()),
      );
      for (let i = 0; i < order.length; i++)
        assert.equal(editor.state.doc.child(i), order[i]);
      for (let i = 0; i < shared.length; i++)
        if (i !== to)
          assert.ok(
            doc.getXmlFragment("default").get(i) === shared[i],
            "preserve Yjs block " + i,
          );
      applyUpdate(peer, encodeStateAsUpdate(doc));
      assert.equal(
        peer.getXmlFragment("default").toString(),
        doc.getXmlFragment("default").toString(),
      );
      assert.equal(collectionStore(doc).get(id), store);
    };
    await move(0, 4);
    assert.equal(
      editor.state.selection.anchor - editor.state.selection.head,
      5,
    );
    await move(4, 0);
    assert.equal(editor.state.selection.anchor, 7);
    assert.equal(editor.state.selection.head, 2);
    await move(1, 4);
    assert.ok(editor.state.selection instanceof NodeSelection);
    await move(4, 1);
    assert.ok(editor.state.selection instanceof NodeSelection);
    await move(3, 0);
    assert.ok(editor.state.selection instanceof NodeSelection);
    await move(0, 3);
    assert.deepEqual(editor.getJSON(), initial);
    assert.equal(
      readCollection(collectionStore(peer).get(id))?.rows[0].cells[fieldId],
      "Ana",
    );
    for (const n of [-1, 0, 0.5, 5, NaN, Infinity]) {
      assert.equal(movePageBlock(editor, 0, n), false);
      assert.equal(movePageBlock(editor, n, 0), false);
    }
    await act(async () => editor.setEditable(false));
    assert.equal(movePageBlock(editor, 0, 2), false);
    assert.deepEqual(editor.getJSON(), initial);
    // The other session edits a crossed block without receiving the move yet.
    await act(async () => editor.setEditable(true));
    const paragraph = peer.getXmlFragment("default").get(2) as XmlElement;
    const text = paragraph.get(0) as import("yjs").XmlText;
    text.insert(0, "Anotação remota · ");
    await act(async () => {
      assert.equal(movePageBlock(editor, 0, 4), true);
      applyUpdate(doc, encodeStateAsUpdate(peer));
    });
    applyUpdate(peer, encodeStateAsUpdate(doc));
    assert.equal(
      editor.state.doc.child(1).textContent,
      "Anotação remota · Intermediário",
    );
    assert.equal(
      peer.getXmlFragment("default").toString(),
      doc.getXmlFragment("default").toString(),
    );
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
    peer.destroy();
  }
});

test("preserves a local rich edit for review when its block was moved offline", async () => {
  const doc = new Doc(),
    peer = new Doc();
  const root = createRoot(container);
  const pending: boolean[] = [];
  try {
    await act(async () =>
      root.render(
        <Page
          doc={doc}
          rooms={rooms}
          open={() => {}}
          onReview={(value) => pending.push(value)}
        />,
      ),
    );
    const { editor } = container.querySelector(".tiptap") as HTMLElement & {
      editor: Editor;
    };
    await act(async () => {
      editor.commands.setContent("<p>Introdução</p><p>Resumo</p>");
    });
    applyUpdate(peer, encodeStateAsUpdate(doc));
    const fragment = peer.getXmlFragment("default");
    const move = () => {
      const copy = (fragment.get(0) as XmlElement).clone();
      peer.transact(() => {
        fragment.delete(0, 1);
        fragment.push([copy]);
      });
    };
    await act(async () => {
      editor
        .chain()
        .setTextSelection(1)
        .toggleBold()
        .insertContent("Novo ")
        .run();
    });
    move();
    await act(async () => {
      applyUpdate(doc, encodeStateAsUpdate(peer), "remote");
    });
    assert.deepEqual(pending, [true]);
    assert.deepEqual(
      editor.state.doc.content.content.map((n) => n.textContent),
      ["Resumo", "Introdução"],
    );
    const button = (name: string) =>
      Array.from(
        container.querySelectorAll<HTMLButtonElement>(".pg-recover button"),
      ).find((b) => b.textContent === name)!;
    await act(async () => button("Revisar cópia").click());
    assert.equal(
      container.querySelector(".pg-recover blockquote")!.textContent,
      "Novo Introdução",
    );
    await act(async () => button("Adicionar ao fim").click());
    assert.equal(
      container.querySelector(".tiptap > p:last-child strong")!.textContent,
      "Novo ",
    );
    assert.deepEqual(pending, [true, false]);
    applyUpdate(peer, encodeStateAsUpdate(doc));
    assert.equal(fragment.toString(), doc.getXmlFragment("default").toString());
    // A move that already included our last edit must not request recovery.
    await act(async () => {
      editor.commands.insertContentAt(1, "Outro ");
    });
    applyUpdate(peer, encodeStateAsUpdate(doc));
    move();
    await act(async () => {
      applyUpdate(doc, encodeStateAsUpdate(peer), "remote");
    });
    assert.deepEqual(pending, [true, false]);
    assert.equal(editor.state.doc.lastChild?.textContent, "Outro Resumo");
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
    peer.destroy();
  }
});

test("o sumário acompanha títulos locais sem gravar um bloco adicional", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Page roomId="page-qa" doc={doc} rooms={rooms} open={() => {}} />));
    const {editor}=container.querySelector(".tiptap") as HTMLElement & {editor:Editor};
    await act(async()=>{
      editor.commands.insertContent(["Metas","Riscos"].map((text,i)=>({
        type:"heading",attrs:{level:i+1},content:[{type:"text",text}]
      })));
      await new Promise(resolve=>setTimeout(resolve,40));
    });
    const before=encodeStateAsUpdate(doc);
    await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="Sumário da página"]')!.click());
    assert.deepEqual(Array.from(container.querySelectorAll(".pi-pop button"),b=>b.textContent),["Metas","Riscos"]);
    assert.deepEqual(encodeStateAsUpdate(doc),before);
    await act(async()=>{
      editor.commands.clearContent();
      await new Promise(resolve=>setTimeout(resolve,40));
    });
    assert.equal(container.querySelector(".pi-index"),null);
  } finally {
    await act(async()=>root.unmount());
    doc.destroy();
  }
});

test("duplicar seleção mantém marcas, referências e direção sem clonar IDs de bases", async () => {
  const { duplicatePageBlocks, selectedBlocks, moveBlock } = await import("./PageMove");
  const { TextSelection } = await import("@tiptap/pm/state");
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Page doc={doc} rooms={rooms} open={() => {}} />));
    const { editor } = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    await act(async () => {
      editor.commands.setContent({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Um", marks: [{ type: "bold" }] }] },
          { type: "roomReference", attrs: { roomId: "channel-1", messageId: "message-1" } },
          { type: "paragraph", content: [{ type: "text", text: "Dois" }] },
          { type: "knowledgeCollection", attrs: { id: crypto.randomUUID() } },
        ],
      });
      const { state } = editor;
      editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, state.doc.resolve(0).posAtIndex(2) + 2, 1)));
    });
    const original = editor.getJSON().content!;
    assert.deepEqual(selectedBlocks(editor.state), { index: 0, count: 3 });
    assert.deepEqual(selectedBlocks(editor.state, 3), { index: 3, count: 1 });
    assert.equal(duplicatePageBlocks(editor, 0, 4), false);
    assert.equal(moveBlock(editor, -1), false);
    await act(async () => {
      assert.equal(duplicatePageBlocks(editor, 0, 3), true);
    });
    assert.deepEqual(editor.getJSON().content, [...original.slice(0, 3), ...original]);
    assert.deepEqual(selectedBlocks(editor.state), { index: 3, count: 3 });
    assert.ok(editor.state.selection.anchor > editor.state.selection.head);
    await act(async () => { assert.equal(moveBlock(editor, 1), true); });
    assert.deepEqual(editor.getJSON().content, [...original, ...original.slice(0, 3)]);
    assert.ok(editor.state.selection.anchor > editor.state.selection.head);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("transforma intervalos com menções e rejeita alvos desatualizados sem alterar o documento", async () => {
  const { transformBlocks, transformOptions, transformRestriction } = await import("./PageTransform");
  const { TextSelection } = await import("@tiptap/pm/state");
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Page doc={doc} rooms={rooms} open={() => {}} />));
    const { editor } = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    const range = (count = 1) => ({doc:editor.state.doc,index:0,count});
    await act(async () => {
      editor.commands.setContent({type:"doc",content:[
        {type:"paragraph",content:[{type:"text",text:"Ver "},{type:"orgMention",attrs:{kind:"role",id:crypto.randomUUID()}}]},
        {type:"paragraph",content:[{type:"text",text:"Ação",marks:[{type:"italic"}]}]},
        {type:"horizontalRule"},
      ]});
      const {state}=editor;
      editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc,state.doc.resolve(0).posAtIndex(1)+2,2)));
    });
    const initial=editor.getJSON(), target=range(2);
    assert.equal(transformOptions(range(3)).length,0);
    assert.equal(transformBlocks(editor,target,"code"),false);
    assert.equal(transformBlocks(editor,target,"unknown"),false);
    assert.deepEqual(editor.getJSON(),initial);
    await act(async () => {
      assert.equal(transformBlocks(editor,target,"ordered"),true);
      assert.equal(editor.state.selection.anchor>editor.state.selection.head,true);
      assert.equal(transformBlocks(editor,target,"text"),false);
      assert.equal(transformBlocks(editor,range(),"quote"),true);
      assert.equal(transformBlocks(editor,range(),"text"),true);
    });
    assert.deepEqual(editor.getJSON(),initial);
    await act(async () => {
      assert.equal(transformBlocks(editor,range(2),"task"),true);
      editor.view.dispatch(editor.state.tr.setNodeMarkup(1,undefined,{checked:true}));
    });
    const checked=editor.getJSON();
    assert.match(transformRestriction(range())!,/concluídas/);
    assert.equal(transformBlocks(editor,range(),"bullet"),false);
    assert.deepEqual(editor.getJSON(),checked);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("linked pages combine property and body IDs without titles or duplicates", async () => {
  const { pageTargets } = await import("./PageLinks");
  const { pagePropertiesRoot } = await import("../../../../packages/contracts/page-properties");
  const { Map: Field } = await import("yjs");
  const doc = new Doc();
  try {
    appendReference(doc, "FIRST");
    appendReference(doc, "first");
    const fields = doc.getMap(pagePropertiesRoot);
    fields.set("relation", new Field([["kind","page"],["value","Second"]]));
    fields.set("note", new Field([["kind","text"],["value","Nota privada"]]));
    assert.deepEqual(pageTargets(doc), ["second", "first"]);
    fields.delete("relation");
    assert.deepEqual(pageTargets(doc), ["first"]);
    doc.getXmlFragment("default").delete(0,2);
    assert.deepEqual(pageTargets(doc), []);
  } finally {
    doc.destroy();
  }
});

test("as propriedades da página preservam modelos, edição direta e recuperação de campos ocultos", async () => {
  const { PageProperties } = await import("./PageProperties");
  const { pagePropertiesRoot } = await import("../../../../packages/contracts/page-properties");
  const { Map: Field } = await import("yjs");
  const doc = new Doc();
  const store = doc.getMap<InstanceType<typeof Field<string>>>(pagePropertiesRoot);
  const root = createRoot(container);
  const childId = crypto.randomUUID();
  const posts: unknown[] = [];
  let refreshed = 0;
  const context = { members: [], organizationId:"org", api:async (path:string, request:{body:unknown}) => {
    posts.push([path,request.body]);
    return {data:{id:childId}};
  } } as unknown as import("../../feature-contract").FeatureContext;
  const button = (name: string) => [...container.querySelectorAll("button")]
    .find(element => element.textContent?.trim() === name)!;
  try {
    await act(async () => root.render(<PageProperties doc={doc} roomId="p"
      context={context} open={() => {}} refreshCatalog={() => refreshed++}
      rooms={[{ id: "p", title: "Teste", kind: "page", personal:true, supportsPageProperties: true }]} />));
    await act(async () => button("Propriedades").click());
    await act(async () => button("Projeto").click());
    assert.equal(store.size, 4);
    assert.equal(container.querySelector(".pp-row select"),null);
    const click = async (selector:string) => {
      const trigger = container.querySelector<HTMLButtonElement>(selector);
      assert.ok(trigger,selector);
      await act(async () => trigger.click());
    };
    const type = async (selector:string,value:string) => {
      const input = container.querySelector<HTMLInputElement>(selector)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value")!.set!.call(input,value);
        input.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
      });
    };
    await click('.pp-value button[aria-label^="Relacionado ·"]');
    await type('.pp-value .cl-choices[aria-label="Relacionado"] input',"Nova pauta");
    await click('.pp-value .cl-new-page');
    assert.deepEqual(posts,[["/organizations/org/collaboration/rooms",{kind:"page",parentId:"p",personal:true,circleId:null,title:"Nova pauta"}]]);
    assert.equal(refreshed,1);
    assert.equal([...store.values()].find(f=>f.get("kind")==="page")?.get("value"),childId);
    await click(".pp-value button.status-chip");
    await type(".pp-value .status-popover input","Aguardando revisão");
    await click(".pp-value .status-create .library-popover-option");
    assert.match(container.querySelector(".pp-value button.status-chip")!.textContent!,/Aguardando revisão/);
    await click(".pp-value button.status-chip");
    await act(async () => button("Em andamento").click());
    const id = [...store].find(([, field]) => field.get("label") === "Situação")![0];
    assert.equal(store.get(id)?.get("value"), "doing");
    await act(async () => store.get(id)?.set("mode", "hidden"));
    assert.equal(container.querySelector(".pp-value button.status-chip"), null);
    await act(async () => button("Mostrar 1 propriedade oculta").click());
    assert.equal(container.querySelector(".pp-value button.status-chip")?.textContent, "Em andamento");
    assert.ok(container.querySelector('button[aria-label="Configurar Situação"]'));
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("o modo de leitura protege o texto, preserva o editor e permite voltar à edição", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  const context = {
    organizationId: "org",
    bootstrap: { membership: { id: "m" }, authorizationRevision: 1 },
    members: [],
    structure: { nodes: [] },
    api: async () => ({ data: { items: [] } }),
  } as unknown as import("../../feature-contract").FeatureContext;
  try {
    const pages = [{ id: "p", title: "Teste", kind: "page", pageStudio: true }];
    await act(async () => root.render(
      <Page doc={doc} rooms={pages} open={() => {}} context={context} />,
    ));
    const field = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    const editor = field.editor;
    await act(async () => { editor.commands.insertContent("Original"); });
    const before = editor.getJSON();
    const change = async (label: string) => {
      await act(async () => container.querySelector<HTMLButtonElement>(".rv-mode")!.click());
      const item = [...container.querySelectorAll<HTMLButtonElement>(".rv-mode-list button")]
        .find((button) => button.textContent?.startsWith(label));
      assert.ok(item);
      await act(async () => item.click());
    };
    await change("Lendo");
    assert.equal(field.getAttribute("aria-readonly"), "true");
    assert.equal(editor.isEditable, false);
    assert.equal(container.querySelector(".co-doc-tools-trigger"), null);
    await act(async () => { editor.commands.insertContent("Alteração indevida"); });
    assert.deepEqual(editor.getJSON(), before);
    await change("Sugerindo");
    assert.equal(field.getAttribute("aria-readonly"), null);
    await act(async () => { editor.commands.insertContent("Outra alteração direta"); });
    assert.deepEqual(editor.getJSON(), before);
    await change("Editando");
    assert.equal(field.editor, editor);
    assert.equal(editor.isEditable, true);
    await act(async () => { editor.commands.insertContent("!"); });
    assert.equal(editor.getText(), "Original!");
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("preparar uma decisão não edita a página antes do aceite do servidor", async () => {
  const { preparePageDecision } = await import("./PageDecision");
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Page doc={doc} rooms={rooms} open={() => {}} />));
    const field = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    const { editor } = field;
    await act(async () => {
      editor.commands.setContent("<p>Uma <strong>rodada</strong> breve.</p><p>Próxima etapa.</p>");
    });
    const author = crypto.randomUUID(), thread = crypto.randomUUID();
    const saved = encodeStateAsUpdate(doc);
    // The reviewer's pending style elsewhere must not override the target.
    await act(async () => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.commands.setItalic();
    });
    assert.equal(editor.isActive("italic"), true);
    const rejected = preparePageDecision(doc, editor, author, thread, "reject");
    const accepted = preparePageDecision(doc, editor, author, thread, "accept",
      {from:5, to:11, text:"conversa"});
    assert.deepEqual(encodeStateAsUpdate(doc), saved);
    assert.equal(field.querySelector("strong")!.textContent, "rodada");
    await act(async () => {
      editor.commands.insertContentAt(editor.state.doc.content.size - 1, " Outra ideia.");
      accepted.apply();
      accepted.apply();
    });
    assert.deepEqual([...field.querySelectorAll("em")].map(el=>el.textContent), [" Outra ideia."]);
    assert.equal(field.querySelector("strong")!.textContent, "conversa");
    assert.equal(field.querySelectorAll("p")[1].textContent, "Próxima etapa. Outra ideia.");
    assert.equal(doc.getMap("pageReviews").size, 1);
    assert.equal(doc.getMap("pageReviews").has(rejected.key), false);
    const paragraphs = preparePageDecision(doc, editor, author, crypto.randomUUID(), "accept",
      {from:5, to:13, text:"ideia\nOutra conversa"});
    await act(async () => paragraphs.apply());
    assert.deepEqual([...field.querySelectorAll("p")].map(p => p.textContent),
      ["Uma ideia", "Outra conversa breve.", "Próxima etapa. Outra ideia."]);
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("clicar abaixo da base abre um único parágrafo editável e preserva a base", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Page doc={doc} rooms={rooms} open={() => {}} />));
    const surface = container.querySelector(".collab-page-content")!;
    const body = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    const { editor } = body;
    const base = { type: "knowledgeCollection", attrs: { id: crypto.randomUUID() } };
    await act(async () => {
      editor.commands.setContent({ type: "doc", content: [base] });
    });
    const clickBelow = async (target: Element) => act(async () => {
      target.dispatchEvent(new dom.window.MouseEvent("mousedown", {
        bubbles: true, cancelable: true, clientY: 90,
      }));
    });
    assert.equal(editor.state.doc.childCount, 1);
    await clickBelow(surface);
    assert.equal(editor.state.doc.childCount, 2);
    assert.equal(editor.state.selection.$from.parent.type.name, "paragraph");
    assert.equal(document.activeElement, body);
    await clickBelow(body);
    assert.equal(editor.state.doc.childCount, 2);
    await act(async () => { editor.commands.insertContent("Próxima pauta"); });
    assert.equal(editor.state.doc.firstChild?.attrs.id, base.attrs.id);
    assert.equal(editor.state.doc.lastChild?.textContent, "Próxima pauta");
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("clicar acima da base escreve entre os blocos sem duplicar o parágrafo vazio", async () => {
  const doc = new Doc();
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Page doc={doc} rooms={rooms} open={() => {}} />));
    const body = container.querySelector(".tiptap") as HTMLElement & { editor: Editor };
    const { editor } = body;
    const base = { type: "knowledgeCollection", attrs: { id: crypto.randomUUID() } };
    for (const before of [[], [{ type: "paragraph", content: [{ type: "text", text: "Introdução" }] }]]) {
      await act(async () => {
        editor.commands.setContent({ type: "doc", content: [...before, base, { type: "paragraph" }] });
      });
      for (let i = 0; i < 2; i++) {
        const collection = body.querySelector(".collab-collection")!;
        collection.getBoundingClientRect = () => new dom.window.DOMRect(0, 50, 300, 200);
        await act(async () => {
          collection.parentElement!.dispatchEvent(new dom.window.MouseEvent("mousedown", {
            bubbles: true, cancelable: true, clientY: 35,
          }));
        });
      }
      await act(async () => { editor.commands.insertContent("Antes da tabela"); });
      const result = editor.state.doc;
      assert.equal(result.childCount, before.length + 3);
      assert.equal(result.child(before.length).textContent, "Antes da tabela");
      assert.equal(result.child(before.length + 1).attrs.id, base.attrs.id);
      assert.equal(result.lastChild?.textContent, "");
    }
  } finally {
    await act(async () => root.unmount());
    doc.destroy();
  }
});

test("menu do bloco busca, colore, transforma e mantém o conteúdo ao duplicar", async () => {
  const doc = new Doc();
  const root=createRoot(container);
  try {
    await act(async()=>root.render(<div className="co-scroll"><Page doc={doc} rooms={rooms} open={()=>{}}/></div>));
    const field = container.querySelector(".tiptap") as HTMLElement & {editor:Editor};
    const {editor}=field;
    await act(async()=>{editor.commands.insertContent("Pauta de janeiro");});
    const open=async()=>{
      field.firstElementChild!.getBoundingClientRect=()=>new dom.window.DOMRect(50,50,500,25);
      await act(async()=>{
        editor.commands.setTextSelection(2);
        field.focus();
        field.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"µ",code:"KeyM",altKey:true,shiftKey:true}));
      });
      assert.equal(document.activeElement,container.querySelector(".pg-popup input"));
      assert.ok(container.querySelector(".pg-popup input"));
      assert.equal(container.querySelector(".pg-popup select"),null);
    };
    const choose=async(title:string)=>{
      const button=container.querySelector<HTMLButtonElement>('.pg-popup button[title="'+title+'"]');
      assert.ok(button,title);
      await act(async()=>{
        const press = new dom.window.MouseEvent("mousedown",{cancelable:true,bubbles:true});
        button.dispatchEvent(press);
        assert.ok(press.defaultPrevented);
        button.click();
      });
    };
    await open();
    await choose("Cor");await choose("Azul");
    assert.equal(editor.state.doc.firstChild?.attrs.ink,"blue");
    await open();await choose("Transformar em");await choose("Título 2");
    assert.equal(field.querySelector("h2")?.getAttribute("data-ink"),"blue");
    await open();
    const input=container.querySelector<HTMLInputElement>(".pg-popup input")!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value")!.set!.call(input,"dupl");
      input.dispatchEvent(new dom.window.Event("input",{bubbles:true}));
    });
    assert.equal(container.querySelectorAll(".pg-popup [data-action]").length,1);
    await choose("Duplicar");
    assert.equal(editor.state.doc.childCount,2);
    assert.equal(editor.state.doc.lastChild?.textContent,"Pauta de janeiro");
  } finally {
    await act(async()=>root.unmount());doc.destroy();
  }
});

test("o link de um bloco mantém a âncora quando o texto muda ou chega a outra sessão", async () => {
  const { blockAnchor } = await import("./PageHeadingJump");
  const doc = new Doc(), peer = new Doc();
  try {
    const paragraph = new XmlElement("paragraph");
    doc.getXmlFragment("default").push([paragraph]);
    const anchor = blockAnchor(paragraph);
    const { XmlText } = await import("yjs");
    paragraph.insert(0,[new XmlText("Alteração")]);
    doc.getXmlFragment("default").insert(0,[new XmlElement("paragraph")]);
    applyUpdate(peer,encodeStateAsUpdate(doc));
    assert.equal(blockAnchor(peer.getXmlFragment("default").get(1) as XmlElement),anchor);
    assert.notEqual(blockAnchor(peer.getXmlFragment("default").get(0) as XmlElement),anchor);
  } finally {doc.destroy();peer.destroy();}
});
