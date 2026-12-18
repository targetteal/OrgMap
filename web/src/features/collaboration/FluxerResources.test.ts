import test from "node:test";
import assert from "node:assert/strict";
import { isFluxerResource, restrictFluxerResources } from "./FluxerResources";
import type { Room, Catalog } from "./model";

test("a shared page can be linked without changing its original navigation", () => {
  const page: Room = Object.freeze({ id: "p", title: "Guia", kind: "page" });
  const enabled: Catalog["enabled"] = ["chat", "pages", "boards"];
  assert(isFluxerResource(enabled, page));
  assert.equal(page.sidebarCard, undefined);
  assert(!isFluxerResource(enabled, { ...page, circleId: "c" }));
  assert(
    isFluxerResource(enabled, { ...page, circleId: "c", sidebarCard: true }),
  );
  for (const kind of ["board", "page"] as const) {
    assert(
      !isFluxerResource(enabled, {
        ...page,
        kind,
        personal: true,
        sidebarCard: true,
      }),
    );
    assert(!isFluxerResource(["chat"], { ...page, kind }));
    assert(!isFluxerResource(["boards", "pages"], { ...page, kind }));
  }
  assert(!isFluxerResource(enabled, { ...page, kind: "dm" }));
  assert(!isFluxerResource(enabled, { ...page, kind: "channel" }));
});

test("revalidation can remove access but cannot introduce a previously absent room", () => {
  const page: Room = { id: "p", kind: "page", title: "Guia" };
  const board: Room = { id: "b", kind: "board", title: "Mapa" };
  const channel: Room = { id: "c", kind: "channel", title: "Oficina" };
  const current: Catalog = {
    enabled: ["pages", "boards", "chat"],
    rooms: [page, board, channel],
  };
  assert.equal(restrictFluxerResources(current, current), current);
  for (const fresh of [
    { ...current, enabled: ["chat", "boards"] as Catalog["enabled"] },
    { ...current, rooms: [board, { ...page, personal: true }] },
    { ...current, rooms: [board, { ...page, id: "other" }] },
    { ...current, rooms: [board, { ...board, id: page.id }] },
  ])
    assert.deepEqual(restrictFluxerResources(current, fresh).rooms, [
      board,
      channel,
    ]);
  assert.deepEqual(
    restrictFluxerResources(current, { ...current, rooms: [] }).rooms,
    [channel],
  );
});
