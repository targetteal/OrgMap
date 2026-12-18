import { BoardLiveRead, type ReadingSource } from "./BoardLiveRead";
import { Eye, Focus, Scan, X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { FeatureContext } from "../../feature-contract";
import {
  activeViews,
  sharedCamera,
  visibleArea,
  viewPublisher,
  type SharedArea,
  type ViewEvent,
} from "./BoardViewShare";
import "./BoardPeers.css";

function screenOf(el: HTMLElement) {
  const style = getComputedStyle(el);
  return {
    width: el.clientWidth,
    height: el.clientHeight,
    origin: {
      x: parseFloat(style.getPropertyValue("--board-safe-x")) || 96,
      y: parseFloat(style.getPropertyValue("--board-safe-y")) || 88,
    },
  };
}
function Badge({ id, name }: { id: string; name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((part) => part[0]);
  return (
    <span
      aria-hidden="true"
      className="bp-badge"
      data-tone={parseInt(id.slice(-2), 16) % 4}
    >
      {(
        initials[0] + (initials.length > 1 ? initials.at(-1) : "")
      ).toUpperCase()}
    </span>
  );
}
type Props = {
  source: ReadingSource;
  context: FeatureContext;
  roomId: string;
  bus: EventTarget;
  online: string[];
  viewport: RefObject<HTMLDivElement | null>;
  setZoom: (value: number) => void;
  checkpoint: () => void;
  beforeOpen: () => void;
};
export function BoardPeers({
  source,
  context,
  roomId,
  bus,
  online,
  viewport,
  setZoom,
  checkpoint,
  beforeOpen,
}: Props) {
  const me = context.bootstrap.membership.id;
  const [open, toggle] = useState(false);
  const [sharing, share] = useState<"starting" | "live" | "retry">();
  const [following, follow] = useState<string>();
  const views = useSharedViews(bus, online);
  const [message, report] = useState("");
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const people = online.flatMap((member) => {
    const person = context.members.find((m) => m.id === member);
    return person ? [person] : [];
  });
  const leader = people.find((m) => m.id === following);
  const active = views.find((v) => v.member === following);
  const others = people.filter((m) => m.id !== me);
  const live = others.filter((person) =>
    views.some((v) => v.member === person.id),
  );

  const publishing = !!sharing;
  const shareLabel =
    sharing === "live"
      ? "Compartilhando sua visão"
      : sharing === "retry"
        ? "Reconectando…"
        : "Iniciando…";
  const activeName = leader?.displayName;
  function close() {
    toggle(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => report(""), 3800);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    function hide() {
      if (!document.hidden) return;
      share(undefined);
      follow(undefined);
      toggle(false);
    }
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  useEffect(() => {
    const el = viewport.current;
    if (!el || !publishing) return;
    const publisher = viewPublisher(
      (value) =>
        context
          .api<{ accepted: boolean }>(
            "/organizations/" +
              context.organizationId +
              "/collaboration/rooms/" +
              roomId +
              "/viewport",
            {
              method: "POST",
              body: value,
              expectedSessionCsrf: context.session.csrfToken,
            },
          )
          .then(({ data }) => data),
      (accepted, retrying) => {
        if (retrying) {
          share("retry");
          return;
        }
        share(accepted ? "live" : undefined);
        if (!accepted) report("Não foi possível compartilhar a visão.");
      },
    );
    const tick = () => {
      if (!el.clientWidth || !el.clientHeight || document.hidden) return;
      void publisher.tick(
        visibleArea(
          screenOf(el),
          Number(el.dataset.zoom),
          el.scrollLeft,
          el.scrollTop,
        ),
        Date.now(),
      );
    };
    tick();
    const timer = setInterval(tick, 240);
    return () => {
      clearInterval(timer);
      void publisher.stop();
    };
  }, [
    publishing,
    viewport,
    roomId,
    context.organizationId,
    context.session.csrfToken,
  ]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !following) return;
    if (!active || !activeName) {
      follow(undefined);
      report("O compartilhamento terminou.");
      return;
    }
    let frame = 0;
    function align() {
      if (!el || !active || !el.clientWidth || !el.clientHeight) return;
      const camera = sharedCamera(active, screenOf(el));
      setZoom(camera.zoom);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => el.scrollTo(camera.left, camera.top));
    }
    align();
    const resize = new ResizeObserver(align);
    resize.observe(el);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [
    following,
    activeName,
    active?.x,
    active?.y,
    active?.width,
    active?.height,
    viewport,
    setZoom,
  ]);

  useEffect(() => {
    if (!open && !following) return;
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) {
        toggle(false);
        if (e.type !== "focusin") follow(undefined);
      }
    };
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element)?.closest?.("dialog")) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        if (open) close();
        else follow(undefined);
      } else if (
        !root.current?.contains(e.target as Node) &&
        !["Shift", "Alt", "Control", "Meta", "Tab"].includes(e.key)
      )
        follow(undefined);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("wheel", outside, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("wheel", outside, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open, following]);
  const preview = leader ?? live[0] ?? others[0];
  if (!preview) return null;
  return (
    <div
      ref={root}
      className="board-peers"
      data-following={!!leader || undefined}
      data-active={publishing || !!leader || undefined}
    >
      <button
        ref={trigger}
        type="button"
        className="bp-toggle"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={"Pessoas no quadro (" + people.length + ")"}
        title={
          leader
            ? "Acompanhando " + activeName
            : publishing
              ? shareLabel
              : "Pessoas no quadro"
        }
        onClick={() => {
          beforeOpen();
          report("");
          toggle(!open);
        }}
      >
        <Badge id={preview.id} name={preview.displayName} />
        {others.length > 1 && !leader && !publishing && (
          <span className="bp-count">+{others.length - 1}</span>
        )}
        {leader ? (
          <Eye size={16} />
        ) : publishing ? (
          <Scan size={16} />
        ) : (
          !!live.length && <span className="bp-dot" />
        )}
      </button>
      {(publishing || leader) && !open && (
        <div className="bp-state">
          <span role="status">
            {leader ? "Acompanhando " + activeName : shareLabel}
          </span>
          {leader && active && (
            <BoardLiveRead
              context={context}
              name={leader.displayName}
              area={active}
              source={source}
            />
          )}
          <button
            aria-label={
              leader ? "Parar de acompanhar" : "Parar de compartilhar"
            }
            onClick={() => {
              follow(undefined);
              share(undefined);
              close();
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {message && !open && !leader && !publishing && (
        <div role="status" className="bp-state">
          {message}
        </div>
      )}
      {open && (
        <section id={id} className="bp-panel" aria-label="Pessoas no quadro">
          <header>
            <strong>No quadro · {people.length}</strong>
            <button
              type="button"
              aria-label="Fechar participantes"
              onClick={close}
            >
              <X size={16} />
            </button>
          </header>
          <div className="bp-list">
            {people.map((person) => {
              const available = views.some((v) => v.member === person.id);
              const self = person.id === me;
              const watching = person.id === following;
              return (
                <div key={person.id} className="bp-person">
                  <Badge id={person.id} name={person.displayName} />
                  <div>
                    <strong>
                      {person.displayName}
                      {self ? " (você)" : ""}
                    </strong>
                    <small>
                      {self
                        ? sharing === "live"
                          ? "Compartilhando"
                          : publishing
                            ? shareLabel
                            : "Aqui"
                        : available
                          ? "Visão ao vivo"
                          : "Aqui"}
                    </small>
                  </div>
                  {!self && available && (
                    <button
                      type="button"
                      className="bp-follow"
                      aria-label={
                        (watching ? "Parar de acompanhar " : "Acompanhar ") +
                        person.displayName
                      }
                      onClick={() => {
                        if (!watching && !following) checkpoint();
                        share(undefined);
                        follow(watching ? undefined : person.id);
                        close();
                      }}
                    >
                      <Eye size={15} />
                      {watching ? "Parar" : "Seguir"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <footer>
            <button
              type="button"
              onClick={() => {
                follow(undefined);
                share(publishing ? undefined : "starting");
                report("");
                close();
              }}
            >
              <Focus size={17} />
              {publishing
                ? "Parar de compartilhar"
                : "Compartilhar minha visão"}
            </button>
            <p>
              Quem estiver aqui poderá acompanhar a área do quadro que você vê.
            </p>
          </footer>
        </section>
      )}
    </div>
  );
}

function useSharedViews(bus: EventTarget, online: string[]) {
  const [views, update] = useState<SharedArea[]>([]);
  const membersKey = online.join("/");
  useEffect(() => {
    const receive = (event?: Event) => {
      const incoming =
        (event as CustomEvent<ViewEvent[]> | undefined)?.detail ?? [];
      update((old) => {
        if (!incoming.length && !old.length) return old;
        const next = activeViews(old, incoming, Date.now(), online);
        return !incoming.length && next.length === old.length ? old : next;
      });
    };
    const hide = () => {
      if (document.hidden) {
        update([]);
      }
    };
    receive();
    bus.addEventListener("views", receive);
    document.addEventListener("visibilitychange", hide);
    const timer = setInterval(receive, 750);
    return () => {
      bus.removeEventListener("views", receive);
      document.removeEventListener("visibilitychange", hide);
      clearInterval(timer);
    };
  }, [bus, membersKey]);

  return views;
}

// Only read the original room's broadcast. A Freero scene can have entirely
// different coordinates. Never publish its camera through the classic bus.
export function BoardSharedAreas({
  context,
  source,
  bus,
  online,
}: Pick<Props, "context" | "source" | "bus" | "online">) {
  const views = useSharedViews(bus, online);
  return (
    <>
      {views.map((area) => {
        const member = context.members.find((m) => m.id === area.member);
        if (
          !member ||
          member.id === context.bootstrap.membership.id ||
          !online.includes(member.id)
        )
          return null;
        return (
          <BoardLiveRead
            key={member.id}
            context={context}
            source={source}
            area={area}
            name={member.displayName}
            named
          />
        );
      })}
    </>
  );
}
