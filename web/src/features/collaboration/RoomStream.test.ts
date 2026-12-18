import assert from "node:assert/strict";
import test from "node:test";
import { RoomStream } from "./RoomStream";

function session() {
  const events: string[] = [];
  const created: EventSource[] = [];
  const live = new RoomStream(
    (query) => {
      const source = {
        url: query,
        readyState: 0,
        close() {
          this.readyState = 2;
          events.push("close " + query);
        },
      };
      const stream = source as unknown as EventSource;
      created.push(stream);
      return stream;
    },
    (source) => events.push("bind " + source.url),
  );
  function ready(index: number) {
    const source = created[index];
    Object.assign(source, { readyState: 1 });
    source.onopen?.(new Event("open"));
  }
  live.connect("board");
  ready(0);
  return { live, events, created, ready };
}
test("mantém presença até a próxima assinatura abrir, sem duplicar conexões", () => {
  const { live, events, created, ready } = session();
  live.connect("watch-a");
  live.connect("watch-a");
  assert.equal(created.length, 2);
  assert.equal(live.current, created[0]);
  ready(1);
  assert.equal(live.current, created[1]);
  assert.deepEqual(events, ["bind board", "bind watch-a", "close board"]);
  live.close();
});
test("uma mudança de direção descarta a abertura atrasada e a saída encerra ambas", () => {
  const { live, events, created, ready } = session();
  live.connect("watch-a");
  live.connect("watch-b");
  ready(1);
  assert.equal(live.current, created[0]);
  live.close();
  ready(2);
  assert.equal(live.current, null);
  assert.deepEqual(events, [
    "bind board",
    "close watch-a",
    "close watch-b",
    "close board",
  ]);
});
test("uma falha na nova conexão preserva o quadro e evita repetir a requisição imediatamente", () => {
  const { live, events, created } = session();
  live.connect("watch-a");
  created[1].onerror?.(new Event("error"));
  live.connect("watch-a");
  assert.equal(live.current, created[0]);
  assert.equal(created.length, 2);
  assert.deepEqual(events, ["bind board", "close watch-a"]);
  live.close();
});
