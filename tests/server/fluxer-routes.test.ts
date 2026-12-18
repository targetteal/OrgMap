import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conversationLink,
  fluxerDestination,
  fluxerAnchor,
} from "../../web/src/features/collaboration/FluxerRoutes.js";
const base = "/channels/123456789012345678/223456789012345678";
const routes = { room: base };
test("OrgMap preserves links to a mapped channel, post, thread and reply", () => {
  for (const tail of [
    "",
    "/333456789012345678",
    "/threads/443456789012345678",
    "/threads/443456789012345678/333456789012345678",
  ]) {
    const path = base + tail;
    const link = conversationLink(routes, path);
    assert.ok(link?.startsWith("/channels/room"));
    assert.equal(fluxerDestination(base, link!), path);
  }
});
test("No DM, foreign room, ambiguous binding or arbitrary redirect can be shared", () => {
  for (const path of [
    "/channels/@me/223456789012345678",
    base + "0",
    base + "/../../secrets",
    base + "?room=other",
    "https://invalid.example/" + base,
  ]) {
    assert.equal(conversationLink(routes, path), undefined);
  }
  assert.equal(
    conversationLink({ ...routes, duplicate: base }, base),
    undefined,
  );
  assert.equal(
    fluxerDestination(base, "/channels/room?fluxerThread=../../private"),
    base,
  );
});
test("message and thread anchors reject duplicate or oversized IDs", () => {
  const max = "18446744073709551615";
  const overflow = "18446744073709551616";
  assert.equal(conversationLink(routes, base + "/" + overflow), undefined);
  assert.equal(
    conversationLink(routes, base + "/threads/" + overflow),
    undefined,
  );
  for (const key of ["fluxerThread", "fluxerMessage"]) {
    const path = "/channels/room?" + key + "=";
    assert.equal(fluxerDestination(base, path + overflow), base);
    assert.equal(
      fluxerDestination(base, path + max + "&" + key + "=" + max),
      base,
    );
  }
  assert.equal(
    fluxerDestination(base, "/channels/room?fluxerMessage=" + max),
    base + "/" + max,
  );
});
test("a platform bell link selects the same message as the canonical room link", () => {
  const message = "433456789012345678";
  const link = "/channels/room?fluxer=1&fluxerMessage=" + message;
  assert.equal(fluxerDestination(base, link), base + "/" + message);
  assert.equal(fluxerDestination(undefined, link), undefined);
  assert.equal(
    conversationLink(routes, fluxerDestination(base, link)!),
    "/channels/room?fluxerMessage=" + message,
  );
});

test("saved links never fall through to an unrelated classic room", () => {
  const id = "333456789012345678";
  for (const key of ["fluxerThread", "fluxerMessage"]) {
    const link = "/channels/room?" + key + "=" + id;
    assert.equal(fluxerAnchor(link), null);
    assert.equal(fluxerAnchor(link, {}), null);
    assert.equal(
      fluxerAnchor(link, routes),
      base + (key === "fluxerThread" ? "/threads/" : "/") + id,
    );
    assert.equal(fluxerAnchor(link + "&" + key + "=" + id, routes), null);
    assert.equal(fluxerAnchor(link + "bad", routes), null);
    assert.equal(
      fluxerAnchor(link.replace("room", "room/other"), routes),
      null,
    );
    assert.equal(
      fluxerAnchor(link.replace("room", "constructor"), routes),
      null,
    );
  }
  assert.equal(fluxerAnchor("/channels/room?fluxer=0"), undefined);
  assert.equal(fluxerAnchor("/channels/room", routes), undefined);
});
