import { PageBlockColor } from "../../../../packages/content/page-block-color";
import { PageImage } from "./PageImage";
import { readPreview } from "./PreviewBatch";
import { usePageHeadingJump } from "./PageHeadingJump";
import { PageTransferDialog } from "./PageTransferDialog";
import type { TextMode } from "./PageEditMode";
import { PageFormatBar } from "./PageFormatBar";
import { PageLinks } from "./PageLinks";
import {usePageCaret} from "./PageCaret";
import {PageIndex} from "./PageIndex";
import {PageReview} from "./PageReview";
import {Cover,usePageStyle} from "./PageStudio";
import {HtmlPanel,HtmlEmbed} from "./HtmlEmbed";
import { PageColumn,PageColumns } from "./PageColumns";
import { PageProperties } from "./PageProperties";
import { Subpage } from "./Subpage";
import { RelationLibrary } from "./RelationLibrary";
import { RecordContext } from "./RecordContext";
import { PageRecovery } from "./PageRecovery";
import { PageGrip } from "./PageGrip";
import { usePageSearchJump } from "./PageSearchJump";
import { pageTablePreferences, TableScope } from "./TablePreferences";
import { capturePosition, restorePosition } from "./ReadingPosition";
import { Callout, Fold, Outline } from "./PageSections";
import Collaboration from "@tiptap/extension-collaboration";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { EditorContent, useEditor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  createSlashExtension,
  SlashOptions,
  type SlashMenu,
} from "./BlockMenu";
import { Collection } from "./Collection";
import {
  KnowledgeMention,
  KnowledgeMentionContext,
  useKnowledgeMentions,
} from "./KnowledgeMentions";
import "./page.css";
import { readMentionText } from "./ChatMentionText";
import { Reference, ReferenceContext, type PageProps } from "./PageReferences";
import { BlockKeyboard, PageLink, PageTools } from "./PageTools";
import { baseItemOrigin, type BaseItemOrigin } from "./BaseItemRoute";
import { BaseItemFields } from "./BaseItemFields";
import { createPortal } from "react-dom";

export { appendReference } from "./reference";

export function Page({
  heading,
  reviewBar,
  itemRoute,
  closeItemPage,
  onItemSavePending,
  refreshCatalog,
  onReview,
  doc,
  acknowledged,
  roomId,
  recordScope,
  rooms,
  relationRooms,
  open,
  openAlongside,
  openItemAlongside,
  context,
  resolveMessage,
  readingPort,
  jump,
}: PageProps) {
  const [menu, setMenu] = useState<SlashMenu | null>(null);
  const [collectionNotice, setCollectionNotice] = useState("");
  const menuId = useId();
  const mentions = useKnowledgeMentions(context);
  const page = rooms.find(r => r.id === (recordScope?.roomId ?? roomId));
  const routeOrigin = roomId && context && !recordScope ? baseItemOrigin(itemRoute ?? context.path, roomId) : undefined;
  const parent = page?.parentId;
  const originKey = context && roomId && parent && !recordScope && !routeOrigin
    ? [context.organizationId, context.bootstrap.membership.id, context.bootstrap.authorizationRevision, roomId, parent].join(":")
    : "";
  const [originLookup, setOriginLookup] = useState<{ key: string; origin?: BaseItemOrigin }>();
  useEffect(() => {
    if (!originKey || !context || !roomId) return;
    const controller = new AbortController();
    void context.api<Partial<BaseItemOrigin>>(
      "/organizations/" + context.organizationId + "/collaboration/rooms/" + roomId + "/base-item-origin",
      { signal: controller.signal },
    ).then(({ data }) => {
      if (!controller.signal.aborted) setOriginLookup({ key: originKey,
        origin: data.roomId && data.path && data.collectionId
          ? { roomId: data.roomId, path: data.path, collectionId: data.collectionId } : undefined,
      });
    }).catch(() => {
      if (!controller.signal.aborted) setOriginLookup({ key: originKey });
    });
    return () => controller.abort();
  }, [originKey]);
  const origin = routeOrigin ?? (originLookup?.key === originKey ? originLookup.origin : undefined);
  const resolvingOrigin = !!originKey && originLookup?.key !== originKey;
  const locked = page?.locked || recordScope?.locked;
  const managed = page?.managedBy === "positions";
  const preferences = useMemo(
    () => pageTablePreferences(doc, context, roomId, acknowledged),
    [
      doc,
      acknowledged,
      roomId,
      context?.session,
      context?.organizationId,
      context?.bootstrap.membership.id,
    ],
  );
  const contextRef = useRef(context);
  const mentionRef = useRef(mentions);
  const roomsRef = useRef(rooms);
  useLayoutEffect(() => {
    contextRef.current = context;
    roomsRef.current = rooms;
    mentionRef.current = mentions;
  }, [rooms, mentions, context]);
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: !managed,
      extensions: [
        PageBlockColor,
        StarterKit.configure({
          undoRedo: false,
          trailingNode: false,
          link: false,
        }),
        Collaboration.configure({ document: doc, field: "default" }),
        PageLink,
        PageImage.configure({notify:setCollectionNotice}),
        PageColumn,PageColumns, HtmlEmbed,
        Callout,
        Fold,
        Outline,
        TaskList,
        TaskItem.configure({
          nested: true,
          a11y: {
            checkboxLabel: (node) =>
              "Tarefa · " + (node.firstChild?.textContent || "Sem título"),
          },
        }),
        KnowledgeMention,
        Collection.configure({ doc, notify: setCollectionNotice }),
        TableKit.configure({ table: { renderWrapper: true } }),
        Reference,
        BlockKeyboard,
        createSlashExtension(
          setMenu,
          () => roomsRef.current,
          () => mentionRef.current,
          async (id, signal) => {
            const current = contextRef.current;
            if (!current) return [];
            const item = await readPreview(current, id, undefined, signal);
            return contextRef.current?.bootstrap.authorizationRevision === current.bootstrap.authorizationRevision &&
              contextRef.current?.organizationId === current.organizationId &&
              contextRef.current?.bootstrap.membership.id === current.bootstrap.membership.id
              ? (item?.preview?.headings ?? []) : [];
          },
        ),
      ],
      editorProps: {
        attributes: {
          role: managed ? "region" : "textbox",
          "aria-label": recordScope
            ? "Conteúdo do registro"
            : "Conteúdo da página",
          ...(!managed && {
            "aria-multiline": "true",
            "aria-describedby": `${menuId}-help`,
          }),
        },
      },
    },
    [doc, managed],
  );
  usePageHeadingJump(editor, doc, recordScope ? undefined : roomId);
  usePageCaret(editor,context&&roomId&&!recordScope&&!readingPort&&!jump
    ? JSON.stringify([context.organizationId,context.bootstrap.membership.id,roomId]):undefined);
  const capture = readingPort?.capture,
    saved = readingPort?.saved;
  useLayoutEffect(() => {
    if (!editor || !capture) return;
    capture.current = () =>
      editor.isDestroyed ? undefined : capturePosition(doc, editor.view.dom);
    const frame =
      saved &&
      requestAnimationFrame(() => {
        if (!editor.isDestroyed) restorePosition(doc, editor.view.dom, saved);
      });
    return () => {
      capture.current = null;
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [editor, doc, capture, saved]);
  usePageSearchJump(
    editor,
    doc,
    jump?.recordPath === recordScope?.path ? jump : undefined,
  );
  const readableSource = useMemo(() => {
    if (!resolveMessage) return undefined;
    const items = [
      ...mentions,
      ...(context?.members ?? []).map((m) => ({
        kind: "member" as const,
        id: m.id,
        title: m.displayName,
        path: "/members/" + m.id,
      })),
    ];
    return async (...args: Parameters<typeof resolveMessage>) => {
      const value = await resolveMessage(...args);
      if (!value) return null;
      return typeof value === "string"
        ? readMentionText(value, items).text
        : { ...value, text: readMentionText(value.text, items).text };
    };
  }, [context?.members, mentions, resolveMessage]);
  const record = useMemo(() => {
    const scope =
      recordScope ??
      (roomId ? { roomId, rootDoc: doc, acknowledged } : undefined);
    return scope && context
      ? { ...scope, rooms, relationRooms, open, openItemAlongside, resolveMessage, context, jump }
      : null;
  }, [
    recordScope,
    jump,
    roomId,
    doc,
    acknowledged,
    rooms,
    relationRooms,
    open,
    openItemAlongside,
    resolveMessage,
    context,
  ]);
  const appearance=usePageStyle(doc)
  const html=appearance.get("format")==="html"
  const [mode, setMode] = useState<{id:string;value:TextMode}>();
  const reviewActions = useRef<{ begin: (kind: "comment" | "suggest", imagePos?:number) => void }>(null);
  const textMode = editor && mode?.id === editor.instanceId && !html && !locked && context && rooms.some(r=>r.pageStudio) ? mode.value : "edit";
  const review = editor && !managed && !html && context && rooms.some(r => r.pageStudio) ? (
    <PageReview
      actions={reviewActions}
      key={editor.instanceId + "-review"} editor={editor} doc={doc} context={context}
      roomId={recordScope?.roomId ?? roomId} recordPath={recordScope?.path}
      protectionRevision={rooms.find(r => r.id === roomId)?.protectionRevision}
      acknowledged={recordScope?.acknowledged ?? acknowledged} textMode={textMode}
      changeMode={value => setMode({ id: editor.instanceId, value })}
      locked={locked} expanded={rooms.find(r => r.id === roomId)?.inlineReview}
    />
  ) : null;
  const direct = textMode === "edit";
  const references = useMemo(
    () => ({ rooms, open, openAlongside, context, resolveMessage: readableSource }),
    [rooms, open, openAlongside, context, readableSource],
  );
  useEffect(() => {
    setMenu(null);
  }, [doc]);

  return (
    <RecordContext.Provider value={record}>
      <RelationLibrary doc={doc}>
        <ReferenceContext.Provider value={references}>
          <KnowledgeMentionContext.Provider
            value={{ mentions, navigate: context?.navigate }}
          >
            {editor && !html && (roomId || recordScope) && context && (
              <PageTransferDialog key={editor.instanceId + "-transfer"} editor={editor} doc={doc}
                canEdit={direct && !locked} title={recordScope?.title ?? rooms.find(r=>r.id===roomId)?.title ?? "Página"} />
            )}
            {editor && direct && !html && !locked && !recordScope && roomId && context && (
              <PageFormatBar key={editor.instanceId+"-format"} editor={editor} />
            )}
            {editor && !html && !recordScope && roomId && <PageIndex key={editor.instanceId + "-index"} editor={editor}/>}
            {review && reviewBar && createPortal(review, reviewBar)}
            <section
              className="collab-page"
              inert={!!locked && !html && !managed}
              data-text-mode={textMode}
              data-html-page={html||undefined}
              data-page-font={appearance.get('font')}
              data-page-width={appearance.get('width')}
              data-page-size={appearance.get('size')}
              data-record-editor={!!recordScope || undefined}
              aria-label={
                recordScope ? "Editor de registro" : "Editor de página"
              }
            >
              {editor && (
                <PageRecovery
                  onReview={onReview}
                  key={editor.instanceId + "-recover"}
                  editor={editor}
                  doc={doc}
                />
              )}
              {!html&&!recordScope&&<Cover style={appearance} roomId={roomId} shared={rooms.find(r=>r.id===roomId)?.studioV2}/>}
              {!html&&<div className="co-doc-top">
                {heading}
              {reviewBar === undefined && review}
                {!direct && (
                  <span id={menuId+"-help"} className="collab-page-help">
                    {textMode==="read" ? "Leitura do texto. Selecione um trecho para comentar." : "Digite uma sugestão ou use Esc para voltar à edição."}
                  </span>
                )}
                {editor && direct && !html && !managed && (
                  <PageTools
                    review={review && !locked ? kind => reviewActions.current?.begin(kind) : undefined}
                    key={editor.instanceId}
                    editor={editor}
                    helpId={`${menuId}-help`}
                  />
                )}
              </div>}
              {origin && roomId && record && (
                <BaseItemFields key={origin.roomId + "/" + origin.path + "/" + roomId}
                  origin={origin} pageId={roomId} close={closeItemPage} onSavePending={onItemSavePending} />
              )}
              {!origin && !resolvingOrigin && !html && roomId && !recordScope && context && !managed && (
                <PageProperties refreshCatalog={refreshCatalog} key={roomId} doc={doc} roomId={roomId} rooms={rooms} context={context} open={open}/>
              )}
              {collectionNotice && (
                <div className="collab-collection-notice" role="status">
                  {collectionNotice}
                  <button
                    type="button"
                    aria-label="Fechar aviso da base de dados"
                    onClick={() => setCollectionNotice("")}
                  >
                    <X size={16} />
                  </button>
                </div>
              )}
              {html&&<HtmlPanel key={String(locked)} page readOnly={locked} back={locked?undefined:()=>appearance.set("format","blocks")} code={appearance.get("code")??""} save={code=>appearance.set("code",code)}/>}
              <TableScope.Provider value={preferences}>
                <EditorContent
                  editor={editor}
                  hidden={html}
                  className="collab-page-content"
                  data-write-gaps={(direct && !locked && !managed && !html) || undefined}
                  onMouseDownCapture={event => {
                    if (!editor?.isEditable || !direct || locked || managed || html ||
                        event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
                    const { view, state } = editor;
                    const target = event.target;
                    let pos = state.doc.content.size;
                    if (target === event.currentTarget || target === view.dom) {
                      const last = state.doc.lastChild;
                      const block = last && view.nodeDOM(pos - last.nodeSize);
                      if (!(block instanceof Element) || event.clientY < block.getBoundingClientRect().bottom) return;
                    } else {
                      // The blank strip belongs to the node view wrapper, outside its controls.
                      if (!(target instanceof HTMLElement) || target.parentElement !== view.dom) return;
                      const base = target.querySelector(":scope > .collab-collection");
                      if (!base || event.clientY >= base.getBoundingClientRect().top) return;
                      pos = view.posAtDOM(view.dom, Array.prototype.indexOf.call(view.dom.childNodes, target));
                      if (state.doc.nodeAt(pos)?.type.name !== "knowledgeCollection") return;
                    }

                    event.preventDefault();
                    event.stopPropagation();
                    const tr = state.tr;
                    const previous = state.doc.resolve(pos).nodeBefore;
                    const paragraph = state.schema.nodes.paragraph;
                    if (previous?.type === paragraph && !previous.content.size) {
                      pos -= previous.nodeSize;
                    } else {
                      tr.insert(pos, paragraph.create());
                    }
                    tr.setSelection(TextSelection.create(tr.doc, pos + 1));
                    view.dispatch(tr.scrollIntoView());
                    view.focus();
                  }}
                />
              </TableScope.Provider>
              {!html && !recordScope && context && roomId && rooms.some(r=>r.id===roomId && r.pageStudio) && (
                <PageLinks key={JSON.stringify([context.organizationId,context.bootstrap.membership.id,context.bootstrap.authorizationRevision,roomId])}
                  context={context} roomId={roomId} doc={doc} rooms={rooms} open={open}/>
              )}
              {editor && !managed && <Subpage key={editor.instanceId + "-subpage"} editor={editor} refresh={refreshCatalog} />}
              {editor && direct && !html && !menu && !managed && (
                <PageGrip editor={editor} key={editor.instanceId + "-grip"}
                  doc={doc} roomId={recordScope ? undefined : roomId} context={context}
                  review={review && !locked ? (kind,pos) => reviewActions.current?.begin(kind,pos) : undefined} />
              )}
              {editor && direct && !html && menu && !managed && (
                <SlashOptions
                  editor={editor}
                  menu={menu}
                  rooms={rooms}
                  mentions={mentions}
                  id={menuId}
                />
              )}
            </section>
          </KnowledgeMentionContext.Provider>
        </ReferenceContext.Provider>
      </RelationLibrary>
    </RecordContext.Provider>
  );
}
