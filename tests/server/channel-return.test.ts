import { test } from "node:test";
import assert from "node:assert/strict";
import { channelReturn } from "../../web/src/features/collaboration/channelReturn.js";

const room = "/channels/7eff975b-da8c-40b5-b5d1-335157843467";
const thread = "fluxerThread=1582974741898067968";
test("the rail retains a channel and exact topic or reply", () => {
  for (const suffix of [
    "",
    "?" + thread,
    "?" + thread + "&fluxerMessage=1582974741898067969",
  ]) {
    assert.equal(channelReturn(room + suffix), room + suffix);
  }
});
test("the rail discards ambiguous links, transient filters and private parameters", () => {
  for (const path of [
    "/channels",
    "/knowledge",
    room + "/other",
    room + "?circle=1",
    room + "?fluxer=0",
    room + "?fluxer=1",
    room + "?fluxer=2",
    room + "?fluxerMessage=18446744073709551616",
    room + "?" + thread + "&" + thread,
    room + "?" + thread + "&token=test",
    room + "#test",
  ]) {
    assert.equal(channelReturn(path), undefined);
  }
});

import { visibleConversationLink } from "../../web/src/features/collaboration/FluxerRoutes.js";
test("a side topic replaces the parent message only in a uniquely mapped channel", () => {
  const parent = "/channels/1582947041980448769/1582947177481633796";
  const routes = { forum: parent };
  const id = "1582974741898067968";
  const reply = "1582974741898067969";
  const target = "/channels/forum?fluxerThread=" + id;
  assert.equal(visibleConversationLink(routes, parent, id), target);
  assert.equal(
    visibleConversationLink(routes, parent + "/" + reply, id),
    target,
  );
  assert.equal(
    visibleConversationLink(
      routes,
      parent + "/threads/" + id + "/" + reply,
      id,
    ),
    target + "&fluxerMessage=" + reply,
  );
  assert.equal(
    visibleConversationLink(routes, parent, null),
    "/channels/forum",
  );
  assert.equal(
    visibleConversationLink(routes, parent, ["1000000000000000"]),
    undefined,
  );
  assert.equal(visibleConversationLink(routes, parent, "0"), undefined);
  assert.equal(
    visibleConversationLink(routes, "/channels/@me/" + id, id),
    undefined,
  );
  assert.equal(
    visibleConversationLink({ ...routes, other: parent }, parent, id),
    undefined,
  );
});

test("a standalone thread must match the guild, child and mapped parent", () => {
  const parent = "/channels/1582947041980448769/1582947177481633792";
  const routes = { forum: parent };
  const id = "1582947177481633796";
  const child = "/channels/1582947041980448769/" + id;
  const reply = "1582974741898067969";
  const expected = "/channels/forum?fluxerThread=" + id;
  assert.equal(visibleConversationLink(routes, child, id, parent), expected);
  assert.equal(
    visibleConversationLink(routes, child + "/" + reply, id, parent),
    expected + "&fluxerMessage=" + reply,
  );
  assert.equal(
    visibleConversationLink(routes, child.replace("8769", "8779"), id, parent),
    undefined,
  );
  assert.equal(
    visibleConversationLink(routes, child, reply, parent),
    undefined,
  );
  assert.equal(
    visibleConversationLink(routes, child, id, parent + "1"),
    undefined,
  );
  assert.equal(
    visibleConversationLink({ ...routes, other: child }, child, id, parent),
    undefined,
  );
});
