import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const directory = resolve(
  process.env.ORGMAP_BROWSER_OUTPUT ?? ".orgmap/qa/revisao-visual/galeria",
);
const reference = new URL(
  process.env.ORGMAP_PROTOTYPE_URL ??
    "http://127.0.0.1:5291/prototypes/hierarquia/index.html",
);
assert(
  ["localhost", "127.0.0.1"].includes(reference.hostname),
  "Use a instância local dos protótipos.",
);
assert(process.env.ORGMAP_BROWSER_PLAYWRIGHT, "Informe o módulo Playwright.");
const { chromium } = await import(
  pathToFileURL(resolve(process.env.ORGMAP_BROWSER_PLAYWRIGHT)).href
);
const { evidence, failures } = JSON.parse(
  await readFile(resolve(directory, "evidence.json"), "utf8"),
);
const map = await readFile(
  ".orgmap/organograma-cargos-objetivos/jornadas.md",
  "utf8",
);
const journeys = [
  ...map.matchAll(/^### (J\d+) — (.+)\n([\s\S]*?)(?=^### |^## |(?![\s\S]))/gm),
].map(([, id, title, body]) => ({
  id,
  title,
  steps: [...body.matchAll(/^\| ([^|]+) \| \*\*/gm)].map(([, task]) =>
    task.trim(),
  ),
}));
assert.equal(journeys.length, 13);

const views = {
  arvore: "Árvore",
  camadas: "Camadas",
  cargos: "Catálogo de cargos",
  metas: "Objetivos",
  zoom: "Zoom semântico",
  peers: "Lente de pares",
  import: "Importação e conciliação",
  base: "Cargos na Base",
  exposure: "Formal × vivo",
  circles: "Hierarquia em círculos",
  timeline: "Estrutura no tempo",
  me: "A partir de mim",
  practice: "Descrito × praticado",
};
const pairs = {
  J01: [
    ["arvore", null, "A ativação de plugins aparece apenas no produto."],
    ["arvore", "configuration"],
    ["metas", "configuration"],
    [
      "arvore",
      "configuration",
      "A concessão de permissões aparece apenas no produto.",
    ],
    ["arvore"],
  ],
  J02: [
    ["import", null, "O protótipo começa com arquivos já preenchidos."],
    ["import", null, "O mapeamento de colunas é um estado do produto."],
    ["import", "conflict"],
    ["import", "next-conflict"],
    ["import", "resolved"],
    ["zoom", null, "Referência do destino após publicar."],
  ],
  J03: [
    ["cargos"],
    [
      "base",
      "property",
      "A simulação mostra tipos de propriedade. A revisão de impacto é do produto.",
    ],
    ["cargos", "profile"],
    ["base", "record"],
    ["base", "automation"],
  ],
  J04: [
    [
      "arvore",
      null,
      "O protótipo desenha a hierarquia com as unidades já cadastradas.",
    ],
    ["arvore", null, "O formulário de criação de unidade é do produto."],
    ["arvore", null, "O formulário de criação de posição é do produto."],
    ["arvore", "unit", "A revisão da movimentação é do produto."],
  ],
  J05: [
    ["arvore"],
    ["arvore", "people"],
    ["camadas", "vacancies"],
    ["camadas", "layer"],
  ],
  J06: [
    ["peers"],
    ["peers", "span"],
    ["peers"],
    ["peers", "peer", "O compartilhamento por link é do produto."],
  ],
  J07: [
    ["arvore", "unit"],
    ["metas", null, "O formulário de criação é do produto."],
    ["metas", null, "O produto usa seletores de vínculo e desdobramento."],
    ["metas", null, "A revisão antes de criar é do produto."],
  ],
  J08: [
    ["metas", "by-unit"],
    ["metas", "goal"],
    ["metas", "goal", "A persistência da medição é do produto."],
    ["arvore", "goals"],
  ],
  J09: [["me"], ["me", "my-position"], ["me", "manager"], ["me", "other-person"]],
  J10: [
    ["exposure"],
    ["exposure", "flow"],
    ["exposure", "flow"],
    ["exposure", "live", "A abertura da questão na Governança é do produto."],
  ],
  J11: [
    ["timeline"],
    ["timeline", "compare"],
    ["timeline", "proposal"],
    ["timeline", "proposal", "A aplicação por consentimento é do produto."],
  ],
  J12: [
    [
      "practice",
      "answer",
      "O protótipo usa limiar de três. O produto exige cinco respostas para liberar o agregado.",
    ],
    ["practice", "frequency"],
    [
      "practice",
      "extra",
      "O produto guarda o rascunho na aba e reapresenta a contribuição ao voltar.",
    ],
    ["practice", "sent"],
  ],
  J13: [
    ["practice"],
    ["practice"],
    ["practice", "draft"],
    ["practice", "draft", "A decisão e a aplicação oficial são do produto."],
  ],
};

function imagePlan(item) {
  const name = basename(item.image);
  if (name.includes("mobile"))
    return [{ J03: "cargos", J05: "arvore", J08: "metas" }[item.journey]];
  if (name.includes("hierarquia")) return ["metas"];
  if (name.includes("circulos")) return ["circles"];
  if (name.includes("zoom")) return ["zoom", "general"];
  return (
    pairs[item.journey]?.[item.step - 1] ?? [
      pairs[item.journey][0][0],
      null,
      "Referência da jornada.",
    ]
  );
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.ORGMAP_BROWSER_CHROMIUM,
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 1120 },
  locale: "pt-BR",
});
page.setDefaultTimeout(1400);
const button = (name) => page.getByRole("button", { name }).first();
const actions = {
  configuration: () => button("Níveis e objetivos").click(),
  conflict: () => page.locator(".hx-issue").nth(1).click(),
  "next-conflict": () => page.locator(".hx-issue").nth(2).click(),
  resolved: () => button("Aplicar e seguir").click(),
  property: () => button("Propriedade").click(),
  automation: () => button("Automações").click(),
  profile: () => page.locator(".hx-cargo-chip").first().click(),
  record: () =>
    page.locator(".hx-board-card, .hx-btable tbody tr").first().click(),
  unit: () => button(/Operações de Saúde/).click(),
  people: () => button(/^Pessoas/).click(),
  vacancies: () => button("Vagas").click(),
  layer: async () => {
    const layer = button(/Operações de Saúde/);
    await layer.click();
    await layer.click();
  },
  span: () => button(/Reportes|Amplitude|Span/).click(),
  peer: () => page.locator(".hx-rank-row").first().click(),
  "by-unit": () => button("Por unidade").click(),
  goal: () => page.locator(".hx-pillar").first().click(),
  goals: () => button(/^Objetivos/).click(),
  live: () => button("Estrutura viva").click(),
  flow: async () => {
    await actions.live();
    await page.locator(".hx-flowlist button").first().click();
  },
  "my-position": () => button("Abrir a ficha do cargo").click(),
  manager: () => page.locator(".hx-me-map .hx-me-chip").first().click(),
  "other-person": () => page.getByLabel("Ver como").selectOption({ index: 1 }),
  compare: () => button("Comparar").click(),
  proposal: () => button(/Proposta · /).click(),
  general: () => button(/^Mapa/).click(),
  answer: () => button("Como a pessoa responde").click(),
  frequency: async () => {
    await actions.answer();
    await page.getByRole("radio", { name: "Sempre" }).first().click();
  },
  extra: async () => {
    await actions.frequency();
    await page
      .getByPlaceholder("Descreva com suas palavras")
      .fill("Orientar colegas");
    await button(/^Adicionar$/).click();
  },
  sent: async () => {
    await actions.answer();
    for (const option of await page
      .getByRole("radio", { name: "Sempre" })
      .all())
      await option.click();
    await button(/^Enviar$/).click();
  },
  draft: () =>
    button(/Propor na ficha|Rever na ficha/)
      .first()
      .click(),
};

try {
  for (const item of evidence) {
    const [view, action, note] = imagePlan(item);
    await page.setViewportSize(
      item.image.includes("-mobile")
        ? { width: 390, height: 844 }
        : { width: 1440, height: 1120 },
    );
    const url = new URL(reference);
    url.searchParams.set("p", view);
    url.searchParams.set("origem", "0");
    await page.goto(url.href);
    await page
      .locator("main .hx-map > *")
      .first()
      .waitFor({ state: "visible", timeout: 6500 });
    await page.evaluate(() => document.fonts.ready);
    let capturedState = true;
    if (action) {
      try {
        await actions[action]();
      } catch {
        capturedState = false;
      }
    }
    const referenceImage =
      "prototipos/" + item.journey + "/" + basename(item.image);
    await mkdir(resolve(directory, referenceImage, ".."), { recursive: true });
    await page.screenshot({
      path: resolve(directory, referenceImage),
      animations: "disabled",
    });
    item.reference = {
      image: referenceImage,
      view: views[view],
      note: [
        note,
        capturedState
          ? ""
          : "Captura da vista de referência. O estado específico da interação ficou sem par confirmado.",
      ]
        .filter(Boolean)
        .join(" "),
    };
  }
} finally {
  await browser.close();
}

const html = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
const figure = (src, alt, caption) =>
  `<figure><a href="${html(src)}" target="_blank"><img loading="lazy" src="${html(src)}" alt="${html(alt)}"></a><figcaption>${html(caption)}</figcaption></figure>`;
const sections = journeys
  .map(({ id, title, steps }) => {
    const run = evidence.filter((item) => item.journey === id);
    return `<section id="${id}"><header><small>${id} · ${new Set(run.map((item) => item.step)).size}/${steps.length} passos</small><h2>${html(title)}</h2></header>
    ${steps
      .map(
        (task, index) => `<article><h3>${index + 1}. ${html(task)}</h3>
      ${
        run
          .filter((item) => item.step === index + 1)
          .map(
            (item) => `<p>${html(item.observed)}</p><div class="comparison">
        ${figure(item.reference.image, "Protótipo · " + item.reference.view, ["Protótipo · " + item.reference.view, item.reference.note].filter(Boolean).join(" — "))}
        ${figure(item.image, "Produto · " + item.observed, "Produto · execução com API e dados fictícios")}
      </div>`,
          )
          .join("") || "<p>Sem execução confirmada.</p>"
      }
    </article>`,
      )
      .join("")}
    ${failures
      .filter((item) => item.journey === id)
      .map((item) => `<p role="alert">${html(item.error)}</p>`)
      .join("")}
  </section>`;
  })
  .join("");
const nav = journeys
  .map(({ id, title }) => `<a href="#${id}" title="${html(title)}">${id}</a>`)
  .join("");
await writeFile(
  resolve(directory, "comparacao.json"),
  JSON.stringify({ evidence, failures }, null, 2),
);
await writeFile(
  resolve(directory, "index.html"),
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>OrgMap · Protótipos e produto</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:clamp(14px,3vw,44px);max-width:1780px;background:#f2f7f7;color:#183237;font:15px/1.5 system-ui,sans-serif}
h1,h2,h3,p{margin:0}h1{font-size:clamp(25px,3vw,42px);letter-spacing:-.04em;line-height:1.2}h2{margin-top:3px;font-size:25px}h3{font-size:17px}small{color:#0b7077;font-weight:700}
body>header{max-width:800px}p{color:#4c656a;margin-top:8px}nav{position:sticky;top:0;z-index:2;padding:12px 0;display:flex;gap:5px;overflow:auto;background:#f2f7f7}
a{color:#0b7077}nav a{text-decoration:none;border:1px solid #c9dcdc;background:white;border-radius:8px;padding:5px 9px;white-space:nowrap}
section{scroll-margin-top:55px;padding:24px 0;border-top:1px solid #c9dcdc}article{margin-top:20px;padding:16px;background:white;border:1px solid #c9dcdc;border-radius:14px}
.comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}figure{margin:0}img{display:block;width:100%;border:1px solid #c9dcdc;border-radius:8px}
figcaption{font-size:13px;color:#4c656a;padding:7px 0}
@media(max-width:760px){.comparison{grid-template-columns:1fr}}
</style><header><h1>OrgMap · Protótipos e produto</h1><p>${journeys.length} jornadas · ${new Set(evidence.map((item) => item.journey + "/" + item.step)).size} passos registrados · ${evidence.length} pares de telas.</p>
<p>Os protótipos usam a Vértice Saúde e o produto usa o Instituto Horizonte. Quando o protótipo só ilustra a jornada, a legenda indica a diferença. Clique numa imagem para abrir em tamanho original.</p></header>
<nav aria-label="Jornadas">${nav}</nav>${sections}</html>`,
);
console.log(
  `${evidence.length} pares exportados em ${directory}. ${evidence.filter((item) => item.reference.note.includes("ficou sem par")).length} estados de referência sem confirmação.`,
);
