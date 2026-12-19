import { useEffect, useRef, useState } from "react";
import { MousePointer2 } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { service } from "./model";
import { WIDTH, HEIGHT } from "./boardModel";
const cursorLifetime = 3400;
const labelLifetime = 900;
type Cursor = { member: string; x: number; y: number };
export type CursorBus = EventTarget;
export function BoardPresence({
  context,
  roomId,
  bus,
  zoom,
}: {
  context: FeatureContext;
  roomId: string;
  bus: CursorBus;
  zoom: number;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [points, show] = useState<
    (Cursor & { until: number; idle: boolean })[]
  >([]);
  useEffect(() => {
    const el = surface.current?.parentElement;
    if (!el) return;
    let pending: { x: number; y: number } | null = null,
      busy = false;
    const api = service(context);
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || document.hidden) return;
      const r = el.getBoundingClientRect();
      const x = Math.round(((e.clientX - r.left) * WIDTH) / r.width),
        y = Math.round(((e.clientY - r.top) * HEIGHT) / r.height);
      if (x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT) pending = { x, y };
    };
    const receive = (e: Event) => {
      const cursors = (e as CustomEvent<Cursor[]>).detail;
      const until = Date.now() + cursorLifetime;
      show((old) => [
        ...old.filter((c) => !cursors.some((p) => p.member === c.member)),
        ...cursors.map((p) => {
          const last = old.find((c) => c.member === p.member);
          return last && last.x === p.x && last.y === p.y
            ? last
            : { ...p, until, idle: false };
        }),
      ]);
    };
    const timer = setInterval(() => {
      const now = Date.now();
      const hideLabel = (p: { until: number }) =>
        p.until - cursorLifetime + labelLifetime <= now;
      show((old) =>
        old.some((p) => p.until < now || (!p.idle && hideLabel(p)))
          ? old
              .filter((p) => p.until >= now)
              .map((p) => (hideLabel(p) ? { ...p, idle: true } : p))
          : old,
      );
      if (!pending || busy || document.hidden) return;
      const pt = pending;
      pending = null;
      busy = true;
      void api
        .post("/rooms/" + roomId + "/cursor", pt)
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    }, 300);
    el.addEventListener("pointermove", move);
    bus.addEventListener("cursors", receive);
    return () => {
      clearInterval(timer);
      el.removeEventListener("pointermove", move);
      bus.removeEventListener("cursors", receive);
    };
  }, [context.session, roomId, bus]);
  return (
    <div ref={surface} aria-hidden="true" className="mare-cursors">
      {points.map((p) => {
        const member = context.members.find((m) => m.id === p.member);
        if (!member || p.member === context.bootstrap.membership.id)
          return null;
        const color = ["#7c429d", "#ab4832", "#2269a1", "#226c52"][
          parseInt(p.member.slice(-2), 16) % 4
        ];
        return (
          <div
            key={p.member}
            data-idle={p.idle || undefined}
            style={{
              transform:
                "translate(" +
                p.x +
                "px," +
                p.y +
                "px) scale(" +
                1 / zoom +
                ")",
              color,
            }}
          >
            <MousePointer2 size={22} stroke="white" fill="currentColor" />
            <span style={{ background: color }}>{member.displayName}</span>
          </div>
        );
      })}
    </div>
  );
}
