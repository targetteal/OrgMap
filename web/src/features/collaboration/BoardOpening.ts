import type { RefObject } from "react";
import type { FeatureContext } from "../../feature-contract";

// A single visit owns this read. No drawing bytes are cached across rooms,
// retries, tabs or identities. The sandbox only receives the result after
// RoomSession has independently authorized the room and recovered its journal.
export function beginDrawing(context: FeatureContext, roomId: string) {
  const controller = new AbortController();
  const { signal } = controller;
  const result = import("./BoardFreeroSync").then(
    async ({ drawingService }) => {
      signal.throwIfAborted();
      const data = await drawingService(context, roomId).read(signal);
      signal.throwIfAborted();
      return data;
    },
  );
  // A room may fail or unmount before the editor can observe the rejection.
  // The original promise still propagates denials to the editor's normal guard.
  void result.catch(() => {});
  return { result, cancel: () => controller.abort() };
}

export type OpeningDrawing = RefObject<ReturnType<typeof beginDrawing> | null>;
