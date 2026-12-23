import { createPortal } from "react-dom";
import { styleRoot } from "../../../../packages/contracts/page-studio";
import { Cover, PageActions } from "./PageStudio";
import { openDatabaseAutomations } from "./BaseAutomations";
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

type RecordHeader = {
  heading: React.ReactNode;
  readOnly: boolean;
  actionHost: HTMLElement | null;
  move?: React.ReactNode;
  archive?: () => void;
  title: string;
};
export function RecordBody({ path, ...header }: RecordHeader & { path?: string }) {
  const { heading } = header;
  const record = useContext(RecordContext);
  if (!record) return heading;
  if (!path)
    return (
      <>{heading}<p className="ci-record-status">Limite de oito níveis de registros atingido.</p></>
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
      {...header}
    />
  );
}

function ConnectedBody({
  path,
  record,
  heading,
  readOnly,
  actionHost,
  move,
  archive,
  title,
}: RecordHeader & {
  path: string;
  record: NonNullable<React.ContextType<typeof RecordContext>>;
}) {
  const { context: c, roomId, rootDoc, acknowledged: parent } = record;
  const sheet = useRef<HTMLDivElement>(null);
  const latestContext = useRef(c);
  latestContext.current = c;
  const acknowledged = useRef<() => Promise<boolean>>(() =>
    Promise.resolve(false),
  );
  const retry = useRef(() => {});
  const refresh = useRef(() => {});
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
    refresh.current = connection.refresh;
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

  const style = view.state === "ready" ? view.doc.getMap<string>(styleRoot) : undefined;
  const [, refreshStyle] = useState(0);
  useEffect(() => {
    const update = () => refreshStyle(version => version + 1);
    style?.observe(update);
    return () => style?.unobserve(update);
  }, [style]);
  const room = record.rooms.find(candidate => candidate.id === roomId);
  const locked = !!room?.locked || (view.state === "ready" && !!view.locked);
  const collection = path.split(".").at(-2)!;
  return (
    <div ref={sheet} className="ci-record-sheet" data-sheet-width={style?.get("width")}>
      {actionHost && view.state === "ready" && createPortal(
        <PageActions c={c} doc={view.doc} roomId={roomId} title={title} locked={locked || readOnly}
          disabled={sync !== "saved"} managed={readOnly} shared refresh={() => { void refresh.current(); }}
          manage={!readOnly ? action => {
            if (action === "edit") {
              const input = sheet.current?.querySelector<HTMLTextAreaElement>(".ci-title");
              input?.focus();
              input?.select();
            }
            if (action === "archive") archive?.();
          } : undefined}
          recordPage={{
            path, move: !locked ? move : undefined, canLock: !readOnly && !room?.locked && (!!room?.personal || c.bootstrap.membership.orgRole === "OWNER"),
            cover: () => sheet.current?.querySelector(":scope > .ci-cover-area > .ps-cover") ?? null,
            automations: !room?.personal && path.split(".").length === 2 && c.bootstrap.membership.orgRole === "OWNER"
              ? () => openDatabaseAutomations(rootDoc, collection) : undefined,
            comments: () => {
              const trigger = sheet.current?.querySelector<HTMLButtonElement>(
                ":scope > .ci-record-body > .collab-page > .co-doc-top .rv-trigger",
              );
              if (trigger?.getAttribute("aria-expanded") !== "true") trigger?.click();
              trigger?.focus();
            },
          }} />, actionHost,
      )}
      <div className="ci-cover-area">
        {style && <Cover style={style} shared />}
      </div>
      {heading}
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
              recordScope={{ roomId, rootDoc, path, acknowledged, locked, title }}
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
    </div>
  );
}
