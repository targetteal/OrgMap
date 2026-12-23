import { useState, useRef, useId } from "react";
import { createPortal } from "react-dom";
import { LockKeyhole } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { paths } from "./metadata";
import { service, type Detail } from "./model";
import { recordPath } from "./RecordContext";

export function ProtectRecord({ scope, collectionId, rowId, menu = false }: {
  scope: { context: FeatureContext; roomId: string; acknowledged?: { current: () => Promise<boolean> } };
  collectionId: string;
  rowId: string;
  menu?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [dialogHost, setDialogHost] = useState<Element | null>(null);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const saving = useRef(false);

  async function protect() {
    if (saving.current) return;
    saving.current = true;
    wait(true);
    report("");
    try {
      if (scope.acknowledged && !await scope.acknowledged.current()) throw Error();
      const api = service(scope.context);
      const path = "/rooms/" + scope.roomId;
      const { revision } = await api.get<Detail>(path);
      const result = await api.post(path + "/protect-record", {
        collectionId, rowId, confirmedAudience: "personal", expectedRevision: revision,
      });
      scope.context.navigate(paths.pages + "/" + result.id + "?record=" + recordPath(undefined, collectionId, rowId));
    } catch {
      report("Não foi possível proteger o registro. Confira se a base está sincronizada e tente novamente.");
    } finally {
      saving.current = false;
      wait(false);
    }
  }
  const confirmation = (
    <dialog
        ref={dialog}
        className="ci-protect"
        aria-labelledby={titleId}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h3 id={titleId}>Restringir registro</h3>
        <p>O registro, seu conteúdo e seu histórico passarão para seu espaço pessoal. Cópias já recebidas por outras pessoas continuam com elas.</p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="button" className="co-primary" disabled={busy} onClick={() => void protect()}>Tornar registro pessoal</button>
        </footer>
      </dialog>
  );
  return (
    <>
      <button
        type="button"
        aria-label={menu ? "Mover para…" : "Restringir registro"}
        title={menu ? "Mover para o espaço pessoal" : "Restringir registro"}
        data-popover-option={menu || undefined}
        ref={button => {
          if (menu && button) setDialogHost(button.closest(".ci-record-panel"));
        }}
        onClick={() => {
          report("");
          dialog.current?.showModal();
        }}
      >
        <LockKeyhole size={16} aria-hidden="true" />
        {menu && "Mover para…"}
      </button>
      {menu ? dialogHost && createPortal(confirmation, dialogHost) : confirmation}
    </>
  );
}
