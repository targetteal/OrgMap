export const maxPagePngBytes = 96_000;

export function readPagePng(src: unknown) {
  if (typeof src !== "string" || src.length > (maxPagePngBytes * 4) / 3 + 22)
    return;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!match || match[1].length % 4) return;
  try {
    const bytes = atob(match[1]);
    if (
      btoa(bytes) !== match[1] ||
      bytes.length < 41 ||
      !bytes.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")
    )
      return;
    const size = (at: number) =>
      bytes.charCodeAt(at) * 16777216 +
      bytes.charCodeAt(at + 1) * 65536 +
      bytes.charCodeAt(at + 2) * 256 +
      bytes.charCodeAt(at + 3);
    const width = size(16);
    const height = size(20);
    if (width < 1 || height < 1 || width * height > 4_000_000) return;
    return { src, bytes, width, height };
  } catch {
    return;
  }
}

// Coordinates are percentages of the original PNG. Cropping never rewrites its pixels.
export type ImageCrop = [number, number, number, number];
export const fullImage: ImageCrop = [0, 0, 100, 100];

export function readImageCrop(raw: unknown): ImageCrop | undefined {
  if (raw == null) return [...fullImage];
  if (typeof raw !== "string" || raw.length > 64) return;
  try {
    const parts = JSON.parse(raw);
    if (
      !Array.isArray(parts) ||
      parts.length !== 4 ||
      !parts.every(
        (n) =>
          typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100,
      )
    )
      return;
    const [x, y, w, h] = parts;
    if (w < 5 || h < 5 || x + w > 100.000001 || y + h > 100.000001) return;
    return [x, y, w, h];
  } catch {
    return;
  }
}

export function validImageHref(href: unknown): href is string {
  if (
    typeof href !== "string" ||
    href.length > 2000 ||
    /[\x00-\x20]/.test(href)
  )
    return false;
  try {
    const url = new URL(href);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function validPageImageAttrs(attrs: Record<string, unknown>) {
  const { src, alt, align, widthPct, caption, crop, cropPng, href, imageId } =
    attrs;
  return (
    !!readPagePng(src) &&
    typeof alt === "string" &&
    alt.length <= 240 &&
    !alt.includes("\0") &&
    (align == null ||
      align === "left" ||
      align === "center" ||
      align === "right") &&
    (widthPct == null ||
      (typeof widthPct === "number" &&
        Number.isFinite(widthPct) &&
        widthPct >= 10 &&
        widthPct <= 100)) &&
    (caption == null ||
      (typeof caption === "string" &&
        caption.length <= 1000 &&
        !caption.includes("\0"))) &&
    (href == null || validImageHref(href)) &&
    (imageId == null ||
      (typeof imageId === "string" &&
        /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(imageId))) &&
    (cropPng == null || (crop != null && !!readPagePng(cropPng))) &&
    !!readImageCrop(crop)
  );
}

export const pageImageAttrs = {
  src: { default: "" },
  alt: { default: "" },
  imageId: { default: null },
  caption: { default: null },
  widthPct: { default: null },
  align: { default: null },
  crop: { default: null },
  cropPng: { default: null },
  href: { default: null },
};
