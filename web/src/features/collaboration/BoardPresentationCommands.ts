import type * as Y from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { hydrate, service } from "./model";
export type PresentationAction =
  | "start"
  | "stop"
  | "go"
  | "transfer"
  | "recover"
  | "accept"
  | "decline"
  | "cancel";
// Serialize commands, apply only the server update, and ignore replies from old scopes.
export function presentationCommands() {
  let busy = false,
    generation = 0;
  return {
    get busy() {
      return busy;
    },
    invalidate() {
      generation++;
    },
    async run(
      c: FeatureContext,
      doc: Y.Doc,
      roomId: string,
      action: PresentationAction,
      options: { frameId?: string; memberId?: string; inviteId?: string } = {},
    ) {
      if (busy) return false;
      const token = generation;
      const sessionId = doc.getMap("workshop").get("sessionId");
      if (
        action !== "start" &&
        action !== "recover" &&
        typeof sessionId !== "string"
      )
        throw new Error(
          "Esta apresentação não tem uma sessão válida. Atualize o quadro.",
        );
      busy = true;
      try {
        const result = await service(c).post<{ update: string }>(
          "/rooms/" + roomId + "/presentation",
          {
            action,
            ...options,
            ...(action !== "start" && typeof sessionId === "string"
              ? { sessionId }
              : {}),
          },
          crypto.randomUUID(),
        );
        if (token !== generation) return false;
        if (typeof result.update !== "string")
          throw new Error("O servidor não confirmou a apresentação.");
        hydrate(doc, [result.update]);
        return true;
      } finally {
        busy = false;
      }
    },
  };
}
