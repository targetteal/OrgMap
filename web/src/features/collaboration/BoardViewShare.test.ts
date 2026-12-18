import assert from "node:assert/strict";
import test from "node:test";
import {
  activeViews,
  cardsInView,
  viewPublisher,
  visibleArea,
  sharedCamera,
  type Area,
} from "./BoardViewShare";

const room = { width: 1200, height: 800, origin: { x: 96, y: 88 } };
const area = { x: 900, y: 700, width: 1200, height: 800 };
test("a mesma janela recupera zoom e centro, a menor enquadra a área completa", () => {
  const view = visibleArea(room, 1, 396, 388);
  assert.deepEqual(view, area);
  assert.deepEqual(sharedCamera(view, room), { zoom: 1, left: 396, top: 388 });
  assert.deepEqual(sharedCamera(view, { ...room, width: 360, height: 640 }), {
    zoom: 0.3,
    left: 186,
    top: 0,
  });
  assert.deepEqual(visibleArea(room, 0.1, 0, 0), {
    x: 1205,
    y: 900,
    width: 2410,
    height: 1800,
  });
  assert.deepEqual(visibleArea(room, 2, 0, 0), {
    x: 276,
    y: 178,
    width: 552,
    height: 356,
  });
});
test("uma visão expira, encerra ou perde a presença sem reutilizar coordenadas", () => {
  const one = { ...area, member: "a" },
    two = { ...area, member: "b" };
  const both = activeViews([], [one, two], 10, ["a", "b"]);
  assert.equal(both.length, 2);
  assert.deepEqual(activeViews(both, [], 11, ["a"]), [both[0]]);
  assert.deepEqual(
    activeViews(both, [{ member: "a", stopped: true }], 12, ["a", "b"]),
    [both[1]],
  );
  assert.deepEqual(activeViews(both, [], 7510, ["a", "b"]), []);
  assert.deepEqual(activeViews([], [one], 12, ["b"]), []);
});
test("a parada aguarda o envio em curso e ignora a confirmação atrasada", async () => {
  const sent: (Area | { stopped: true })[] = [];
  let release = () => {};
  const waiting = new Promise<void>((done) => (release = done));
  const sender = viewPublisher(
    async (value) => {
      sent.push(value);
      await waiting;
      return { accepted: true };
    },
    () => assert.fail(),
  );
  const first = sender.tick(area, 0);
  await sender.tick({ ...area, x: 300 }, 240);
  await sender.stop();
  assert.deepEqual(sent, [area]);
  release();
  await first;
  await sender.tick(area, 5000);
  assert.deepEqual(sent, [area, { stopped: true }]);
});
test("não apresenta uma visão recusada como ativa e limita repetições", async () => {
  const live: boolean[] = [];
  const sender = viewPublisher(
    async () => ({ accepted: live.length === 0 }),
    (value) => live.push(value),
  );
  await sender.tick(area, 0);
  await sender.tick(area, 900);
  await sender.tick(area, 2500);
  assert.deepEqual(live, [true, false]);
});

test("leitura agrupa molduras na ordem visual e inclui apenas interseções positivas", () => {
  const first = { x: 10, y: 10, frame: "a" },
    second = { x: 10, y: 240, frame: "a" },
    third = { x: 300, y: 10, frame: "b" };
  const input = [
    third,
    second,
    first,
    { x: 500, y: 0, frame: "b" },
    { x: 0, y: 500, frame: "a" },
  ];
  assert.deepEqual(
    cardsInView(
      input,
      { x: 250, y: 250, width: 500, height: 500 },
      (c) => c.frame,
    ),
    [first, second, third],
  );
  assert.equal(input[0], third);
  assert.deepEqual(
    cardsInView(input, { x: 300, y: 200, width: 100, height: 80 }),
    [],
  );
});

test("uma interrupção breve repete a posição mais recente da sessão confirmada", async () => {
  const sent: Area[] = [];
  const events: string[] = [];
  const sender = viewPublisher(
    async (value) => {
      if ("stopped" in value) return { accepted: true };
      sent.push(value);
      if (sent.length === 2) throw { code: "NETWORK_ERROR" };
      return { accepted: true };
    },
    (live, retry) => events.push(retry ? "retry" : live ? "live" : "ended"),
  );
  await sender.tick(area, 0);
  await sender.tick({ ...area, x: 600 }, 300);
  await sender.tick({ ...area, x: 650 }, 600);
  await sender.tick(area, 950);
  assert.deepEqual(
    sent.map((v) => v.x),
    [900, 600, 900],
  );
  assert.deepEqual(events, ["live", "retry", "live"]);
});
test("uma sessão recusada não dispara reconexão", async () => {
  const events: boolean[] = [];
  const sender = viewPublisher(
    async () => {
      if (events.length) throw { code: "CSRF_INVALID" };
      return { accepted: true };
    },
    (live, retry) => {
      assert(!retry);
      events.push(live);
    },
  );
  await sender.tick(area, 0);
  await sender.tick(area, 3000);
  await sender.tick(area, 6000);
  assert.deepEqual(events, [true, false]);
});
