import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalRoute } from "../../navigation";
import { findSettings, settingsAreas } from "./settings-catalog";
import { organizationSection } from "./settings-navigation";
import {
  administrationTabs,
  matchesAdministrationRoute,
  resolveAdministrationRoute,
} from "./routes.js";
for (const tab of administrationTabs)
  test(`administration route ${tab} preserves selection with query/hash`, () => {
    for (const suffix of [
      "",
      "/",
      "?view=all",
      "?next=/administration/profiles#section",
      "#section",
    ]) {
      assert.equal(
        resolveAdministrationRoute("/administration/" + tab + suffix),
        tab,
      );
      assert.equal(
        matchesAdministrationRoute("/administration/" + tab + suffix),
        true,
      );
    }
  });
test("administration root and invalid/foreign paths", () => {
  for (const root of [
    "/administration",
    "/administration/",
    "/administration?from=identity",
  ])
    assert.equal(resolveAdministrationRoute(root), "settings");
  for (const path of [
    "/members",
    "/settings",
    "/administrations",
    "/administration-invalid/pages",
    "/administration/unknown",
    "/administration/pages/extra",
    "//administration/pages",
    "https://example.test/administration/pages",
    "/administration/%70ages",
  ]) {
    assert.equal(resolveAdministrationRoute(path), null);
    assert.equal(matchesAdministrationRoute(path), false);
  }
});

test("previous settings bookmarks retain the corresponding destination and parameters", () => {
  assert.equal(canonicalRoute("/plugins"), "/administration/settings#modules");
  assert.equal(canonicalRoute("/plugins?space=aurora"), "/administration/settings?space=aurora#modules");
  assert.equal(canonicalRoute("/administration/settings?section=invitations&advanced=1"), "/administration/settings?advanced=1#invitations");
  assert.equal(canonicalRoute("/administration/settings#appearance"), "/administration/settings#appearance");
  assert.equal(canonicalRoute("/administration/settings#tools"), "/administration");
  assert.equal(organizationSection("/administration/settings?advanced=1", "#invitations"), "invitations");
  assert.equal(organizationSection("/administration/settings?section=invitations"), "invitations");
  assert.equal(organizationSection("/administration/settings", "#unknown"), "organization");
});

test("configuration search locates canonical destinations for common synonyms", () => {
  const find = (query: string) => findSettings(query, settingsAreas, 0).map(result => result.page.path);
  assert.deepEqual(find("plugins"), ["/administration/settings#modules"]);
  assert.equal(find("link de inscrição")[0], "/administration/settings?invite=link#invitations");
  assert.deepEqual(find("convites pendentes"), ["/administration/settings?invite=tracking#invitations"]);
  assert.deepEqual(find("circulos autoenergizacao"), ["/settings/governance-model#circle-options"]);
  assert.deepEqual(find("lumê"), ["/assistant#instructions"]);
  assert.equal(find("convidar pessoas")[0], "/administration/settings?invite=compose#invitations");
  assert.equal(find("desativar quadros")[0], "/administration/settings#modules");
  assert.equal(find("exportar dados")[0], "/platform/jobs#export");
  assert.equal(find("mudar o nome da organização")[0], "/administration/settings");
  assert.equal(find("indicadores")[0], "/structure/advanced#indicators");
  assert.deepEqual(find(" "), []);
});
