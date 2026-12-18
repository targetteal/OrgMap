import { test } from "node:test";
import assert from "node:assert/strict";
import { fluxerCatalog } from "../../server/modules/collaboration/fluxer-catalog.js";
import type { Room } from "../../packages/contracts/collaboration.js";
const guild = "1234567890123456789",
  channel = "2234567890123456789";
const rooms: Room[] = [
  { id: "ok", kind: "channel", title: "Oficina", forum: true },
  { id: "dm", kind: "dm", title: "DM" },
  { id: "p", kind: "page", title: "Base" },
  { id: "bad", kind: "channel", title: "bad" },
];
const config = JSON.stringify({
  org: "o",
  guild,
  members: ["m"],
  channels: {
    ok: channel,
    hidden: channel,
    dm: channel,
    p: channel,
    bad: "https://example.org",
  },
});
test("only previously authorized channels can be routed", () => {
  assert.deepEqual(fluxerCatalog(config, "o", "m", rooms), {
    fluxerRoutes: { ok: "/channels/" + guild + "/" + channel },
  });
  assert.equal(fluxerCatalog(config, "o", "m", []), undefined);
});
test("unknown tenants, members and invalid configuration never opt in", () => {
  for (const [raw, org, member] of [
    [config, "o", "n"],
    [config, "x", "m"],
    ["{", "o", "m"],
    [config.replace(guild, "../other"), "o", "m"],
  ]) {
    assert.equal(fluxerCatalog(raw, org, member, rooms), undefined);
  }
});
