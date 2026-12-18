import { encode } from "./model";

// Freero renders rich text in foreignObject. Keep the untrusted SVG in an
// image context, never splice iframe markup into a standalone active document.
export function drawingImage(format: "png" | "svg", bytes: unknown) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 24 ||
    bytes.length > 64 * 1024 * 1024
  )
    return;
  if (format === "png") {
    if (![137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b))
      return;
    return new Blob([bytes.slice()], { type: "image/png" });
  }
  const header = new TextDecoder().decode(bytes.subarray(0, 200));
  const dimensions =
    /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="([1-9]\d{0,5})" height="([1-9]\d{0,5})" /.exec(
      header,
    );
  if (!dimensions) return;
  const [, w, h] = dimensions;
  return new Blob(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" href="data:image/svg+xml;base64,`,
      encode(bytes),
      '"/></svg>',
    ],
    { type: "image/svg+xml" },
  );
}
