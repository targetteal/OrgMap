// Read-only UI journeys for an isolated OrgMap QA fixture. See docs/benchmark-collaboration.md.
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";

const env = process.env;
const require = createRequire(import.meta.url);
const viewport = { width: 1440, height: 960 };
const hostFrame = 'iframe[title="Conversas da organização"]';
const timeout = 20000;
const metrics = [
  "firstClick",
  "reload",
  "returnBase",
  "returnBoard",
  "base",
  "freero",
];
let phase = "config";
function config(message) {
  console.error(message);
  process.exit(2);
}

function origin(value) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.origin !== value ||
    !/^(localhost|[a-z0-9.-]+\.localhost|127\.0\.0\.1|\[::1\])$/.test(
      url.hostname,
    )
  )
    config("Use uma origem local sem caminho nem credenciais.");
  return url.origin;
}

function summary(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return { n: 0 };
  return {
    n,
    p50: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1],
  };
}

// This runs separately in each document. Nothing is sent across origins.
// Record the first visible frame, not when Playwright happens to resume Node.
function observe({ app, chat, hostFrame }) {
  if (location.origin !== app && location.origin !== chat) return;
  const marks = (window.__orgmapBench = {
    start: performance.timeOrigin,
    editorFrames: [],
  });
  const topLevel = window === window.top;
  const visible = (selector) =>
    [...document.querySelectorAll(selector)].some((el) => {
      if (
        document.hidden ||
        el.closest("[hidden],[inert]") ||
        !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      )
        return false;
      const r = el.getBoundingClientRect();
      return (
        r.width > 0 &&
        r.height > 0 &&
        r.bottom > 0 &&
        r.right > 0 &&
        r.top < innerHeight &&
        r.left < innerWidth
      );
    });
  if (topLevel)
    document.addEventListener(
      "click",
      (event) => {
        if (event.target.closest?.('.nav-item[title="Canais"]')) {
          marks.start = performance.timeOrigin + performance.now();
          delete marks.chat;
        }
      },
      true,
    );
  function paint() {
    const now = performance.timeOrigin + performance.now();
    if (topLevel) {
      if (location.pathname.startsWith("/channels") && visible(hostFrame))
        marks.chat ??= now;
      else delete marks.chat;
      if (
        !marks.base &&
        location.pathname.startsWith("/knowledge/") &&
        visible(
          '.co-shell[data-plugin="pages"] .ProseMirror[contenteditable="true"]',
        )
      )
        marks.base = now;
      if (
        !marks.freero &&
        location.pathname.startsWith("/boards/") &&
        visible('iframe[title="Editor nativo do Freero"]') &&
        visible(
          '.bf-native button[aria-label="Buscar no diagrama"],.bf-native .bf-slot button[aria-label^="Abrir "]',
        )
      )
        marks.freero = now;
    } else if (
      location.origin === chat &&
      location.pathname.startsWith("/channels/")
    ) {
      // A retained editor may already have been ready before the most recent click.
      if (visible('[contenteditable="true"]')) {
        marks.editorFrames.push(now);
        if (marks.editorFrames.length > 300) marks.editorFrames.shift();
      } else marks.editorFrames.length = 0;
    }
    requestAnimationFrame(paint);
  }
  requestAnimationFrame(paint);
}

async function login(browser, app, email, password) {
  phase = "login";
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    await page.goto(app + "/knowledge", { waitUntil: "domcontentloaded" });
    if (new URL(page.url()).origin !== app) throw Error();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    const catalog = page.waitForResponse(
      (r) =>
        r.ok() &&
        new URL(r.url()).origin === app &&
        new URL(r.url()).pathname.endsWith("/collaboration"),
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await Promise.race([
      catalog,
      page
        .getByRole("button", { name: "Continuar" })
        .first()
        .click({ timeout: 3000 })
        .catch(() => {}),
    ]);
    const { data } = await (await catalog).json();
    phase = "fixture";
    function pick(kind, id) {
      const room = data.rooms.find(
        (r) => r.kind === kind && (!id || r.id === id),
      );
      if (!room) throw Error();
      return room.id;
    }
    return {
      storageState: await context.storageState(),
      pageId: pick("page", env.ORGMAP_QA_PAGE),
      boardId: pick("board", env.ORGMAP_QA_BOARD),
    };
  } finally {
    await context.close();
  }
}

async function measure(browser, fixture, app, chat, row) {
  const context = await browser.newContext({
    viewport,
    storageState: fixture.storageState,
  });
  try {
    await context.addInitScript(observe, { app, chat, hostFrame });
    const p = await context.newPage();
    p.setDefaultTimeout(timeout);
    let documents = 0;
    row.clientBoots = 0;
    row.ssoCompletions = 0;
    row.inlineResults = 0;
    p.on("response", (response) => {
      if (response.status() === 429) row.rateLimited = true;
      if (phase !== "firstClick" || !response.ok()) return;
      const url = new URL(response.url());
      if (url.origin !== chat) return;
      if (url.pathname === "/orgmap-runtime.js") row.clientBoots++;
      if (url.pathname.endsWith("/auth/sso/complete")) row.ssoCompletions++;
      if (url.pathname === "/orgmap-sso-result") row.inlineResults++;
    });
    p.on("request", (r) => {
      if (new URL(r.url()).origin !== chat) return;
      if (r.resourceType() === "document") documents++;
      if (phase === "base" || phase === "freero")
        row.chatRequestsDuringDirect++;
    });
    const nav = (label) =>
      p.locator('.nav-item[title="' + label + '"]').first();
    const visit = (path) =>
      p.goto(app + path, { waitUntil: "domcontentloaded" });
    const host = async (key) =>
      (
        await p.waitForFunction(
          (k) => {
            const m = window.__orgmapBench;
            return m?.[k] && { start: m.start, visible: m[k] };
          },
          key,
          { polling: "raf" },
        )
      ).jsonValue();
    async function conversation(key) {
      phase = key;
      if (key === "reload") await p.reload({ waitUntil: "domcontentloaded" });
      else await nav("Canais").click();
      // The login form can be visible before the identity check hides it.
      // Only count the interval during which the actual editor is visible.
      const editor = p
        .frameLocator(hostFrame)
        .locator('[contenteditable="true"]:visible')
        .first();
      await editor.waitFor();
      const mark = await host("chat");
      const frame = await (
        await p.locator(hostFrame).elementHandle()
      ).contentFrame();
      const stamp = await (
        await frame.waitForFunction(
          (t) => window.__orgmapBench?.editorFrames.find((value) => value >= t),
          mark.visible,
          { polling: "raf", timeout },
        )
      ).jsonValue();
      if (
        !(await p.evaluate(
          (t) => window.__orgmapBench.chat === t,
          mark.visible,
        ))
      )
        throw Error();
      row[key] = Math.round(stamp - mark.start);
      return frame;
    }
    phase = "landing";
    await visit("/knowledge");
    await p.locator('.co-shell[data-plugin="pages"]').waitFor();
    await conversation("firstClick");
    if (
      env.ORGMAP_QA_EXPECT_INLINE === "1" &&
      (row.clientBoots !== 1 ||
        row.ssoCompletions !== 1 ||
        row.inlineResults !== 1 ||
        (await p.locator("iframe[data-orgmap-inline]").count()))
    ) {
      phase = "inline-sso";
      throw Error();
    }
    let frame = await conversation("reload");
    for (const plugin of row.run % 2
      ? ["pages", "boards"]
      : ["boards", "pages"]) {
      phase = "leave-" + plugin;
      const before = documents;
      await nav(
        plugin === "pages" ? "Base de conhecimento" : "Quadros",
      ).click();
      await p.locator('.co-shell[data-plugin="' + plugin + '"]').waitFor();
      await p.locator(hostFrame).waitFor({ state: "hidden" });
      const next = await conversation(
        plugin === "pages" ? "returnBase" : "returnBoard",
      );
      if (next !== frame || documents !== before) row.reloadedReturns++;
      frame = next;
    }
    // Dispose the chat document before counting requests from direct entries.
    await p.goto("about:blank");
    for (const key of row.run % 2 ? ["base", "freero"] : ["freero", "base"]) {
      phase = key;
      const expected =
        key === "base"
          ? "/knowledge/" + fixture.pageId
          : "/boards/" + fixture.boardId;
      await visit(expected);
      const mark = await host(key);
      if (new URL(p.url()).pathname !== expected) throw Error();
      row[key] = Math.round(mark.visible - mark.start);
    }
  } finally {
    await context.close();
  }
}

async function main() {
  const app = origin(env.ORGMAP_QA_URL || "http://qa.orgmap.localhost:5299");
  const chat = origin(env.ORGMAP_QA_FLUXER || "http://localhost:21990");
  const runs = Number(env.ORGMAP_QA_RUNS || 30);
  const email = env.ORGMAP_QA_EMAIL,
    password = env.ORGMAP_QA_PASSWORD;
  if (
    !email ||
    !password ||
    app === chat ||
    !Number.isInteger(runs) ||
    runs < 1 ||
    runs > 100
  )
    config(
      "Confira as credenciais fictícias, origens distintas e ORGMAP_QA_RUNS (1–100).",
    );
  delete env.ORGMAP_QA_PASSWORD;
  delete env.ORGMAP_QA_EMAIL;
  const args = [];
  if (env.ORGMAP_QA_FLUXER_PORT) {
    const port = Number(env.ORGMAP_QA_FLUXER_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      config("Porta de QA inválida.");
    args.push(
      "--host-resolver-rules=MAP " + new URL(chat).host + " 127.0.0.1:" + port,
    );
  }
  let chromium;
  try {
    ({ chromium } = require(env.ORGMAP_QA_PLAYWRIGHT || "playwright"));
  } catch {
    config(
      "Playwright opcional ausente. Consulte docs/benchmark-collaboration.md.",
    );
  }
  phase = "chromium";
  const browser = await chromium.launch({
    args,
    executablePath: env.ORGMAP_QA_CHROMIUM,
    proxy: {
      server: "http://127.0.0.1:1",
      bypass: "localhost,*.localhost,127.0.0.1,[::1]",
    },
  });
  try {
    const fixture = await login(browser, app, email, password);
    const rows = [];
    for (let i = 1; i <= runs; i++) {
      const row = { run: i, reloadedReturns: 0, chatRequestsDuringDirect: 0 };
      try {
        await measure(browser, fixture, app, chat, row);
        if (
          row.rateLimited ||
          row.reloadedReturns ||
          row.chatRequestsDuringDirect
        ) {
          row.failure = row.rateLimited
            ? "rate-limit"
            : "isolation-or-retention";
          process.exitCode = 1;
        }
      } catch {
        row.failure = row.rateLimited ? "rate-limit" : phase;
        process.exitCode = 1;
      }
      rows.push(row);
      console.error(i + "/" + runs, row.failure || "ok");
      if (row.rateLimited) break;
      if (i >= 2 && row.failure && row.failure === rows.at(-2).failure) break;
    }
    const summaryMs = Object.fromEntries(
      metrics.map((key) => [key, summary(rows.map((r) => r[key]))]),
    );
    const json =
      JSON.stringify(
        {
          chromium: browser.version(),
          viewport,
          requested: runs,
          complete: rows.filter((r) => !r.failure).length,
          summaryMs,
          rows,
        },
        null,
        2,
      ) + "\n";
    phase = "output";
    if (process.argv[2]) await writeFile(process.argv[2], json, { flag: "wx" });
    else process.stdout.write(json);
  } finally {
    await browser.close();
  }
}
main().catch(() => {
  console.error(
    "Benchmark interrompido na etapa " +
      phase +
      ". Confira o ambiente local e o destino do relatório.",
  );
  process.exitCode = 1;
});
