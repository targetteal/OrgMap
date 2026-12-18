import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startTurn, type Snapshot } from "../../server/modules/lume/agent.js";

test("shared Mastra request is identical with different private history, identity and memories", async (t) => {
  const requests: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      requests.push(String(init.body));
      return new Response(
        'data: {"id":"test","object":"chat.completion.chunk","created":1,"model":"test","choices":[{"index":0,"delta":{"content":"Ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  );
  for (const token of ["PRIVADO01", "PRIVADO02"]) {
    const snapshot: Snapshot = {
      scope: token,
      org: token,
      person: token,
      access: "OWNER",
      mine: [],
      cards: [],
      tensions: [],
      participant: [],
      method: token,
      sharedMode: true,
      memory: {
        canShare: false,
        circleId: randomUUID(),
        revision: token,
        personal: [{ id: randomUUID(), text: token, at: token }],
        collective: [
          {
            id: randomUUID(),
            kind: "question",
            author: "Ana",
            mine: false,
            text: "Pergunta visível",
            at: "2026-12-10",
          },
        ],
      },
    };
    const turn = startTurn(
      "test",
      "example",
      {
        session: randomUUID(),
        sharedMode: true,
        history: [{ role: "user", content: token }],
        question: "Quais são as perguntas?",
        selection: null,
        page: "estrutura",
        control: true,
      },
      snapshot,
      async () => snapshot,
      new AbortController().signal,
    );
    const output = await turn.stream;
    for await (const event of output.fullStream)
      assert.notEqual(event.type, "error");
    assert.equal(turn.result().action, undefined);
  }
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  assert.match(requests[0], /Pergunta visível/);
  assert.doesNotMatch(
    requests[0],
    /PRIVADO|prepararTensao|navegar|consultar|personal"/,
  );
});
