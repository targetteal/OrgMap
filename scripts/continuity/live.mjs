import { checkReturn } from "./return.mjs";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";

// Directed Euler tour covers every pair. A seed changes the order without
// changing coverage. Only passive module navigation is explored.
export function tour(size, start, seed) {
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const edges = Array.from({ length: size }, (_, i) => {
    const row = Array.from({ length: size }, (_, j) => j).filter(
      (j) => j !== i,
    );
    for (let k = row.length - 1; k > 0; k--) {
      const m = Math.floor(random() * (k + 1));
      [row[k], row[m]] = [row[m], row[k]];
    }
    return row;
  });
  const stack = [start],
    path = [];
  while (stack.length) {
    const row = edges[stack.at(-1)];
    if (row.length) stack.push(row.pop());
    else path.push(stack.pop());
  }
  return path.reverse().slice(1);
}
const destinations = [
  "Papéis e Círculos",
  "Histórico da organização",
  "Propostas",
  "Restrições",
  "Tensões",
  "Canais",
  "Base de conhecimento",
  "Quadros",
  "Projetos",
  "Reuniões",
  "Membros",
  "Publicações",
  "Configurações",
];
const expected = [
  "structure",
  "structure/history",
  "structure/proposals",
  "structure/working-agreements",
  "structure/tensions",
  "channels",
  "knowledge",
  "boards",
  "projects",
  "meetings",
  "members",
  "publications",
  "administration",
];
const frameSelector = "iframe[title^=Conversas]";
export async function exercise(
  page,
  { seed = 17, rounds = 1, dir = "test-results/continuity" } = {},
) {
  assert.ok(
    ["localhost", "127.0.0.1", "qa.orgmap.localhost"].includes(
      new URL(page.url()).hostname,
    ),
  );
  assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 50);
  await mkdir(dir, { recursive: true });
  const report = {
    seed,
    rounds,
    steps: [],
    issues: [],
    heaps: [],
    screens: [],
    errors: 0,
  };
  const nav = (i) =>
    page.locator('.nav-item[title="' + destinations[i] + '"]').first();
  const frame = page.locator(frameSelector);
  const editor = page
    .frameLocator(frameSelector)
    .locator("[contenteditable=true]:visible")
    .first();
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    const { documents, nodes, jsEventListeners } = await cdp.send(
      "Memory.getDOMCounters",
    );
    report.heaps.push({ usedSize, documents, nodes, jsEventListeners });
  };
  const snap = async (key) => {
    await page.screenshot({ path: dir + "/" + key + ".jpg", quality: 75 });
    report.screens.push(key);
  };
  page.on("pageerror", () => report.errors++);
  let docs = 0,
    me = 0,
    login = 0;
  page.on("request", (request) => {
    if (request.resourceType() === "document") docs++;
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/me") me++;
    if (path.endsWith("/orgmap-oidc")) login++;
  });
  page.setDefaultTimeout(9000);
  const waitForChat = async () => {
    await editor.waitFor({ timeout: 20000 });
    await page
      .locator(".fluxer-boot-overlay,.conversation-privacy")
      .first()
      .waitFor({ state: "hidden" });
  };
  try {
    await checkReturn(page, nav, waitForChat, snap);
    await waitForChat();
    await page.waitForTimeout(300);
    const original = await frame.elementHandle();
    assert.equal(
      (await editor.innerText()).trim(),
      "",
      "Use an isolated empty QA draft",
    );
    const draft = "QA • " + seed;
    await editor.fill(draft);
    for (const i of [6, 7, 9, 0]) {
      await nav(i).click();
      await page.waitForTimeout(650);
      me = 0;
      docs = 0;
      login = 0;
      await nav(5).click();
      await waitForChat();
      await page.waitForTimeout(260);
      assert.ok(
        await original.evaluate((el) => el.isConnected),
        "The authenticated conversation was discarded",
      );
      assert.equal((await editor.innerText()).trim(), draft);
      assert.equal(login, 0, "unexpected login");
      assert.ok(me <= 1, "duplicate session check");
    }
    await editor.fill("");
    for (const width of [768, 800, 839, 840, 900, 1023, 1024, 390]) {
      await page.setViewportSize({ width, height: 840 });
      await page.waitForTimeout(420);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        0,
      );
      if (width >= 768)
        assert.ok(
          (await frame.evaluate((el) => el.offsetWidth)) >= 768,
          "nested phone layout",
        );
      if (width >= 768 && width < 1024) {
        const button =
          width < 840
            ? page.locator(".topbar .mobile-toggle")
            : page.locator(".mare-sidebar-head button").last();
        await button.tap();
        await page.locator("aside.mare-sidebar.open").waitFor();
        assert.ok((await frame.evaluate((el) => el.offsetWidth)) >= 768);
        await page.keyboard.press("Escape");
        await page
          .locator("aside.mare-sidebar.open")
          .waitFor({ state: "detached" });
        assert.ok(await button.evaluate((el) => el === document.activeElement));
      }
      await snap("width-" + width);
    }
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.waitForTimeout(500);
    await nav(6).click();
    await page.waitForTimeout(700);
    const exposed = await page
      .locator(".mare-sidebar .nav-item[title]")
      .evaluateAll((es) => es.map((el) => el.title));
    report.unmapped = exposed.filter(
      (label) => !destinations.includes(label),
    ).length;
    assert.ok(
      destinations.every((label) => exposed.includes(label)),
      "QA workspace lacks required destinations",
    );
    await page.evaluate(() => {
      const s = (window.__qaFrames = {
        active: true,
        blank: 0,
        max: 0,
        over: 0,
      });
      const tick = (now) => {
        if (!s.active) return;
        const main = document.querySelector("main");
        const placeholder = document.querySelector(
          "dialog.workspace-access[open] .continuity-surface, .co-opening .continuity-surface, .channel-loading, .mare-loading, .fluxer-boot-overlay, .conversation-privacy .continuity-surface",
        );
        const visible = (e) =>
          e &&
          e.getClientRects().length &&
          getComputedStyle(e).visibility !== "hidden";
        const empty =
          !visible(placeholder) &&
          !main?.innerText.trim() &&
          ![
            ...document.querySelectorAll(
              "main canvas, main svg, main img, main iframe",
            ),
          ].some(visible);
        if (empty) {
          s.blank ||= now;
          s.max = Math.max(s.max, now - s.blank);
        } else s.blank = 0;
        s.over = Math.max(
          s.over,
          document.documentElement.scrollWidth - innerWidth,
        );
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await heap();
    let from = 6;
    for (let round = 0; round < rounds; round++) {
      for (const to of tour(destinations.length, 6, seed + round)) {
        await page.evaluate(() =>
          Object.assign(window.__qaFrames, { blank: 0, max: 0, over: 0 }),
        );
        docs = me = login = 0;
        const t = performance.now();
        await nav(to).click();
        await page.waitForTimeout(to === 5 ? 1050 : 300);
        const state = await page.evaluate(() => ({
          max: Math.round(window.__qaFrames.max),
          over: window.__qaFrames.over,
          path: location.pathname,
          loading: !!document.querySelector(
            ".co-opening,.fluxer-boot-overlay,.loading-screen",
          ),
        }));
        const reached =
          state.path === "/" + expected[to] ||
          state.path.startsWith("/" + expected[to] + "/");
        const step = {
          from,
          to,
          reached,
          ms: Math.round(performance.now() - t),
          blankMs: state.max,
          overflow: state.over,
          loading: state.loading,
          docs,
          me,
          login,
        };
        report.steps.push(step);
        if (!reached || state.max >= 100 || state.over > 1) {
          report.issues.push(report.steps.length);
          if (report.issues.length <= 6)
            await snap("step-" + report.steps.length);
        }
        from = to;
      }
      await heap();
    }
    assert.equal(
      report.errors + report.issues.length + report.unmapped,
      0,
      "Check the local report and add coverage for new modules",
    );
  } catch (error) {
    await snap("failure").catch(() => {});
    throw error;
  } finally {
    await page
      .evaluate(() => {
        if (window.__qaFrames) window.__qaFrames.active = false;
      })
      .catch(() => {});
    await writeFile(dir + "/report.json", JSON.stringify(report, null, 2));
    await cdp.detach().catch(() => {});
  }
}
