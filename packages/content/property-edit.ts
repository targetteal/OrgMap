import * as Y from "yjs";
import {
  collectionStatusOptions,
  statusChoices,
  childMap,
  collectionLimits,
  uuid,
  validPresentation,
  type Field,
} from "./collection-data.js";
import {
  validPropertyCell,
  validSpec,
  type PropertySpec,
} from "../contracts/collection-property.js";

import {
  isStatus,
  validStatusLabel,
  maxStatusOptions,
  type StatusOption,
} from "../contracts/collection-status.js";
import { validItemLayout,validFormLayout,type ItemLayout,type FormLayout } from "../contracts/collection-layout.js";
export type LayoutEdit = { itemLayout:ItemLayout|null; expectedLayout?:ItemLayout } | { formLayout:FormLayout|null; expectedLayout?:FormLayout };
export type AddProperty = { create: { label: string; spec?: PropertySpec } };
export type StatusEdit = {
  status: StatusOption;
  previous?: StatusOption;
  remove?: boolean;
  move?: "up" | "down";
};
export type EditProperty = {
  before: Field;
  replaceOption?:{from:number;to:number};
  link?: { name: string; expected: string };
  label?: string;
  spec?: PropertySpec | null;
  presentation?: Field["presentation"];
  operation?: "duplicate" | "remove" | "up" | "down";
  apply?: { expected: string; index: number };
};
export function isChoice(
  s?: PropertySpec,
): s is Extract<PropertySpec, { options: string[] }> {
  return s?.kind === "select" || s?.kind === "multiSelect";
}
export function convertCell(
  value: string,
  from?: PropertySpec,
  to?: PropertySpec,
): string | undefined {
  if (!value) return "";
  if (isChoice(from) && isChoice(to)) {
    const indices = value.split(",");
    if (to.kind === "select" && indices.length > 1) return;
    return indices
      .map((i) => to.options.indexOf(from.options[Number(i)]))
      .join(",");
  }
  if (
    ["files", "person", "relation", "status"].includes(from?.kind ?? "") ||
    ["files", "person", "relation", "status"].includes(to?.kind ?? "")
  )
    return;
  if (isChoice(from)) {
    if (to) return;
    return value
      .split(",")
      .map((i) => from.options[Number(i)])
      .join(", ");
  }
  if (isChoice(to)) return String(to.options.indexOf(value));
  return value;
}

// Validate the whole plan before touching Yjs. Transactions don't roll back on throw.
export function editProperty(
  collection: Y.Map<unknown>,
  edit: EditProperty | StatusEdit | AddProperty | LayoutEdit,
  rowId?: string,
  linkedCollection?: Y.Map<unknown>,
): string | undefined {
  const fields = childMap(collection, "fields"),
    rows = childMap(collection, "rows");
  if(!edit||typeof edit!=="object")return "Alteração inválida.";
  if("itemLayout" in edit || "formLayout" in edit){
    const key="itemLayout" in edit?"itemLayout":"formLayout";
    const next="itemLayout" in edit?edit.itemLayout:edit.formLayout;
    if(JSON.stringify(collection.get(key))!==JSON.stringify(edit.expectedLayout))return "A configuração mudou. Reabra o editor.";
    if(next===null)collection.delete(key);
    else if(key==="itemLayout"?validItemLayout(next):validFormLayout(next))collection.set(key,next);
    else return "Confira a configuração.";
    return;
  }
  if (edit && typeof edit === "object" && "create" in edit) {
    const config = edit.create;
    if (!fields || fields.size >= collectionLimits.fields)
      return "Limite de propriedades atingido.";
    if (
      !config ||
      typeof config.label !== "string" ||
      !config.label.trim() ||
      config.label.length > collectionLimits.label ||
      (config.spec !== undefined && !validSpec(config.spec))
    )
      return "Confira o nome e o tipo.";
    fields.set(
      crypto.randomUUID(),
      new Y.Map<unknown>(
        Object.entries({
          label: config.label.trim(),
          rank: Date.now(),
          ...(config.spec ? { spec: config.spec } : {}),
        }),
      ),
    );
    return;
  }
  if (edit && typeof edit === "object" && "status" in edit) {
    const {remove,move}=edit;
    const option = edit.status;
    if (
      !rows ||
      !fields ||
      !option ||
      typeof option.id !== "string" ||
      !uuid.test(option.id) ||
      !isStatus(option.phase) ||
      !validStatusLabel(option.label)
    )
      return "Status inválido.";
    if (
      option.color !== undefined &&
      !validPresentation({ colors: [option.color] })
    )
      return "Cor inválida.";
    const existing = collectionStatusOptions(collection) ?? [];
    const current = existing.find((o) => o.id === option.id);
    if (JSON.stringify(current) !== JSON.stringify(edit.previous))
      return "O status mudou. Tente novamente.";
    if (!current && (remove || existing.length >= maxStatusOptions))
      return "Confira o limite de status.";
    if (
      statusChoices(existing).some(
        (o) =>
          o.id !== option.id &&
          o.label.toLowerCase() === option.label.toLowerCase(),
      )
    )
      return "Esse nome já está em uso.";
    const linked = [...rows.values()].filter(
      (r) => r.get("stage") === option.id,
    );
    if (
      remove &&
      (linked.length ||
        [...rows.values()].some((r) =>
          [...fields.keys()].some((k) => r.get(k) === option.id),
        ))
    )
      return "Este status está em uso.";
    collection.doc!.transact(() => {
      let custom = collection.get("statusOptions") as
        Y.Map<unknown> | undefined;
      if (!custom) {
        custom = new Y.Map();
        collection.set("statusOptions", custom);
      }
      if (remove) custom.delete(option.id);
      else {
        const updated = {
          label: option.label,
          phase: option.phase,
          ...(option.color ? { color: option.color } : {}),
          ...(current?.rank !== undefined ? { rank: current.rank } : {}),
        };
        custom.set(option.id, updated);
        if (move && current) {
          const ordered = existing.filter(
            (o) => o.phase === option.phase || o.id === option.id,
          );
          const index = ordered.findIndex((o) => o.id === option.id);
          ordered.splice(index, 1);
          ordered.splice(
            Math.max(0, index + (move === "up" ? -1 : 1)),
            0,
            option,
          );
          ordered.forEach(({ id }, rank) =>
            custom!.set(id, { ...(custom!.get(id) as object), rank }),
          );
        }
        for (const r of linked) r.set("status", option.phase);
      }
    });
    return;
  }
  const old = edit?.before;
  const invalid = "Configuração inválida.";
  if (
    !fields ||
    !rows ||
    !old ||
    typeof old.id !== "string" ||
    !uuid.test(old.id)
  )
    return invalid;
  const field = fields.get(old.id);
  if (
    !field ||
    field.get("label") !== old.label ||
    field.get("rank") !== old.rank ||
    ["spec", "presentation"].some(
      (k) =>
        JSON.stringify(field.get(k)) !== JSON.stringify(old[k as keyof Field]),
    )
  )
    return "A propriedade mudou. Reabra o menu e tente novamente.";
  const prior = old.spec;
  if (edit.link) {
    const target = rowId && rows.get(rowId);
    const { name, expected } = edit.link;
    if (
      !target ||
      prior?.kind !== "relation" ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 100 ||
      typeof expected !== "string" ||
      (target.get(old.id) ?? "") !== expected
    )
      return "Confira o nome e o vínculo atual.";
    const dest =
      linkedCollection ??
      (prior.collectionId
        ? collection
            .doc!.getMap<Y.Map<unknown>>("collections")
            .get(prior.collectionId)
        : collection);
    const entries = childMap(dest, "rows");
    if (!entries || entries.size >= collectionLimits.rows)
      return "Base de destino indisponível ou cheia.";
    const key = crypto.randomUUID();
    const value = prior.multiple && expected ? expected + "," + key : key;
    if (!validPropertyCell(prior, value)) return "Limite de vínculos atingido.";
    collection.doc!.transact(() => {
      entries.set(
        key,
        new Y.Map<unknown>(
          Object.entries({
            name: name.trim(),
            status: "todo",
            rank: Date.now(),
          }),
        ),
      );
      target.set(old.id, value);
    });
    return;
  }
  const spec = edit.spec === undefined ? prior : (edit.spec ?? undefined);
  const label = edit.label ?? old.label;
  const changed = prior?.kind !== spec?.kind;
  const view = edit.presentation ?? (changed ? {} : (old.presentation ?? {}));
  if (
    typeof label !== "string" ||
    label.length > collectionLimits.label ||
    (edit.label !== undefined && !label.trim()) ||
    (spec !== undefined && !validSpec(spec)) ||
    !validPresentation(view)
  )
    return invalid;
  const swap=edit.replaceOption;
  if(swap){
    if(!isChoice(spec)||changed||!Number.isInteger(swap.from)||!Number.isInteger(swap.to)||swap.from===swap.to||!spec.options[swap.from]||!spec.options[swap.to]||view.hidden?.includes(swap.to))return invalid;
    edit={...edit,presentation:{...view,hidden:[...new Set([...(view.hidden??[]),swap.from])]}};
  }
  const action = edit.operation;
  if (action === "duplicate" && fields.size >= collectionLimits.fields)
    return "Limite de propriedades atingido.";
  if (
    (action === "remove" ||
      changed ||
      (prior?.kind === "relation" &&
        spec?.kind === "relation" &&
        prior.collectionId !== spec.collectionId)) &&
    [...fields.values()].some(
      (f) =>
        f !== field && JSON.stringify(f.get("spec") ?? {}).includes(old.id),
    )
  )
    return "Outra propriedade depende desta coluna. Ajuste a dependência primeiro.";
  if (
    !changed &&
    isChoice(prior) &&
    isChoice(spec) &&
    spec.options.length < prior.options.length
  )
    return invalid;
  const changes = new Map<Y.Map<unknown>, string>();
  const target = rowId ? rows.get(rowId) : undefined;
  if (
    edit.apply &&
    (!target ||
      !isChoice(spec) ||
      !Number.isInteger(edit.apply.index) ||
      !spec.options[edit.apply.index] ||
      (target.get(old.id) ?? "") !== edit.apply.expected)
  )
    return "O valor mudou. Tente novamente.";
  for (const row of rows.values()) {
    const value = (row.get(old.id) ?? "") as string;
    if (action === "remove" && value)
      return "Há valores nesta coluna. Esvazie-a antes de excluir.";
    if (
      value &&
      spec?.kind === "relation" &&
      prior?.kind === "relation" &&
      prior.collectionId !== spec.collectionId
    )
      return "A relação já possui vínculos.";
    let next = changed ? convertCell(value, prior, spec) : value;
    if(swap&&value)next=[...new Set(value.split(",").map(i=>Number(i)===swap.from?String(swap.to):i))].join(",");
    if (row === target && edit.apply && isChoice(spec)) {
      const i = String(edit.apply.index);
      next =
        spec.kind === "multiSelect" && value
          ? [...new Set([...value.split(","), i])].join(",")
          : i;
    }
    if (next === undefined || (next && !validPropertyCell(spec, next)))
      return "Há valores incompatíveis. Nenhum dado foi alterado.";
    if (
      next &&
      isChoice(spec) &&
      next.split(",").some((i) => view.hidden?.includes(Number(i)))
    )
      return "Esta opção está em uso.";
    if (spec?.kind === "person" && view.single && next.includes(","))
      return "Há itens com mais de uma pessoa.";
    if (next !== value || (changed && row.has(old.id))) changes.set(row, next);
  }
  collection.doc!.transact(() => {
    if (action === "duplicate") {
      const copy = new Y.Map<unknown>(Object.entries(field.toJSON()));
      copy.set("label", (label.slice(0, 40) + " (cópia)").trim());
      copy.set("rank", Date.now());
      fields.set(crypto.randomUUID(), copy);
    } else if (action === "remove") {
      for (const r of rows.values()) r.delete(old.id);
      fields.delete(old.id);
    } else if (action === "up" || action === "down") {
      const list = [...fields.entries()]
        .sort(
          ([aId, a], [bId, b]) =>
            Number(a.get("rank")) - Number(b.get("rank")) ||
            aId.localeCompare(bId),
        )
        .map(([, f]) => f);
      const pos = list.indexOf(field);
      list.splice(pos, 1);
      list.splice(Math.max(0, pos + (action === "up" ? -1 : 1)), 0, field);
      list.forEach((f, i) => f.set("rank", i + 1));
    } else {
      if (edit.label !== undefined) field.set("label", label);
      if (edit.spec !== undefined)
        spec ? field.set("spec", spec) : field.delete("spec");
      if (edit.presentation || changed) field.set("presentation", edit.presentation??view);
      for (const [r, v] of changes) v ? r.set(old.id, v) : r.delete(old.id);
    }
  });
}
