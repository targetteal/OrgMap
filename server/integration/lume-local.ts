import {
  MemoryStore,
  memoryChange,
  type MemoryChange,
  type MemoryView,
} from "../modules/lume/memory.js";
import { dependencies } from "../modules/lume/memory-evidence.js";
import type { FastifyRequest } from "fastify";
import {
  contextChange,
  contextFocus,
  ContextStore,
  type Change,
} from "../modules/lume/context.js";
import { canManage } from "../modules/administration/index.js";
import { access as meetingAccess } from "../modules/meetings/service.js";
import {
  historyReader,
  TurnReservations,
} from "../modules/lume/history-access.js";
import {
  requestedReview,
  safeAnswer,
  type ReviewTool,
} from "../modules/lume/delivery.js";
import { join } from "node:path";
import { voiceAvailable } from "../modules/lume/voice.js";
import { LumeHistory, privateScope } from "../modules/lume/history.js";
import { myWork, visibleProposal } from "../modules/governance/lume-context.js";
import { readO2MeetingContext } from "../modules/meetings/o2-panel.js";
import { transcribe } from "../modules/lume/voice.js";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import type { OrgMapModule, Ctx } from "../src/runtime.js";
import { Failure, fail } from "../src/core.js";
import { memberResourceAdapter } from "../modules/administration/resources.js";
import { Governance } from "../modules/governance/service.js";
import { createGovernanceRuntimePorts } from "../modules/governance/guest.js";
import { ownOpenTensions } from "../modules/governance/own-tensions.js";
import { startTurn, turnSchema, type Snapshot } from "../modules/lume/agent.js";

type Entity = {
  id: string;
  name: string;
  kind: "CIRCLE" | "ROLE";
  purpose: string;
  parentId: string;
  version: number;
  responsibilities?: { id: string; text: string }[];
  artifacts?: { id: string; text: string }[];
};
type Forest = {
  roles: Entity[];
  circles: Entity[];
  occupancies: {
    startsAt: string;
    endsAt: string | null;
    roleId: string;
    memberId: string;
  }[];
};
export type LumeLocalOptions = {
  provider?: string;
  baseURL?: string;
  model?: string;
  dataDir?: string;
};
export function lumeLocal(
  apiKey: string,
  spaces: string[] | Set<string> | "*",
  options: LumeLocalOptions = {},
): OrgMapModule {
  const canUse = (organizationId: string) =>
    spaces === "*" ||
    (spaces instanceof Set ? spaces.has(organizationId) : spaces.includes(organizationId));
  const dataDir =
    options.dataDir ??
    process.env.ORGMAP_LUME_DATA_DIR ??
    (process.env.ORGMAP_DATA_DIR
      ? join(process.env.ORGMAP_DATA_DIR, "lume")
      : ".orgmap/lume");
  return async (app, core) => {
    app.get("/api/v1/lume/status", async () => ({
      enabled: true,
      voice: voiceAvailable(),
    }));
    const ports = createGovernanceRuntimePorts(core);
    const memories = new MemoryStore(join(dataDir, "memories"));
    async function memoryFor(
      ctx: Ctx,
      circleId: string,
      sharedMode = false,
      edit?: MemoryChange,
    ) {
      const reasons = (await core
        .foundationStructure()!
        .membershipReasons(ctx, ctx.member.id)) as { circles: string[] };
      return memories.resolve(
        {
          org: ctx.org.id,
          scope: privateScope(ctx),
          circleId,
          memberId: ctx.member.id,
          name: ctx.account.display_name,
          participant: reasons.circles.includes(circleId),
          sharedMode,
        },
        edit,
      );
    }
    const reservations = new TurnReservations();
    const history = new LumeHistory(join(dataDir, "conversations"));
    const authorized = (ctx: Ctx) =>
      canUse(ctx.org.id) && !core.isGuest(ctx);
    // Authorization revision changes also on routine meeting actions. Recheck referenced
    // resources, instead of losing the whole account's history at each transition.
    async function readable(
      ctx: Ctx,
      session?: string,
      current?: Snapshot["cards"],
    ) {
      const { chats } = await history.load(privateScope(ctx));
      const check = historyReader(
        async () => {
          if (current) return new Set(current.map((c) => c.id));
          const forest = (await core.foundationStructure()!.structureForest!(
            ctx,
            { depth: 20 },
          )) as Forest;
          return new Set([...forest.roles, ...forest.circles].map((c) => c.id));
        },
        async ({ kind, id }) => {
          if (kind === "meeting")
            return !!(await ports.trace?.destination(ctx, "MEETING", id));
          if (kind === "proposal")
            return !!(await ports.trace?.destination(ctx, "PROPOSAL", id));
          if (kind === "tension")
            return !!(await ports.trace?.tension(ctx, id));
          return false;
        },
      );
      const requested = session ? chats.filter((c) => c.id === session) : chats;
      const active = new Map<string, Set<string>>();
      for (const chat of requested) {
        for (const [index, message] of chat.messages.entries()) {
          const { memoryCircle, memoryRefs, ...visible } = message;
          if (typeof memoryCircle === "string" && Array.isArray(memoryRefs)) {
            if (!active.has(memoryCircle))
              active.set(
                memoryCircle,
                new Set(dependencies(await memoryFor(ctx, memoryCircle))),
              );
            if (memoryRefs.some((ref) => !active.get(memoryCircle)!.has(ref))) {
              chat.messages[index] = {
                at: message.at,
                question: "Fonte indisponível",
                answer:
                  "Uma memória foi alterada, retirada ou deixou de estar acessível.",
                hidden: true,
                context: "Histórico",
                done: true,
              };
              continue;
            }
          }
          chat.messages[index] = await check(visible);
        }
      }
      return requested;
    }
    app.get(
      "/api/v1/organizations/:organizationId/lume/history",
      async (r, reply) => {
        if (r.headers.authorization) return fail(403, "ACTION_DENIED");
        reply.header("Cache-Control", "private, no-store");
        return core.tenant(
          r,
          { mode: "read", authorize: authorized },
          async (ctx) => {
            const chats = await readable(ctx);
            const key = (r.query as { session?: string }).session;
            const focus = (r.query as { focus?: string }).focus;
            const selected = key
              ? chats.find((c) => c.id === key)
              : focus
                ? (chats.find((c) =>
                    c.messages.some(
                      (m) =>
                        !m.hidden &&
                        (m.record?.id === focus ||
                          m.proposalId === focus ||
                          m.meetingId === focus ||
                          m.tensionId === focus),
                    ),
                  ) ??
                  chats.find((c) =>
                    c.messages.some(
                      (m) => !m.hidden && m.links?.some((l) => l.id === focus),
                    ),
                  ))
                : chats[0];
            if (key && !selected) fail(404, "RESOURCE_NOT_FOUND");
            return {
              items: chats.map((c) => ({
                id: c.id,
                title: c.messages[0].question.slice(0, 96),
                updated: c.updated,
                version: c.version,
              })),
              current: selected
                ? { ...selected, messages: selected.messages.slice(-100) }
                : null,
            };
          },
        );
      },
    );
    app.post("/api/v1/organizations/:organizationId/lume/forget", async (r) => {
      if (r.headers.authorization) return fail(403, "ACTION_DENIED");
      const { session, version } = (r.body ?? {}) as {
        session?: string;
        version?: number;
      };
      return core.tenant(
        r,
        { mode: "read", authorize: authorized },
        async (ctx) => {
          const scope = privateScope(ctx);
          await history.edit(scope, (b) => {
            const chat = b.chats.find((c) => c.id === session);
            if (!chat || chat.version !== version) fail(409, "STATE_CONFLICT");
            b.chats = b.chats.filter((c) => c.id !== session);
          });
          return { removed: true };
        },
      );
    });
    app.post("/api/v1/organizations/:organizationId/lume/record", async (r) => {
      if (r.headers.authorization) return fail(403, "ACTION_DENIED");
      const { kind, id, session, index } = (r.body ?? {}) as {
        kind: string;
        id: string;
        session: string;
        index: number;
      };
      if (
        !["tension", "proposal"].includes(kind) ||
        !Number.isSafeInteger(index) ||
        index < 0 ||
        typeof id !== "string" ||
        !/^[-0-9a-f]{36}$/i.test(id)
      )
        return fail(400, "INVALID_REQUEST");
      return core.tenant(
        r,
        { mode: "read", authorize: authorized },
        async (ctx) => {
          await core.assertModuleAvailable(ctx, "governance");
          const g = new Governance(ctx, r, ports);
          const row = await g.row(
            kind === "proposal" ? "gov_proposals" : "gov_tensions",
            id,
          );
          if (row.author_id !== ctx.member.id)
            return fail(404, "RESOURCE_NOT_FOUND");
          const record = { kind, id, title: row.title };
          await history.edit(privateScope(ctx), (book) => {
            const turn = book.chats.find((c) => c.id === session)?.messages[
              index
            ];
            const draft = turn?.[
              kind === "proposal" ? "draft" : "tensionDraft"
            ] as { circleId: string } | undefined;
            if (
              !turn ||
              !draft ||
              draft.circleId !== row.circle_id ||
              turn.record
            )
              return fail(409, "STATE_CONFLICT");
            turn.record = record;
          });
          return record;
        },
      );
    });
    app.post(
      "/api/v1/organizations/:organizationId/lume/voice",
      { bodyLimit: 5700000 },
      async (r, reply) => {
        if (r.headers.authorization) return fail(403, "ACTION_DENIED");
        const auth = async () =>
          core.tenant(
            r,
            {
              mode: "read",
              authorize: async (ctx) =>
                canUse(ctx.org.id) && !core.isGuest(ctx),
            },
            async (ctx) => ctx.account.id,
          );
        const user = await auth();
        const input = (r.body as { audio?: unknown })?.audio;
        if (
          typeof input !== "string" ||
          !input.length ||
          !/^[a-zA-Z0-9+/]+=*$/.test(input)
        )
          return fail(400, "INVALID_REQUEST");
        const ac = new AbortController();
        reply.raw.once("close", () => ac.abort());
        let text: string;
        try {
          text = await transcribe(Buffer.from(input, "base64"), ac.signal);
        } catch (e) {
          return fail(
            e instanceof Error && e.message === "LUME_STT_BUSY" ? 429 : 422,
            "LUME_AUDIO_UNAVAILABLE",
          );
        }
        if ((await auth()).data !== user.data)
          return fail(403, "ACTION_DENIED");
        return { text };
      },
    );
    const scope = (ctx: Ctx) =>
      [
        ctx.org.id,
        ctx.account.id,
        ctx.member.id,
        ctx.org.authorization_revision,
        ctx.org.structure_revision,
      ].join(".");
    const contexts = new ContextStore(join(dataDir, "organization-context"));
    async function resolve(
      r: FastifyRequest,
      input: {
        selection?: string | null;
        sharedMode?: boolean;
        meetingId?: string;
        proposalId?: string;
        tensionId?: string;
      },
      change?: Change,
      memoryEdit?: MemoryChange,
    ): Promise<Snapshot> {
      const response = await core.tenant(
        r,
        { mode: "read", authorize: authorized },
        async (ctx): Promise<Snapshot> => {
          const structure = core.foundationStructure()!;
          const forest = (await structure.structureForest!(ctx, {
            depth: 20,
          })) as Forest;
          const directory = await memberResourceAdapter().search!(ctx, "", 100);
          const now = Date.now();
          const cards = [...forest.roles, ...forest.circles].map((e) => ({
            id: e.id,
            name: e.name,
            kind: e.kind,
            circleId: e.kind === "CIRCLE" ? e.id : e.parentId,
            parentId: e.parentId,
            circle: forest.circles.find((x) => x.id === e.parentId)?.name || "",
            version: e.version,
            purpose: e.purpose,
            holders: forest.occupancies
              .filter(
                (o) =>
                  o.roleId === e.id &&
                  Date.parse(o.startsAt) <= now &&
                  (!o.endsAt || Date.parse(o.endsAt) > now),
              )
              .map((o) => directory.find((m) => m.id === o.memberId)?.title)
              .filter((x): x is string => !!x),
            responsibilities: (e.responsibilities || []).map(
              ({ id, text }) => ({ id, text }),
            ),
            artifacts: (e.artifacts || []).map(({ id, text }) => ({
              id,
              text,
            })),
          }));
          const selected = cards.find((c) => c.id === input.selection);
          if (input.selection && !selected) fail(404, "RESOURCE_NOT_FOUND");
          const model = (await core.governanceModel()?.state(ctx)) as {
            phase: string;
            packageId: string;
          } | null;
          const g = new Governance(ctx, r, ports);
          await core.assertModuleAvailable(ctx, "governance");
          const circles: string[] = [];
          for (const c of forest.circles)
            if (await g.participates(c.id)) circles.push(c.id);
          let meeting =
            input.meetingId &&
            model?.phase === "OPERATING" &&
            model.packageId === "targetteal.o2"
              ? await readO2MeetingContext(
                  core,
                  ctx,
                  input.meetingId,
                  input.proposalId,
                )
              : undefined;
          const focused = meeting?.proposalId ?? input.proposalId;
          let proposal;
          if (focused) {
            try {
              proposal = await visibleProposal(ctx, g, ports, focused);
            } catch (e) {
              if (
                !meeting ||
                !(e instanceof Failure) ||
                ![403, 404].includes(e.status)
              )
                throw e;
            }
          }
          if (
            !input.meetingId &&
            proposal?.meeting?.state === "CLOSED" &&
            model?.packageId === "targetteal.o2"
          ) {
            try {
              meeting = await readO2MeetingContext(
                core,
                ctx,
                proposal.meeting.meetingId,
                proposal.id,
              );
            } catch (e) {
              if (!(e instanceof Failure) || ![403, 404].includes(e.status))
                throw e;
            }
          }
          const work = await myWork(ctx, g, ports, input.tensionId);

          let meetingCircle = meeting?.circleId;
          if (input.meetingId && !meetingCircle) {
            await core.assertResourceAvailable(ctx, "meeting");
            meetingCircle = (await meetingAccess(ctx, input.meetingId)).m
              .circle_id;
          }
          const circleId =
            meetingCircle ??
            proposal?.circleId ??
            work.tension?.circleId ??
            selected?.circleId ??
            (circles.length === 1 ? circles[0] : undefined) ??
            forest.circles.find((c) => !c.parentId)?.id;
          const circle = forest.circles.find((c) => c.id === circleId);
          if (!circle) return fail(404, "RESOURCE_NOT_FOUND");
          const participant = circles.includes(circle.id);
          let policy,
            conflict = false;
          if (participant)
            try {
              policy = await g.policyResolution(circle.id);
            } catch (e) {
              if (
                !(e instanceof Failure) ||
                e.code !== "GOVERNANCE_POLICY_RECONCILIATION_REQUIRED"
              )
                throw e;
              conflict = true;
            }
          const sharedMode = input.sharedMode ?? !!input.meetingId;
          const lens = await contexts.resolve(
            {
              org: ctx.org.id,
              scope: privateScope(ctx),
              circleId: circle.id,
              circle: circle.name,
              owner: ctx.member.org_role === "OWNER",
              canManage: await canManage(ctx, "settings.manage"),
              participant,
              phase:
                model?.packageId === "targetteal.o2" ? model.phase : "NONE",
              policy,
              conflict,
            },
            change,
            sharedMode && !change,
          );
          const memory = await memoryFor(
            ctx,
            circle.id,
            sharedMode,
            memoryEdit,
          );
          return {
            memory,
            sharedMode,
            mine: forest.occupancies
              .filter(
                (o) =>
                  o.memberId === ctx.member.id &&
                  Date.parse(o.startsAt) <= now &&
                  (!o.endsAt || Date.parse(o.endsAt) > now),
              )
              .map((o) => o.roleId),
            scope: scope(ctx),
            org: ctx.org.name,
            person: ctx.account.display_name,
            access: ctx.member.org_role,
            participant: circles,
            meeting,
            proposal,
            work,
            privateId: privateScope(ctx),
            lens,
            method: lens.configuration,
            cards,
            tensions: await ownOpenTensions(ctx),
          };
        },
      );
      return response.data;
    }

    app.route({
      method: ["GET", "POST"],
      url: "/api/v1/organizations/:organizationId/lume/memory",
      bodyLimit: 6000,
      async handler(r, reply) {
        if (r.headers.authorization) return fail(403, "ACTION_DENIED");
        reply.header("Cache-Control", "private, no-store");
        const { shared, ...query } = r.query as Record<string, string>;
        const focus = contextFocus.safeParse(query);
        const edit =
          r.method === "POST" ? memoryChange.safeParse(r.body) : undefined;
        if (
          !focus.success ||
          (shared !== undefined && shared !== "1") ||
          (edit && !edit.success)
        )
          return fail(400, "INVALID_REQUEST");
        const { memory, lens } = await resolve(
          r,
          { ...focus.data, sharedMode: shared === "1" },
          undefined,
          edit?.data,
        );
        return { data: { ...memory, circle: lens!.circle } };
      },
    });
    app.route({
      method: ["GET", "POST"],
      url: "/api/v1/organizations/:organizationId/lume/context",
      bodyLimit: 6000,
      async handler(r, reply) {
        if (r.headers.authorization) return fail(403, "ACTION_DENIED");
        reply.header("Cache-Control", "private, no-store");
        const focus = contextFocus.safeParse(r.query);
        const change =
          r.method === "POST" ? contextChange.safeParse(r.body) : undefined;
        if (!focus.success || (change && !change.success))
          return fail(400, "INVALID_REQUEST");
        const { lens } = await resolve(
          r,
          { ...focus.data, sharedMode: false },
          change?.data,
        );
        return { data: lens };
      },
    });
    app.post(
      "/api/v1/organizations/:organizationId/lume/turn",
      { bodyLimit: 100000 },
      async (r, reply) => {
        const body = turnSchema.safeParse(r.body);
        if (!body.success) return fail(400, "INVALID_REQUEST");
        if (r.headers.authorization) return fail(403, "ACTION_DENIED");
        const input = body.data;
        const snapshot = () => resolve(r, input);
        const initial = await snapshot();
        const privateId = initial.privateId!;
        const session = createHash("sha256")
          .update(
            privateId + input.session + (initial.sharedMode ? "shared" : ""),
          )
          .digest("hex");
        return reservations.run(session, async () => {
          const chat = initial.sharedMode
            ? undefined
            : ((
                await core.tenant(
                  r,
                  { mode: "read", authorize: authorized },
                  async (ctx) => {
                    if (scope(ctx) !== initial.scope)
                      return fail(409, "STATE_CONFLICT");
                    return (
                      await readable(ctx, input.session, initial.cards)
                    )[0];
                  },
                )
              ).data as
                Awaited<ReturnType<typeof readable>>[number] | undefined);
          const version = chat?.version ?? 0;
          if (version !== (input.chatVersion ?? 0))
            return fail(409, "STATE_CONFLICT");
          const focusVersion =
            initial.proposal?.revision ?? initial.meeting?.revision;
          const proposalId =
            initial.proposal?.id ?? initial.meeting?.proposalId;
          input.history = (chat?.messages ?? [])
            .filter(
              (m) =>
                !proposalId ||
                !m.links?.some(
                  (l) => l.kind === "meeting" || l.kind === "proposal",
                ) ||
                (m.proposalId === proposalId &&
                  m.revision === focusVersion &&
                  m.stage === initial.meeting?.stage),
            )
            .filter(
              (m) => !m.hidden && m.contextRevision === initial.lens?.revision,
            )
            .slice(-8)
            .flatMap((m) => [
              { role: "user" as const, content: m.question },
              {
                role: "assistant" as const,
                content: (
                  m.answer +
                  " " +
                  JSON.stringify({
                    registro: m.record,
                    previa: m.draft ?? m.tensionDraft,
                  })
                ).slice(0, 4600),
              },
            ]);
          const read = async () => {
            const next = await snapshot();
            if (
              next.scope !== initial.scope ||
              next.memory?.revision !== initial.memory?.revision ||
              next.lens?.revision !== initial.lens?.revision ||
              next.proposal?.version !== initial.proposal?.version ||
              JSON.stringify(next.meeting) !==
                JSON.stringify(initial.meeting) ||
              next.work?.tension?.state !== initial.work?.tension?.state
            )
              throw Error("stale");
            return next;
          };
          const ac = new AbortController();
          const signal = AbortSignal.any([
            ac.signal,
            AbortSignal.timeout(65000),
          ]);
          reply.raw.once("close", () => ac.abort());
          async function* stream() {
            try {
              const requested = initial.sharedMode
                ? undefined
                : requestedReview(
                    input.question,
                    initial.meeting?.role === "OBSERVER"
                      ? undefined
                      : initial.meeting?.stage,
                    initial.proposal?.canAmend,
                  );
              async function* generate(force?: ReviewTool) {
                const turn = startTurn(
                  apiKey,
                  session,
                  input,
                  initial,
                  read,
                  signal,
                  force,
                  options,
                );
                const response = await turn.stream;
                let raw = "",
                  previous = "";
                for await (const part of response.fullStream) {
                  if (signal.aborted) throw Error("cancelled");
                  if (part.type === "error") throw Error("model error");
                  if (part.type === "text-delta") raw += part.payload.text;
                  if (part.type === "tool-call") {
                    const progress =
                      new Map([
                        ["consultar", "Consultando fichas…"],
                        ["acompanhar", "Conferindo registros e versões…"],
                        ["minhasTensoes", "Conferindo suas tensões…"],
                        ["navegar", "Conferindo o destino…"],
                      ]).get(part.payload.toolName) ?? "Conferindo a prévia…";
                    if (progress !== previous) {
                      previous = progress;
                      yield JSON.stringify({ progress }) + "\n";
                    }
                  }
                }
                return { raw, ...turn.result() };
              }
              let response = yield* generate();
              if (
                requested &&
                !(requested === "prepararEmenda"
                  ? response.draft && "proposalId" in response.draft
                  : response.contributionDraft) &&
                !signal.aborted &&
                !response.raw.trim().endsWith("?")
              ) {
                await read();
                response = yield* generate(requested);
              }
              await read();
              if (signal.aborted) throw Error("cancelled");
              const { raw, action, ...result } = response;
              const answer = result.contributionDraft
                ? "Confira seu relato antes de levá-lo ao painel da reunião."
                : result.draft && "proposalId" in result.draft
                  ? "Compare a emenda com a versão em discussão. A proposta só muda quando você salva a nova revisão."
                  : result.draft
                    ? "Confira a mudança sugerida. Você pode ajustar o texto antes de salvar o rascunho."
                    : result.tensionDraft
                      ? "O relato está na prévia privada. Confira o texto e o círculo antes de registrar a tensão."
                      : (safeAnswer(raw) ??
                        (requested
                          ? "Não consegui preparar a prévia. Confira a etapa e o item em discussão. Nada foi registrado."
                          : "Não consegui confirmar essa resposta. Pode reformular o pedido?"));
              const saved = {
                proposalId,
                contextRevision: initial.lens?.revision,
                memoryCircle: initial.memory!.circleId,
                memoryRefs: dependencies(initial.memory!),
                meetingId: initial.meeting?.meetingId,
                tensionId: initial.work?.tension?.id,
                revision: focusVersion,
                stage: initial.meeting?.stage,
                ...result,
                answer,
                question: input.question,
                selection: input.selection,
                context:
                  initial.meeting?.summary ??
                  initial.proposal?.title ??
                  initial.work?.tension?.title ??
                  initial.cards.find((c) => c.id === input.selection)?.name ??
                  input.page,
                done: true as const,
                at: new Date().toISOString(),
                chatVersion: initial.sharedMode ? 0 : version + 1,
              };
              if (!initial.sharedMode)
                await history.append(privateId, input.session, version, saved);
              yield JSON.stringify({ text: answer }) + "\n";
              yield JSON.stringify({
                done: true,
                ...result,
                action,
                memoryRevision: initial.sharedMode
                  ? initial.memory?.revision
                  : undefined,
                chatVersion: initial.sharedMode ? 0 : version + 1,
              }) + "\n";
            } catch (error) {
              yield JSON.stringify({
                error:
                  error instanceof Error &&
                  ["stale", "STALE_CHAT"].includes(error.message)
                    ? "O registro mudou durante a conversa. Reabra o histórico e confira a versão vigente."
                    : signal.aborted
                      ? "Interrompi a resposta."
                      : "Não consegui confirmar a resposta. Confira sua sessão e tente novamente.",
              }) + "\n";
            }
          }
          if (reply.raw.destroyed) return;
          await reply
            .type("application/x-ndjson; charset=utf-8")
            .header("X-Accel-Buffering", "no")
            .send(Readable.from(stream()));
        });
      },
    );
  };
}

/** Public capability probe for the Lume plugin. Never exposes credentials. */
export function lumeStatusModule(enabled: boolean): OrgMapModule {
  return async (app) => {
    app.get("/api/v1/lume/status", async () => ({
      enabled,
      voice: enabled ? voiceAvailable() : false,
    }));
  };
}
