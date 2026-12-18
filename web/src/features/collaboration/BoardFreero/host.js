import { unavailableVersionHistory } from "@engine-api";
const unavailable = async () => {
  throw Error("Recurso indisponível na cópia local");
};
const noop = () => {};
export const host = {
  user: { id: "viewer", name: "Leitura", color: "#007875", avatarUrl: null },
  board: {
    id: "preview",
    title: "Diagrama",
    role: "viewer",
    canExport: false,
    team: null,
  },
  syncUrl: "",
  uploadImage: unavailable,
  uploadFile: unavailable,
  renameBoard: unavailable,
  saveThumbnail: async () => {},
  openShareDialog: noop,
  navigate: noop,
  notify: noop,
  serverNow: Date.now,
  listMembers: async () => [],
  lookupUsers: async () => [],
  inviteMember: unavailable,
  unfurl: unavailable,
  listTemplates: async () => [],
  loadTemplate: unavailable,
  saveTemplate: unavailable,
  deleteTemplate: unavailable,
  shareTemplate: unavailable,
  versions: unavailableVersionHistory("Leitura"),
  importImage: unavailable,
  fetchImage: unavailable,
  report: unavailable,
};
