import { useEffect, useId, useRef, useState } from "react";
import { Bot, RefreshCw, X } from "lucide-react";
import type { AgentInbox } from "../../../../packages/contracts/agent-jobs";
import type { FeatureContext } from "../../feature-contract";
import { service, type Room } from "./model";
import { PersonalBots } from "./PersonalBots";
import "./agent-desk.css";

// Manage the OrgMap grant on its canonical channel. No Fluxer session, history or
// message is passed to an installation. Publishing to Fluxer is a separate capability.
export function FluxerBots({
  c,
  room,
  close,
}: {
  c: FeatureContext;
  room: Room;
  close: () => void;
}) {
  const [busy, working] = useState(false);
  const [revision, refresh] = useState(0);
  const [state, update] = useState<AgentInbox | "loading" | "error">("loading");
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const path = "/rooms/" + room.id + "/agent-jobs";
  const api = service(c);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    update("loading");
    service(c)
      .get<AgentInbox>(path, signal)
      .then(
        (data) => {
          if (!signal.aborted) update(data);
        },
        () => {
          if (!signal.aborted) update("error");
        },
      );
    return () => controller.abort();
  }, [path, revision, c.organizationId, c.bootstrap.authorizationRevision]);
  return (
    <dialog
      className="co-agent-desk fluxer-bots"
      ref={dialog}
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <Bot size={20} />
        <div>
          <strong id={title}>Bots do OrgMap</strong>
          <small>#{room.title}</small>
        </div>
        <button
          type="button"
          aria-label="Fechar bots"
          disabled={busy}
          onClick={close}
        >
          <X size={18} />
        </button>
      </header>
      <div className="co-agent-content">
        {state === "loading" ? (
          <p role="status">Consultando acessos…</p>
        ) : state === "error" ? (
          <div>
            <p role="alert">Não foi possível verificar os bots deste canal.</p>
            <button onClick={() => refresh((n) => n + 1)}>
              <RefreshCw size={16} /> Tentar novamente
            </button>
          </div>
        ) : (
          <PersonalBots
            manageOnly
            agents={state.agents}
            members={c.members}
            api={api}
            path={path}
            channel={"#" + room.title}
            busy={busy}
            working={working}
            done={() => refresh((n) => n + 1)}
          />
        )}
      </div>
    </dialog>
  );
}
