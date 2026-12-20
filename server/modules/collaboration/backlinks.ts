import { createHash } from "node:crypto";
import * as Y from "yjs";
import type { Ctx } from "../../src/runtime.js";
import { visibleRoomAudience } from "./room-search.js";

import { pagePropertiesRoot } from "../../../packages/contracts/page-properties.js";

function* relatedPages(doc: Y.Doc) {
  for (const entry of doc.getMap<Y.Map<string>>(pagePropertiesRoot).values()) {
    if (!(entry instanceof Y.Map) || entry.get("kind") !== "page") continue;
    const id = entry.get("value");
    if (id) yield id.toLowerCase();
  }
}

// Resolve only the links from rows already authorized by RLS and active plugins.
// A bounded page avoids creating a permanent second copy of private documents.
export function occurrences(
  kind: "page" | "board",
  snapshot: Uint8Array,
  target: string,
  pageTarget = true,
) {
  target = target.toLowerCase();
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snapshot);
    if (kind === "board") {
      const frames = doc.getMap<string>("frames");
      const hits: { cardId?: string; frame?: string }[] = [];
      for (const [cardId, card] of doc.getMap<Y.Map<unknown>>("cards")) {
        const pageId = card.get("pageId");
        if (typeof pageId !== "string" || pageId.toLowerCase() !== target)
          continue;
        const frameId = card.get("frameId");
        hits.push({
          cardId,
          frame: typeof frameId === "string" ? frames.get(frameId) : undefined,
        });
      }
      return hits.sort(
        (a, b) =>
          (a.frame ?? "").localeCompare(b.frame ?? "", "pt-BR", {
            numeric: true,
          }) || a.cardId!.localeCompare(b.cardId!),
      );
    }
    if (pageTarget)
      for (const id of relatedPages(doc)) if (id === target) return [{}];
    for (const node of doc
      .getXmlFragment("default")
      .createTreeWalker(() => true)) {
      if (
        node instanceof Y.XmlElement &&
        node.nodeName === "roomReference" &&
        node.getAttribute("roomId")?.toLowerCase() === target
      )
        return [{}];
    }
    return [];
  } finally {
    doc.destroy();
  }
}
// The query below still selects authorized sources on every request. Retain
// only a digest and a boolean, never a document, title, frame or raw ID.
// A board hit needs its card IDs and frame names, so resolve it from Yjs.
const presence = new Map<string, boolean>();
const maxEntries = 8192;
export function referenceHits(
  organization: string,
  kind: "page" | "board",
  snapshot: Uint8Array,
  target: string,
  pageTarget = true,
) {
  const key = createHash("sha256")
    .update(
      organization +
        "/" +
        kind +
        "/" +
        pageTarget +
        "/" +
        target.toLowerCase() +
        "/",
    )
    .update(snapshot)
    .digest("base64");
  const found = presence.get(key);
  if (found !== undefined) {
    presence.delete(key);
    presence.set(key, found);
    return found ? [{}] : [];
  }
  const hits = occurrences(kind, snapshot, target, pageTarget);
  if (!hits.length || kind === "page") {
    if (presence.size >= maxEntries)
      presence.delete(presence.keys().next().value!);
    presence.set(key, hits.length > 0);
  }
  return hits;
}

// A board holds page occurrences, not channel IDs. Recheck the intermediary
// page on each expansion and each cursor read, never trust an earlier result.
export async function pageCitesChannel(ctx: Ctx, page: string, channel: string) {
  const { rows } = await ctx.c.query<{ snapshot: Buffer }>(
    `SELECT snapshot FROM collaboration_rooms
     WHERE organization_id=$1 AND id=$2 AND kind='page'
       AND NOT archived AND snapshot IS NOT NULL`,
    [ctx.org.id, page],
  );
  return !!rows[0] && referenceHits(
    ctx.org.id, "page", rows[0].snapshot, channel, false,
  ).length > 0;
}

export async function backlinks(
  ctx: Ctx,
  destination: { id: string; kind: string },
  kinds: string[],
  after?: string,
) {
  const target = destination.id;
  const { rows } = await ctx.c.query<{
    id: string;
    kind: "page" | "board";
    title: string;
    personal: boolean;
    snapshot: Buffer;
  }>(
    `
 WITH candidates AS MATERIALIZED (
  SELECT id,octet_length(snapshot) AS bytes FROM collaboration_rooms
  WHERE organization_id=$1 AND kind=ANY($2::text[]) AND NOT archived AND id<>$3
  AND ($4::uuid IS NULL OR id>$4) AND snapshot IS NOT NULL
  ORDER BY id LIMIT 25
 ), bounded AS (
  SELECT id,sum(bytes) OVER(ORDER BY id) AS size FROM candidates
 )
 SELECT r.id,r.kind,r.title,r.personal_owner_id IS NOT NULL AS personal,r.snapshot
 FROM bounded b JOIN collaboration_rooms r ON r.id=b.id AND r.organization_id=$1
 WHERE b.size<=4000000 ORDER BY r.id`,
    [ctx.org.id, kinds, target, after ?? null],
  );
  const sources = rows.flatMap(({ id, kind, title, personal, snapshot }) => {
    const hits = referenceHits(
      ctx.org.id,
      kind,
      snapshot,
      target,
      destination.kind === "page",
    );
    return hits.length
      ? [{ id, kind, title, personal, ...(kind === "board" ? { hits } : {}) }]
      : [];
  });
  return { sources, after: rows.at(-1)?.id };
}

// Resolve the frontier under the caller's RLS. Never expose raw IDs from
// a document, which may point to private, archived or disabled destinations.
export async function connections(
  ctx: Ctx,
  current: { id: string; kind: "channel" | "page" | "board" },
  kinds: string[],
) {
  const {
    rows: [source],
  } = await ctx.c.query<{
    title: string;
    personal: boolean;
    snapshot: Buffer | null;
  }>(
    "SELECT title,personal_owner_id IS NOT NULL AS personal,snapshot FROM collaboration_rooms WHERE organization_id=$1 AND id=$2 AND NOT archived",
    [ctx.org.id, current.id],
  );
  if (!source) return null;
  const center = {
    id: current.id,
    kind: current.kind,
    title: source.title,
    personal: source.personal,
  };
  const ids = new Set<string>();
  const related = new Set<string>();
  function include(value: unknown) {
    if (typeof value === "string" && value.toLowerCase() !== current.id)
      ids.add(value.toLowerCase());
  }
  if (source.snapshot && current.kind !== "channel") {
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, source.snapshot);
      if (current.kind === "board") {
        for (const card of doc.getMap<Y.Map<unknown>>("cards").values())
          include(card.get("pageId"));
      } else {
        for (const id of relatedPages(doc))
          if (id !== current.id) related.add(id);
        for (const node of doc
          .getXmlFragment("default")
          .createTreeWalker(() => true)) {
          if (node instanceof Y.XmlElement && node.nodeName === "roomReference")
            include(node.getAttribute("roomId"));
        }
      }
    } finally {
      doc.destroy();
    }
  }
  if (!ids.size && !related.size) return { center, outgoing: [] };
  const { rows } = await ctx.c.query<{
    id: string;
    title: string;
    kind: string;
    personal: boolean;
  }>(
    `SELECT id,title,kind,personal_owner_id IS NOT NULL AS personal FROM collaboration_rooms r
  WHERE organization_id=$1 AND (id=ANY($2::uuid[]) OR (kind='page' AND id=ANY($4::uuid[]))) AND NOT archived AND kind=ANY($3::text[])
  AND kind IN ('channel','page','board') AND ${visibleRoomAudience} ORDER BY title,id`,
    [
      ctx.org.id,
      [...ids],
      current.kind === "board" ? kinds.filter((k) => k === "page") : kinds,
      [...related],
    ],
  );
  return { center, outgoing: rows };
}

// A new citation can come from a previously unrelated document. Check the
// authorized catalog rather than just the currently visible edges. xmin is
// only a change hint, never a credential or part of the response.
export async function connectionRevision(
  ctx: Ctx,
  target: string,
  kinds: string[],
) {
  const {
    rows: [row],
  } = await ctx.c.query<{ revision: string }>(
    `
    SELECT encode(sha256(convert_to(
      $1::text || '/' || $3::text || '/' || $4::text || '/' ||
      COALESCE(string_agg(id::text || ':' || xmin::text, ',' ORDER BY id), ''),
      'UTF8')), 'hex') AS revision
    FROM collaboration_rooms r
    WHERE organization_id=$1::uuid AND kind=ANY($2::text[]) AND NOT archived
      AND kind IN ('page','board','channel') AND ${visibleRoomAudience}`,
    [ctx.org.id, kinds, ctx.member.id, target],
  );
  return row.revision;
}
