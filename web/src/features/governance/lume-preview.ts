import type { Change, Detail } from "./index";
import type { FeatureContext } from "../../feature-contract";
import {
  fromPlainText,
  toPlainText,
  type RichDocument,
} from "../../../../packages/content/index";

type Context = Pick<
  FeatureContext,
  "organizationId" | "session" | "bootstrap" | "structure" | "navigate"
>;

export type LumeProposalInput = {
  circleId: string;
  // Legacy names kept for earlier conversations. roleId is the target entity.
  roleId: string;
  targetId?: string;
  proposalVersion?: number;
  documentVersion?: number;
  documentRevision?: number;
  entityKind?: "ROLE" | "CIRCLE";
  field?: "purpose" | "responsibilities" | "artifacts" | "restriction";
  operation?: "CREATE" | "UPDATE";
  name?: string;
  version?: number;
  responsibilityId: string;
  before: string;
  after: string;
  title: string;
  tension: { id: string } | { title: string; description: string };
};

function scope(c: Context) {
  return JSON.stringify([
    c.organizationId,
    c.session.account.id,
    c.bootstrap.membership.id,
    c.bootstrap.authorizationRevision,
  ]);
}

// Never flatten a mention, a link or mixed formatting into model-generated text.
// Such a change requires a human edit in the rich text editor.
function replaceText(original: RichDocument | undefined, after: string) {
  if (!original) return fromPlainText(after);
  const [first] = original.doc.content;
  if (
    original.doc.content.length !== 1 ||
    first?.type !== "paragraph" ||
    first.content?.length !== 1
  )
    return;
  const [inline] = first.content;
  if (
    inline.type !== "text" ||
    inline.marks?.some((mark) => mark.type === "link")
  )
    return;
  if (!inline.marks?.length) return fromPlainText(after);
  if (/[\r\n]/.test(after)) return;
  const result = structuredClone(original);
  result.doc.content = [{ ...first, content: [{ ...inline, text: after }] }];
  return result;
}
export type LumeTensionInput = {
  circleId: string;
  title: string;
  description: string;
};
function validTension(t: { title: string; description: string }) {
  return (
    !!t.title.trim() &&
    t.title.length <= 200 &&
    !!t.description.trim() &&
    t.description.length <= 10000
  );
}
function canPreview(c: Context, circleId: string) {
  return (
    c.bootstrap.membership.memberType !== "GUEST" &&
    c.bootstrap.modules.governance !== false &&
    c.structure.nodes.find(
      (n) => n.kind === "CIRCLE" && n.entityId === circleId,
    )
  );
}
export type LumePreview = {
  circleId: string;
  title: string;
  tension: LumeProposalInput["tension"];
  version: number;
  type: "role" | "circle" | "restriction";
  change?: Change;
  restriction?: { title: string; richContent: RichDocument };
};
function prepare(
  c: Context,
  input: LumeProposalInput,
): LumePreview | undefined {
  const circle = canPreview(c, input.circleId);
  const after = input.after.trim(),
    name = input.name?.trim(),
    field = input.field ?? "responsibilities",
    kind = input.entityKind ?? "ROLE";
  const tension = input.tension;
  if (
    !circle ||
    !input.title.trim() ||
    input.title.length > 200 ||
    !after ||
    after.length > 10000 ||
    after === input.before ||
    ("id" in tension
      ? !tension.id || tension.id === "new"
      : !validTension(tension))
  )
    return;
  const base = { title: input.title.trim(), circleId: input.circleId, tension };
  const type = kind === "CIRCLE" ? "circle" : "role";
  if (input.operation === "CREATE" || field === "restriction") {
    if (
      input.roleId !== circle.entityId ||
      input.before ||
      input.responsibilityId ||
      !name ||
      name.length > 200 ||
      (input.version !== undefined && circle.version !== input.version)
    )
      return;
    if (field === "restriction")
      return {
        ...base,
        version: circle.version,
        type: "restriction",
        restriction: { title: name, richContent: fromPlainText(after) },
      };
    if (field !== "purpose") return;
    return {
      ...base,
      version: circle.version,
      type,
      change: {
        kind: "CREATE",
        entityId: crypto.randomUUID(),
        entityKind: kind,
        parentCircleId: circle.entityId,
        name,
        purposeRich: fromPlainText(after),
      },
    };
  }
  const node = c.structure.nodes.find(
    (n) => n.kind === kind && n.entityId === input.roleId,
  );
  const entity = [...c.structure.roles, ...c.structure.circles].find(
    (e) => e.id === input.roleId,
  );
  if (
    !node ||
    !entity ||
    node.parentNodeId !== circle.nodeId ||
    (input.version !== undefined && node.version !== input.version)
  )
    return;
  const change: Change = {
    kind: "UPDATE",
    entityId: node.entityId,
    baseVersion: node.version,
    name: node.name,
  };
  if (field === "purpose") {
    if (input.responsibilityId || (entity.purpose ?? "") !== input.before)
      return;
    change.purposeRich = replaceText(entity.purposeRich ?? undefined, after);
    if (!change.purposeRich) return;
  } else if (field === "responsibilities" || field === "artifacts") {
    const items = entity[field] ?? [];
    if (input.responsibilityId) {
      const target = items.find((i) => i.id === input.responsibilityId);
      if (!target || target.text !== input.before) return;
      const richText = replaceText(target.richText, after);
      if (!richText) return;
      change[field] = items.map((item) =>
        item === target ? { ...item, text: after, richText } : item,
      );
    } else {
      if (input.before || items.some((i) => i.text.trim() === after)) return;
      change[field] = [
        ...items,
        {
          id: crypto.randomUUID(),
          text: after,
          richText: fromPlainText(after),
        },
      ];
    }
  } else return;
  return { ...base, type, version: node.version, change };
}

let standalone:
  | { nonce: string; scope: string; expires: number; input: LumeTensionInput }
  | undefined;
export function openLumeTension(c: Context, input: LumeTensionInput) {
  if (!canPreview(c, input.circleId) || !validTension(input)) return false;
  const nonce = crypto.randomUUID();
  standalone = {
    nonce,
    scope: scope(c),
    expires: Date.now() + 60000,
    input: structuredClone(input),
  };
  c.navigate("/structure/tensions?new=1&lume=" + nonce);
  return true;
}
export function takeLumeTension(c: Context, nonce: string) {
  if (!standalone || standalone.nonce !== nonce) return;
  const entry = standalone;
  standalone = undefined;
  if (
    entry.scope === scope(c) &&
    entry.expires >= Date.now() &&
    canPreview(c, entry.input.circleId)
  )
    return entry.input;
}

// One in-memory handoff. No draft, private text or identity in storage or the URL.
let pending:
  | {
      nonce: string;
      scope: string;
      expires: number;
      input: LumeProposalInput;
      version: number;
    }
  | undefined;
export function openLumeProposal(
  c: Context,
  input: LumeProposalInput,
): boolean {
  const draft = prepare(c, input);
  if (!draft) return false;
  const nonce = crypto.randomUUID();
  pending = {
    nonce,
    scope: scope(c),
    expires: Date.now() + 60000,
    input: structuredClone(input),
    version: draft.version,
  };
  c.navigate(
    "/structure/proposals?" +
      new URLSearchParams({
        new: "1",
        circleId: input.circleId,
        proposalType: draft.type,
        lume: nonce,
      }),
  );
  return true;
}
export function takeLumeProposal(
  c: Context,
  nonce: string,
  circleId: string | null,
) {
  if (!pending || pending.nonce !== nonce) return;
  const entry = pending;
  pending = undefined;
  if (
    entry.scope !== scope(c) ||
    entry.expires < Date.now() ||
    entry.input.circleId !== circleId
  )
    return;
  const draft = prepare(c, entry.input);
  if (draft && draft.version === entry.version) return draft;
}

let amendment:
  | {
      nonce: string;
      scope: string;
      expires: number;
      input: LumeProposalInput;
      proposalId: string;
      revision: number;
    }
  | undefined;
export function openLumeAmendment(
  c: Context,
  input: LumeProposalInput,
  proposalId: string,
  revision: number,
) {
  if (
    !canPreview(c, input.circleId) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !/^[-a-f0-9]{36}$/i.test(proposalId) ||
    ((input.operation === "CREATE" || input.field === "restriction") &&
      (!input.targetId ||
        input.roleId !== input.circleId ||
        !input.proposalVersion)) ||
    !input.after.trim() ||
    input.after.length > 10000 ||
    input.after.trim() === input.before
  )
    return false;
  const nonce = crypto.randomUUID();
  amendment = {
    nonce,
    scope: scope(c),
    expires: Date.now() + 60000,
    input: structuredClone(input),
    proposalId,
    revision,
  };
  c.navigate("/structure/proposals/" + proposalId + "?amendLume=" + nonce);
  return true;
}

export function takeLumeAmendment(c: Context, nonce: string, detail: Detail) {
  if (!amendment || amendment.nonce !== nonce) return;
  const entry = amendment;
  amendment = undefined;
  const { proposal } = detail,
    { input } = entry;
  if (
    entry.scope !== scope(c) ||
    entry.expires < Date.now() ||
    !canPreview(c, input.circleId) ||
    entry.proposalId !== proposal.id ||
    entry.revision !== proposal.revision ||
    input.circleId !== proposal.circleId ||
    (proposal.kind !== "GOVERNANCE" &&
      !(proposal.kind === "DOCUMENT" && input.field === "restriction")) ||
    (input.proposalVersion !== undefined &&
      proposal.version !== input.proposalVersion) ||
    proposal.state !== "DRAFT" ||
    !(proposal.canAmend ?? proposal.canEdit) ||
    proposal.applyState === "APPLIED"
  )
    return;
  const payload = detail.revisions.find(
    (r) => r.number === entry.revision,
  )?.payload;
  const target = c.structure.nodes.find((n) => n.entityId === input.roleId);
  if (
    !payload ||
    !target ||
    (input.version !== undefined && target.version !== input.version)
  )
    return;
  const field = input.field ?? "responsibilities",
    after = input.after.trim();
  if (field === "restriction") {
    if (
      input.responsibilityId ||
      !input.targetId ||
      !input.documentVersion ||
      !input.documentRevision
    )
      return;
    const parts = proposal.kind === "DOCUMENT" ? [payload] : payload.documents;
    const matches = parts
      ?.map((part, index) => ({ part, index }))
      .filter(({ part }) => part.documentId === input.targetId);
    if (matches?.length !== 1) return;
    const { part, index } = matches[0];
    const pinned = detail.meetingDocuments?.find(
      (d) =>
        d.documentId === input.targetId &&
        d.number === input.documentRevision &&
        d.proposalRevision === entry.revision,
    );
    if (
      !pinned ||
      pinned.editableDocumentVersion !== input.documentVersion ||
      part.documentVersion !== pinned.number ||
      part.documentAction === "ARCHIVE" ||
      pinned.documentAction === "ARCHIVE" ||
      pinned.content !== input.before ||
      (pinned.richContent && toPlainText(pinned.richContent) !== input.before)
    )
      return;
    const richContent = replaceText(pinned.richContent ?? undefined, after);
    if (!richContent) return;
    return {
      kind: "restriction" as const,
      detail,
      before: input.before,
      index,
      documentId: input.targetId,
      version: input.documentVersion,
      richContent,
      title: pinned.title,
    };
  }
  const create = input.operation === "CREATE";
  const targetId = create ? input.targetId : input.roleId;
  const changes = payload.changes;
  const matches = changes
    ?.map((change, index) => ({ change, index }))
    .filter(
      ({ change }) =>
        change.entityId === targetId &&
        change.kind === (create ? "CREATE" : "UPDATE"),
    );
  if (matches?.length !== 1 || !changes) return;
  const { change, index } = matches[0];
  if (create) {
    if (
      target.kind !== "CIRCLE" ||
      change.parentCircleId !== input.circleId ||
      change.entityKind !== input.entityKind ||
      !change.entityKind ||
      c.structure.nodes.some((n) => n.entityId === change.entityId)
    )
      return;
  } else if (target.version !== change.baseVersion) return;
  const updated = { ...change };
  if (field === "purpose") {
    if (
      (change.purposeRich
        ? toPlainText(change.purposeRich)
        : change.purpose) !== input.before
    )
      return;
    updated.purposeRich = replaceText(change.purposeRich ?? undefined, after);
    if (!updated.purposeRich) return;
    delete updated.purpose;
  } else if (field === "responsibilities" || field === "artifacts") {
    const items = change[field],
      item = items?.find((i) => i.id === input.responsibilityId);
    if (!items || !item || item.text !== input.before) return;
    const richText = replaceText(item.richText, after);
    if (!richText) return;
    updated[field] = items.map((i) =>
      i === item ? { ...i, text: after, richText } : i,
    );
  } else return;
  return {
    kind: "structure" as const,
    index,
    before: input.before,
    changes: changes.map((ch, i) => (i === index ? updated : ch)),
    detail,
  };
}
export type LumeAmendment = NonNullable<ReturnType<typeof takeLumeAmendment>>;
