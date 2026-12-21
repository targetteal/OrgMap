export const maxUpdateBytes = 1_000_000;
export const maxSnapshotBytes = 2_000_000;
// Closed first-party registry. The server remains authoritative for activation and access.
export const collaborationPlugins = ["chat", "pages", "boards"] as const;
export type CollaborationPlugin = (typeof collaborationPlugins)[number];
export const roomPlugin = {
  channel: "chat",
  dm: "chat",
  page: "pages",
  board: "boards",
} as const satisfies Record<string, CollaborationPlugin>;
export type RoomKind = keyof typeof roomPlugin;
export type Room = {
  protectionRevision?: number;
  pageStudio?: boolean;
  studioV2?: boolean;
  inlineReview?: boolean;
  locked?: boolean;
  managedBy?: "positions";
  id: string;
  kind: RoomKind;
  forum?: boolean;
  sidebarCard?: boolean;
  title: string;
  personal?: boolean;
  parentId?: string | null;
  circleId?: string | null;
  peerId?: string;
  hasUnread?: boolean;
  lastMessageId?: string;
  createdAt?: string;
  /** Last persisted page snapshot. Opening a page does not change this. */
  pageEditedAt?: string;
};
export type Message = {
  quoteId?: string;
  id: string;
  authorId: string;
  assistantId?: string | null;
  assistantLabel?: string | null;
  text: string;
  editedAt?: string;
  unread?: boolean;
  removed?: boolean;
  reactions?: Record<string, string[]>;
  createdAt: string;
  parentId?: string;
};
export type ChannelSection = { id: string; title: string; channels: string[] };
export type ChannelLayout = { revision: number; sections: ChannelSection[] };
export type ChannelPolicyInput = {
  revision: number;
  mode: "members" | "owners" | "selected";
  members: string[];
  roles: { roleId: string; circleId: string }[];
};
export type ChannelPolicyView = ChannelPolicyInput & { rolesEnabled: boolean };
export type ChannelCreation = { all: boolean; circles: string[] };
export type Catalog = {
  /** Installed creation routes only. Each action still requires server authorization. */
  fluxerCreation?: "channels" | "spaces" | "none" | "both";
  fluxerRoutes?: Record<string,string>;
  channelCreation?: ChannelCreation;
  channelLayout?: ChannelLayout;
  archived?: Room[];
  enabled: CollaborationPlugin[];
  rooms: Room[];
};
export type OlderHistory = { offset: number; unread: number; mainUnread: number };
export type Detail = {
  protectionRevision?: number;
  older?: OlderHistory;
  messages: Message[];
  updates: string[];
  revision?: string;
};

// Indexed from the oldest message, so appends invalidate only the last page.
export const historyPageSize = 128;
export const maxHistoryRevisions = 2048;
export type MessageHistory = {
  older?: OlderHistory;
  pages: { revision: string; messages?: Message[] }[];
};
