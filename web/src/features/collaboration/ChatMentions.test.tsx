import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ChatMentionContext,
  chatMentionOptions,
  chatMentionQuery,
  insertChatMention,
  mentionToken,
  type ChatMentionItem,
} from "./ChatMentions";
import { ChatMention } from "./ChatMentions";
const person: ChatMentionItem = {
  kind: "member",
  id: "11111111-1111-1111-1111-111111111111",
  title: "Lia Santos",
  path: "/members/person",
};
const role: ChatMentionItem = {
  kind: "role",
  id: "22222222-2222-2222-2222-222222222222",
  title: "Comunicação",
  path: "/roles/role",
};
const agent: ChatMentionItem = { kind: "agent", id: "pauta", title: "pauta" };
test("referências resolvem catálogo atual sem guardar ou expor nomes antigos", () => {
  const token = mentionToken(person);
  assert.doesNotMatch(token, /Lia/);
  const render = (items: ChatMentionItem[], text = token) =>
    renderToStaticMarkup(
      <ChatMentionContext.Provider value={{ items, navigate: () => {} }}>
        <ChatMention token={text} />
      </ChatMentionContext.Provider>,
    );
  assert.match(render([person]), /Lia Santos/);
  assert.match(
    render([{ ...person, title: "Lia atualizada" }]),
    /Lia atualizada/,
  );
  assert.match(render([]), /Menção indisponível/);
  assert.doesNotMatch(render([]), /Lia|members\/person/);
});
test("consulta no cursor, categorias e inserção preservam texto fora da seleção", () => {
  assert.deepEqual(chatMentionQuery("Oi @Li depois", 6), {
    query: "Li",
    start: 3,
    end: 6,
  });
  assert.equal(chatMentionQuery("email@lia", 9), undefined);
  assert.equal(chatMentionQuery("`@lia", 5), undefined);
  assert.equal(chatMentionQuery("```\n@lia", 8), undefined);
  assert.equal(chatMentionOptions([person, role, agent], "papel", 3)[0], role);
  assert.equal(
    chatMentionOptions([person, role, agent], "comunicacao", 3)[0],
    role,
  );
  assert.deepEqual(chatMentionOptions([agent], "pauta", 3), []);
  const result = insertChatMention(
    "Oi @Li depois",
    { start: 3, end: 6 },
    person,
  );
  assert.equal(result.value, "Oi " + mentionToken(person) + "  depois");
  assert.equal(result.caret, 3 + mentionToken(person).length + 1);
});
