import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";
import React, { act, createElement } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { Room } from "./model";
import {
  searchRecords,
  recordSearchBatchSize,
  type RecordSearchHit,
} from "./RecordSearch";

const hit = (id: string, path = "collection.row"): RecordSearchHit => ({
  id,
  path,
  name: "Acordo",
  collection: "Práticas",
  excerpt: "pauta do encontro",
});
function transport(
  reply: (body: { pages: string[]; cursor?: string }) => unknown,
) {
  return {
    organizationId: "test",
    session: {},
    bootstrap: { membership: { id: "member", orgRole: "OWNER" } },
    structure: { nodes: [] },
    api: async (
      path: string,
      options: { body: { pages: string[]; cursor?: string; query: string } },
    ) => {
      assert.equal(path, "/organizations/test/collaboration/record-search");
      assert.equal(options.body.query, "pauta");
      return { data: await reply(options.body) };
    },
  } as unknown as FeatureContext;
}
test("record search batches roots, drains cursors, excludes foreign roots and preserves sibling paths", async () => {
  const ids = Array.from({ length: recordSearchBatchSize + 1 }, (_, n) =>
    String(n),
  );
  const requests: { pages: string[]; cursor?: string }[] = [];
  const c = transport((body) => {
    requests.push(body);
    return body.cursor
      ? { items: [hit(body.pages[0], "collection.other")] }
      : {
          items: [...body.pages.map((id) => hit(id)), hit("foreign")],
          ...(body.pages.length > 1 ? { cursor: "next" } : {}),
        };
  });
  const result = await searchRecords(
    c,
    [...ids, ...ids],
    "pauta",
    new AbortController().signal,
  );
  assert.equal(result.size, ids.length + 1);
  assert.deepEqual(
    requests.map((r) => r.pages.length),
    [24, 24, 1],
  );
  assert.equal(requests[1].cursor, "next");
  assert.equal(requests[2].cursor, undefined);
  assert.ok([...result.values()].every((r) => r.id !== "foreign"));
});
test("record search detects a repeated cursor and discards all partial results after cancellation", async () => {
  await assert.rejects(
    searchRecords(
      transport(() => ({ items: [], cursor: "loop" })),
      ["one"],
      "pauta",
      new AbortController().signal,
    ),
    /sem progresso/,
  );
  const controller = new AbortController();
  let calls = 0;
  const result = await searchRecords(
    transport(() => {
      calls++;
      if (calls === 2) controller.abort();
      return { items: [hit("one")], cursor: "next" };
    }),
    ["one"],
    "pauta",
    controller.signal,
  );
  assert.equal(calls, 2);
  assert.equal(result.size, 0);
});

const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "KeyboardEvent",
] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});
registerHooks({
  load(url, options, next) {
    return url.endsWith(".css")
      ? { format: "module", source: "export {};", shortCircuit: true }
      : next(url, options);
  },
});
const { createRoot } = await import("react-dom/client");
const { LibrarySearch, useLibrarySearch } = await import("./LibrarySearch");
const { LibraryPreview } = await import("./LibraryPreview");
const { PreviewWatch } = await import("./PreviewWatch");
dom.window.matchMedia = () =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });

test("library retains title-only and page-body search without requiring record hits", async () => {
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  let calls = 0;
  const context = transport(() => ({ items: [] }));
  context.api = (async (path: string) => {
    calls++;
    return {
      data: path.endsWith("page-search")
        ? { items: [{ id: "body", excerpt: "pauta no corpo" }], deferred: [] }
        : { items: [] },
    };
  }) as FeatureContext["api"];
  const pages: Room[] = [
    { id: "title", kind: "page", title: "Pauta" },
    { id: "body", kind: "page", title: "Encontros" },
  ];
  const chosen: unknown[][] = [];
  function Harness({ query }: { query: string }) {
    const search = useLibrarySearch(context, pages, query);
    return createElement(LibrarySearch, {
      search,
      change() {},
      choose: (...args: unknown[]) => {
        chosen.push(args);
      },
    });
  }
  try {
    await act(async () => root.render(createElement(Harness, { query: "p" })));
    await settle();
    assert.equal(calls, 0);
    assert.equal(container.querySelectorAll('[role="option"]').length, 1);
    await act(async () =>
      root.render(createElement(Harness, { query: "pauta" })),
    );
    await settle();
    const options = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ];
    assert.equal(options.length, 2);
    await act(async () => options[0].click());
    await act(async () => options[1].click());
    assert.deepEqual(chosen, [
      [pages[0], false, undefined],
      [pages[1], true, undefined],
    ]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("library arrows distinguish sibling records, Enter opens exact path, and stale session/access hits disappear", async () => {
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const watch = new PreviewWatch();
  let blocked = false;
  let recordCalls = 0;
  const context = transport(() => {
    recordCalls++;
    if (blocked) throw new Error("forbidden");
    return { items: [hit("root", "a.b"), hit("root", "a.c")] };
  });
  const api = context.api;
  context.api = (async (path: string, options: unknown) =>
    path.endsWith("page-search")
      ? { data: { items: [], deferred: [] } }
      : api(path, options as never)) as typeof api;
  const pages: Room[] = [{ id: "root", kind: "page", title: "Biblioteca" }];
  const chosen: unknown[][] = [];
  function Harness({
    context: c,
    pages: p = pages,
  }: {
    context: FeatureContext;
    pages?: Room[];
  }) {
    const search = useLibrarySearch(c, p, "pauta", watch);
    const choose = (...args: unknown[]) => {
      chosen.push(args);
    };
    return createElement(
      React.Fragment,
      {},
      createElement(LibrarySearch, { search, change() {}, choose }),
      createElement(LibraryPreview, { context: c, search, choose }),
    );
  }
  const render = (c = context, p = pages) =>
    act(async () => {
      root.render(createElement(Harness, { context: c, pages: p }));
    });
  const press = (key: string) =>
    act(async () => {
      container.querySelector("input")!.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  const options = () => [
    ...container.querySelectorAll<HTMLElement>('[role="option"]'),
  ];
  try {
    await render();
    await settle();
    assert.equal(options().length, 2);
    assert.notEqual(options()[0].id, options()[1].id);
    assert.equal(options()[0].getAttribute("aria-selected"), "true");
    assert.match(
      container.querySelector(".ls-preview")!.textContent!,
      /Biblioteca.*Práticas.*Abrir registro.*Acordo.*pauta/,
    );
    await press("ArrowDown");
    assert.equal(options()[1].getAttribute("aria-selected"), "true");
    assert.equal(
      container.querySelector("input")!.getAttribute("aria-activedescendant"),
      options()[1].id,
    );
    await press("Enter");
    assert.deepEqual(chosen[0], [pages[0], true, "a.c"]);
    await press("ArrowUp");
    await press("Enter");
    assert.deepEqual(chosen[1], [pages[0], true, "a.b"]);
    await render({ ...context }, [...pages.map((p) => ({ ...p }))]);
    await settle();
    assert.equal(recordCalls, 1, "unchanged catalog does not repeat requests");
    await render({ ...context, session: {} as FeatureContext["session"] });
    assert.equal(
      options().length,
      0,
      "session change removes snippets immediately",
    );
    await settle();
    assert.equal(options().length, 2);
    blocked = true;
    await act(async () => {
      watch.invalidate(["root"]);
    });
    assert.equal(
      options().length,
      0,
      "invalidation removes old record snippets before request",
    );
    await settle();
    assert.equal(options().length, 0);
    assert.match(container.textContent!, /Conteúdo indisponível/);
    blocked = false;
    await render(context);
    await settle();
    assert.equal(options().length, 2);
    await render(context, []);
    assert.equal(options().length, 0, "revoked root is absent immediately");
  } finally {
    await act(async () => root.unmount());
  }
});
