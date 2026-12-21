import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Script } from "node:vm";
import { drawingEngineLoader, unpackDrawingEngine } from "./BoardFreeroBundle.ts";

const readBundleFile = (file: string) =>
  readFileSync(new URL("./BoardFreero/" + file, import.meta.url));

test("Motor empacotado inclui isolamento e créditos e rejeita bytes alterados", async () => {
  const manifest = JSON.parse(readBundleFile("native.manifest.json").toString());
  const data = new Uint8Array(readBundleFile("native.bundle.bin"));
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

test("Os catálogos completos de ícones ficam fora do JavaScript inicial", async () => {
  const manifest = JSON.parse(readBundleFile("native.manifest.json").toString());
  const data = new Uint8Array(readBundleFile("native.bundle.bin"));
  const html = await unpackDrawingEngine(data.buffer, manifest);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script && Buffer.byteLength(script) < 5_000_000);
  // The sandbox consumes the output as a classic script without module loading.
  assert.doesNotThrow(() => new Script(script));

  const counts = { aws: 806, azure: 636, kubernetes: 39 };
  for (const [name, count] of Object.entries(counts)) {
    const marker = `<script id="freero-cloud-icons-${name}" type="application/json">`;
    const start = html.indexOf(marker);
    assert.ok(start >= 0 && start < html.indexOf("<script>"));
    const json = html.slice(
      start + marker.length,
      html.indexOf("</script>", start),
    );
    assert.ok(!json.includes("<"));
    const catalog = JSON.parse(json);
    assert.equal(catalog.id, name);
    assert.equal(catalog.icons.length, count);
    for (const [label, , viewBox, nodes] of catalog.icons) {
      assert.ok(label && viewBox && Array.isArray(nodes) && nodes.length > 0);
    }
  }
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
