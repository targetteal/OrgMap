// Only fingerprinted client files served by edge-proxy.mjs. Never user media.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const assets = process.argv[2];
for (const entry of readdirSync(assets, { withFileTypes: true })) {
  if (!entry.isFile() || !/\.(js|css|wasm)$/.test(entry.name)) continue;
  const file = join(assets, entry.name);
  const data = readFileSync(file);
  if (data.length < 1024) continue;
  const brotli = brotliCompressSync(data, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
  });
  if (brotli.length < data.length) writeFileSync(file + ".br", brotli);
  const gzip = gzipSync(data);
  if (gzip.length < data.length) writeFileSync(file + ".gz", gzip);
}
