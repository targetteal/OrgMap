import type { Room } from "./model";
import { paths } from "./metadata";

// A drag carries a reference only. Private pages never leave the library.
export function pageDragUrl(
  room: Pick<Room, "id" | "personal" | "kind">,
  origin: string,
) {
  if (
    room.kind !== "page" ||
    room.personal ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(room.id)
  )
    return;
  return new URL(paths.pages + "/" + room.id, origin).href;
}

// Accept only a single canonical reference already present in this library's authorized catalog.
export function libraryDropId(
  uriList: string,
  origin: string,
  rooms: ReadonlyMap<string, Pick<Room, "id" | "personal" | "kind">>,
) {
  const entries = uriList
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter((v) => v && !v.startsWith("#"));
  if (entries.length !== 1) return;
  const url = entries[0];
  const id = url.slice(url.lastIndexOf("/") + 1);
  const room = rooms.get(id);
  if (room && pageDragUrl(room, origin) === url) return room.id;
}
