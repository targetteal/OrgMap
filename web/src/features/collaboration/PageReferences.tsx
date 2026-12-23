import { LinkedView } from "./LinkedView";
import { readLinkedView } from "../../../../packages/contracts/linked-view";
import type { RecordPageScope } from "./RecordContext";
import type { PageJump } from "./PageSearchJump";
import type { ReadingPort } from "./ReadingPosition";
import { Node, type Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import {
  ArrowUpRight,
  Columns3,
  FileText,
  Hash,
  Link2,
  Plus,
  PanelRightOpen,
} from "lucide-react";
import { createContext, useContext, useEffect, useId, useState } from "react";
import { type Doc } from "yjs";
import type { FeatureContext } from "../../feature-contract";
import { referenceNode } from "./reference";
type Room = { id: string; kind: string; title: string; parentId?: string | null; personal?:boolean; supportsPageProperties?:boolean; pageStudio?:boolean; studioV2?:boolean; inlineReview?:boolean; protectionRevision?:number; locked?:boolean; circleId?:string|null; managedBy?: "positions" };
type MessageExcerpt = { text: string; author?: string; time?: string };
type PageProps = {
  reviewBar?: HTMLElement | null;
  itemRoute?: string;
  closeItemPage?: () => void;
  onItemSavePending?: (pending: boolean) => void;
  openItemAlongside?: (id: string, route: string) => void;
  refreshCatalog?: () => void;
  heading?: React.ReactNode;
  onReview?: (pending: boolean) => void;
  jump?: PageJump;
  acknowledged?: { current: () => Promise<boolean> };
  roomId?: string;
  recordScope?: RecordPageScope;
  doc: Doc;
  rooms: Room[];
  relationRooms?: Room[];
  open: (id: string, messageId?: string) => void;
  openAlongside?: (id: string) => void;
  context?: FeatureContext;
  readingPort?: ReadingPort;
  resolveMessage?: (
    roomId: string,
    messageId: string,
    signal: AbortSignal,
  ) => Promise<string | MessageExcerpt | null>;
};

const referenceKinds = {
  page: { label: "Página", Icon: FileText },
  board: { label: "Quadro", Icon: Columns3 },
  channel: { label: "Canal", Icon: Hash },
};

function isReferenceKind(kind: string): kind is keyof typeof referenceKinds {
  return kind === "page" || kind === "board" || kind === "channel";
}

const ReferenceContext = createContext<
  Pick<PageProps, "rooms" | "open" | "resolveMessage" | "context" | "openAlongside">
>({ rooms: [], open: () => {} });

function writeAfterReference(editor: Editor, position: number, size: number) {
  const { state, view } = editor;
  const end = position + size;
  const next = state.doc.nodeAt(end);
  const tr = state.tr;
  if (next?.type !== state.schema.nodes.paragraph || next.content.size > 0) {
    tr.insert(end, state.schema.nodes.paragraph.create());
  }
  view.dispatch(
    tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView(),
  );
  return editor.commands.focus();
}

function useMessageExcerpt(
  roomId: string | undefined,
  messageId: string | undefined,
  resolveMessage: PageProps["resolveMessage"],
) {
  const [result, setResult] = useState<{
    roomId: string;
    messageId: string;
    resolver: NonNullable<PageProps["resolveMessage"]>;
    excerpt: MessageExcerpt | null;
  }>();

  useEffect(() => {
    if (!roomId || !messageId || !resolveMessage) {
      setResult(undefined);
      return;
    }

    let request: AbortController | undefined;
    const lookup = resolveMessage;
    const requestedRoom = roomId;
    const requestedMessage = messageId;
    async function load() {
      request?.abort();
      const { signal } = (request = new AbortController());
      let excerpt: MessageExcerpt | null = null;
      try {
        const preview = await lookup(requestedRoom, requestedMessage, signal);
        if (typeof preview === "string") {
          const text = preview.replace(/\s+/g, " ").trim();
          if (text) excerpt = { text };
        } else if (preview?.text.trim()) excerpt = preview;
      } catch {
        // Keep the reference navigable when its preview is unavailable.
      }
      if (!signal.aborted)
        setResult({
          roomId: requestedRoom,
          messageId: requestedMessage,
          resolver: lookup,
          excerpt,
        });
    }

    function refreshVisible() {
      if (!document.hidden) void load();
    }
    void load();
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [roomId, messageId, resolveMessage]);

  return result &&
    result.roomId === roomId &&
    result.messageId === messageId &&
    result.resolver === resolveMessage
    ? result.excerpt
    : null;
}

function ReferenceBlock({ node, selected, editor, getPos, updateAttributes }: NodeViewProps) {
  const { rooms, open, resolveMessage, context, openAlongside } = useContext(ReferenceContext);
  const room = rooms.find(
    (room) => room.id === node.attrs.roomId && isReferenceKind(room.kind),
  );
  const { Icon, label } =
    room && isReferenceKind(room.kind)
      ? referenceKinds[room.kind]
      : { Icon: Link2, label: "Referência" };
  const sectionAnchor = room?.kind === "page" ? node.attrs.sectionAnchor : undefined;
  const messageId =
    room?.kind === "channel" &&
    typeof node.attrs.messageId === "string" &&
    node.attrs.messageId
      ? node.attrs.messageId
      : undefined;
  const cardId =
    room?.kind === "board" && typeof node.attrs.cardId === "string"
      ? node.attrs.cardId
      : undefined;
  const excerpt = useMessageExcerpt(room?.id, messageId, resolveMessage);

  const [expanded, setExpanded] = useState(false);
  const excerptId = useId();
  useEffect(() => setExpanded(false), [room?.id, messageId]);
  const text = excerpt?.text ?? "";
  const chars = Array.from(text);
  const long = chars.length > 180;
  const visible =
    long && !expanded ? chars.slice(0, 177).join("").trimEnd() + "…" : text;
  const linked=readLinkedView(node.attrs.databaseView);
  if(linked && room?.kind==="page")return (
    <NodeViewWrapper className="linked-view" contentEditable={false} data-selected={selected}>
      <LinkedView key={room.id} source={room} config={linked} open={()=>open(room.id)} save={next=>updateAttributes({databaseView:next?JSON.stringify(next):null})}/>
    </NodeViewWrapper>
  );
  return (
    <NodeViewWrapper
      className="collab-page-reference"
      data-selected={selected}
      data-note={!!cardId}
      data-quote={!!excerpt || undefined}
      contentEditable={false}
    >
      <button
        className="collab-page-reference-target"
        type="button"
        disabled={!room}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!room) return;
          if (sectionAnchor && context) context.navigate("/knowledge/" + room.id + "#sec-" + sectionAnchor);
          else open(room.id, cardId ?? messageId);
        }}
      >
        <span className="collab-page-reference-icon">
          <Icon size={18} aria-hidden="true" />
        </span>
        <span className="collab-page-reference-copy">
          <strong>
            {cardId ? "Localizar no quadro · " : ""}
            {room?.title ?? "Referência indisponível"}
          </strong>
          {excerpt?.author ? (
            <small className="cr-byline">
              {excerpt.author} · {excerpt.time}
            </small>
          ) : (
            !cardId && <small>{messageId ? "Mensagem de origem" : sectionAnchor ? "Seção da página" : label}</small>
          )}
          {excerpt && (
            <span id={excerptId} className="collab-page-reference-excerpt">
              {visible}
            </span>
          )}
        </span>
        {room && <ArrowUpRight size={16} aria-hidden="true" />}
      </button>
      {long && (
        <button
          className="cr-expand"
          type="button"
          aria-expanded={expanded}
          aria-controls={excerptId}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Recolher mensagem" : "Ler mensagem inteira"}
        </button>
      )}
      {room?.kind === "page" && openAlongside && (
        <button type="button" className="collab-page-reference-continue"
          aria-label={"Abrir " + room.title + " ao lado"}
          title="Abrir ao lado"
          onMouseDown={event => event.preventDefault()}
          onClick={() => openAlongside(room.id)}>
          <PanelRightOpen size={16} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="collab-page-reference-continue"
        aria-label="Escrever abaixo da referência"
        title="Escrever abaixo da referência"
        onClick={() => {
          const position = getPos();
          if (typeof position === "number")
            writeAfterReference(editor, position, node.nodeSize);
        }}
      >
        <Plus size={18} aria-hidden="true" />
      </button>
    </NodeViewWrapper>
  );
}

const Reference = Node.create({
  name: referenceNode,
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      databaseView: {default:null,rendered:false},
      sectionAnchor: { default: null, rendered: false },
      roomId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-room-id"),
        renderHTML: (attrs) =>
          attrs.roomId ? { "data-room-id": attrs.roomId } : {},
      },
      cardId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-card-id"),
        renderHTML: (attrs) =>
          attrs.cardId ? { "data-card-id": attrs.cardId } : {},
      },
      messageId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-message-id"),
        renderHTML: (attrs) =>
          attrs.messageId ? { "data-message-id": attrs.messageId } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-room-reference][data-room-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      { "data-room-reference": "", ...HTMLAttributes },
      "Referência",
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ReferenceBlock);
  },
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const selection = this.editor.state.selection;
        if (
          !(selection instanceof NodeSelection) ||
          selection.node.type.name !== referenceNode
        )
          return false;
        return writeAfterReference(
          this.editor,
          selection.from,
          selection.node.nodeSize,
        );
      },
    };
  },
});

export {
  isReferenceKind,
  Reference,
  ReferenceContext,
  referenceKinds,
  type PageProps,
  type Room,
};
