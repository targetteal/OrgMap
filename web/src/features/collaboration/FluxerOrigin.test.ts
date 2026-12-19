import test from "node:test";
import assert from "node:assert/strict";
import { localFluxerOrigin, resolveFluxerOrigin } from "./FluxerOrigin";

test("development keeps the local pair contract", () => {
  assert.equal(
    localFluxerOrigin(
      "http://qa.orgmap.localhost:5289",
      true,
      undefined,
      undefined,
    ),
    "http://localhost:18780",
  );
  assert.equal(
    resolveFluxerOrigin(
      "http://qa.orgmap.localhost:5289",
      true,
      undefined,
      undefined,
    ),
    "http://localhost:18780",
  );
  assert.equal(
    localFluxerOrigin("http://qa.orgmap.localhost:5289", false),
    null,
  );
});

test("production accepts a configured https origin distinct from the shell", () => {
  assert.equal(
    resolveFluxerOrigin(
      "https://orgmap.example.com",
      false,
      undefined,
      undefined,
      "https://fluxer.example.com",
    ),
    "https://fluxer.example.com",
  );
  // The local/QA pair still wins while developing.
  assert.equal(
    resolveFluxerOrigin(
      "http://qa.orgmap.localhost:5289",
      true,
      undefined,
      undefined,
      "https://fluxer.example.com",
    ),
    "http://localhost:18780",
  );
});

test("configured origin rejects same origin, paths, scripts and non-local http", () => {
  for (const configured of [
    "https://orgmap.example.com",
    "https://fluxer.example.com/some/path",
    "https://fluxer.example.com?x=1",
    "javascript:alert(1)",
    "http://fluxer.example.com",
    "data:text/html,x",
    "not a url",
  ])
    assert.equal(
      resolveFluxerOrigin(
        "https://orgmap.example.com",
        false,
        undefined,
        undefined,
        configured,
      ),
      null,
      configured,
    );
});

test("configured http is limited to localhost hosts", () => {
  assert.equal(
    resolveFluxerOrigin(
      "http://qa.orgmap.localhost:5289",
      false,
      undefined,
      undefined,
      "http://localhost:18780",
    ),
    "http://localhost:18780",
  );
  assert.equal(
    resolveFluxerOrigin(
      "http://qa.orgmap.localhost:5289",
      false,
      undefined,
      undefined,
      "http://fluxer.localhost:18780",
    ),
    "http://fluxer.localhost:18780",
  );
  assert.equal(
    resolveFluxerOrigin(
      "http://qa.orgmap.localhost:5289",
      false,
      undefined,
      undefined,
      "http://127.0.0.1:18780",
    ),
    "http://127.0.0.1:18780",
  );
});
