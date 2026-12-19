export const maxPagePngBytes = 96_000;

export function readPagePng(src: unknown) {
  if (typeof src !== "string" || src.length > maxPagePngBytes * 4 / 3 + 22)
    return;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!match || match[1].length % 4) return;
  try {
    const bytes = atob(match[1]);
    if (btoa(bytes) !== match[1] || bytes.length < 41 ||
      !bytes.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")) return;
    const size = (at: number) => bytes.charCodeAt(at) * 16777216 +
      bytes.charCodeAt(at + 1) * 65536 + bytes.charCodeAt(at + 2) * 256 + bytes.charCodeAt(at + 3);
    const width = size(16);
    const height = size(20);
    if (width < 1 || height < 1 || width * height > 4_000_000) return;
    return { src, bytes, width, height };
  } catch {
    return;
  }
}
