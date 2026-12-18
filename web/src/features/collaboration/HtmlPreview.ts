// The preview has an opaque origin. Only this bootstrap can run until a reader
// explicitly enables the exact source in the current mounted editor.
export function previewDocument(
  code: string,
  run: boolean,
  nonce: string,
  bridge = true,
) {
  const inert = document.implementation.createHTMLDocument("");
  inert.documentElement.innerHTML = code;
  for (const el of inert.querySelectorAll(
    "meta,link,iframe,object,embed,base,template,foreignObject,animate,set,animateTransform,animateMotion,script[src]",
  ))
    el.remove();
  for (const el of inert.querySelectorAll("*")) {
    if (!run && el.localName === "script") {
      el.remove();
      continue;
    }
    for (const attr of [...el.attributes]) {
      if (
        (!run && /^on/i.test(attr.name)) ||
        [
          "action",
          "formaction",
          "ping",
          "srcdoc",
          "target",
          "autofocus",
          "nonce",
        ].includes(attr.localName.toLowerCase()) ||
        (attr.localName.toLowerCase() === "href" && !attr.value.startsWith("#"))
      )
        el.removeAttributeNode(attr);
    }
  }
  const policy =
    "default-src 'none'; script-src " +
    (run ? "'unsafe-inline'" : "'nonce-" + nonce + "'") +
    "; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; connect-src 'none'; worker-src 'none'";
  const bootstrap = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>body{margin:0;font:16px/1.5 system-ui;color:#17363c}img,svg{max-width:100%}</style><script nonce="${nonce}" data-orgmap-bridge>document.addEventListener("keydown",e=>{if(e.key==="Escape")parent.postMessage("orgmap:embed-escape","*")},true);document.currentScript.remove()</script>`;
  inert.head.insertAdjacentHTML(
    "afterbegin",
    bridge ? bootstrap : bootstrap.slice(0, bootstrap.indexOf("<script")),
  );
  return "<!doctype html>" + inert.documentElement.outerHTML;
}
