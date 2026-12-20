import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { exercise, tour } from "./live.mjs";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const live = process.argv.includes("--live");
const dir = resolve("test-results/continuity");
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.QA_BROWSER || undefined,
});
let server;
try {
  const page = await browser.newPage({
    locale: "en-US",
    hasTouch: true,
    viewport: { width: 1440, height: 960 },
  });
  if (live) {
    const target = new URL(process.env.ORG_QA_URL);
    assert.ok(
      ["localhost", "127.0.0.1", "qa.orgmap.localhost"].includes(
        target.hostname,
      ),
    );
    assert.equal(process.env.ORG_QA_FIXTURE, "synthetic");
    assert.ok(process.env.ORG_QA_EMAIL && process.env.ORG_QA_PASSWORD);
    await page.goto(target.origin + "/knowledge");
    assert.equal(new URL(page.url()).origin, target.origin);
    await page
      .locator("input[type=email]")
      .first()
      .fill(process.env.ORG_QA_EMAIL);
    await page
      .locator("input[type=password]")
      .first()
      .fill(process.env.ORG_QA_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const next = page.getByRole("button", { name: "Continuar" }).first();
    await next.click({ timeout: 2500 }).catch(() => {});
    await exercise(page, {
      dir,
      seed: Number(process.env.QA_SEED || 17),
      rounds: Number(process.env.QA_ROUNDS || 1),
    });
  } else {
    for (let seed = 0; seed < 100; seed++) {
      let i = 6;
      const seen = new Set();
      for (const j of tour(13, i, seed)) {
        assert.notEqual(i, j);
        seen.add(i + "-" + j);
        i = j;
      }
      assert.equal(i, 6);
      assert.equal(seen.size, 156);
    }
    // Exercise the actual CSS and privacy components without a production
    // session, tenant, database, auth exemption or external service.
    server = await createServer({
      root: resolve("web"),
      configFile: false,
      optimizeDeps: { include: ["react", "react-dom/client", "lucide-react"] },
      server: { host: "127.0.0.1", port: 0, hmr: false },
      plugins: [
        {
          name: "continuity-fixture",
          resolveId(id) {
            if (id === "/qa-fixture.js") return resolve("web/qa-fixture.js");
          },
          load(id) {
            if (id === resolve("web/qa-fixture.js"))
              return `         import React from 'react';
         import {createRoot} from 'react-dom/client';
         import '/src/styles.css';import '/src/workspace-brand.css';import '/src/workspace-navigation.css';
         import '/src/workspace-access.css';import '/src/mare-foundation.css';
         import {WorkspacePrivacy} from '/src/WorkspacePrivacy.tsx';
         import {navigationLayout} from '/src/use-mobile-navigation.ts';
         import {observeUx} from '/src/ux-metrics.ts';
         window.sent=[];
         const el=React.createElement, root=createRoot(document.querySelector('#root'));
         function render(){
           const layout=navigationLayout(innerWidth,true);
           root.render(el(React.Fragment,null,
             el('dialog',{className:'workspace-access',style:{'--return-bar':'58px','--return-rail':'72px'}},el(WorkspacePrivacy)),
             el('div',{className:'app-shell workspace-branded channel-'+layout},
               el('aside',{className:'sidebar mare-sidebar'},'QA'),
               el('div',{className:'workspace'},el('main',null,'private-test-label')))))
         }
         window.addEventListener('resize',render);render();
         window.stopTest=observeUx(data=>window.sent.push(data));
`;
          },
          configureServer(s) {
            s.middlewares.use("/continuity.html", (_req, res) => {
              res.setHeader("content-type", "text/html");
              res.end(`<!doctype html><html><body><div id="root"></div><script type="module" src="/qa-fixture.js">
         </script></body></html>`);
            });
          },
        },
      ],
    });
    await server.listen();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls.local[0] + "continuity.html");
    await page
      .locator("main")
      .waitFor({ timeout: 10000 })
      .catch((error) => {
        throw Error(errors.join(", ") || error.message);
      });
    for (const width of [
      320, 390, 767, 768, 800, 839, 840, 900, 1023, 1024, 1440,
    ]) {
      await page.setViewportSize({ width, height: 850 });
      const n =
        width < 768
          ? "phone"
          : width < 840
            ? "drawer"
            : width < 1024
              ? "rail"
              : "desktop";
      await page.locator(".channel-" + n).waitFor();
      if (width >= 768)
        assert.ok(
          (await page.locator(".workspace").evaluate((e) => e.offsetWidth)) >=
            768,
          "narrow workspace " + width,
        );
      await page.locator("dialog").evaluate((el) => el.showModal());
      assert.equal(await page.locator("main").isVisible(), false);
      assert.ok(
        (await page.locator(".continuity-surface:visible i:visible").count()) >
          2,
      );
      await page.screenshot({ path: dir + "/cover-" + width + ".png" });
      await page.locator("dialog").evaluate((el) => el.close());
      await page.locator("main").waitFor();
    }
    const batches = await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        value: true,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      window.stopTest();
      delete document.hidden;
      return window.sent;
    });
    assert.ok(batches.length > 0 && batches[0][0].some((n) => n > 0));
    assert.ok(!JSON.stringify(batches).includes("private-test-label"));
    assert.deepEqual(errors, []);
    console.log("11 widths, privacy boundary and 100 exploratory seeds passed");
  }
} finally {
  await browser.close();
  await server?.close();
}
