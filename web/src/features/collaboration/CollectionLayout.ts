import type {
  FormLayout,
  FormQuestion,
  ItemLayout,
} from "../../../../packages/contracts/collection-layout";
import { automaticProperties } from "../../../../packages/contracts/collection-property";
import type { Field } from "./CollectionData";

export function itemLayoutFor(
  keys: string[],
  page?: ItemLayout,
  shared?: ItemLayout,
): ItemLayout {
  // Applying a new layout to the base supersedes individual arrangements made
  // against the previous version. New changes on this item remain local.
  const saved = page?.revision === shared?.revision ? (page ?? shared) : shared;
  const all = new Set(keys);
  const live = (ids: string[] = []) => ids.filter((id) => all.has(id));
  return {
    ...saved,
    order: [...new Set([...live(saved?.order), ...keys])],
    hidden: live(saved?.hidden),
    pinned: live(saved?.pinned),
    hideEmpty: live(saved?.hideEmpty),
    sections:
      saved?.sections?.map((s) => ({ ...s, fields: live(s.fields) })) ?? [],
  };
}

export function itemDisplayGroups(
  layout: ItemLayout,
  empty: (id: string) => boolean,
  reveal: boolean,
) {
  const visible = layout.order.filter((id) => !layout.hidden.includes(id));
  const omitted = visible.filter(
    (id) => layout.hideEmpty?.includes(id) && empty(id),
  );
  const shown = visible.filter((id) => reveal || !omitted.includes(id));
  const pinned = shown.filter((id) => layout.pinned?.includes(id));
  const normal = shown.filter((id) => !pinned.includes(id));
  const sections = (layout.sections ?? [])
    .map((section, idx) => ({
      ...section,
      name: section.name.trim() || "Seção " + (idx + 1),
      fields: normal.filter((id) => section.fields.includes(id)),
    }))
    .filter((s) => s.fields.length);
  const ungrouped = normal.filter(
    (id) => !sections.some((s) => s.fields.includes(id)),
  );
  return { visible, omitted, pinned, ungrouped, sections };
}

export const defaultQuestions = [
  {
    id: "name",
    title: "Título do item",
    required: true,
    section: "Identificação",
  },
  { id: "status", title: "Status" },
  { id: "location", title: "Latitude e longitude", section: "Planejamento" },
  { id: "period", title: "Período" },
];
export function formFields(fields: Field[]) {
  return fields.filter(
    ({ spec }) =>
      !spec ||
      ![
        "formula",
        "rollup",
        "lookup",
        "duration",
        "sequence",
        "button",
        "files",
        ...automaticProperties,
      ].includes(spec.kind),
  );
}
export function formLayoutFor(fields: Field[], saved?: FormLayout): FormLayout {
  const supported = formFields(fields);
  const defaults: FormQuestion[] = [
    ...defaultQuestions.map(({ id, required, section }) => ({
      id,
      ...(required ? { required } : {}),
      ...(section ? { section } : {}),
    })),
    ...supported.map((field, i) => ({
      id: field.id,
      ...(i === 0 ? { section: "Propriedades da base" } : {}),
    })),
  ];
  const live = new Set(defaults.map((q) => q.id));
  const known = (saved?.questions ?? [])
    .filter((q) => live.has(q.id))
    .map((q) => {
      if (!q.when || live.has(q.when.field)) return q;
      const { when, ...rest } = q;
      // A removed source must not silently reveal conditional questions.
      return { ...rest, hidden: true };
    });
  return {
    ...saved,
    questions: [
      ...known,
      ...defaults.filter((q) => !known.some((item) => item.id === q.id)),
    ],
  };
}
export function formLabel(q: FormQuestion, fields: Field[]) {
  return (
    q.title?.trim() ||
    defaultQuestions.find((v) => v.id === q.id)?.title ||
    fields.find((f) => f.id === q.id)?.label ||
    "Sem nome"
  );
}
export function visibleQuestions(
  questions: FormQuestion[],
  answers: Record<string, string>,
  fields: Field[],
) {
  const shown = new Set<string>();
  const groups: { title: string; id: string; questions: FormQuestion[] }[] = [];
  for (const q of questions) {
    if (q.section?.trim() || !groups.length)
      groups.push({ title: q.section?.trim() || "", id: q.id, questions: [] });
    if (q.hidden) continue;
    const rule = q.when;
    if (rule) {
      if (!shown.has(rule.field)) continue;
      const value = answers[rule.field]?.trim() ?? "";
      const operand = rule.value?.trim() ?? "";
      const kind = fields.find((f) => f.id === rule.field)?.spec?.kind;
      const same =
        kind === "multiSelect"
          ? value.split(",").includes(operand)
          : value.toLocaleLowerCase("pt-BR") ===
            operand.toLocaleLowerCase("pt-BR");
      const ok =
        rule.test === "filled"
          ? !!value
          : rule.test === "empty"
            ? !value
            : rule.test === "is"
              ? same
              : rule.test === "not"
                ? !same
                : value
                    .toLocaleLowerCase("pt-BR")
                    .includes(operand.toLocaleLowerCase("pt-BR"));
      if (!ok) continue;
    }
    shown.add(q.id);
    groups[groups.length - 1].questions.push(q);
  }
  return { shown, groups: groups.filter((g) => g.questions.length) };
}
