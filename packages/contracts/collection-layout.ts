// Layouts refer only to field IDs. Deleted IDs are filtered by the reader so
// that removing a field never invalidates an existing collaborative document.
export type ItemLayout = {
  order: string[];
  hidden: string[];
  pinned?: string[];
  hideEmpty?: string[];
  sections?: { name: string; fields: string[]; collapsed?: boolean }[];
  panel?: boolean;
  revision?: string;
};

export type FormRule = {
  field: string;
  test: "filled" | "empty" | "is" | "not" | "contains";
  value?: string;
};
export type FormQuestion = {
  id: string;
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  section?: string;
  when?: FormRule;
};
export type FormLayout = {
  title?: string;
  introduction?: string;
  confirmation?: string;
  submitLabel?: string;
  questions: FormQuestion[];
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const key = (v: unknown): v is string =>
  typeof v === "string" &&
  (["status", "period", "location"].includes(v) || uuid.test(v));
function shape(v: unknown, keys: string[]): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === "object" &&
    Object.getPrototypeOf(v) === Object.prototype &&
    Object.keys(v).every((k) => keys.includes(k))
  );
}
function text(v: unknown, limit: number) {
  return (
    v === undefined ||
    (typeof v === "string" &&
      v.length <= limit &&
      !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v))
  );
}
const flag = (v: unknown) => v === undefined || typeof v === "boolean";
function keys(v: unknown, allowed?: Set<string>): v is string[] {
  return (
    Array.isArray(v) &&
    v.length <= 67 &&
    v.every((k) => key(k) && (!allowed || allowed.has(k))) &&
    new Set(v).size === v.length
  );
}

export function validItemLayout(v: unknown): v is ItemLayout {
  if (
    !shape(v, [
      "order",
      "hidden",
      "pinned",
      "hideEmpty",
      "sections",
      "panel",
      "revision",
    ]) ||
    !keys(v.order) ||
    !flag(v.panel) ||
    (v.revision !== undefined &&
      (typeof v.revision !== "string" || !uuid.test(v.revision)))
  )
    return false;
  const allowed = new Set(v.order);
  if (
    !keys(v.hidden, allowed) ||
    (v.pinned !== undefined &&
      (!keys(v.pinned, allowed) || v.pinned.length > 15)) ||
    (v.hideEmpty !== undefined && !keys(v.hideEmpty, allowed))
  )
    return false;
  if (v.sections === undefined) return true;
  if (!Array.isArray(v.sections) || v.sections.length > 32) return false;
  const assigned = new Set<string>();
  for (const s of v.sections) {
    if (
      !shape(s, ["name", "fields", "collapsed"]) ||
      typeof s.name !== "string" ||
      !text(s.name, 72) ||
      !flag(s.collapsed) ||
      !keys(s.fields, allowed)
    )
      return false;
    for (const id of s.fields) {
      if (assigned.has(id)) return false;
      assigned.add(id);
    }
  }
  return true;
}

export function validFormLayout(v: unknown): v is FormLayout {
  if (
    !shape(v, [
      "title",
      "introduction",
      "confirmation",
      "submitLabel",
      "questions",
    ]) ||
    !text(v.title, 120) ||
    !text(v.introduction, 1000) ||
    !text(v.confirmation, 500) ||
    !text(v.submitLabel, 48) ||
    !Array.isArray(v.questions) ||
    v.questions.length > 68
  )
    return false;
  const prior = new Set<string>();
  for (const q of v.questions) {
    if (
      !shape(q, [
        "id",
        "title",
        "description",
        "section",
        "required",
        "hidden",
        "when",
      ]) ||
      (q.id !== "name" && !key(q.id)) ||
      prior.has(q.id) ||
      !text(q.title, 120) ||
      !text(q.description, 500) ||
      !text(q.section, 72) ||
      !flag(q.required) ||
      !flag(q.hidden)
    )
      return false;
    if (
      q.id === "name" &&
      (q.hidden || q.when !== undefined || q.required === false)
    )
      return false;
    if (q.when !== undefined) {
      const rule = q.when;
      if (
        !shape(rule, ["field", "test", "value"]) ||
        typeof rule.field !== "string" ||
        !prior.has(rule.field) ||
        typeof rule.test !== "string" ||
        !["filled", "empty", "is", "not", "contains"].includes(rule.test) ||
        !text(rule.value, 160)
      )
        return false;
    }
    prior.add(q.id);
  }
  return prior.has("name");
}
