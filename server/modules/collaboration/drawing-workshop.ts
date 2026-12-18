import { createHash } from "node:crypto";
import * as Y from "yjs";

type Element = {
  id: string; type: string; x: number; y: number; w: number; h: number;
  frameId?: string; text?: string; title?: string; hidden?: boolean;
};

function workshopId(room: string, raw: string) {
  if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(raw)) return raw;
  const hash = createHash("sha256").update(JSON.stringify([room, raw])).digest("hex");
  return [hash.slice(0, 8), hash.slice(8, 12), "8" + hash.slice(13, 16),
    "8" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
}

function plainLabel(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
  return value.slice(0, 8192)
    .replace(/<br\s*\/?\s*>|<\/(?:p|li|div)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&([a-z0-9#]+);/gi, (full, key) => entities[key.toLowerCase()] ?? full)
    .replace(/[\x00-\x1f]+/g, " ").trim().slice(0, max);
}

export function drawingWorkshop(bytes: Buffer | null, room: string) {
  const doc = new Y.Doc();
  try {
    if (bytes) Y.applyUpdate(doc, bytes);
    const elements = [...doc.getMap<Element>("elements").values()].filter(el => !el.hidden);
    const frames = elements.filter(el => el.type === "frame" && el.w > 0 && el.h > 0)
      .map(el => ({
        id: workshopId(room, el.id), drawingElementId: el.id,
        name: plainLabel(el.title, 120) || "Moldura",
        x: el.x, y: el.y, width: el.w, height: el.h,
      })).sort((a, b) => a.width * a.height - b.width * b.height || a.id.localeCompare(b.id));
    const notes = elements.filter(el => el.type === "sticky").map(el => {
      const x = el.x + el.w / 2, y = el.y + el.h / 2;
      const frame = frames.find(f => f.drawingElementId === el.frameId) ??
        frames.find(f => x >= f.x && x <= f.x + f.width && y >= f.y && y <= f.y + f.height);
      return {
        id: workshopId(room, el.id), drawingElementId: el.id, x: el.x, y: el.y,
        body: plainLabel(el.text, 300), area: frame?.id ?? "",
      };
    });
    return { frames, notes };
  } finally {
    doc.destroy();
  }
}
