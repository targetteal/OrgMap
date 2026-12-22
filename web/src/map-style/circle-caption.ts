/** Where a circle's count line goes. The band above a circle's children holds
 * its name; the count takes the larger free part of that band, above or below
 * the name as actually drawn, and is left out when it cannot be read. */
export type CaptionCircle = { x: number; y: number; r: number; band: number };
export type Caption = { x: number; y: number; font: number; text: string };
/** Vertical extent of the name within `half` of the circle's centre line. */
export type NameShape = { top: (half: number) => number; bottom: (half: number) => number };
/** Readable floor shared with every map name (DESIGN.md). */
export const CAPTION_MIN_PX = 7.5;
/** Count lines (central baseline) reach .69em above and below their middle, measured. */
const HALF_LINE = .7;

/** A straight name (centred lines or a tag): the same top and bottom everywhere. */
export const boxName = (top: number, bottom: number): NameShape => ({ top: () => top, bottom: () => bottom });

/** A name curved along the top of the circle. The arc drops toward its ends,
 * so the lowest point under a centred caption depends on how wide it is. */
export function arcName(circle: CaptionCircle, font: number, screenScale: number, nameWidthEm: number): NameShape {
  const baseline = circle.r - Math.max(3 / screenScale, circle.r * .025) - font * .78;
  const reach = baseline * Math.sin(Math.min(Math.PI / 2, nameWidthEm * font / 2 / baseline));
  const at = (half: number) => circle.y - Math.sqrt(Math.max(0, baseline * baseline - Math.min(half, reach) ** 2));
  // Glyphs rise ≈ 1em outward from the baseline and their boxes reach .35em inward.
  return { top: () => circle.y - baseline - font, bottom: half => at(half) + font * .35 };
}

/** Largest readable caption among `texts` (longest first) above or below the name, or null. */
export function placeCaption(circle: CaptionCircle, name: NameShape, texts: string[], width: (text: string) => number, screenScale: number, maxPx = 11): Caption | null {
  const pad = 2 / screenScale;
  const edge = circle.y - circle.r + Math.max(3 / screenScale, circle.r * .025);
  const children = circle.y - circle.r + circle.band;
  for (const text of texts) {
    const em = Math.max(1, width(text));
    let best: Caption | null = null;
    for (const side of ["above", "below"] as const) {
      // The caption's width decides how low the arc reaches under it: settle in a few rounds.
      let font = maxPx / screenScale, y = 0, fits = false;
      for (let round = 0; round < 6; round++) {
        const half = em * font / 2;
        const top = side === "above" ? edge : name.bottom(half) + pad, bottom = side === "above" ? name.top(half) - pad : children - pad;
        if (bottom <= top) { fits = false; break; }
        y = (top + bottom) / 2;
        const dy = Math.abs(y - circle.y), chord = dy < circle.r ? 2 * Math.sqrt(circle.r * circle.r - dy * dy) * .8 : 0;
        const next = Math.min(font, (bottom - top) / (2 * HALF_LINE), chord / em);
        // Only ever shrinks: each round measured the arc under a caption at least this wide.
        const settled = next >= font * .999;
        font = next; fits = true;
        if (settled) break;
      }
      if (fits && font * screenScale >= CAPTION_MIN_PX && (!best || font > best.font)) best = { x: circle.x, y, font, text };
    }
    if (best) return best;
  }
  return null;
}

export type CircleTally = { roles: number; circles: number; people: number };
/** Count lines from the most complete to the shortest, without zero parts. */
export function tallyTexts(tally: CircleTally, parts: (keyof CircleTally)[], nouns: Record<keyof CircleTally, [string, string]>): string[] {
  const words = parts.filter(part => tally[part] > 0).map(part => `${tally[part]} ${nouns[part][tally[part] === 1 ? 0 : 1]}`);
  const texts: string[] = [];
  for (let n = words.length; n > 0; n--) texts.push(words.slice(0, n).join(" · "));
  return texts;
}
