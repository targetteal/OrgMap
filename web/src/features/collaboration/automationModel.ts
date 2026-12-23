import type {
  AutomationPropertyCondition,
  AutomationPropertyTrigger,
  AutomationRuleEvent,
} from "../../../../packages/contracts/base-automation";

export const events = {
  "page.updated": "Página editada",
  "record.created": "Registro criado",
  "record.updated": "Registro editado",
  "record.deleted": "Registro excluído",
  "button.clicked": "Botão clicado",
  "property.changed": "Propriedade alterada",
} satisfies Record<AutomationRuleEvent, string>;
export const conditions = {
  any: "Qualquer pessoa",
  self: "Somente eu",
  others: "Outras pessoas",
};
export type Rule = {
  groupId: string | null;
  name: string | null;
  ownerId: string;
  payloadFields: string[];
  propertyTrigger?: AutomationPropertyTrigger | null;
  propertyConditions?: AutomationPropertyCondition[];
  id: string;
  scope: "page" | "database" | "organization";
  roomId: string | null;
  targetId: string | null;
  event: keyof typeof events;
  condition: keyof typeof conditions;
  action: "history" | "webhook";
  destinationId: string | null;
  state: "paused" | "active";
};
export type Group = Rule & {
  triggers: Rule["event"][];
  actions: (string | null)[];
};
export function groups(rules: Rule[]) {
  const grouped = new Map<string, Group>();
  for (const r of rules) {
    const id = r.groupId ?? r.id;
    const item =
      grouped.get(id) ??
      ({ ...r, payloadFields: [], triggers: [], actions: [] } as Group);
    item.propertyTrigger ??= r.propertyTrigger;
    if (!item.triggers.includes(r.event)) item.triggers.push(r.event);
    if (!item.actions.includes(r.destinationId))
      item.actions.push(r.destinationId);
    for (const field of r.payloadFields ?? [])
      if (!item.payloadFields.includes(field)) item.payloadFields.push(field);
    grouped.set(id, item);
  }
  return grouped;
}

export const payloadLabels: Partial<Record<string, string>> = {
  organizationId: "ID da organização",
  organizationName: "Nome da organização",
  recordLocation: "Localização",
  recordPeriod: "Período",
  pageTitle: "Título da página",
  pageText: "Texto da página",
  pageContent: "Conteúdo completo da página",
  recordContent: "Conteúdo completo do registro",
  databaseTitle: "Nome da base de dados",
  recordName: "Nome do registro",
  recordStatus: "Status do registro",
};
