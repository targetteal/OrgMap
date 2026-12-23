export const reviewRoot = "pageReviews";
export const reviewLimit = 400;
export type Review = {
  author: string;
  time: number;
  kind:
    | "comment"
    | "suggest"
    | "reply"
    | "resolve"
    | "reopen"
    | "accept"
    | "reject";
  thread: string;
  text: string;
  quote: string;
  start: string;
  end: string;
};
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export function readReview(raw: unknown): Review | undefined {
  if (typeof raw !== "string" || raw.length > 10000) return;
  try {
    const v = JSON.parse(raw);
    if (
      !v ||
      Object.getPrototypeOf(v) !== Object.prototype ||
      Object.keys(v).length !== 8 ||
      typeof v.author !== "string" ||
      !uuid.test(v.author) ||
      typeof v.thread !== "string" ||
      !uuid.test(v.thread) ||
      !Number.isSafeInteger(v.time) ||
      v.time < 0 ||
      v.time > 8640000000000000 ||
      ![
        "comment",
        "suggest",
        "reply",
        "resolve",
        "reopen",
        "accept",
        "reject",
      ].includes(v.kind) ||
      typeof v.text !== "string" ||
      v.text.length > 2000 ||
      typeof v.quote !== "string" ||
      v.quote.length > 1000 ||
      ![v.start, v.end].every(
        (p) =>
          typeof p === "string" &&
          p.length <= 128 &&
          /^[a-zA-Z0-9+/]*={0,2}$/.test(p),
      )
    )
      return;
    if (v.kind === "suggest") {
      // Two identical relative positions anchor an insertion. An empty
      // replacement deletes a quoted range. Neither can be a no-op.
      if (
        !v.start ||
        !v.end ||
        /\r/.test(v.text) ||
        (!v.quote && (!v.text || v.start !== v.end))
      )
        return;
    } else {
      if (["comment", "reply"].includes(v.kind) ? !v.text.trim() : !!v.text)
        return;
      if (
        v.quote ? !v.start || !v.end || v.kind !== "comment" : v.start || v.end
      )
        return;
    }
    return v;
  } catch {
    return;
  }
}

// Distinct from encoded Yjs text positions. Keep both endpoints identical.
export function imageReviewId(anchor:Pick<Review,"start"|"end">) {
  if(anchor.start!==anchor.end||!/^imag[a-f0-9]{32}$/i.test(anchor.start))return;
  const id=anchor.start.slice(4);
  return [id.slice(0,8),id.slice(8,12),id.slice(12,16),id.slice(16,20),id.slice(20)].join("-");
}
export function imageReviewAnchor(id:string,caption?:string|null) {
  const key="imag"+id.replaceAll("-","");
  return {start:key,end:key,quote:caption||"Imagem sem legenda"};
}
