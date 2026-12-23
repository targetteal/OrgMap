import { CopyPlus, X } from "lucide-react";
import {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { errorMessage } from "../../api";
import { RecordContext } from "./RecordContext";
import { recordSaves } from "./RecordSaveState";
import { service } from "./model";
import {
  duplicateCollectionCommand,
  definitiveDuplicateError,
  focusCollectionCopy,
  UnsavedCollectionError,
} from "./DuplicateCollectionCommand";
import "./DuplicateCollection.css";

export function DuplicateCollection(props: {
  collectionId: string;
  title: string;
  root: HTMLElement | null;
  notify: (text: string) => void;
  menuClose?: () => void;
}) {
  const scope = useContext(RecordContext);
  return scope?.acknowledged ? (
    <DuplicateAction
      key={[
        scope.rootDoc.guid,
        scope.roomId,
        scope.path,
        props.collectionId,
      ].join(":")}
      {...props}
      scope={scope}
    />
  ) : null;
}

function DuplicateAction({
  collectionId,
  title,
  root,
  notify,
  menuClose,
  scope,
}: Parameters<typeof DuplicateCollection>[0] & {
  scope: NonNullable<React.ContextType<typeof RecordContext>>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const alive = useRef(false);
  const stopFocus = useRef<() => void>(() => {});
  const saves = recordSaves(scope.rootDoc);
  const state = useSyncExternalStore(saves.subscribe, saves.snapshot);
  const heading = useId(),
    description = useId();
  const latest = useRef(scope);
  latest.current = scope;
  const generation = useMemo(
    () => Symbol(),
    [collectionId, scope.path, scope.roomId, scope.context, saves],
  );
  const activeGeneration = useRef(generation);
  activeGeneration.current = generation;
  const command = useMemo(
    () =>
      duplicateCollectionCommand({
        collectionId,
        parentPath: scope.path,
        acknowledged: () => latest.current.acknowledged!.current(),
        saved: () => saves.snapshot() === "saved",
        current: () => alive.current && activeGeneration.current === generation,
        post: (body, key) =>
          service(scope.context).post(
            "/rooms/" + scope.roomId + "/duplicate-collection",
            body,
            key,
          ),
      }),
    [collectionId, scope.path, scope.roomId, scope.context, saves, generation],
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopFocus.current();
    };
  }, [command]);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, [open]);
  function close() {
    if (busy) return;
    setOpen(false);
    if (menuClose) menuClose();
    else trigger.current?.focus();
  }
  async function duplicate() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await command.execute();
      if (!result || !alive.current) return;
      dialog.current?.close();
      setOpen(false);
      setUncertain(false);
      const message = `Base de dados duplicada com ${result.records} ${result.records === 1 ? "página interna" : "páginas internas"}.`;
      let displayed = false;
      const editor = root?.closest<HTMLElement>(".tiptap");
      if (editor) {
        stopFocus.current();
        stopFocus.current = focusCollectionCopy(editor, result.id, () => {
          displayed = true;
          notify(message);
        });
      }
      if (!displayed) notify(message + " Aguardando atualização da página.");
    } catch (cause) {
      if (!alive.current || activeGeneration.current !== generation) return;
      if (cause instanceof UnsavedCollectionError) {
        setError(
          "Aguarde a gravação da página e dos registros antes de duplicar. Se houver erro de sincronização, resolva-o primeiro.",
        );
      } else if (definitiveDuplicateError(cause)) {
        setUncertain(false);
        setError(errorMessage(cause));
      } else {
        setUncertain(true);
        setError(
          "A duplicação ainda não foi confirmada. " +
            errorMessage(cause) +
            " Você pode confirmar novamente esta mesma tentativa.",
        );
      }
    } finally {
      if (alive.current && activeGeneration.current === generation)
        setBusy(false);
    }
  }
  return (
    <div className="collection-duplicate">
      <button
        ref={trigger}
        type="button"
        data-popover-option={menuClose ? "" : undefined}
        className={menuClose ? "library-popover-option" : undefined}
        onClick={() => { menuClose?.(); setOpen(true); }}
        aria-haspopup="dialog"
        title="Duplicar base de dados e páginas internas"
      >
        <CopyPlus size={16} aria-hidden="true" /> Duplicar base de dados
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="collection-duplicate-dialog"
          aria-labelledby={heading}
          aria-describedby={description}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <header>
            <h3 id={heading}>Duplicar base de dados</h3>
            <button
              type="button"
              aria-label="Fechar duplicação"
              disabled={busy}
              onClick={close}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <p id={description}>
            Uma cópia independente de{" "}
            <strong>{title.trim() || "Base de dados sem título"}</strong> será criada
            logo abaixo, nesta página.
          </p>
          <p>
            A cópia inclui propriedades, vistas e páginas internas dos itens
            ativos. A lixeira fica de fora.
          </p>
          <p>
            Relações entre itens da base de dados apontam para as cópias. Vínculos
            com outras bases de dados continuam apontando para os mesmos itens.
          </p>
          <p className="collection-duplicate-hint">
            Copiar e colar blocos inclui os dados da base de dados, mas não as páginas
            internas dos itens.
          </p>
          {state !== "saved" && (
            <p role="status">
              {state === "saving"
                ? "Salvando alterações dos registros…"
                : "Há registros com erro de gravação. Resolva a sincronização para duplicar."}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <footer>
            <button type="button" disabled={busy} onClick={close}>
              Cancelar
            </button>
            <button
              type="button"
              className="co-primary"
              disabled={busy || state !== "saved"}
              onClick={() => void duplicate()}
            >
              {busy
                ? "Duplicando…"
                : uncertain
                  ? "Confirmar novamente"
                  : "Duplicar base de dados"}
            </button>
          </footer>
        </dialog>
      )}
    </div>
  );
}
