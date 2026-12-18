import assert from "node:assert/strict";
import test from "node:test";
import {
  agentPrefix,
  readMentionText,
  writeMentionText,
  editMentionText,
  replaceMentionRange,
  selectMention,
  formatMentionText,
  mentionDisplay,
} from "./ChatMentionText";
import { mentionToken, type ChatMentionItem } from "./ChatMentions";
const first: ChatMentionItem = {
  kind: "member",
  id: "11111111-1111-1111-1111-111111111111",
  title: "Ana Silva",
  path: "/members/a",
};
const second: ChatMentionItem = {
  ...first,
  id: "22222222-2222-2222-2222-222222222222",
  path: "/members/b",
};

test("fonte e texto legível fazem ida e volta sem UUID no editor", () => {
  const raw = "Olá " + mentionToken(first) + " e " + mentionToken(second);
  const model = readMentionText(raw, [first, second]);
  assert.doesNotMatch(model.text, /11111111|22222222/);
  assert.match(model.text, /Ana Silva \(Pessoa 1\)/);
  assert.match(model.text, /Ana Silva \(Pessoa 2\)/);
  assert.equal(writeMentionText(model), raw);
  assert.equal(
    writeMentionText(
      readMentionText(raw, [{ ...first, title: "Nome atual" }, second]),
    ),
    raw,
  );
  assert.notEqual(
    mentionDisplay(first, [first, second]),
    mentionDisplay(second, [first, second]),
  );
});
test("texto colado não vira referência por coincidir com nome; seleção guarda identidade", () => {
  const plain = readMentionText("Olá @Ana Silva", [first]);
  assert.equal(plain.spans.length, 0);
  const selected = selectMention(plain, 4, plain.text.length, second, [
    first,
    second,
  ]);
  assert.equal(
    writeMentionText(selected.model),
    "Olá " + mentionToken(second) + " ",
  );
  assert.equal(selected.caret, selected.model.text.length);
  const pasted = editMentionText(
    selected.model,
    selected.model.text + " @Ana Silva",
    selected.model.text.length + 11,
  );
  assert.equal(pasted.spans.length, 1);
});
test("edição parcial solta apenas a referência afetada, mesmo com nomes repetidos", () => {
  const raw = mentionToken(first) + " " + mentionToken(first);
  const model = readMentionText(raw, [first]);
  const firstEnd = model.spans[0].end;
  const next = model.text.slice(0, firstEnd - 1) + model.text.slice(firstEnd);
  const edited = editMentionText(model, next, firstEnd - 1);
  assert.equal(edited.spans.length, 1);
  assert.equal(writeMentionText(edited), "@Ana Silv " + mentionToken(first));
  const deleted = editMentionText(model, model.text.slice(firstEnd + 1), 0);
  assert.equal(deleted.spans.length, 1);
  assert.equal(writeMentionText(deleted), mentionToken(first));
});
test("inserções nas bordas e formatação preservam referências intactas", () => {
  const model = readMentionText(mentionToken(first), [first]);
  const before = replaceMentionRange(model, 0, 0, "Olá ");
  assert.equal(writeMentionText(before), "Olá " + mentionToken(first));
  const after = replaceMentionRange(
    model,
    model.text.length,
    model.text.length,
    "!",
  );
  assert.equal(writeMentionText(after), mentionToken(first) + "!");
  const bold = {
    value: "**" + model.text + "**",
    start: 2,
    end: model.text.length + 2,
  };
  assert.equal(
    writeMentionText(formatMentionText(model, 0, model.text.length, bold)),
    "**" + mentionToken(first) + "**",
  );
});
test("referência indisponível não mostra id e continua recuperável até ser editada", () => {
  const raw = mentionToken(first);
  const model = readMentionText(raw, []);
  assert.equal(model.text, "@Menção indisponível");
  assert.equal(writeMentionText(model), raw);
  const edited = editMentionText(model, "@Menção indisponíve", 18);
  assert.equal(edited.spans.length, 0);
});

test("trocar o agente preserva linhas, emojis e a identidade da pessoa mencionada", () => {
  const body = "\n  🙂 " + mentionToken(first);
  const model = readMentionText("@PAUTA" + body, [first]);
  const command = agentPrefix(model, ["pauta"]);
  assert.deepEqual(command, { id: "pauta", end: 6 });
  assert.equal(
    writeMentionText(replaceMentionRange(model, 0, command!.end, "@resumo ")),
    "@resumo " + body,
  );
  assert.equal(agentPrefix(readMentionText("@pauta", []), []), undefined);
  assert.equal(
    agentPrefix(readMentionText("Oi @pauta", []), ["pauta"]),
    undefined,
  );
  assert.equal(
    agentPrefix(
      readMentionText(mentionToken(first), [{ ...first, title: "pauta" }]),
      ["pauta"],
    ),
    undefined,
  );
});
