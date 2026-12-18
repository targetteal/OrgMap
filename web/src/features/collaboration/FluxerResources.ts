import { retainsFluxerRoutes } from "./FluxerRoutes";
import { verifiedViewer } from "./FluxerSession";
import type { Catalog, Room } from "./model";

// The authorized catalog is the only source. Adding a Fluxer shortcut must not
// change page navigation or sharing settings.
export function isFluxerResource(enabled: Catalog["enabled"], room: Room) {
  if (!enabled.includes("chat") || room.personal) return false;
  if (room.kind === "board") return enabled.includes("boards");
  // Circle-specific pages need an explicit community placement before their
  // title can appear in the wider community.
  return (
    room.kind === "page" &&
    enabled.includes("pages") &&
    (!room.circleId || !!room.sidebarCard)
  );
}

export function restrictFluxerResources(current: Catalog, fresh: Catalog) {
  const authorized = new Map(
    fresh.rooms
      .filter((r) => isFluxerResource(fresh.enabled, r))
      .map((r) => [r.id, r.kind]),
  );
  const rooms = current.rooms.filter(
    (r) =>
      !isFluxerResource(current.enabled, r) || authorized.get(r.id) === r.kind,
  );
  const viewer = verifiedViewer(current);
  const routes = current.fluxerRoutes && fresh.fluxerRoutes &&
    viewer && viewer === verifiedViewer(fresh) &&
    retainsFluxerRoutes(current.fluxerRoutes, fresh.fluxerRoutes) &&
    Object.keys(fresh.fluxerRoutes).length > Object.keys(current.fluxerRoutes).length
    ? fresh.fluxerRoutes
    : current.fluxerRoutes;
  return rooms.length === current.rooms.length && routes === current.fluxerRoutes
    ? current
    : { ...current, rooms, ...(routes !== current.fluxerRoutes ? { fluxerRoutes: routes } : {}) };
}
