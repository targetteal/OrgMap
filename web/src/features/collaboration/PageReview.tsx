import { preparePageDecision } from "./PageDecision";
import { PageEditMode, type TextMode } from "./PageEditMode";
import { createPortal, flushSync } from "react-dom";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  ArrowUp,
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
  imageReviewId, imageReviewAnchor, reviewRoot,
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
  selection?: { from: number; to: number },
): Anchor | undefined {
  let { from, to } = selection ?? editor.state.selection;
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
  const imageId=imageReviewId(anchor);
  if(imageId){
    const positions:number[]=[];
    editor.state.doc.descendants((n,pos)=>{
      if(n.type.name==="pageImage"&&n.attrs.imageId===imageId)positions.push(pos);
    });
    if(positions.length!==1)return;
    const from=positions[0];
    if(("kind" in anchor)&&anchor.kind==="suggest"&&imageReviewAnchor(imageId,editor.state.doc.nodeAt(from)?.attrs.caption).quote!==anchor.quote)return;
    return {from,to:from+1,imageId};
  }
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
  actions,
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
  actions?: Ref<{ begin: (kind: "comment" | "suggest", imagePos?:number) => void }>;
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
  const [local, contextual] = useState(false);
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
    pristine: boolean;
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
      if (e.defaultPrevented) return;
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
  function compose(anchor: Anchor, text: string, pristine = false) {
    const host = document.createElement("span");
    host.contentEditable = "false";
    host.className = "rv-compose";
    const initial = text.replace(/\r\n?/g, "\n");
    flushSync(() => {
      contextual(false);
      toggle(false);
      startInline({ host, anchor, initial, pristine });
    });
    const field = host.querySelector<HTMLSpanElement>(".rv-writing");
    if (field) {
      // WebKit places the caret before a trailing LF without a following text position.
      field.textContent = initial.endsWith("\n") ? initial + "\u200b" : initial;
      field.focus();
      const range = document.createRange();
      range.selectNodeContents(field);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }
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
        currentInline.current.host
          .querySelector<HTMLSpanElement>(".rv-writing")
          ?.focus();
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
      compose(anchor, text);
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
        /^(insertParagraph|insertLineBreak)$/.test(e.inputType)
          ? "\n"
          : (e.data ?? ""),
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
        propose(
          e.key === "Enter" ? "\n" : "",
          e.key === "Enter" ? undefined : e.key,
        );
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
  function showThread(id: string) {
    if (currentDraft.current || currentInline.current) return;
    highlight(id);
    contextual(true);
    search("");
    filter(false);
    narrow(false);
    toggle(true);
  }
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
          showThread(id);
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
        if(range.imageId){
          marks.push(Decoration.node(range.from,range.to,{class:"rv-image"+(open&&activeThread===root.id?" rv-active":"" )}));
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
        if (root.kind !== "suggest" || !root.text) continue;
        marks.push(
          Decoration.widget(
            range.to,
            () => {
              const el = document.createElement("span");
              el.className = "rv-inline";
              el.contentEditable = "false";
              const word = document.createElement("ins");
              word.textContent = root.text;
              word.title = author(root);
              el.append(word);
              el.dataset.reviewThread = root.id;
              el.tabIndex = 0;
              el.setAttribute("role", "button");
              el.setAttribute(
                "aria-label",
                "Sugestão de " + author(root) + " · " + root.text,
              );
              el.onclick = () => showThread(root.id);
              el.onkeydown = (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  showThread(root.id);
                }
              };
              return el;
            },
            { key: root.id, stopEvent: () => true, ignoreSelection: true },
          ),
        );
      }
      if (local && open && draft?.anchor.quote) {
        const selection = locate(editor, draft.anchor);
        if (selection && !selection.imageId)
          marks.push(
            Decoration.inline(selection.from, selection.to, {
              class: "rv-mark rv-active",
              spellcheck: "false",
            }),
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
            inline.host.querySelector<HTMLSpanElement>(".rv-writing")
              ?.textContent?.replaceAll("\u200b", "") ?? inline.initial;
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
  }, [editor, version, inline, open, activeThread, local, draft?.anchor]);
  function begin(kind: "suggest" | "comment" | "reply", thread?: string) {
    if (locked || (reading && kind === "suggest")) return;
    if (draft || inline) {
      toggle(true);
      report("Conclua o rascunho em andamento.");
      return;
    }
    report("");
    const anchor = thread ? empty : capture(editor);
    if (!anchor || (!anchor.quote && kind === "suggest")) {
      toggle(true);
      report("Selecione até 1.000 caracteres de um único parágrafo.");
      return;
    }
    if (kind === "suggest") {
      compose(anchor, "", true);
      return;
    }
    toggle(true);
    if (!thread) {
      contextual(!!anchor.quote);
      highlight("");
      search("");
      filter(false);
      narrow(false);
    }
    set({ kind, anchor, thread, text: "" });
  }
  useImperativeHandle(actions, () => ({ begin(kind,imagePos){
    if(imagePos===undefined)return begin(kind);
    if(locked || reading || editor.isDestroyed)return;
    if(draft||inline){toggle(true);report("Conclua o rascunho em andamento.");return}
    const n=editor.state.doc.nodeAt(imagePos);
    if(n?.type.name!=="pageImage" || !n.attrs.imageId)return;
    const anchor=imageReviewAnchor(n.attrs.imageId,n.attrs.caption);
    report("");toggle(true);contextual(true);highlight("");search("");filter(false);narrow(false);
    set({kind,anchor,text:kind==="suggest"?n.attrs.caption??"":""});
  }}));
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
    if (kind === "comment" || kind === "suggest") {
      highlight(id);
    }
    if (kind === "resolve") {
      remember(id);
      contextual(false);
    }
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
        body: recordPath
          ? { update }
          : {
              memberId,
              update,
              ...(protectionRevision ? { protectionRevision } : {}),
            },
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
  function finishProposal() {
    const proposal = currentInline.current;
    if (!proposal || editor.isDestroyed) return;
    currentInline.current = undefined;
    const text =
      proposal.host.querySelector<HTMLSpanElement>(".rv-writing")
        ?.textContent?.replaceAll("\u200b", "") ?? proposal.initial;
    startInline(undefined);
    if ((proposal.pristine && !text) || text === proposal.anchor.quote) return;
    if (
      !locate(editor, proposal.anchor) ||
      (!expanded && !text) ||
      !post("suggest", undefined, text, proposal.anchor)
    ) {
      contextual(false);
      set({ kind: "suggest", text, anchor: proposal.anchor });
      report(
        "Não foi possível registrar a sugestão. Confira o trecho e o rascunho.",
      );
      toggle(true);
    }
  }
  useEffect(() => {
    if (!inline) return;
    function leave(event: Event) {
      if (
        event.target instanceof window.Node &&
        inline?.host.contains(event.target)
      )
        return;
      finishProposal();
    }
    document.addEventListener("pointerdown", leave, true);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("pointerdown", leave, true);
      window.removeEventListener("pagehide", leave);
    };
  }, [inline]);
  function author(row: Post) {
    return (
      context.members.find((m) => m.id === row.author)?.displayName ?? "Membro"
    );
  }
  function close() {
    contextual(false);
    toggle(false);
    first.current?.focus();
  }
  const composing = local && draft?.kind === "comment";
  const message = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = message.current;
    if (!field || !open) return;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + "px";
  }, [draft?.text, open, local]);
  function form() {
    if (!draft) return null;
    const suggestion = draft.kind === "suggest";
    const image=imageReviewId(draft.anchor);
    const compact = composing || draft.kind === "reply";
    return (
      <form
        className={compact ? "rv-message" : undefined}
        aria-label={
          composing
            ? "Comentário neste trecho · " + draft.anchor.quote
            : undefined
        }
        onSubmit={(e) => {
          e.preventDefault();
          post(draft.kind, draft.thread, draft.text.trim(), draft.anchor);
        }}
      >
        {!compact && (
          <small className="rv-draft-scope">
            {suggestion
              ? image?"Sugerir legenda da imagem":"Trecho que será substituído"
              : draft.anchor.quote
                ? "Comentário neste trecho"
                : "Comentário na página inteira"}
          </small>
        )}
        {!compact && draft.anchor.quote && (
          <blockquote>{draft.anchor.quote}</blockquote>
        )}
        <textarea
          ref={compact ? message : undefined}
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
          rows={compact ? 1 : 3}
          required
          maxLength={image?1000:2000}
          value={draft.text}
          placeholder={
            suggestion
              ? image?"Escreva a legenda sugerida…":"Substituir pelo texto…"
              : draft.kind === "reply"
                ? "Responder…"
                : "Comentar…"
          }
          onChange={(e) => set({ ...draft, text: e.target.value })}
        />
        <footer>
          <button
            type="button"
            aria-label="Cancelar"
            title="Cancelar"
            onClick={() => {
              set(undefined);
              if (local && !draft.thread) close();
            }}
          >
            {compact ? <X size={15} /> : "Cancelar"}
          </button>
          <button
            type="submit"
            disabled={!draft.text.trim()}
            aria-label={suggestion ? "Enviar sugestão" : "Enviar"}
            title="Enviar · Ctrl/⌘ + Enter"
          >
            {compact ? (
              <ArrowUp size={16} />
            ) : suggestion ? (
              "Enviar sugestão"
            ) : (
              "Enviar"
            )}
          </button>
        </footer>
      </form>
    );
  }
  const dock =
    open && !recordPath && !editor.isDestroyed
      ? editor.view.dom.closest(".ci-workspace")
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
    contextual(false);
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
  const focused = visible.find((x) => x.root.id === activeThread);
  const anchor =
    local && open
      ? draft?.anchor.start
        ? draft.anchor
        : focused?.root
      : undefined;
  useLayoutEffect(() => {
    const surface = panel.current;
    if (!surface || !anchor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    function place() {
      if (!surface || !anchor || editor.isDestroyed) return;
      const range = locate(editor, anchor);
      if (!range) return;
      const rect = (range.imageId ? (editor.view.nodeDOM(range.from) as HTMLElement|null)?.getBoundingClientRect() : undefined) ?? editor.view.coordsAtPos(range.from);
      const edge = dom.getBoundingClientRect().right + 36;
      const w = surface.offsetWidth,
        h = surface.offsetHeight;
      const right = Math.min(edge, window.innerWidth - w - 12);
      const line = document.createRange();
      const start = editor.view.domAtPos(range.from);
      line.setStart(start.node, start.offset);
      line.setEndAfter(
        start.node.parentElement?.closest("p,h1,h2,h3,h4,h5,h6,pre") ??
          start.node,
      );
      const lineEnd = range.imageId ? rect.right : Array.from(line.getClientRects()).reduce(
        (end, box) =>
          box.top < rect.bottom && box.bottom > rect.top
            ? Math.max(end, box.right)
            : end,
        rect.right,
      );
      const side = right > lineEnd + 12;
      const top = side
        ? rect.top - 10
        : rect.bottom + h + 18 <= window.innerHeight || rect.top < h + 18
          ? rect.bottom + 8
          : rect.top - h - 8;
      surface.style.left = Math.max(10, right) + "px";
      surface.style.top =
        Math.max(10, Math.min(top, window.innerHeight - h - 10)) + "px";
    }
    function outside(e: Event) {
      if (
        !inline &&
        (!draft || (composing && !currentDraft.current?.text.trim())) &&
        e.target instanceof HTMLElement &&
        !surface?.contains(e.target) &&
        !first.current?.contains(e.target)
      ) {
        if (composing) set(undefined);
        contextual(false);
        toggle(false);
      }
    }
    place();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    observer?.observe(dom);
    observer?.observe(surface);
    editor.on("update", place);

    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      editor.off("update", place);
      surface.style.removeProperty("top");
      surface.style.removeProperty("left");
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [editor, inline, anchor, !!draft]);
  useEffect(() => {
    if (local && open && !draft && !focused && !error) {
      contextual(false);
      toggle(false);
    }
  }, [local, open, draft, focused, undoable, error]);
  const [pins, setPins] = useState<{ top: number; ids: string[] }[]>([]);
  const body = !editor.isDestroyed
    ? editor.view.dom.closest(".collab-page-content")
    : null;
  useLayoutEffect(() => {
    if (!body || locked || editor.isDestroyed) return;
    let frame = 0;
    function measure() {
      if (!body || editor.isDestroyed) return;
      const base = body.getBoundingClientRect().top;
      const rows: { top: number; ids: string[] }[] = [];
      for (const { root, done } of pending.current) {
        if (done || (root.kind !== "comment" && !imageReviewId(root)) || !root.start) continue;
        const range = locate(editor, root);
        if (!range) continue;
        const rect = (range.imageId ? (editor.view.nodeDOM(range.from) as HTMLElement|null)?.getBoundingClientRect() : undefined) ?? editor.view.coordsAtPos(range.from);
        const top = Math.round((rect.top + rect.bottom) / 2 - base - 12);
        const row = rows.find((row) => Math.abs(row.top - top) < 22);
        if (row) row.ids.push(root.id);
        else rows.push({ top, ids: [root.id] });
      }
      setPins(rows);
    }
    function queue() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(queue) : null;
    observer?.observe(body);
    editor.on("update", queue);
    queue();
    return () => {
      cancelAnimationFrame(frame);
      editor.off("update", queue);
      observer?.disconnect();
    };
  }, [body, editor, locked, version, inline]);
  const review = open && (
    <aside
      data-writer={!!writer || undefined}
      data-composing={composing || undefined}
      ref={panel}
      className={local ? "rv-panel rv-context" : "rv-panel"}
      aria-label="Revisão da página"
    >
      {composing ? null : local ? (
        <header>
          <strong>
            {draft?.kind === "suggest" || focused?.root.kind === "suggest"
              ? "Sugestão"
              : "Comentário"}
          </strong>
          <button
            aria-label="Ver todas as conversas"
            title="Ver todas as conversas"
            onClick={() => contextual(false)}
          >
            <MessageSquareText size={16} />
          </button>
          <button aria-label="Fechar revisão" onClick={close}>
            <X size={16} />
          </button>
        </header>
      ) : (
        <>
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
        </>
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
      {!local && !closed && !draft && !writer && (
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
      {(local ? (focused ? [focused] : []) : visible).map(
        ({ root, children, last, done }) => (
          <article
            key={root.id}
            data-review-id={root.id}
            data-kind={root.kind}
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
                {root.kind === "suggest" ? <del>{root.quote}</del> : root.quote}
              </button>
            )}
            {root.kind === "suggest" ? (
              root.text && <ins>{root.text}</ins>
            ) : (
              <p>{root.text}</p>
            )}
            {children
              .filter((c) => c.kind === "reply")
              .map((c) => (
                <div className="rv-reply" key={c.id}>
                  <div className="rv-by">
                    <span aria-hidden="true">
                      {author(c).slice(0, 1).toUpperCase()}
                    </span>
                    <strong>{author(c)}</strong>
                    <time dateTime={new Date(c.time).toISOString()}>
                      {new Date(c.time).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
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
        ),
      )}
    </aside>
  );
  return (
    <div
      className="review-host"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          if (composing && !draft.text.trim()) set(undefined);
          close();
        }
      }}
    >
      {body &&
        !locked &&
        pins.length > 0 &&
        createPortal(
          <div className="rv-pins">
            {pins.map(({ top, ids }) => (
              <button
                type="button"
                key={ids[0]}
                style={{ top }}
                title={
                  ids.length === 1
                    ? "Abrir comentário"
                    : "Alternar comentários nesta linha"
                }
                aria-label={
                  ids.length === 1
                    ? "Abrir comentário"
                    : "Alternar entre " + ids.length + " comentários"
                }
                aria-expanded={open && ids.includes(activeThread)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  showThread(ids[(ids.indexOf(activeThread) + 1) % ids.length])
                }
              >
                <MessageSquareText size={15} />
                {ids.length > 1 && <small>{ids.length}</small>}
              </button>
            ))}
          </div>,
          body,
        )}
      {inline &&
        createPortal(
          <>
            <span
              className="rv-writing"
              contentEditable="plaintext-only"
              tabIndex={0}
              role="textbox"
              aria-multiline="true"
              aria-label="Texto sugerido"
              onBlur={() => finishProposal()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  const selection = window.getSelection();
                  if (!selection?.rangeCount) return;
                  const range = selection.getRangeAt(0);
                  if (!e.currentTarget.contains(range.commonAncestorContainer))
                    return;
                  range.deleteContents();
                  const newline = document.createTextNode("\n\u200b");
                  range.insertNode(newline);
                  selection.collapse(newline, 2);
                  return;
                }
                if (
                  expanded &&
                  !e.currentTarget.textContent &&
                  (e.key === "Backspace" || e.key === "Delete")
                ) {
                  e.preventDefault();
                  const range = locate(editor, inline.anchor);
                  if (!range) return;
                  if (inline.pristine) {
                    startInline({ ...inline, pristine: false });
                    return;
                  }
                  const backward = e.key === "Backspace";
                  const pos = editor.state.doc.resolve(
                    backward ? range.from : range.to,
                  );
                  const neighbor = backward ? pos.nodeBefore : pos.nodeAfter;
                  if (!neighbor?.isText) return;
                  const length =
                    Array.from(neighbor.text ?? "").at(backward ? -1 : 0)
                      ?.length ?? 0;
                  const anchor = capture(editor, true, undefined, {
                    from: range.from - (backward ? length : 0),
                    to: range.to + (backward ? 0 : length),
                  });
                  if (anchor) {
                    flushSync(() => startInline({ ...inline, anchor }));
                    inline.host
                      .querySelector<HTMLSpanElement>(".rv-writing")
                      ?.focus();
                  }
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  currentInline.current = undefined;
                  startInline(undefined);
                  editor.view.focus();
                }
              }}
            />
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
        onClick={() => {
          contextual(false);
          toggle(local || !open);
        }}
      >
        <MessageSquareText size={17} />
        {roots.filter((r) => !r.done).length || null}
      </button>
      {!!incoming.length && !reading && !open && (
        <button
          className="rv-incoming"
          type="button"
          disabled={!!draft}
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
        disabled={!!draft}
        change={(value) => {
          finishProposal();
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
        (dock && !local
          ? createPortal(
              <div className="review-host rv-dock">{review}</div>,
              dock,
            )
          : review)}
    </div>
  );
}
