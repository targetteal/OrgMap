import * as Y from "yjs";
import { CloudOff, Download, RotateCw, FileClock } from "lucide-react";
import "./draft-notice.css";

export type BackupState =
  "pending" | "protected" | "limited" | "review" | "clear";
export function DraftNotice({
  backup,
  retry,
  doc,
  roomId,
}: {
  backup: BackupState;
  retry: () => void;
  doc: Y.Doc;
  roomId: string;
}) {
  const review = backup === "review";
  const Icon = review ? FileClock : CloudOff;
  return (
    <section className="co-draft-notice" aria-label="Alterações pendentes">
      <Icon size={19} aria-hidden="true" />
      <div role="status">
        <strong>
          {review
            ? "Revise o rascunho antes de sincronizar"
            : "Alterações sem confirmação"}
        </strong>
        <span>
          {review
            ? "A versão abaixo inclui edições sem confirmação. Confira as mudanças antes de reenviar."
            : backup === "protected"
              ? "Cópia local por até 7 dias nesta sessão. Reconecte antes de sair da conta."
              : backup === "pending"
                ? "Guardando a cópia local…"
                : "Mantenha a aba aberta ou baixe o rascunho antes de sair."}
        </span>
      </div>
      <div>
        <button
          title="Baixar rascunho em Yjs"
          aria-label="Baixar rascunho"
          onClick={() => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(
              new Blob([Y.encodeStateAsUpdate(doc).slice().buffer]),
            );
            a.download = roomId + ".yjs";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          }}
        >
          <Download size={16} />
        </button>
        <button className="co-primary" onClick={retry}>
          <RotateCw size={14} />
          {review ? "Sincronizar rascunho" : "Tentar novamente"}
        </button>
      </div>
    </section>
  );
}
