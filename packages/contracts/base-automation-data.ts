export const automationPropertyKinds = [
  "text", "number", "date", "page", "member", "status", "checkbox",
  "duration", "formula", "relation", "rollup", "period", "location", "content",
] as const;

export const maxAutomationPayloadFields = 64;
export type AutomationPropertyKind = typeof automationPropertyKinds[number];
export type AutomationPropertySource = "organization" | "page" | "database" | "record";
export type AutomationContentBlock = {
  type: string;
  text?: string;
  marks?: string[];
  attrs?: Record<string, string | number | boolean>;
  blocks?: AutomationContentBlock[];
};

export type AutomationContent = { text: string; blocks: AutomationContentBlock[] };

export type AutomationPropertyValue =
  | string
  | number
  | boolean
  | null
  | AutomationContent
  | { start: string; end: string }
  | { latitude: number; longitude: number };
export type AutomationReference = { id: string; pageId: string; databaseId: string; label: string };
export type AutomationOption = { value: string; label: string };
export type AutomationProperty = {
  id: string;
  label: string;
  kind: AutomationPropertyKind;
  source: AutomationPropertySource;
  options?: AutomationOption[];
};

export type AutomationScope = "organization" | "page" | "database";
export type AutomationSource = {
  scope: AutomationScope;
  pageId?: string;
  databaseId?: string;
  recordId?: string;
};
export type AutomationCatalog = {
  properties: AutomationProperty[];
  records: Array<{ id: string; label: string }>;
};
