import test from "node:test";
import assert from "node:assert/strict";
import {
  deliberationMessages,
  deliberationTranslator,
} from "../src/features/deliberation/messages.js";
import { deliberationMetadata } from "../src/features/deliberation/metadata.js";

test("deliberation messages cover all eight locales and interpolation works", () => {
  const locales = ["pt-BR", "en-US", "es-ES", "fr-FR", "de-DE", "it-IT", "ja-JP", "nl-NL"];
  assert.deepEqual(Object.keys(deliberationMessages).sort(), [...locales].sort());
  for (const locale of locales) {
    const dictionary = deliberationMessages[locale as keyof typeof deliberationMessages]!;
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(deliberationMessages["pt-BR"]).sort(), locale);
    for (const [key, value] of Object.entries(dictionary))
      assert.deepEqual(value.match(/\{\w+\}/g)?.sort(), key.match(/\{\w+\}/g)?.sort(), locale + " " + key);
    assert.ok(Object.values(dictionary).every((value) => value.trim().length > 0), locale);
    const t = deliberationTranslator(locale);
    assert.ok(t("Deliberações").length > 0);
    const rendered = t("Escolha de {min} a {max} opções", { min: 1, max: 3 });
    assert.match(rendered, /1/);
    assert.match(rendered, /3/);
    assert.doesNotMatch(rendered, /\{min\}|\{max\}/);
  }
  assert.equal(deliberationTranslator("pt-BR")("Deliberações"), "Deliberações");
  assert.equal(deliberationTranslator("en-US")("Deliberações"), "Deliberations");
  assert.equal(deliberationTranslator("xx-XX")("Deliberações"), "Deliberações");
});

test("deliberation metadata matches its routes only", () => {
  assert.equal(deliberationMetadata.id, "deliberation");
  assert.equal(deliberationMetadata.module, "platform");
  for (const path of ["/deliberations", "/deliberations/new", "/deliberations/abc", "/deliberations?x=1"])
    assert.ok(deliberationMetadata.matches(path), path);
  for (const path of ["/", "/deliberationsx", "/structure/proposals"])
    assert.equal(deliberationMetadata.matches(path), false, path);
});

test("notification actions allow deliberation deep links inside OrgMap", async () => {
  const { safeNotificationDestination } = await import("../src/features/platform/notification-presentation");
  const path = "/deliberations/22222222-2222-4222-8222-222222222222?organizationId=11111111-1111-4111-8111-111111111111";
  assert.equal(safeNotificationDestination(path),path);
  assert.equal(safeNotificationDestination("//other.example" + path),null);
  assert.equal(safeNotificationDestination("/deliberations/../../private"),null);
});
