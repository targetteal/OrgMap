import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import React, { act } from "react";
const dom = new JSDOM("<!doctype html><main></main>", {
  url: "http://qa.localhost",
});
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLDialogElement",
  "Event",
  "FormData",
  "MutationObserver",
])
  Object.defineProperty(globalThis, key, {
    value: key === "window" ? dom.window : (dom.window as any)[key],
    configurable: true,
  });
dom.window.Range.prototype.getClientRects = () => [] as any;
dom.window.Range.prototype.getBoundingClientRect = () => ({
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
  width: 0,
  height: 0,
  x: 0,
  y: 0,
  toJSON() {},
});
Object.defineProperty(globalThis, "getComputedStyle", {
  value: dom.window.getComputedStyle.bind(dom.window),
  configurable: true,
});
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  value: true,
  configurable: true,
});
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
dom.window.HTMLDialogElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new dom.window.Event("close"));
};
const { createRoot } = await import("react-dom/client");
const vite = await createServer({
  root: new URL("../", import.meta.url).pathname,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  appType: "custom",
});
const { feature } = await vite.ssrLoadModule(
  "/src/features/governance/index.tsx",
);
const { openLumeProposal, takeLumeProposal } = await vite.ssrLoadModule(
  "/src/features/governance/lume-preview.ts",
);
const { LocalizationProvider } = await vite.ssrLoadModule(
  "/src/localization/index.tsx",
);
const {
  openLumeTension,
  takeLumeTension,
  openLumeAmendment,
  takeLumeAmendment,
} = await vite.ssrLoadModule("/src/features/governance/lume-preview.ts");
const { proposalTargets, attachPrepared } = await vite.ssrLoadModule(
  "/src/features/governance/proposal-agenda.ts",
);
const container = document.querySelector("main")!;
test.after(async () => {
  await vite.close();
  dom.window.close();
});
const circleId = crypto.randomUUID(),
  roleId = crypto.randomUUID(),
  responsibilityId = crypto.randomUUID();
const before = "Avisar a equipe.",
  after = "Avisar a equipe pelo canal de divulgação.";
const input = {
  circleId,
  roleId,
  responsibilityId,
  before,
  after,
  title: "Alterar divulgação",
  tension: {
    title: "Avisos dispersos",
    description: "Ontem perdi o aviso da campanha.",
  },
};
function setup() {
  const calls: string[] = [];
  const c = {
    organizationId: crypto.randomUUID(),
    path: "",
    session: { account: { id: "account" } },
    bootstrap: {
      organization: {},
      membership: { id: "member", memberType: "MEMBER" },
      modules: { meetings: false, governance: true },
      capabilities: {},
      authorizationRevision: 1,
      rootCircleId: circleId,
    },
    structure: {
      nodes: [
        {
          nodeId: "c",
          entityId: circleId,
          name: "Comunicação",
          kind: "CIRCLE",
        },
        {
          nodeId: "r",
          parentNodeId: "c",
          entityId: roleId,
          name: "Redação",
          kind: "ROLE",
          version: 3,
        },
      ],
      memberships: [],
      occupancies: [],
      circles: [],
      roles: [
        {
          id: roleId,
          nodeId: "r",
          responsibilities: [
            { id: responsibilityId, text: before },
            { id: "keep", text: "Outro item." },
          ],
        },
      ],
    },
    members: [],
    api: async (path: string, opts: any) => {
      calls.push(opts?.method || "GET");
      return {
        data: path.endsWith("/effective")
          ? { configuration: { method: "MANUAL_FACILITATED" } }
          : {
              items: path.endsWith("proposal-circles")
                ? [{ id: circleId, name: "Comunicação" }]
                : path.endsWith("tensions")
                  ? [
                      {
                        id: "t",
                        authorId: "member",
                        circleId,
                        state: "OPEN",
                        title: "Avisos dispersos",
                        description: "Tenho uma tensão.",
                      },
                    ]
                  : [],
              page: { nextCursor: null },
            },
      };
    },
    navigate(p: string) {
      c.path = p;
    },
    refresh() {},
    registerNavigationGuard() {
      return () => {};
    },
  };
  return { c, calls };
}
test("handoff binds scope, version and circle and can only be used once", () => {
  const { c } = setup();
  const token = () =>
    new URL(c.path, "https://example.org").searchParams.get("lume");
  assert.equal(openLumeProposal(c, { ...input, before: "incorrect" }), false);
  assert.equal(openLumeProposal(c, input), true);
  assert(!decodeURIComponent(c.path).includes("Avisos"));
  c.bootstrap.authorizationRevision++;
  assert.equal(takeLumeProposal(c, token(), circleId), undefined);
  openLumeProposal(c, input);
  c.structure.nodes[1].version = 4;
  assert.equal(takeLumeProposal(c, token(), circleId), undefined);
  openLumeProposal(c, input);
  const draft = takeLumeProposal(c, token(), circleId);
  assert.equal(takeLumeProposal(c, token(), circleId), undefined);
  assert.equal(draft.change.baseVersion, 4);
  assert.equal(draft.change.responsibilities[0].id, responsibilityId);
  assert.ok(
    JSON.stringify(draft.change.responsibilities[0].richText).includes(after),
  );
  assert.equal(draft.change.responsibilities[1].id, "keep");
  assert.equal(c.structure.roles[0].responsibilities[0].text, before);
});
test("preserves rich emphasis and refuses to flatten a role mention", () => {
  const { c } = setup();
  const original = {
    format: "orgmap-richtext",
    version: 1,
    doc: {
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: before, marks: [{ type: "bold" }] }],
        },
      ],
      type: "doc",
    },
  };
  const target = c.structure.roles[0].responsibilities[0];
  Object.assign(target, { richText: original });
  assert(openLumeProposal(c, input));
  const token = new URL(c.path, "https://example.org").searchParams.get("lume");
  const draft = takeLumeProposal(c, token, circleId);
  assert.deepEqual(
    draft.change.responsibilities[0].richText.doc.content[0].content[0],
    { type: "text", text: after, marks: [{ type: "bold" }] },
  );
  assert.equal(original.doc.content[0].content[0].text, before);
  Object.assign(original.doc.content[0], {
    content: [{ type: "roleMention", attrs: { roleId, label: "Redação" } }],
  });
  assert.equal(openLumeProposal(c, input), false);
});
for (const existing of [false, true])
  test(
    "native composer opens and closes without posting · " +
      (existing ? "existing" : "new") +
      " tension",
    async () => {
      const { c, calls } = setup();
      openLumeProposal(
        c,
        existing ? { ...input, tension: { id: "t" } } : input,
      );
      const root = createRoot(container);
      try {
        const Feature = feature.Component;
        await act(async () =>
          root.render(
            <LocalizationProvider preferences={{ locale: "en-US" }}>
              <React.StrictMode>
                <Feature context={c} />
              </React.StrictMode>
            </LocalizationProvider>,
          ),
        );
        assert.equal(
          container.querySelector<HTMLInputElement>("input[name=title]")?.value,
          input.title,
        );
        if (!existing)
          assert.ok(container.textContent?.includes(input.tension.description));
        else assert.ok(container.textContent?.includes("Tenho uma tensão."));
        const press = async (label: string) => {
          const el = [...container.querySelectorAll("dialog button")].find(
            (b) => b.textContent?.trim() === label,
          ) as HTMLButtonElement;
          assert.ok(el, label);
          await act(async () => el.click());
        };
        await press("Continue");
        assert.ok(container.textContent?.includes(after));
        await press("Continue");
        assert.ok(container.querySelector("button[type=submit]"));
        await press("Cancel");
        assert.equal(container.querySelector("dialog"), null);
        assert(calls.every((method) => method === "GET"));
      } finally {
        await act(async () => root.unmount());
      }
    },
  );

test("independent tension handoff refuses cross-account reuse, cancellation does not save", async () => {
  const { c, calls } = setup();
  const data = { circleId, ...input.tension };
  assert(openLumeTension(c, data));
  const nonce = new URL(c.path, "https://qa.localhost").searchParams.get(
    "lume",
  );
  assert(!c.path.includes("Ontem"));
  c.session.account.id = "another";
  assert.equal(takeLumeTension(c, nonce), undefined);
  assert(openLumeTension(c, data));
  const root = createRoot(container);
  try {
    const Feature = feature.Component;
    await act(async () =>
      root.render(
        <LocalizationProvider preferences={{ locale: "en-US" }}>
          <React.StrictMode>
            <Feature context={c} />
          </React.StrictMode>
        </LocalizationProvider>,
      ),
    );
    assert.equal(
      container.querySelector<HTMLInputElement>("input[name=title]")?.value,
      data.title,
    );
    assert.ok(
      container
        .querySelector("dialog")
        ?.textContent?.includes(data.description),
    );
    const cancel = [
      ...container.querySelectorAll<HTMLButtonElement>("dialog button"),
    ].find((b) => b.textContent?.trim() === "Cancel");
    assert.ok(cancel);
    await act(async () => cancel.click());
    assert(!container.querySelector("dialog"));
    assert(calls.every((method) => method === "GET"));
  } finally {
    await act(async () => root.unmount());
  }
});
for (const field of [
  "purpose",
  "artifacts",
  "restriction",
  "create-role",
  "create-circle",
]) {
  test("native review and cancellation · " + field, async () => {
    const { c, calls } = setup();
    const create = field.startsWith("create");
    const next = {
      ...input,
      field: create ? "purpose" : field,
      before: "",
      responsibilityId: "",
      roleId: create || field === "restriction" ? circleId : roleId,
      entityKind: field === "create-circle" ? "CIRCLE" : "ROLE",
      name: "Divulgação",
      operation: create || field === "restriction" ? "CREATE" : "UPDATE",
    };
    assert(openLumeProposal(c, next));
    const root = createRoot(container);
    try {
      const Feature = feature.Component;
      await act(async () =>
        root.render(
          <LocalizationProvider preferences={{ locale: "en-US" }}>
            <React.StrictMode>
              <Feature context={c} />
            </React.StrictMode>
          </LocalizationProvider>,
        ),
      );
      const press = async (label: string) => {
        const btn = [
          ...container.querySelectorAll<HTMLButtonElement>("dialog button"),
        ].find((b) => b.textContent?.trim() === label);
        assert.ok(btn, label);
        await act(async () => btn.click());
      };
      await press("Continue");
      assert(container.querySelector("dialog")?.textContent?.includes(after));
      await press("Continue");
      assert(container.querySelector("button[type=submit]"));
      await press("Cancel");
      assert(!container.querySelector("dialog"));
      assert(calls.every((method) => method === "GET"));
    } finally {
      await act(async () => root.unmount());
    }
  });
}

test("amendment keeps other changes and refuses concurrent revisions", () => {
  const { c } = setup();
  const id = crypto.randomUUID();
  const detail = {
    proposal: {
      id,
      circleId,
      kind: "GOVERNANCE",
      canAmend: true,
      revision: 4,
      state: "DRAFT",
    },
    revisions: [
      {
        number: 4,
        payload: {
          changes: [
            { kind: "CREATE", entityId: "other" },
            {
              kind: "UPDATE",
              entityId: roleId,
              baseVersion: 3,
              responsibilities: [{ id: responsibilityId, text: "Draft text" }],
            },
          ],
        },
      },
    ],
  };
  const token = () =>
    new URL(c.path, "https://qa.localhost").searchParams.get("amendLume");
  const submit = () =>
    openLumeAmendment(c, { ...input, before: "Draft text" }, id, 4);
  assert(submit());
  assert.equal(
    takeLumeAmendment(c, token(), {
      ...detail,
      proposal: { ...detail.proposal, revision: 5 },
    }),
    undefined,
  );
  assert(submit());
  assert.equal(
    takeLumeAmendment(c, token(), {
      ...detail,
      proposal: { ...detail.proposal, canAmend: false },
    }),
    undefined,
  );
  assert(submit());
  const amended = takeLumeAmendment(c, token(), detail);
  assert.equal(amended.index, 1);
  assert.equal(amended.changes[1].responsibilities[0].text, after);
  assert.equal(amended.changes[0].entityId, "other");
  assert.equal(
    detail.revisions[0].payload.changes[1].responsibilities![0].text,
    "Draft text",
  );
  assert.equal(takeLumeAmendment(c, token(), detail), undefined);
});

test("O2 can schedule as the tension author without generic edit privileges and binds three versions", async () => {
  const { c } = setup(),
    requests: any[] = [];
  const meeting = {
    id: "meeting",
    circleId,
    title: "Adaptar",
    method: "HOLACRACY",
    state: "SCHEDULED",
    version: 7,
    startAt: "2026-12-18",
  };
  Object.assign(c, {
    api: async (path: string, opts: any) => {
      if (opts?.method === "POST") {
        requests.push({ path, opts });
        return { data: { updated: true } };
      }
      if (path.endsWith("/proposals/p"))
        return {
          data: {
            proposal: { id: "p", version: 3, circleId },
            originTension: { id: "t", version: 4, circleId },
          },
        };
      return {
        data: {
          items: path.endsWith("agenda-meetings") ? [meeting] : [],
          page: { nextCursor: null },
        },
      };
    },
  });
  assert.deepEqual(
    await proposalTargets(c, circleId, new AbortController().signal, "t"),
    [meeting],
  );
  await assert.rejects(attachPrepared(c, "p", "meeting", 7, 2));
  assert.equal(requests.length, 0);
  await attachPrepared(c, "p", "meeting", 7, 3);
  assert.deepEqual(requests, [
    {
      path:
        "/organizations/" +
        c.organizationId +
        "/meetings/meeting/panel/actions/attach",
      opts: {
        method: "POST",
        version: 7,
        body: {
          proposalId: "p",
          proposalVersion: 3,
          tensionId: "t",
          tensionVersion: 4,
        },
      },
    },
  ]);
});

test("native amendment loads the authorized revision and opens the exact change for review", async () => {
  const { c, calls } = setup();
  const id = crypto.randomUUID();
  const detail = {
    proposal: {
      id,
      circleId,
      title: "Tornar a revisão visível",
      kind: "GOVERNANCE",
      authorId: "member",
      canAmend: true,
      revision: 4,
      state: "DRAFT",
      version: 8,
    },
    revisions: [
      {
        number: 4,
        payload: {
          changes: [
            {
              kind: "UPDATE",
              entityId: roleId,
              baseVersion: 3,
              name: "Redação",
              responsibilities: [{ id: responsibilityId, text: "Draft text" }],
            },
          ],
        },
      },
    ],
    rounds: [],
    ballots: [],
    objections: [],
    commits: [],
    nominations: [],
    history: [],
  };
  const old = c.api,
    posts: any[] = [];
  Object.assign(c, {
    notify: (s: string) => assert.fail(s),
    api: async (path: string, opts: any) => {
      if (opts?.method === "POST") {
        posts.push({ path, opts });
        return { data: { id, version: 9 } };
      }
      return path.endsWith("/proposals/" + id)
        ? { data: detail }
        : old(path, opts);
    },
  });
  assert(openLumeAmendment(c, { ...input, before: "Draft text" }, id, 4));
  const root = createRoot(container);
  try {
    const Feature = feature.Component;
    await act(async () =>
      root.render(
        <LocalizationProvider preferences={{ locale: "en-US" }}>
          <React.StrictMode>
            <Feature context={c} />
          </React.StrictMode>
        </LocalizationProvider>,
      ),
    );
    assert(container.querySelector("dialog")?.textContent?.includes(after));
    assert(container.querySelector("dialog [contenteditable=true]"));
    assert(calls.every((method) => method === "GET"));
    assert.equal(posts.length, 0);
    const submit = container.querySelector<HTMLButtonElement>(
      "dialog.gov-dialog button[type=submit]",
    )!;
    await act(async () => submit.click());
    assert.equal(posts.length, 1);
    assert.equal(
      posts[0].path,
      "/organizations/" + c.organizationId + "/proposals/" + id + "/revisions",
    );
    assert.equal(posts[0].opts.version, 8);
    const submitted = posts[0].opts.body.payload.changes;
    assert.equal(submitted.length, 1);
    assert.equal(submitted[0].responsibilities[0].text, after);
    assert.equal(submitted[0].responsibilities[0].id, responsibilityId);
  } finally {
    await act(async () => root.unmount());
  }
});

for (const target of ["ROLE", "CIRCLE", "restriction", "DOCUMENT"]) {
  test(
    "review " + target + " amendment keeps identity, revision and other parts",
    async () => {
      const { c } = setup();
      Object.assign(c.structure.nodes[0], { version: 4 });
      const id = crypto.randomUUID(),
        targetId = crypto.randomUUID(),
        otherId = crypto.randomUUID();
      const document = target === "restriction" || target === "DOCUMENT";
      const richContent = {
        format: "orgmap-richtext",
        version: 1,
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: before, marks: [{ type: "bold" }] },
              ],
            },
          ],
        },
      };
      const part = { documentId: targetId, documentVersion: 6 };
      const changes = [
        {
          kind: "CREATE",
          entityKind: document ? "ROLE" : target,
          entityId: document ? otherId : targetId,
          name: "Referência",
          purpose: before,
          parentCircleId: circleId,
          responsibilities: [
            { id: responsibilityId, text: "Sinalizar o prazo." },
          ],
        },
      ];
      const payload =
        target === "DOCUMENT"
          ? part
          : { changes, ...(document ? { documents: [part] } : {}) };
      const detail = {
        proposal: {
          id,
          version: 7,
          revision: 2,
          state: "DRAFT",
          circleId,
          kind: target === "DOCUMENT" ? "DOCUMENT" : "GOVERNANCE",
          title: "Referência",
          canAmend: true,
        },
        revisions: [{ number: 2, payload }],
        rounds: [],
        commits: [],
        ballots: [],
        objections: [],
        nominations: [],
        history: [],
        meetingDocuments: document
          ? [
              {
                documentId: targetId,
                number: 6,
                editableDocumentVersion: 9,
                title: "Comunicados",
                content: before,
                richContent,
                proposalRevision: 2,
              },
            ]
          : [],
      };
      const params = {
        ...input,
        roleId: circleId,
        targetId,
        proposalVersion: 7,
        version: 4,
        entityKind: document ? "CIRCLE" : target,
        operation: document ? "UPDATE" : "CREATE",
        field: document ? "restriction" : "purpose",
        responsibilityId: "",
        documentVersion: 9,
        documentRevision: 6,
      };
      const token = () =>
        new URL(c.path, "https://qa.localhost").searchParams.get("amendLume");
      assert(openLumeAmendment(c, params, id, 2));
      assert.equal(
        takeLumeAmendment(c, token(), {
          ...detail,
          proposal: { ...detail.proposal, version: 8 },
        }),
        undefined,
      );
      assert(openLumeAmendment(c, params, id, 2));
      assert.equal(
        takeLumeAmendment(
          c,
          token(),
          document
            ? {
                ...detail,
                meetingDocuments: [
                  {
                    ...detail.meetingDocuments[0],
                    editableDocumentVersion: 11,
                  },
                ],
              }
            : {
                ...detail,
                revisions: [
                  {
                    number: 2,
                    payload: {
                      changes: [{ ...changes[0], parentCircleId: otherId }],
                    },
                  },
                ],
              },
        ),
        undefined,
      );
      const old = c.api,
        posts: any[] = [];
      Object.assign(c, {
        notify: (s: string) => assert.fail(s),
        api: async (path: string, opts: any) => {
          if (opts?.method === "POST") {
            posts.push({ path, opts });
            return { data: { id, version: 8 } };
          }
          return path.endsWith("/proposals/" + id)
            ? { data: detail }
            : old(path, opts);
        },
      });
      assert(openLumeAmendment(c, params, id, 2));
      const root = createRoot(container);
      try {
        const Feature = feature.Component;
        await act(async () =>
          root.render(
            <LocalizationProvider preferences={{ locale: "pt-BR" }}>
              <React.StrictMode>
                <Feature context={c} />
              </React.StrictMode>
            </LocalizationProvider>,
          ),
        );
        const dialog =
          container.querySelector<HTMLDialogElement>("dialog.gov-dialog")!;
        assert.ok(dialog?.textContent?.includes(after));
        assert.equal(posts.length, 0);
        await act(async () =>
          dialog
            .querySelector<HTMLButtonElement>("button[type=submit]")!
            .click(),
        );
        assert.equal(posts.length, 1);
        assert.equal(posts[0].opts.version, 7);
        const body = posts[0].opts.body;
        if (document) {
          const revision =
            target === "DOCUMENT"
              ? body.documentRevision
              : body.payload.documents[0].documentRevision;
          assert.equal(revision.documentId, targetId);
          assert.equal(revision.version, 9);
          assert.deepEqual(revision.richContent.doc.content[0].content[0], {
            type: "text",
            text: after,
            marks: [{ type: "bold" }],
          });
          if (target !== "DOCUMENT")
            assert.deepEqual(body.payload.changes, changes);
        } else {
          const change = body.payload.changes[0];
          assert.equal(change.kind, "CREATE");
          assert.equal(change.entityId, targetId);
          assert.equal(change.entityKind, target);
          assert.equal(change.parentCircleId, circleId);
          assert.equal(
            change.purposeRich.doc.content[0].content[0].text,
            after,
          );
          assert.equal(change.responsibilities[0].id, responsibilityId);
        }
      } finally {
        await act(async () => root.unmount());
      }
    },
  );
}
