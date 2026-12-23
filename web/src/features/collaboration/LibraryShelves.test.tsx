import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Catalog } from "./model";

registerHooks({
  load(url, options, next) {
    if (url.endsWith(".css"))
      return { format: "module", source: "export {};", shortCircuit: true };
    return next(url, options);
  },
});
const dom = new JSDOM("<main></main>", { url: "https://example.invalid" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { LibraryShelves } = await import("./LibraryShelves");
const { pageOrderDrag, useLibraryPageOrder } = await import("./LibraryPageOrder");
test.after(() => dom.window.close());

test("reordena páginas irmãs e move para dentro ou para a raiz sem aceitar ciclos ou outra audiência", async () => {
  const main = document.querySelector("main")!;
  const root = createRoot(main);
  const source = { id: "source", kind: "page", title: "Documento", personal: true } as const;
  const folder = { id: "folder", kind: "page", title: "Pasta", personal: true } as const;
  const child = { ...folder, id: "child", parentId: source.id };
  const shared = { ...folder, id: "shared", personal: false };
  const writes: unknown[] = [];
  let rooms: Catalog["rooms"] = [source, folder, child, shared];
  const context = {
    organizationId: "tree", bootstrap: { membership: { id: "member" } }, notify() {},
    api: async (_: string, { body }: { body: { parentId: string | null } }) => {
      writes.push(body);
      rooms = rooms.map(room => room.id === source.id ? { ...room, parentId: body.parentId } : room);
      return { data: {} };
    },
  } as unknown as import("../../feature-contract").FeatureContext;
  function Tree() {
    const { ordered, row } = useLibraryPageOrder(context, rooms, () => root.render(<Tree />), () => {});
    return <><div id="root" {...row(undefined, true)} />
      {ordered(rooms.filter(room => !room.parentId && room.personal), true).concat(rooms.filter(room => room.parentId || !room.personal))
        .map(room => <div key={room.id} id={room.id} {...row(room, !!room.personal)}>{room.title}</div>)}
    </>;
  }
  function drag(target: string, type: string, y: number) {
    const node = document.getElementById(target)!;
    node.getBoundingClientRect = () => ({ top: 0, height: 32 } as DOMRect);
    const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientY: y });
    Object.defineProperty(event, "dataTransfer", { value: { types: [pageOrderDrag], getData: () => source.id } });
    node.dispatchEvent(event);
  }
  try {
    await act(async () => root.render(<Tree />));
    await act(async () => { drag("source", "dragstart", 15); drag("folder", "dragover", 31); });
    assert.equal(document.getElementById("folder")!.dataset.pageDrop, "after");
    await act(async () => drag("folder", "drop", 31));
    assert.equal(main.children[1].id, "folder");
    assert.deepEqual(writes, []);
    for (const invalid of ["child", "shared"]) {
      await act(async () => { drag("source", "dragstart", 15); drag(invalid, "dragover", 15); });
      assert.equal(document.getElementById(invalid)!.dataset.pageDrop, undefined);
      await act(async () => drag(invalid, "drop", 15));
    }
    assert.deepEqual(writes, []);
    await act(async () => { drag("source", "dragstart", 15); drag("folder", "drop", 15); });
    await act(async () => { drag("source", "dragstart", 15); drag("root", "drop", 15); });
    assert.deepEqual(writes, [{ parentId: folder.id, circleId: null }, { parentId: null, circleId: null }]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("legacy shortcuts preserve inaccessible IDs without counting or moving them", async () => {
  const scope = "library";
  const links = ["unknown", "a", "board", "b", "elsewhere"].map((id) => ({
    id,
    icon: "book",
  }));
  localStorage.setItem(
    scope,
    JSON.stringify({
      active: "home",
      compact: false,
      books: [
        {
          id: "home",
          label: "Meus atalhos",
          sections: [{ id: "old", label: "Oficina", links }],
        },
      ],
    }),
  );
  const main = document.querySelector("main")!;
  const root = createRoot(main);
  const catalog: Catalog = {
    enabled: ["pages"],
    rooms: [
      { id: "a", title: "A", kind: "page", circleId: "one" },
      { id: "b", title: "B", kind: "page", circleId: "one" },
      { id: "board", title: "Sem módulo", kind: "board", circleId: "one" },
      {
        id: "elsewhere",
        title: "Outro círculo",
        kind: "page",
        circleId: "two",
      },
    ],
  };
  const button = (label: string) =>
    main.querySelector<HTMLButtonElement>(
      'button[aria-label="' + label + '"]',
    )!;
  try {
    await act(async () =>
      root.render(
        <LibraryShelves
          scope={scope}
          open={() => {}}
          catalog={catalog}
          circle="one"
        />,
      ),
    );
    assert.equal(main.querySelector(".ls-toggle small")?.textContent, "2");
    assert.doesNotMatch(
      main.textContent ?? "",
      /Outro círculo|Sem módulo|unknown/,
    );
    assert(button("Subir A").disabled);
    assert(button("Descer B").disabled);
    await act(async () => button("Descer A").click());
    const saved = () =>
      JSON.parse(localStorage.getItem(scope)!).books[0].sections[0];
    assert.deepEqual(
      saved().links.map((l: { id: string }) => l.id),
      ["unknown", "b", "board", "a", "elsewhere"],
    );
    await act(async () => button("Oficina").click());
    assert.equal(saved().folded, true);
    assert.equal(main.querySelectorAll(".ls-shelf .co-item").length, 0);
    await act(async () =>
      root.render(
        <LibraryShelves
          scope={scope}
          open={() => {}}
          catalog={{ ...catalog, enabled: ["pages", "boards"] }}
          circle="one"
        />,
      ),
    );
    assert.equal(main.querySelector(".ls-toggle small")?.textContent, "3");
    await act(async () => button("Oficina").click());
    assert.deepEqual(
      Array.from(
        main.querySelectorAll(".ls-shelf .co-item"),
        (e) => e.textContent,
      ),
      ["B", "Sem módulo", "A"],
    );
  } finally {
    await act(async () => root.unmount());
  }
});

test("page stars wait for account confirmation and never auto-upload local IDs", async () => {
  const scope = "account";
  const main = document.querySelector("main")!;
  const root = createRoot(main);
  const catalog: Catalog = {
    enabled: ["pages"],
    rooms: [
      { id: "a", title: "Oficina", kind: "page" },
      { id: "b", title: "Pessoal", kind: "page", personal: true },
      { id: "c", title: "Legado", kind: "page" },
    ],
  };
  localStorage.setItem(scope + ":stars", JSON.stringify(["c"]));
  const writes: string[] = [];
  let confirm: (x: unknown) => void = () => {};
  const context = {
    organizationId: "org",
    bootstrap: { membership: { id: "member" } },
    notify: () => {},
    api: async (path: string, options: { method?: string }) => {
      if (options.method === "POST") {
        writes.push(path);
        return new Promise((resolve) => {
          confirm = resolve;
        });
      }
      return {
        data: {
          items: [
            { resourceType: "knowledge-page", resourceId: "b" },
            { resourceType: "knowledge-page", resourceId: "revoked" },
            { resourceType: "workspace-board", resourceId: "a" },
          ],
        },
      };
    },
  } as unknown as import("../../feature-contract").FeatureContext;
  try {
    await act(async () =>
      root.render(
        <LibraryShelves
          active="a"
          scope={scope}
          catalog={catalog}
          open={() => {}}
          context={context}
          circle={null}
        />,
      ),
    );
    const star = main.querySelector<HTMLButtonElement>(".ls-star")!;
    assert.equal(main.querySelector(".ls-total")?.textContent, "2");
    assert.equal(star.getAttribute("aria-pressed"), "false");
    assert(main.querySelector('[aria-label="Pessoal · Só você"]'));
    assert.deepEqual(writes, []);
    await act(async () => star.click());
    assert.equal(star.getAttribute("aria-pressed"), "false");
    assert(star.disabled);
    await act(async () => confirm({ data: { enabled: true } }));
    assert.equal(star.getAttribute("aria-pressed"), "true");
    assert.equal(localStorage.getItem(scope + ":stars"), '["c"]');
    await act(async () =>
      main.querySelector<HTMLButtonElement>(".ls-migrate")!.click(),
    );
    await act(async () => confirm({ data: { enabled: false } }));
    assert.equal(localStorage.getItem(scope + ":stars"), '["c"]');
    assert(
      main
        .querySelector('[role="status"]')
        ?.textContent?.includes("Tentar novamente"),
    );
    assert.deepEqual(
      writes,
      ["a", "c"].map(
        (id) =>
          "/organizations/org/platform/resources/knowledge-page/" +
          id +
          "/favorite",
      ),
    );
  } finally {
    await act(async () => root.unmount());
  }
});

test("a delayed favorites response cannot restore a star after authorization changes", async () => {
  const main = document.querySelector("main")!;
  const root = createRoot(main);
  const catalog: Catalog = {
    enabled: ["pages"],
    rooms: [{ id: "shared", kind: "page", title: "Oficina" }],
  };
  const requests: {
    signal: AbortSignal;
    resolve: (response: unknown) => void;
  }[] = [];
  const render = async (revision: number) => {
    const context = {
      organizationId: "org",
      bootstrap: { membership: { id: "m" }, authorizationRevision: revision },
      api: (_path: string, options: { signal: AbortSignal }) =>
        _path.includes("/library-layout/")
          ? Promise.resolve({ data: { available: false } })
          : new Promise((resolve) =>
              requests.push({ resolve, signal: options.signal }),
            ),
    } as unknown as import("../../feature-contract").FeatureContext;
    await act(async () =>
      root.render(
        <LibraryShelves
          context={context}
          scope="late"
          catalog={catalog}
          active="shared"
          circle={null}
          open={() => {}}
        />,
      ),
    );
  };
  try {
    await render(1);
    await render(2);
    assert.equal(requests.length, 2);
    assert(requests[0].signal.aborted);
    await act(async () => requests[1].resolve({ data: { items: [] } }));
    await act(async () =>
      requests[0].resolve({
        data: {
          items: [{ resourceType: "knowledge-page", resourceId: "shared" }],
        },
      }),
    );
    assert.equal(
      main.querySelector(".ls-star")?.getAttribute("aria-pressed"),
      "false",
    );
    assert.equal(main.querySelector(".ls-history"), null);
    assert.equal(localStorage.getItem("late:stars"), null);
  } finally {
    await act(async () => root.unmount());
  }
});

test("conflict recovery keeps both shelves and never clones the source object", async () => {
  const { keepBoth } = await import("./LibrarySync");
  const current = {
    active: "home",
    compact: false,
    books: [
      {
        id: "home",
        label: "Equipe",
        sections: [
          {
            id: "section",
            label: "Notas",
            links: [{ id: "original", icon: "page" as const }],
          },
        ],
      },
    ],
  };
  const local = structuredClone(current);
  local.books[0].sections[0].label = "Projetos";
  const both = keepBoth(current, local);
  assert.equal(both.books.length, 2);
  assert.equal(both.active, both.books[1].id);
  assert.notEqual(both.books[0].sections[0].id, both.books[1].sections[0].id);
  assert.deepEqual(
    both.books.map((b) => b.sections[0].label),
    ["Notas", "Projetos"],
  );
  assert.deepEqual(
    both.books.map((b) => b.sections[0].links[0].id),
    ["original", "original"],
  );
  assert.equal(local.books[0].id, "home");
  assert.equal(current.books.length, 1);
});

test("conflict skips unchanged libraries even when JSONB reordered keys", async () => {
  const { keepBoth } = await import("./LibrarySync");
  const account = {
    active: "home",
    compact: false,
    books: [{ id: "home", label: "Equipe", sections: [] }],
  };
  const local = {
    active: "notes",
    compact: true,
    books: [
      { sections: [], label: "Equipe", id: "home" },
      { id: "notes", label: "Notas", sections: [] },
    ],
  };
  assert.deepEqual(keepBoth(account, local), local);
});

test("reserved links need fresh access and restore only once, even after a section disappears", async () => {
  const { reserveLinks, availableOnly, restoreLinks } =
    await import("./LibraryRecovery");
  const layout = {
    active: "home",
    compact: false,
    books: [
      {
        id: "home",
        label: "Equipe",
        sections: [
          {
            id: "archive",
            label: "Trabalho",
            links: [
              { id: "page", icon: "page" as const },
              { id: "board", icon: "star" as const },
            ],
          },
        ],
      },
    ],
  };
  const rooms = new Set(["page"]);
  const sent = availableOnly(layout, rooms);
  const reserved = reserveLinks(layout, rooms, null);
  assert.deepEqual(
    sent.books[0].sections[0].links.map((l) => l.id),
    ["page"],
  );
  assert.equal(restoreLinks(sent, reserved, rooms), null);
  rooms.add("board");
  assert.deepEqual(restoreLinks(sent, reserved, rooms), layout);
  assert.deepEqual(restoreLinks(layout, reserved, rooms), layout);
  sent.books[0].sections = [];
  assert.equal(
    restoreLinks(sent, reserved, rooms)?.books[0].sections[0].label,
    "Atalhos recuperados",
  );
});

test("a revoked library ignores a delayed change signal and hides its sections", async () => {
  const main = document.createElement("main");
  document.body.appendChild(main);
  const root = createRoot(main);
  const state = Object.getOwnPropertyDescriptor(document, "hidden");
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  const scope = "revision-watch";
  const layout = {
    active: "home",
    compact: false,
    books: [
      {
        id: "home",
        label: "Minha biblioteca",
        sections: [{ id: "private", label: "Revisão reservada", links: [] }],
      },
    ],
  };
  let received!: (value: unknown) => void;
  let watching: AbortSignal | undefined;
  let enabled = true,
    reads = 0;
  const context = {
    organizationId: "org",
    bootstrap: { modules: { platform: false } },
    api: async (path: string, opts: { signal: AbortSignal }) => {
      if (path.endsWith("/changes?since=1")) {
        watching = opts.signal;
        return new Promise((resolve) => {
          received = resolve;
        });
      }
      assert(path.endsWith("/library-layout/all"));
      reads++;
      if (!enabled) throw { code: "MODULE_DISABLED" };
      return {
        data: { available: true, version: 1, layout, visibility: "digest" },
      };
    },
  } as unknown as import("../../feature-contract").FeatureContext;
  try {
    await act(async () =>
      root.render(
        <LibraryShelves
          scope={scope}
          catalog={{ rooms: [], enabled: ["pages"] } as Catalog}
          open={() => {}}
          context={context}
          circle={null}
        />,
      ),
    );
    assert(main.textContent?.includes("Revisão reservada"));
    assert(watching);
    enabled = false;
    await act(async () => {
      window.dispatchEvent(new window.Event("focus"));
    });
    assert.equal(watching.aborted, true);
    assert.equal(main.textContent, "");
    await act(async () => received({ data: { changed: true } }));
    assert.equal(main.textContent, "");
    assert.equal(reads, 2);
    enabled = true;
    await act(async () => {
      window.dispatchEvent(new window.Event("focus"));
    });
    assert(main.textContent?.includes("Revisão reservada"));
  } finally {
    await act(async () => root.unmount());
    main.remove();
    if (state) Object.defineProperty(document, "hidden", state);
    else Reflect.deleteProperty(document, "hidden");
  }
});

test("nested sections keep their descendants and copy ancestry during conflicts", async () => {
  const { shelfTree, placeShelf, removeShelf } = await import("./LibraryTree");
  const { keepBoth } = await import("./LibrarySync");
  const root = { id: "a", label: "Roteiro", links: [] };
  const child = { id: "b", label: "Pesquisa", parentId: "a", links: [] };
  const leaf = { id: "c", label: "Resultados", parentId: "b", links: [] };
  const next = { id: "d", label: "Oficina", folded: true, links: [] };
  const sections = [child, leaf, root, next];
  assert.equal(placeShelf(sections, root, leaf.id), sections);
  assert.deepEqual(
    shelfTree(sections).map((r) => r.depth),
    [0, 1, 2, 0],
  );
  assert.deepEqual(
    shelfTree(sections.map((s) => (s === root ? { ...s, folded: true } : s)))
      .filter((r) => !r.hidden)
      .map((r) => r.s.id),
    ["a", "d"],
  );
  const moved = placeShelf(sections, child, next.id);
  assert.equal(
    shelfTree(moved).at(-1)?.path,
    "Oficina / Pesquisa / Resultados",
  );
  assert.equal(shelfTree(moved).at(-1)?.hidden, false);
  assert.equal(removeShelf(moved, moved[0])[0].parentId, next.id);
  const layout = {
    active: "home",
    compact: false,
    books: [{ id: "home", label: "Equipe", sections }],
  };
  const merged = keepBoth(layout, {
    ...layout,
    books: [{ ...layout.books[0], sections: moved }],
  });
  assert.equal(merged.books.length, 2);
  assert.equal(
    shelfTree(merged.books[1].sections).at(-1)?.path,
    "Oficina / Pesquisa / Resultados",
  );
  assert(!merged.books[1].sections.some((s) => s.parentId === "d"));
});

test("keyboard and drag retain the branch, reject cycles and stale drag targets", async () => {
  const { dropShelf, keyboardShelf, shelfTree } = await import("./LibraryTree");
  const a = { id: "a", label: "A", links: [], folded: true };
  const b = { id: "b", label: "B", links: [] };
  const child = {
    id: "c",
    label: "C",
    parentId: "b",
    links: [],
    favorite: true,
  };
  const original = [a, b, child];
  assert.equal(dropShelf(original, b, child, "inside"), original);
  assert.equal(dropShelf(original, { ...b }, a, "before"), original);
  const nested = keyboardShelf(original, b, "ArrowRight");
  assert.deepEqual(nested, dropShelf(original, b, a, "inside"));
  assert.equal(shelfTree(nested).at(-1)?.path, "A / B / C");
  assert.equal(shelfTree(nested).at(-1)?.hidden, false);
  const promoted = keyboardShelf(
    nested,
    nested.find((s) => s.id === "b")!,
    "ArrowLeft",
  );
  assert.equal(shelfTree(promoted).at(-1)?.path, "B / C");
  assert.equal(shelfTree(promoted).at(-1)?.s.favorite, true);
  assert.equal(keyboardShelf(original, a, "ArrowUp"), original);
});

test("folder links use opaque IDs, preserve circle and reject broken or cyclic local paths", async () => {
  const { folderPath, folderUrl } = await import("./LibraryFolder");
  const a = { id: "root", label: "Oficina", links: [] };
  const b = {
    id: "leaf",
    label: "Plano confidencial",
    links: [],
    parentId: "root",
  };
  const book = { id: "home", label: "Grupo", sections: [b, a] };
  assert.deepEqual(folderPath(book, b.id), [a, b]);
  assert.deepEqual(folderPath({ ...book, sections: [b] }, "leaf"), []);
  assert.deepEqual(
    folderPath({ ...book, sections: [b, { ...a, parentId: "leaf" }] }, "leaf"),
    [],
  );
  assert.deepEqual(folderPath(book, "unknown"), []);
  assert.equal(
    folderUrl("circle", b.id),
    "/knowledge?circle=circle&section=leaf",
  );
  assert.equal(
    folderUrl(null, b.id, {
      kind: "page",
      id: "note",
    } as import("./model").Room),
    "/knowledge/note?section=leaf",
  );
  assert.equal(folderUrl(null), "/knowledge");
});
