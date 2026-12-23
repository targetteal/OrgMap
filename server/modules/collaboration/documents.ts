import { PageBlockColor, validBlockColor } from "../../../packages/content/page-block-color.js";
import {validItemLayout,validFormLayout} from "../../../packages/contracts/collection-layout.js";
import { validPresentation } from "../../../packages/content/collection-data.js";
import { pageImageAttrs, validPageImageAttrs } from "../../../packages/contracts/page-image.js";
import { pageHeadingAnchor } from "../../../packages/content/page-preview.js";
import {imageReviewId,imageReviewAnchor,reviewRoot,reviewLimit,readReview} from "../../../packages/contracts/page-review.js";
import {styleRoot,validStyle,htmlLimit} from "../../../packages/contracts/page-studio.js";
import {readShares} from "../../../packages/contracts/page-columns.js";
import {readLinkedView} from "../../../packages/contracts/linked-view.js";
import {pagePropertiesRoot, propertyLimit, validPageProperty} from "../../../packages/contracts/page-properties.js";
import { guardRecordIdentity } from "./record-identity.js";
import { maxSnapshotBytes, maxUpdateBytes } from "../../../packages/contracts/collaboration.js";
import { MAX_BOARD_X, MAX_BOARD_Y } from "../../../packages/contracts/board-bounds.js";
import {presentationState} from "./presentation.js";
import {validSpec,validPropertyCell,type PropertySpec} from "../../../packages/contracts/collection-property.js";
import { validLocation } from "../../../packages/contracts/collection-location.js";
import { validView } from "../../../packages/contracts/collection-views.js";
import { validPeriod } from "../../../packages/contracts/collection-period.js";
import {
  collectionLimits,
  collectionNode,
  collectionRoot,
  parseStatusOptions,
} from "../../../packages/content/collection-data.js";
import { getSchema, Node } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { initProseMirrorDoc, relativePositionToAbsolutePosition, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import {
  hasPendingYUpdates,
  validateYPositionMetadata,
  yPositionMetadataRoot,
} from "../../../packages/content/collaboration.js";
import { fail, Failure } from "../../src/core.js";


export const maxEncodedUpdateLength = Math.ceil(maxUpdateBytes / 3) * 4;

const isId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function invalid(): never {
  return fail(400, "INVALID_REQUEST");
}

// Mirrors the editor's StarterKit and roomReference extension. Presentation
// behavior stays in Page.tsx and room references carry only identifiers.
const pageSchema = getSchema([
  PageBlockColor,
  StarterKit.configure({ undoRedo: false, trailingNode: false }),
  Node.create({name:"htmlEmbed",group:"block",atom:true,addAttributes:()=>({code:{default:""},prompt:{default:null}})}),
  Node.create({name:"pageCallout",group:"block",content:"block+",addAttributes:()=>({tone:{default:"info"}})}),
  Node.create({name:"pageColumns",group:"block",content:"pageColumn{2,6}",isolating:true,addAttributes:()=>({widths:{default:null}})}),
  Node.create({name:"pageColumn",content:"block+",isolating:true}),
  Node.create({name:"pageFold",group:"block",content:"paragraph block*"}),
  Node.create({name:"pageOutline",group:"block",atom:true}),
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit,
  Node.create({
    name: "orgMention",
    group: "inline",
    inline: true,
    atom: true,
    marks: "",
    addAttributes: () => ({
      kind: { default: null },
      id: { default: null },
    }),
  }),
  Node.create({
    name: collectionNode,
    group: "block",
    atom: true,
    addAttributes: () => ({ id: { default: null } }),
  }),
  Node.create({
    name: "pageImage",
    group: "block",
    atom: true,
    addAttributes: () => pageImageAttrs,
  }),
  Node.create({
    name: "roomReference",
    group: "block",
    atom: true,
    addAttributes: () => ({
      roomId: { default: null },
      sectionAnchor: { default: null },
      databaseView: { default: null },
      messageId: { default: null },
      cardId: { default: null },
    }),
  }),
]);

function permittedHref(value: unknown) {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    return ["https:", "http:", "mailto:", "tel:"].includes(
      new URL(value).protocol,
    );
  } catch {
    return false;
  }
}

function validateCollections(doc: Y.Doc) {
  const ids = new Set<string>();
  if (!doc.share.has(collectionRoot)) return ids;
  const root = doc.getMap(collectionRoot);
  if (root._start || root.size > collectionLimits.collections) invalid();
  let budget: number = collectionLimits.textBudget;
  function text(value: unknown, limit: number) {
    if (typeof value !== "string" || value.length > limit || (budget -= value.length) < 0) invalid();
  }
  function rank(value: unknown) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) invalid();
  }
  for (const [id, collection] of root) {
    if (!isId(id) || !(collection instanceof Y.Map) || collection._start || collection.size !== 3 + Number(collection.has("statusOptions"))+Number(collection.has("formLayout"))+Number(collection.has("itemLayout"))) invalid();
    if(collection.has("itemLayout")&&!validItemLayout(collection.get("itemLayout"))||collection.has("formLayout")&&!validFormLayout(collection.get("formLayout")))invalid();
    const fields = collection.get("fields");
    const rows = collection.get("rows");
    const options = collection.get("statusOptions");
    const custom = options instanceof Y.Map && !options._start ? parseStatusOptions(options.toJSON()) : null;
    if (collection.has("statusOptions") && !custom) invalid();
    const stages = new Map(custom?.map(option => [option.id, option.phase]));
    text(collection.get("title"), collectionLimits.title);
    for (const option of custom ?? []) text(option.label, 40);
    if (!(fields instanceof Y.Map) || fields._start || fields.size > collectionLimits.fields ||
        !(rows instanceof Y.Map) || rows._start || rows.size > collectionLimits.rows) invalid();
    for (const [fieldId, field] of fields) {
      if (!isId(fieldId) || !(field instanceof Y.Map) || field._start || field.size !== 2+Number(field.has("spec"))+Number(field.has("presentation"))) invalid();
      if (field.has("presentation") && !validPresentation(field.get("presentation"))) invalid();
      if (field.has("spec") && !validSpec(field.get("spec"))) invalid();
      text(field.get("label"), collectionLimits.label);
      rank(field.get("rank"));
    }
    for (const [rowId, row] of rows) {
      if (!isId(rowId) || !(row instanceof Y.Map) || row._start ||
          row.size < 3 || row.size > fields.size + 3 + Number(row.has("stage")) + Number(row.has("pageId")) + Number(row.has("period")) + Number(row.has("location")) + Number(row.has("trashed"))) invalid();
      text(row.get("name"), collectionLimits.value);
      rank(row.get("rank"));
      const status = row.get("status");
      if (status !== "todo" && status !== "doing" && status !== "done") invalid();
      for (const [key, value] of row) {
        if (key === "name" || key === "rank" || key === "status") continue;
        if (key === "stage") {
          if (!isId(value) || stages.get(value) !== status) invalid();
          continue;
        }
        if (key === "pageId") { if (!isId(value)) invalid(); continue; }
        if (key === "trashed") { if (value !== true) invalid(); continue; }
        if (key === "location") { if (!validLocation(value)) invalid(); continue; }
        if (key === "period") { if (!validPeriod(value)) invalid(); continue; }
        if (!fields.has(key) || !validPropertyCell(fields.get(key).get("spec") as PropertySpec | undefined, value)) invalid();
        if (fields.get(key).get("spec")?.kind === "status" && isId(value) &&
            (!(options instanceof Y.Map) || !options.has(value))) invalid();
        const definition=fields.get(key);
        const kind=definition.get("spec")?.kind;
        const prefs=definition.get("presentation");
        if(kind==="person" && prefs?.single && value.includes(",")) invalid();
        if((kind==="select"||kind==="multiSelect") && value && value.split(",").some((i:string)=>prefs?.hidden?.includes(Number(i)))) invalid();
        text(value, ["person","files","relation"].includes(kind)?500:collectionLimits.value);
      }
    }
    ids.add(id);
  }
  return ids;
}

function validatePage(doc: Y.Doc) {
  const fragment = "default";
  const root = doc.getXmlFragment(fragment);
  const metadata = yPositionMetadataRoot(fragment);
  if (
    [...doc.share.keys()].some((key) => key !== fragment && key !== metadata && key !== collectionRoot && key !== reviewRoot && key !== styleRoot && key !== pagePropertiesRoot && key !== "collectionViews") ||
    [...root._map.values()].some((item) => !item.deleted)
  )
    invalid();
  validateYPositionMetadata(doc, fragment);
  if (doc.share.has(styleRoot)) {
    const style=doc.getMap(styleRoot)
    if(style._start || [...style].some(([k,v])=>!validStyle(k,v)))invalid()
  }
  if (doc.share.has(pagePropertiesRoot)) {
    const properties = doc.getMap(pagePropertiesRoot);
    if (properties._start || properties.size > propertyLimit) invalid();
    for (const [key, entry] of properties) {
      if (!isId(key) || !(entry instanceof Y.Map) || entry._start ||
          [...entry.values()].some(value => typeof value !== "string") ||
          !validPageProperty(entry.toJSON())) invalid();
    }
  }
  const collections = validateCollections(doc);
  if(doc.share.has("collectionViews")){
    const views=doc.getMap("collectionViews")
    if(views._start||views.size>80)invalid()
    const counts=new Map<string,number>()
    for(const [id,v] of views){
      if(!isId(id)||!(v instanceof Y.Map)||v._start||[...v.values()].some(value=>typeof value!=="string")||!validView(v.toJSON()))invalid()
      const collectionId=v.get("collectionId")
      const count=(counts.get(collectionId)??0)+1
      if(!collections.has(collectionId)||count>12)invalid()
      counts.set(collectionId,count)
    }
  }
  const stack = root.toArray().map((node) => ({ node, depth: 1 }));
  let visited = 0;
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (++visited > 10_000 || depth > 24) invalid();
    if (node instanceof Y.XmlText) {
      if (Object.keys(node.getAttributes()).length) invalid();
      for (const delta of node.toDelta()) {
        if (typeof delta.insert !== "string") invalid();
        for (const [key, attrs] of Object.entries(delta.attributes ?? {})) {
          const mark = key.replace(/--[a-zA-Z0-9+/=]{8}$/, "");
          if (
            !Object.hasOwn(pageSchema.marks, mark) ||
            !attrs ||
            typeof attrs !== "object" ||
            Array.isArray(attrs)
          )
            invalid();
          if (
            Object.values(attrs).some(
              (value) => typeof value !== "string" && value !== null,
            )
          )
            invalid();
          if (
            mark === "link" &&
            !permittedHref((attrs as { href?: unknown }).href)
          )
            invalid();
        }
      }
    } else if (node instanceof Y.XmlElement) {
      if (
        !Object.hasOwn(pageSchema.nodes, node.nodeName) ||
        node.nodeName === "doc"
      )
        invalid();
      const attrs = node.getAttributes();
      if (node.nodeName === "pageImage" && (node.length || !validPageImageAttrs(attrs))) invalid();
      if(node.nodeName==="htmlEmbed" && (node.length || typeof (attrs.code ?? "")!=="string" || String(attrs.code??"").length>htmlLimit || (attrs.prompt!=null && (typeof attrs.prompt!=="string"||attrs.prompt.length>1500)))) invalid()
      if(node.nodeName==="pageColumns" && !readShares(attrs.widths,node.length))invalid();
      if(node.nodeName==="pageCallout" && attrs.tone!==undefined && !["info","idea","warning"].includes(attrs.tone as string))invalid()
      for (const value of [attrs.ink, attrs.paper]) {
        if (value != null && !validBlockColor(value)) invalid();
      }
      const expected = pageSchema.nodes[node.nodeName].spec.attrs ?? {};
      if (
        Object.entries(attrs).some(
          ([key, value]) =>
            !Object.hasOwn(expected, key) ||
            (value !== null &&
              !["string", "number", "boolean"].includes(typeof value) &&
              !(key === "colwidth" &&
                Array.isArray(value) && value.length <= 100 &&
                value.every(width => Number.isInteger(width) && width >= 0 && width <= 2000))),
        )
      )
        invalid();
      if (
        node.nodeName === "roomReference" &&
        (!isId(attrs.roomId) ||
          (attrs.sectionAnchor != null && (typeof attrs.sectionAnchor !== "string" ||
            !pageHeadingAnchor.test(attrs.sectionAnchor) || attrs.cardId != null ||
            attrs.messageId != null || attrs.databaseView != null)) ||
          (attrs.databaseView != null && (!readLinkedView(attrs.databaseView) || attrs.cardId != null || attrs.messageId != null)) ||
          (attrs.cardId != null && (!isId(attrs.cardId) || attrs.messageId != null)) ||
          (attrs.messageId != null && !isId(attrs.messageId)))
      )
        invalid();
      if (
        node.nodeName === "orgMention" &&
        (!isId(attrs.id) ||
          !["role", "circle", "restriction"].includes(attrs.kind as string) ||
          node.length !== 0)
      )
        invalid();
      if (node.nodeName === "taskItem" && attrs.checked !== undefined && typeof attrs.checked !== "boolean")
        invalid();
      if (node.nodeName === "tableCell" || node.nodeName === "tableHeader") {
        for (const span of [attrs.colspan, attrs.rowspan]) {
          if (span !== undefined && (typeof span !== "number" || !Number.isInteger(span) || span < 1 || span > 100))
            invalid();
        }
        if (attrs.colwidth != null && (!Array.isArray(attrs.colwidth) || attrs.colwidth.length !== (attrs.colspan ?? 1)))
          invalid();
        if (attrs.align != null && !["left", "center", "right", "justify"].includes(attrs.align as string))
          invalid();
      }
      if (node.nodeName === collectionNode &&
          (typeof attrs.id !== "string" || !collections.has(attrs.id) || node.length !== 0))
        invalid();
      if (
        node.nodeName === "heading" &&
        (typeof attrs.level !== "number" ||
          ![1, 2, 3, 4, 5, 6].includes(attrs.level))
      )
        invalid();
      stack.push(
        ...node.toArray().map((child) => ({ node: child, depth: depth + 1 })),
      );
    } else {
      invalid();
    }
  }
  if (root.length)
    pageSchema.nodeFromJSON(yXmlFragmentToProsemirrorJSON(root)).check();
}

function validateBoard(doc: Y.Doc) {
  const cards = doc.getMap("cards");
  if (
    [...doc.share.keys()].some((key) => !["cards","edges","shapes","votes","workshop","frames"].includes(key)) ||
    cards._start ||
    cards.size > 1000
  )
    invalid();
  // Concurrent dissolution and membership changes may leave a dangling frameId.
  // Clients render the card ungrouped until its frame exists again.
  if (doc.share.has("frames")) {
    const frames = doc.getMap("frames");
    if (frames._start || frames.size > 100) invalid();
    for (const [id, title] of frames) {
      if (!isId(id) || typeof title !== "string" || !title.trim() || title.length > 80) invalid();
    }
  }
  for (const [key, card] of cards) {
    if (!isId(key) || !(card instanceof Y.Map) || card._start) return invalid();
    if (
      [...card.keys()].some(
        (field) => !["x", "y", "body", "pageId", "color", "to", "frameId"].includes(field),
      )
    )
      invalid();
    const x = card.get("x");
    const y = card.get("y");
    const body = card.get("body");
    const pageId = card.get("pageId");
    const color = card.get("color");
    const target = card.get("to");
    if (
      typeof x !== "number" ||
      !Number.isFinite(x) ||
      x < 0 ||
      x > MAX_BOARD_X ||
      typeof y !== "number" ||
      !Number.isFinite(y) ||
      y < 0 ||
      y > MAX_BOARD_Y ||
      (card.has("frameId") && !isId(card.get("frameId"))) ||
      (pageId === undefined && !validNote(body)) ||
      (pageId !== undefined && (!isId(pageId) || body !== undefined)) ||
      (color !== undefined &&
        !["lemon", "rose", "mint", "sky"].includes(color)) ||
      (target !== undefined && (!isId(target) || target === key))
    )
      invalid();
  }
  if (doc.share.has("edges")) validateEdges(doc.getMap("edges"));
  if (doc.share.has("shapes")) validateShapes(doc.getMap("shapes"));
  if (doc.share.has("votes")) validateVotes(doc.getMap("votes"));
  if (doc.share.has("workshop")) validateWorkshop(doc.getMap("workshop"));
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}
function finiteBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function validateShapes(shapes: Y.Map<unknown>) {
  if (shapes._start || shapes.size > 1000) invalid();
  for (const [id, value] of shapes) {
    if (!isId(id) || !plainRecord(value)) return invalid();
    const {kind,x,y,width,height,color,text,points} = value;
    if (Object.keys(value).some(k => !["kind","x","y","width","height","color","text","points"].includes(k)) ||
      typeof kind !== "string" || !["rect","ellipse","text","stroke"].includes(kind) ||
      !finiteBetween(x,0,MAX_BOARD_X) || !finiteBetween(y,0,MAX_BOARD_Y) ||
      !finiteBetween(width,1,2400) || !finiteBetween(height,1,1800) ||
      x + width > 2410 || y + height > 1800 ||
      typeof color !== "string" || !["lemon","rose","mint","sky"].includes(color) ||
      (kind === "text" ? typeof text !== "string" || text.length > 1200 : text !== undefined) ||
      (kind === "stroke" ? !Array.isArray(points) || points.length < 1 || points.length > 2000 ||
        points.some(p => !Array.isArray(p) || p.length !== 2 ||
          !finiteBetween(p[0],0,width) || !finiteBetween(p[1],0,height)) : points !== undefined)) invalid();
  }
}
function validateVotes(votes: Y.Map<unknown>) {
  if (votes._start || votes.size > 10000) invalid();
  for (const [id,vote] of votes) {
    if (!isId(id) || !plainRecord(vote) || Object.keys(vote).length !== 2 ||
      !isId(vote.cardId) || !isId(vote.memberId)) invalid();
  }
}
function validateWorkshop(workshop: Y.Map<unknown>) {
  if (workshop._start || [...workshop.keys()].some(k => !["endsAt","duration","presenting","activeFrame","sessionId","presenterId","inviteId","inviteeId","inviteUntil"].includes(k))) invalid();
  if (workshop.has("inviteUntil") && !finiteBetween(workshop.get("inviteUntil"),0,8640000000000000)) invalid();
  for (const field of ["sessionId","presenterId","inviteId","inviteeId"]) if (workshop.has(field) && !isId(workshop.get(field))) invalid();
  if (workshop.has("activeFrame") && !isId(workshop.get("activeFrame"))) invalid();
  const endsAt=workshop.get("endsAt"), duration=workshop.get("duration"), presenting=workshop.get("presenting");
  if ((endsAt !== undefined && endsAt !== null && !finiteBetween(endsAt,0,8640000000000000)) ||
    (duration !== undefined && !finiteBetween(duration,1,86400)) ||
    (presenting !== undefined && typeof presenting !== "boolean")) invalid();
}

function validateEdges(edges: Y.Map<unknown>) {
  if (edges._start || edges.size > 2000) invalid();
  for (const [id, edge] of edges) {
    if (
      !isId(id) ||
      !edge ||
      typeof edge !== "object" ||
      Object.getPrototypeOf(edge) !== Object.prototype
    )
      invalid();
    const { from, to } = edge as { from?: unknown; to?: unknown };
    if (
      Object.keys(edge).length !== 2 ||
      !Object.hasOwn(edge, "from") ||
      !Object.hasOwn(edge, "to") ||
      !isId(from) ||
      !isId(to) ||
      from.toLowerCase() === to.toLowerCase()
    )
      invalid();
  }
}

function validNote(value: unknown) {
  if (typeof value === "string") return value.length <= 1200;
  return (
    value instanceof Y.Text &&
    value.length <= 1200 &&
    Object.keys(value.getAttributes()).length === 0 &&
    value
      .toDelta()
      .every(
        (entry: { insert?: unknown; attributes?: unknown }) =>
          typeof entry.insert === "string" && entry.attributes === undefined,
      )
  );
}

type BoardVote = { cardId: string; memberId: string };

function boardVotes(doc: Y.Doc): Map<string, BoardVote> {
  return doc.share.has("votes") ? new Map(doc.getMap<BoardVote>("votes")) : new Map();
}

function assertVoteOwnership(before: Map<string, BoardVote>, doc: Y.Doc, memberId: string) {
  const after = boardVotes(doc);
  for (const voteId of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(voteId);
    const next = after.get(voteId);
    if (previous && next && previous.cardId === next.cardId && previous.memberId === next.memberId) continue;
    if ((previous && previous.memberId.toLowerCase() !== memberId)
      || (next && next.memberId.toLowerCase() !== memberId))
      fail(403, "ACTION_DENIED");
  }
}

// Resolve only on acceptance, against the persisted snapshot held under the
// row lock. The incoming update may already have deleted the original words.
function checkReviewTargets(current: Buffer, targets: {start:string;end:string;quote:string}[]) {
  const prior = new Y.Doc();
  try {
    Y.applyUpdate(prior, current);
    const fragment = prior.getXmlFragment("default");
    const { doc, mapping } = initProseMirrorDoc(fragment, pageSchema);
    const resolve = (raw: string) => relativePositionToAbsolutePosition(
      prior, fragment, Y.decodeRelativePosition(Buffer.from(raw, "base64")), mapping,
    );
    for (const target of targets) {
      const imageId=imageReviewId(target);
      if(imageId){
        let matches=0;
        doc.descendants(n=>{
          if(n.type.name==="pageImage" && n.attrs.imageId===imageId){
            if(imageReviewAnchor(imageId,n.attrs.caption).quote!==target.quote)fail(409,"VERSION_CONFLICT");
            matches++;
          }
        });
        if(matches!==1)fail(409,"VERSION_CONFLICT");
        continue;
      }
      const from = resolve(target.start);
      const to = resolve(target.end);
      if (from === null || to === null || to - from !== target.quote.length ||
          !doc.resolve(from).parent.inlineContent ||
          !doc.resolve(from).sameParent(doc.resolve(to)) ||
          doc.textBetween(from, to) !== target.quote)
        fail(409, "VERSION_CONFLICT");
    }
  } catch {
    // Unresolvable legacy anchors remain readable and can still be rejected.
    fail(409, "VERSION_CONFLICT");
  } finally {
    prior.destroy();
  }
}

function guardReviews(doc:Y.Doc, memberId:string,current:Buffer|null, addedComments?: string[]){
 const before = new Map(doc.share.has(reviewRoot)?doc.getMap<string>(reviewRoot):[])
 return ()=>{
   if(!doc.share.has(reviewRoot))return
   const events=doc.getMap<string>(reviewRoot)
   if(events._start||events.size>reviewLimit)invalid()
   // The caller holds the document row lock. Preserve legacy histories,
   // but reject any new terminal event on an already decided suggestion.
   const decided = new Set<string>();
   const targets: {start:string;end:string;quote:string}[] = [];
   for(const [id,raw] of before){
     if(events.get(id)!==raw)invalid()
     const previous=readReview(raw);
     if(previous?.kind==="accept"||previous?.kind==="reject")decided.add(previous.thread);
   }
   for(const [id,raw] of events){
     if(before.has(id))continue
     const event=readReview(raw)
     if(!isId(id)||!event||event.author!==memberId)invalid()
     const root=readReview(events.get(event.thread))
     if(!root||root.thread!==event.thread||!["comment","suggest"].includes(root.kind))invalid()
     if((event.thread===id)!==["comment","suggest"].includes(event.kind))invalid()
     if (event.kind === "comment") addedComments?.push(id);
     if(event.kind==="accept"||event.kind==="reject"){
       if(root.kind!=="suggest")invalid()
       if(decided.has(event.thread))fail(409,"VERSION_CONFLICT")
       decided.add(event.thread)
       if(event.kind==="accept" && before.has(event.thread))targets.push(root)
     }
     if(["resolve","reopen"].includes(event.kind)&&root.kind!=="comment")invalid()
   }
   if(current && targets.length)checkReviewTargets(current,targets);
 }
}

export function mergeSnapshot(
  kind: "page" | "board",
  current: Buffer | null,
  raw: unknown,
  memberId: string,
  addedComments?: string[],
) {
  if (typeof raw !== "string" || raw.length > maxEncodedUpdateLength)
    return invalid();
  const update = Buffer.from(raw, "base64");
  if (
    update.length < 2 ||
    update.length > maxUpdateBytes ||
    update.toString("base64") !== raw
  )
    return invalid();

  const candidate = new Y.Doc();
  let snapshot: Uint8Array;
  try {
    if (current) Y.applyUpdate(candidate, current);
    const priorGuide = kind === "board" ? presentationState(candidate) : null;
    const priorVotes = kind === "board" ? boardVotes(candidate) : null;
    const checkReviews=kind==="page"?guardReviews(candidate,memberId,current,addedComments):null;
    const checkRecords = kind === "page" ? guardRecordIdentity(candidate) : null;
    Y.applyUpdate(candidate, update);
    if (candidate.getSubdocs().size || hasPendingYUpdates(candidate)) invalid();
    if (priorVotes) {
      validateBoard(candidate);
      assertVoteOwnership(priorVotes, candidate, memberId);
      if (presentationState(candidate) !== priorGuide) return fail(403,"ACTION_DENIED");
    } else {
      validatePage(candidate);
      checkRecords?.();
      checkReviews?.();
    }
    snapshot = Y.encodeStateAsUpdate(candidate);
  } catch (error) {
    if (error instanceof Failure) throw error;
    return invalid();
  } finally {
    candidate.destroy();
  }
  if (snapshot.length > maxSnapshotBytes) fail(422, "DOMAIN_INVARIANT");
  return Buffer.from(snapshot);
}
