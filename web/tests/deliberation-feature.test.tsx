import test from "node:test";
import assert from "node:assert/strict";
import React, { act } from "react";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const dom = new JSDOM("<main></main>", { url: "http://localhost" });
Object.defineProperty(dom.window, "matchMedia", {
  value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
});
for (const name of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "Node",
  "Event",
  "KeyboardEvent",
])
  Object.defineProperty(globalThis, name, {
    value: name === "window" ? dom.window : (dom.window as any)[name],
    configurable: true,
  });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });

const { createRoot } = await import("react-dom/client");
const vite = await createServer({
  root: new URL("../", import.meta.url).pathname,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  appType: "custom",
});
const { feature } = await vite.ssrLoadModule("/src/features/deliberation/index.tsx");
const { LocalizationProvider } = await vite.ssrLoadModule("/src/localization/index.tsx");

test.after(async () => {
  await vite.close();
  dom.window.close();
});

const options = [
  { key: "o1", label: "Parece bom", description: "O rumo está certo.", requireReason: false },
  { key: "o2", label: "Pode melhorar", description: "", requireReason: true },
  { key: "o3", label: "Precisa repensar", description: "", requireReason: false },
];
const detail = {
  deliberation: {
    id: "d1",
    title: "Protocolo de verão",
    description: "Rascunho em discussão",
    createdBy: "m1",
    createdByName: "Ana",
    managedBy: "m1",
    publishedAt: "2026-12-18T12:00:00.000Z",
    archivedAt: null,
    createdAt: "2026-12-18T12:00:00.000Z",
    updatedAt: "2026-12-18T12:00:00.000Z",
    version: 2,
  },
  rounds: [
    {
      id: "r1",
      deliberationId: "d1",
      ordinal: 1,
      method: "POSITION",
      format: "direction",
      isEligible: true,
      eligibleCount: 2,
      submittedCount: 0,
      eligible: [],
      config: { reason: "OPTIONAL" },
      options,
      state: "OPEN",
      createdBy: "m1",
      openedAt: "2026-12-18T12:00:00.000Z",
      closesAt: null,
      closedAt: null,
      createdAt: "2026-12-18T12:00:00.000Z",
      updatedAt: "2026-12-18T12:00:00.000Z",
      version: 3,
      expired: false,
      effectiveClosed: false,
      voterCount: 2,
      myBallot: null,
      result: null,
      outcome: null,
    },
  ],
  canManage: true,
};

function context(path: string, navigate: (path: string) => void, calls: any[]) {
  const api = async (url: string, options: any = {}) => {
    calls.push({ url, ...options });
    if (url.includes("/deliberations?") && !options.method)
      return {
        data: {
          deliberations: [
            {
              ...detail.deliberation,
              rounds: [
                {
                  id: "r1",
                  ordinal: 1,
                  method: "POSITION",
                  state: "OPEN",
                  effectiveClosed: false,
                  openedAt: null,
                  closesAt: null,
                  closedAt: null,
                },
              ],
            },
          ],
        },
      };
    if (url.endsWith("/deliberations/d1") && !options.method) return { data: detail };
    if (url.endsWith("/audience-preview")) return { data: { eligibleCount: 1, members: [{id:"m1",name:"Ana"}] } };
    if (url.includes("/comments")) return { data: { items: [], page: { hasMore:false } } };
    if (url.endsWith("/ballot")) return { data: { roundId: "r1", response: options.body.response, version: 1 } };
    throw new Error("unexpected API call: " + url);
  };
  return {
    organizationId: "org1",
    session: { account: { id: "acc1" } },
    bootstrap: {
      membership: { id: "m1", orgRole: "OWNER" },
      organization: { id: "org1", name: "Organização" },
    },
    structure: {nodes:[]},
    members: [{ id: "m1", displayName: "Ana" }],
    path,
    hash: "",
    navigate,
    api,
    refresh() {},
    notify() {},
    accountPreferences: { locale: "pt-BR" },
  } as any;
}

test("deliberation feature lists, opens creation and submits a vote", async () => {
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  const navigated: string[] = [];
  const calls: any[] = [];
  try {
    const c = context("/deliberations", (path) => navigated.push(path), calls);
    const Feature = feature.Component as any;
    await act(async () => {
      root.render(
        <LocalizationProvider accountId={null} preferences={{ locale: "pt-BR" } as any}>
          <Feature context={c} />
        </LocalizationProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.match(target.textContent ?? "", /Protocolo de verão/);
    assert.equal(target.querySelectorAll(".delib-format-tile").length,9);
    const createButton = Array.from(target.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Nova deliberação"),
    );
    assert.ok(createButton);
    await act(async () => createButton!.click());
    assert.deepEqual(navigated, ["/deliberations/new"]);

    const composer = context("/deliberations/new?format=direction", (path) => navigated.push(path), calls);
    await act(async () => root.render(
      <LocalizationProvider accountId={null} preferences={{ locale: "pt-BR" } as any}><Feature context={composer}/></LocalizationProvider>,
    ));
    assert.match(target.textContent ?? "",/Ver quem vai poder votar \(1\)/);
    assert.match(target.textContent ?? "",/Prévia sem registro de voto/);

    const dc = context("/deliberations/d1", (path) => navigated.push(path), calls);
    await act(async () => {
      root.render(
        <LocalizationProvider accountId={null} preferences={{ locale: "pt-BR" } as any}>
          <Feature context={dc} />
        </LocalizationProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const option = Array.from(target.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Parece bom"),
    );
    assert.ok(option, "option button rendered");
    await act(async () => option!.click());
    const submit = Array.from(target.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Registrar voto"),
    );
    assert.ok(submit, "vote submit rendered");
    await act(async () => submit!.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const ballotCall = calls.find((call) => call.url.endsWith("/ballot"));
    assert.ok(ballotCall, "ballot endpoint called");
    assert.equal(ballotCall.method, "PUT");
    assert.deepEqual(ballotCall.body.response, { option: "o1" });
  } finally {
    await act(async () => root.unmount());
  }
});
