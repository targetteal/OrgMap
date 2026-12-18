import { RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import type * as Y from "yjs";
import { collectionLimits, type Row } from "./CollectionData";
import "./CollectionTrash.css";

type Records = Y.Map<Y.Map<unknown>>;
type TrashItem = Pick<Row, "id" | "name">;
export type TrashTarget = TrashItem & { collectionId: string };

export function trashedItems(records: Records) {
  const items: TrashItem[] = [];
  for (const [id, row] of records) {
    if (row.get("trashed") !== true) continue;
    const name = row.get("name");
    items.push({ id, name: typeof name === "string" ? name : "" });
  }
  return items;
}

export function setItemTrashed(
  records: Records | undefined,
  id: string,
  trashed: boolean,
) {
  const row = records?.get(id);
  if (!row || (row.get("trashed") === true) === trashed) return false;
  if (trashed) row.set("trashed", true);
  else row.delete("trashed");
  return true;
}

export function deleteTrashedItem(records: Records | undefined, id: string) {
  if (records?.get(id)?.get("trashed") !== true) return false;
  records.delete(id);
  return true;
}

export function trashItemName(item: TrashItem) {
  return item.name.trim() || "Item sem nome";
}

export function CollectionTrash({
  records,
  missingLink,
  notice,
  undo,
  dismiss,
  restore,
  confirmDelete,
  display,
}: {
  records: Records;
  missingLink?: string;
  notice?: { text: string };
  undo?: () => void;
  dismiss: () => void;
  restore: (item: TrashItem) => void;
  confirmDelete: (item: TrashItem) => void;
  display?: { open: boolean; setOpen: (open: boolean) => void; trigger: RefObject<HTMLButtonElement | null> };

}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const expanded = display?.open ?? internalOpen;
  const expand = display?.setOpen ?? setInternalOpen;
  const region = useId();
  const localTrigger = useRef<HTMLButtonElement>(null);
  const trigger = display?.trigger ?? localTrigger;
  const panel = useRef<HTMLElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const items = trashedItems(records);
  const linked =
    missingLink && items.find((item) => item.id.toLowerCase() === missingLink);

  useEffect(() => {
    if (notice) (undoButton.current ?? status.current)?.focus();
  }, [notice]);

  useEffect(() => {
    if (display && expanded) panel.current?.focus({ preventScroll: true });
  }, [!!display, expanded]);

  return (
    <>
      {!display && <button
        ref={trigger}
        className="collection-trash-toggle"
        type="button"
        aria-expanded={expanded}
        aria-controls={region}
        onClick={() => expand(!expanded)}
      >
        <Trash2 size={16} aria-hidden="true" />
        Lixeira{items.length > 0 && <span> ({items.length})</span>}
      </button>}
      {missingLink && !notice && (
        <div className="collection-trash-notice" role="status">
          <span>
            {linked
              ? "O registro deste link está na lixeira."
              : "O registro deste link não está disponível."}
          </span>
          {linked && !expanded && (
            <button type="button" onClick={() => expand(true)}>
              Ver na lixeira
            </button>
          )}
        </div>
      )}
      <div className="collection-trash-notice" hidden={!notice}>
        <span ref={status} role="status" tabIndex={-1}>
          {notice?.text}
        </span>
        {undo && (
          <button type="button" ref={undoButton} onClick={undo}>
            <RotateCcw size={14} aria-hidden="true" /> Desfazer
          </button>
        )}
        <button
          type="button"
          aria-label="Dispensar aviso da lixeira"
          onClick={() => {
            dismiss();
            trigger.current?.focus();
          }}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <section
        id={region}
        ref={panel}
        tabIndex={display ? -1 : undefined}
        className="collection-trash-panel"
        aria-labelledby={`${region}-title`}
        hidden={!expanded}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          expand(false);
          trigger.current?.focus();
        }}
      >
        <header>
          <h3 id={`${region}-title`}>Lixeira da base de dados</h3>
          {display && <button type="button" aria-label="Fechar lixeira" onClick={() => {
            expand(false);
            trigger.current?.focus();
          }}><X size={16} /></button>}
        </header>
        <p>
          {records.size} de {collectionLimits.rows} vagas ocupadas. Itens na
          lixeira continuam usando vagas até a exclusão definitiva.
        </p>
        {items.length ? (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <strong>{trashItemName(item)}</strong>
                <div>
                  <button
                    type="button"
                    aria-label={`Restaurar ${trashItemName(item)}`}
                    onClick={() => restore(item)}
                  >
                    Restaurar
                  </button>
                  <button
                    type="button"
                    aria-label={`Excluir definitivamente ${trashItemName(item)}`}
                    onClick={() => confirmDelete(item)}
                  >
                    Excluir definitivamente
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>A lixeira está vazia.</p>
        )}
      </section>
    </>
  );
}

export function CollectionTrashConfirmation({
  action,
  item,
  cancel,
  confirm,
}: {
  action: "move" | "delete";
  item: TrashItem;
  cancel: () => void;
  confirm: () => void;
}) {
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const safeAction = useRef<HTMLButtonElement>(null);
  const permanent = action === "delete";
  const label = permanent ? "Excluir definitivamente" : "Mover para a lixeira";

  useEffect(() => {
    const current = dialog.current;
    if (!current) return;
    current.showModal();
    safeAction.current?.focus();
    return () => current.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="collection-trash-confirm"
      aria-labelledby={title}
      aria-describedby={description}
      onCancel={(event) => {
        event.preventDefault();
        dialog.current?.close();
        cancel();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h3 id={title}>{label}</h3>
      <p id={description}>
        <strong>{trashItemName(item)}</strong>
        {permanent
          ? " sairá da lixeira. A exclusão é irreversível e inclui as páginas dentro do registro."
          : " sairá das visualizações da base de dados. Você poderá restaurar o item pela lixeira."}
      </p>
      <footer>
        <button
          ref={safeAction}
          type="button"
          onClick={() => {
            dialog.current?.close();
            cancel();
          }}
        >
          Cancelar
        </button>
        <button
          type="button"
          className={permanent ? "collection-trash-danger" : "co-primary"}
          onClick={() => {
            dialog.current?.close();
            confirm();
          }}
        >
          {label}
        </button>
      </footer>
    </dialog>
  );
}
