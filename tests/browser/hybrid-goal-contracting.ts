import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import type { ContractPlan } from "../../packages/contracts/goal-contracting.js";

const origin = process.env.ORGMAP_BROWSER_ORIGIN ?? "http://127.0.0.1:5394";
const database = process.env.MIGRATION_DATABASE_URL;
const isLocal = (url: string) => ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
assert(database && isLocal(database) && isLocal(origin), "Use uma instância de teste local.");
const modulePath = process.env.ORGMAP_BROWSER_PLAYWRIGHT;
assert(modulePath, "Informe ORGMAP_BROWSER_PLAYWRIGHT.");
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
const browser = await chromium.launch({ executablePath: process.env.ORGMAP_BROWSER_CHROMIUM });
const admin = new pg.Pool({ connectionString: database });
const output = resolve(process.env.ORGMAP_BROWSER_OUTPUT ?? ".orgmap/qa/contratacao-hibrida");
await mkdir(output, { recursive: true });
const evidence: { label: string; file: string }[] = [];
let currentActor: Actor | undefined;
const route = "/goals/contracts";

async function actor(name: string) {
  const context = await browser.newContext({
    baseURL: origin, viewport: { width: 1440, height: 1120 }, locale: "pt-BR",
  });
  const email = randomUUID() + "@example.test";
  const register = () => context.request.post("/api/v1/auth/register", {
    headers: { origin }, data: { email, displayName: name, password: "qa-contract-only-2381!" },
  });
  let registration = await register();
  for (let attempt = 0; attempt < 2 && registration.status() === 429; attempt++) {
    const delay = Number(registration.headers()["retry-after"] ?? 1);
    await new Promise((done) => setTimeout(done, delay * 1000 + 250));
    registration = await register();
  }
  assert.equal(registration.status(), 201, await registration.text());
  const { data: { csrfToken } } = await registration.json();
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  async function request(method: string, path: string, data?: unknown, version?: number) {
    return context.request.fetch("/api/v1" + path, {
      method, data, headers: {
        origin, "x-csrf-token": csrfToken, "idempotency-key": randomUUID(),
        ...(version === undefined ? {} : { "if-match": '"' + version + '"' }),
      },
    });
  }
  async function api(method: string, path: string, data?: unknown, version?: number) {
    const response = await request(method, path, data, version);
    assert(response.ok(), method + " " + path + " " + await response.text());
    return (await response.json()).data;
  }
  let first = true;
  async function go(path: string) {
    currentActor = { name, context, email, page, request, api, go };
    await page.goto(path, { waitUntil: "domcontentloaded" });
    if (first) {
      first = false;
      const welcome = page.getByRole("button", { name: "Continuar", exact: true });
      await welcome.waitFor({ timeout: 5000 }).catch(() => {});
      if (await welcome.isVisible()) await welcome.click();
    }
  }
  return { name, context, email, page, request, api, go };
}
type Actor = Awaited<ReturnType<typeof actor>>;
const button = (p: Actor["page"], name: string) => p.getByRole("button", { name, exact: true });
const item = (person: Actor, title: string) => person.page.getByRole("article").filter({
  has: person.page.getByRole("heading", { name: title, exact: true }),
});
async function shot(person: Actor, locator: any, label: string) {
  await locator.scrollIntoViewIfNeeded();
  const file = String(evidence.length + 1).padStart(2, "0") + ".png";
  await person.page.screenshot({ path: resolve(output, file), animations: "disabled" });
  evidence.push({ label, file });
}
async function submitReply(card: any, action: string, reason?: string) {
  await card.getByRole("button", { name: action, exact: true }).click();
  const form = card.locator("form");
  if (reason) await form.locator('textarea[name="note"]').fill(reason);
  await form.getByRole("button", { name: action, exact: true }).click();
}
try {
  const people: Actor[] = [];
  for (const name of ["Marina", "Davi", "Nina", "Lia", "Helena", "Clara", "Samuel"]) {
    people.push(await actor(name));
  }
  const [marina, davi, nina, lia, helena, clara, outsider] = people;
  const org = await marina.api("POST", "/organizations", { name: "Instituto Horizonte · contratação" });
  const base = "/organizations/" + org.organization.id;
  const conf = await marina.api("GET", base + "/administration/settings");
  await marina.api("PUT", base + "/administration/settings", {
    settings: { ...conf.settings, modules: { ...conf.settings.modules, goals: true } },
  }, conf.version);
  const ids = new Map([[marina.name, org.membership.id as string]]);
  for (const person of people.slice(1)) {
    const memberId = randomUUID();
    await admin.query(
      "INSERT INTO members(organization_id,id,account_id,org_role) SELECT $1,$2,id,'MEMBER' FROM accounts WHERE email=$3",
      [org.organization.id, memberId, person.email],
    );
    ids.set(person.name, memberId);
  }
  const id = (person: Actor) => ids.get(person.name)!;
  const period = await marina.api("POST", base + "/goal-periods", {
    title: "Ciclo de qualidade", startsOn: "2027-01-01", endsOn: "2027-12-31",
  });
  const goal = await marina.api("POST", base + "/goals", {
    title: "Reduzir o tempo de resposta", ownerType: "MEMBER", ownerId: id(marina),
    periodIds: [period.id], category: "TEAM", privacy: "PUBLIC", goalKind: "METRIC",
    measure: { indicator: "Tempo de resposta", unit: "h", initialValue: "10", targetValue: "4" },
  });
  assert(goal.id);
  async function planRead(person = marina): Promise<ContractPlan> {
    return person.api("GET", base + route + "/" + planId);
  }
  async function waitForPublication(round: number) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const read = await planRead();
      if (read.state === "ACTIVE" && read.reviews.at(-1)?.number === round) return;
      await new Promise((done) => setTimeout(done, 200));
    }
    assert.fail("A revisão " + round + " não entrou em vigor.");
  }
  const planTitle = "Plano de atendimento e tecnologia";
  await marina.go("/goals/" + goal.id);
  await button(marina.page, "Planos de metas").click();
  await button(marina.page, "Novo plano").click();
  await marina.page.getByLabel("Nome do plano").fill(planTitle);
  await marina.page.getByLabel("Período", { exact: true }).selectOption(period.id);
  await marina.page.waitForFunction(() => Boolean(document.querySelector(".roster-structure")) ||
    document.querySelector(".roster-config")?.textContent?.includes("Ainda não há funções disponíveis"));
  const direct = marina.page.locator(".roster-direct");
  if (!(await direct.evaluate((el: HTMLDetailsElement) => el.open))) await direct.locator("summary").click();
  for (const person of [davi, nina, lia]) await marina.page.getByLabel(person.name + " participa").check();
  for (const person of [helena, clara]) await marina.page.getByLabel(person.name + " revisa").check();
  await shot(marina, button(marina.page, "Criar plano"), "Coordenação · período, participantes e revisão coletiva");
  await button(marina.page, "Criar plano").click();
  await marina.page.getByRole("heading", { name: planTitle, exact: true }).waitFor();
  const planId = new URL(marina.page.url()).pathname.split("/").at(-1)!;
  const detailPath = route + "/" + planId;
  const actionPath = base + detailPath + "/actions";
  assert.equal((await outsider.request("GET", base + detailPath)).status(), 404);
  assert.deepEqual((await outsider.api("GET", base + route)).items, []);
  const foreign = await outsider.api("POST", "/organizations", { name: "Organização alheia ao plano" });
  const foreignBase = "/organizations/" + foreign.organization.id;
  const foreignConfig = await outsider.api("GET", foreignBase + "/administration/settings");
  await outsider.api("PUT", foreignBase + "/administration/settings", {
    settings: { ...foreignConfig.settings, modules: { ...foreignConfig.settings.modules, goals: true } },
  }, foreignConfig.version);
  assert.equal((await outsider.request("GET", foreignBase + detailPath)).status(), 404);

  async function send(person: Actor, title: string, recipient: Actor, originType: string, rule: string, required = true) {
    const page = person.page;
    await button(page, "Nova proposta").click();
    await page.getByLabel("Origem", { exact: true }).selectOption(originType);
    await page.getByLabel("Quem responde").selectOption(id(recipient));
    await page.getByLabel("Tipo de resposta").selectOption(rule);
    await page.getByLabel("Indispensável para o plano").setChecked(required);
    await page.getByLabel("Título da proposta").fill(title);
    await page.getByLabel("Resultado ou entrega esperada").fill("Publicar resultado e evidência de verificação.");
    await page.getByLabel("Apoio ou capacidade combinada").fill("Duas horas de apoio na semana.");
    await page.getByLabel("Prazo", { exact: true }).fill("2027-05-16");
    await button(page, "Enviar proposta").click();
    await item(person, title).waitFor();
  }
  await send(marina, "Pilotar a automação da triagem", davi, "DIRECTION", "ACCEPT");
  await send(marina, "Liberar capacidade de validação", nina, "PARTNERSHIP", "CAPACITY");
  await send(marina, "Validar o roteiro com o time", lia, "DIRECTION", "ACKNOWLEDGE");
  assert.equal(await button(marina.page, "Enviar para revisão coletiva").isEnabled(), false);
  const initial = await planRead();
  const pilot = initial.items.find((entry) => entry.recipientId === id(davi))!;
  const cap = initial.items.find((entry) => entry.recipientId === id(nina))!;
  assert.equal(pilot.goalId, goal.id);
  assert.equal((await planRead(davi)).items.length, 1);
  assert.equal((await outsider.request("POST", actionPath, { action: "CONFIRM", itemId: pilot.id, offerVersion: 1, note: "" })).status(), 404);
  assert.equal((await helena.request("POST", actionPath, { action: "CONFIRM", itemId: pilot.id, offerVersion: 1, note: "" })).status(), 404);
  assert.equal((await marina.request("POST", actionPath, { action: "SUBMIT", version: initial.version })).status(), 422);
  assert.equal((await nina.request("POST", actionPath, { action: "CONFIRM", itemId: cap.id, offerVersion: 1, note: "" })).status(), 422);

  await davi.go(route + "?minhas=1");
  const inbox = davi.page.getByRole("button", { name: /Plano de atendimento e tecnologia/ });
  await shot(davi, inbox, "Tecnologia · pendência em Minhas ações");
  await inbox.click();
  await Promise.all([nina.go(detailPath), lia.go(detailPath)]);
  const pilotCard = item(davi, "Pilotar a automação da triagem");
  await pilotCard.getByRole("button", { name: "Contrapropor" }).click();
  await pilotCard.getByLabel("Prazo", { exact: true }).fill("2027-05-26");
  await pilotCard.getByLabel("Motivo").fill("Entregar primeiro um piloto com a capacidade disponível.");
  await shot(davi, pilotCard.getByRole("button", { name: "Enviar nova versão" }), "Tecnologia · contraproposta de prazo");
  await Promise.all([
    pilotCard.getByRole("button", { name: "Enviar nova versão" }).click(),
    submitReply(item(nina, "Liberar capacidade de validação"), "Autorizar capacidade", "Manter uma manhã de validação na quarta."),
    submitReply(item(lia, "Validar o roteiro com o time"), "Registrar ciência"),
  ]);
  await davi.page.getByText("Antes · 16/05/2027", { exact: true }).waitFor();
  await lia.page.getByText("Ciência registrada", { exact: true }).waitFor();
  await nina.page.getByText("Capacidade autorizada", { exact: true }).waitFor();
  assert.equal((await davi.request("POST", actionPath, { action: "CONFIRM", itemId: pilot.id, offerVersion: 1, note: "" })).status(), 409);
  await send(lia, "Melhorar o registro de fila", marina, "TEAM", "ACCEPT", false);

  await marina.go(detailPath);
  const moved = item(marina, "Pilotar a automação da triagem");
  await shot(marina, moved.getByText("Antes · 16/05/2027", { exact: true }), "Coordenação · comparação das versões e respostas em paralelo");
  await submitReply(moved, "Aceitar proposta");
  await submitReply(item(marina, "Melhorar o registro de fila"), "Aceitar proposta");
  await button(marina.page, "Enviar para revisão coletiva").click();
  await marina.page.getByRole("heading", { name: "Revisão coletiva · rodada 1" }).waitFor();
  await Promise.all([helena.go(detailPath), clara.go(detailPath)]);
  await button(helena.page, "Aprovar plano").click();
  await helena.page.getByText("Aprovou", { exact: true }).waitFor();
  assert.equal((await planRead()).state, "REVIEW");
  await button(clara.page, "Devolver para ajustes").click();
  await clara.page.getByLabel("O que precisa mudar?").fill("Registrar a cobertura da triagem durante o piloto.");
  await shot(clara, button(clara.page, "Devolver para negociação"), "Revisão coletiva · devolução com motivo");
  await button(clara.page, "Devolver para negociação").click();
  await clara.page.getByText("Em negociação", { exact: true }).waitFor();
  assert.equal((await planRead()).reviews[0]?.decisions.length, 2);
  await marina.go(detailPath);
  const adjust = item(marina, "Validar o roteiro com o time");
  await adjust.getByRole("button", { name: "Propor ajuste" }).click();
  await adjust.getByLabel("Apoio ou capacidade combinada").fill("Cobertura da triagem no turno da manhã.");
  await adjust.getByLabel("Motivo").fill("Cobertura detalhada na revisão coletiva.");
  await adjust.getByRole("button", { name: "Enviar nova versão" }).click();
  await lia.go(detailPath);
  await submitReply(item(lia, "Validar o roteiro com o time"), "Registrar ciência");
  await lia.page.getByText("Ciência registrada", { exact: true }).waitFor();

  await marina.go(detailPath);
  await button(marina.page, "Enviar para revisão coletiva").click();
  await marina.page.getByRole("heading", { name: "Revisão coletiva · rodada 2" }).waitFor();
  await Promise.all([helena.go(detailPath), clara.go(detailPath)]);
  assert.equal((await planRead()).reviews[1]?.decisions.length, 0);
  await shot(helena, helena.page.getByRole("heading", { name: "Revisão coletiva · rodada 2" }), "Revisão coletiva · nova rodada e votos independentes");
  await Promise.all([button(helena.page, "Aprovar plano").click(), button(clara.page, "Aprovar plano").click()]);
  await waitForPublication(2);
  await marina.page.reload();
  await marina.page.getByText("Acordo vigente · revisão 2", { exact: true }).waitFor();
  await shot(marina, marina.page.getByText("Acordo vigente · revisão 2", { exact: true }), "Acordo vigente · contribuições firmadas");
  const active = await planRead();
  assert.equal(active.state, "ACTIVE");
  assert.equal(active.reviews[1].items.length, 4);
  assert.equal(active.reviews[1].items.find((entry) => entry.itemId === pilot.id)?.terms.dueOn, "2027-05-26");

  await button(marina.page, "Renegociar plano").click();
  await item(marina, "Pilotar a automação da triagem").getByRole("button", { name: "Propor ajuste" }).click();
  const change = item(marina, "Pilotar a automação da triagem");
  await change.getByLabel("Prazo", { exact: true }).fill("2027-06-03");
  await change.getByLabel("Motivo").fill("Dependência da implantação na próxima janela.");
  await change.getByRole("button", { name: "Enviar nova versão" }).click();
  await change.getByText("No acordo vigente · versão 2", { exact: true }).waitFor();
  await change.evaluate((node: Element) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await shot(marina, change, "Renegociação · prazo vigente e nova proposta lado a lado");
  assert.equal((await planRead()).reviews[1].items.find((entry) => entry.itemId === pilot.id)?.terms.dueOn, "2027-05-26");
  await davi.go(detailPath);
  await submitReply(item(davi, "Pilotar a automação da triagem"), "Aceitar proposta");
  await davi.page.getByText("Aceita", { exact: true }).waitFor();
  await marina.go(detailPath);
  await button(marina.page, "Enviar para revisão coletiva").click();
  await marina.page.getByRole("heading", { name: "Revisão coletiva · rodada 3" }).waitFor();
  await Promise.all([helena.go(detailPath), clara.go(detailPath)]);
  await Promise.all([button(helena.page, "Aprovar plano").click(), button(clara.page, "Aprovar plano").click()]);
  await waitForPublication(3);
  await marina.page.reload();
  await marina.page.getByText("Acordo vigente · revisão 3", { exact: true }).waitFor();
  const final = await planRead();
  assert.equal(final.reviews[2].items.find((entry) => entry.itemId === pilot.id)?.terms.dueOn, "2027-06-03");
  assert.equal(final.reviews[1].items.find((entry) => entry.itemId === pilot.id)?.terms.dueOn, "2027-05-26");
  const linkedGoal = await marina.api("GET", base + "/goals/" + goal.id);
  assert.equal(linkedGoal.id, goal.id);
  assert.equal(Number(linkedGoal.keyResults[0].currentValue), 10);
  await davi.go(detailPath);
  await item(davi, "Pilotar a automação da triagem").getByRole("button", { name: "Abrir objetivo vinculado" }).click();
  await davi.page.getByRole("heading", { name: "Reduzir o tempo de resposta", exact: true }).waitFor();
  await davi.page.locator("button.trace-links__link").first().click();
  await davi.page.getByRole("heading", { name: planTitle, exact: true }).waitFor();
  await davi.page.setViewportSize({ width: 390, height: 844 });
  await davi.go(detailPath);
  const mobile = davi.page.getByRole("heading", { name: planTitle, exact: true });
  await mobile.waitFor();
  await davi.page.getByText(/Firmado em \d/).waitFor();
  assert(await davi.page.locator(".goal-contracts").evaluate((node: Element) => node.scrollWidth <= node.clientWidth + 1));
  await shot(davi, mobile, "Celular · acordo, versão e contribuições de Tecnologia");

  // Fixture for the picker only. No synthetic source is ever submitted.
  if (process.env.ORGMAP_ROSTER_STRESS === "1") {
    const endpoint = "**/goals/contracts/structure";
    for (const count of [0, 1, 1000]) {
      const names = ["L".repeat(180), "A", "🦊 Fox", "علي حسن", "Q3-2026_".repeat(21), "山".repeat(42), "Áétê", "<b>Importado</b>"];
      await marina.page.route(endpoint, async (r: any) => {
        const response = await r.fetch(), body = await response.json();
        body.data.refs = Array.from({ length: count }, (_, i) => ({
          kind: "ROLE", id: randomUUID(), parentId: null, name: names[i % names.length] + i,
          people: [{ id: id(davi), name: davi.name }],
        }));
        await r.fulfill({ response, json: body });
      });
      await marina.go(route);
      await button(marina.page, "Novo plano").click();
      if (count) await marina.page.locator(".roster-structure input").nth(1).check();
      else await marina.page.getByText(/Ainda não há funções disponíveis/).waitFor();
      for (const width of [1440, 1280, 1000, 768, 390, 320]) {
        await marina.page.setViewportSize({ width, height: 900 });
        const overflows = await marina.page.evaluate(() =>
          [...document.querySelectorAll(".goal-contracts,.roster-layout,.contract-composer,.contract-roster-row,.roster-preview,.roster-config,.roster-structure,.contract-card,.roster-filter,.contract-list")]
            .filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.className));
        assert.deepEqual(overflows, [], count + " references at " + width + "px");
      }
      if (count) {
        const search = marina.page.getByLabel("Buscar na estrutura");
        await search.fill("abcxyz");
        await marina.page.getByText(/Nenhuma função encontrada/).waitFor();
        if (count > 1) {
          await search.fill("aete");
          await marina.page.locator(".roster-structure .contract-roster-row").first().waitFor();
        }
      }
      await marina.page.unroute(endpoint);
    }
  }
  await writeFile(resolve(output, "evidence.json"), JSON.stringify(evidence, null, 2));
  await writeFile(resolve(output, "index.html"), `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Contratação híbrida · OrgMap</title>
  <style>body{margin:auto;max-width:1400px;padding:28px;font:16px system-ui;background:#f1f7f6;color:#183237}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,510px),1fr));gap:14px}figure{margin:0;border:1px solid #cbdcde;background:white;border-radius:12px;overflow:hidden}img{width:100%;height:auto;display:block}figcaption{padding:10px 14px}</style>
  <h1>Contratação híbrida no OrgMap</h1><p>Passos validados em contas separadas e com dados fictícios.</p><main>${evidence.map(({file,label}) =>
    `<figure><a href="${file}"><img src="${file}" alt="${label}" loading="lazy"></a><figcaption>${label}</figcaption></figure>`).join("")}</main></html>`);
  console.log(`Contratação híbrida validada. ${evidence.length} capturas em ${output}.`);
} catch (error) {
  await writeFile(resolve(output, "falha.txt"), String(error));
  await currentActor?.page.screenshot({ path: resolve(output, "falha.png"), timeout: 2000 }).catch(() => {});
  throw error;
} finally {
  await browser.close();
  await admin.end();
}
