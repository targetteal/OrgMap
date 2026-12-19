import test from "node:test";
import assert from "node:assert/strict";
import { isChannelPage, pluginOf, spaceUrl, urlFor } from "./metadata";
import type { Room } from "./model";

const page: Room = {
  id: "guia",
  kind: "page",
  title: "Guia",
  sidebarCard: true,
};
test("a página compartilhada mantém a identidade e a rota do espaço ativo", () => {
  assert.equal(isChannelPage(page), true);
  assert.equal(spaceUrl("chat", page), "/channels/guia");
  assert.equal(pluginOf(spaceUrl("chat", page, "bloco")), "chat");
  assert.equal(spaceUrl("chat", page, "bloco 1"), "/channels/guia/bloco%201");
  assert.equal(spaceUrl("pages", page), "/knowledge/guia");
  assert.equal(urlFor(page), "/knowledge/guia");
});
test("Canais não assume páginas pessoais, removidas da barra ou quadros", () => {
  for (const other of [
    { ...page, personal: true },
    { ...page, sidebarCard: false },
    { ...page, kind: "board" as const },
  ]) {
    assert.equal(isChannelPage(other), false);
    assert.equal(spaceUrl("chat", other), urlFor(other));
  }
});
