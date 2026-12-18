import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { drawingEngineLoader, unpackDrawingEngine } from "./BoardFreeroBundle.ts";

test("Motor empacotado inclui isolamento e créditos e rejeita bytes alterados", async () => {
  const read = (file: string) =>
    readFileSync(new URL("./BoardFreero/" + file, import.meta.url));
  const manifest = JSON.parse(read("native.manifest.json").toString());
  const data = new Uint8Array(read("native.bundle.bin"));
  const html = await unpackDrawingEngine(data.buffer, manifest);
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes('</script><template id="third-party-notices">'));
  assert.ok(html.includes(manifest.revision));
  data[0] ^= 1;
  await assert.rejects(
    unpackDrawingEngine(data.buffer, manifest),
    /incompatível/,
  );
});

test("Remontagens compartilham o motor e uma falha permite nova tentativa", async () => {
  let calls = 0;
  const load = drawingEngineLoader(async () => {
    if (++calls === 1) throw Error("offline");
    return "html";
  });
  const first = load();
  assert.equal(load(), first);
  await assert.rejects(first, /offline/);
  const retry = load();
  assert.equal(load(), retry);
  assert.equal(await retry, "html");
  assert.equal(await load(), "html");
  assert.equal(calls, 2);
});
