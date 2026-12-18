import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { version } from "esbuild";

export function packageEditor({
  root,
  here,
  revision,
  modules,
  html,
  metafile,
}) {
  const read = (path) => readFileSync(path, "utf8");
  const folders = new Set();
  for (const output of Object.values(metafile.outputs)) {
    for (const [file, info] of Object.entries(output.inputs)) {
      const dir = file.match(/^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//)?.[1];
      if (dir && info.bytesInOutput) folders.add(resolve(dir));
    }
  }
  const notices = new Map();
  function include(label, path) {
    const text = read(path).trim();
    notices.set(text, [...(notices.get(text) ?? []), label]);
  }
  include("Freero " + revision, resolve(root, "LICENSE"));
  include("Freero assets", resolve(root, "THIRD_PARTY_NOTICES.md"));
  include("Manrope", resolve(here, "../../../../public/fonts/manrope-OFL.txt"));
  const dependencies = [...folders].sort().map((dir) => {
    const { name, version, license } = JSON.parse(
      read(resolve(dir, "package.json")),
    );
    const source =
      "https://registry.npmjs.org/" +
      name +
      "/-/" +
      name.split("/").pop() +
      "-" +
      version +
      ".tgz";
    const files = readdirSync(dir)
      .filter((f) => /^(licen[cs]e|notice|copying)([.-].*)?$/i.test(f))
      .sort();
    if (!files.length) throw Error("Falta licença em " + name);
    for (const file of files)
      include(name + "@" + version + " " + source, resolve(dir, file));
    return { name, version, license, source };
  });
  const credits = [...notices]
    .map(([text, names]) => names.join("\n") + "\n" + text)
    .join("\n\n")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const page = html.replace(
    /<\/body><\/html>$/,
    () =>
      '<template id="third-party-notices">' +
      credits +
      "</template></body></html>",
  );
  if (page === html || page.includes(root)) throw Error("Pacote inválido");
  const bytes = gzipSync(page, { level: 9 });
  const manifest = {
    revision,
    modules,
    esbuild: version,
    bytes: bytes.length,
    htmlBytes: Buffer.byteLength(page),
    sha256: createHash("sha256").update(bytes).digest("hex"),
    dependencies,
  };
  writeFileSync(resolve(here, "native.bundle.bin"), bytes);
  writeFileSync(
    resolve(here, "native.manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
}
