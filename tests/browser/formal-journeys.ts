import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import PDFDocument from "pdfkit";
import { fromPlainText } from "../../packages/content/index.js";
import {
  createPlatformWorker,
  closePlatformWorker,
} from "../../server/integration/index.js";

const origin = process.env.ORGMAP_BROWSER_ORIGIN ?? "http://127.0.0.1:5369";
const connectionString = process.env.MIGRATION_DATABASE_URL;
const local = (raw: string) =>
  ["127.0.0.1", "localhost"].includes(new URL(raw).hostname);
assert(
  connectionString && local(connectionString) && local(origin),
  "Use um banco de QA e uma URL de teste locais.",
);
const executablePath = process.env.ORGMAP_BROWSER_CHROMIUM;
const modulePath = process.env.ORGMAP_BROWSER_PLAYWRIGHT;
assert(
  modulePath,
  "Informe o caminho do módulo Playwright pela variável ORGMAP_BROWSER_PLAYWRIGHT.",
);
const actionTimeoutMs = Number(
  process.env.ORGMAP_BROWSER_ACTION_TIMEOUT_MS ?? 5500,
);
assert(
  Number.isFinite(actionTimeoutMs) && actionTimeoutMs > 0,
  "Tempo de espera do navegador inválido.",
);
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const output = resolve(
  process.env.ORGMAP_BROWSER_OUTPUT ?? ".orgmap/qa/formal-journeys/evidence",
);
await mkdir(output, { recursive: true });
const journeySteps: { id: string; title: string; steps: string[] }[] =
  JSON.parse(await readFile(new URL("./formal-journey-steps.json", import.meta.url), "utf8"));
const journeys = new Map(journeySteps.map(({ id, title, steps }) =>
  [id, { name: title, steps }] as const,
));
assert.equal(journeys.size, 13);
const browser = await chromium.launch({ headless: true, executablePath });
const admin = new pg.Pool({ connectionString });
const worker = await createPlatformWorker({
  blobsDirectory: resolve(output, "../blobs"),
});
const secret = "only-synthetic-formal-journeys-1259!";
const evidence: {
  journey: string;
  step: number;
  task: string;
  image: string;
  observed: string;
}[] = [];
const failures: { journey: string; error: string; image?: string }[] = [];
const filter = new Set(process.argv.slice(2));
for (const id of filter)
  assert(journeys.has(id), "Jornada desconhecida: " + id);

async function actor(displayName: string) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1440, height: 1120 },
    timezoneId: "America/Sao_Paulo",
    locale: "pt-BR",
  });
  const email = randomUUID() + "@example.test";
  const signUp = await context.request.post("/api/v1/auth/register", {
    headers: { origin },
    data: { email, displayName, password: secret },
  });
  assert.equal(signUp.status(), 201, await signUp.text());
  const registered = (await signUp.json()).data;
  async function api(
    method: string,
    path: string,
    data?: unknown,
    version?: number | string,
  ) {
    const result = await context.request.fetch("/api/v1" + path, {
      method,
      headers: {
        origin,
        "x-csrf-token": registered.csrfToken,
        "idempotency-key": randomUUID(),
        ...(version === undefined ? {} : { "if-match": '"' + version + '"' }),
      },
      ...(data === undefined ? {} : { data }),
    });
    assert(
      result.ok(),
      method + " " + path + " " + result.status() + " " + (await result.text()),
    );
    return (await result.json()).data;
  }
  const page = await context.newPage();
  page.setDefaultTimeout(actionTimeoutMs);
  let firstVisit = true;
  async function go(path: string) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const welcome = page.getByRole("button", {
      name: "Continuar",
      exact: true,
    });
    const shell = page.getByRole("link", { name: "Ir para o conteúdo" });
    if (firstVisit) {
      firstVisit = false;
      await welcome
        .waitFor({ state: "visible", timeout: 4500 })
        .catch(() => {});
    }
    if (await welcome.isVisible()) await welcome.click();
    await shell.waitFor({ state: "visible" });
  }
  return { displayName, email, context, page, api, go };
}

const owner = await actor("Lia Moreira");
const people: Awaited<ReturnType<typeof actor>>[] = [];
for (const name of ["Rui Castro", "Nina Barros", "Bia Dias", "Leo Lima"])
  people.push(await actor(name));
const org = await owner.api("POST", "/organizations", {
  name: "Instituto Horizonte · homologação",
});
const base = "/organizations/" + org.organization.id;
const id = org.membership.id;
const root = org.rootCircle.id;
const api = (
  method: string,
  path: string,
  data?: unknown,
  version?: number | string,
) => owner.api(method, base + path, data, version);
const get = (path: string) => api("GET", path);
const post = (path: string, data: unknown, revision?: number | string) =>
  api("POST", path, data, revision);
const rev = async () => (await get("/organogram")).revision;
async function modules(values: Record<string, boolean>) {
  const conf = await get("/administration/settings");
  await api(
    "PUT",
    "/administration/settings",
    {
      settings: {
        ...conf.settings,
        modules: { ...conf.settings.modules, ...values },
      },
    },
    conf.version,
  );
}
async function grantPeople() {
  return Promise.all(
    people.map(async (person) => {
      const memberId = randomUUID();
      await admin.query(
        "INSERT INTO members(organization_id,id,account_id,org_role) SELECT $1,$2,id,'MEMBER' FROM accounts WHERE email=$3",
        [org.organization.id, memberId, person.email],
      );
      return { ...person, memberId };
    }),
  );
}
await modules({
  organogram: true,
  positions: true,
  goals: true,
  meetings: true,
  governance: true,
});
await post("/collaboration/settings", { enabled: ["pages"] });
const participants = await grantPeople();
const executive = await post("/organogram/levels", {
  name: "Presidência",
  depth: 0,
});
const level = await post("/organogram/levels", { name: "Diretoria", depth: 1 });
const office = await post("/organogram/levels", { name: "Gerência", depth: 2 });
const presidency = await post("/organogram/units", {
  name: "Instituto Horizonte",
  levelId: executive.id,
});
const operations = await post("/organogram/units", {
  name: "Operações",
  levelId: level.id,
  parentId: presidency.id,
});
const service = await post("/organogram/units", {
  name: "Atendimento",
  levelId: office.id,
  parentId: operations.id,
});
const support = await post("/organogram/units", {
  name: "Suporte",
  levelId: office.id,
  parentId: operations.id,
});
const definition = {
  purpose: fromPlainText("Organizar solicitações com agilidade."),
  requirements: fromPlainText("Conhecer o fluxo de atendimento."),
  responsibilities: [{ id: randomUUID(), text: "Acompanhar solicitações" }],
};
const field = await post("/positions/fields", {
  label: "Jornada semanal",
  type: "TEXT",
  required: true,
});
const profile = await post("/positions/profiles", {
  title: "Analista de operações",
  family: "Atendimento",
  grade: "G2",
  definition,
  fields: { [field.id]: "36" },
  salary: { minimum: 4300, maximum: 6500, currency: "BRL" },
});
const chief = await post("/organogram/positions", {
  label: "Gerente de atendimento",
  unitId: service.id,
  head: true,
});
const seat = await post("/organogram/positions", {
  label: "Analista de atendimento",
  unitId: service.id,
  profileId: profile.id,
  reportsTo: chief.id,
});
await post("/organogram/positions", {
  label: "Analista de triagem",
  unitId: service.id,
  profileId: profile.id,
  reportsTo: chief.id,
});
const free = await post("/organogram/positions", {
  label: "Analista de suporte",
  unitId: support.id,
  reportsTo: chief.id,
});
await post(
  "/organogram/positions/" + chief.id + "/occupancy",
  { memberId: participants[0].memberId },
  await rev(),
);
await post(
  "/organogram/positions/" + seat.id + "/occupancy",
  { memberId: id },
  await rev(),
);
for (const [index, member] of participants.entries()) {
  const position = await post("/organogram/positions", {
    label: "Apoio " + (index + 1),
    unitId: support.id,
    profileId: profile.id,
  });
  await post(
    "/organogram/positions/" + position.id + "/occupancy",
    { memberId: member.memberId },
    await rev(),
  );
}
const role = (
  await post("/roles", {
    mode: "DIRECT",
    name: "Acolher solicitações",
    circleId: root,
  })
).role;
await post("/roles/" + role.id + "/occupancies", {
  memberId: id,
  kind: "DIRECT",
  scope: "Atendimento",
});
const year = new Date().getFullYear();
const period = await post("/goal-periods", {
  title: "Período de homologação",
  startsOn: year + "-01-01",
  endsOn: year + "-12-31",
});
const defaults = { ownerType: "MEMBER", ownerId: id, periodIds: [period.id] };
const okr = await post("/goals", {
  ...defaults,
  title: "Melhorar a experiência de atendimento",
});
const metric = await post("/goals", {
  ...defaults,
  title: "Reduzir tempo de resposta",
  formalUnitId: service.id,
  goalKind: "METRIC",
  measure: {
    indicator: "Tempo de resposta",
    unit: "horas",
    initialValue: "10",
    targetValue: "4",
  },
  parentId: okr.id,
});
// The visual fixtures make hierarchy, vacancy, profile completeness and goal
// health observable across several rows and columns, while the journey records
// above keep stable names for the operational assertions.
await post("/organogram/units", {
  name: "Compliance",
  levelId: office.id,
  parentId: presidency.id,
  staff: true,
  abbreviation: "CMP",
});
const divisions = [
  [
    "Comercial",
    "Vendas",
    "Executivo de contas",
    "P2",
    "Crescer a receita recorrente",
  ],
  [
    "Cuidado",
    "Rede credenciada",
    "Especialista de rede",
    "P3",
    "Ampliar a cobertura assistencial",
  ],
  [
    "Pessoas e Tecnologia",
    "Tecnologia",
    "Analista de sistemas",
    "P1",
    "Aumentar a disponibilidade dos sistemas",
  ],
] as const;
for (const [
  index,
  [division, team, title, grade, objective],
] of divisions.entries()) {
  const directorate = await post("/organogram/units", {
    name: division,
    levelId: level.id,
    parentId: presidency.id,
  });
  const department = await post("/organogram/units", {
    name: team,
    levelId: office.id,
    parentId: directorate.id,
    abbreviation: team.slice(0, 3).toUpperCase(),
  });
  const job = await post("/positions/profiles", {
    title,
    family: division,
    grade,
    definition,
  });
  const leader = await post("/organogram/positions", {
    label: "Titular de " + team,
    unitId: department.id,
    head: true,
  });
  await post(
    "/organogram/positions/" + leader.id + "/occupancy",
    { memberId: participants[index + 1].memberId },
    await rev(),
  );
  for (let slot = 0; slot <= index; slot += 1) {
    await post("/organogram/positions", {
      label: title,
      unitId: department.id,
      profileId: job.id,
      reportsTo: leader.id,
    });
  }
  const pillar = await post("/goals", {
    ...defaults,
    title: objective,
    category: "COMPANY",
    health: ["ON_TRACK", "AT_RISK", "BLOCKED"][index],
  });
  await post(
    "/goals/" + pillar.id + "/progress",
    { value: ["72", "44", "61"][index] },
    pillar.version,
  );
  const branch = await post("/goals", {
    ...defaults,
    title: "Acordar o plano com " + team,
    formalUnitId: department.id,
    parentId: pillar.id,
    category: "TEAM",
  });
  await post(
    "/goals/" + branch.id + "/progress",
    { value: ["80", "36", "57"][index] },
    branch.version,
  );
}
const { page, go } = owner;
const main = () => page.locator("main");
const button = (label: string | RegExp) =>
  main()
    .getByRole("button", { name: label, exact: typeof label === "string" })
    .first();
const text = (label: string | RegExp) =>
  main()
    .getByText(label, { exact: typeof label === "string" })
    .first();
const heading = (label: string | RegExp) =>
  main()
    .getByRole("heading", { name: label, exact: typeof label === "string" })
    .first();
const label = (name: string | RegExp) =>
  main()
    .getByLabel(name, { exact: typeof name === "string" })
    .first();
const visible = (target: any) => target.waitFor({ state: "visible" });
const fill = (name: string | RegExp, value: string) => label(name).fill(value);
const pick = (name: string | RegExp, item: string) =>
  label(name).selectOption(item);
const click = (value: string | RegExp) => button(value).click();
const expand = async (name: string) => {
  const summary = main().locator("summary").filter({ hasText: name }).first();
  if (
    !(await summary.evaluate(
      (node: HTMLElement) => (node.parentElement as HTMLDetailsElement).open,
    ))
  )
    await summary.click();
};
const waitFor = async (test: () => Promise<boolean>, message: string) => {
  const deadline = Date.now() + actionTimeoutMs;
  do {
    if (await test()) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  } while (Date.now() < deadline);
  throw Error(message);
};
let current = "";
async function shot(
  step: number,
  target: any,
  observed: string,
  activePage = page,
  suffix = "",
) {
  await visible(target);
  try {
    if (suffix.startsWith("-previa")) {
      await target.evaluate((node: Element) => node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
    } else if (suffix !== "-mobile") await target.scrollIntoViewIfNeeded();
  } catch (error) {
    if (!String(error).includes("not attached")) throw error;
    await visible(target);
    if (suffix !== "-mobile") await target.scrollIntoViewIfNeeded();
  }
  const folder = resolve(output, current);
  await mkdir(folder, { recursive: true });
  const image = current + "/" + String(step).padStart(2, "0") + suffix + ".png";
  await activePage.screenshot({
    path: resolve(output, image),
    animations: "disabled",
  });
  const task = journeys.get(current)?.steps[step - 1];
  assert(task, current + " passo " + step + " não localizado no mapa original");
  evidence.push({ journey: current, step, task, image, observed });
}
async function run(name: string, fn: () => Promise<void>) {
  if (filter.size && !filter.has(name)) return;
  current = name;
  try {
    await fn();
    console.log(name + " OK");
  } catch (error) {
    const image = name + "/falha.png";
    await mkdir(resolve(output, name), { recursive: true });
    await page
      .screenshot({ path: resolve(output, image), timeout: 2500 })
      .catch(() => {});
    await writeFile(
      resolve(output, name, "falha.txt"),
      await page
        .locator("body")
        .innerText()
        .catch(() => ""),
    );
    failures.push({ journey: name, error: String(error), image });
    console.error(name, error);
  }
}

async function levelsPanel() {
  await go("/organograma");
  await click("Mais opções do organograma");
  await click("Configurar níveis, unidades e posições");
}
async function check(name: string, checked = true) {
  await label(name).setChecked(checked);
}
const areas = "/organograma?view=peers";
const personal = "/organograma?view=me";
const comparison = "/organograma?view=history";
const cargos = "/cargos/" + profile.id;
const importPath = "/organograma?view=import";

await run("J01", async () => {
  await go("/plugins");
  const disable = main().getByRole("button", { name: "Desativar Organograma", exact: true });
  const enable = main().getByRole("button", { name: "Ativar Organograma", exact: true });
  await disable.click();
  await page.getByRole("dialog", { name: "Desativar Organograma?" }).getByRole("button", { name: "Desativar", exact: true }).click();
  await visible(enable);
  await enable.click();
  await shot(
    1,
    disable,
    "A pessoa proprietária desativou e reativou Organograma em Módulos e integrações.",
  );
  await levelsPanel();
  await click("Novo nível");
  await fill("Nome do nível", "Nível temporário");
  const levelPreview = main().getByRole("group", { name: "Níveis do organograma" });
  await visible(levelPreview.getByText("Nível temporário · Rascunho", { exact: true }));
  await shot(2, levelPreview, "O nível em rascunho aparece na hierarquia antes de salvar.", page, "-previa-niveis");
  await click("Criar nível");
  await visible(levelPreview.getByRole("button", { name: "Nível temporário", exact: true, pressed: true }));
  await visible(button("Subir Nível temporário"));
  await click("Subir Nível temporário");
  await visible(text("Ordem dos níveis atualizada."));
  await click("Gerência");
  await click("Revisar remoção de Gerência");
  await shot(
    2,
    text("Mova as unidades que usam este nível antes de removê-lo."),
    "O nível novo foi ordenado e a revisão de remoção lista unidades afetadas.",
  );
  await go("/goals/settings");
  await check("Desdobrar objetivos");
  await check("Vincular a unidades formais");
  await check("Criar padrões de meta por cargo");
  const modesPreview = main().getByRole("region", { name: "Disponível depois de salvar" });
  await visible(modesPreview.getByText(/Reaproveitar uma meta/));
  await shot(3, modesPreview, "A prévia indica quais ações cada opção habilita.", page, "-previa-configuracao");
  await click("Salvar configuração");
  await waitFor(
    async () => (await get("/goals/configuration")).patterns === true,
    "O modo por cargo não foi salvo",
  );
  await shot(
    3,
    heading("Formas de vincular objetivos"),
    "Desdobramento, vínculo formal e padrões por cargo foram salvos.",
  );
  await click("Adicionar período");
  const periodEditor = page.getByRole("dialog", { name: "Adicionar período" });
  await periodEditor.getByLabel("Título", { exact: true }).fill("Fevereiro de homologação");
  await periodEditor.getByLabel("Início", { exact: true }).fill("2028-01-31");
  const periodPreview = periodEditor.getByRole("region", { name: "Prévia do período" });
  await visible(periodPreview.locator('time[datetime="2028-02-28"]'));
  await shot(3, periodPreview, "O período mostra o fim calculado pela mesma regra que grava o intervalo.", page, "-previa-periodo");
  await periodEditor.getByRole("button", { name: "Salvar", exact: true }).click();
  await waitFor(
    async () => (await get("/goal-periods")).items.some((period: any) => period.title === "Fevereiro de homologação" && period.endsOn === "2028-02-28"),
    "A data final persistida divergiu da prévia.",
  );
  await go("/administration/grants");
  const add = main()
    .getByRole("button", { name: /adicionar|conceder|nova permissão|delegar/i })
    .first();
  await add.click();
  const selectMember = page.locator("select").filter({
    has: page.locator('option[value="' + participants[0].memberId + '"]'),
  });
  const selectGrant = page
    .locator("select")
    .filter({ has: page.locator('option[value="organogram.manage"]') });
  await selectMember.selectOption(participants[0].memberId);
  await selectGrant.selectOption("organogram.manage");
  await page
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await waitFor(
    async () =>
      (await participants[0].api("GET", base + "/organogram")).capabilities
        .manage,
    "Grant não entrou na sessão do membro.",
  );
  await shot(
    4,
    text(/organogram.manage|Manter o organograma/),
    "O grant de manutenção foi concedido e reconhecido na sessão do membro.",
  );
  const member = participants[1];
  await member.go("/organograma");
  await shot(
    5,
    member.page.getByRole("heading", { name: "Unidades", exact: true }),
    "Um membro sem grant de manutenção abriu o recorte organizacional.",
    member.page,
  );
});

await run("J02", async () => {
  await go(importPath);
  const csv = Buffer.from(
    "Camada;Time;Papel formal;Identificador\nGerência;Atendimento;Atendimento Especial;E1\nGerência;Atendimento;Atendimento Especial;E1\n",
  );
  await main().locator("input[type=file]").first().setInputFiles({
    name: "recorte-externo.csv",
    mimeType: "text/csv",
    buffer: csv,
  });
  await click("Mapear colunas do CSV");
  await pick("Nível · obrigatório", "0");
  await pick("Unidade · obrigatório", "1");
  await pick("Posição · obrigatório", "2");
  await pick("Chave · obrigatório", "3");
  await shot(
    1,
    main().locator("summary").filter({ hasText: "Mapeamento das colunas" }),
    "As colunas com nomes externos foram associadas às entidades do Organograma.",
  );
  const chunks: Buffer[] = [];
  const doc = new PDFDocument();
  doc.on("data", (part) => chunks.push(part));
  doc
    .text("Nível: Gerência")
    .text("Unidade: Atendimento")
    .text("Posição: Atendimento Especial")
    .text("Chave: E1")
    .end();
  await new Promise<void>((resolve) => doc.on("end", resolve));
  await main()
    .locator("input[type=file]")
    .nth(1)
    .setInputFiles({
      name: "manual.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.concat(chunks),
    });
  await visible(text("1 posição sugerida para conferir."));
  await click("Gerar rascunho");
  await visible(heading("Prévia da importação"));
  await shot(1, heading("Prévia da importação"), "A conciliação indica quando revisar as linhas e atualizar a prévia.", page, "-previa-importacao");
  await expand("Documentos de origem");
  await expand("Página 1");
  await shot(
    2,
    text(/Posição: Atendimento Especial/),
    "A prévia mantém a evidência e sua página de origem.",
  );
  await click(/Remover 1 linhas idênticas/);
  await fill("Unidade da linha 1", "Atendimento legado");
  await shot(
    3,
    button("Desfazer edições da prévia"),
    "A deduplicação e a correção deixam rastro visível e podem ser desfeitas antes da publicação.",
  );
  await check("Lembrar correções de nível e unidade para esse nome de arquivo");
  await click("Atualizar prévia");
  await waitFor(
    async () => await button("Enviar para publicação").isEnabled(),
    "Rascunho revisto não ficou pronto",
  );
  await shot(
    4,
    label("Lembrar correções de nível e unidade para esse nome de arquivo"),
    "A revisão foi salva com a opção de preservar as correções da fonte.",
  );
  await click("Enviar para publicação");
  await visible(heading("Publicação da estrutura"));
  await shot(
    5,
    heading("Publicação da estrutura"),
    "A publicação passou pela prévia da Plataforma e entrou na fila.",
  );
  const { rows } = await admin.query("SELECT managed FROM organization_runtime_mode WHERE singleton");
  if (!rows[0]?.managed) assert.equal(await worker.runJob(org.organization.id, id), true);
  await waitFor(
    async () => (await get("/organogram")).positions.some((p: any) => p.label === "Atendimento Especial"),
    "O worker não aplicou a estrutura da fila de publicação.",
  );
  await click(/Atualizar andamento|Consultar andamento/i);
  await shot(
    6,
    button("Abrir estrutura publicada"),
    "O worker concluiu a publicação e a interface ofereceu abrir o mapa atualizado.",
  );
  assert(
    (await get("/organogram")).positions.some(
      (p: any) => p.label === "Atendimento Especial",
    ),
  );
});

await run("J03", async () => {
  await go("/cargos");
  const matrix = main().getByRole("table", {
    name: "Matriz família por grade",
  });
  await visible(matrix.getByRole("rowheader", { name: /Comercial/ }));
  await visible(
    matrix.getByRole("img", { name: "Ficha completa", exact: true }).first(),
  );
  await visible(
    matrix.getByRole("img", { name: /campos obrigatórios pendentes/ }).first(),
  );
  await shot(
    1,
    matrix,
    "A matriz compara famílias e grades e mostra ocupação, vagas e completude.",
  );
  await click("Filtrar catálogo");
  const filtersDialog = main().getByRole("dialog", {
    name: "Filtros do catálogo",
  });
  await pick("Família", "Atendimento");
  await pick("Filtrar por grade", "G2");
  await shot(
    1,
    filtersDialog,
    "Os filtros ativos ficam junto à busca e preservam o recorte da matriz.",
    page,
    "-filtros",
  );
  await page.keyboard.press("Escape");
  await filtersDialog.waitFor({ state: "hidden" });
  await visible(matrix.getByRole("button", { name: /Analista de operações/ }));
  await click("Filtrar catálogo");
  await filtersDialog
    .getByRole("button", { name: "Limpar filtros", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await visible(matrix.getByRole("rowheader", { name: /Comercial/ }));
  await click("Ferramentas do catálogo");
  const toolsDialog = main().getByRole("dialog", {
    name: "Ferramentas do catálogo",
  });
  await shot(
    2,
    toolsDialog,
    "Propriedades e integração com a Base ficam juntas nas ferramentas do catálogo.",
    page,
    "-ferramentas",
  );
  await toolsDialog
    .getByRole("button", { name: "Propriedades da ficha", exact: true })
    .click();
  await shot(
    2,
    heading("Propriedades da ficha"),
    "O painel de configuração abre em contexto antes da matriz.",
    page,
    "-propriedades-painel",
  );
  const properties = main().getByRole("region", {
    name: "Propriedades da ficha",
  });
  const fieldDraft = properties.locator('input[name="label"]');
  await fieldDraft.fill("Rascunho de propriedade");
  await click("Fechar painel do catálogo");
  await click("Ferramentas do catálogo");
  await toolsDialog
    .getByRole("button", { name: "Propriedades da ficha", exact: true })
    .click();
  assert.equal(await fieldDraft.inputValue(), "Rascunho de propriedade");
  await fieldDraft.clear();
  await expand("Editar Jornada semanal");
  await pick("Tipo da propriedade", "NUMBER");
  await click("Revisar alteração da propriedade");
  await shot(
    2,
    text(/Impacto em [0-9]+ fichas/),
    "A troca de tipo foi precedida pela revisão dos dados afetados.",
  );
  await click(/Aplicar altera.*propriedade/i);
  await waitFor(
    async () =>
      (await get("/positions")).fields.some(
        (item: any) => item.id === field.id && item.type === "NUMBER",
      ),
    "A alteração da propriedade ainda não foi gravada.",
  );
  await go(cargos);
  const versionBeforeEdit = (await get("/positions/profiles/" + profile.id))
    .version;
  await click("Editar ficha");
  const drawer = main().locator("aside.formal-drawer");
  const purpose = drawer.locator('textarea[name="purpose"]');
  const revisedPurpose =
    "Organizar solicitações e facilitar a passagem ao suporte.";
  await purpose.fill(revisedPurpose);
  const profilePreview = drawer.getByRole("region", { name: "Prévia no catálogo" });
  await visible(profilePreview.getByText(revisedPurpose, { exact: true }));
  await drawer.getByText("Identificação e modelo", { exact: true }).click();
  const gradeField = drawer.getByLabel("Grade", { exact: true });
  const previousGrade = await gradeField.inputValue();
  const previousTemplate = await drawer.getByLabel("Modelo", { exact: true }).inputValue();
  await gradeField.fill("G4 provisória");
  await drawer.getByLabel("Modelo", { exact: true }).selectOption("COMPETENCIES");
  await visible(profilePreview.getByText("G4 provisória", { exact: true }));
  await visible(profilePreview.getByText(/requisitos e competências/));
  await shot(3, profilePreview, "Grade, modelo e propósito mudam a ficha de prévia sem gravar.", page, "-previa-ficha");
  await gradeField.fill(previousGrade);
  await drawer.getByLabel("Modelo", { exact: true }).selectOption(previousTemplate);
  await shot(
    3,
    drawer.getByText("Descrição do cargo", { exact: true }),
    "Descrição, identificação, propriedades e ciclo de vida aparecem em seções da ficha.",
  );
  await drawer.getByText("Descrição do cargo", { exact: true }).click();
  await drawer.getByText("Propriedades e vínculos", { exact: true }).click();
  await visible(drawer.getByLabel("Jornada semanal"));
  await shot(
    3,
    drawer.getByText("Propriedades e vínculos", { exact: true }),
    "A seção de propriedades abre no mesmo editor e mantém a descrição no rascunho.",
    page,
    "-propriedades",
  );
  assert.equal(
    (await get("/positions/profiles/" + profile.id)).version,
    versionBeforeEdit,
    "Abrir e navegar pela edição não pode gravar a ficha.",
  );
  assert.equal(await purpose.inputValue(), revisedPurpose);
  await drawer
    .getByRole("button", { name: "Salvar ficha", exact: true })
    .click();
  await waitFor(
    async () =>
      JSON.stringify(
        (await get("/positions/profiles/" + profile.id)).definition.purpose,
      ).includes(revisedPurpose),
    "A descrição recolhida não foi gravada.",
  );
  const visibleMatrix = main().locator(".formal-catalog-matrix");
  const matrixFits = await visibleMatrix.evaluate(
    (element) => element.scrollWidth <= element.clientWidth + 2,
  );
  assert(
    matrixFits,
    "A matriz de quatro grades deve caber ao abrir a ficha no desktop.",
  );
  await visible(
    drawer.getByRole("button", { name: "Analista de triagem · Vaga" }),
  );
  await shot(
    4,
    drawer.getByRole("heading", { name: "Posições e ocupantes", exact: true }),
    "A abertura da ficha coloca ocupantes e vagas antes da descrição sem cortar as quatro grades da matriz.",
  );
  await drawer.getByRole("button", { name: "Fechar ficha" }).click();
  const catalogCard = main().getByRole("button", {
    name: /Analista de operações/,
  });
  await catalogCard.click();
  await visible(drawer);
  await drawer.getByRole("button", { name: "Fechar ficha" }).click();
  await waitFor(
    () => catalogCard.evaluate((entry) => entry === document.activeElement),
    "Fechar a ficha deve devolver o foco ao cargo.",
  );
  await go("/cargos");
  await click("Ferramentas do catálogo");
  await main()
    .getByRole("dialog", { name: "Ferramentas do catálogo" })
    .getByRole("button", {
      name: "Coleções na Base de conhecimento",
      exact: true,
    })
    .click();
  await shot(
    5,
    heading("Coleções na Base de conhecimento"),
    "O painel da Base abre junto ao catálogo e oferece publicar a coleção.",
    page,
    "-base-painel",
  );
  await click("Publicar catálogo na Base");
  const projected = await get("/positions/base-catalog");
  await click(/Catálogo de cargos · \d+ cargo/);
  await shot(
    5,
    button("Automações"),
    "A coleção publicada oferece o controle de automações da Base.",
  );
  assert(
    projected.pages.length ||
      (await get("/positions/base-catalog")).pages.length,
  );
  await click("Automações");
  await shot(
    5,
    page.getByText(/Nova automação|Automações da base de dados/i).first(),
    "O editor de regras nativas abriu pela coleção.",
    page,
    "-automacoes",
  );
});

await run("J04", async () => {
  await levelsPanel();
  const map = main().getByRole("region", { name: "Mapa da estrutura" });
  const editor = main().getByRole("region", { name: "Editor do organograma" });
  await map.getByRole("button", { name: /^Diretoria Operações/ }).click();
  await map.getByRole("button", { name: "Adicionar em Operações" }).click();
  await click("Unidade abaixo");
  await fill("Nome", "Pesquisa aplicada");
  await pick("Nível", office.id);
  assert.equal(await label("Unidade superior").inputValue(), operations.id);
  const draftNode = map.locator('[data-draft="true"]');
  await visible(draftNode.getByText("Pesquisa aplicada", { exact: true }));
  await shot(1, editor, "O rascunho da nova gerência aparece no mesmo mapa, no ramo de Operações.", page, "-previa-unidade");
  await click("Criar unidade");
  await visible(map.locator('[aria-current="true"]').getByText("Pesquisa aplicada", { exact: true }));
  const created = (await get("/organogram")).units.find(
    (u: any) => u.name === "Pesquisa aplicada",
  );
  assert.equal(created.parentId, operations.id);
  assert.equal(created.levelId, office.id);
  await shot(1, editor, "A gerência foi salva e ficou selecionada no mapa.");
  await map.getByRole("button", { name: "Adicionar em Pesquisa aplicada" }).click();
  await click("Posição nesta unidade");
  await fill("Título da posição", "Pessoa analista de pesquisa");
  assert.equal(await label("Unidade").inputValue(), created.id);
  const reportHelp = button("Ajuda sobre Reporta para");
  const reportTip = editor.getByRole("tooltip").filter({ hasText: "Sem reporte formal" });
  await reportHelp.hover();
  await visible(reportTip);
  await label("Título da posição").hover();
  await reportTip.waitFor({ state: "hidden" });
  await label("Reporta para").focus();
  await page.keyboard.press("Shift+Tab");
  assert(await reportHelp.evaluate((node: HTMLElement) => document.activeElement === node));
  await visible(reportTip);
  await page.keyboard.press("Escape");
  await reportTip.waitFor({ state: "hidden" });
  await expand("Cargo e liderança da unidade");
  await pick("Cargo", profile.id);
  await pick("Reporta para", chief.id);
  await visible(draftNode.getByText("Pessoa analista de pesquisa", { exact: true }));
  await visible(map.locator('[data-report-target="true"]').getByText(chief.label, { exact: true }));
  assert.equal(await map.locator(".formal-map-report").count(), 1);
  await shot(2, editor, "A posição aparece na unidade e a linha tracejada indica o reporte.", page, "-previa-posicao");
  await click("Criar posição");
  await visible(map.locator('[aria-current="true"]').getByText("Pessoa analista de pesquisa", { exact: true }));
  const position = (await get("/organogram")).positions.find(
    (p: any) => p.label === "Pessoa analista de pesquisa",
  );
  assert.equal(position.unitId, created.id);
  assert.equal(position.profileId, profile.id);
  assert.equal(position.reportsTo, chief.id);
  await shot(2, editor, "A posição salva ficou selecionada, com unidade, cargo e reporte confirmados.");
  await go("/organograma?item=" + position.id);
  await click("Editar posição");
  await click("Ajuda sobre Cargo");
  const drawerHelp = main().getByRole("tooltip").filter({ hasText: "responsabilidades e requisitos" });
  await visible(drawerHelp);
  await page.keyboard.press("Escape");
  await drawerHelp.waitFor({ state: "hidden" });
  await visible(label("Título da posição"));
  await go("/organograma?item=" + free.id);
  await pick("Pessoa ocupante", participants[1].memberId);
  const future = new Date(Date.now() + 86_400_000);
  const timestamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(future)
    .replace(" ", "T");
  await fill("Data e hora efetivas", timestamp);
  const occupancyPreview = main().getByRole("region", { name: "Prévia da ocupação" });
  await visible(occupancyPreview.getByText("Quando passa a valer", { exact: true }));
  await shot(3, occupancyPreview, "O painel mostra a ocupação resultante e sua vigência antes da revisão.", page, "-previa-ocupacao");
  await shot(
    3,
    label("Data e hora efetivas"),
    "A ocupação recebeu vigência futura explícita.",
  );
  await click("Revisar ocupação");
  await visible(heading("Revisar efeitos da ocupação"));
  await shot(
    4,
    heading("Revisar efeitos da ocupação"),
    "Os efeitos foram exibidos antes de confirmar a movimentação.",
  );
  await click("Confirmar movimentação");
  await visible(text("Movimentação agendada."));
  const saved = await get("/organogram/positions/" + free.id + "/occupancies");
  assert.equal(saved.items[0].memberId, participants[1].memberId);
  assert.equal(
    (await get("/organogram")).positions.find((row: any) => row.id === free.id)
      .memberId,
    null,
  );
});

await run("J05", async () => {
  await go("/organograma");
  await shot(
    1,
    heading("Unidades"),
    "A pessoa abre a estrutura formal com navegação e busca disponíveis.",
  );
  await click("Pessoas");
  await pick("Nível visível", office.id);
  await shot(
    2,
    heading("Linhas de reporte por posição"),
    "A lente Pessoas abre sobre o recorte de nível escolhido.",
  );
  await click("Estrutura");
  await click("Afastar");
  await shot(
    3,
    main().getByRole("region", { name: "Mapa da estrutura" }),
    "O zoom altera a leitura e mantém o minimapa acessível quando o desenho ultrapassa a janela.",
    page,
    "-zoom",
  );
  await click("Apresentação do mapa");
  const representations = main().getByRole("dialog", {
    name: "Apresentação do mapa",
  });
  await shot(
    3,
    representations,
    "As representações e o nível de detalhe têm seleção explícita.",
    page,
    "-apresentacao",
  );
  await representations
    .getByRole("button", { name: "Círculos", exact: true })
    .click();
  await shot(
    3,
    main().locator("svg.formal-map"),
    "A leitura em círculos aninha os mesmos dados formais.",
    page,
    "-circulos",
  );
  await click("Apresentação do mapa");
  await click("Camadas");
  await click("Mais opções do organograma");
  const organogramTools = main().getByRole("dialog", {
    name: "Mais opções do organograma",
  });
  await shot(
    3,
    organogramTools,
    "As leituras, a manutenção e os realces ficam agrupados no menu.",
    page,
    "-ferramentas",
  );
  await organogramTools
    .getByRole("button", { name: "Vagas", exact: true })
    .click();
  const layers = main().getByRole("region", { name: "Capacidade por nível" });
  await shot(
    3,
    layers,
    "As faixas preservam os níveis e mostram as vagas no recorte.",
  );
  await click("Mais opções do organograma");
  await organogramTools
    .getByRole("button", { name: "Tudo", exact: true })
    .click();
  const targetUnit = layers.getByRole("button", {
    name: "Atendimento",
    exact: true,
  });
  await targetUnit.click();
  const unitDrawer = main().getByRole("complementary", {
    name: "Atendimento",
    exact: true,
  });
  await visible(layers.getByRole("button", { name: "Suporte", exact: true }));
  await shot(
    4,
    unitDrawer.getByRole("heading", {
      name: "Posições e ocupantes",
      exact: true,
    }),
    "A unidade abriu com a hierarquia e as unidades vizinhas visíveis. A titularidade aparece antes das ações.",
  );
  await unitDrawer.getByRole("button", { name: "Fechar detalhe" }).click();
  await waitFor(
    () => targetUnit.evaluate((entry) => entry === document.activeElement),
    "Fechar a unidade deve devolver o foco ao mapa.",
  );
});

await run("J06", async () => {
  await go(areas);
  await pick("Nível comparado", office.id);
  await shot(
    1,
    heading("Comparar unidades"),
    "Gerências do mesmo nível foram selecionadas para comparação.",
  );
  await pick("Ordenar por", "span");
  await shot(
    2,
    main().locator(".formal-peer-grid"),
    "A comparação diferencia pessoas, vagas e reportes diretos.",
  );
  await expand("O que se destaca");
  await shot(
    3,
    main().locator("summary").filter({ hasText: "O que se destaca" }),
    "O destaque informa proporção, denominador e unidade de comparação.",
  );
  await click("Examinar unidade");
  await owner.context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin,
  });
  await click("Copiar link deste recorte");
  await shot(
    4,
    text("Link copiado."),
    "O recorte aberto pode ser compartilhado pelo link de navegação.",
  );
});

await run("J07", async () => {
  await go("/organograma?item=" + service.id);
  await click("Criar objetivo para esta unidade");
  const dialog = page.getByRole("dialog");
  await visible(dialog);
  await shot(
    1,
    dialog.getByLabel("Unidade formal"),
    "A criação aberta a partir da unidade traz o contexto formal preenchido.",
  );
  await dialog
    .getByLabel("Título obrigatório")
    .fill("Qualificar a experiência");
  await dialog
    .getByLabel("Proprietário obrigatório")
    .selectOption("MEMBER:" + id);
  await dialog.locator(".goals-period-picker > button").click();
  await dialog.getByText("Período de homologação", { exact: true }).click();
  const kind = dialog.getByRole("group", { name: "Tipo de objetivo" });
  const progress = dialog.getByRole("region", { name: "Prévia do progresso" });
  await kind.getByRole("radio", { name: "Meta", exact: true }).check();
  await dialog.getByLabel("Indicador", { exact: true }).fill("Tempo de triagem");
  await dialog.getByLabel("Unidade de medida", { exact: true }).fill("h");
  await dialog.getByLabel("Valor inicial", { exact: true }).fill("10");
  await dialog.getByLabel("Alvo", { exact: true }).fill("4");
  await visible(progress.getByText("7 h", { exact: true }));
  await shot(2, progress, "A simulação de uma Meta decrescente relaciona a medida ao percentual de avanço.", page, "-previa-meta");
  await progress.getByRole("slider").press("End");
  await visible(progress.getByText("100%", { exact: true }));
  await kind.getByRole("radio", { name: "Marco", exact: true }).check();
  await progress.getByRole("checkbox", { name: "Confirmar conclusão" }).check();
  await visible(progress.getByText("100%", { exact: true }));
  await shot(2, progress, "O marco avança ao simular a confirmação.", page, "-previa-marco");
  await kind.getByRole("radio", { name: "Lista de entregas", exact: true }).check();
  await dialog.getByLabel("Entregas · uma por linha").fill("Validar análise\nPublicar retorno");
  await progress.getByRole("checkbox", { name: "Validar análise" }).check();
  await visible(progress.getByText("50%", { exact: true }));
  await shot(2, progress, "A lista de entregas avança conforme cada item concluído na simulação.", page, "-previa-entregas");
  await kind.getByRole("radio", { name: "OKR", exact: true }).check();
  await visible(progress.getByText("Exemplo de objetivo", { exact: true }));
  await shot(
    2,
    kind,
    "O formulário reúne tipo, proprietário, período e visibilidade.",
  );
  await dialog.getByLabel("Objetivo superior").selectOption(okr.id);
  await shot(
    3,
    dialog.getByLabel("Objetivo superior"),
    "O objetivo tem vínculo de unidade e desdobramento definidos separadamente.",
  );
  await dialog.getByRole("button", { name: "Revisar objetivo" }).click();
  await shot(
    4,
    dialog.getByRole("heading", { name: "Revise antes de criar" }),
    "A revisão mostra o compromisso e o objetivo superior antes da criação.",
  );
  await dialog.getByRole("button", { name: "Criar", exact: true }).click();
  await waitFor(
    async () =>
      (await get("/goals?formalUnitId=" + service.id)).items.some(
        (item: any) => item.title === "Qualificar a experiência",
      ),
    "Objetivo de unidade não persistido.",
  );
});

await run("J08", async () => {
  await go("/goals");
  const cascade = main().getByRole("region", {
    name: "Desdobramento de objetivos",
  });
  await visible(
    cascade.getByRole("button", { name: /Crescer a receita recorrente/ }),
  );
  await visible(
    cascade.getByRole("button", { name: /Acordar o plano com Vendas/ }),
  );
  const pillars = await cascade
    .locator('button[data-pillar="true"]')
    .evaluateAll((cards: Element[]) =>
      cards.map((card) => {
        const bounds = card.getBoundingClientRect();
        return { top: bounds.top, bottom: bounds.bottom };
      }),
    );
  assert(pillars.length >= 3);
  for (const a of pillars)
    for (const b of pillars) {
      if (Math.abs(a.top - b.top) < 1)
        assert(
          Math.abs(a.bottom - b.bottom) < 1,
          "Cartões da mesma linha têm bases desalinhadas.",
        );
    }
  await shot(
    1,
    cascade,
    "O resumo de saúde antecede os objetivos superiores e seus desdobramentos.",
    page,
    "-hierarquia",
  );
  const goalInHierarchy = cascade.getByRole("button", {
    name: /Reduzir tempo de resposta/,
  });
  await goalInHierarchy.click();
  const quickView = main().getByRole("complementary", {
    name: "Reduzir tempo de resposta",
    exact: true,
  });
  await visible(quickView.getByText("10 horas", { exact: true }));
  await visible(quickView.getByText("4 horas", { exact: true }));
  await visible(
    cascade.getByRole("button", {
      name: /Melhorar a experiência de atendimento/,
    }),
  );
  await shot(
    2,
    quickView,
    "A consulta exibe valor atual, meta e objetivo superior ao lado da hierarquia.",
    page,
    "-consulta",
  );
  await quickView
    .getByRole("button", { name: "Abrir página completa" })
    .click();
  await click("Voltar à hierarquia");
  await visible(quickView);
  await quickView
    .getByRole("button", { name: "Fechar consulta da meta" })
    .click();
  await quickView.waitFor({ state: "hidden" });
  await waitFor(
    () =>
      goalInHierarchy.evaluate((element) => element === document.activeElement),
    "Fechar a consulta deve devolver o foco ao cartão da meta.",
  );
  await click("Mais opções de objetivos");
  const desktopOptions = main().getByRole("dialog", {
    name: "Mais opções de objetivos",
  });
  const individualGoals = desktopOptions.getByRole("switch", {
    name: "Incluir objetivos individuais",
  });
  await individualGoals.check();
  assert(await individualGoals.isChecked());
  await shot(
    1,
    desktopOptions,
    "Lista, linha do tempo e configurações de leitura ficam no menu de objetivos.",
    page,
    "-opcoes",
  );
  await individualGoals.uncheck();
  await desktopOptions
    .getByRole("button", { name: "Lista", exact: true })
    .click();
  await visible(
    main()
      .locator(".goals-list")
      .getByRole("button", { name: /Crescer a receita recorrente/ }),
  );
  await click("Hierarquia");
  await visible(cascade);
  await click("Filtrar");
  const goalFilters = main().getByRole("dialog", {
    name: "Filtrar",
    exact: true,
  });
  await shot(
    1,
    goalFilters,
    "Os filtros abrem ao lado da barra e preservam o quadro ao fundo.",
    page,
    "-filtros",
  );
  await goalFilters.getByLabel("Tipo de meta").selectOption("METRIC");
  await visible(
    cascade.getByRole("button", { name: /Reduzir tempo de resposta/ }),
  );
  await goalFilters.getByRole("button", { name: "Limpar filtros" }).click();
  await click("Fechar filtros");
  await visible(
    cascade.getByRole("button", { name: /Crescer a receita recorrente/ }),
  );
  await click("Por unidade");
  await shot(
    1,
    heading("Atendimento"),
    "A leitura por unidade reúne os objetivos autorizados do recorte.",
  );
  await click(/Reduzir tempo de resposta/);
  await shot(
    2,
    heading("Indicador da meta"),
    "A meta mostra indicador, progresso e vínculos.",
  );
  await click("Atualizar progresso");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Valor atual").fill("7");
  await dialog
    .getByLabel("Comentário")
    .fill("Amostra da semana revisada em homologação.");
  await shot(
    3,
    dialog.getByLabel("Comentário"),
    "Foi registrada uma medição com comentário e trilha.",
  );
  await dialog.getByRole("button", { name: "Salvar", exact: true }).click();
  await waitFor(
    async () =>
      Number((await get("/goals/" + metric.id)).progress.display) === 50,
    "Medição não refletiu 50%.",
  );
  await go("/organograma?item=" + service.id);
  await shot(
    4,
    button(/Reduzir tempo de resposta.*50/),
    "O Organograma refletiu a medição do mesmo objetivo.",
  );
  await go("/goals/" + okr.id);
  const savedConfiguration = await get("/goals/" + okr.id);
  await click("Configurar progresso");
  const sourceEditor = page.getByRole("dialog", { name: "Configurar progresso" });
  await sourceEditor.getByLabel("Fonte de progresso").selectOption("MANUAL");
  await sourceEditor.getByLabel("Progresso manual", { exact: true }).fill("42");
  const sourcePreview = sourceEditor.getByRole("region", { name: "Como o progresso é calculado" });
  await visible(sourcePreview.getByText("Valor manual: 42%.", { exact: true }));
  assert.equal((await get("/goals/" + okr.id)).version, savedConfiguration.version);
  await shot(4, sourcePreview, "A fonte e o valor manual atualizam a prévia sem alterar a configuração salva.", page, "-previa-fontes");
});

await run("J09", async () => {
  await go("/members/" + id);
  await click("A partir de mim");
  await shot(
    1,
    heading("A partir de mim"),
    "A leitura pessoal abriu pelo perfil da própria pessoa.",
  );
  await shot(
    2,
    button(/Ficha · Analista de operações/),
    "A posição está ligada à ficha e à leitura de metas e papéis da pessoa.",
  );
  await shot(
    3,
    heading("A quem recorrer"),
    "Gestão formal, pares e time são apresentados com a origem do vínculo.",
  );
  await pick("Pessoa", participants[0].memberId);
  await shot(
    4,
    button("Voltar ao perfil"),
    "A mesma sessão consulta a posição de outra pessoa e permite retornar ao perfil.",
  );
});

async function consent(proposal: string) {
  const path = "/proposals/" + proposal;
  await post(path + "/actions/submit", {}, 1);
  await post(path + "/votes", { choice: "CONSENT" }, 2);
  for (const step of ["CLARIFY", "REACT", "OBJECT", "DECIDE"])
    await post(path + "/actions/step", { step }, 2);
  await post(
    path + "/actions/decide",
    { verdict: "ADOPT", reason: "Consentimento em homologação." },
    2,
  );
  await post(path + "/actions/apply", {}, 3);
}

await run("J10", async () => {
  await go("/organograma?item=" + service.id);
  await click("Examinar vínculos com círculos");
  await shot(
    1,
    label("Unidade de origem"),
    "A passagem de Formal para Vivo preserva a unidade escolhida.",
  );
  const flow = main()
    .locator("summary")
    .filter({ hasText: /Atendimento →/ })
    .first();
  await flow.click();
  await shot(
    2,
    flow,
    "O cruzamento agrupa pessoas distintas da unidade formal por círculo.",
  );
  await shot(
    3,
    button("Acolher solicitações"),
    "O fluxo aberto expõe a pessoa e seu papel com links de origem.",
  );
  await expand("Registrar questão em Governança");
  await fill("Título da questão", "Melhorar a passagem para o círculo");
  await fill(
    "O que precisa ser investigado?",
    "Identificar onde a solicitação deixa o atendimento e entra no trabalho do círculo.",
  );
  await click("Registrar tensão");
  await shot(
    4,
    page
      .getByText("Melhorar a passagem para o círculo", { exact: true })
      .first(),
    "A questão chegou à Governança com a unidade e o círculo de origem.",
  );
});

await run("J11", async () => {
  await go(comparison);
  await expand("Nova captura");
  await fill("Nome da captura", "Antes do ajuste");
  await click("Capturar estrutura");
  await waitFor(
    async () =>
      (await get("/organogram/captures")).items.some(
        (x: any) => x.label === "Antes do ajuste",
      ),
    "Captura não gravada",
  );
  await shot(
    1,
    heading("Comparar capturas"),
    "Uma captura formal foi registrada pelo Histórico.",
  );
  await api(
    "PATCH",
    "/organogram/units/" + support.id,
    { name: "Suporte integrado", levelId: office.id, parentId: operations.id },
    await rev(),
  );
  if (!(await label("Nome da captura").isVisible()))
    await expand("Nova captura");
  await fill("Nome da captura", "Depois do ajuste");
  await click("Capturar estrutura");
  await waitFor(
    async () =>
      (await get("/organogram/captures")).items.some(
        (x: any) => x.label === "Depois do ajuste",
      ),
    "Segunda captura não gravada",
  );
  const { items } = await get("/organogram/captures");
  await pick("Antes", items.find((x: any) => x.label === "Antes do ajuste").id);
  await pick(
    "Depois",
    items.find((x: any) => x.label === "Depois do ajuste").id,
  );
  await expand("Suporte integrado");
  await shot(
    2,
    text("Nome: Suporte → Suporte integrado"),
    "A comparação mostra o campo renomeado usando IDs estáveis.",
  );
  await expand("Planejar uma mudança");
  await fill("Nome do cenário", "Liderança de relacionamento");
  await fill("Data prevista", year + 1 + "-02-10");
  await pick("Círculo que decide", root);
  await pick("Posição atual", chief.id);
  await fill("Novo nome ou título", "Liderança de relacionamento");
  await fill(
    "Motivo da proposta",
    "Explicitar a responsabilidade de conduzir o relacionamento entre times.",
  );
  await click("Criar cenário e proposta");
  const openProposal = button("Abrir proposta em Governança");
  await shot(
    3,
    openProposal,
    "O cenário é exibido separadamente do mapa vigente e tem proposta vinculada.",
  );
  const planned = (await get("/organogram/scenarios")).items.find(
    (item: any) => item.label === "Liderança de relacionamento",
  );
  assert(planned);
  await consent(planned.proposal.id);
  await page.reload();
  await pick("Cenário", planned.id);
  await click("Aplicar cenário ao mapa vigente");
  await waitFor(
    async () =>
      (await get("/organogram")).positions.some(
        (p: any) => p.label === "Liderança de relacionamento",
      ),
    "Cenário não aplicado",
  );
  await shot(
    4,
    text(/Aplicado/),
    "A versão adotada por consentimento foi aplicada ao mapa vigente.",
  );
});

async function openPractice(title: string) {
  return post("/positions/practice", {
    profileId: profile.id,
    title,
    topics: ["Organizar repasses"],
  });
}
const answerData = {
  answers: { [definition.responsibilities[0].id]: 2 },
  otherTopics: ["Orientar colegas"],
};
await run("J12", async () => {
  const cycle = await openPractice("Escuta de dezembro");
  const meeting = await post("/meeting-series", {
    title: "Check-in do atendimento",
    circleId: root,
    localStart: year + "-12-20T10:00",
    timeZone: "UTC",
    durationMinutes: 45,
    recurrence: { frequency: "ONCE" },
    sections: [
      { id: "checkin", title: "Check-in", kind: "CHECKIN" },
      { id: "agenda", title: "Agenda", kind: "AGENDA" },
    ],
    startNow: true,
  });
  await go("/meetings/" + meeting.occurrenceIds[0] + "?step=checkin");
  await click("Abrir escuta da prática");
  await pick("Ciclo", cycle.id);
  await shot(
    1,
    text(
      "Ficha v" +
        (await get("/positions/profiles/" + profile.id)).version +
        " · Aberta",
    ),
    "O convite pela reunião levou ao ciclo, à versão da ficha e à explicação de privacidade.",
  );
  const question = main().getByRole("group", {
    name: "Acompanhar solicitações",
    exact: true,
  });
  await question.getByRole("radio", { name: "Sempre" }).check();
  await shot(
    2,
    question,
    "A frequência foi marcada na pergunta vinculada à ficha.",
  );
  await fill("O que você faz que a ficha não descreve?", "Orientar colegas");
  await page.reload();
  await pick("Ciclo", cycle.id);
  assert(await question.getByRole("radio", { name: "Sempre" }).isChecked());
  assert.equal(
    await main().locator('textarea[name="otherTopics"]').inputValue(),
    "Orientar colegas",
  );
  await shot(
    3,
    text("Rascunho recuperado nesta aba."),
    "O tópico livre e a frequência reaparecem ao retomar o rascunho da aba.",
  );
  await main()
    .getByRole("group", { name: /Organizar repasses/ })
    .getByRole("radio", { name: "Às vezes" })
    .check();
  await click("Enviar resposta");
  await shot(
    4,
    text("Resposta recebida."),
    "A tela confirmou a resposta após a persistência.",
  );
});

await run("J13", async () => {
  const cycle = await openPractice("Escuta de revisão da ficha");
  const projected = (await get("/positions/practice")).items.find(
    (item: any) => item.id === cycle.id,
  );
  const answer = {
    ...answerData,
    answers: Object.fromEntries(projected.questions.map((q: any) => [q.id, 2])),
  };
  await post("/positions/practice/" + cycle.id + "/answer", answer);
  for (const member of participants)
    await member.api(
      "POST",
      base + "/positions/practice/" + cycle.id + "/answer",
      answer,
    );
  await post("/positions/practice/" + cycle.id + "/close", {});
  await go("/cargos/escuta");
  await pick("Ciclo", cycle.id);
  await shot(
    1,
    heading("Resultado agregado"),
    "O ciclo encerrado mostra somente o resultado agrupado.",
  );
  await shot(
    2,
    text(/Orientar colegas/i),
    "A atividade recorrente adicional aparece sem identificar quem respondeu.",
  );
  await click("Preparar proposta");
  await pick("Círculo que decide", root);
  await fill(
    "Justificativa com evidência agregada",
    "O grupo informou a prática recorrente de orientar colegas.",
  );
  await shot(
    3,
    button("Criar rascunho em Governança"),
    "A mudança de ficha é preparada com justificativa agregada e versão do ciclo.",
  );
  await click("Criar rascunho em Governança");
  await visible(button("Abrir proposta em Governança"));
  const proposal = (await get("/positions/practice/" + cycle.id + "/result"))
    .proposals[0];
  assert(proposal);
  await consent(proposal.proposalId);
  await page.reload();
  await pick("Ciclo", cycle.id);
  await click("Aplicar revisão da ficha");
  await shot(
    4,
    text("Aplicada à ficha"),
    "Depois do consentimento, a revisão foi aplicada à ficha oficial.",
  );
});

{
  for (const [journey, route, target] of [
    [
      "J05",
      "/organograma",
      () => main().getByRole("region", { name: "Mapa da estrutura" }),
    ],
    [
      "J03",
      "/cargos",
      () => main().getByRole("table", { name: "Matriz família por grade" }),
    ],
    [
      "J08",
      "/goals",
      () => main().getByRole("region", { name: "Desdobramento de objetivos" }),
    ],
  ] as const) {
    if (filter.size && !filter.has(journey)) continue;
    current = journey;
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await go(route);
      await visible(target());
      const viewport = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        screen: window.innerWidth,
      }));
      assert(
        viewport.document <= viewport.screen + 1,
        "A página transborda horizontalmente no celular.",
      );
      await shot(
        1,
        target(),
        "A leitura principal cabe no celular. O conteúdo extenso rola dentro da sua própria área.",
        page,
        "-mobile",
      );
      if (journey === "J05") {
        await click("Mais opções do organograma");
        const tools = main().getByRole("dialog", {
          name: "Mais opções do organograma",
        });
        await shot(
          1,
          tools,
          "As opções e os realces permanecem acessíveis no mapa do celular.",
          page,
          "-mobile-ferramentas",
        );
        await page.keyboard.press("Escape");
        await tools.waitFor({ state: "hidden" });
      }
      if (journey === "J03") {
        await click("Ferramentas do catálogo");
        const tools = main().getByRole("dialog", {
          name: "Ferramentas do catálogo",
        });
        await shot(
          1,
          tools,
          "As ferramentas ficam acessíveis sem adicionar uma linha de manutenção ao catálogo.",
          page,
          "-mobile-ferramentas",
        );
        await page.keyboard.press("Escape");
        await tools.waitFor({ state: "hidden" });
      }
      if (journey === "J08") {
        const first = target().locator('button[data-pillar="true"]').first();
        const bounds = await first.boundingBox();
        assert(
          bounds && bounds.y < 240,
          "O primeiro objetivo deve começar acima de 240 px no celular.",
        );
        await target()
          .getByRole("button", { name: /Reduzir tempo de resposta/ })
          .click();
        const quickView = main().getByRole("complementary", {
          name: "Reduzir tempo de resposta",
          exact: true,
        });
        await visible(quickView.getByText("7 horas", { exact: true }));
        await shot(
          2,
          quickView,
          "A consulta abre na hierarquia e mostra a medição atualizada no celular.",
          page,
          "-mobile-consulta",
        );
        await quickView
          .getByRole("button", { name: "Fechar consulta da meta" })
          .click();
        await click(/Exibição · Hierarquia/);
        const menu = main().getByRole("dialog", { name: "Exibição" });
        await visible(menu.getByRole("button", { name: "Padrões por cargo" }));
        await shot(
          1,
          menu,
          "Leituras e opções secundárias abrem no menu compacto.",
          page,
          "-mobile-menu",
        );
        await menu.getByRole("button", { name: "Por unidade" }).click();
        await visible(heading("Atendimento"));
        await click("Filtrar");
        const mobileFilters = main().getByRole("dialog", {
          name: "Filtrar",
          exact: true,
        });
        await visible(label("Tipo de meta"));
        await shot(
          1,
          mobileFilters,
          "Os filtros ficam reunidos em uma janela compacta no celular.",
          page,
          "-mobile-filtros",
        );
        await click("Fechar filtros");
        await click("Adicionar objetivo");
        await visible(page.getByRole("dialog", { name: "Adicionar objetivo" }));
      }
    } catch (error) {
      failures.push({ journey, error: "Celular: " + String(error) });
    }
  }
}

for (const [key, journey] of journeys) {
  if (
    (filter.size && !filter.has(key)) ||
    failures.some((failure) => failure.journey === key)
  )
    continue;
  const recorded = new Set(
    evidence.filter((item) => item.journey === key).map((item) => item.step),
  );
  if (recorded.size !== journey.steps.length)
    failures.push({
      journey: key,
      error: `Cobertura incompleta: ${recorded.size} de ${journey.steps.length} passos.`,
    });
}
const html = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ]!,
  );
const sections = [...journeys]
  .map(([key, journey]) => {
    const imgs = evidence.filter((item) => item.journey === key);
    const fail = failures.find((item) => item.journey === key);
    return `<section id="${key}"><h2>${key} · ${html(journey.name)}</h2><p>${new Set(imgs.map((item) => item.step)).size} de ${journey.steps.length} passos com evidência.</p>
    ${journey.steps
      .map(
        (task, index) =>
          `<article><h3>${index + 1}. ${html(task)}</h3>${
            imgs
              .filter((item) => item.step === index + 1)
              .map(
                (item) =>
                  `<figure><a href="${item.image}"><img loading="lazy" src="${item.image}" alt="${html(item.observed)}"></a><figcaption>${html(item.observed)}</figcaption></figure>`,
              )
              .join("") || "<p>Sem captura confirmada.</p>"
          }</article>`,
      )
      .join("")}
    ${fail ? `<p>${fail.image ? `<a href="${fail.image}">Tela da falha</a> · ` : ""}${html(fail.error)}</p>` : ""}</section>`;
  })
  .join("");
await writeFile(
  resolve(output, "evidence.json"),
  JSON.stringify({ evidence, failures }, null, 2),
);
await writeFile(
  resolve(output, "index.html"),
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OrgMap · Jornadas e evidências</title><style>body{margin:auto;padding:2rem;max-width:1320px;font:16px/1.5 system-ui;background:#f3f8f8;color:#183237}a{color:#0b7077}
section{padding-top:2rem}nav{display:flex;flex-wrap:wrap;gap:.75rem}figure{margin:0 0 1.5rem}img{width:100%;border:1px solid #d5e1e2;border-radius:10px}figcaption{margin-top:.4rem}article{margin-block:2rem}
</style><h1>Jornadas de Organograma, Cargos e Objetivos</h1><p>Execução no OrgMap com dados fictícios. Abra uma captura para ver seu tamanho original.</p>
<nav aria-label="Jornadas">${[...journeys.keys()].map((key) => `<a href="#${key}">${key}</a>`).join("")}</nav>${sections}</html>`,
);
console.log(
  evidence.length +
    " capturas. " +
    failures.length +
    " jornadas com falhas. " +
    output,
);
await browser.close();
await admin.end();
await closePlatformWorker();
if (failures.length) process.exitCode = 1;
