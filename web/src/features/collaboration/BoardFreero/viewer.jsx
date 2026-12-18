// Runs only inside the sandbox. Never connect the Freero store to OrgMap.
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import * as Y from "yjs";
import {
  BoardEngine,
  ElementText,
  useEditingId,
  plainToRichText,
  richTextToPlain,
  collectFeatures,
  useCamera,
  useToolId,
  useSelectedElements,
  useElements,
} from "@engine";
import { useCore } from "./engine/context";
import { host } from "@orgmap-host";
import { installLocale } from "@ui";
import engine from "./engine/locales/pt-BR.json";
import ui from "./ui/locales/pt-BR.json";
import { STICKY_COLORS } from "@freero/shared";
import sticky from "./features/sticky/feature";
import stickyElement from "./features/sticky/element";
import text from "./features/text/feature";
import textElement from "./features/text/element";
import penTool from "./features/pen/tool";
import pen from "./features/pen/feature";
import penElement from "./features/pen/element";
import { frameSelection } from "./features/frame/lib/actions";
import frame from "./features/frame/feature";
import frameElement from "./features/frame/element";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  LayoutGrid,
  PenLine,
  Eraser,
  MousePointer2,
  Frame,
  Group,
  Ungroup,
  Lock,
  LockOpen,
  BoxSelect,
  StickyNote,
  Square,
  Circle,
  ArrowRight,
  Copy,
  Undo2,
  Redo2,
  Check,
} from "lucide-react";
import {
  applyMoves,
  planAlign,
  planDistribute,
  planTidy,
  unitsOf,
} from "./features/arrange/lib/arrange";
import { shapeDefaults } from "./features/shape/lib/actions";
import {
  buildConnector,
  styleFromOptions,
} from "./features/connector/lib/model";
import shape from "./features/shape/feature";
import shapeElement from "./features/shape/element";
import connector from "./features/connector/feature";
import connectorElement from "./features/connector/element";
installLocale("pt-BR", { engine, ui });

let draftEditor;
let editing = false;
const swatches = [
  ["Verde", "#8dc5a5"],
  ["Azul", "#92bddf"],
  ["Amarelo", "#f0cb62"],
  ["Rosa", "#e6a7b5"],
];
// Keep projected pages and immutable diagram elements out of the write set
// even if a keyboard shortcut changes their Freero lock state.
const erasedInk = new Set();
function eraseStroke({ editor, point, buttons, button }) {
  if (button !== 0 && !(buttons & 1)) return;
  const hit = editor.hitTest(point, { types: ["pen"], tolerancePx: 9 });
  if (!hit || hit.type !== "pen" || hit.locked) return;
  editor.remove([hit.id]);
  if (projectedOnly.has(hit.id)) erasedInk.add(hit.id);
}
const projectedOnly = new Set();
const dissolved = new Set();
const originalNotes = new Map();
const notePapers = ["green", "blue", "yellow", "pink"];
const noteColors = ["mint", "sky", "lemon", "rose"];
const isCard = (el) => el.type === "sticky" || cardIds.has(el.id);
const cardIds = new Set(),
  pageSlots = new Set();
function FrameTools({ editor }) {
  const elements = useElements();
  const selected = useSelectedElements();
  const current =
    selected.length === 1 && selected[0].type === "frame" ? selected[0] : null;
  const [name, setName] = useState(null);
  const targets = (selected.length ? selected : elements).filter(
    (el) => isCard(el) && !el.frameId && !el.locked,
  );
  const key = JSON.stringify(selected.map((el) => el.id));
  useEffect(() => setName(null), [key]);
  useEffect(() => {
    if (!pageSlots.size) return;
    const slots = elements
      .filter((el) => pageSlots.has(el.id))
      .map(({ id, x, y }) => ({ id, x, y }));
    connection.postMessage({ type: "slots", slots });
  }, [elements]);
  if (
    !current &&
    (!targets.length || (selected.length && selected.length !== targets.length))
  )
    return null;
  const label = current
    ? "Renomear moldura"
    : selected.length
      ? "Emoldurar seleção"
      : "Emoldurar cartões livres";
  function dissolve() {
    if (!current) return;
    editor.beginGesture();
    try {
      editor.updateMany(
        elements
          .filter((el) => el.frameId === current.id)
          .map((el) => ({ id: el.id, patch: { frameId: null } })),
      );
      editor.remove([current.id]);
      if (projectedOnly.has(current.id)) dissolved.add(current.id);
    } finally {
      editor.endGesture();
    }
  }
  if (name === null)
    return (
      <div
        className="om-frame om-frame-actions"
        data-fr-chrome=""
        data-fr-interactive=""
      >
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={() => setName(current?.title ?? "")}
        >
          <Frame size={18} />
          {current ? "Renomear" : "Moldura · " + targets.length}
        </button>
        {current && (
          <button
            type="button"
            aria-label="Desfazer moldura mantendo cartões"
            title="Manter cartões e retirar a moldura"
            onClick={dissolve}
          >
            Desfazer moldura
          </button>
        )}
      </div>
    );
  function confirmFrame() {
    if (!name.trim()) return;
    editor.beginGesture();
    try {
      if (!current) editor.select(targets.map((el) => el.id));
      const id = current?.id ?? frameSelection(editor);
      if (id) {
        // OrgMap derives frame bounds from the cards with 16px on each side.
        const box = !current && editor.getBounds(targets.map((el) => el.id));
        editor.update(id, {
          title: name.trim(),
          ...(box
            ? {
                x: box.x - 16,
                y: box.y - 16,
                w: box.w + 32,
                h: box.h + 32,
                fill: "transparent",
              }
            : {}),
        });
      }
    } finally {
      editor.endGesture();
    }
    setName(null);
  }
  return (
    <div
      role="group"
      data-fr-chrome=""
      data-fr-interactive=""
      className="om-frame"
    >
      <input
        aria-label="Nome da moldura"
        placeholder="Nome da moldura"
        autoFocus
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.nativeEvent.isComposing) confirmFrame();
          if (e.key === "Escape") setName(null);
        }}
      />
      <button
        type="button"
        onClick={confirmFrame}
        disabled={!name.trim()}
        aria-label="Confirmar moldura"
      >
        <Check size={18} />
      </button>
      <button
        type="button"
        aria-label="Cancelar moldura"
        onClick={() => setName(null)}
      >
        ×
      </button>
    </div>
  );
}
// Reserve space for the two editing bars without shrinking narrow boards horizontally.
function draftZoom(editor) {
  const bounds = editor.getBounds(undefined, { visual: true });
  if (!bounds?.h) return 1;
  const { height } = editor.getViewportSize();
  return Math.min(1, Math.max(height * 0.55, height - 264) / bounds.h);
}
const editableShape = (el) => el.type === "shape" && !projectedOnly.has(el.id);
function DiagramTools({ editor }) {
  const core = useCore();
  useEffect(() => {
    core.ui.setState({ phoneEditing: true });
  }, [core]);
  const currentTool = useToolId();
  const inkMode = currentTool === "pen" || currentTool === "om-eraser";
  const [ink, setInk] = useState(swatches[1][1]);
  function draw(tool, color = ink) {
    setFrom(null);
    setNotice("");
    setArranging(false);
    editor.select([]);
    setInk(color);
    editor.setToolOptions("pen", {
      mode: "pen",
      penSize: 1,
      penColor: color,
      smart: false,
    });
    editor.setTool(tool);
  }
  const shapes = useElements().filter((el) => editableShape(el) || isCard(el));
  const hasCards = shapes.some(isCard);
  const open = shapes.filter((el) => !el.locked);
  const locked = shapes.filter((el) => el.locked);
  const picked = useSelectedElements();
  const endpoints = picked.filter(
    (el) => !el.locked && (editableShape(el) || isCard(el)),
  );
  const notes = picked.filter((el) => el.type === "sticky" && !el.locked);
  const selection = picked.filter((el) => editableShape(el) || isCard(el));
  const lockedSelection = selection.filter((el) => el.locked);
  const selected = selection.filter((el) => !el.locked);
  const shapesOnly = selected.length > 0 && selected.every(editableShape);
  const notesOnly = notes.length > 0 && notes.length === selected.length;
  const grouped =
    selected.length > 0 &&
    selected[0].groupId &&
    selected.every((el) => el.groupId === selected[0].groupId);
  const [arranging, setArranging] = useState(false);
  const units = unitsOf(selection, (el) => editor.getBounds([el.id]));
  const canArrange = units.length > 1 && selected.length > 0;
  const distribute = units.filter((unit) => !unit.locked).length >= 3;
  const move = (plan) => {
    applyMoves(editor, plan);
    setArranging(false);
  };
  const ids = selected.map((el) => el.id);
  const selectionKey = JSON.stringify(ids);
  useEffect(() => setArranging(false), [selectionKey]);
  function setLock(items, locked) {
    editor.updateMany(items.map((el) => ({ id: el.id, patch: { locked } })));
    editor.select(items.map((el) => el.id));
    setFrom(null);
  }

  const [from, setFrom] = useState(null);
  const [notice, setNotice] = useState("");
  const active = endpoints.length === 1 ? endpoints[0] : null;
  const add = (kind) => {
    const note = kind === "sticky";
    const w = note ? 240 : 160,
      h = note ? 150 : 96;
    const center = editor.getViewportCenter();
    const near = {
      x: Math.min(1980, Math.max(300, center.x)),
      y: Math.min(1450, Math.max(260, center.y)),
    };
    const origin = from && editor.getElement(from);
    if (origin) {
      const vertical = window.innerWidth < 520;
      near.x = vertical
        ? origin.x + origin.w / 2
        : origin.x + origin.w + 80 + w / 2;
      near.y = vertical
        ? origin.y + origin.h + 80 + h / 2
        : origin.y + origin.h / 2;
    }
    const pos = editor.findFreeSpot({ w, h }, { near, gap: 60 });
    const x = Math.max(0, Math.min(2170, pos.x)),
      y = Math.max(0, Math.min(1630, pos.y));
    const id = editor.create(
      {
        ...(note ? stickyElement[0].defaults() : shapeDefaults(kind)),
        x,
        y,
        w,
        h,
        ...(note
          ? {}
          : {
              fill: swatches[kind === "rect" ? 1 : 0][1],
              fillOpacity: 0.62,
              stroke: "#50666a",
              strokeWidth: 1.6,
            }),
      },
      { select: true },
    );
    if (id)
      editor.zoomToFit(undefined, {
        animate: false,
        area: "viewport",
        maxZoom: draftZoom(editor),
        padding: 60,
      });
    if (id && note) editor.startEditing(id);
  };
  function link(a, b) {
    setFrom(null);
    if (!a || !b || a.id === b.id) return;
    if (
      editor
        .getElements()
        .some(
          (e) =>
            e.type === "connector" &&
            e.start.elementId === a.id &&
            e.end.elementId === b.id,
        )
    ) {
      setNotice("Essa conexão já existe.");
      return;
    }
    const at = (el) => ({
      elementId: el.id,
      anchor: "auto",
      x: el.x + el.w / 2,
      y: el.y + el.h / 2,
    });
    editor.create(
      buildConnector(
        editor,
        at(a),
        at(b),
        styleFromOptions({ routing: "straight", stroke: "#50666a" }),
      ),
    );
    setNotice("");
  }
  useEffect(() => {
    if (from && active && active.id !== from)
      link(editor.getElement(from), active);
  }, [from, active?.id]);
  useEffect(() => {
    const cancel = (e) => {
      if (e.key === "Escape") {
        setArranging(false);
        setFrom(null);
        setNotice("");
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const button = (
    label,
    Icon,
    onClick,
    disabled = false,
    pressed = undefined,
  ) => (
    <button
      type="button"
      title={
        label +
        ({
          "Agrupar no rascunho": " (Ctrl/⌘ G)",
          "Desagrupar no rascunho": " (Ctrl/⌘ Shift G)",
          "Travar no rascunho": " (Ctrl/⌘ Shift L)",
          "Destravar seleção": " (Ctrl/⌘ Shift L)",
        }[label] ?? "")
      }
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
    >
      <Icon size={19} />
    </button>
  );
  useEffect(() => {
    function shortcut(e) {
      if (
        !(e.metaKey || e.ctrlKey) ||
        e.altKey ||
        e.isComposing ||
        editor.getEditingId() ||
        e.target.closest?.("input,textarea,[contenteditable]")
      )
        return;
      const key = e.key.toLowerCase();
      if (key === "g") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        if (e.shiftKey) editor.ungroup(ids);
        else if (selected.length > 1 && !grouped) editor.group(ids);
      } else if (key === "l" && e.shiftKey && selection.length) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) setLock(selection, selected.length > 0);
      }
    }
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [
    editor,
    selectionKey,
    grouped,
    JSON.stringify(lockedSelection.map((el) => el.id)),
  ]);
  const selectionActions = (
    <>
      {canArrange &&
        button(
          "Alinhar e distribuir",
          AlignStartVertical,
          () => setArranging(!arranging),
          false,
          arranging,
        )}
      {grouped
        ? button("Desagrupar no rascunho", Ungroup, () => editor.ungroup(ids))
        : selected.length > 1 &&
          button("Agrupar no rascunho", Group, () => editor.group(ids))}
      {!!selected.length &&
        button("Travar no rascunho", Lock, () => setLock(selected, true))}
      {!!locked.length &&
        button(
          lockedSelection.length
            ? "Destravar seleção"
            : hasCards
              ? "Destravar cartões e formas"
              : "Destravar todas as formas",
          LockOpen,
          () =>
            setLock(lockedSelection.length ? lockedSelection : locked, false),
        )}
    </>
  );
  return (
    <div className="om-edit" data-fr-chrome="" data-fr-interactive="">
      <nav className="om-tools" aria-label="Desenho">
        {inkMode ? (
          <>
            {button("Voltar à seleção", MousePointer2, () => draw("select"))}
            {button(
              "Caneta",
              PenLine,
              () => draw("pen"),
              false,
              currentTool === "pen",
            )}
            {button(
              "Borracha de traços",
              Eraser,
              () => draw("om-eraser"),
              false,
              currentTool === "om-eraser",
            )}
          </>
        ) : (
          <>
            {button("Nova nota", StickyNote, () => add("sticky"))}
            {button("Caneta", PenLine, () => draw("pen"))}
            {button("Retângulo", Square, () => add("rect"))}
            {button("Elipse", Circle, () => add("ellipse"))}
            {button(
              "Conectar formas",
              ArrowRight,
              () => {
                setNotice("");
                if (from) setFrom(null);
                else if (endpoints.length === 2) link(...endpoints);
                else setFrom(active.id);
              },
              !from && !active && endpoints.length !== 2,
              !!from,
            )}
            {button(
              hasCards
                ? "Selecionar cartões e formas livres"
                : "Selecionar formas livres",
              BoxSelect,
              () => {
                setFrom(null);
                editor.select(open.map((el) => el.id));
              },
              !open.length,
            )}
          </>
        )}
        <i />
        {button("Desfazer no rascunho", Undo2, () => editor.undo())}
        {button("Refazer no rascunho", Redo2, () => editor.redo())}
      </nav>
      {inkMode ? (
        currentTool === "pen" ? (
          <nav className="om-colors" aria-label="Cor da caneta">
            {swatches.map(([name, color]) => (
              <button
                key={name}
                type="button"
                title={name}
                aria-label={name}
                aria-pressed={ink === color}
                onClick={() => draw("pen", color)}
              >
                <span style={{ background: color }}>
                  {ink === color && <Check size={15} />}
                </span>
              </button>
            ))}
          </nav>
        ) : (
          <span role="status">Toque ou passe sobre o traço para apagar</span>
        )
      ) : notesOnly && !from && !notice ? (
        <nav className="om-colors" aria-label="Nota">
          {swatches.map(([name, fill], i) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              title={name}
              aria-pressed={notes.every((el) => el.color === notePapers[i])}
              onClick={() =>
                editor.updateMany(
                  notes.map((el) => ({
                    id: el.id,
                    patch: { color: notePapers[i] },
                  })),
                )
              }
            >
              <span style={{ background: fill }}>
                {notes.every((el) => el.color === notePapers[i]) && (
                  <Check size={15} />
                )}
              </span>
            </button>
          ))}
          <i />
          {button(
            "Editar nota",
            PenLine,
            () => editor.startEditing(notes[0].id),
            notes.length !== 1,
          )}
          {button("Duplicar nota", Copy, () =>
            editor.select(editor.duplicate(notes.map((el) => el.id))),
          )}
          {selectionActions}
        </nav>
      ) : from || notice ? (
        <span role="status">{from ? "Escolha ou crie o destino" : notice}</span>
      ) : (
        (!!selected.length || !!locked.length) && (
          <nav className="om-colors" aria-label="Seleção no rascunho">
            {shapesOnly &&
              swatches.map(([name, fill]) => {
                const chosen = selected.every((el) => el.fill === fill);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-label={name}
                    title={name}
                    aria-pressed={chosen}
                    onClick={() =>
                      editor.updateMany(
                        selected.map((el) => ({ id: el.id, patch: { fill } })),
                      )
                    }
                  >
                    <span style={{ background: fill }}>
                      {chosen && <Check size={15} />}
                    </span>
                  </button>
                );
              })}
            {!shapesOnly && (
              <small aria-live="polite">
                {selection.length
                  ? selection.length === 1
                    ? "1 item"
                    : selection.length + " itens"
                  : locked.length + " travados"}
              </small>
            )}
            <i />
            {shapesOnly &&
              button("Duplicar forma", Copy, () =>
                editor.select(editor.duplicate(ids)),
              )}
            {selectionActions}
          </nav>
        )
      )}
      {arranging && canArrange && !from && !notice && (
        <nav className="om-arrange" aria-label="Organizar formas">
          {button("Alinhar à esquerda", AlignStartVertical, () =>
            move(planAlign(units, "left")),
          )}
          {button("Centralizar na horizontal", AlignCenterVertical, () =>
            move(planAlign(units, "center")),
          )}
          {button("Alinhar à direita", AlignEndVertical, () =>
            move(planAlign(units, "right")),
          )}
          {button("Alinhar no topo", AlignStartHorizontal, () =>
            move(planAlign(units, "top")),
          )}
          {button("Centralizar na vertical", AlignCenterHorizontal, () =>
            move(planAlign(units, "middle")),
          )}
          {button("Alinhar na base", AlignEndHorizontal, () =>
            move(planAlign(units, "bottom")),
          )}
          {button(
            "Distribuir na horizontal",
            AlignHorizontalSpaceAround,
            () => move(planDistribute(units, "horizontal")),
            !distribute,
          )}
          {button(
            "Distribuir na vertical",
            AlignVerticalSpaceAround,
            () => move(planDistribute(units, "vertical")),
            !distribute,
          )}
          {button(
            "Organizar em grade",
            LayoutGrid,
            () => move(planTidy(units)),
            selected.length < 2,
          )}
        </nav>
      )}
    </div>
  );
}
let connection;
function ReadingNavigation({ editor }) {
  useEffect(() => {
    draftEditor = editor;
    connection.postMessage("mounted");
    return () => {
      draftEditor = null;
    };
  }, [editor]);
  const { x, y, zoom } = useCamera();
  useEffect(() => {
    parent.postMessage({ type: "orgmap-camera", x, y, zoom }, "*");
  }, [x, y, zoom]);
  const [current, setCurrent] = useState(-1);
  const items = useMemo(
    () =>
      editor
        .getElements()
        .filter((el) => el.type === "sticky" || el.type === "text")
        .sort((a, b) => a.y - b.y || a.x - b.x),
    [editor],
  );
  function show(index) {
    setCurrent(index);
    const target = items[index];
    editor.zoomToFit(target ? [target.id] : undefined, {
      animate: false,
      area: "viewport",
      maxZoom: target ? 1.25 : editing ? draftZoom(editor) : 1,
      padding: 24,
    });
  }
  useEffect(() => {
    editor.setToolOptions("pen", {
      mode: "pen",
      penSize: 1,
      penColor: swatches[1][1],
      smart: false,
    });
    const id = requestAnimationFrame(() => {
      if (editing && !editor.getElements().length)
        editor.setCamera({ x: 100, y: 100, zoom: 1 }, { animate: false });
      else show(-1);
    });
    return () => cancelAnimationFrame(id);
  }, [editor]);
  if (editing)
    return (
      <>
        <DiagramTools editor={editor} />
        {editing && <FrameTools editor={editor} />}
      </>
    );
  if (!items.length) return null;
  return (
    <nav
      className="om-read"
      aria-label="Leitura do diagrama"
      data-fr-chrome=""
      data-fr-interactive=""
    >
      {current < 0 ? (
        <button onClick={() => show(0)}>Ler textos ({items.length})</button>
      ) : (
        <>
          <button onClick={() => show(-1)}>Visão geral</button>
          <button
            aria-label="Texto anterior"
            disabled={current === 0}
            onClick={() => show(current - 1)}
          >
            ←
          </button>
          <span aria-live="polite">
            {current + 1} / {items.length}
          </span>
          <button
            aria-label="Próximo texto"
            disabled={current === items.length - 1}
            onClick={() => show(current + 1)}
          >
            →
          </button>
        </>
      )}
    </nav>
  );
}
// Freero's distance rendering skips the text layer on an empty note.
// Mount its native editor unconditionally while the user is typing.
const StickyView = stickyElement[0].Component;
function EditableNote(props) {
  const { element } = props;
  const editingId = useEditingId();
  if (editingId !== element.id) return <StickyView {...props} />;
  return (
    <div
      className="fr-sticky"
      style={{ background: STICKY_COLORS[element.color] }}
    >
      <ElementText
        element={element}
        field="text"
        padding={12}
        placeholder="Escreva uma ideia…"
        color="#183237"
      />
    </div>
  );
}
const features = collectFeatures({
  "features/orgmap/feature.ts": {
    default: { name: "orgmap", description: "Leitura espacial", owns: [] },
  },
  "features/orgmap/panel.tsx": {
    default: {
      id: "orgmap.read",
      slot: "screen-overlay",
      order: 1,
      Component: ReadingNavigation,
    },
  },
  "features/frame/feature.ts": { default: frame },
  "features/frame/element.tsx": { default: frameElement },
  "features/pen/feature.ts": { default: pen },
  "features/pen/element.tsx": { default: { ...penElement, rotatable: false } },
  "features/pen/tool.tsx": {
    default: [
      { ...penTool, Options: undefined },
      {
        id: "om-eraser",
        label: "Borracha de traços",
        icon: Eraser,
        order: 51,
        placement: "main",
        cursor: "crosshair",
        snapToGrid: false,
        onPointerDown: eraseStroke,
        onPointerMove: eraseStroke,
      },
    ],
  },
  "features/text/feature.ts": { default: text },
  "features/text/element.tsx": { default: textElement },
  "features/sticky/feature.ts": { default: sticky },
  "features/sticky/element.tsx": {
    default: stickyElement.map((def) => ({
      ...def,
      Component: def.type === "sticky" ? EditableNote : def.Component,
      resize: "none",
      rotatable: false,
    })),
  },
  "features/shape/feature.ts": { default: shape },
  "features/shape/element.tsx": {
    default: { ...shapeElement, rotatable: false, textField: undefined },
  },
  "features/connector/feature.ts": { default: connector },
  "features/connector/element.tsx": { default: connectorElement },
});
const root = createRoot(document.getElementById("root"));
window.addEventListener("error", () => parent.postMessage("orgmap-error", "*"));
function load(event) {
  if (
    event.source !== parent ||
    event.data !== "orgmap-init" ||
    !event.ports[0]
  )
    return;
  window.removeEventListener("message", load);
  const port = event.ports[0];
  connection = port;
  port.onmessage = ({ data }) => {
    if (data === "find-items") {
      const items =
        draftEditor?.getElements().flatMap((el) => {
          const type = pageSlots.has(el.id) ? "page" : el.type;
          if (!["sticky", "page", "text", "frame"].includes(type)) return [];
          return [
            {
              id: el.id,
              x: el.x,
              y: el.y,
              type,
              frameId: el.frameId,
              title:
                type === "frame"
                  ? el.title
                  : type === "page"
                    ? ""
                    : type === "sticky"
                      ? richTextToPlain(el.text)
                      : el.text,
            },
          ];
        }) ?? [];
      port.postMessage({ type: "find-items", items });
      return;
    }
    if (data?.type === "locate") {
      if (draftEditor?.getElement(data.id)) {
        if (editing) {
          draftEditor.setTool("select");
          draftEditor.select([data.id]);
        }
        draftEditor.zoomToFit([data.id], {
          animate: false,
          area: "viewport",
          maxZoom: 1.25,
          padding: 32,
        });
      }
      return;
    }
    if (data === "read-geometry") {
      draftEditor?.stopEditing();
      const rows = draftEditor
        ?.getElements()
        .filter(editableShape)
        .map(({ id, x, y, w, h, shape, rotation, fill }) => ({
          fill,
          id,
          x,
          y,
          w,
          h,
          kind: shape,
          rotation,
        }));
      const links = draftEditor
        ?.getElements()
        .filter((el) => el.type === "connector" && !projectedOnly.has(el.id))
        .map((el) => ({ from: el.start.elementId, to: el.end.elementId }));
      const all = draftEditor?.getElements() ?? [];
      const strokes = all
        .filter((el) => el.type === "pen")
        .map(
          ({
            id,
            x,
            y,
            w,
            h,
            baseW,
            baseH,
            points,
            rotation,
            stroke,
            strokeWidth,
            highlighter,
          }) => ({
            id,
            x,
            y,
            w,
            h,
            baseW,
            baseH,
            points,
            rotation,
            stroke,
            strokeWidth,
            highlighter,
          }),
        );
      const erased = [...erasedInk].filter((id) => !draftEditor.getElement(id));
      const items = all
        .filter(isCard)
        .map(({ id, x, y, w, h, rotation, frameId, type, text, color }) => ({
          ...(type === "sticky"
            ? {
                note: {
                  body:
                    originalNotes.has(id) &&
                    plainToRichText(originalNotes.get(id)) === text
                      ? originalNotes.get(id)
                      : richTextToPlain(text),
                  color: noteColors[notePapers.indexOf(color)],
                },
              }
            : {}),
          id,
          x,
          y,
          w,
          h,
          rotation,
          frameId,
        }));
      const frames = all
        .filter((el) => el.type === "frame")
        .map(({ id, title }) => ({ id, title }));
      const removed = [...dissolved].filter(
        (id) => !draftEditor.getElement(id),
      );
      port.postMessage({
        type: "geometry",
        strokes,
        erased,
        rows,
        links,
        items,
        frames,
        removed,
      });
      return;
    }
    const editable = new Set(data.editable);
    for (const id of data.cardIds) cardIds.add(id);
    for (const id of data.pageSlots) pageSlots.add(id);
    const memberships = new Map(data.memberships);
    editing = data.editing;
    if (editing) host.board.role = "editor";
    const doc = new Y.Doc();
    const elements = doc.getMap("elements");
    for (const el of data.elements) {
      if (el.type === "sticky") {
        originalNotes.set(el.id, el.text);
        el.text = plainToRichText(el.text);
      }
      if (!editable.has(el.id)) projectedOnly.add(el.id);
      elements.set(
        el.id,
        cardIds.has(el.id)
          ? { ...el, frameId: memberships.get(el.id) ?? null }
          : editing &&
              !editable.has(el.id) &&
              el.type !== "frame" &&
              el.type !== "pen"
            ? { ...el, locked: true }
            : el,
      );
    }
    const bytes = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    root.render(
      <BoardEngine host={host} features={features} initialState={bytes} />,
    );
  };
  port.postMessage("ready");
}
window.addEventListener("message", load);
window.addEventListener(
  "keydown",
  (e) => {
    if (
      e.key === "/" &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      !e.isComposing &&
      !draftEditor?.getEditingId?.() &&
      !e.target.closest?.("input,textarea,[contenteditable]")
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      connection?.postMessage("find-open");
    }
  },
  true,
);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") parent.postMessage("orgmap-close", "*");
});
