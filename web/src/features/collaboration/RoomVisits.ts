import {
  roomPlugin,
  type Catalog,
} from "../../../../packages/contracts/collaboration.js";

type RoomVisitContext = {
  organizationId: string;
  bootstrap: { membership: { id: string } };
};

const visits = (c: RoomVisitContext) =>
  ["orgmap", c.organizationId, c.bootstrap.membership.id, "visited"].join(":");
export function recent(c: RoomVisitContext): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(visits(c)) ?? "[]");
    return Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export function visit(c: RoomVisitContext, id: string) {
  try {
    localStorage.setItem(
      visits(c),
      JSON.stringify([id, ...recent(c).filter((v) => v !== id)].slice(0, 16)),
    );
  } catch {
    /* Optional browser history */
  }
}

const resourceTypes = {
  page: "knowledge-page",
  board: "workspace-board",
  channel: "workspace-channel",
} as const;

// Stored IDs are only ordering hints. Use live catalog metadata and permissions.
export function recentResources(
  catalog: Pick<Catalog, "rooms" | "enabled">,
  ids: string[],
) {
  const allowed = new Map(catalog.rooms.map((room) => [room.id, room]));
  return [...new Set(ids)]
    .flatMap((id) => {
      const room = allowed.get(id);
      if (
        !room ||
        room.kind === "dm" ||
        !catalog.enabled.includes(roomPlugin[room.kind])
      )
        return [];
      return [
        {
          id,
          title: room.title,
          type: resourceTypes[room.kind],
          personal: room.personal,
        },
      ];
    })
    .slice(0, 6);
}

// A mounted rail remembers only canonical routes confirmed by this workspace.
// Discard on identity or rights changes. Never store titles or URL parameters.
export const resourceLocations = new WeakMap<
  RoomVisitContext,
  (path?: string) => void
>();
