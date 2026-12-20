import type { FeatureDefinition } from "../../feature-contract";

export const deliberationMetadata = {
  id: "deliberation",
  module: "platform",
  label: "Deliberações",
  matches: (path: string) =>
    path === "/deliberations" ||
    path.startsWith("/deliberations/") ||
    path.startsWith("/deliberations?"),
} satisfies Pick<FeatureDefinition, "id" | "module" | "label" | "matches">;
