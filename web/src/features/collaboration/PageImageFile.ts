import type { Editor, Range } from "@tiptap/core";
import {
  maxPagePngBytes,
  readPagePng,
  type ImageCrop,
} from "../../../../packages/contracts/page-image";

export const pageImageFiles = "image/png,image/jpeg,image/webp";
export const imageError = "Escolha uma imagem PNG, JPEG ou WebP de até 8 MB.";

export function choosePageImage(apply: (file: File) => void) {
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = pageImageFiles;
  picker.onchange = () => {
    if (picker.files?.[0]) apply(picker.files[0]);
  };
  picker.click();
}

export async function pageImageSource(file: File) {
  if (
    !pageImageFiles.split(",").includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw Error(imageError);
  if (file.type === "image/png" && file.size <= maxPagePngBytes) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let str = "";
    for (const value of bytes) str += String.fromCharCode(value);
    const src = "data:image/png;base64," + btoa(str);
    if (readPagePng(src)) return src;
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    let scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    for (let tries = 0; tries < 12; tries++) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/png");
      if (readPagePng(src)) return src;
      scale *= Math.min(
        0.91,
        Math.sqrt((maxPagePngBytes * 4) / 3 / src.length),
      );
    }
    throw Error();
  } finally {
    bitmap.close();
  }
}

export function loadPageImage(editor: Editor, range: Range, file?: File) {
  if (!editor.isEditable || editor.isDestroyed) return false;
  const original = editor.state.doc;
  const notify = editor.extensionManager.extensions.find(
    (ext) => ext.name === "pageImage",
  )?.options.notify;
  const apply = async (picked: File) => {
    try {
      const src = await pageImageSource(picked);
      if (editor.isDestroyed || !editor.isEditable) return;
      if (editor.state.doc !== original)
        return notify?.(
          "O conteúdo mudou. Escolha novamente onde inserir a imagem.",
        );
      if (
        !editor
          .chain()
          .focus()
          .insertContentAt(range, {
            type: "pageImage",
            attrs: { src, imageId: crypto.randomUUID() },
          })
          .run()
      ) {
        notify?.("Não foi possível inserir a imagem aqui.");
      }
    } catch {
      if (!editor.isDestroyed) notify?.(imageError);
    }
  };
  if (file) void apply(file);
  else choosePageImage(apply);
  return true;
}

// Export only pixels inside the visible crop. The original stays in the editor.
export function visiblePageImage(
  img: HTMLImageElement,
  [x, y, w, h]: ImageCrop,
) {
  const canvas = document.createElement("canvas");
  const width = img.naturalWidth,
    height = img.naturalHeight;
  if (!width || !height) throw Error();
  canvas.width = Math.max(1, Math.round((width * w) / 100));
  canvas.height = Math.max(1, Math.round((height * h) / 100));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error();
  ctx.drawImage(
    img,
    (width * x) / 100,
    (height * y) / 100,
    (width * w) / 100,
    (height * h) / 100,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas;
}
