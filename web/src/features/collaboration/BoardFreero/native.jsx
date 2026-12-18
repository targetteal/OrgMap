// "modules" and "catalogs" are generated from the pinned checkout in build.mjs.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as Y from "yjs";
import {
  FilePlus2,
  ArrowLeft,
  ArrowRight,
  LibraryBig,
  ChevronUp,
} from "lucide-react";
import {
  BoardEngine,
  collectFeatures,
  plainToRichText,
  useToolOptions,
} from "@engine";
import { noteTool, NoteSelection } from "@orgmap-selection";
import { nanoid } from "nanoid";
import { stickyAt } from "./features/sticky/lib/actions";
import {
  buildConnector,
  endpoint,
  styleFromOptions,
} from "./features/connector/lib/model";
import { useCore } from "./engine/context";
import { IconButton, installLocale } from "@ui";
import { remember, travel } from "@orgmap-navigation";
import engine from "./engine/locales/pt-BR.json";
import ui from "./ui/locales/pt-BR.json";
import { host } from "@orgmap-host";
import { connectNative } from "@orgmap-sync";
import { readAsDataUrl } from "./features/image/lib/files";
import { textDefaults } from "./features/text/lib/actions";
import { usePending } from "./features/image/lib/pending";
const imageLimit = 4 * 1024 * 1024;
const tooLarge = "Imagem acima de 4 MB. Escolha um arquivo menor.";
catalogs["features/image"].couldnTUploadToolargeImages = tooLarge;
catalogs["features/image"].couldnTUploadThatImage =
  "Não foi possível substituir a imagem. Use um arquivo de até 4 MB.";
// Keep file bytes out of Yjs. The shell resolves opaque IDs with the user's session.
let reading = 0;
let personalImages = false;
let imageRequest = 0;
const imageRequests = new Map();
const imageRef = (src) => typeof src === "string" && src.startsWith("orgmap-file:");
const imageCache = new Map();
function askForImage(message) {
  return new Promise((resolve) => {
    const requestId = ++imageRequest;
    const timeout = setTimeout(() => {
      imageRequests.delete(requestId);
      resolve(undefined);
    }, 12000);
    imageRequests.set(requestId, (value) => {
      clearTimeout(timeout);
      imageRequests.delete(requestId);
      resolve(value);
    });
    port.postMessage({ ...message, requestId });
  });
}
function useDrawingImage(src, exporting) {
  const [resolved, setResolved] = useState();
  useEffect(() => {
    if (!imageRef(src) || exporting) return;
    let mounted = true;
    let pending = imageCache.get(src);
    if (!pending) {
      pending = askForImage({ type: "image-read", ref: src });
      imageCache.set(src, pending);
      if (imageCache.size > 32) imageCache.delete(imageCache.keys().next().value);
    }
    void pending.then((value) => { if (mounted) setResolved({ src, value }); });
    return () => { mounted = false; };
  }, [src, exporting]);
  if (!imageRef(src)) return src;
  if (exporting) return "";
  return resolved?.src === src ? resolved.value ?? "" : undefined;
}
host.useDrawingImage = useDrawingImage;
// Materialize only the elements selected by the engine for this export. The
// resulting data URLs live in the renderer, never in the editor document.
host.exportDrawingImages = async (elements) => {
  const refs = [...new Set(elements.filter((el) =>
    el.type === "image" && imageRef(el.src)).map((el) => el.src))];
  const sources = new Map();
  for (let i = 0; i < refs.length; i += 6) {
    await Promise.all(refs.slice(i, i + 6).map(async (ref) => {
      const value = await askForImage({ type: "image-read", ref });
      if (value) sources.set(ref, value);
    }));
  }
  return {
    elements: elements.map((el) => el.type === "image" && imageRef(el.src)
      ? { ...el, src: sources.get(el.src) ?? "" }
      : el),
    missing: refs.length - sources.size,
  };
};

host.uploadImage = async (blob) => {
  if (blob.size > imageLimit) throw Error(tooLarge);
  reading++;
  try {
    const url = host.managedImages
      ? await askForImage({ type: "image-upload", blob, personal: personalImages })
      : await readAsDataUrl(blob);
    if (!url) throw Error("Não foi possível enviar a imagem.");
    return { url };
  } finally {
    reading--;
  }
};
let hideNotice;
host.notify = (text, level) => {
  if (!text) return;
  const el =
    document.querySelector(".om-feedback") ??
    document.body.appendChild(document.createElement("div"));
  el.className = "om-feedback";
  el.setAttribute("role", level === "error" ? "alert" : "status");
  el.textContent = text;
  clearTimeout(hideNotice);
  hideNotice = setTimeout(() => el.remove(), 4800);
};
installLocale("pt-BR", { engine, ui, ...catalogs });
host.board.role = "editor";
host.board.title = "Cópia local";
// The sandbox forbids actual form submissions, including React's native
// submit trigger. Deliver local submit events without navigating or posting.
document.addEventListener("click", (event) => {
  if (event.defaultPrevented || !(event.target instanceof Element)) return;
  const submitter = event.target.closest('button,input[type="submit"]');
  if (submitter?.type !== "submit" || !submitter.form || submitter.disabled)
    return;
  const form = submitter.form;
  event.preventDefault();
  if (form.noValidate || submitter.formNoValidate || form.reportValidity()) {
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter }),
    );
  }
});
let port, session;
let occurrences = new Set();
// Send only screen rectangles for known, visible page anchors. No room IDs,
// titles or document previews enter this sandbox or the downloadable Y.Doc.
const pageMarker = plainToRichText("Página da Base");
function watchPages(editor, core) {
  let frame = 0,
    last = "";
  function publish() {
    frame = 0;
    const slots = [];
    const overlays = [
      ...document.querySelectorAll(
        "[data-fr-occludes],.fr-format-region,[role=menu],[role=dialog],.fr-shape-picker",
      ),
    ]
      .map((node) => node.getBoundingClientRect())
      .filter((r) => r.width && r.height);
    // At low detail Freero paints shapes onto a single canvas. Read its
    // camera and drag preview instead of measuring thousands of DOM nodes.
    const { camera, dragPreview } = core.ui.getState();
    for (const id of occurrences) {
      const el = editor.getElement(id);
      if (
        !el ||
        editor.isHidden(el) ||
        el.type !== "shape" ||
        el.shape !== "rect" ||
        el.rotation ||
        el.text !== pageMarker
      )
        continue;
      const { x, y } = editor.worldToScreen(dragPreview?.moves?.get(id) ?? el);
      const w = el.w * camera.zoom,
        h = el.h * camera.zoom;
      if (
        x + w < 0 ||
        y + h < 0 ||
        x > innerWidth ||
        y > innerHeight ||
        !w ||
        !h
      )
        continue;
      if (
        overlays.some(
          (r) => r.left < x + w && r.right > x && r.top < y + h && r.bottom > y,
        )
      )
        continue;
      slots.push({ id, x, y, w, h, locked: !!el.locked });
    }
    const key = JSON.stringify(slots);
    if (last !== key) {
      last = key;
      port.postMessage({ type: "page-bounds", slots });
    }
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(publish);
  };
  // Lock changes can leave every DOM rectangle unchanged.
  core.store.doc.on("update", schedule);
  const observer = new MutationObserver(schedule);
  observer.observe(document.getElementById("root"), {
    attributes: true,
    attributeFilter: ["style", "class", "data-id"],
    childList: true,
    subtree: true,
  });
  window.addEventListener("resize", schedule);
  schedule();
  return () => {
    core.store.doc.off("update", schedule);
    observer.disconnect();
    window.removeEventListener("resize", schedule);
    cancelAnimationFrame(frame);
  };
}
// Undo retains replaced values, including entire inline images. Collect those
// in an isolated replica so the live editor keeps its undo history.
function snapshot(doc) {
  const clean = new Y.Doc({ gc: true });
  try {
    Y.applyUpdate(clean, Y.encodeStateAsUpdate(doc));
    if (clean.store.pendingStructs || clean.store.pendingDs)
      throw Error("incomplete");
    return Y.encodeStateAsUpdate(clean);
  } finally {
    clean.destroy();
  }
}
// Store world centers rather than viewport corners. A phone rotation or a
// docked reader changes the available area, not the place being visited.
function center({ camera, viewport }) {
  return {
    x: camera.x + viewport.width / (2 * camera.zoom),
    y: camera.y + viewport.height / (2 * camera.zoom),
    zoom: camera.zoom,
  };
}
function ViewTrail({ editor }) {
  const core = useCore();
  const go = useRef(null);
  const [available, setAvailable] = useState({ back: false, forward: false });
  useEffect(() => {
    let trail = { back: [], forward: [] },
      moving = false,
      timer;
    function render() {
      setAvailable({
        back: !!trail.back.length,
        forward: !!trail.forward.length,
      });
    }
    function show(point) {
      const { width, height } = editor.getViewportSize();
      moving = true;
      try {
        editor.setCamera(
          {
            x: point.x - width / (2 * point.zoom),
            y: point.y - height / (2 * point.zoom),
            zoom: point.zoom,
          },
          { animate: false },
        );
      } finally {
        moving = false;
      }
    }
    go.current = (direction) => {
      const result = travel(trail, center(core.ui.getState()), direction);
      if (!result.target) return;
      clearTimeout(timer);
      timer = undefined;
      trail = result.trail;
      show(result.target);
      render();
    };
    let unsubscribe;
    const frame = requestAnimationFrame(() => {
      unsubscribe = core.ui.subscribe((state, previous) => {
        if (moving || !previous.viewport.width || !previous.viewport.height)
          return;
        if (
          state.viewport !== previous.viewport &&
          state.viewport.width &&
          state.viewport.height
        ) {
          show(center(previous));
          return;
        }
        if (state.camera === previous.camera) return;
        // A single pinch, wheel burst or animated fit creates one stop.
        if (!timer) {
          trail = remember(trail, center(previous));
          render();
        }
        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = undefined;
        }, 320);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      unsubscribe?.();
      go.current = null;
    };
  }, [core, editor]);
  if (!available.back && !available.forward) return null;
  return (
    <div
      className="om-view-trail"
      role="group"
      aria-label="Histórico de enquadramentos"
    >
      <IconButton
        icon={ArrowLeft}
        label="Enquadramento anterior"
        size={32}
        tooltipSide="top"
        disabled={!available.back}
        onClick={() => go.current?.("back")}
      />
      <IconButton
        icon={ArrowRight}
        label="Próximo enquadramento"
        size={32}
        tooltipSide="top"
        disabled={!available.forward}
        onClick={() => go.current?.("forward")}
      />
    </div>
  );
}
function Bridge({ editor }) {
  const core = useCore();
  const { store } = core;
  const pending = usePending();
  useEffect(() => {
    port.postMessage({ type: "image-pending", value: pending.length > 0 });
  }, [pending.length]);
  useEffect(() => {
    const doc = store.doc;
    host.canFitCopy = (elements) => {
      if (doc.getMap("elements").size + elements.length > 10000) {
        host.notify(
          "A cópia ultrapassaria 10 mil itens. Selecione menos elementos.",
          "error",
        );
        return false;
      }
      // Count embedded images inside containers as part of the same operation.
      return host.canFitImages(elements.filter((el) => el.type === "image"));
    };
    host.canFitImages = (images, previous) => {
      if (!images.length) return true;
      if (images.some((image) => typeof image.src !== "string")) {
        host.notify("Não foi possível ler uma das imagens.", "error");
        return false;
      }
      // Inline data URLs already include the base64 expansion. The clean
      // snapshot excludes replaced images retained for local undo.
      const limit = 16 * 1024 * 1024;
      const added = images.reduce(
        (sum, image) =>
          sum + image.src.length + 1024 + 4 * (image.alt?.length ?? 0),
        0,
      );
      const removed = previous?.src?.startsWith("data:")
        ? previous.src.length
        : 0;
      try {
        if (
          added <= limit &&
          snapshot(doc).byteLength - removed + added <= limit
        )
          return true;
        host.notify(
          "O desenho passaria de 16 MiB. Escolha menos imagens ou reduza o tamanho dos arquivos.",
          "error",
        );
      } catch {
        host.notify(
          "Não foi possível conferir o espaço do desenho. Tente novamente.",
          "error",
        );
      }
      return false;
    };
    // Two simultaneous stamps can choose the same free spot. Move only our
    // uncommitted stamp, never a manually positioned or previously saved item.
    let stamp;
    let pendingImage;
    function afterRebase(persisted) {
      // Local recovery does not recreate undo history. Only offer a direct
      // selection for one unambiguous new image, never a shared replacement.
      const local = editor
        .getElements()
        .filter((el) => el.type === "image" && !persisted.has(el.id));
      pendingImage =
        local.length === 1 &&
        !local[0].groupId &&
        !local[0].locked &&
        !editor.isHidden(local[0])
          ? local[0].id
          : undefined;
      port.postMessage({ type: "pending-image", available: !!pendingImage });
      separateStamp(persisted);
    }
    function separateStamp(persisted) {
      if (!stamp || persisted.has(stamp.id)) return;
      const el = editor.getElement(stamp.id);
      if (!el || el.x !== stamp.x || el.y !== stamp.y || el.locked) return;
      for (const other of persisted.values()) {
        if (other.x === el.x && other.y === el.y && other.type === el.type) {
          const next = editor.findFreeSpot(
            { w: el.w, h: el.h },
            {
              near: { x: el.x + el.w * 1.5 + 16, y: el.y + el.h / 2 },
              gap: 12,
            },
          );
          editor.update(el.id, next);
          stamp = { ...next, id: el.id };
          break;
        }
      }
    }
    const movementChoices = new Map();
    function publishMovement() {
      const first = movementChoices.values().next().value;
      port.postMessage({
        type: "movement-review",
        count: movementChoices.size,
        position: first?.position,
        current: first?.current,
      });
    }
    function reviewMovement(id, position, saved) {
      movementChoices.set(id, {
        id,
        position,
        current: { x: saved.x, y: saved.y },
      });
      publishMovement();
    }
    const disconnect = session
      ? connectNative(
          Y,
          doc,
          session,
          afterRebase,
          () => editor.stopEditing(),
          reviewMovement,
        )
      : null;
    let unwatch = occurrences.size ? watchPages(editor, core) : null;
    const initialIds = new Set(doc.getMap("elements").keys());
    const boundShapes = new Map();
    const roomOrigin = Symbol("orgmap-page-positions");
    let changed = false;
    function findShortcut(e) {
      if (
        e.key !== "/" ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.isComposing ||
        editor.getEditingId?.() ||
        e.target.closest?.("input,textarea,[contenteditable]") ||
        document.querySelector('[role="dialog"],[role="menu"]')
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      port.postMessage("find-open");
    }
    function dragLink(event) {
      if (
        !event.dataTransfer?.types.includes("text/uri-list") ||
        event.dataTransfer.types.includes("Files")
      )
        return;
      if (event.type === "dragover") {
        event.preventDefault();
        return;
      }
      const url = event.dataTransfer
        .getData("text/uri-list")
        .split(/\r?\n/)
        .find((line) => line && !line.startsWith("#"));
      if (!url || url.length > 4096 || !url.includes("/knowledge/")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const { x, y } = editor.screenToWorld({
        x: event.clientX,
        y: event.clientY,
      });
      port.postMessage({ type: "page-drop", url, x, y });
    }
    window.addEventListener("dragover", dragLink, true);
    window.addEventListener("drop", dragLink, true);
    window.addEventListener("keydown", findShortcut, true);
    const dirty = (_bytes, _origin, _doc, tx) => {
      if (!tx.local || _origin === roomOrigin) return;
      if (!changed) {
        changed = true;
        port.postMessage("dirty");
      }
    };
    doc.on("update", dirty);
    async function exportImage(scope, format) {
      try {
        if (reading) throw Error();
        editor.stopEditing();
        const ids = scope === "selection" ? editor.getSelection() : undefined;
        if (ids && !ids.length) {
          port.postMessage({ type: "image-export", reason: "empty" });
          return;
        }
        const cam = editor.getCamera(),
          vp = editor.getViewportSize();
        const rect =
          scope === "visible"
            ? {
                x: cam.x,
                y: cam.y,
                w: vp.width / cam.zoom,
                h: vp.height / cam.zoom,
              }
            : undefined;
        let missing = 0;
        const url = await editor.renderToDataUrl({
          format,
          ids,
          rect,
          sharedOnly: true,
          scale: format === "svg" ? 1 : rect ? cam.zoom * 2 : 2,
          skipFonts: true,
          padding: rect ? 0 : 32,
          onMissingImages: (n) => (missing += n),
        });
        if (format === "svg") {
          const start = "data:image/svg+xml;charset=utf-8,";
          if (!url.startsWith(start)) throw Error();
          const bytes = new TextEncoder().encode(
            decodeURIComponent(url.slice(start.length)),
          );
          port.postMessage({ type: "image-export", bytes, missing }, [
            bytes.buffer,
          ]);
          return;
        }
        if (!url.startsWith("data:image/png;base64,")) throw Error();
        const raw = atob(url.slice(url.indexOf(",") + 1));
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        port.postMessage({ type: "image-export", bytes, missing }, [
          bytes.buffer,
        ]);
      } catch {
        port.postMessage({ type: "image-export", reason: "failed" });
      }
    }
    let previousCamera;
    // Coalesce bursts of local or remote Yjs updates only while the host
    // is searching. A camera pan is not a document change.
    let finding = false,
      findTimer;
    function scheduleFind() {
      if (finding && findTimer === undefined)
        findTimer = setTimeout(publishFind, 220);
    }
    function stopFind() {
      finding = false;
      clearTimeout(findTimer);
      findTimer = undefined;
      doc.off("update", scheduleFind);
    }
    function publishFind() {
      findTimer = undefined;
      const items = [];
      for (const el of editor.getElements()) {
        if (editor.isHidden(el)) continue;
        const page = occurrences.has(el.id);
        if (
          page &&
          (el.type !== "shape" ||
            el.shape !== "rect" ||
            el.rotation ||
            el.text !== pageMarker)
        )
          continue;
        if (
          !page &&
          !["frame", "sticky", "text", "shape", "connector", "image"].includes(
            el.type,
          )
        )
          continue;
        const title = page
          ? ""
          : el.type === "image"
            ? (typeof el.alt === "string" && el.alt.trim()) ||
              "Imagem sem descrição"
            : (core.registry.elements.get(el.type)?.def.toPlainText?.(el) ??
              "");
        if (
          !page &&
          !title.trim() &&
          !["frame", "connector", "shape", "sticky"].includes(el.type)
        )
          continue;
        items.push({
          id: el.id,
          type: page ? "page" : el.type,
          ...(el.type === "connector"
            ? { from: el.start?.elementId, to: el.end?.elementId }
            : {}),
          title: title.slice(0, 1200),
          x: el.x,
          y: el.y,
          frameId: el.frameId,
        });
      }
      port.postMessage({ type: "find-items", items });
    }
    function addLinkedNote(data) {
      const source = editor.getElement(data.id);
      if (
        !source ||
        editor.isHidden(source) ||
        source.locked ||
        source.groupId ||
        !["sticky", "text", "shape"].includes(source.type) ||
        (occurrences.has(source.id) &&
          (source.text !== pageMarker ||
            source.shape !== "rect" ||
            source.rotation))
      )
        return "Escolha uma nota, forma ou página visível, sem grupo ou bloqueio.";
      if (
        (!data.destination && !editor.mayAdd("sticky")) ||
        !editor.mayAdd("connector") ||
        document.documentElement.dataset.history
      )
        return "A edição não está disponível.";
      const center = (e) => ({ x: e.x + e.w / 2, y: e.y + e.h / 2 });
      let note;
      if (data.destination) {
        note = editor.getElement(data.destination);
        if (
          source.type !== "sticky" ||
          !note ||
          !occurrences.has(note.id) ||
          note.type !== "shape" ||
          note.text !== pageMarker ||
          note.shape !== "rect" ||
          note.rotation ||
          note.locked ||
          note.groupId ||
          editor.isHidden(note)
        )
          return "Confira se o cartão está visível, sem grupo ou bloqueio.";
        const ids = new Set([source.id, note.id]);
        if (
          editor
            .getElements()
            .some(
              (e) =>
                e.type === "connector" &&
                e.start?.elementId !== e.end?.elementId &&
                ids.has(e.start?.elementId) &&
                ids.has(e.end?.elementId),
            )
        )
          return "Esta ligação já existe.";
        if (doc.getMap("elements").size >= 10000)
          return "Não há espaço para a ligação.";
      } else {
        if (doc.getMap("elements").size > 9998)
          return "Não há espaço para mais dois itens no desenho.";
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (!text || text.length > 1200)
          return "Escreva uma nota de até 1.200 caracteres.";

        const sticky = stickyAt(editor, center(source), {
          text: plainToRichText(text),
        });
        const near = {
          x: source.x + source.w + 84 + sticky.w / 2,
          y: center(source).y,
        };
        const spot = editor.findFreeSpot(
          { w: sticky.w, h: sticky.h },
          { near, gap: 20 },
        );
        note = { ...sticky, ...spot, id: nanoid() };
      }
      const anchor = (e) => endpoint({ id: e.id, anchor: "auto" }, center(e));
      // Build both elements before committing. The new endpoint does not
      // exist in the store yet, so include it in the geometry lookup.
      const link = buildConnector(
        {
          getElement: (id) => (id === note.id ? note : editor.getElement(id)),
          getElements: () => editor.getElements(),
          getDefinition: (type) => editor.getDefinition(type),
        },
        anchor(source),
        anchor(note),
        styleFromOptions({ routing: "straight", stroke: "#0b7077" }),
      );
      editor.stopEditing();
      editor.setTool("select");
      const additions = data.destination ? [link] : [note, link];
      if (editor.createMany(additions).length !== additions.length)
        return "Não foi possível criar a ligação.";
      editor.select([note.id]);
      editor.zoomToFit([source.id, note.id], {
        animate: false,
        area: "viewport",
        padding: 48,
        maxZoom: 1.2,
      });
      return "";
    }
    let reviewing = [];
    function publishNotes(initial) {
      const notes = reviewing.map((id) => {
        const el = editor.getElement(id);
        const body =
          el?.type === "sticky" && !editor.isHidden(el)
            ? core.registry.elements.get("sticky")?.def.toPlainText?.(el)
            : "";
        return { id, body: body ?? "" };
      });
      port.postMessage({
        type: "notes-review",
        notes,
        initial: initial === true,
      });
    }
    function stopNotes() {
      doc.off("update", publishNotes);
      reviewing = [];
    }
    let previousGuideCamera;
    port.onmessage = ({ data, ports }) => {
      if (data === "movement-apply" || data === "movement-keep") {
        const item = movementChoices.values().next().value;
        if (!item) return;
        const el = editor.getElement(item.id);
        if (data === "movement-apply") {
          if (!el || el.locked || editor.isHidden(el)) {
            host.notify("O objeto não está disponível para mover.", "error");
            return;
          }
          if (el.x !== item.current.x || el.y !== item.current.y) {
            reviewMovement(item.id, item.position, el);
            host.notify(
              "A posição mudou novamente. Confira antes de aplicar.",
              "info",
            );
            return;
          }
          editor.update(item.id, item.position);
          editor.select([item.id]);
        }
        movementChoices.delete(item.id);
        publishMovement();
        return;
      }
      if (data === "notes-created") {
        stopNotes();
        editor.setTool("select");
        editor.select([]);
        return;
      }
      if (data === "notes-close") {
        stopNotes();
        return;
      }
      if (data?.type === "notes-enabled") {
        host.reviewNotes = data.enabled
          ? (ids) => {
              stopNotes();
              reviewing = [...ids];
              doc.on("update", publishNotes);
              publishNotes(true);
            }
          : undefined;
        if (!data.enabled) stopNotes();
        return;
      }
      if (data?.type === "linked-note" && ports[0]) {
        ports[0].postMessage(addLinkedNote(data));
        ports[0].close();
        return;
      }
      // Commit the active text field before the parent decides whether it
      // can leave. The port delivers its dirty signal before exit-ready.
      if (data === "prepare-exit") {
        editor.stopEditing();
        port.postMessage("exit-ready");
        return;
      }
      if (data?.type === "stamp") {
        editor.stopEditing();
        editor.setTool("select");
        const size = { w: 64, h: 64 };
        const spot = editor.findFreeSpot(size);
        const id = editor.create(
          {
            ...textDefaults(),
            ...spot,
            ...size,
            fontSize: 48,
            text: plainToRichText(data.value),
          },
          { select: true },
        );
        stamp = { id, ...spot };
        return;
      }
      if (data?.type === "room-guide") {
        if (!data.active) {
          if (previousGuideCamera) {
            editor.setChromeHidden(false);
            editor.setCamera(previousGuideCamera, { animate: false });
            previousGuideCamera = undefined;
          }
          return;
        }
        editor.stopEditing();
        previousGuideCamera ??= editor.getCamera();
        editor.setChromeHidden(true);
        const frame = data.frame;
        if (frame) {
          const native = editor.getElement(frame.id);
          const options = { area: "viewport", animate: false, padding: 48, maxZoom: 2 };
          if (native && !editor.isHidden(native)) editor.zoomToFit([native.id], options);
          else editor.zoomToRect({ x: frame.x, y: frame.y, w: frame.w, h: frame.h }, options);
        }
        return;
      }
      if (data?.type === "present") {
        if (data.step === null) {
          editor.setChromeHidden(false);
          if (previousCamera)
            editor.setCamera(previousCamera, { animate: false });
          previousCamera = undefined;
          return;
        }
        if (!previousCamera) {
          editor.stopEditing();
          previousCamera = editor.getCamera();
          editor.setChromeHidden(true);
        }
        const frames = editor
          .getElements()
          .filter((el) => el.type === "frame" && !editor.isHidden(el))
          .sort((a, b) => a.y - b.y || a.x - b.x);
        const index = Math.max(0, Math.min(data.step, frames.length - 1));
        const frame = frames[index];
        editor.zoomToFit(frame ? [frame.id] : undefined, {
          area: "viewport",
          animate: false,
          padding: 32,
          maxZoom: 2,
        });
        port.postMessage({
          type: "slide",
          index,
          total: frames.length,
          title: frame?.title || "Quadro inteiro",
        });
        return;
      }
      if (data?.type === "image-result") {
        imageRequests.get(data.requestId)?.(data.value);
        return;
      }
      if (data?.type === "image-privacy") {
        personalImages = data.personal === true;
        return;
      }
      if (data?.type === "export-image") {
        void exportImage(data.scope, data.format);
        return;
      }
      if (data?.type === "room-positions") {
        const patches = [];
        for (const { id, x, y, fromX, fromY } of data.moves) {
          const el = editor.getElement(id);
          if (
            !occurrences.has(id) ||
            el?.type !== "shape" ||
            el.shape !== "rect" ||
            el.text !== pageMarker ||
            el.rotation ||
            editor.isHidden(el)
          )
            continue;
          if (el.x === x && el.y === y) continue;
          if (
            el.locked ||
            Math.round(el.x) !== fromX ||
            Math.round(el.y) !== fromY
          )
            continue;
          patches.push({ id, patch: { x, y } });
        }
        // Remote room movements must not become this user's undo steps.
        if (patches.length) {
          if (data.adopt) editor.updateMany(patches);
          else doc.transact(() => editor.updateMany(patches), roomOrigin);
        }
        const accepted = data.moves
          .filter(({ id, x, y }) => {
            const el = editor.getElement(id);
            return el?.x === x && el.y === y;
          })
          .map((m) => m.id);
        port.postMessage({
          type: "room-positions",
          token: data.token,
          accepted,
        });
        return;
      }
      if (data?.type === "room-links") {
        const map = doc.getMap("elements");
        const existing = new Set(
          editor
            .getElements()
            .filter((e) => e.type === "connector")
            .map((e) => JSON.stringify([e.start?.elementId, e.end?.elementId])),
        );
        doc.transact(() => {
          for (const el of data.elements) {
            const from =
                boundShapes.get(el.start.elementId) ?? el.start.elementId,
              to = boundShapes.get(el.end.elementId) ?? el.end.elementId;
            const pair = JSON.stringify([from, to]);
            if (
              map.size >= 10000 ||
              map.has(el.id) ||
              !map.has(from) ||
              !map.has(to) ||
              existing.has(pair)
            )
              continue;
            initialIds.add(el.id);
            existing.add(pair);
            map.set(el.id, {
              ...el,
              start: { ...el.start, elementId: from },
              end: { ...el.end, elementId: to },
            });
          }
        }, roomOrigin);
        return;
      }
      if (data?.type === "room-add") {
        const map = doc.getMap("elements");
        const ids = [];
        let z = 0;
        for (const el of map.values())
          if (Number.isFinite(el.z)) z = Math.max(z, el.z);
        doc.transact(() => {
          for (const el of data.elements) {
            if (
              map.size >= 10000 ||
              map.has(el.id) ||
              boundShapes.has(el.id) ||
              occurrences.has(el.id) ||
              el.type !== "shape"
            )
              continue;
            initialIds.add(el.id);
            map.set(el.id, { ...el, z: ++z });
            ids.push(el.id);
          }
        }, roomOrigin);
        port.postMessage({
          type: "room-add",
          ids,
          skipped: ids.length !== data.elements.length,
        });
        return;
      }
      if (data?.type === "bind-shapes") {
        for (const [id, local] of data.pairs) boundShapes.set(id, local);
        return;
      }
      if (data?.type === "room-shapes") {
        const matches = (el, b) =>
          el?.type === "shape" &&
          el.shape === b.kind &&
          !el.rotation &&
          el.x === b.x &&
          el.y === b.y &&
          el.w === b.w &&
          el.h === b.h;
        const patches = [];
        for (const { from, next } of data.moves) {
          const el = editor.getElement(boundShapes.get(from.id) ?? from.id);
          if (
            !matches(el, from) ||
            el.locked ||
            editor.isHidden(el) ||
            occurrences.has(from.id)
          )
            continue;
          const { x, y, w, h } = next;
          patches.push({ id: el.id, patch: { x, y, w, h } });
        }
        if (patches.length) {
          // Explicit conflict resolution belongs to the local undo stack and draft.
          if (data.token) editor.updateMany(patches);
          else doc.transact(() => editor.updateMany(patches), roomOrigin);
        }
        const rows = data.moves
          .map((m) => m.next)
          .filter((next) =>
            matches(
              editor.getElement(boundShapes.get(next.id) ?? next.id),
              next,
            ),
          );
        port.postMessage({ type: "room-shapes", rows, token: data.token });
        return;
      }
      if (data?.type === "shape-review") {
        const rows = [];
        const bound = new Set(boundShapes.values());
        const fresh = editor
          .getElements()
          .filter(
            (el) =>
              el.type === "shape" &&
              ["rect", "ellipse"].includes(el.shape) &&
              !initialIds.has(el.id) &&
              !bound.has(el.id) &&
              !occurrences.has(el.id),
          );
        const live = new Set(data.ids);
        for (const id of [...data.ids, ...fresh.map((el) => el.id)]) {
          const el = editor.getElement(boundShapes.get(id) ?? id);
          if (
            !el ||
            occurrences.has(id) ||
            el.type !== "shape" ||
            el.rotation ||
            editor.isHidden(el)
          )
            continue;
          rows.push({
            id,
            fresh: !live.has(id),
            fill:
              typeof el.fill === "string"
                ? el.fill.slice(0, 7).toLowerCase()
                : "",
            kind: el.shape,
            x: el.x,
            y: el.y,
            w: el.w,
            h: el.h,
            rotation: 0,
          });
        }
        const aliases = new Map(
          [...boundShapes].map(([id, local]) => [local, id]),
        );
        const links = editor
          .getElements()
          .filter(
            (e) =>
              e.type === "connector" &&
              !initialIds.has(e.id) &&
              !editor.isHidden(e),
          )
          .map((e) => ({
            from: aliases.get(e.start?.elementId) ?? e.start?.elementId,
            to: aliases.get(e.end?.elementId) ?? e.end?.elementId,
          }));
        port.postMessage({ type: "shape-review", rows, links });
        return;
      }
      if (data === "page-positions") {
        const rows = [];
        for (const id of occurrences) {
          const el = editor.getElement(id);
          if (
            el?.type === "shape" &&
            el.shape === "rect" &&
            el.text === pageMarker &&
            !el.rotation &&
            !editor.isHidden(el)
          )
            rows.push({ id, x: el.x, y: el.y, locked: !!el.locked });
        }
        port.postMessage({ type: "page-positions", rows });
        return;
      }
      if (data === "find-items") {
        stopFind();
        doc.on("update", scheduleFind);
        finding = true;
        publishFind();
        return;
      }
      if (data === "find-close") {
        stopFind();
        return;
      }
      if (data === "locate-pending-image") {
        const el = pendingImage && editor.getElement(pendingImage);
        if (
          !el ||
          el.type !== "image" ||
          el.locked ||
          el.groupId ||
          editor.isHidden(el)
        ) {
          port.postMessage({ type: "pending-image", available: false });
          return;
        }
        editor.stopEditing();
        editor.setTool("select");
        editor.zoomToFit([el.id], {
          animate: false,
          area: "viewport",
          padding: 52,
          maxZoom: 1.3,
        });
        editor.select([el.id]);
        window.focus();
        return;
      }
      if (data?.type === "locate") {
        const el = editor.getElement(data.id);
        if (
          el &&
          !editor.isHidden(el) &&
          (!data.sticky || el.type === "sticky")
        ) {
          if (data.select === true) {
            editor.stopEditing();
            editor.setTool("select");
            editor.select([el.id]);
          }
          editor.zoomToFit([el.id], {
            animate: false,
            area: "viewport",
            padding: 34,
            maxZoom: 1.3,
          });
        } else if (data.sticky) port.postMessage("missing-card");
        return;
      }
      if (data?.type === "page-motion" && occurrences.has(data.id)) {
        const el = editor.getElement(data.id);
        if (
          !el ||
          editor.isHidden(el) ||
          el.type !== "shape" ||
          el.shape !== "rect" ||
          el.text !== pageMarker ||
          el.rotation
        )
          return;
        if (typeof data.locked === "boolean") {
          editor.update(el.id, { locked: data.locked });
          return;
        }
        const { dx, dy } = data;
        if (el.locked || ![dx, dy].every(Number.isFinite)) return;
        const scale = data.keyboard ? 1 : editor.getCamera().zoom;
        editor.moveBy([{ id: el.id, dx: dx / scale, dy: dy / scale }]);
        return;
      }
      if (data?.type === "room-pages") {
        const map = doc.getMap("elements");
        // Room cards and drawing deltas can arrive in either order. In a
        // shared drawing only the inserter writes geometry. A receiving
        // client registers the card ID for watchPages, never an independent
        // Yjs value that could overwrite the author's position or lock.
        if (session) {
          for (const { id } of data.elements) {
            occurrences.add(id);
            initialIds.add(id);
          }
          unwatch?.();
          unwatch = watchPages(editor, core);
          scheduleFind();
          return;
        }
        let z = 0;
        for (const el of map.values())
          if (Number.isFinite(el.z)) z = Math.max(z, el.z);
        doc.transact(() => {
          for (const slot of data.elements) {
            if (
              map.has(slot.id) ||
              map.size >= 10000 ||
              boundShapes.has(slot.id)
            ) {
              port.postMessage("page-conflict");
              continue;
            }
            initialIds.add(slot.id);
            occurrences.add(slot.id);
            map.set(slot.id, {
              ...slot,
              z: ++z,
              locked: false,
              text: pageMarker,
              frameId: null,
            });
          }
        }, roomOrigin);
        unwatch?.();
        unwatch = watchPages(editor, core);
        return;
      }
      if (data?.type === "place-page") {
        const slot = data.element;
        const map = doc.getMap("elements");
        const current = map.get(slot.id);
        if (
          current
            ? current.type !== "shape" ||
              current.shape !== "rect" ||
              current.text !== pageMarker ||
              current.rotation ||
              editor.isHidden(current)
            : map.size >= 10000
        ) {
          port.postMessage("page-conflict");
          return;
        }
        const source = occurrences.has(data.beside)
          ? map.get(data.beside)
          : null;
        const beside =
          source && !editor.isHidden(source) && source.text === pageMarker;
        occurrences.add(slot.id);
        if (!current) {
          let z = 0;
          for (const el of map.values())
            if (Number.isFinite(el.z)) z = Math.max(z, el.z);
          // The private drawing may have moved the source or filled the
          // shared position. Keep its geometry inside this isolated editor.
          const near = beside
            ? {
                x: source.x + source.w + 24 + slot.w / 2,
                y: source.y + source.h / 2,
              }
            : { x: slot.x + slot.w / 2, y: slot.y + slot.h / 2 };
          const position = editor.findFreeSpot(slot, { near, gap: 12 });
          const insert = () =>
            map.set(slot.id, {
              ...slot,
              ...position,
              z: z + 1,
              locked: false,
              text: pageMarker,
              frameId: null,
            });
          // Do not create a recovery copy for an unchanged shared placement.
          if (slot.x === position.x && slot.y === position.y)
            doc.transact(insert, roomOrigin);
          else insert();
        }
        unwatch?.();
        unwatch = watchPages(editor, core);
        editor.zoomToFit(
          beside && innerWidth >= 760 ? [source.id, slot.id] : [slot.id],
          {
            animate: false,
            area: "viewport",
            padding: 34,
            maxZoom: 1.3,
          },
        );
        return;
      }
      if (data?.type === "focus-page" && occurrences.has(data.id)) {
        const el = editor.getElement(data.id);
        if (el && !editor.isHidden(el))
          editor.zoomToFit([data.id], {
            animate: false,
            area: "viewport",
            padding: 34,
            maxZoom: 1.3,
          });
        return;
      }
      const checkpoint = data === "checkpoint";
      if (!checkpoint && data !== "save") return;
      if (checkpoint) changed = false;
      if (reading) {
        port.postMessage(checkpoint ? "checkpoint-failed" : "image-busy");
        return;
      }
      if (!checkpoint) editor.stopEditing();
      let bytes;
      try {
        bytes = snapshot(doc);
      } catch {
        port.postMessage(checkpoint ? "checkpoint-failed" : "snapshot-failed");
        return;
      }
      changed = false;
      port.postMessage(
        {
          type: checkpoint ? "checkpoint" : "file",
          count: doc.getMap("elements").size,
          bytes,
        },
        [bytes.buffer],
      );
    };
    const id = requestAnimationFrame(() => {
      editor.zoomToFit(undefined, { animate: false, maxZoom: 1, padding: 50 });
      port.postMessage("ready");
    });
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("dragover", dragLink, true);
      window.removeEventListener("drop", dragLink, true);
      window.removeEventListener("keydown", findShortcut, true);
      stopFind();
      stopNotes();
      host.reviewNotes = undefined;
      doc.off("update", dirty);
      unwatch?.();
      disconnect?.();
    };
  }, [editor, store]);
  return null;
}
// Retain Freero's tool lifecycle, shape geometry, shortcuts and library.
const modules = getModules();
const shapeTool = modules["features/shape/tool.tsx"].default;
const { ShapeIcon } = require("./features/shape/lib/ShapeIcon");
const {
  SHAPE_KINDS,
  LIBRARY_PANEL_ID,
} = require("./features/shape/lib/constants");
// Only presentation metadata in this sandbox changes. Persisted kinds and
// enabled sets still belong to Freero, including the original search terms.
const { SHAPE_SETS } = require("./features/shape/lib/library");
const flowchartLabels = {
  rect: "Processo|etapa ação tarefa",
  diamond: "Decisão|losango condição sim não",
  terminator: "Início ou fim|terminal começar encerrar",
  parallelogram: "Entrada ou saída|dados",
  document: "Documento|relatório",
  multiDocument: "Vários documentos|relatórios",
  predefinedProcess: "Processo predefinido|subrotina função",
  manualInput: "Entrada manual|teclado",
  manualOperation: "Operação manual|tarefa",
  hexagon: "Preparação|inicialização",
  delay: "Espera|atraso",
  display: "Exibição|tela saída",
  cylinder: "Banco de dados|base de dados disco armazenamento",
  storedData: "Dados armazenados|armazenamento",
  internalStorage: "Memória interna|armazenamento interno",
  ellipse: "Na mesma página|referência conector",
  offPageRef: "Em outra página|referência conector",
  merge: "Unir|junção combinar",
  triangle: "Extrair|dividir",
  collate: "Agrupar|intercalar",
  sort: "Ordenar|classificar",
  loopLimit: "Limite do ciclo|repetição",
  punchedCard: "Cartão perfurado",
  punchedTape: "Fita perfurada",
  summingJunction: "Junção E|soma",
  orJunction: "Junção OU",
};
for (const set of SHAPE_SETS) {
  for (const item of set.shapes) {
    const translation = set.id === "flowchart" && flowchartLabels[item.kind];
    const [label, aliases = ""] = translation
      ? translation.split("|")
      : [item.label];
    const words = [item.label, item.keywords, label, aliases, set.label].join(
      " ",
    );
    item.keywords = words + " " + words.normalize("NFD").replace(/\p{M}/gu, "");
    item.label = label;
  }
}
const labels = Object.fromEntries(SHAPE_KINDS.map((s) => [s.kind, s.label]));
Object.assign(labels, {
  terminator: "Início ou fim",
  manualInput: "Entrada manual",
  delay: "Espera",
});
const sections = [
  [
    "Básicas",
    [
      "rect",
      "roundRect",
      "ellipse",
      "diamond",
      "triangle",
      "star",
      "pentagon",
      "hexagon",
      "octagon",
      "parallelogram",
      "trapezoid",
      "cross",
    ],
  ],
  [
    "Fluxos e símbolos",
    [
      "terminator",
      "predefinedProcess",
      "document",
      "cylinder",
      "manualInput",
      "delay",
      "arrowRight",
      "arrowLeft",
      "chevron",
      "speech",
      "callout",
      "cloud",
    ],
  ],
];
// These shortcuts only change routing and end caps. Keep Freero's
// connector lifecycle, snapping, stroke preferences and undo handling.
const quickLines = [
  ["Linha reta", "Linha", "straight", "none", "M4 20L20 4"],
  ["Seta reta", "Seta", "straight", "arrow", "M4 20L20 4M11 4H20V13"],
  [
    "Seta em cotovelo",
    "Cotovelo",
    "elbow",
    "arrow",
    "M3 19H10V6H21M17 2L21 6L17 10",
  ],
  [
    "Seta curva",
    "Curva",
    "curved",
    "arrow",
    "M3 19C14 19 7 6 21 6M17 2L21 6L17 10",
  ],
];
function ShapePalette({ editor }) {
  const { kind = "rect" } = useToolOptions(shapeTool.id);
  const [preview, setPreview] = useState(null);
  const [compact, setCompact] = useState(false);
  const select = (id) => editor.setToolOptions(shapeTool.id, { kind: id });
  const keys = (event) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll('[role="radio"]'),
    );
    const index = items.indexOf(event.target);
    if (index < 0) return;
    const columns = getComputedStyle(
      event.target.parentElement,
    ).gridTemplateColumns.split(" ").length;
    const offset = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowUp: -columns,
      ArrowDown: columns,
      Home: -index,
      End: items.length - 1 - index,
    }[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const next = items[(index + offset + items.length) % items.length];
    select(next.dataset.kind);
    next.focus();
  };
  return (
    <div className="om-shapes" data-compact={compact}>
      {compact && (
        <button
          className="om-shape-current"
          type="button"
          aria-expanded="false"
          onClick={(event) => {
            const root = event.currentTarget.parentElement;
            setCompact(false);
            if (!event.detail)
              requestAnimationFrame(() =>
                root.querySelector('[aria-checked="true"]')?.focus(),
              );
          }}
        >
          <ShapeIcon kind={kind} size={22} strokeWidth={1.7} />
          {labels[kind] ?? "Forma"}
          <span>Trocar forma</span>
          <ChevronUp size={16} />
        </button>
      )}
      <div className="om-lines" role="group" aria-label="Linhas e conectores">
        {quickLines.map(([name, label, routing, endCap, path]) => (
          <button
            type="button"
            key={name}
            title={name}
            aria-label={name}
            onClick={() => {
              editor.setToolOptions("connector", {
                routing,
                startCap: "none",
                endCap,
              });
              editor.setTool("connector");
            }}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d={path} />
            </svg>
            {label}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Formas" onKeyDown={keys}>
        {sections.map(([title, kinds], i) => (
          <div key={title}>
            <div className="om-shape-heading">
              <strong>{title}</strong>
              {!i && <span>{labels[preview ?? kind]}</span>}
            </div>
            <div className="om-shape-grid">
              {kinds.map((id) => (
                <button
                  key={id}
                  data-kind={id}
                  type="button"
                  role="radio"
                  title={labels[id]}
                  aria-label={labels[id]}
                  aria-checked={kind === id}
                  tabIndex={
                    kind === id || (!labels[kind] && id === "rect") ? 0 : -1
                  }
                  onPointerEnter={() => setPreview(id)}
                  onPointerLeave={() => setPreview(null)}
                  onFocus={() => setPreview(id)}
                  onBlur={() => setPreview(null)}
                  onClick={(event) => {
                    select(id);
                    if (
                      event.detail &&
                      event.currentTarget.closest(
                        '.fr-board[data-fr-layout^="phone"]',
                      )
                    ) {
                      setPreview(null);
                      setCompact(true);
                    }
                  }}
                >
                  <ShapeIcon kind={id} size={26} strokeWidth={1.7} />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="fr-shape-options__more"
        onClick={() => editor.openDock(LIBRARY_PANEL_ID)}
      >
        <LibraryBig size={17} />
        Mais formas
      </button>
    </div>
  );
}
const shapePanel = modules["features/shape/panel.tsx"].default;
function ShapeLibrary(props) {
  const { editor } = props;
  function navigateResults(event) {
    if (
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const input = event.currentTarget.querySelector(
      ".fr-shape-lib__search input",
    );
    if (!input) return;
    const tiles = Array.from(
      event.currentTarget.querySelectorAll(".fr-shape-lib__tile:enabled"),
    );
    if (!tiles.length) return;
    const index = tiles.indexOf(event.target);
    if (event.target !== input && index === -1) return;
    if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      event.stopPropagation();
      if (tiles.length === 1 && input.value.trim() && !event.repeat)
        tiles[0].click();
      return;
    }
    if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.stopPropagation();
    event.preventDefault();
    const next = index + (event.key === "ArrowUp" ? -1 : 1);
    (tiles[next] ?? input).focus();
  }
  function afterInsert(event) {
    if (
      !event.target.closest(".fr-shape-lib__tile") ||
      !event.currentTarget.closest('.fr-board[data-fr-layout^="phone"]')
    )
      return;
    const [id] = editor.getSelection();
    if (!id || editor.getElement(id)?.type !== "shape") return;
    editor.openDock(null);
    editor.setTool("select");
  }
  return (
    <div
      style={{ display: "contents" }}
      onClick={afterInsert}
      onKeyDown={navigateResults}
    >
      <shapePanel.Component {...props} />
    </div>
  );
}
const features = collectFeatures({
  ...modules,
  "features/shape/panel.tsx": {
    default: { ...shapePanel, Component: ShapeLibrary },
  },
  "features/shape/tool.tsx": {
    default: { ...shapeTool, Options: ShapePalette },
  },
  "features/orgmap/feature.ts": {
    default: { name: "orgmap", description: "Documento local", owns: [] },
  },
  "features/orgmap/tool.tsx": { default: noteTool },
  "features/orgmap/commands.ts": {
    default: [
      {
        id: "orgmap.notesPage",
        menuSection: "collaborate",
        label: "Criar página a partir das notas",
        icon: FilePlus2,
        menus: ["context"],
        when(editor) {
          const keys = editor.getSelection();
          return (
            !!host.reviewNotes &&
            !document.documentElement.dataset.history &&
            keys.length > 0 &&
            keys.length <= 12 &&
            keys.every((id) => {
              const el = editor.getElement(id);
              return el?.type === "sticky" && !editor.isHidden(el);
            })
          );
        },
        run(editor) {
          host.reviewNotes?.(editor.getSelection());
        },
      },
      {
        id: "orgmap.linkedNote",
        menuSection: "collaborate",
        label: "Criar nota ligada",
        icon: ArrowRight,
        menus: ["context"],
        when(editor) {
          const keys = editor.getSelection();
          if (
            keys.length !== 1 ||
            occurrences.has(keys[0]) ||
            document.documentElement.dataset.history
          )
            return false;
          const item = editor.getElement(keys[0]);
          return (
            item &&
            ["sticky", "shape", "text"].includes(item.type) &&
            !item.locked &&
            !item.groupId &&
            !editor.isHidden(item) &&
            editor.mayAdd("sticky") &&
            editor.mayAdd("connector")
          );
        },
        run(editor) {
          const [id] = editor.getSelection();
          if (id) port.postMessage({ type: "branch-open", id });
        },
      },
    ],
  },
  "features/orgmap/panel.tsx": {
    default: [
      {
        id: "orgmap.noteSelection",
        slot: "screen-overlay",
        order: 3,
        Component: NoteSelection,
      },
      {
        id: "orgmap.viewTrail",
        slot: "bottom-right",
        order: 2,
        Component: ViewTrail,
      },
      {
        id: "orgmap.native",
        slot: "screen-overlay",
        order: 1,
        Component: Bridge,
      },
    ],
  },
});
function load(event) {
  if (
    event.source !== parent ||
    event.data !== "native-init" ||
    !event.ports[0]
  )
    return;
  window.removeEventListener("message", load);
  port = event.ports[0];
  port.onmessage = ({ data, ports }) => {
    if (data.history) {
      host.board.role = "viewer";
      document.documentElement.dataset.history = "true";
    }
    session = data.bytes ? ports[0] : undefined;
    host.managedImages = data.managedImages === true;
    occurrences = new Set(data.pages);
    for (const [name, color] of Object.entries(data.theme ?? {})) {
      if (/^[a-z-]{2,24}$/.test(name) && /^#[0-9a-f]{6}$/i.test(color))
        document.documentElement.style.setProperty("--om-" + name, color);
    }
    const doc = new Y.Doc();
    try {
      if (data.bytes) {
        Y.applyUpdate(doc, data.bytes);
        const unrelated =
          doc.share.size > 0 &&
          !doc.share.has("elements") &&
          !doc.share.has("settings");
        const map = doc.getMap("elements");
        if (
          unrelated ||
          map.size > 10000 ||
          doc.store.pendingStructs ||
          doc.store.pendingDs
        )
          throw Error();
        for (const [id, el] of map) {
          if (
            el?.id !== id ||
            typeof el.type !== "string" ||
            ![el.x, el.y, el.w, el.h].every(Number.isFinite)
          )
            throw Error();
        }
      } else {
        const map = doc.getMap("elements");
        for (const el of data.elements) {
          if (el.type === "sticky") el.text = plainToRichText(el.text);
          if (occurrences.has(el.id)) {
            el.locked = false;
            el.text = pageMarker;
          }
          map.set(el.id, el);
        }
      }
      const initialState = Y.encodeStateAsUpdate(doc);
      if (data.seedOnly && !data.bytes) {
        port.postMessage({ type: "seed", bytes: initialState }, [
          initialState.buffer,
        ]);
        return;
      }
      createRoot(document.getElementById("root")).render(
        <BoardEngine
          host={host}
          features={features}
          initialState={initialState}
        />,
      );
    } catch {
      port.postMessage("failed");
    } finally {
      doc.destroy();
    }
  };
  port.postMessage("init");
}
window.addEventListener("message", load);
