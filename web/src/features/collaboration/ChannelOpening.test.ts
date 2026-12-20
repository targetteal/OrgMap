import test from "node:test";
import assert from "node:assert/strict";
import type { FeatureContext } from "../../feature-contract";
import { startChannelOpening, takeChannelOpening } from "./ChannelOpening";

function fixture() {
  const controller = new AbortController();
  const calls: string[] = [];
  const c = {
    path: "/channels",
    organizationId: "org",
    session: {
      csrfToken: "session",
      organizations: [{ id: "org", memberId: "a" }],
    },
    bootstrap: { organization: { id: "org" }, membership: { id: "a" } },
    api: async (
      path: string,
      options: { signal: AbortSignal; expectedSessionCsrf: string },
    ) => {
      calls.push(path);
      assert.equal(options.expectedSessionCsrf, "session");
      assert.equal(options.signal, controller.signal);
      return { data: { enabled: ["chat"] } };
    },
  } as unknown as FeatureContext;
  const start = () =>
    startChannelOpening(
      c.bootstrap,
      c.session,
      c.organizationId,
      c.path,
      controller.signal,
      c.api,
    );
  return { c, start, controller, calls };
}

test("direct visit claims its own in-flight catalog exactly once", async () => {
  const { c, start, calls } = fixture();
  start();
  start();
  const first = takeChannelOpening(c);
  assert.equal(takeChannelOpening(c), undefined);
  assert.deepEqual(await first, { enabled: ["chat"] });
  assert.deepEqual(calls, ["/organizations/org/collaboration"]);
});

test("no opening across accounts, aborted visits, routes or bootstrap objects", () => {
  for (const change of ["session", "scope", "abort", "path", "org"]) {
    const { c, start, controller } = fixture();
    start();
    if (change === "session") c.session = { ...c.session };
    if (change === "scope") c.bootstrap = { ...c.bootstrap };
    if (change === "abort") controller.abort();
    if (change === "path") c.path = "/channels/other";
    if (change === "org") c.organizationId = "another";
    assert.equal(takeChannelOpening(c), undefined);
  }
});

test("no speculative grant for other tools, guests or inconsistent memberships", () => {
  for (const path of [
    "/boards",
    "/knowledge",
    "/channels-other",
    "/structure",
    "/channels",
    "/channels/other",
  ]) {
    const { c, start, calls } = fixture();
    c.path = path;
    if (path === "/channels") c.bootstrap.membership.memberType = "GUEST";
    if (path === "/channels/other") c.bootstrap.membership.id = "other";
    start();
    assert.deepEqual(calls, []);
  }
});

test("never reuse a rejected result or one without authorization revision", async () => {
  for (const fail of [false, true]) {
    const { c, start } = fixture();
    if (fail)
      c.api = async () => {
        throw Error("denied");
      };
    start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(takeChannelOpening(c), undefined);
  }
});

test("early directory and catalog responses belong to one bootstrap only", async () => {
  for (const revision of [2, 3]) {
    const { c, start } = fixture();
    c.bootstrap.authorizationRevision = 2;
    c.api = (async () => ({
      data: { enabled: ["chat"] },
      meta: { authorizationRevision: revision },
    })) as unknown as FeatureContext["api"];
    start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const data = await takeChannelOpening(c);
    assert.equal(!!data, revision === 2);
    assert.equal(takeChannelOpening(c), undefined);
  }
});
