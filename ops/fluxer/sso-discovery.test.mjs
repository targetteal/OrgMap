import test from "node:test";
import assert from "node:assert/strict";
import { supportsOrgMapLogin } from "./sso-discovery.mjs";

test("Canais requires active SSO and the exact callback for this installation", () => {
  const client = "http://localhost:21990";
  const sso = { enabled: true, redirect_uri: client + "/auth/sso/callback" };
  assert.equal(supportsOrgMapLogin({ sso }, client), true);
  for (const config of [null, {}, { enabled: true }, { ...sso, enabled: false },
    { ...sso, enabled: "true" }, { ...sso, redirect_uri: sso.redirect_uri + "?next=other" }]) {
    assert.equal(supportsOrgMapLogin({ sso: config }, client), false);
  }
  assert.equal(supportsOrgMapLogin({ sso }, "http://localhost:18780"), false);
});
