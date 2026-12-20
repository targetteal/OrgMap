import { drawingFrames } from "./BoardFreeroWarm";

export async function unpackDrawingEngine(
  bytes: ArrayBuffer,
  expected: { bytes: number; htmlBytes: number; sha256: string },
) {
  const invalid = new Error("Pacote de desenho incompleto ou incompatível");
  if (bytes.byteLength !== expected.bytes) throw invalid;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  if (hex !== expected.sha256) throw invalid;
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const page = await new Response(stream).arrayBuffer();
  if (page.byteLength !== expected.htmlBytes) throw invalid;
  return new TextDecoder("utf-8", { fatal: true }).decode(page);
}

// Share only the static engine HTML. Every mount owns its iframe and documents.
export function drawingEngineLoader(fetchEngine: () => Promise<string>) {
  let engine: Promise<string> | undefined;
  return () => {
    engine ??= fetchEngine().catch((error) => {
      engine = undefined;
      throw error;
    });
    return engine;
  };
}

export const loadDrawingEngine = import.meta.env
  ? drawingEngineLoader(async () => {
      const [{ default: url }, { default: manifest }] = await Promise.all([
        import("./BoardFreero/native.bundle.bin?url"),
        import("./BoardFreero/native.manifest.json"),
      ]);
      const response = await fetch(url, { credentials: "omit" });
      if (!response.ok) throw Error("Motor de desenho indisponível");
      return unpackDrawingEngine(await response.arrayBuffer(), manifest);
    })
  : undefined;

const frames = drawingFrames(() => loadDrawingEngine!());
export function warmDrawingEngine() {
  if (loadDrawingEngine) frames.warm();
}
export const mountDrawingEngine = frames.mount;
