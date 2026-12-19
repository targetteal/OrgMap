import { recordSaves } from "./RecordSaveState";
import { useContext, useEffect, useRef, useState } from "react";
import { DraftNotice, type BackupState } from "./DraftNotice";
import { draftJournal } from "./DraftJournal";
import { outbox } from "./model";
import { Page } from "./Page";
import { RecordContext } from "./RecordContext";
import { onRecordChange } from "./RecordSignals";
import {
  connectRecord,
  type RecordSnapshot,
  type RecordView,
} from "./RecordSync";

export function RecordBody({ path }: { path?: string }) {
  const record = useContext(RecordContext);
  if (!record) return null;
  if (!path)
    return (
      <p className="ci-record-status">
        Limite de oito níveis de registros atingido.
      </p>
    );
  const c = record.context;
  return (
    <ConnectedBody
      key={JSON.stringify([
        c.session.account.id,
        c.session.csrfToken,
        c.organizationId,
        c.bootstrap.membership.id,
        record.roomId,
        path,
      ])}
      record={record}
      path={path}
    />
  );
}

function ConnectedBody({
  path,
  record,
}: {
  path: string;
  record: NonNullable<React.ContextType<typeof RecordContext>>;
}) {
  const { context: c, roomId, rootDoc, acknowledged: parent } = record;
  const latestContext = useRef(c);
  latestContext.current = c;
  const acknowledged = useRef<() => Promise<boolean>>(() =>
    Promise.resolve(false),
  );
  const retry = useRef(() => {});
  const [view, setView] = useState<RecordView>({ state: "loading" });
  const [sync, setSync] = useState<"saving" | "saved" | "error">("saved");
  const [backup, setBackup] = useState<BackupState>("clear");

  useEffect(() => {
    const ctx = latestContext.current;
    const scope = roomId + "/records/" + path;
    const address =
      "/organizations/" + ctx.organizationId + "/collaboration/rooms/" + scope;
    const expectedSessionCsrf = ctx.session.csrfToken;
    let delay = 1_500;
    const connection = connectRecord({
      read: async (revision, signal) =>
        (
          await latestContext.current.api<RecordSnapshot>(
            address + (revision ? "?revision=" + revision : ""),
            { signal, expectedSessionCsrf },
          )
        ).data,
      send: (update, key) =>
        latestContext.current.api<{ ok: true }>(address + "/updates", {
          method: "POST",
          body: { update },
          expectedSessionCsrf,
          key,
        }),
      parentAcknowledged: () => parent?.current() ?? Promise.resolve(true),
      pendingOnClose: () =>
        ctx.notify(
          "Há alterações pendentes neste navegador. Reabra o registro para revisá-las. Se estiver na lixeira, restaure-o primeiro.",
        ),
      publish: (next) => {
        if (next.state === "ready") delay = 7_500;
        setView(next);
      },
      reportSave: recordSaves(rootDoc).editor(path),
      status: setSync,
      backup: setBackup,
      box: outbox(ctx, scope),
      journal: draftJournal(ctx, scope),
    });
    acknowledged.current = connection.acknowledged;
    retry.current = connection.retry;
    const disconnect = onRecordChange(rootDoc, connection.refresh);
    const resume = () => {
      if (!document.hidden) void connection.refresh();
    };
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      timer = setTimeout(
        () => {
          resume();
          schedule();
        },
        document.hidden ? 15_000 : delay,
      );
    }
    schedule();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    const guard = ctx.registerNavigationGuard?.(() =>
      connection.dirty() ? "Há alterações pendentes no registro." : null,
    );
    const preventUnload = (event: BeforeUnloadEvent) => {
      if (!connection.dirty()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", preventUnload);
    void connection.refresh();
    return () => {
      clearTimeout(timer);
      disconnect();
      guard?.();
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("beforeunload", preventUnload);
      connection.close();
    };
  }, [rootDoc, roomId, path, parent]);

  return (
    <div className="ci-record-body">
      {view.state === "ready" ? (
        <>
          {sync === "saving" && (
            <p className="ci-record-status ci-record-saving" role="status">
              Salvando…
            </p>
          )}
          {sync === "error" && (
            <DraftNotice
              backup={backup}
              retry={() => retry.current()}
              doc={view.doc}
              roomId={"registro-" + path.split(".").at(-1)}
            />
          )}
          <Page
            jump={record.jump}
            doc={view.doc}
            rooms={record.rooms}
            open={record.open}
            context={c}
            resolveMessage={record.resolveMessage}
            recordScope={{ roomId, rootDoc, path, acknowledged }}
          />
        </>
      ) : (
        <p className="ci-record-status" role="status">
          {view.state === "loading" && "Abrindo registro…"}
          {view.state === "unavailable" &&
            (view.hasDraft
              ? "Conteúdo indisponível. Há alterações pendentes nesta sessão. Reabra o registro quando o acesso voltar."
              : "Conteúdo do registro indisponível.")}
          {view.state === "error" && (
            <>
              Não foi possível abrir o conteúdo.{" "}
              <button type="button" onClick={() => retry.current()}>
                Tentar novamente
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}
