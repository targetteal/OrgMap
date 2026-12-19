import { test } from "node:test";
import assert from "node:assert/strict";
import { pageDrop } from "./BoardFreeroDrop";

test("links da Base exigem mesma origem, página inteira e coordenadas finitas", () => {
  const origin = "http://orgmap.localhost:5173";
  const id = crypto.randomUUID();
  const url = origin + "/knowledge/" + id;
  const point = { x: 101.5, y: 29 };
  assert.deepEqual(pageDrop({ ...point, url }, origin), { id, ...point });
  for (const invalid of [
    url + "/bloco",
    url + "//extra",
    url.replace("orgmap.", "outra."),
    url.replace("knowledge", "boards"),
    url.replace(id, "-".repeat(36)),
  ])
    assert.equal(pageDrop({ ...point, url: invalid }, origin), undefined);
  assert.equal(pageDrop({ ...point, url, y: Infinity }, origin), undefined);
});
