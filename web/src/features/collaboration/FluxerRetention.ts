import type { Catalog } from "./model";
import type { Grant } from "./FluxerSession";

// Only keep the information needed to preserve a single iframe. In particular,
// this is never the catalog used to render a page, board or conversation.
export const retentionMs = 60_000;
export function includesChannels(catalog: Catalog, grant: Grant) {
  if (!catalog.enabled.includes("chat")) return false;
  const ids = new Set(
    catalog.rooms.filter((r) => r.kind === "channel").map((r) => r.id),
  );
  return Object.keys(grant.routes).every((id) => ids.has(id));
}
