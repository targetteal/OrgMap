import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { pathToFileURL } from "node:url";

const upstream = process.env.ORGMAP_FLUXER_UPSTREAM
  ? pathToFileURL(process.env.ORGMAP_FLUXER_UPSTREAM.replace(/\/$/, "") + "/")
  : new URL("../../.orgmap/fluxer/upstream/", import.meta.url);
const commands = new URL(
  "fluxer_app/src/features/messaging/commands/",
  upstream,
);
const read = (file) => fs.readFileSync(new URL(file, commands), "utf8");

// Run the actual patched key and preflight functions without loading the UI.
test(
  "Fluxer scopes pending message reads to the live session and checks gates before reuse",
  {
    skip: fs.existsSync(commands) ? false : "requires the local Fluxer fork",
  },
  () => {
    const s = read("MessageCommands.tsx");
    const key = s.slice(
      s.indexOf("function makeFetchKey("),
      s.indexOf("async function requestMissingGuildMembers"),
    );
    const state = read("MessageFetchStateMachine.ts").replace(/export /g, "");
    const ctx = { Messages: { cacheGeneration: 1 } };
    vm.runInNewContext(
      ts.transpile(key + "\n" + state, { target: ts.ScriptTarget.ES2022 }),
      ctx,
    );
    const request = () =>
      ctx.makeFetchKey("12345678901234567", null, null, 50, {
        messageId: "22345678901234567",
        flash: true,
      });
    const one = request();
    assert.equal(one, request());
    ctx.Messages.cacheGeneration++;
    const probe = (accountTransitionActive, shouldBlockForGate) =>
      ctx.resolveMessageFetchPreflightDecision({
        accountTransitionActive,
        shouldBlockForGate,
        hasInFlightRequest: true,
        cacheHit: null,
      }).type;
    const results = [
      one !== request(),
      probe(true, false),
      probe(false, true),
      probe(false, false),
    ];
    assert.deepEqual(results, [
      true,
      "waitForAccountTransition",
      "blockForGate",
      "useInFlightRequest",
    ]);
  },
);
