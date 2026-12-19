import { useSyncExternalStore, type RefObject } from "react";
import { LocateFixed, Plus } from "lucide-react";
import type * as Y from "yjs";
import type { Room } from "./model";

export type BoardPageCommand = (id: string) => boolean;
export type MapBoard = {
  doc: Y.Doc;
  command: RefObject<BoardPageCommand | null>;
  pages: Room[];
  personal?: boolean;
};

export function boardPageAction(
  board: MapBoard,
  id: string,
  personal?: boolean,
) {
  const page = board.pages.find((r) => r.kind === "page" && r.id === id);
  if (!page || ((personal || page.personal) && !board.personal)) return null;
  if (board.doc.getMap("workshop").get("presenting") === true) return null;
  for (const card of board.doc.getMap<Y.Map<unknown>>("cards").values()) {
    const pageId = card.get("pageId");
    if (typeof pageId === "string" && pageId.toLowerCase() === id)
      return "locate";
  }
  return "add";
}

export function BoardMapAction({
  board,
  id,
  personal,
  done,
  ready,
}: {
  board: MapBoard;
  id: string;
  personal?: boolean;
  done: () => void;
  ready?: () => boolean;
}) {
  const action = useSyncExternalStore(
    (notify) => {
      board.doc.on("update", notify);
      return () => board.doc.off("update", notify);
    },
    () => boardPageAction(board, id, personal),
    () => null,
  );
  if (!action) return null;
  const Icon = action === "add" ? Plus : LocateFixed;
  return (
    <button
      type="button"
      className="cm-board-action"
      onClick={() => {
        if (
          boardPageAction(board, id, personal) === action &&
          (!ready || ready()) &&
          board.command.current?.(id)
        )
          done();
      }}
    >
      <Icon size={15} />
      {action === "add" ? "Adicionar ao quadro" : "Localizar no quadro"}
    </button>
  );
}
