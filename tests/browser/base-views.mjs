import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Vite serves the real editor with an in-memory document, without an account or writes.
const url = new URL(
  process.env.ORGMAP_BASE_URL ?? "http://base-2.orgmap.localhost:5244",
);
assert(
  ["base-2.orgmap.localhost", "localhost", "127.0.0.1"].includes(url.hostname),
);
const output = resolve(
  process.env.ORGMAP_BROWSER_OUTPUT ?? ".orgmap/qa/base-views",
);
await mkdir(output, { recursive: true });
const { chromium } = await import(
  process.env.ORGMAP_BROWSER_PLAYWRIGHT
    ? pathToFileURL(resolve(process.env.ORGMAP_BROWSER_PLAYWRIGHT)).href
    : "playwright"
);
const b = await chromium.launch({
  executablePath: process.env.ORGMAP_BROWSER_EXECUTABLE,
});
const errors = [];
try {
  const p = await b.newPage({
    viewport: { width: 960, height: 850 },
    locale: "pt-BR",
  });
  await p.clock.setFixedTime(new Date("2026-12-23T15:00:00Z"));
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/base-visual-qa.html*", async (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<html lang="pt-BR"><body><div id="root"></div><script type="module">await import("/tests/fixtures/base-views.jsx")</script></body></html>',
    }),
  );
  async function mount(search = "") {
    await p.goto(new URL("/base-visual-qa.html" + search, url).href);
    let c = p.locator(".collab-collection").first();
    await c.waitFor({ timeout: 20000 });

    await p.addStyleTag({
      content:
        ".co-shell .collab-page {width:100%!important;max-width:none!important;padding:0 12px!important;margin:0!important}.co-shell .collab-page-content{padding:0!important;max-width:none!important}body,#root{overflow:visible!important;height:auto!important}",
    });
    return c;
  }
  const c = await mount();
  for (const width of [850, 390]) {
    await p.setViewportSize({ width, height: 1000 });
    for (const [i, name] of [
      "Tabela",
      "Kanban",
      "Galeria",
      "Lista",
      "Calendário",
      "Timeline",
      "Gráfico",
      "Mapa",
      "Formulário",
    ].entries()) {
      await c.locator('[aria-label="Escolher visualização"]').click();
      await c
        .locator(".cv-layout-options button")
        .filter({ hasText: name })
        .click();
      await p.mouse.move(2, 2);
      await p.evaluate(() => document.fonts.ready);
      await c.screenshot({
        path: output + "/" + width + "-" + i + ".png",
        animations: "disabled",
        timeout: 4500,
      });
      if (i === 5)
        await c.locator(".cv-timeline").evaluate((grid) => {
          const name = grid.querySelector(".ct-track-name"),
            area = grid.parentElement;
          const start = area.scrollLeft,
            left = name.getBoundingClientRect().left;
          area.scrollLeft = start > 0 ? 0 : 100;
          if (
            area.scrollLeft === start ||
            Math.abs(name.getBoundingClientRect().left - left) > 1
          )
            throw new Error("Nome deslocado na timeline");
          area.scrollLeft = start;
        });
      if (i === 5) {
        const area = c.locator(".cv-overflow");
        await c.locator(".ct-overview button").first().click();
        assert.equal(await area.evaluate((el) => el.scrollLeft), 0);
        await c.locator(".ct-overview button").last().click();
        assert(await area.evaluate((el) => el.scrollLeft > 0));
        await c.locator(".cv-month .cl-choice > button").click();
        await c
          .locator(".cl-choices:popover-open button")
          .filter({ hasText: "Semana" })
          .click();
        assert.equal(await c.locator(".ct-column").count(), 7);
        assert(
          await area.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        );
        await c.locator(".cv-month .cl-choice > button").click();
        await c
          .locator(".cl-choices:popover-open button")
          .filter({ hasText: "Mês" })
          .click();
      }
      if (i === 2) assert.equal(await c.locator(".cg-card").count(), 5);
      if (i === 2)
        await c.locator(".cg-card").evaluateAll((cards) =>
          cards.forEach((card) => {
            const rect = (s) => card.querySelector(s).getBoundingClientRect();
            if (rect(".cg-caption").bottom > rect(".cg-meta").top + 1)
              throw new Error("gallery overlap");
          }),
        );
      if (i === 7) {
        await c.locator('[aria-label="Centralizar mapa"]').click();
        await c.locator('[aria-label="Enquadrar locais"]').click();
        await c.locator(".cm-index button").first().hover();
        assert.equal(
          await c.locator(".cm-pin[data-highlight=true]").count(),
          1,
        );
        await c.locator(".cm-pin[aria-pressed=false]").click();
        if ((await c.locator(".cm-index button").count()) !== 2)
          throw new Error("cluster");
        await c.locator(".cm-selection button").click();
        if ((await c.locator(".cm-index button").count()) !== 5)
          throw new Error("reset");
      }
      if (i === 6)
        for (const j of [1, 2, 3, 4, 0]) {
          await c.locator(".cv-chart-modes button").nth(j).click();
          await c.screenshot({
            path: output + "/" + width + "-chart" + j + ".png",
          });
        }
      assert(
        await c.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        name + " excede o espaço a " + width + "px",
      );
      console.log(width, name);
    }
  }
  for (const width of [390, 850]) {
    const c = await mount("?properties");
    await p.setViewportSize({ width, height: 680 });
    async function layout(name) {
      await c
        .locator('[aria-label="Escolher visualização"]')
        .scrollIntoViewIfNeeded();
      await p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      );
      await c.locator('[aria-label="Escolher visualização"]').click();
      await c
        .locator(".cv-layout-options button")
        .filter({ hasText: name })
        .click();
    }
    async function inspect(el, origin) {
      const btns = el.locator("button[aria-haspopup]:visible");
      const count = await btns.count();
      assert.equal(count, origin === "table" ? 8 : 20);
      console.log(width, origin, count);
      for (let i = 0; i < count; i++) {
        const btn = btns.nth(i),
          label = await btn.getAttribute("aria-label");

        await btn.evaluate((b) =>
          b.scrollIntoView({ inline: "center", block: "nearest" }),
        );
        await btn.click({ timeout: 1700 });
        const popup = p.locator(":popover-open").last();
        await popup.waitFor({ timeout: 800 });
        await p.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            ),
        );
        const issue = await popup.evaluate((el) => {
          const b = el.getBoundingClientRect();
          return b.left < 0 ||
            b.right > innerWidth + 1 ||
            b.top < 0 ||
            b.bottom > innerHeight + 1 ||
            el.scrollWidth > el.clientWidth + 2
            ? [
                el.className,
                b.left,
                b.right,
                b.top,
                b.bottom,
                el.scrollWidth,
                el.clientWidth,
              ]
            : null;
        });
        assert.equal(issue, null, JSON.stringify({ origin, label, issue }));
        if (width === 390 && origin === "gallery" && [5, 7, 13, 18].includes(i))
          await popup.screenshot({ path: output + "/property-" + i + ".png" });

        await p.keyboard.press("Escape");
      }
    }
    await inspect(c.locator("tbody tr").first(), "table");
    await layout("Kanban");
    const lane = c.locator(".collab-collection-board article").first();
    await lane.locator(".cb-edit summary").click();
    await inspect(lane, "board");
    await layout("Galeria");
    const card = c.locator(".cg-card").first();
    await card.locator("summary").click();
    await inspect(card, "gallery");
    await card.locator(".cg-open").click();
    const panel = p.locator(".ci-record-panel").first();
    await panel.waitFor();
    await inspect(panel.locator(".ci-fields"), "side");
    await panel.screenshot({ path: output + "/side" + width + ".png" });
    await p.keyboard.press("Escape");
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
