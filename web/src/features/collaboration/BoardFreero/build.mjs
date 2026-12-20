import { packageEditor } from "./package.mjs";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2]);
const revision = "e4d5cbefd537ca99f9add973b7bf2bc4263d7d84";
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
if (git("rev-parse", "HEAD") !== revision || git("status", "--porcelain"))
  throw Error("Use a revisão limpa do Freero " + revision);
const src = resolve(root, "apps/web/src");
// Same reserved module names as Freero app/board/features.ts. Only enable
// document-local features here. Remote services require OrgMap adapters.
const modules =
  "arrange card chart code connector diagram eraser find format-painter frame icons image kanban layers mindmap pen select-similar shape shortcuts sticky swimlane table tags text timeline".split(
    " ",
  );
function nativeImports() {
  const files = [],
    catalogs = [];
  for (const name of modules) {
    const dir = "features/" + name;
    for (const file of readdirSync(resolve(src, dir)).sort()) {
      if (
        !/^(feature|element|tool|format|panel|commands|decoration|outline|importer)\.tsx?$/.test(
          file,
        )
      )
        continue;
      const path = dir + "/" + file;
      files.push(JSON.stringify(path) + ':require("./' + path + '")');
    }
    const pt = dir + "/locales/pt-BR.json";
    if (existsSync(resolve(src, pt)))
      catalogs.push(JSON.stringify(dir) + ':require("./' + pt + '")');
  }
  return (
    "const getModules=()=>({" +
    files.join(",") +
    "});const catalogs={" +
    catalogs.join(",") +
    "};"
  );
}
for (const mode of ["viewer", "native"]) {
  const cloudIconData = new Map();
  const { outputFiles, metafile } = await build({
    metafile: true,
    stdin: {
      contents:
        (mode === "native" ? nativeImports() : "") +
        readFileSync(resolve(here, mode + ".jsx"), "utf8"),
      loader: "jsx",
      resolveDir: src,
    },
    bundle: true,
    write: false,
    outfile: "viewer.js",
    target: "es2022",
    // The native editor already has its own opaque iframe global. Emitting the
    // entry as a classic script without an enclosing IIFE avoids reparsing that
    // entire wrapper when V8 resolves startup source positions.
    format: mode === "native" ? "cjs" : "iife",
    minify: true,
    jsx: "automatic",
    define: {
      "import.meta.env.DEV": "false",
      "process.env.NODE_ENV": '"production"',
    },
    alias: {
      react: resolve(root, "node_modules/react"),
      "@engine-api": resolve(src, "engine/api.ts"),
      "@orgmap-navigation": resolve(here, "../BoardNavigation.ts"),
      "@orgmap-selection": resolve(here, "nativeSelection.jsx"),
      "@orgmap-sync": resolve(here, "nativeSync.js"),
      "@orgmap-host": resolve(here, "host.js"),
      "@engine": resolve(src, "engine/index.ts"),
      "@ui": resolve(src, "ui/index.ts"),
    },
    plugins: [
      {
        name: "orgmap-sandbox-storage",
        setup(b) {
          if (mode !== "native") return;
          b.onLoad({ filter: /\/node_modules\/lib0\/storage\.js$/ }, ({ path }) => {
            const source = readFileSync(path, "utf8");
            const probe = "typeof localStorage !== 'undefined' && localStorage";
            if (source.split(probe).length !== 2)
              throw Error("Revise a sondagem de armazenamento em " + path);
            // An opaque origin already uses lib0's memory fallback. Avoid the
            // forbidden getter and the stack trace Chromium builds for it.
            return {
              contents: source.replace(probe, "self.origin !== 'null' && " + probe),
              loader: "js",
            };
          });
        },
      },
      {
        name: "orgmap-cloud-icon-data",
        setup(b) {
          if (mode !== "native") return;
          b.onLoad(
            {
              filter: /\/features\/icons\/lib\/cloud\/(aws|azure|kubernetes)\.json$/,
            },
            ({ path, suffix }) => {
              if (suffix !== "?raw")
                throw Error("Importação de ícones incompatível: " + path);
              const data = JSON.parse(readFileSync(path, "utf8"));
              const name = basename(path, ".json");
              if (data.id !== name)
                throw Error("Catálogo de ícones incompatível: " + path);
              const id = "freero-cloud-icons-" + name;
              cloudIconData.set(id, JSON.stringify(data).replaceAll("<", "\\u003c"));
              // Keep the upstream ?raw contract. Only read the catalog when the
              // library opens it. Catalogs remain inside the verified sandbox HTML.
              return {
                loader: "js",
                contents: `
                  const catalog = document.getElementById(${JSON.stringify(id)});
                  if (!catalog) throw Error("Catálogo de ícones ausente");
                  export default catalog.textContent;
                `,
              };
            },
          );
        },
      },
      {
        // Freero falls back to inline data if uploadImage fails. Guard the
        // final synchronous mutation, after the entire batch has been read.
        name: "orgmap-image-budget",
        setup(b) {
          if (mode !== "native") return;
          b.onLoad({ filter: /nativeSelection\.jsx$/ }, ({ path }) => ({
            contents: readFileSync(path, "utf8"),
            resolveDir: src,
            loader: "jsx",
          }));
          // These edits apply only to the pinned native bundle. Abort on
          // source drift instead of silently losing a guard during upgrades.
          const edits = {
            "features/image/lib/insert.ts": [
              [
                "if (blob.size > INLINE_FALLBACK_MAX_BYTES)",
                "if (orgMapHost.managedImages) return { error: 'unreadable' };\nif (blob.size > INLINE_FALLBACK_MAX_BYTES)",
                true,
              ],
              [
                "alt: altFromName(readable[i].file.name)",
                'alt: orgMapHost.managedImages ? "" : altFromName(readable[i].file.name)',
                true,
              ],
              [
                "reportFailures(editor, tooLarge, unreadable);",
                "if (!orgMapHost.canFitImages(els)) return [];",
              ],
            ],
            "features/image/element.tsx": [
              [
                "const { src, alt } = element;",
                "const { alt } = element;",
                true,
              ],
              [
                "const exporting = useIsExporting();",
                "const src = orgMapHost.useDrawingImage(element.src, exporting);",
              ],
              [
                "const state: Status = !src ? 'loading'",
                "const state: Status = !src ? (src === '' && element.src.startsWith('orgmap-file:') ? 'error' : 'loading')",
                true,
              ],
            ],
            "features/image/lib/CropOverlay.tsx": [
              [
                '<img src={snap.src} alt="" draggable={false} />',
                '<DrawingCropImage src={snap.src} />',
                true,
              ],
            ],
            "features/image/format.tsx": [
              [
                "if (!cur) return;",
                "if (!orgMapHost.canFitImages([{src:stored.url}],cur)) return;",
              ],
            ],
            "engine/editor/export.tsx": [
              [
                "elements.sort(compareRenderOrder);",
                "const drawingImages = await orgMapHost.exportDrawingImages(elements);\nelements = drawingImages.elements;\nif (drawingImages.missing) opts.onMissingImages?.(drawingImages.missing);",
              ],
            ],
            "engine/editor/EditorImpl.ts": [
              [
                "if (!source.length || !this.guardAdd(source.map((el) => el.type))) return [];",
                "if (!orgMapHost.canFitCopy(source)) return [];",
              ],
              [
                "if (!known.length || !this.guardAdd(known.map((el) => el.type))) return [];",
                "if (!orgMapHost.canFitCopy(known)) return [];",
              ],
            ],
            "engine/interaction/selectTool.ts": [
              // Moving the original after a failed Alt-copy is destructive.
              [
                "if (sel.length) ed().duplicate(sel, { x: 0, y: 0 });",
                "if (!sel.length || !ed().duplicate(sel, { x: 0, y: 0 }).length) return (state = { kind: 'idle' });",
                true,
              ],
            ],
          };
          const remaining = new Set(Object.keys(edits));
          b.onEnd(() => {
            if (remaining.size)
              throw Error(
                "Integração do Freero ausente em " + [...remaining].join(", "),
              );
          });
          b.onLoad(
            {
              filter: /(insert\.ts|export\.tsx|element\.tsx|CropOverlay\.tsx|format\.tsx|EditorImpl\.ts|selectTool\.ts)$/,
            },
            ({ path }) => {
              const file = Object.keys(edits).find(
                (name) => resolve(src, name) === path,
              );
              if (!file) return;
              remaining.delete(file);
              let source = readFileSync(path, "utf8");
              for (const [anchor, guard, replace] of edits[file]) {
                if (source.split(anchor).length !== 2)
                  throw Error("Revise a integração do Freero em " + file);
                source = source.replace(
                  anchor,
                  replace ? guard : anchor + "\n" + guard,
                );
              }
              if (file.endsWith("CropOverlay.tsx")) {
                source += '\nfunction DrawingCropImage({ src }: { src: string }) { return <img src={orgMapHost.useDrawingImage(src, false)} alt="" draggable={false} />; }';
              }
              return {
                loader: file.endsWith("tsx") ? "tsx" : "ts",
                contents:
                  'import {host as orgMapHost} from "@orgmap-host";\n' + source,
              };
            },
          );
        },
      },
      {
        name: "system-fonts",
        setup(b) {
          b.onLoad({ filter: /fonts\.css$/ }, () => ({
            contents: "",
            loader: "css",
          }));
        },
      },
    ],
  });
  const asset = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
  const catalogs = [...cloudIconData.keys()]
    .sort()
    .map(
      (id) =>
        `<script id="${id}" type="application/json">${cloudIconData.get(id)}</script>`,
    )
    .join("");
  const license = readFileSync(resolve(root, "LICENSE"), "utf8");
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:${mode === "native" ? " blob:" : ""}; base-uri 'none'; form-action 'none'">
<!--${license}-->
<style>${asset(".css")}
.fr-board{--fr-canvas:#f7faf9;--fr-select:#087578;--fr-select-fill:#08757816;--fr-focus-color:#087578;--fr-accent:#007875;--fr-primary:#007875;--fr-primary-soft:#ddf3ef;--fr-primary-hover:#086569;--fr-font:system-ui,sans-serif}
${
  mode === "native"
    ? ".fr-topleft,.fr-topright{display:none!important}.om-feedback{position:fixed;bottom:88px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 28px);width:max-content;background:#133d40;color:white;border-radius:12px;box-shadow:0 5px 18px #11333324;padding:12px 16px;z-index:3000;pointer-events:none;font:500 14px/1.4 system-ui}"
    : `.fr-format-region,.fr-topleft,.fr-topright,.fr-toolbar,.fr-bottomleft{display:none!important}
.om-read{position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;white-space:nowrap;background:#fff;border:1px solid #d1e1df;border-radius:14px;box-shadow:0 3px 12px #12313412;color:#14383b;pointer-events:auto;z-index:10;font:500 14px system-ui}
.om-read button{border:0;border-radius:13px;min-width:44px;min-height:44px;padding:0 14px;background:transparent;color:#086c71;cursor:pointer;font:600 14px system-ui}
.om-read button:disabled{opacity:.4;cursor:default}
.om-read button:enabled:hover{background:#e3f5f1}
.om-frame{position:absolute;left:16px;bottom:24px;display:flex;gap:7px;align-items:center;border:1px solid #d1e1df;background:#fff;border-radius:12px;font:600 13px system-ui;color:#075e60;padding:0 12px;min-height:44px;box-shadow:0 3px 12px #12313412;pointer-events:auto;z-index:15;cursor:pointer}
.om-frame input{width:160px;padding:6px;border:0;color:inherit;font:500 15px system-ui}
.om-frame button{border:none;background:transparent;color:inherit;width:40px;height:44px;font-size:20px;cursor:pointer}
.om-frame button:disabled{opacity:.35}
.om-frame-actions{padding:2px;gap:2px}
.om-frame-actions button{display:flex;align-items:center;gap:6px;width:auto;padding:0 10px;border-radius:10px;font:600 13px system-ui;white-space:nowrap}
.om-frame-actions button:hover{background:#ddf3ef}
.om-frame-actions button+button{border-left:1px solid #d1e1df}
.fr-frame__title-text{cursor:grab;touch-action:none}
.fr-frame__title-text:active{cursor:grabbing}
@media(pointer:coarse),(max-width:600px){.fr-frame__title-text{display:flex;align-items:center;min-height:44px;min-width:44px;font-size:15px;padding:0 8px;background:#ffffffeb;border:1px solid #d1e1df;border-radius:10px}.om-frame-actions:has(button+button){top:72px;bottom:auto;left:50%;transform:translateX(-50%)}}
@media(max-width:600px){.om-frame{bottom:76px}.om-frame[role=group]{top:72px;bottom:auto;left:50%;transform:translateX(-50%)}}
.om-edit{position:absolute;top:12px;left:50%;transform:translateX(-50%);display:grid;justify-items:center;gap:6px;pointer-events:auto;z-index:12;color:#123f42}
.om-edit nav,.om-edit>span{display:flex;align-items:center;white-space:nowrap;background:white;border:1px solid #d1e1df;border-radius:14px;padding:3px;box-shadow:0 3px 12px #12313412}
.om-edit>span{font:500 13px system-ui;padding:9px 14px}
.om-edit button{display:grid;place-items:center;border:0;background:transparent;color:inherit;border-radius:10px;width:44px;height:44px;cursor:pointer}
.om-edit button:disabled{opacity:.35;cursor:default}
.om-edit nav.om-arrange{display:grid;grid-template-columns:repeat(3,1fr)}
.om-edit button[aria-pressed=true],.om-edit button:enabled:hover{background:#ddf3ef;color:#075e60}
.om-edit i{height:20px;width:1px;background:#d1e1df;margin:0 5px}
.om-colors small{font:600 13px system-ui;padding:0 8px}.om-colors button span{width:26px;height:26px;display:grid;place-items:center;border-radius:50%;border:1px solid #14383b25}
.om-colors button[aria-pressed=true] span{outline:2px solid #075e60;outline-offset:2px}
@media(max-width:520px){.om-edit nav.om-arrange{grid-template-columns:repeat(5,1fr)}.om-arrange button:nth-child(4){grid-column:1}.om-arrange button:nth-child(7){grid-row:1;grid-column:4}.om-arrange button:nth-child(8){grid-row:2;grid-column:4}.om-arrange button:last-child{grid-column:5;grid-row:1/3;align-self:center;border-left:1px solid #d1e1df;border-radius:0}}
@media(max-width:386px){.om-edit button{width:calc((100vw - 28px)/8)}.om-edit i{margin:0 2px}}
@media(max-width:460px){.om-edit .om-colors{max-width:calc(100vw - 16px);flex-wrap:wrap;justify-content:center}.om-edit .om-colors:has(button:nth-of-type(9)){max-width:min(260px,calc(100vw - 16px))}.om-edit .om-colors:has(button:nth-of-type(9)) i{flex-basis:100%;height:0}}
.om-edit button:focus-visible,.om-frame button:focus-visible{outline:2px solid #075e60;outline-offset:-2px}
`
}
${
  mode === "native"
    ? `@font-face{font-family:Manrope;src:url(data:font/woff2;base64,${readFileSync(resolve(here, "../../../../public/landing/manrope.woff2")).toString("base64")}) format("woff2");font-weight:200 800;font-display:swap}
${readFileSync(resolve(here, "mare.css"), "utf8")}`
    : ""
}
</style></head><body><div id="root"></div>${catalogs}<script>${asset(".js").replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
  if (mode === "native") packageEditor({ root, here, revision, modules, html, metafile });
  else writeFileSync(resolve(here, "viewer.generated.txt"), html);
  console.log(revision, mode, html.length);
}
