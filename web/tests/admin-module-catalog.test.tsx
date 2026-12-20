import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React, { act } from "react";
import type { FeatureContext } from "../src/feature-contract";

const dom = new JSDOM("<main></main>", { url: "http://catalog.localhost", pretendToBeVisual: true });
for (const key of ["window", "document", "navigator", "Event"] as const) {
  Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });

const { createRoot } = await import("react-dom/client");
const vite = await createServer({
  root: new URL("../", import.meta.url).pathname,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  appType: "custom",
});
const { CollaborationPluginSettings } = await vite.ssrLoadModule("/src/features/collaboration/Settings.tsx");
const { LocalizationProvider } = await vite.ssrLoadModule("/src/localization/index.tsx");

test.after(async () => {
  await vite.close();
  dom.window.close();
});

test("the catalog shows inactive plugins and allows activation only by the owner", async () => {
  const root = createRoot(document.querySelector("main")!);
  const commands: unknown[] = [];
  let active: string[] = [];
  function render(orgRole: "OWNER" | "MEMBER") {
    const context = {
      organizationId: "organization",
      session: { account: { id: orgRole } },
      bootstrap: { membership: { id: orgRole, orgRole } },
      api: async (_path: string, options: { method?: string; body?: unknown }) => {
        if (options.method === "POST") {
          commands.push(options.body);
          active = ["chat"];
        }
        return { data: { enabled: active } };
      },
    } as unknown as FeatureContext;
    return <LocalizationProvider preferences={{ locale: "pt-BR" }}>
      <CollaborationPluginSettings context={context} busy={false}>{() => null}</CollaborationPluginSettings>
    </LocalizationProvider>;
  }

  try {
    await act(async () => root.render(render("OWNER")));
    assert.equal(document.querySelectorAll('.admin-tool-card[data-active="false"]').length, 3);
    assert.match(document.body.textContent!, /Verificar serviços/);
    const enable = document.querySelector<HTMLButtonElement>('[aria-label="Ativar Canais"]');
    assert.ok(enable);
    await act(async () => enable.click());
    assert.deepEqual(commands, [{ plugin: "chat", active: true }]);
    assert.equal(document.querySelectorAll('.admin-tool-card[data-active="true"]').length, 1);
    await act(async () => root.render(render("MEMBER")));
    assert.doesNotMatch(document.body.textContent!, /Verificar serviços/);
    assert.ok(document.querySelector('[aria-label="Abrir Canais"]'));
    assert.equal(document.querySelectorAll('[aria-label^="Ativar "], [aria-label^="Desativar "]').length, 0);
  } finally {
    await act(async () => root.unmount());
  }
});
