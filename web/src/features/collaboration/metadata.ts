import type { FeatureDefinition } from "../../feature-contract";
import type { CollaborationPlugin } from "../../../../packages/contracts/collaboration";
import { roomPlugin } from "../../../../packages/contracts/collaboration";
import type { Room } from "./model";
export const paths = {
  chat: "/channels",
  pages: "/knowledge",
  boards: "/boards",
} as const;
export const pluginNames = {
  chat: "Canais",
  pages: "Base de conhecimento",
  boards: "Quadros",
} as const;
export const ids = Object.keys(paths) as CollaborationPlugin[];
export const pluginOf = (path: string) =>
  ids.find((k) => path.split(/[/?]/)[1] === paths[k].slice(1));
export const urlFor = (room: Room, mid?: string) =>
  paths[roomPlugin[room.kind]] +
  "/" +
  room.id +
  (mid ? "/" + encodeURIComponent(mid) : "");
// Only shared pages explicitly placed in Canais can use its navigation.
// Canonical references elsewhere still point to the original Base document.
export const isChannelPage = (room: Room) =>
  room.kind === "page" && !!room.sidebarCard && !room.personal;
export const spaceUrl = (
  plugin: CollaborationPlugin,
  room: Room,
  focus?: string,
) =>
  plugin === "chat" && isChannelPage(room)
    ? paths.chat +
      "/" +
      room.id +
      (focus ? "/" + encodeURIComponent(focus) : "")
    : urlFor(room, focus);
export const manifests = ids.map((k) => ({
  id: k,
  module: "platform",
  collapseSidebar: () => true,
  label: pluginNames[k],
  matches: (path: string) => pluginOf(path) === k,
})) satisfies Omit<FeatureDefinition, "Component">[];
