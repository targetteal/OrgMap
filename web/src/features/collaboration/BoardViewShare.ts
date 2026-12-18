import { W, H, WIDTH, HEIGHT, clamp, type Point } from "./boardModel";

export type Area = Point & { width: number; height: number };
export type ViewEvent = { member: string } & (Area | { stopped: true });
export type SharedArea = Area & { member: string; expires: number };
type Screen = { width: number; height: number; origin: Point };

export function visibleArea(
  screen: Screen,
  zoom: number,
  left: number,
  top: number,
): Area {
  function axis(size: number, offset: number, limit: number) {
    const a = clamp(offset / zoom, 0, limit);
    const b = clamp((offset + size) / zoom, 0, limit);
    return {
      center: Math.round((a + b) / 2),
      size: Math.max(1, Math.round(b - a)),
    };
  }
  const x = axis(screen.width, left - screen.origin.x, WIDTH);
  const y = axis(screen.height, top - screen.origin.y, HEIGHT);
  return { x: x.center, y: y.center, width: x.size, height: y.size };
}
export function sharedCamera(area: Area, screen: Screen) {
  const zoom = clamp(
    Math.min(screen.width / area.width, screen.height / area.height),
    0.1,
    2,
  );
  return {
    zoom,
    left: Math.max(0, screen.origin.x + area.x * zoom - screen.width / 2),
    top: Math.max(0, screen.origin.y + area.y * zoom - screen.height / 2),
  };
}
export function activeViews(
  current: SharedArea[],
  incoming: ViewEvent[],
  now: number,
  online: string[],
) {
  const active = new Map(
    current
      .filter((v) => v.expires > now && online.includes(v.member))
      .map((v) => [v.member, v]),
  );
  for (const item of incoming) {
    if ("stopped" in item) active.delete(item.member);
    else if (online.includes(item.member))
      active.set(item.member, { ...item, expires: now + 7500 });
  }
  return [...active.values()];
}

// Serialize stop after any in-flight update; sampling drops obsolete intermediate positions.
export function viewPublisher(
  post: (event: Area | { stopped: true }) => Promise<{ accepted: boolean }>,
  status: (live: boolean, reconnecting?: boolean) => void,
) {
  let busy = false,
    closed = false,
    rejected = false,
    failures = 0,
    retryAt = 0,
    previous = "",
    last = 0;
  async function stop() {
    if (closed) return;
    closed = true;
    if (!busy) await post({ stopped: true }).catch(() => {});
  }
  async function tick(area: Area, now: number) {
    const key = JSON.stringify(area);
    if (
      closed ||
      rejected ||
      busy ||
      now < retryAt ||
      (!failures && key === previous && now - last < 2400)
    )
      return;
    busy = true;
    try {
      const result = await post(area);
      if (!closed) {
        failures = 0;
        previous = key;
        last = now;
        rejected = !result.accepted;
        status(result.accepted);
      }
    } catch (error) {
      if (closed) return;
      // Only resume an already accepted share after a transport failure.
      // A denial, changed session or explicit stop must never be retried.
      if (
        previous &&
        (error as { code?: string })?.code === "NETWORK_ERROR" &&
        failures < 2
      ) {
        retryAt = now + 600 * ++failures;
        status(false, true);
      } else {
        rejected = true;
        status(false);
      }
    } finally {
      busy = false;
      if (closed) await post({ stopped: true }).catch(() => {});
    }
  }
  return { tick, stop };
}

// Include partially visible cards, excluding mere edge contact.
export function cardsInView<T extends Point>(
  cards: T[],
  area: Area,
  frame: (card: T) => string = () => "",
) {
  const left = area.x - area.width / 2,
    top = area.y - area.height / 2;
  const sorted = cards
    .filter(
      (c) =>
        c.x + W > left &&
        c.y + H > top &&
        c.x < left + area.width &&
        c.y < top + area.height,
    )
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const groups = new Map<string, T[]>();
  for (const card of sorted) {
    const key = frame(card);
    const group = groups.get(key);
    if (group) group.push(card);
    else groups.set(key, [card]);
  }
  return [...groups.values()].flat();
}
