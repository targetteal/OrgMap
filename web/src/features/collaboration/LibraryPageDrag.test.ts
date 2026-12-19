import { test } from "node:test";
import assert from "node:assert/strict";
import { pageDragUrl } from "./LibraryPageDrag";
import { pageDrop } from "./BoardFreeroDrop";

test("arraste da biblioteca é reconhecido por Quadros somente na mesma origem", () => {
  const origin = "http://qa.localhost:5173",
    id = crypto.randomUUID();
  const room = { kind: "page" as const, id };
  const url = pageDragUrl(room, origin);
  assert.equal(url, origin + "/knowledge/" + id);
  assert.deepEqual(pageDrop({ url, x: 7, y: 12 }, origin), { id, x: 7, y: 12 });
  assert.equal(
    pageDrop({ url, x: 7, y: 12 }, "https://qa.localhost"),
    undefined,
  );
  assert.equal(pageDragUrl({ ...room, personal: true }, origin), undefined);
  assert.equal(
    pageDragUrl({ ...room, id: id + "?token=teste" }, origin),
    undefined,
  );
  assert.equal(pageDragUrl({ ...room, kind: "board" }, origin), undefined);
});

test("only a known canonical non-personal page can become a shelf shortcut", async () => {
  const { libraryDropId } = await import("./LibraryPageDrag");
  const origin = "https://local.example",
    id = crypto.randomUUID();
  const room = { id, kind: "page" as const };
  const rooms = new Map([[id, room]]);
  const url = pageDragUrl(room, origin)!;
  assert.equal(
    libraryDropId("# reference\r\n" + url + "\r\n", origin, rooms),
    id,
  );
  for (const unsafe of [
    url + "?token=value",
    url + "#head",
    url + "\n" + url,
    url.replace(origin, "https://other.example"),
    url.replace("knowledge", "chat"),
  ]) {
    assert.equal(libraryDropId(unsafe, origin, rooms), undefined);
  }
  assert.equal(libraryDropId(url, origin, new Map()), undefined);
  assert.equal(
    libraryDropId(url, origin, new Map([[id, { ...room, personal: true }]])),
    undefined,
  );
});
