import { preparePageDecision } from "./PageDecision";
import { PageEditMode, type TextMode } from "./PageEditMode";
import { createPortal, flushSync } from "react-dom";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  MessageSquareText,
  GitPullRequestArrow,
  X,
  Check,
  PencilLine,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import type { Editor } from "@tiptap/core";
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import * as Y from "yjs";
import {
  reviewRoot,
  readReview,
  reviewLimit,
  type Review,
} from "../../../../packages/contracts/page-review";
import type { FeatureContext } from "../../feature-contract";
import "./PageReview.css";

type Anchor = Pick<Review, "quote" | "start" | "end">;
const empty = { quote: "", start: "", end: "" };
function capture(
  editor: Editor,
  suggestion = false,
  remove?: string,
): Anchor | undefined {
  let { from, to } = editor.state.selection;
  const doc = editor.state.doc;
  if (from === to) {
    if (!suggestion) return empty;
    if (remove) {
      const cursor = doc.resolve(from);
      const backward = remove === "Backspace";
      const neighbor = backward ? cursor.nodeBefore : cursor.nodeAfter;
      if (!neighbor?.isText) return;
      const chars = Array.from(neighbor.text ?? "");
      if (backward) from -= chars.at(-1)?.length ?? 0;
      else to += chars[0]?.length ?? 0;
    }
  }
  const $from = doc.resolve(from),
    $to = doc.resolve(to);
  if (!$from.sameParent($to) || to - from > 1000 || !$from.parent.inlineContent)
    return;
  const quote = editor.state.doc.textBetween(from, to);
  if (quote.length !== to - from) return;
  const binding = ySyncPluginKey.getState(editor.state)?.binding;
  if (!binding) return;
  const encode = (pos: number) =>
    btoa(
      String.fromCharCode(
        ...Y.encodeRelativePosition(
          absolutePositionToRelativePosition(
            pos,
            binding.type,
            binding.mapping,
          ),
        ),
      ),
    );
  return { quote, start: encode(from), end: encode(to) };
}
function locate(editor: Editor, anchor: Anchor) {
  if (!anchor.start || editor.isDestroyed) return;
  const binding = ySyncPluginKey.getState(editor.state)?.binding;
  if (!binding) return;
  try {
    const read = (s: string) =>
      relativePositionToAbsolutePosition(
        binding.doc,
        binding.type,
        Y.decodeRelativePosition(
          Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
        ),
        binding.mapping,
      );
    const from = read(anchor.start),
      to = read(anchor.end);
    if (
      from == null ||
      to == null ||
      to < from ||
      !editor.state.doc.resolve(from).parent.inlineContent ||
      to - from !== anchor.quote.length ||
      editor.state.doc.textBetween(from, to) !== anchor.quote ||
      !editor.state.doc.resolve(from).sameParent(editor.state.doc.resolve(to))
    )
      return;
    return { from, to };
  } catch {
    return;
  }
}
type Post = Review & { id: string };
export function PageReview({
  roomId,
  recordPath,
  protectionRevision = 0,
  acknowledged,
  textMode,
  changeMode,
  locked = false,
  expanded = false,
  editor,
  doc,
  context,
}: {
  roomId?: string;
  recordPath?: string;
  protectionRevision?: number;
  acknowledged?: { current: () => Promise<boolean> };
  textMode: TextMode;
  changeMode: (value: TextMode) => void;
  locked?: boolean;
  expanded?: boolean;
  editor: Editor;
  doc: Y.Doc;
  context: FeatureContext;
}) {
  const events = doc.getMap<string>(reviewRoot);
  const [, render] = useState(0);
  const [open, toggle] = useState(false),
    [closed, filter] = useState(false);
  const [draft, set] = useState<{
    kind: "comment" | "suggest" | "reply";
    anchor: Anchor;
    thread?: string;
    text: string;
  }>();
  const [error, report] = useState(""),
    [selected, select] = useState(false);
  const suggesting = textMode === "suggest";
  const reading = textMode === "read";
  const changeRef = useRef(changeMode);
  changeRef.current = changeMode;
  function mode(on: boolean) {
    changeRef.current(on ? "suggest" : "edit");
  }
  useLayoutEffect(() => {
    if (textMode === "edit" || editor.isDestroyed) return;
    const dom = editor.view.dom;
    // Yjs history bypasses the normal ProseMirror transaction filter.
    function history(e: KeyboardEvent) {
      if (
        e.target !== dom ||
        !(e.ctrlKey || e.metaKey) ||
        !["z", "y"].includes(e.key.toLowerCase())
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    dom.addEventListener("keydown", history, true);
    const editable = editor.isEditable;
    const key = new PluginKey("readText");
    if (reading) {
      editor.registerPlugin(
        new Plugin({
          key,
          filterTransaction: (tr) =>
            !tr.docChanged || !!tr.getMeta(ySyncPluginKey)?.isChangeOrigin,
        }),
      );
      editor.setEditable(false, false);
      dom.setAttribute("aria-readonly", "true");
    }
    return () => {
      dom.removeEventListener("keydown", history, true);
      if (reading && !editor.isDestroyed) {
        editor.unregisterPlugin(key);
        editor.setEditable(editable, false);
        dom.removeAttribute("aria-readonly");
      }
    };
  }, [editor, textMode, reading]);
  const [inline, startInline] = useState<{
    anchor: Anchor;
    host: HTMLSpanElement;
    initial: string;
  }>();
  const currentInline = useRef(inline);
  currentInline.current = inline;
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const first = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [onlySuggestions, setSuggestions] = useState(false);
  const [writer, setWriter] = useState("");
  const writerPicker = useRef<HTMLSelectElement>(null);
  function narrow(value: boolean) {
    setSuggestions(value);
    setWriter("");
  }
  useEffect(() => {
    const update = () => render((n) => n + 1);
    const selection = () => select(!editor.state.selection.empty);
    events.observe(update);
    editor.on("selectionUpdate", selection);
    function shortcut(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.altKey &&
        e.key.toLowerCase() === "m" &&
        editor.view.dom.contains(e.target as HTMLElement)
      ) {
        e.preventDefault();
        toggle(true);
        if (!currentDraft.current) begin("comment");
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => {
      events.unobserve(update);
      editor.off("selectionUpdate", selection);
      document.removeEventListener("keydown", shortcut);
    };
  }, [editor, events]);
  // Capture textual changes before the browser or ProseMirror applies them.
  // Other clients' transactions still flow through the Yjs binding.
  useLayoutEffect(() => {
    if (!suggesting || editor.isDestroyed) return;
    const dom = editor.view.dom;
    const key = new PluginKey("suggestOnly");
    editor.registerPlugin(
      new Plugin({
        key,
        filterTransaction: (tr) =>
          !tr.docChanged ||
          !!tr.getMeta(ySyncPluginKey)?.isChangeOrigin ||
          !!tr.getMeta("reviewAccepted"),
      }),
    );
    function propose(text: string, remove?: string) {
      if (currentInline.current) {
        currentInline.current.host.querySelector("input")?.focus();
        return;
      }
      if (currentDraft.current) {
        toggle(true);
        report("Conclua a proposta aberta antes de começar outra.");
        return;
      }
      const anchor = capture(editor, true, remove);
      if (!anchor || (!expanded && (!anchor.quote || remove))) {
        toggle(true);
        report(
          "Selecione um trecho de até 1.000 caracteres em um único parágrafo.",
        );
        return;
      }
      report("");
      const host = document.createElement("span");
      host.contentEditable = "false";
      host.className = "rv-compose";
      flushSync(() => {
        toggle(false);
        startInline({ host, anchor, initial: text });
      });
      const field = host.querySelector("input");
      field?.focus();
      field?.setSelectionRange(text.length, text.length);
    }
    function input(e: InputEvent) {
      if (
        !(e.target instanceof HTMLElement) ||
        e.target.closest("[contenteditable=false]")
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      propose(
        e.data ?? "",
        e.inputType.startsWith("delete")
          ? e.inputType.includes("Backward")
            ? "Backspace"
            : "Delete"
          : undefined,
      );
    }
    function paste(e: ClipboardEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest(".rv-compose,input,textarea,[contenteditable=false]")
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      propose(e.clipboardData?.getData("text/plain") ?? "");
    }
    function keys(e: KeyboardEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest(
          ".rv-compose,.rv-inline,input,textarea,[contenteditable=false]",
        )
      )
        return;
      if (e.key === "Escape") {
        mode(false);
        return;
      }
      if (
        e.key.length === 1 &&
        !e.isComposing &&
        !e.metaKey &&
        !e.altKey &&
        !e.ctrlKey
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        propose(e.key);
        return;
      }
      if (["Enter", "Backspace", "Delete"].includes(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        propose("", e.key === "Enter" ? undefined : e.key);
      }
    }
    dom.addEventListener("beforeinput", input, true);
    dom.addEventListener("paste", paste, true);
    dom.addEventListener("keydown", keys, true);
    return () => {
      dom.removeEventListener("beforeinput", input, true);
      dom.removeEventListener("paste", paste, true);
      dom.removeEventListener("keydown", keys, true);
      if (!editor.isDestroyed) editor.unregisterPlugin(key);
    };
  }, [editor, suggesting, expanded]);
  const items: Post[] = [];
  for (const [id, value] of events) {
    const event = readReview(value);
    if (event) items.push({ ...event, id });
  }
  items.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  const roots = items
    .filter((x) => x.id === x.thread)
    .map((root) => {
      const children = items.filter(
        (x) => x.thread === root.id && x.id !== root.id,
      );
      const last = children.filter((x) => x.kind !== "reply").at(-1);
      return { root, children, last, done: !!last && last.kind !== "reopen" };
    });
  const deciding = useRef(false);
  const [decisionState, setDecisionState] = useState(false);
  const [conflictThread, setConflictThread] = useState("");
  const conflictMessage =
    "Outra pessoa já revisou a sugestão ou o trecho mudou. Confira a versão atual.";
  const [resolved, remember] = useState("");
  const undoable = resolved
    ? roots.find((x) => x.last?.id === resolved && x.last.kind === "resolve")
    : undefined;
  const [query, search] = useState("");
  const [activeThread, highlight] = useState("");
  const pending = useRef(roots);
  pending.current = roots;
  const markers = useRef<PluginKey<DecorationSet>>(
    new PluginKey("reviewMarks"),
  );
  useLayoutEffect(() => {
    const key = markers.current;
    const plugin = new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, set) {
          return tr.getMeta(key) ?? set.map(tr.mapping, tr.doc);
        },
      },
      props: {
        decorations: (state) => key.getState(state),
        handleClick(_view, _pos, event) {
          const id = (event.target as HTMLElement).closest<HTMLElement>(
            "[data-review-thread]",
          )?.dataset.reviewThread;
          if (!id) return false;
          highlight(id);
          search("");
          toggle(true);
          filter(false);
          narrow(false);
          requestAnimationFrame(() =>
            panel.current
              ?.querySelector<HTMLElement>('[data-review-id="' + id + '"]')
              ?.scrollIntoView({ block: "nearest" }),
          );
          return false;
        },
      },
    });
    editor.registerPlugin(plugin);
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(key);
    };
  }, [editor]);
  const [outdated, setOutdated] = useState<Set<string>>(() => new Set());
  const version = items.length;
  const decisions = useRef(decide);
  decisions.current = decide;
  useLayoutEffect(() => {
    function refresh() {
      if (editor.isDestroyed) return;
      const marks: Decoration[] = [];
      const unmatched = new Set<string>();
      for (const { root, done } of pending.current) {
        if (done || !root.start) continue;
        const range = locate(editor, root);
        if (!range) {
          if (root.kind === "suggest") unmatched.add(root.id);
          continue;
        }
        if (range.from < range.to)
          marks.push(
            Decoration.inline(range.from, range.to, {
              "data-review-thread": root.id,
              class:
                (root.kind === "suggest" ? "rv-changed" : "rv-mark") +
                (open && activeThread === root.id ? " rv-active" : ""),
            }),
          );
        if (root.kind !== "suggest") continue;
        marks.push(
          Decoration.widget(
            range.to,
            () => {
              const el = document.createElement("span");
              el.className = "rv-inline";
              el.contentEditable = "false";
              const word = document.createElement("ins");
              word.textContent = root.text || "Excluir";
              word.title = author(root);
              el.append(word);
              const actions = document.createElement("span");
              actions.className = "rv-decisions";
              el.append(actions);
              for (const [label, icon] of [
                ["Aceitar", "✓"],
                ["Rejeitar", "×"],
              ]) {
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = icon;
                button.title = label + " sugestão de " + author(root);
                button.setAttribute("aria-label", button.title);
                button.onclick = () => {
                  if (
                    !pending.current.some(
                      (t) => t.root.id === root.id && !t.done,
                    )
                  )
                    return;
                  void decisions.current(
                    root,
                    label === "Aceitar" ? "accept" : "reject",
                  );
                };
                actions.append(button);
              }
              return el;
            },
            { key: root.id, stopEvent: () => true, ignoreSelection: true },
          ),
        );
      }
      if (inline) {
        const range = locate(editor, inline.anchor);
        if (range) {
          if (range.to > range.from)
            marks.push(
              Decoration.inline(range.from, range.to, { class: "rv-changed" }),
            );
          marks.push(
            Decoration.widget(range.to, inline.host, {
              stopEvent: () => true,
              ignoreSelection: true,
              side: 1,
            }),
          );
        } else {
          const text =
            inline.host.querySelector("input")?.value ?? inline.initial;
          startInline(undefined);
          toggle(true);
          set({ kind: "suggest", text, anchor: inline.anchor });
          report("O trecho mudou. Confira o rascunho antes de continuar.");
        }
      }
      setOutdated((previous) =>
        previous.size === unmatched.size &&
        [...unmatched].every((id) => previous.has(id))
          ? previous
          : unmatched,
      );
      editor.view.dispatch(
        editor.state.tr
          .setMeta(
            markers.current,
            DecorationSet.create(editor.state.doc, marks),
          )
          .setMeta("addToHistory", false),
      );
    }
    let frame = 0;
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    };
    // Rebuild once after Tiptap mounts the initial Yjs binding on reopen.
    refresh();
    queue();
    editor.on("update", queue);
    return () => {
      editor.off("update", queue);
      cancelAnimationFrame(frame);
    };
  }, [editor, version, inline, open, activeThread]);
  function begin(kind: "suggest" | "comment" | "reply", thread?: string) {
    report("");
    const anchor = thread ? empty : capture(editor);
    if (!anchor || (!anchor.quote && kind === "suggest")) {
      report("Selecione até 1.000 caracteres de um único parágrafo.");
      return;
    }
    toggle(true);
    if (!thread) {
      search("");
      filter(false);
      narrow(false);
    }
    set({ kind, anchor, thread, text: "" });
  }
  function post(
    kind: Review["kind"],
    thread?: string,
    text = "",
    anchor = empty,
  ) {
    const id = crypto.randomUUID();
    const raw = JSON.stringify({
      author: context.bootstrap.membership.id,
      time: Date.now(),
      kind,
      thread: thread ?? id,
      text,
      ...anchor,
    });
    if (events.size >= reviewLimit || !readReview(raw)) {
      report("Confira o texto ou o limite de 400 ações de revisão.");
      return false;
    }
    events.set(id, raw);
    if (kind === "resolve") remember(id);
    if (kind === "reopen" && thread) {
      search("");
      filter(false);
      narrow(false);
      highlight(thread);
      requestAnimationFrame(() =>
        panel.current
          ?.querySelector<HTMLElement>(
            '[data-review-id="' + thread + '"] footer button',
          )
          ?.focus(),
      );
    }
    if (kind === "reply" && thread) {
      highlight(thread);
      requestAnimationFrame(() =>
        panel.current
          ?.querySelector<HTMLElement>(
            '[data-review-id="' + thread + '"] footer button',
          )
          ?.focus(),
      );
    }
    if (kind === "reply" || kind === "comment" || kind === "suggest")
      set(undefined);
    report("");
    return true;
  }
  async function decide(root: Post, kind: "accept" | "reject") {
    if (reading || locked || deciding.current || !roomId || !acknowledged)
      return;
    const returnFocus = panel.current?.contains(document.activeElement);
    deciding.current = true;
    setDecisionState(true);
    report("");
    function warn(message: string) {
      if (editor.isDestroyed) return;
      report(message);
      toggle(true);
    }
    try {
      if (!(await acknowledged.current()))
        return warn("Sincronize as edições pendentes antes de revisar.");
      if (editor.isDestroyed) return;
      if (!pending.current.some((x) => x.root.id === root.id && !x.done))
        return warn("Esta sugestão já foi revisada.");
      if (events.size >= reviewLimit)
        return warn("Limite de revisão atingido.");
      const range = kind === "accept" ? locate(editor, root) : undefined;
      if (kind === "accept" && !range)
        return warn(
          "O trecho mudou. Revise o original antes de propor outra edição.",
        );
      const memberId = context.bootstrap.membership.id;
      const decision = preparePageDecision(
        doc,
        editor,
        memberId,
        root.id,
        kind,
        range && { ...range, text: root.text },
      );
      const path =
        "/organizations/" +
        context.organizationId +
        "/collaboration/rooms/" +
        roomId +
        (recordPath ? "/records/" + recordPath : "") +
        "/updates";
      const { key, update } = decision;
      await context.api(path, {
        method: "POST",
        body: recordPath ? { update } : { memberId, update, ...(protectionRevision ? { protectionRevision } : {}) },
        key,
        expectedSessionCsrf: context.session.csrfToken,
      });
      if (editor.isDestroyed) return;
      decision.apply();
      if (returnFocus) writerPicker.current?.focus({ preventScroll: true });
    } catch (error) {
      const conflict =
        (error as { code?: string })?.code === "VERSION_CONFLICT";
      if (conflict && !editor.isDestroyed) setConflictThread(root.id);
      warn(
        conflict
          ? conflictMessage
          : "Não foi possível confirmar a decisão. Confira a sincronização e tente novamente.",
      );
    } finally {
      deciding.current = false;
      if (!editor.isDestroyed) setDecisionState(false);
    }
  }
  function author(row: Post) {
    return (
      context.members.find((m) => m.id === row.author)?.displayName ?? "Membro"
    );
  }
  function close() {
    toggle(false);
    first.current?.focus();
  }
  function form() {
    if (!draft) return null;
    const suggestion = draft.kind === "suggest";
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          post(draft.kind, draft.thread, draft.text.trim(), draft.anchor);
        }}
      >
        {draft.anchor.quote && <blockquote>{draft.anchor.quote}</blockquote>}
        <textarea
          aria-label={suggestion ? "Texto sugerido" : "Comentário"}
          autoFocus
          onKeyDown={(e) => {
            if (
              (e.ctrlKey || e.metaKey) &&
              e.key === "Enter" &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.stopPropagation();
              if (draft.text.trim()) e.currentTarget.form?.requestSubmit();
            }
          }}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          rows={3}
          required
          maxLength={2000}
          value={draft.text}
          placeholder={
            suggestion ? "Substituir pelo texto…" : "Escreva um comentário…"
          }
          onChange={(e) => set({ ...draft, text: e.target.value })}
        />
        <footer>
          <button type="button" onClick={() => set(undefined)}>
            Cancelar
          </button>
          <button type="submit" disabled={!draft.text.trim()}>
            {suggestion ? "Enviar sugestão" : "Enviar"}
          </button>
        </footer>
      </form>
    );
  }
  const dock =
    open && !first.current?.closest("[data-record-editor]")
      ? first.current?.closest(".ci-workspace")
      : null;
  const normalize = (text: string) =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const term = normalize(query.trim());
  const self = context.bootstrap.membership.id;
  const proposals = roots.filter((x) => !x.done && x.root.kind === "suggest");
  const incoming = proposals.filter((x) => x.root.author !== self);
  const authors = new Map<string, { name: string; count: number }>();
  for (const { root } of roots) {
    if (root.kind !== "suggest") continue;
    const row = authors.get(root.author) ?? { name: author(root), count: 0 };
    authors.set(root.author, row);
  }
  for (const { root } of proposals) authors.get(root.author)!.count++;
  // Keep the chosen writer even when another session resolves their final proposal.
  const options = Array.from(authors, ([id, { name, count }]) => ({
    id,
    name,
    count,
  }));
  function openProposals() {
    const firstAuthor = incoming[0]?.root.author;
    if (!firstAuthor) return;
    report("");
    search("");
    filter(false);
    setSuggestions(true);
    setWriter(firstAuthor);
    highlight(incoming[0].root.id);
    toggle(true);
    requestAnimationFrame(() => writerPicker.current?.focus());
  }
  const visible = roots.filter(
    (x) =>
      x.done === closed &&
      (!onlySuggestions || x.root.kind === "suggest") &&
      (!writer || x.root.author === writer) &&
      (!term ||
        [x.root, ...x.children.filter((c) => c.kind === "reply")].some((c) =>
          normalize([author(c), c.quote, c.text].join(" ")).includes(term),
        )),
  );
  const interrupted = draft?.thread
    ? roots.find((x) => x.root.id === draft.thread && x.done)
    : undefined;
  const currentIndex = visible.findIndex((x) => x.root.id === activeThread);
  function step(direction: number) {
    if (!visible.length) return;
    const index =
      currentIndex < 0
        ? direction > 0
          ? 0
          : visible.length - 1
        : (currentIndex + direction + visible.length) % visible.length;
    const root = visible[index].root;
    highlight(root.id);
    report("");
    requestAnimationFrame(() => {
      const item = panel.current?.querySelector<HTMLElement>(
        '[data-review-id="' + root.id + '"]',
      );
      item?.scrollIntoView({ block: "nearest" });
      if (editor.isDestroyed || !root.start) return;
      const range = locate(editor, root);
      if (range)
        editor.view
          .domAtPos(range.from)
          .node.parentElement?.scrollIntoView({ block: "nearest" });
      else report("O trecho foi alterado ou removido.");
    });
  }
  const review = open && (
    <aside
      data-writer={!!writer || undefined}
      ref={panel}
      className="rv-panel"
      aria-label="Revisão da página"
    >
      <header>
        <strong>Revisão</strong>
        {visible.length > 1 && !draft && (
          <div className="rv-step">
            <span aria-live="polite">
              {currentIndex < 0
                ? visible.length + " conversas"
                : currentIndex + 1 + " de " + visible.length}
            </span>
            <button aria-label="Conversa anterior" onClick={() => step(-1)}>
              <ChevronUp size={16} />
            </button>
            <button aria-label="Próxima conversa" onClick={() => step(1)}>
              <ChevronDown size={16} />
            </button>
          </div>
        )}
        <button aria-label="Fechar revisão" onClick={close}>
          <X size={16} />
        </button>
      </header>
      {!writer && (
        <button
          disabled={!!draft || reading}
          aria-pressed={suggesting}
          onClick={() => {
            mode(!suggesting);
            report("");
            filter(false);
            narrow(false);
            if (!suggesting) toggle(false);
          }}
        >
          <PencilLine size={15} />
          {suggesting ? "Voltar à edição" : "Sugerir ao digitar"}
        </button>
      )}
      {suggesting && (
        <small>
          Selecione o trecho e digite a substituição. Esc no texto encerra o
          modo.
        </small>
      )}
      <div className="rv-tabs">
        {["Em aberto", "Sugestões", "Concluídas"].map((name, i) => (
          <button
            key={name}
            aria-pressed={(closed ? 2 : onlySuggestions ? 1 : 0) === i}
            disabled={!!draft}
            onClick={() => {
              filter(i === 2);
              narrow(i === 1);
            }}
          >
            {name} ·{" "}
            {
              roots.filter((r) =>
                i === 2
                  ? r.done
                  : !r.done && (i === 0 || r.root.kind === "suggest"),
              ).length
            }
          </button>
        ))}
      </div>
      {onlySuggestions && (writer || proposals.length > 0) && (
        <select
          className="rv-author"
          ref={writerPicker}
          disabled={!!draft}
          aria-label="Filtrar propostas por autor"
          value={writer}
          onChange={(event) => {
            setWriter(event.target.value);
            highlight("");
            report("");
          }}
        >
          <option value="">Todos os autores · {proposals.length}</option>
          {options.map(({ id, name, count }) => {
            if (!count && id !== writer) return null;
            const namesakes = options.filter(
              (o) => o.name === name && o.id !== self,
            );
            const label =
              id === self
                ? "Você"
                : namesakes.length > 1
                  ? name +
                    " (" +
                    (namesakes.findIndex((o) => o.id === id) + 1) +
                    ")"
                  : name;
            return (
              <option key={id} value={id}>
                {label} · {count}
              </option>
            );
          })}
        </select>
      )}
      {decisionState && <small role="status">Salvando decisão…</small>}
      {!decisionState && writer && !term && !visible.length && (
        <small role="status">
          {acknowledged
            ? "Todas as propostas deste autor foram revisadas."
            : "Nenhuma outra proposta deste autor nesta sessão."}
        </small>
      )}
      {(roots.length > 1 || query) && (
        <input
          className="rv-search"
          type="search"
          placeholder="Buscar nas conversas"
          aria-label="Buscar nas conversas"
          disabled={!!draft}
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.stopPropagation();
              e.preventDefault();
              search("");
            }
          }}
        />
      )}
      {term && !visible.length && (
        <small role="status">Nenhum resultado nesta aba.</small>
      )}
      {error &&
        !(
          error === conflictMessage &&
          outdated.has(conflictThread) &&
          visible.some((x) => x.root.id === conflictThread)
        ) && <small role="alert">{error}</small>}
      {undoable && !closed && !draft && (
        <div className="rv-undo" role="status">
          Conversa resolvida
          <button onClick={() => post("reopen", undoable.root.id)}>
            Desfazer resolução
          </button>
          <button aria-label="Dispensar aviso" onClick={() => remember("")}>
            <X size={14} />
          </button>
        </div>
      )}
      {!closed && !draft && !writer && (
        <div className="rv-actions">
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => begin("comment")}
          >
            <MessageSquareText size={15} />
            Comentar
          </button>
          <button
            onMouseDown={(e) => e.preventDefault()}
            disabled={reading}
            onClick={() => begin("suggest")}
          >
            <PencilLine size={15} />
            Sugerir edição
          </button>
        </div>
      )}
      {interrupted && draft && (
        <section className="rv-recover">
          <p role="alert">
            A conversa foi concluída enquanto você respondia. Seu rascunho
            continua aqui.
          </p>
          <textarea
            aria-label="Resposta pendente"
            readOnly
            onFocus={(e) => e.target.select()}
            value={draft.text}
          />
          <footer>
            <button onClick={() => set(undefined)}>Descartar rascunho</button>
            {interrupted.root.kind === "comment" && (
              <button onClick={() => post("reopen", interrupted.root.id)}>
                Reabrir e continuar
              </button>
            )}
          </footer>
        </section>
      )}
      {!draft?.thread && form()}
      {!closed && !selected && !draft && !roots.length && (
        <p>
          Selecione um trecho para sugerir uma edição ou comente a página
          inteira.
        </p>
      )}
      {!draft &&
        !term &&
        !writer &&
        (closed || onlySuggestions) &&
        !roots.some(
          (x) =>
            x.done === closed &&
            (!onlySuggestions || x.root.kind === "suggest"),
        ) && (
          <small>
            {closed
              ? "Nenhuma conversa concluída."
              : "Nenhuma sugestão pendente."}
          </small>
        )}
      {visible.map(({ root, children, last, done }) => (
        <article
          key={root.id}
          data-review-id={root.id}
          data-active={root.id === activeThread || undefined}
          onFocus={() => highlight(root.id)}
        >
          <div className="rv-by">
            <span aria-hidden="true">
              {author(root).slice(0, 1).toUpperCase()}
            </span>
            <strong>{author(root)}</strong>
            <time dateTime={new Date(root.time).toISOString()}>
              {new Date(root.time).toLocaleString("pt-BR", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          </div>
          {!done && outdated.has(root.id) && (
            <small className="rv-outdated" role="status">
              O trecho mudou. Esta proposta não se aplica mais.
            </small>
          )}
          {root.quote && (
            <button
              className="rv-quote"
              disabled={!done && outdated.has(root.id)}
              title="Localizar trecho"
              onClick={() => {
                highlight(root.id);
                const r = locate(editor, root);
                if (r) {
                  editor
                    .chain()
                    .focus()
                    .setTextSelection(r)
                    .scrollIntoView()
                    .run();
                  report("");
                } else report("Trecho alterado ou removido.");
              }}
            >
              {root.quote}
            </button>
          )}
          {root.kind === "suggest" ? (
            <ins>{root.text || "Excluir trecho"}</ins>
          ) : (
            <p>{root.text}</p>
          )}
          {children
            .filter((c) => c.kind === "reply")
            .map((c) => (
              <div className="rv-reply" key={c.id}>
                <strong>{author(c)}</strong>{" "}
                <time dateTime={new Date(c.time).toISOString()}>
                  {new Date(c.time).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
                <p>{c.text}</p>
              </div>
            ))}
          {done && last && (
            <small>
              {
                {
                  resolve: "Resolvido",
                  accept: "Aceita",
                  reject: "Rejeitada",
                }[last.kind as "resolve" | "accept" | "reject"]
              }{" "}
              · {author(last)}
            </small>
          )}
          {!done && draft?.thread === root.id && form()}
          {!draft && (
            <footer>
              {!done && (
                <button onClick={() => begin("reply", root.id)}>
                  Responder
                </button>
              )}
              {root.kind === "comment" ? (
                <button
                  onClick={() => post(done ? "reopen" : "resolve", root.id)}
                >
                  <Check size={15} />
                  {done ? "Reabrir" : "Resolver"}
                </button>
              ) : (
                !done &&
                !reading && (
                  <>
                    <button
                      disabled={decisionState}
                      onClick={() => void decide(root, "reject")}
                    >
                      Rejeitar
                    </button>
                    <button
                      disabled={decisionState || outdated.has(root.id)}
                      onClick={() => void decide(root, "accept")}
                    >
                      Aceitar
                    </button>
                  </>
                )
              )}
            </footer>
          )}
        </article>
      ))}
    </aside>
  );
  return (
    <div
      className="review-host"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      {inline &&
        createPortal(
          <>
            <input
              aria-label="Texto sugerido"
              type="text"
              defaultValue={inline.initial}
              maxLength={2000}
              placeholder={
                inline.anchor.quote ? "Excluir trecho" : "Inserir texto"
              }
              style={{
                width:
                  Math.max(5, Math.min(28, inline.initial.length + 2)) + "ch",
              }}
              onInput={(e) =>
                (e.currentTarget.style.width =
                  Math.max(5, Math.min(28, e.currentTarget.value.length + 2)) +
                  "ch")
              }
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  inline.host.querySelector("button")?.click();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  startInline(undefined);
                  editor.commands.focus();
                }
              }}
            />
            <button
              type="button"
              aria-label="Enviar sugestão"
              title="Enviar sugestão · Enter"
              onClick={() => {
                const text = inline.host.querySelector("input")?.value ?? "";
                if (!locate(editor, inline.anchor)) {
                  report("O trecho mudou.");
                  toggle(true);
                  return;
                }
                if (
                  text !== inline.anchor.quote &&
                  ((!expanded && !text) ||
                    !post("suggest", undefined, text, inline.anchor))
                ) {
                  report("Confira a proposta e o limite da revisão.");
                  toggle(true);
                  return;
                }
                startInline(undefined);
                editor.commands.focus();
              }}
            >
              ✓
            </button>
            <button
              type="button"
              aria-label="Cancelar sugestão"
              title="Cancelar · Esc"
              onClick={() => {
                startInline(undefined);
                editor.commands.focus();
              }}
            >
              ×
            </button>
          </>,
          inline.host,
        )}
      <button
        className="rv-trigger"
        type="button"
        ref={first}
        aria-label="Comentários e sugestões"
        title="Comentários e sugestões · Ctrl/⌘ + Alt + M"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => toggle(!open)}
      >
        <MessageSquareText size={17} />
        {roots.filter((r) => !r.done).length || null}
      </button>
      {!!incoming.length && !reading && !open && (
        <button
          className="rv-incoming"
          type="button"
          disabled={!!draft || !!inline}
          onClick={openProposals}
          title="Revisar sugestões de outras pessoas"
          aria-label={
            "Revisar sugestões de outras pessoas · " + incoming.length
          }
        >
          <GitPullRequestArrow size={15} />
          <span>Revisar</span>
          {incoming.length}
        </button>
      )}
      <PageEditMode
        value={textMode}
        disabled={!!draft || !!inline}
        change={(value) => {
          // Restore editability first. A deferred focus can close a newly reopened menu.
          flushSync(() => {
            changeMode(value);
            report("");
            filter(false);
            narrow(false);
            toggle(false);
          });
          if (value !== "read" && !editor.isDestroyed) editor.view.focus();
        }}
      />
      {open &&
        !locked &&
        (dock
          ? createPortal(
              <div className="review-host rv-dock">{review}</div>,
              dock,
            )
          : review)}
    </div>
  );
}
