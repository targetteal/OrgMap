import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { act, type ContextType } from "react";
import { JSDOM } from "jsdom";
registerHooks({
  load(url, options, next) {
    return url.endsWith(".css")
      ? { format: "module", source: "export {};", shortCircuit: true }
      : next(url, options);
  },
});
const dom = new JSDOM("<main></main>");
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { DateReminder } = await import("./DateReminder");
const { RelationScope } = await import("./CollectionRelations");
const { RecordContext } = await import("./RecordContext");
test.after(() => dom.window.close());
test("agendar, fechar, reabrir e remover um lembrete usa o item e o campo certos", async (t) => {
  const target = document.querySelector("main")!;
  const root = createRoot(target);
  t.after(async () => act(async () => root.unmount()));
  const roomId = crypto.randomUUID(),
    organizationId = crypto.randomUUID(),
    collection = crypto.randomUUID(),
    row = crypto.randomUUID();
  const value = "2084-01-01/2084-01-03";
  const commands: (number | null)[] = [];
  let reminder: unknown = null;
  const record = {
    roomId,
    context: {
      organizationId,
      bootstrap: { authorizationRevision: 1 },
      api: async (
        path: string,
        {
          method,
          body,
        }: {
          method?: string;
          body?: { minutes: number | null; value: string; startsAt: string };
        },
      ) => {
        assert.equal(
          path,
          "/organizations/" +
            organizationId +
            "/collaboration/rooms/" +
            roomId +
            "/collections/" +
            collection +
            "/rows/" +
            row +
            "/date-reminders/period",
        );
        if (method === "POST" && body) {
          assert.equal(body.value, value);
          assert.equal(new Date(body.startsAt).getHours(), 9);
          commands.push(body.minutes);
          reminder =
            body.minutes === null
              ? null
              : {
                  minutes: body.minutes,
                  value,
                  availableAt: new Date(
                    Date.parse(body.startsAt) - body.minutes * 60000,
                  ).toISOString(),
                };
        }
        return { data: { reminder } };
      },
    },
  } as unknown as ContextType<typeof RecordContext>;
  const render = (show: boolean) =>
    act(async () =>
      root.render(
        <RecordContext.Provider value={record}>
          <RelationScope.Provider
            value={{ id: collection, collections: new Map() }}
          >
            {show && (
              <DateReminder
                fieldId="period"
                rowId={row}
                value={value}
                changed={false}
              />
            )}
          </RelationScope.Provider>
        </RecordContext.Provider>,
      ),
    );
  const click = (label: string) =>
    act(async () => {
      const btn = [...target.querySelectorAll("button")].find((el) =>
        el.textContent?.startsWith(label),
      );
      assert.ok(btn, label);
      btn.click();
    });
  await render(true);
  await click("Lembrar só a mim");
  await click("15 min antes");
  assert.deepEqual(commands, [15]);
  await render(false);
  await render(true);
  await click("Lembrete ·");
  assert.equal(
    target.querySelector("[aria-pressed=true]")?.textContent,
    "15 min antes",
  );
  await click("Remover lembrete");
  assert.deepEqual(commands, [15, null]);
  assert.match(target.textContent!, /Lembrar só a mim/);
});
