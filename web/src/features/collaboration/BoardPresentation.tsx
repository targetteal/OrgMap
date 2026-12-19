import type { DrawingWorkshopFrame } from "../../../../packages/contracts/workshop-rounds";
import { BoardRoute } from "./BoardRoute";
import type { FeatureContext } from "../../feature-contract";
import {
  presentationCommands,
  type PresentationAction,
} from "./BoardPresentationCommands";
import "./BoardPresentation.css";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type * as Y from "yjs";
import { ChevronLeft, ChevronRight, Square, UserRoundPlus } from "lucide-react";
import {
  frameCamera,
  presentationFrames,
  type Camera,
} from "./BoardPresentationModel";

export function useBoardPresentation({
  doc,
  reading,
  viewport,
  zoom,
  setZoom,
  context,
  roomId,
  onlineMembers = [],
  drawingFrames,
}: {
  doc: Y.Doc;
  reading?: string;
  viewport: RefObject<HTMLDivElement | null>;
  zoom: number;
  setZoom: (zoom: number) => void;
  context?: FeatureContext;
  roomId?: string;
  onlineMembers?: string[];
  drawingFrames?: DrawingWorkshopFrame[];
}) {
  const workshop = doc.getMap("workshop"), present = workshop.get("presenting") === true;
  const byId = new Map<string, ReturnType<typeof presentationFrames>[number] & { drawingElementId?: string }>(
    presentationFrames(doc).map(frame => [frame.id, frame]),
  );
  for (const frame of drawingFrames ?? [])
    byId.set(frame.id, { ...frame, members: byId.get(frame.id)?.members ?? [] });
  const frames = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }) || a.id.localeCompare(b.id));
  const activeId = workshop.get("activeFrame"),
    active = frames.find((f) => f.id === activeId),
    [following, follow] = useState(true),
    [localId, inspect] = useState<string>(),
    [resize, resized] = useState(0);
  const local = frames.find((frame) => frame.id === localId);
  const shown = following ? active : local;
  const saved = useRef<Camera | null>(null),
    wasPresent = useRef(false),
    pendingRestore = useRef(false),
    cameraFrame = useRef<number | undefined>(undefined);
  const live = useRef({ zoom, reading });
  live.current = { zoom, reading };
  useEffect(() => {
    saved.current = null;
    wasPresent.current = false;
    pendingRestore.current = false;
    follow(true);
    if (cameraFrame.current !== undefined) {
      cancelAnimationFrame(cameraFrame.current);
      cameraFrame.current = undefined;
    }
  }, [doc]);
  function camera(value: Camera) {
    if (cameraFrame.current !== undefined)
      cancelAnimationFrame(cameraFrame.current);
    setZoom(value.zoom);
    cameraFrame.current = requestAnimationFrame(() => {
      viewport.current?.scrollTo(value.left, value.top);
      cameraFrame.current = undefined;
    });
  }
  useEffect(() => {
    const view = viewport.current;
    if (!view) return;
    const observer = new ResizeObserver(() => {
      view.parentElement?.style.setProperty(
        "--route-height",
        view.clientHeight + "px",
      );
      resized((n) => n + 1);
    });
    observer.observe(view);
    return () => observer.disconnect();
  }, [viewport]);
  // Reserve enough plane on either side to centre an edge frame even on wide screens.
  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view || !present || !frames.length) return;
    view.style.setProperty(
      "--origin-x",
      Math.ceil(view.clientWidth / 2 + 32) + "px",
    );
    view.style.setProperty(
      "--origin-y",
      Math.ceil(view.clientHeight / 2 + 48) + "px",
    );
    return () => {
      view.style.removeProperty("--origin-x");
      view.style.removeProperty("--origin-y");
    };
  }, [present, !!frames.length, resize]);
  useEffect(() => {
    if (present && !wasPresent.current) {
      follow(true);
      inspect(undefined);
      pendingRestore.current = false;
    }
    if (!present && wasPresent.current) pendingRestore.current = true;
    wasPresent.current = present;
    if (!present && pendingRestore.current && !reading) {
      pendingRestore.current = false;
      if (saved.current) {
        camera(saved.current);
        saved.current = null;
      }
    }
  }, [present, reading]);
  const presenterId = workshop.get("presenterId"),
    mine = !!context && presenterId === context.bootstrap.membership.id;
  useEffect(() => {
    if (mine) {
      inspect(undefined);
      follow(true);
    }
  }, [mine]);
  const inviteId = workshop.get("inviteId"),
    invitee = workshop.get("inviteeId");
  const remaining = Math.ceil(
    (Number(workshop.get("inviteUntil")) - Date.now()) / 1000,
  );
  const invited = !!context && invitee === context.bootstrap.membership.id;
  const signature = shown
    ? JSON.stringify([shown.id, shown.x, shown.y, shown.width, shown.height])
    : "";
  useEffect(() => {
    if (!present || reading || !shown) return;
    const view = viewport.current;
    if (!view) return;
    saved.current ??= {
      zoom: live.current.zoom,
      left: view.scrollLeft,
      top: view.scrollTop,
    };
    const style = getComputedStyle(view);
    camera(
      frameCamera(shown, {
        width: view.clientWidth,
        height: view.clientHeight,
        originX: parseFloat(style.getPropertyValue("--origin-x")),
        originY: parseFloat(style.getPropertyValue("--origin-y")),
        safeX: parseFloat(style.getPropertyValue("--board-safe-x")) || 96,
        safeY: parseFloat(style.getPropertyValue("--board-safe-y")) || 88,
      }),
    );
  }, [present, following, reading, signature, resize, mine]);
  useEffect(
    () => () => {
      if (cameraFrame.current !== undefined)
        cancelAnimationFrame(cameraFrame.current);
    },
    [],
  );
  const commands = useMemo(
    () => presentationCommands(),
    [
      doc,
      context?.session,
      context?.organizationId,
      context?.bootstrap.membership.id,
      roomId,
    ],
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const currentCommands = useRef(commands);
  currentCommands.current = commands;
  useEffect(() => {
    setBusy(false);
    setError("");
    return () => commands.invalidate();
  }, [commands]);

  const available = !!context && !!roomId;
  async function send(
    action: PresentationAction,
    options: { frameId?: string; memberId?: string; inviteId?: string } = {},
  ) {
    if (!context || !roomId || commands.busy) return;
    setBusy(true);
    setError("");
    try {
      const done = await commands.run(context, doc, roomId, action, options);
      if (
        done &&
        currentCommands.current === commands &&
        ["go", "recover", "start"].includes(action)
      ) {
        inspect(undefined);
        follow(true);
      }
    } catch (e) {
      if (currentCommands.current === commands)
        setError(
          e instanceof Error
            ? e.message
            : "Não foi possível confirmar o comando. Atualize e tente novamente.",
        );
    } finally {
      if (currentCommands.current === commands) setBusy(false);
    }
  }
  return {
    present,
    frames,
    active,
    local,
    shown: present && !reading ? shown : undefined,
    following: following && !reading,
    busy,
    error,
    available,
    mine,
    invitation:
      typeof inviteId === "string" && remaining > 0 && (mine || invited)
        ? {
            remaining,
            name:
              context?.members.find((m) => m.id === invitee)?.displayName ??
              "Outro membro",
            respond(action: "accept" | "decline" | "cancel") {
              void send(action, { inviteId });
            },
          }
        : undefined,
    presenterName:
      context?.members.find((member) => member.id === presenterId)
        ?.displayName ?? (presenterId ? "Outro membro" : "Condução legada"),
    canRecover:
      available &&
      present &&
      !mine &&
      (!presenterId || context?.bootstrap.membership.orgRole === "OWNER"),
    online: (context?.members ?? []).filter(
      (member) =>
        onlineMembers.includes(member.id) &&
        member.id !== context?.bootstrap.membership.id,
    ),
    recover() {
      void send("recover");
    },
    transfer(memberId: string) {
      if (mine && onlineMembers.includes(memberId))
        void send("transfer", { memberId });
    },
    pause() {
      if (present) {
        inspect(undefined);
        follow(false);
      }
    },
    explore(id: string) {
      if (
        !present ||
        mine ||
        reading ||
        !frames.some((frame) => frame.id === id)
      )
        return;
      if (id === active?.id) {
        inspect(undefined);
        follow(true);
      } else {
        inspect(id);
        follow(false);
      }
    },
    resume() {
      inspect(undefined);
      follow(true);
    },
    start() {
      if (!present)
        void send("start", frames[0] ? { frameId: frames[0].id } : {});
    },
    stop() {
      if (mine) void send("stop");
    },
    go(id: string) {
      if (mine && frames.some((frame) => frame.id === id))
        void send("go", { frameId: id });
    },
  };
}
export function BoardPresentation({
  guide,
  reading,
  children,
  canStop = false,
}: {
  children?: React.ReactNode;
  guide: ReturnType<typeof useBoardPresentation>;
  reading?: string;
  canStop?: boolean;
}) {
  const recovery = useRef<HTMLDialogElement>(null);
  if (!guide.present)
    return guide.error ? (
      <p className="mare-presentation-error" role="alert">
        {guide.error}
      </p>
    ) : null;
  const index = guide.frames.findIndex((f) => f.id === guide.active?.id);
  return (
    <>
      {guide.invitation && (
        <div
          className="mare-handoff"
          role="group"
          aria-label="Convite para conduzir"
        >
          <div>
            <strong role="status">
              {guide.mine
                ? "Aguardando " + guide.invitation.name
                : guide.presenterName + " convidou você para conduzir"}
            </strong>
            <small>
              {guide.mine
                ? "Você conduz até o aceite"
                : "O grupo continua na etapa ao vivo"}{" "}
              · {guide.invitation.remaining} s
            </small>
          </div>
          {guide.mine ? (
            <button
              disabled={guide.busy}
              onClick={() => guide.invitation?.respond("cancel")}
            >
              Cancelar convite
            </button>
          ) : (
            <div className="mare-handoff-actions">
              <button
                disabled={guide.busy}
                onClick={() => guide.invitation?.respond("decline")}
              >
                Recusar
              </button>
              <button
                disabled={guide.busy || !!reading}
                onClick={() => guide.invitation?.respond("accept")}
              >
                Aceitar condução
              </button>
            </div>
          )}
        </div>
      )}
      <span className="mare-live-step" role="status" aria-atomic="true">
        {guide.mine ? "Você conduz" : guide.presenterName + " conduz"}.{" "}
        {guide.active?.name}
      </span>
      <div className="mare-presenterinfo">
        <span title={guide.presenterName}>
          {guide.mine
            ? "Você conduz"
            : guide.following
              ? "Com " + guide.presenterName
              : "Ao vivo · " + (guide.active?.name ?? guide.presenterName)}
        </span>
        {guide.mine && (
          <UserRoundPlus
            className="mare-transfer-icon"
            aria-hidden="true"
            size={18}
          />
        )}
        {guide.mine && (
          <select
            title="Transferir condução"
            aria-label="Transferir condução"
            value=""
            disabled={guide.busy || !!guide.invitation || !guide.online.length}
            onChange={(e) => {
              if (e.target.value) guide.transfer(e.target.value);
            }}
          >
            <option value="">
              {guide.invitation
                ? "Convite enviado"
                : guide.online.length
                  ? "Convidar para conduzir"
                  : "Sem participantes"}
            </option>
            {guide.online.map((member) => (
              <option key={member.id} value={member.id}>
                {member.displayName}
              </option>
            ))}
          </select>
        )}
        {guide.canRecover && (
          <button
            disabled={guide.busy}
            onClick={() => recovery.current?.showModal()}
          >
            Recuperar condução
          </button>
        )}
        <dialog
          className="mare-recovery"
          ref={recovery}
          aria-label="Confirmar recuperação da condução"
          onKeyDown={(e) => {
            if (e.key === "Escape") e.stopPropagation();
          }}
        >
          <p>
            Assumir a condução desta apresentação no lugar de{" "}
            {guide.presenterName}?
          </p>
          <button onClick={() => recovery.current?.close()}>Cancelar</button>
          <button
            onClick={() => {
              recovery.current?.close();
              guide.recover();
            }}
          >
            Assumir condução
          </button>
        </dialog>
      </div>
      <div
        className="mare-presentation"
        role="group"
        aria-label="Apresentação guiada de molduras"
      >
        <button
          title="Moldura anterior · ←"
          aria-label="Moldura anterior"
          disabled={!guide.mine || guide.busy || index <= 0}
          onClick={() => guide.go(guide.frames[index - 1].id)}
        >
          <ChevronLeft size={17} />
        </button>
        <BoardRoute
          frames={guide.frames}
          active={guide.active}
          local={guide.local}
          mine={guide.mine}
          busy={guide.busy}
          reading={reading}
          following={guide.following}
          choose={guide.mine ? guide.go : guide.explore}
        />
        {index >= 0 && guide.following && (
          <span
            className="mare-presentation-count"
            aria-label={`Moldura ${index + 1} de ${guide.frames.length}`}
          >
            {index + 1}/{guide.frames.length}
          </span>
        )}
        <button
          title="Próxima moldura · →"
          aria-label="Próxima moldura"
          disabled={
            !guide.mine ||
            guide.busy ||
            index < 0 ||
            index >= guide.frames.length - 1
          }
          onClick={() => guide.go(guide.frames[index + 1].id)}
        >
          <ChevronRight size={17} />
        </button>
        {canStop && guide.mine && (
          <button type="button" aria-label="Encerrar apresentação" title="Encerrar apresentação"
            disabled={guide.busy} onClick={guide.stop}>
            <Square size={16} aria-hidden="true" />
          </button>
        )}
        {children}
        <button
          disabled={!!reading}
          className="mare-follow"
          aria-label={
            reading
              ? "Leitura aberta"
              : guide.following
                ? "Explorar localmente"
                : "Retomar guia"
          }
          aria-pressed={guide.following}
          onClick={() => (guide.following ? guide.pause() : guide.resume())}
        >
          {reading ? (
            "Leitura aberta"
          ) : guide.following ? (
            <>
              Explorar<span> localmente</span>
            </>
          ) : (
            <>
              Retomar<span> guia</span>
            </>
          )}
        </button>
      </div>
      {guide.error && (
        <p className="mare-presentation-error" role="alert">
          {guide.error}
        </p>
      )}
    </>
  );
}

export function BoardPresentationSpotlight({
  guide,
}: {
  guide: ReturnType<typeof useBoardPresentation>;
}) {
  const frame = guide.shown;
  if (!guide.present || !frame) return null;
  return (
    <div
      className="mare-frame-spotlight"
      aria-hidden="true"
      style={{
        left: frame.x,
        top: frame.y,
        width: frame.width,
        height: frame.height,
      }}
    />
  );
}
