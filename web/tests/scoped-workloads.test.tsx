import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><main></main>", {
  url: "http://qa.localhost/",
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLInputElement",
  "Node",
  "Event",
  "FormData",
]) {
  Object.defineProperty(globalThis, key, {
    value: (dom.window as any)[key],
    configurable: true,
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  value: true,
  configurable: true,
});
Object.defineProperty(dom.window, "matchMedia", {
  value: () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }),
});
const { createRoot } = await import("react-dom/client");
const vite = await createServer({
  root: new URL("../", import.meta.url).pathname,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  appType: "custom",
});
const { LocalizationProvider } = await vite.ssrLoadModule(
  "/src/localization/index.tsx",
);
const { NotificationDropdown } = await vite.ssrLoadModule(
  "/src/NotificationDropdown.tsx",
);
const { Collections } = await vite.ssrLoadModule(
  "/src/features/platform/index.tsx",
);
const { useNotificationFeed } = await vite.ssrLoadModule(
  "/src/features/platform/notification-feed.ts",
);
const host = document.querySelector("main")!;
test.after(async () => {
  await vite.close();
  dom.window.close();
});

function workspace(api: Function, path = "/platform/notifications") {
  return {
    path,
    organizationId: "studio",
    session: { account: { id: "viewer" } },
    bootstrap: {
      organization: {
        id: "studio",
        name: "Estúdio",
        version: 1,
        vocabulary: {},
      },
      membership: { id: "member", memberType: "MEMBER", orgRole: "OWNER" },
      authorizationRevision: 1,
      capabilities: {},
      modules: {},
    },
    structure: { nodes: [], memberships: [], occupancies: [] },
    members: [],
    accountPreferences: { locale: "pt-BR" },
    navigate() {},
    refresh() {},
    notify() {},
    api,
  };
}

test("one notification read for the menu, open page and a burst of focus events, with synchronized read state", async () => {
  const root = createRoot(host);
  let reads = 0,
    writes = 0;
  const c = workspace(async (path: string, options: { method?: string }) => {
    if (options.method === "POST") {
      writes++;
      return { data: {} };
    }
    assert.equal(path, "/organizations/studio/platform/notifications");
    reads++;
    return {
      data: {
        items: [
          {
            id: "n",
            event: "ProposalDecided",
            resourceType: "proposal",
            resourceId: "p",
            readAt: null,
          },
        ],
      },
    };
  });
  try {
    await act(async () =>
      root.render(
        <LocalizationProvider preferences={{ locale: "pt-BR" }}>
          <NotificationDropdown context={c} />
          <Collections context={c} />
        </LocalizationProvider>,
      ),
    );
    assert.equal(reads, 1);
    await act(async () => {
      for (let i = 0; i < 50; i++) window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.equal(reads, 2);
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".notification-bell")!.click(),
    );
    assert.equal(host.querySelectorAll(".is-unread").length, 2);
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".notification-read")!.click(),
    );
    assert.equal(writes, 1);
    assert.equal(host.querySelectorAll(".is-unread").length, 0);
  } finally {
    await act(async () => root.unmount());
  }
});

test("100 mount cycles release the poller, abort stale reads and isolate authorization revisions", async () => {
  const root = createRoot(host);
  const signals: AbortSignal[] = [];
  const intervals = new Set<number>();
  const set = window.setInterval,
    clear = window.clearInterval;
  window.setInterval = ((handler: TimerHandler, ms: number) => {
    const handle = set(handler, ms);
    if (ms === 30_000) intervals.add(handle);
    return handle;
  }) as typeof window.setInterval;
  window.clearInterval = (id?: number) => {
    if (id !== undefined) intervals.delete(id);
    clear(id);
  };
  let finish!: (r: unknown) => void;
  const c = workspace(
    async (_: string, { signal }: { signal: AbortSignal }) => {
      signals.push(signal);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  );
  function Consumer({ ctx }: { ctx: typeof c }) {
    const feed = useNotificationFeed(ctx);
    return <span>{feed.data?.items.length}</span>;
  }
  try {
    for (let i = 0; i < 100; i++) {
      await act(async () =>
        root.render(
          <>
            <Consumer ctx={c} />
            <Consumer ctx={c} />
          </>,
        ),
      );
      assert.equal(intervals.size, 1);
      await act(async () => root.render(null));
      assert.equal(intervals.size, 0);
      assert.ok(signals.at(-1)?.aborted);
    }
    window.dispatchEvent(new Event("focus"));
    assert.equal(signals.length, 100);
    await act(async () => root.render(<Consumer ctx={c} />));
    const stale = finish;
    const next = {
      ...c,
      bootstrap: { ...c.bootstrap, authorizationRevision: 2 },
    };
    await act(async () => root.render(<Consumer ctx={next} />));
    await act(async () => stale({ data: { items: [{ id: "private" }] } }));
    assert.equal(host.textContent, "");
    await act(async () =>
      finish({
        data: { items: Array.from({ length: 10000 }, (_, id) => ({ id })) },
      }),
    );
    assert.equal(host.textContent, "10000");
  } finally {
    await act(async () => root.unmount());
    window.setInterval = set;
    window.clearInterval = clear;
  }
});

for (const [module, route, resource] of [
  ["governance", "/structure/working-agreements", "documents"],
  ["administration", "/administration/fields", "fields"],
])
  test(module + " reads each page of " + resource + " once", async () => {
    const {
      feature: { Component },
    } = await vite.ssrLoadModule("/src/features/" + module + "/index.tsx");
    const root = createRoot(host),
      calls: string[] = [];
    const c = workspace(async (path: string) => {
      const url = new URL(path, "http://qa.localhost");
      const expected = url.pathname.endsWith("/" + resource);
      if (expected) calls.push(url.search);
      return {
        data: {
          items: [],
          page: {
            nextCursor:
              expected && module === "governance" && !url.search
                ? "second"
                : null,
          },
        },
      };
    }, route);
    try {
      await act(async () =>
        root.render(
          <LocalizationProvider preferences={{ locale: "pt-BR" }}>
            <Component context={c} />
          </LocalizationProvider>,
        ),
      );
      assert.deepEqual(
        calls,
        module === "governance" ? ["", "?cursor=second"] : [""],
      );
    } finally {
      await act(async () => root.unmount());
    }
  });

test("background refresh keeps rows on transport errors and removes them on permission loss", async () => {
  const root = createRoot(host);
  let failure = "";
  let reads = 0;
  const c = workspace(async () => {
    reads++;
    if (failure) throw { code: failure };
    return {
      data: { items: [{ id: "only", resourceTitle: "Exemplo restrito" }] },
    };
  });
  function Consumer() {
    const feed = useNotificationFeed(c);
    return <span>{feed.data?.items[0]?.resourceTitle}</span>;
  }
  try {
    await act(async () => root.render(<Consumer />));
    assert.equal(host.textContent, "Exemplo restrito");
    failure = "NETWORK_ERROR";
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    assert.equal(host.textContent, "Exemplo restrito");
    failure = "FORBIDDEN";
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    assert.equal(host.textContent, "");
    assert.equal(reads, 3);
  } finally {
    await act(async () => root.unmount());
  }
});
