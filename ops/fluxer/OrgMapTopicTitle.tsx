import { mare } from "@app/orgmap-icons";
import { useState, useRef } from "react";
import { observer } from "mobx-react-lite";
import type { Channel } from "@app/features/channel/models/Channel";
import { canPatchThread } from "@app/features/threads/utils/ThreadActionRules";
import { updateThread } from "@app/features/threads/commands/ThreadCommands";
import { THREAD_NAME_MAX_LENGTH } from "@fluxer/constants/src/ThreadConstants";

export const OrgMapTopicTitle = observer(({ thread }: { thread: Channel }) => {
  const original = thread.name ?? "";
  const allowed = canPatchThread(thread, { name: original });
  const [edit, setEdit] = useState<{ base: string; draft: string } | null>(
    null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLButtonElement>(null);
  const start = () => {
    if (allowed) {
      setError("");
      setEdit({ base: original, draft: original });
    }
  };
  const finish = () => {
    setEdit(null);
    requestAnimationFrame(() => heading.current?.focus());
  };
  const save = async () => {
    if (!edit || busy) return;
    const name = edit.draft.trim();
    if (!name) return setError("Informe um título.");
    if (edit.base !== original)
      return setError(
        "O título mudou durante a edição. Cancele e confira a nova versão.",
      );
    if (name === original) return finish();
    if (!canPatchThread(thread, { name }))
      return setError("Você perdeu a permissão para editar o tópico.");
    setBusy(true);
    try {
      await updateThread(thread, { name });
      finish();
    } catch {
      setError(
        "Não foi possível salvar. Confira sua conexão e tente novamente.",
      );
    } finally {
      setBusy(false);
    }
  };
  if (!edit)
    return allowed ? (
      <span data-orgmap-heading="">
        <button
          ref={heading}
          type="button"
          data-orgmap-topic-title=""
          onDoubleClick={start}
          title="Duplo clique ou F2 para editar"
          aria-keyshortcuts="F2"
          onKeyDown={(e) => {
            if (e.key === "F2" || e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              start();
            }
          }}
        >
          {original}
        </button>
        <button
          type="button"
          data-orgmap-rename=""
          aria-label="Editar título do tópico"
          onClick={start}
        >
          <mare.Pencil size={16} aria-hidden="true" />
        </button>
      </span>
    ) : (
      <>{original}</>
    );
  return (
    <span data-orgmap-edit-topic="">
      <input
        autoFocus
        aria-label="Título do tópico"
        required
        maxLength={THREAD_NAME_MAX_LENGTH}
        value={edit.draft}
        readOnly={busy}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setEdit({ ...edit, draft: e.target.value });
          setError("");
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing || busy) return;
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            finish();
          }
        }}
      />
      {error && <span role="alert">{error}</span>}
      <span>
        <button type="button" disabled={busy} onClick={finish}>
          Cancelar
        </button>
        <button type="button" disabled={busy} onClick={save}>
          {busy ? "Salvando…" : "Salvar"}
        </button>
      </span>
    </span>
  );
});
