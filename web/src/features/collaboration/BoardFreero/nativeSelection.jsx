import {
  useSelection,
  useToolId,
  useEditingId,
  useChromeHidden,
} from "@engine";
import { host } from "@orgmap-host";
import { FilePlus2, ListChecks, Check, X } from "lucide-react";

// Private to this editor iframe. Wait for pointer-up so a second finger
// starting a pinch never toggles a note on first contact.
const id = "orgmap.notes";
let press;
let before = [];
function eligible(editor, el) {
  return (
    el?.type === "sticky" && !el.locked && !el.groupId && !editor.isHidden(el)
  );
}
function finish(editor, cancel) {
  if (cancel) editor.select(before.filter((key) => editor.getElement(key)));
  editor.setTool("select");
}
export const noteTool = {
  id,
  label: "Selecionar várias notas",
  icon: ListChecks,
  placement: "more",
  minRole: "viewer",
  order: 3,
  snapToGrid: false,
  cursor: "pointer",
  onActivate(editor) {
    before = editor.getSelection();
    editor.select(
      before.filter((key) => eligible(editor, editor.getElement(key))),
    );
  },
  onPointerDown({ target, button, screen, editor }) {
    press =
      button === 0 && eligible(editor, target)
        ? { screen, id: target.id }
        : undefined;
  },
  onPointerUp({ screen, editor }) {
    const start = press;
    press = undefined;
    if (
      !start ||
      Math.hypot(screen.x - start.screen.x, screen.y - start.screen.y) > 10
    )
      return;
    if (eligible(editor, editor.getElement(start.id)))
      editor.select([start.id], "toggle");
  },
  onCancel() {
    press = undefined;
  },
  onDeactivate() {
    before = [];
  },
  onKeyDown(editor, e) {
    if (e.key !== "Enter" && e.key !== "Escape") return false;
    finish(editor, e.key === "Escape");
    return true;
  },
};
export function NoteSelection({ editor }) {
  const selection = useSelection(),
    tool = useToolId();
  const hidden = useChromeHidden(),
    editing = useEditingId();
  if (hidden || editing || document.documentElement.dataset.history)
    return null;
  const active = tool === id;
  if (
    !active &&
    (tool !== "select" ||
      selection.length !== 1 ||
      !eligible(editor, editor.getElement(selection[0])))
  )
    return null;
  return (
    <div
      className="om-note-selection fr-chrome-card"
      data-active={active || undefined}
      data-fr-occludes=""
      data-fr-interactive=""
      data-fr-chrome=""
      role="group"
      aria-label="Seleção por toque"
    >
      {active ? (
        <>
          <span role="status">
            {selection.length === 0
              ? "Toque nas notas"
              : selection.length === 1
                ? "1 nota"
                : selection.length + " notas"}
          </span>
          <button
            aria-label="Concluir seleção"
            onClick={() => finish(editor, false)}
          >
            <Check size={17} />
            Concluir
          </button>
          {host.reviewNotes &&
            selection.length > 0 &&
            selection.length <= 12 && (
              <button
                aria-label="Criar página a partir das notas"
                title="Criar página a partir das notas"
                onClick={() => host.reviewNotes?.(selection)}
              >
                <FilePlus2 size={18} />
              </button>
            )}
          <button
            aria-label="Cancelar seleção"
            onClick={() => finish(editor, true)}
          >
            <X size={17} />
          </button>
        </>
      ) : (
        <button onClick={() => editor.setTool(id)}>
          <ListChecks size={18} />
          Selecionar várias notas
        </button>
      )}
    </div>
  );
}
