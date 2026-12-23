import { LayoutChoice } from "./LayoutChoice";
import { BookmarkPlus, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import {
  collectionViewLimits,
  collectionViewsRoot,
  validView,
  type ViewConfig,
} from "../../../../packages/contracts/collection-views";
import "./saved-views.css";

type Props = {
  doc: Y.Doc;
  collectionId: string;
  config: ViewConfig;
  activeView?: string;
  apply: (config: ViewConfig, key: string, created?: boolean) => void;
};

type Edit =
  | { mode: "save"; name: string }
  | { mode: "rename"; id: string; name: string }
  | { mode: "delete"; id: string };

export function SavedViews({
  doc,
  collectionId,
  config,
  activeView,
  apply,
}: Props) {
  const store = doc.getMap<Y.Map<unknown>>(collectionViewsRoot);
  const [, redraw] = useState(0);
  const [selection, setSelection] = useState("");
  const [edit, setEdit] = useState<Edit>();
  const [message, setMessage] = useState("");
  const selector = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const mode = edit?.mode;

  useEffect(() => {
    function update() {
      redraw((version) => version + 1);
    }
    store.observeDeep(update);
    setSelection("");
    setEdit(undefined);
    setMessage("");
    update();
    return () => store.unobserveDeep(update);
  }, [store, collectionId]);

  useEffect(() => {
    if (mode === "delete") cancelButton.current?.focus();
    if (mode === "save" || mode === "rename") {
      nameField.current?.focus();
      nameField.current?.select();
    }
  }, [mode]);

  const views = Array.from(store)
    .flatMap(([id, entry]) => {
      const view = entry instanceof Y.Map ? entry.toJSON() : null;
      return validView(view) && view.collectionId === collectionId
        ? [{ id, view }]
        : [];
    })
    .sort(
      (a, b) =>
        a.view.name.localeCompare(b.view.name, "pt-BR") ||
        a.id.localeCompare(b.id),
    );
  const selected = views.find(({ id, view }) =>
    activeView !== undefined
      ? id === activeView
      : id === selection &&
        view.layout === config.layout &&
        view.status === config.status &&
        view.sort === config.sort &&
        view.cover === config.cover &&
        view.chartFormat === config.chartFormat &&
        view.itemOpening === config.itemOpening,
  );
  const limitReached =
    store.size >= collectionViewLimits.document ||
    views.length >= collectionViewLimits.collection;

  function closeEditor(focus: "save" | "selector" = "selector") {
    setEdit(undefined);
    (focus === "save" && !saveButton.current?.disabled
      ? saveButton
      : selector
    ).current?.focus();
  }

  function submit() {
    if (!edit) return;
    if (edit.mode === "save") {
      const { layout, status, sort } = config;
      const view = {
        collectionId,
        ...(config.queryConfig ? { queryConfig: config.queryConfig } : {}),
        ...(config.cover ? { cover: config.cover } : {}),
        ...(config.chartFormat ? { chartFormat: config.chartFormat } : {}),
        ...(config.itemOpening ? { itemOpening: config.itemOpening } : {}),
        name: edit.name.trim(),
        layout,
        status,
        sort,
      };
      if (!validView(view)) return;
      const count = Array.from(store.values()).filter(
        (entry) =>
          entry instanceof Y.Map && entry.get("collectionId") === collectionId,
      ).length;
      if (
        store.size >= collectionViewLimits.document ||
        count >= collectionViewLimits.collection
      ) {
        setMessage("O limite de vistas salvas foi atingido.");
        closeEditor();
        return;
      }
      const id = crypto.randomUUID();
      store.set(id, new Y.Map<unknown>(Object.entries(view)));
      setSelection(id);
      apply(config, id, true);
      closeEditor();
      return;
    }

    const entry = store.get(edit.id);
    if (
      !(entry instanceof Y.Map) ||
      entry.get("collectionId") !== collectionId
    ) {
      setMessage("Esta vista não está mais disponível.");
      closeEditor();
      return;
    }
    if (edit.mode === "delete") {
      store.delete(edit.id);
      setSelection("");
    } else {
      const name = edit.name.trim();
      if (!validView({ ...entry.toJSON(), name })) return;
      entry.set("name", name);
    }
    closeEditor();
  }

  function begin(next: Edit) {
    setMessage("");
    setEdit(next);
  }

  return (
    <div
      className="collab-saved-views"
      role="group"
      aria-label="Vistas salvas"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !edit) return;
        event.preventDefault();
        event.stopPropagation();
        closeEditor(edit.mode === "save" ? "save" : "selector");
      }}
    >
      {views.length>0&&<LayoutChoice
        label="Vistas salvas"
        selected={selected?.id ?? ""}
        placeholder="Vistas salvas"
        buttonRef={selector}
        options={views.map(({ id, view }) => [id, view.name])}
        onChange={(value) => {
          const match = views.find(({ id }) => id === value);
          if (!match) return;
          setSelection(match.id);
          setEdit(undefined);
          setMessage("");
          const { layout, status, sort } = match.view;
          apply(
            {
              layout,
              status,
              sort,
              ...(match.view.cover ? { cover: match.view.cover } : {}),
              ...(match.view.chartFormat
                ? { chartFormat: match.view.chartFormat }
                : {}),
              ...(match.view.itemOpening
                ? { itemOpening: match.view.itemOpening }
                : {}),
            },
            match.id,
          );
        }}
      />}
      <button
        type="button"
        ref={saveButton}
        disabled={limitReached}
        title={limitReached ? "Limite de vistas salvas atingido" : undefined}
        onClick={() => begin({ mode: "save", name: "" })}
      >
        <BookmarkPlus size={14} aria-hidden="true" /> Salvar vista
      </button>
      {selected && (
        <>
          <button
            type="button"
            aria-label="Renomear vista"
            title="Renomear vista"
            onClick={() =>
              begin({
                mode: "rename",
                id: selected.id,
                name: selected.view.name,
              })
            }
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Apagar vista"
            title="Apagar vista"
            onClick={() => begin({ mode: "delete", id: selected.id })}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </>
      )}
      {edit && (
        <form
          className="collab-saved-views-edit"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            submit();
          }}
        >
          {edit.mode === "delete" ? (
            <span>
              Apagar a vista “
              {views.find(({ id }) => id === edit.id)?.view.name ?? ""}”?
            </span>
          ) : (
            <input
              ref={nameField}
              aria-label="Nome da vista"
              placeholder="Nome da vista"
              maxLength={collectionViewLimits.name}
              value={edit.name}
              onChange={(event) =>
                setEdit({ ...edit, name: event.target.value })
              }
            />
          )}
          <button
            type="submit"
            disabled={edit.mode !== "delete" && !edit.name.trim()}
          >
            {edit.mode === "delete" ? "Apagar" : "Salvar"}
          </button>
          <button
            type="button"
            ref={cancelButton}
            onClick={() =>
              closeEditor(edit.mode === "save" ? "save" : "selector")
            }
          >
            Cancelar
          </button>
        </form>
      )}
      {message && (
        <span className="collab-saved-views-edit" role="status">
          {message}
        </span>
      )}
    </div>
  );
}
