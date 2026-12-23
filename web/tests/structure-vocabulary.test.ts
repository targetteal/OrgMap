import { test } from "node:test";
import assert from "node:assert/strict";
import { governanceVocabulary } from "../src/governance-vocabulary.ts";
import type { Bootstrap } from "../src/api.ts";

test("organization terms preserve legacy defaults and remain isolated by organization", () => {
  const terms = (vocabulary: Record<string, string>) =>
    governanceVocabulary({ organization: { vocabulary } } as Bootstrap);
  const custom = terms({ circle: "Núcleo", unit: " Área ", position: "Posto" });
  assert.equal(custom.unit, "Área");
  assert.equal(custom.position, "Posto");
  assert.equal(custom.circle, "Núcleo");
  assert.equal(custom.role, "Papel");
  const legacy = terms({ circle: "Equipe", role: "Função", member: "Pessoa" });
  assert.equal(legacy.unit, "Unidade");
  assert.equal(legacy.position, "Posição");
  assert.equal(terms({ unit: "   " }).unit, "Unidade");
  assert.equal(custom.unit, "Área");
});
