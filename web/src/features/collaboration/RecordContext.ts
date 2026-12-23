import { createContext } from "react";
import type { Doc } from "yjs";
import type { PageProps } from "./PageReferences";

export const recordDepthLimit = 8;

export type RecordPageScope = {
  roomId: string;
  rootDoc: Doc;
  path?: string;
  locked?: boolean;
  title?: string;
  jump?: PageProps["jump"];
  acknowledged?: PageProps["acknowledged"];
};

type RecordContextValue = RecordPageScope &
  Pick<PageProps, "rooms" | "relationRooms" | "open" | "resolveMessage" | "openItemAlongside"> & {
    context: NonNullable<PageProps["context"]>;
  };

export const RecordContext = createContext<RecordContextValue | null>(null);

export function recordPath(
  parent: string | undefined,
  collectionId: string,
  rowId: string,
) {
  const parts = parent ? parent.split(".") : [];
  if (parts.length >= recordDepthLimit * 2) return undefined;
  return [...parts, collectionId, rowId].join(".").toLowerCase();
}
