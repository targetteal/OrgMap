import assert from "node:assert/strict";

// A deterministic replay of the multi-organization creation acknowledgement.
// Never create a real channel or alter permissions. Other reads go to local QA.
export async function checkReturn(page, nav, waitForChat, snap) {
  const frame = page.frameLocator("iframe[title^=Conversas]");
  let target,
    submissions = 0,
    checks = 0;
  const local = new URL(page.url()).origin;
  const delay = () => new Promise((done) => setTimeout(done, 210));
  const matches = (url) =>
    url.origin === local &&
    /\/(collaboration|me|fluxer-spaces|fluxer-spaces\/options)$/.test(
      url.pathname,
    );
  const intercept = async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname;
    if (path.endsWith("/fluxer-spaces/options"))
      return r.fulfill({
        json: {
          data: {
            general: true,
            canCreate: true,
            selfMemberId: "qa",
            circles: [],
            members: [],
          },
        },
      });
    if (path.endsWith("/fluxer-spaces")) {
      submissions++;
      assert.equal(req.method(), "POST");
      return r.fulfill({
        json: {
          data: {
            route: target,
            channelId: target.split("/").pop(),
            guildId: target.split("/")[2],
            roomId: null,
          },
        },
      });
    }
    if (path.endsWith("/me")) {
      checks++;
      await delay();
      return r.continue();
    }
    if (req.method() !== "GET") return r.continue();
    const response = await r.fetch();
    const result = await response.json();
    if (!result.data?.fluxerRoutes) return r.fulfill({ response });
    target = Object.values(result.data.fluxerRoutes)[0];
    result.data.fluxerCreation = "spaces";
    await delay();
    return r.fulfill({ response, json: result });
  };
  await page.route(matches, intercept);
  try {
    await nav(5).click();
    await waitForChat();
    await page.waitForTimeout(550);
    assert.ok(target);
    const client = page.locator("iframe[title^=Conversas]");
    const first = await client.elementHandle();
    const add = frame.locator("[data-om-action=create]:visible").first();
    await add.click();
    const name = page.getByPlaceholder("Ex.: planejamento");
    await name.fill("qa-continuidade");
    for (const i of [1, 2, 0])
      await page.locator(".fsm-tabs button").nth(i).click();
    assert.equal(await name.inputValue(), "qa-continuidade");
    await page.evaluate(() => {
      window.__covers = 0;
      window.__coverObserver = new MutationObserver(() => {
        if (document.querySelector(".conversation-privacy")) window.__covers++;
      });
      window.__coverObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    });
    await page
      .getByRole("button", { name: "Criar canal", exact: true })
      .click();
    await name.waitFor({ state: "hidden" });
    await page.waitForTimeout(120);
    await snap("after-creation");
    await page.waitForTimeout(850);
    assert.equal(submissions, 1);
    await nav(6).click();
    await page.waitForTimeout(800);
    checks = 0;
    await nav(5).click();
    await waitForChat();
    await page.waitForTimeout(620);
    assert.equal(checks, 1, "one session check on warm return");
    assert.equal(
      await page.evaluate(() => window.__covers),
      0,
      "unexpected concealment after creation",
    );
    assert.ok(await first.evaluate((el) => el.isConnected));
    await page.evaluate(() => window.__coverObserver.disconnect());
    // A hidden surface must not reveal account data during the return check.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        value: true,
        configurable: true,
      });
      Object.defineProperty(document, "visibilityState", {
        value: "hidden",
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    });
    await page.locator("dialog.workspace-access[open]").waitFor();
    assert.equal(await client.isVisible(), false);
    await page.evaluate(() => {
      delete document.hidden;
      delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      window.dispatchEvent(new Event("focus"));
    });
    await page
      .locator(".conversation-privacy .continuity-surface")
      .waitFor({ state: "attached" });
    await waitForChat();
    await page.context().setOffline(true);
    await page.waitForTimeout(220);
    await page.context().setOffline(false);
    await page.locator("dialog.workspace-access[open]").waitFor();
    await page.waitForTimeout(300);
    await waitForChat();
    assert.ok(await first.evaluate((el) => el.isConnected));
  } finally {
    await page.unroute(matches, intercept);
  }
}
