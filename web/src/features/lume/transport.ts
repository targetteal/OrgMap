import type { FeatureContext } from "../../feature-contract";
import type { LumeProposalInput } from "../governance/lume-preview";
export type Source = { id: string; name: string; version: number };
export type Link = {
  kind: "tension" | "proposal" | "meeting";
  id: string;
  title: string;
  version?: number;
};
export type ChatHeader = {
  id: string;
  title: string;
  updated: string;
  version: number;
};
export type Book = {
  items: ChatHeader[];
  current: { id: string; version: number; messages: Message[] } | null;
};
export type Result = {
  hidden?: boolean;
  memoryRevision?: string;
  progress?: string;
  contributionDraft?: import("../meetings/o2-panel").MeetingText;
  links?: Link[];
  record?: Link;
  chatVersion?: number;
  tensionDraft?: { circleId: string; title: string; description: string };
  text?: string;
  sources?: Source[];
  draft?: LumeProposalInput & {
    episode: string;
    version: number;
    proposalId?: string;
    revision?: number;
  };
  action?: {
    kind: "open" | "map" | "point" | Link["kind"];
    id: string;
    index: number;
  };
  error?: string;
  done?: boolean;
};
export type Message = Result & {
  question: string;
  answer: string;
  context: string;
};
function headers(c: FeatureContext) {
  return {
    "Content-Type": "application/json",
    "X-CSRF-Token": c.session.csrfToken,
    "Idempotency-Key": crypto.randomUUID(),
  };
}
const path = (c: FeatureContext) =>
  "/api/v1/organizations/" + c.organizationId + "/lume/";
export async function book(c: FeatureContext, session?: string): Promise<Book> {
  const route = new URL(c.path, "http://local");
  const focus =
    route.pathname.match(
      /^\/(?:meetings|structure\/proposals)\/([a-f0-9-]{36})\/?$/i,
    )?.[1] ??
    (route.pathname === "/structure/tensions"
      ? route.searchParams.get("tensionId")
      : null);
  const res = await fetch(
    path(c) +
      "history" +
      (session
        ? "?session=" + encodeURIComponent(session)
        : focus
          ? "?focus=" + encodeURIComponent(focus)
          : ""),
    { cache: "no-store" },
  );
  if (!res.ok) throw Error("Histórico indisponível.");
  return (await res.json()).data;
}
export async function updateBook(
  c: FeatureContext,
  action: "forget" | "record",
  data: object,
) {
  const res = await fetch(path(c) + action, {
    method: "POST",
    headers: headers(c),
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw Error("Não consegui atualizar o histórico. Confira a versão salva.");
  return (await res.json()).data;
}
export function linkPath(link: Link) {
  if (!/^[0-9a-f-]{36}$/i.test(link.id)) return;
  switch (link.kind) {
    case "meeting":
      return "/meetings/" + link.id;
    case "tension":
      return "/structure/tensions?tensionId=" + link.id;
    case "proposal":
      return "/structure/proposals/" + link.id;
  }
}
export async function turn(
  c: FeatureContext,
  session: string,
  question: string,
  control: boolean,
  chatVersion: number,
  signal: AbortSignal,
  receive: (event: Result) => void,
  sharedMode = false,
) {
  const page = c.path.includes("proposals")
    ? "propostas"
    : c.path.includes("tensions")
      ? "tensões"
      : c.path.includes("meetings")
        ? "reuniões"
        : c.path.includes("projects")
          ? "projetos"
          : /^\/(structure|roles|circles)/.test(c.path)
            ? "estrutura"
            : "outra";
  const uuid = /^[0-9a-f-]{36}$/i;
  const route = new URL(c.path, "http://local");
  const id = route.pathname.split("/").at(-1) ?? "";
  const tid = route.searchParams.get("tensionId") ?? "";
  const meetingId = page === "reuniões" && uuid.test(id) ? id : undefined;
  const proposalId = page === "propostas" && uuid.test(id) ? id : undefined;
  const tensionId = page === "tensões" && uuid.test(tid) ? tid : undefined;
  const res = await fetch(path(c) + "turn", {
    method: "POST",
    headers: headers(c),
    signal,
    body: JSON.stringify({
      page,
      sharedMode,
      session,
      selection: c.selectedEntity?.entityId ?? null,
      control,
      question,
      history: [],
      chatVersion,
      meetingId,
      proposalId,
      tensionId,
    }),
  });
  if (!res.ok || !res.body)
    throw Error(
      res.status === 409
        ? "A conversa mudou em outra aba. Reabra o histórico para continuar."
        : res.status === 404
          ? "Esta fonte não está disponível para você. Volte ao mapa para continuar."
          : res.status === 403
            ? "Sem acesso à Lume neste espaço."
            : "Não consegui consultar a Lume. Confira a sessão.",
    );
  let buffer = "",
    done = false;
  for await (const chunk of res.body.pipeThrough(
    new TextDecoderStream(),
  ) as unknown as AsyncIterable<string>) {
    buffer += chunk;
    const parts = buffer.split("\n");
    buffer = parts.pop()!;
    for (const line of parts) {
      if (!line) continue;
      const event: Result = JSON.parse(line);
      if (event.error) throw Error(event.error);
      if (signal.aborted) return;
      receive(event);
      if (event.done) done = true;
    }
  }
  if (!done && !signal.aborted) throw Error("A resposta foi interrompida.");
}
export async function transcribe(
  c: FeatureContext,
  blob: Blob,
  signal: AbortSignal,
) {
  const data = await new Promise<string>((ok, bad) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result).split(",")[1]);
    reader.onerror = bad;
    reader.readAsDataURL(blob);
  });
  const response = await fetch(path(c) + "voice", {
    method: "POST",
    headers: headers(c),
    signal,
    body: JSON.stringify({ audio: data }),
  });
  if (!response.ok)
    throw Error("Não consegui transcrever. Tente uma fala mais curta.");
  return (await response.json()).text as string;
}

export type Declaration =
  "unknown" | "hierarchy" | "o2" | "holacracy" | "sociocracy" | "hybrid";
export type OrganizationContext = {
  circleId: string;
  circle: string;
  declared: Declaration;
  agreement: string;
  practice: string;
  configuration: string;
  access: string;
  participant: boolean;
  canManage: boolean;
  revision: string;
  guide: string;
};
export type ContextUpdate = Pick<OrganizationContext, "circleId" | "revision"> &
  (
    | Pick<OrganizationContext, "declared" | "agreement">
    | Pick<OrganizationContext, "practice">
  );

export function contextPath(c: FeatureContext) {
  const route = new URL(c.path, "http://local");
  const match = route.pathname.match(
    /^\/(meetings|structure\/proposals)\/([a-f0-9-]{36})\/?$/i,
  );
  const tension =
    route.pathname === "/structure/tensions"
      ? route.searchParams.get("tensionId")
      : null;
  const query = new URLSearchParams();
  if (match)
    query.set(match[1] === "meetings" ? "meetingId" : "proposalId", match[2]);
  else if (tension) query.set("tensionId", tension);
  else if (c.selectedEntity?.entityId)
    query.set("selection", c.selectedEntity.entityId);
  return path(c) + "context" + (query.size ? "?" + query.toString() : "");
}

export async function organizationContext(
  c: FeatureContext,
  signal: AbortSignal,
  update?: ContextUpdate,
): Promise<OrganizationContext> {
  const res = await fetch(contextPath(c), {
    cache: "no-store",
    signal,
    ...(update
      ? { method: "POST", headers: headers(c), body: JSON.stringify(update) }
      : {}),
  });
  if (!res.ok)
    throw new Error(
      res.status === 409
        ? "O contexto mudou. Copie o texto que deseja manter antes de recarregar."
        : res.status === 403 || res.status === 404
          ? "Contexto indisponível para este acesso."
          : update
            ? "Não consegui confirmar a alteração. Confira o contexto."
            : "Não consegui consultar o contexto.",
    );
  return (await res.json()).data;
}
