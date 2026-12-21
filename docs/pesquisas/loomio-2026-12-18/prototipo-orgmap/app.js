/* Protótipo clicável do desenho das Deliberações no OrgMap.
   Arquivo estático, sem backend: todo o estado vive na memória da página.
   Dados, votos e pessoas são fictícios. */

const root = document.getElementById("app");
const toastRoot = document.getElementById("toast-root");

const esc = (value = "") =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);

/* ── Ícones (SVG inline, traço) ─────────────────────────────── */

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  structure:
    '<rect x="9" y="3" width="6" height="5" rx="1.5"/><rect x="3" y="16" width="6" height="5" rx="1.5"/><rect x="15" y="16" width="6" height="5" rx="1.5"/><path d="M12 8v3M6 16v-2.5h12V16"/>',
  governance:
    '<path d="M12 3v18M4 21h16M6 7h12M5 7l7-4 7 4M8 7v10M12 7v10M16 7v10"/>',
  chat: '<path d="M21 12a8.5 8.5 0 0 1-8.5 8.5H4l2.3-3.6A8.5 8.5 0 1 1 21 12Z"/><path d="M8 11h8M8 14h5"/>',
  boards:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
  nav_deliberacoes:
    '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m9 12 2 2 4-4"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  trash:
    '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
  play: '<path d="M8 5v14l11-7L8 5Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  message:
    '<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L4 20l1.2-4A8.5 8.5 0 1 1 21 11.5Z"/><path d="M9 10.5h6M9 14h4"/>',
  checagem:
    '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
  aconselhamento:
    '<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L4 20l1.2-4A8.5 8.5 0 1 1 21 11.5Z"/><path d="M9 10.5h6M9 14h4"/>',
  gradiente:
    '<path d="M4 20h16"/><rect x="4" y="13" width="2.4" height="7" rx="1"/><rect x="7.4" y="11" width="2.4" height="9" rx="1"/><rect x="10.8" y="9" width="2.4" height="11" rx="1"/><rect x="14.2" y="7" width="2.4" height="13" rx="1"/><rect x="17.6" y="5" width="2.4" height="15" rx="1"/>',
  proposta:
    '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-4.5"/>',
  adesao:
    '<path d="M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3Zm0 0 4.2-7.1a1.5 1.5 0 0 1 2.8.8V9h4.3a2 2 0 0 1 2 2.4l-1.2 6.4a2 2 0 0 1-2 1.2H7"/>',
  escolha:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m7 9 1.6 1.6L11.5 7M7 15l1.6 1.6L11.5 13"/><path d="M15 9.5h2M15 15.5h2"/>',
  nota: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1L3.2 9.4l6.1-.9L12 3Z"/>',
  pontos:
    '<circle cx="9" cy="9" r="5"/><path d="M15.5 8.2a5 5 0 1 1-6.8 6.3"/>',
  ordem:
    '<path d="M10 6h10M10 12h10M10 18h10"/><path d="m4 5 1.5 1.5L7 5M4 12h2.5L4 15h2.5"/>',
  dot: '<circle cx="12" cy="12" r="4"/>',
};

const icon = (name) => `<span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.dot}</svg></span>`;

/* ── Formatos, grupos e estrutura ───────────────────────────── */

const GROUPS = [
  {
    id: "consultar",
    name: "Consultar o grupo",
    hint: "Temperatura e conselho antes de fechar uma direção.",
  },
  {
    id: "decidir",
    name: "Decidir",
    hint: "Posições e escolhas para fechar um encaminhamento.",
  },
  {
    id: "priorizar",
    name: "Priorizar",
    hint: "Quando há várias opções e é preciso comparar.",
  },
];

const FORMATS = [
  {
    id: "checagem",
    group: "consultar",
    name: "Checagem de rumo",
    badge: "Mais usado",
    tagline: "O termômetro antes da decisão valer.",
    lede: "Uma pergunta leve — “a ideia está no rumo certo?” — com três respostas e espaço para o porquê. Serve para testar um rascunho antes de investir numa decisão formal.",
    when: [
      "Testar um rascunho antes de detalhar uma proposta.",
      "Descobrir perguntas e preocupações cedo.",
      "Comparar o apoio antes e depois de revisar uma ideia.",
    ],
    mechanic: "posicao",
    options: [
      { label: "Parece bom", hint: "O rumo está certo; pode avançar." },
      { label: "Pode melhorar", hint: "A ideia serve, mas falta ajustar algo." },
      { label: "Precisa repensar", hint: "Melhor voltar à conversa antes de avançar." },
    ],
    resultNote:
      "Um gráfico com a distribuição das três respostas. Os motivos importam tanto quanto a contagem: uma preocupação bem fundamentada muda o rumo.",
  },
  {
    id: "aconselhamento",
    group: "consultar",
    name: "Aconselhamento",
    tagline: "Conselho para quem decide — não é votação de aprovação.",
    lede: "Uma pessoa ou equipe é dona da decisão e pede conselho a quem é afetado e a quem tem expertise. Os motivos são a substância; quem decide lê e explica como o conselho pesou.",
    when: [
      "Ouvir quem será afetado antes de decidir.",
      "Reunir experiência de fora do grupo que decide.",
      "Deixar claro que a responsabilidade final é de alguém.",
    ],
    mechanic: "posicao",
    options: [
      { label: "Aconselhar", hint: "Deixe seu conselho para quem decide.", requireReason: true },
      { label: "Sem conselho", hint: "Prefiro não opinar desta vez." },
    ],
    resultNote:
      "Uma leitura dos conselhos por opção, com os motivos em destaque. Não há limiar de aprovação: quem decide lê e explica depois.",
  },
  {
    id: "gradiente",
    group: "consultar",
    name: "Gradiente de concordância",
    tagline: "Oito tons entre o endosso e o veto.",
    lede: "Uma escala de oito posições para quando sim/não esconde a nuance. Mostra endosso entusiástico, ressalvas, desconforto, necessidade de mais conversa e veto.",
    when: [
      "Decisões em que o apoio tem gradações.",
      "Revelar objeções sem transformar tudo em veto.",
      "Fechar uma proposta madura que ainda gera desconforto.",
    ],
    mechanic: "posicao",
    options: [
      { label: "Endosso entusiástico" },
      { label: "Concordo, com pequena ressalva" },
      { label: "Apoio com reservas" },
      { label: "Abstenho" },
      { label: "Preciso de mais conversa" },
      { label: "Não gosto, mas apoio" },
      { label: "Discordo seriamente" },
      { label: "Veto" },
    ],
    resultNote:
      "A distribuição das oito posições numa linha só. O caminho até o consenso aparece: quantos endossam, quantos têm ressalva, quantos precisam conversar.",
  },
  {
    id: "proposta",
    group: "decidir",
    name: "Proposta clássica",
    tagline: "Concordo, abstenho, discordo — direto ao ponto.",
    lede: "A proposta clássica transforma uma afirmação em três posições. É um bom padrão para decisões binárias depois de uma discussão madura.",
    when: [
      "Fechar uma decisão simples e clara.",
      "Registrar a posição do grupo sobre um texto final.",
      "Decidir algo que já foi suficientemente discutido.",
    ],
    mechanic: "posicao",
    options: [
      { label: "Concordo", hint: "Sou a favor e pode seguir." },
      { label: "Abstenho", hint: "Não me oponho, mas não voto." },
      { label: "Discordo", hint: "Tenho uma objeção ou não concordo." },
    ],
    resultNote:
      "Três barras e uma leitura direta: o grupo apoia, tolera ou rejeita. Os motivos ajudam a entender o que ajustar.",
  },
  {
    id: "adesao",
    group: "decidir",
    name: "Adesão",
    tagline: "Quem topa? Aceito ou recuso.",
    lede: "Um formato simples de adesão: aceitar ou recusar uma iniciativa, lista ou compromisso.",
    when: [
      "Confirmar quem participa de uma ação.",
      "Listar nomes para uma iniciativa ou tarefa.",
      "Fechar um compromisso simples e explícito.",
    ],
    mechanic: "posicao",
    options: [
      { label: "Aceito", hint: "Topo e me compromisso." },
      { label: "Recuso", hint: "Não topo desta vez." },
    ],
    resultNote:
      "A contagem de quem aceita e de quem recusa; sem limiar embutido — quem lançou lê e decide o próximo passo.",
  },
  {
    id: "escolha",
    group: "decidir",
    name: "Múltipla escolha",
    tagline: "Selecione opções e conte adesão.",
    lede: "Uma pergunta com várias alternativas para marcar uma ou mais opções. Serve para medir adesão a cada alternativa com clareza.",
    when: [
      "Escolher prioridades de uma lista.",
      "Comparar alternativas com adesão variável.",
      "Consultar o grupo quando uma escolha múltipla basta.",
    ],
    mechanic: "escolha",
    options: [
      { label: "Onboarding de novos membros" },
      { label: "Ritmo de reuniões" },
      { label: "Clareza de papéis" },
      { label: "Retrospectiva dos círculos" },
    ],
    min: 1,
    max: 2,
    resultNote:
      "Cada opção recebe uma contagem e uma porcentagem das seleções; o total de seleções aparece à parte.",
  },
  {
    id: "nota",
    group: "priorizar",
    name: "Nota em escala",
    tagline: "Quão forte é o apoio a cada opção?",
    lede: "Cada pessoa dá uma nota a cada alternativa. Serve para comparar a intensidade de preferência, não só sim ou não.",
    when: [
      "Priorizar alternativas com nuance.",
      "Medir a força do apoio a cada opção.",
      "Comparar ideias que não se excluem.",
    ],
    mechanic: "nota",
    options: [
      { label: "Onboarding de novos membros" },
      { label: "Ritmo de reuniões" },
      { label: "Clareza de papéis" },
    ],
    scale: [0, 10],
    resultNote:
      "Nota média, soma de pontos e quantidade de votos por opção — quem é mais forte e mais consensual.",
  },
  {
    id: "pontos",
    group: "priorizar",
    name: "Distribuição de pontos",
    tagline: "Prioridade é escolha: dar pontos a uma opção tira de outra.",
    lede: "Cada pessoa distribui um orçamento de pontos entre as opções. O limite força o grupo a priorizar de verdade.",
    when: [
      "Priorizar um orçamento ou lista de projetos.",
      "Reduzir muitas ideias às três principais.",
      "Decidir onde concentrar energia e recursos.",
    ],
    mechanic: "pontos",
    options: [
      { label: "Sustentabilidade" },
      { label: "Onboarding" },
      { label: "Ritmo de reuniões" },
      { label: "Clareza de papéis" },
    ],
    budget: 10,
    resultNote:
      "Pontos somados por opção e porcentagem do orçamento; as preferências mais fortes aparecem com nitidez.",
  },
  {
    id: "ordem",
    group: "priorizar",
    name: "Ordem de preferência",
    tagline: "A ordem de preferência do grupo em um placar.",
    lede: "Cada pessoa ordena todas as opções. O placar combina a ordem de todo mundo para revelar a preferência do grupo.",
    when: [
      "Ranquear alternativas quando não há um vencedor claro.",
      "Conhecer a ordem completa de preferência.",
      "Escolher uma sequência de prioridades.",
    ],
    mechanic: "ordem",
    options: [{ label: "Produto" }, { label: "Comunidade" }, { label: "Sustentabilidade" }],
    resultNote:
      "Placar com pontos por posição; a primeira opção é a que o grupo mais coloca no topo.",
  },
];

const byFormat = (id) => FORMATS.find((f) => f.id === id);
const groupOf = (fmt) => GROUPS.find((g) => g.id === fmt.group);

const STRUCTURE = {
  org: { id: "org", name: "Organização inteira", type: "Organização", parent: null, count: 34 },
  operacoes: { id: "operacoes", name: "Operações", type: "Círculo", parent: "org", count: 12 },
  suporte: { id: "suporte", name: "Suporte", type: "Subcírculo", parent: "operacoes", count: 5 },
  infra: { id: "infra", name: "Infraestrutura", type: "Subcírculo", parent: "operacoes", count: 4 },
  produto: { id: "produto", name: "Produto", type: "Círculo", parent: "org", count: 9 },
  comunidade: { id: "comunidade", name: "Comunidade", type: "Círculo", parent: "org", count: 6 },
  cuidado: { id: "cuidado", name: "Cuidado", type: "Círculo", parent: "org", count: 4 },
};
const STRUCTURE_ORDER = ["operacoes", "suporte", "infra", "produto", "comunidade", "cuidado"];

const childrenOf = (id) =>
  Object.values(STRUCTURE).filter((node) => node.parent === id);

function eligibleCount(target, includeChildren) {
  const node = STRUCTURE[target];
  if (!node) return 0;
  if (target === "org") return node.count;
  if (!includeChildren) return node.count;
  return node.count + childrenOf(target).reduce((sum, child) => sum + eligibleCount(child.id, true), 0);
}

const ELIGIBLE_POOL = [
  "Ana", "Bruno", "Carla", "Diego", "Eva", "Felipe", "Gabriela", "Henrique",
  "Iara", "João", "Katia", "Lucas", "Marina", "Nuno", "Olga", "Pedro",
  "Quitéria", "Rafael", "Sofia", "Tiago", "Ulisses", "Vera", "Wagner", "Xênia",
  "Yuri", "Zélia", "Ravi", "Caio", "Ísis", "Davi", "Lia", "Téo", "Bia", "Nina",
  "Alice", "Murilo", "Clara", "Otávio", "Luzia", "Bento",
];

function eligiblePeople(target, includeChildren) {
  const total = eligibleCount(target, includeChildren);
  const offset = target === "org" ? 0 : (STRUCTURE_ORDER.indexOf(target) + 1) * 3;
  return Array.from({ length: total }, (_, index) => ELIGIBLE_POOL[(offset + index) % ELIGIBLE_POOL.length]);
}

function nodeDepth(id) {
  let depth = 0;
  let parent = STRUCTURE[id].parent;
  while (parent && parent !== "org") {
    depth += 1;
    parent = STRUCTURE[parent].parent;
  }
  return depth;
}

function targetName(target) {
  if (target === "org") return "Organização inteira";
  return STRUCTURE[target]?.name || "Organização inteira";
}

function targetDisplay(target, includeChildren = true) {
  if (target === "org") return "Organização inteira";
  const node = STRUCTURE[target];
  if (!node) return "Organização inteira";
  const hasKids = childrenOf(node.id).length > 0;
  return `${node.type} ${node.name}${includeChildren && hasKids ? " + subcírculos" : ""}`;
}

/* ── Utilitários de dados ───────────────────────────────────── */

const cloneOptions = (fmt) =>
  fmt.options.map((option, index) => ({
    key: "o" + (index + 1),
    label: option.label,
    hint: option.hint || "",
    requireReason: Boolean(option.requireReason),
  }));

const clone = (value) => JSON.parse(JSON.stringify(value));

const SEED_NAMES = [
  "Ana", "Bruno", "Carla", "Diego", "Eva", "Felipe", "Gabriela", "Henrique",
  "Iara", "João", "Katia", "Lucas", "Marina", "Nuno", "Olga", "Pedro",
  "Quitéria", "Rafael", "Sofia", "Tiago", "Ulisses", "Vera", "Wagner", "Xênia",
  "Yuri", "Zélia",
];
const SEED_REASONS = [
  "Faz sentido para o que a gente combinou.",
  "Falta combinar como isso funciona na prática.",
  "Prefiro ajustar antes de avançar.",
  "Consigo apoiar, com uma ressalva.",
  "Isso destrava o próximo passo.",
];

function allocateCounts(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const counts = weights.map((w) => Math.floor((w / sum) * total));
  let remainder = total - counts.reduce((a, b) => a + b, 0);
  for (let index = 0; remainder > 0; index = (index + 1) % counts.length) {
    counts[index] += 1;
    remainder -= 1;
  }
  return counts;
}

function demoBallots(fmt, options, eligible, config = {}) {
  const count = Math.min(SEED_NAMES.length, Math.max(4, Math.round(eligible * 0.58)));
  const ballots = [];
  const push = (index, response) => {
    ballots.push({
      memberId: "seed-" + index,
      name: SEED_NAMES[index % SEED_NAMES.length],
      response,
    });
  };

  if (fmt.mechanic === "posicao") {
    const weights =
      options.length === 2
        ? [0.68, 0.32]
        : options.length === 3
          ? [0.56, 0.29, 0.15]
          : options.map((_, index) => 1 / Math.pow(index + 1, 1.35));
    const counts = allocateCounts(count, weights);
    let index = 0;
    counts.forEach((amount, optionIndex) => {
      for (let k = 0; k < amount; k += 1) {
        const response = { option: options[optionIndex].key };
        if ((optionIndex > 0 || index % 7 === 3) && index % 3 !== 0) {
          response.reason = SEED_REASONS[index % SEED_REASONS.length];
        }
        push(index, response);
        index += 1;
      }
    });
  } else if (fmt.mechanic === "escolha") {
    const max = Math.min(config.max ?? fmt.max ?? 2, options.length);
    const min = Math.max(1, config.min ?? fmt.min ?? 1);
    for (let index = 0; index < count; index += 1) {
      const raw = [
        options[index % options.length].key,
        options[(index + 1) % options.length].key,
      ];
      const unique = [...new Set(raw.filter(Boolean))].slice(0, Math.max(min, Math.min(max, 2)));
      push(index, { choices: unique });
    }
  } else if (fmt.mechanic === "nota") {
    const min = config.scaleMin ?? fmt.scale?.[0] ?? 0;
    const max = config.scaleMax ?? fmt.scale?.[1] ?? 10;
    const span = max - min;
    const bases = [0.82, 0.64, 0.46, 0.38];
    for (let index = 0; index < count; index += 1) {
      const scores = {};
      options.forEach((option, optionIndex) => {
        const variation = ((index % 5) - 2) * 0.04;
        const raw = bases[optionIndex % bases.length] + variation;
        const clamped = Math.max(0, Math.min(1, raw));
        scores[option.key] = Math.round(min + clamped * span);
      });
      push(index, { scores });
    }
  } else if (fmt.mechanic === "pontos") {
    const budget = config.budget ?? fmt.budget ?? 10;
    const weights =
      options.length === 4 ? [0.4, 0.3, 0.2, 0.1] : options.map((_, i) => 1 / (i + 1));
    for (let index = 0; index < count; index += 1) {
      const shiftedWeights = weights.map((w, i) => weights[(i + index) % weights.length]);
      const allocated = allocateCounts(budget, shiftedWeights);
      const points = {};
      options.forEach((option, optionIndex) => {
        points[option.key] = allocated[optionIndex] ?? 0;
      });
      push(index, { points });
    }
  } else if (fmt.mechanic === "ordem") {
    const total = options.length;
    for (let index = 0; index < count; index += 1) {
      const order = options.map((_, i) => options[(i + index) % total].key);
      push(index, { order });
    }
  }
  return ballots;
}

function createDelib(id, formatId, data) {
  const fmt = byFormat(formatId);
  const options = cloneOptions(fmt);
  const delib = {
    id,
    formatId,
    title: "",
    context: "",
    options,
    target: "org",
    includeChildren: true,
    status: "open",
    deadline: "",
    createdBy: "Ana",
    createdLabel: "18 dez",
    origin: null,
    outcome: null,
    config: {
      reasonRequired: fmt.config?.reason === "REQUIRED",
      min: fmt.min ?? 1,
      max: fmt.max ?? Math.min(2, options.length),
      scaleMin: fmt.scale?.[0] ?? 0,
      scaleMax: fmt.scale?.[1] ?? 10,
      budget: fmt.budget ?? 10,
    },
    ...data,
  };
  delib.options = data.options || options;
  delib.eligible = eligibleCount(delib.target, delib.includeChildren);
  delib.ballots = data.ballots || (delib.status === "draft" ? [] : demoBallots(fmt, delib.options, delib.eligible, delib.config));
  return delib;
}

/* ── Estado ─────────────────────────────────────────────────── */

let idSeq = 0;

const state = {
  listTab: "open",
  viewer: "ravi",
  viewerVotes: { ravi: {}, observer: {} },
  myVotes: {},
  voteDrafts: {},
  editingVote: {},
  outcomeDrafts: {},
  draft: null,
  confirmClose: null,
  targetOpen: false,
  eligibleOpen: false,
  notifOpen: false,
  notifTab: "bell",
  shareDelib: null,
  channelDraft: "",
  activeChannel: "operacoes",
  deliberations: [],
  messages: [],
  notifications: [],
};

state.deliberations = [
  createDelib("d-pos", "checagem", {
    title: "Novo horário da assembleia geral: quintas, 19h",
    context:
      "A assembleia de quinta está esvaziando e o horário das 18h não funciona para quem sai do trabalho. A proposta é passar para quintas às 19h, com um encontro online por mês.",
    target: "org",
    includeChildren: true,
    status: "open",
    deadline: "2026-12-22T18:00",
    createdBy: "Ana",
    createdLabel: "18 dez",
    origin: { channel: "operacoes" },
    config: { reasonRequired: false, min: 1, max: 2, scaleMin: 0, scaleMax: 10, budget: 10 },
  }),
  createDelib("d-choose", "escolha", {
    title: "Quais pautas priorizar no próximo trimestre?",
    context:
      "O círculo de Operações fechou o trimestre com quatro frentes abertas. Marque até duas que devem concentrar energia primeiro.",
    target: "operacoes",
    includeChildren: true,
    status: "open",
    deadline: "2026-12-24T18:00",
    createdBy: "Ravi",
    createdLabel: "17 dez",
    config: { reasonRequired: false, min: 1, max: 2, scaleMin: 0, scaleMax: 10, budget: 10 },
  }),
  createDelib("d-closed", "proposta", {
    title: "Aprovar o encontro de dezembro online",
    context:
      "Com a agenda apertada e parte do grupo fora da cidade, a proposta é fazer o encontro de dezembro online, em 12 de dezembro, às 19h.",
    target: "org",
    includeChildren: true,
    status: "closed",
    deadline: "2026-12-15T18:00",
    createdBy: "Ana",
    createdLabel: "10 dez",
    outcome: {
      content: "Ficou decidido: o encontro de dezembro será online, em 12 de dezembro, às 19h.",
      reviewAt: "2027-01-15",
    },
    config: { reasonRequired: false, min: 1, max: 2, scaleMin: 0, scaleMax: 10, budget: 10 },
  }),
  createDelib("d-prazo", "escolha", {
    title: "Formato da retrospectiva anual",
    context:
      "O grupo precisa fechar como será a retrospectiva deste ano. As três opções foram levantadas na última reunião; a votação venceu antes de alguém consolidar o encerramento.",
    options: [
      { key: "o1", label: "Online, em duas tardes", hint: "", requireReason: false },
      { key: "o2", label: "Presencial, um dia inteiro", hint: "", requireReason: false },
      { key: "o3", label: "Híbrida, com facilitação", hint: "", requireReason: false },
    ],
    target: "operacoes",
    includeChildren: true,
    status: "open",
    deadline: "2026-12-15T18:00",
    createdBy: "Ravi",
    createdLabel: "8 dez",
    config: { reasonRequired: false, min: 1, max: 1, scaleMin: 0, scaleMax: 10, budget: 10 },
  }),
  createDelib("d-draft", "ordem", {
    title: "Prioridade das frentes do semestre",
    context: "Rascunho para ordenar as frentes de Produto, Comunidade e Sustentabilidade.",
    target: "org",
    includeChildren: true,
    status: "draft",
    createdBy: "Ravi",
    createdLabel: "19 dez",
  }),
];

state.viewerVotes = { ravi: state.myVotes, observer: {} };
state.notifications = [
  {
    id: "n-open",
    kind: "opened",
    delibId: "d-pos",
    title: "Nova deliberação aberta",
    body: "Checagem de rumo · Novo horário da assembleia geral: quintas, 19h. Falta o seu voto.",
    meta: "há 2 min · #operações",
    read: false,
  },
  {
    id: "n-prazo",
    kind: "deadline",
    delibId: "d-prazo",
    title: "Prazo vencido",
    body: "A votação “Formato da retrospectiva anual” venceu. O resultado já está fechado; consolide e publique o resultado.",
    meta: "há 1 h · para quem criou ou Owner",
    read: false,
  },
  {
    id: "n-outcome",
    kind: "outcome",
    delibId: "d-closed",
    title: "Resultado publicado",
    body: "Proposta clássica · Aprovar o encontro de dezembro online. Veja o resultado e o que foi decidido.",
    meta: "ontem",
    read: false,
  },
];

state.messages = [
  { id: "m1", author: "Ana", color: "teal", time: "10:42", text: "Gente, a assembleia de quinta está esvaziando. Podemos decidir o novo horário por aqui?" },
  { id: "m2", author: "Bruno", color: "slate", time: "10:45", text: "Quinta às 19h funciona melhor para quem sai do trabalho. Terça eu não consigo." },
  { id: "m3", author: "Carla", color: "rust", time: "10:46", text: "Podemos testar a proposta com o grupo antes de fechar.", sourceForDelib: true },
  { id: "p-pos", type: "deliberation", delibId: "d-pos", author: "Ana", time: "10:47" },
  { id: "m4", author: "Bruno", color: "slate", time: "11:03", text: "Boa. E o encontro de dezembro? Já fechou, né?" },
  { id: "p-closed", type: "deliberation", delibId: "d-closed", author: "Ana", time: "11:04" },
];

/* ── Apuração ───────────────────────────────────────────────── */

const getDelib = (id) => state.deliberations.find((d) => d.id === id);

function allBallots(d) {
  if (d.status === "draft") return [];
  const ballots = [...(d.ballots || [])];
  if (state.myVotes[d.id]) {
    ballots.push({ memberId: "me", name: "Você", response: state.myVotes[d.id] });
  }
  return ballots;
}

function percentages(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total) return weights.map(() => 0);
  const raw = weights.map((w) => (w / total) * 100);
  const floors = raw.map((v) => Math.floor(v));
  let remainder = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; remainder > 0; i = (i + 1) % order.length) {
    floors[order[i].index] += 1;
    remainder -= 1;
  }
  return floors;
}

function tallyBallots(fmt, options, ballots, config = {}) {
  const result = { mechanic: fmt.mechanic, totalBallots: ballots.length, options: [], reasons: [] };

  if (fmt.mechanic === "posicao") {
    const counts = options.map((o) => ballots.filter((b) => b.response.option === o.key).length);
    const pcts = percentages(counts);
    result.options = options.map((o, i) => {
      const pct = pcts[i];
      return { ...o, count: counts[i], pct, value: `${counts[i]} · ${pct}%` };
    });
    result.reasons = ballots
      .filter((b) => b.response.reason && b.response.reason.trim())
      .map((b) => ({
        name: b.name,
        reason: b.response.reason.trim(),
        option: options.find((o) => o.key === b.response.option)?.label || "",
      }));
  } else if (fmt.mechanic === "escolha") {
    const counts = options.map(
      (o) => ballots.filter((b) => (b.response.choices || []).includes(o.key)).length,
    );
    const totalSelections = counts.reduce((a, b) => a + b, 0);
    const pcts = percentages(counts);
    result.totalSelections = totalSelections;
    result.options = options.map((o, i) => {
      const pct = pcts[i];
      return { ...o, count: counts[i], pct, value: `${counts[i]} · ${pct}%` };
    });
  } else if (fmt.mechanic === "nota") {
    const min = config.scaleMin ?? 0;
    const max = config.scaleMax ?? 10;
    const span = max - min || 1;
    result.options = options.map((o) => {
      const values = ballots.map((b) => Number(b.response.scores?.[o.key] ?? 0));
      const sum = values.reduce((a, b) => a + b, 0);
      const mean = values.length ? Math.round((sum / values.length) * 10) / 10 : 0;
      const pct = Math.max(0, Math.min(100, Math.round(((mean - min) / span) * 100)));
      return { ...o, mean, sum, voters: values.length, pct, value: `${mean} · ${sum} pts` };
    });
  } else if (fmt.mechanic === "pontos") {
    const sums = options.map((o) =>
      ballots.reduce((sum, b) => sum + Number(b.response.points?.[o.key] ?? 0), 0),
    );
    const total = sums.reduce((a, b) => a + b, 0);
    const pcts = percentages(sums);
    result.totalPoints = total;
    result.options = options.map((o, i) => {
      const pct = pcts[i];
      return { ...o, points: sums[i], pct, value: `${sums[i]} pts · ${pct}%` };
    });
  } else if (fmt.mechanic === "ordem") {
    const points = Object.fromEntries(options.map((o) => [o.key, 0]));
    ballots.forEach((b) => {
      (b.response.order || []).forEach((key, index) => {
        if (key in points) points[key] += options.length - index;
      });
    });
    const total = Object.values(points).reduce((a, b) => a + b, 0);
    const pcts = percentages(options.map((o) => points[o.key]));
    result.totalPoints = total;
    result.options = options.map((o, i) => {
      const pct = pcts[i];
      return { ...o, points: points[o.key], pct, value: `${points[o.key]} pts · ${pct}%` };
    });
  }
  return result;
}

function tally(d) {
  return tallyBallots(byFormat(d.formatId), d.options, allBallots(d), d.config);
}

/* ── Helpers de render ──────────────────────────────────────── */

function toast(message, tone = "default") {
  const node = document.createElement("div");
  node.className = "toast" + (tone === "error" ? " toast--error" : "");
  node.textContent = message;
  toastRoot.appendChild(node);
  setTimeout(() => {
    node.style.opacity = "0";
    node.style.transition = "opacity .2s";
    setTimeout(() => node.remove(), 220);
  }, 2400);
}

const PROTO_NOW = new Date("2026-12-19T12:00:00");
const isExpired = (d) =>
  d.status === "open" && Boolean(d.deadline) && new Date(d.deadline) <= PROTO_NOW;
const isClosedLike = (d) => d.status === "closed" || isExpired(d);

function isEligible(d) {
  if (state.viewer === "observer") return d.target === "org" || d.target === "produto";
  return true;
}

function switchViewer(next) {
  if (state.viewer === next) return;
  state.viewerVotes[state.viewer] = state.myVotes;
  state.viewer = next;
  state.myVotes = state.viewerVotes[next] || {};
  state.voteDrafts = {};
  state.editingVote = {};
  state.shareDelib = null;
  state.confirmClose = null;
}

const unreadNotifications = () => state.notifications.filter((n) => !n.read).length;
const getNotification = (id) => state.notifications.find((n) => n.id === id);

function statusMeta(d) {
  if (d.status === "draft") return { label: "Rascunho", tone: "draft" };
  if (d.status === "closed") return { label: "Encerrada", tone: "closed" };
  if (isExpired(d)) return { label: "Encerrada por prazo", tone: "expired" };
  return { label: "Aberta", tone: "open" };
}

function fmtDeadline(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const day = date.getDate();
  const month = months[date.getMonth()];
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month}, ${hh}h${mm === "00" ? "" : mm}`;
}

function voteSummary(d, response) {
  const fmt = byFormat(d.formatId);
  if (!response) return "";
  if (fmt.mechanic === "posicao") {
    return d.options.find((o) => o.key === response.option)?.label || "Voto registrado";
  }
  if (fmt.mechanic === "escolha") {
    return (response.choices || [])
      .map((key) => d.options.find((o) => o.key === key)?.label)
      .filter(Boolean)
      .join(" · ");
  }
  if (fmt.mechanic === "nota") return "Notas registradas";
  if (fmt.mechanic === "pontos") {
    const sum = Object.values(response.points || {}).reduce((a, b) => a + Number(b), 0);
    return `${sum} ponto${sum === 1 ? "" : "s"} distribuído${sum === 1 ? "" : "s"}`;
  }
  if (fmt.mechanic === "ordem") return "Ordem registrada";
  return "Voto registrado";
}

/* ── Mini previews do catálogo ──────────────────────────────── */

function miniPreview(fmt) {
  switch (fmt.id) {
    case "checagem":
      return `<div class="pv-stack"><span style="width:55%;background:#0B7077"></span><span style="width:30%;background:#C08A2B"></span><span style="width:15%;background:#B54D35"></span></div>
        <div class="pv-legend"><span><i style="background:#0B7077"></i>Parece bom</span><span><i style="background:#C08A2B"></i>Pode melhorar</span><span><i style="background:#B54D35"></i>Repensar</span></div>`;
    case "aconselhamento":
      return `<div class="pv-chips"><span class="pv-chip is-fill">${icon("chat")} Aconselhar</span><span class="pv-chip">Sem conselho</span></div>
        <div class="pv-quote">“Olha o subsídio de folgas antes de fechar.”</div>
        <div class="pv-foot">3 conselhos · 1 abstenção</div>`;
    case "gradiente":
      return `<div class="pv-grad">${["#0B7077", "#2A7E7E", "#5F8F72", "#8D9960", "#B89645", "#B57E3B", "#B25E36", "#9B4535"]
        .map((color, i) => `<span style="height:${[65, 80, 95, 60, 75, 55, 40, 25][i]}%;background:${color}"></span>`)
        .join("")}</div>
        <div class="pv-legend pv-legend--between"><span>Endosso</span><span>Veto</span></div>`;
    case "proposta":
      return `<div class="pv-tri">
        <span class="pv-tri-item"><b>72%</b><span class="pv-tri-track"><i style="height:72%"></i></span></span>
        <span class="pv-tri-item"><b>12%</b><span class="pv-tri-track"><i style="height:12%"></i></span></span>
        <span class="pv-tri-item"><b>16%</b><span class="pv-tri-track"><i style="height:16%"></i></span></span>
      </div>
      <div class="pv-legend pv-legend--between"><span>Concordo</span><span>Abstenho</span><span>Discordo</span></div>`;
    case "adesao":
      return `<div class="pv-chips"><span class="pv-chip is-fill">${icon("check")} Aceito · 18</span><span class="pv-chip">${icon("x")} Recuso · 4</span></div>
        <div class="pv-foot">22 de 34 responderam</div>`;
    case "escolha":
      return `<div class="pv-check"><span class="pv-check-row"><i class="pv-box is-on"></i>Onboarding de novos membros</span><span class="pv-check-row"><i class="pv-box is-on"></i>Clareza de papéis</span><span class="pv-check-row"><i class="pv-box"></i>Ritmo de reuniões</span></div>
        <div class="pv-foot">Escolha de 1 a 2 opções</div>`;
    case "nota":
      return `<div class="pv-score"><span><b>Onboarding</b><i style="width:82%"></i><em>8,4</em></span><span><b>Ritmo</b><i style="width:61%"></i><em>6,1</em></span><span><b>Papéis</b><i style="width:42%"></i><em>4,2</em></span></div>`;
    case "pontos":
      return `<div class="pv-dots"><span>${Array(5).fill('<i class="pv-token"></i>').join("")}</span><span>${Array(3).fill('<i class="pv-token pv-token--alt"></i>').join("")}</span><span>${Array(2).fill('<i class="pv-token pv-token--mut"></i>').join("")}</span></div>
        <div class="pv-foot">10 pontos por pessoa</div>`;
    case "ordem":
      return `<div class="pv-order"><span><i>1</i>Produto</span><span><i>2</i>Comunidade</span><span><i>3</i>Sustentabilidade</span></div>`;
    default:
      return "";
  }
}

/* ── Blocos de resultado e voto ─────────────────────────────── */

function barRows(result, options = {}) {
  let items = result.options;
  const limit = options.limit;
  if (limit) {
    items = [...items].sort((a, b) => b.pct - a.pct).slice(0, limit);
  }
  if (!items.length) return "";
  return `<div class="bars${options.compact ? " bars--compact" : ""}">
    ${items.map((option) => `<div class="bar-row">
      <div class="bar-head"><span class="bar-label">${esc(option.label)}</span><span class="bar-value">${esc(option.value)}</span></div>
      <div class="bar-track"><i style="width:${Math.max(2, option.pct)}%"></i></div>
    </div>`).join("")}
  </div>`;
}

function resultsHtml(d, options = {}) {
  const result = tally(d);
  if (!result.totalBallots) {
    return `<p class="muted">Ainda não há votos.</p>`;
  }
  return `<div class="results-meta">
      <span>${result.totalBallots} voto${result.totalBallots === 1 ? "" : "s"}</span>
      ${result.totalSelections !== undefined ? `<span>${result.totalSelections} seleções</span>` : ""}
      ${result.totalPoints !== undefined ? `<span>${result.totalPoints} pontos</span>` : ""}
    </div>
    ${barRows(result, options)}
    ${!options.hideReasons && result.reasons?.length
      ? `<div class="reasons"><h3>Motivos registrados</h3><ul>${result.reasons
          .map(
            (item) =>
              `<li><strong>${esc(item.name)}</strong> <span>${esc(item.option)}</span> — “${esc(item.reason)}”</li>`,
          )
          .join("")}</ul></div>`
      : ""}`;
}

function emptyResponse(d, fmt) {
  switch (fmt.mechanic) {
    case "posicao":
      return { option: "", reason: "" };
    case "escolha":
      return { choices: [] };
    case "nota": {
      const min = d.config.scaleMin ?? 0;
      const max = d.config.scaleMax ?? 10;
      const mid = Math.round((min + max) / 2);
      return { scores: Object.fromEntries(d.options.map((o) => [o.key, mid])) };
    }
    case "pontos":
      return { points: Object.fromEntries(d.options.map((o) => [o.key, 0])) };
    case "ordem":
      return { order: d.options.map((o) => o.key) };
    default:
      return {};
  }
}

function ensureVoteDraft(d, fmt) {
  if (!state.voteDrafts[d.id]) {
    state.voteDrafts[d.id] = state.myVotes[d.id]
      ? clone(state.myVotes[d.id])
      : emptyResponse(d, fmt);
  }
  return state.voteDrafts[d.id];
}

function voteBoxHtml(d, fmt) {
  const draft = ensureVoteDraft(d, fmt);
  const myVote = state.myVotes[d.id];

  if (fmt.mechanic === "posicao") {
    const selectedOption = d.options.find((o) => o.key === draft.option);
    const needReason =
      Boolean(selectedOption?.requireReason) || Boolean(d.config.reasonRequired);
    return `<div class="vote-options" role="radiogroup" aria-label="Opções de voto">
        ${d.options
          .map((o, index) => {
            const selected = draft.option === o.key;
            return `<button type="button" class="vote-opt${selected ? " is-selected" : ""}" data-action="vote-option" data-index="${index}" aria-pressed="${selected}">
              <span class="radio-dot"></span>
              <span class="vote-opt-copy">
                <span class="vote-opt-label">${esc(o.label)}${o.requireReason ? " <em>*</em>" : ""}</span>
                ${o.hint ? `<small>${esc(o.hint)}</small>` : ""}
              </span>
            </button>`;
          })
          .join("")}
      </div>
      <label class="field">
        <span class="field-label">Motivo ${needReason ? "<em>obrigatório</em>" : '<span class="opt-tag">opcional</span>'}</span>
        <textarea rows="3" maxlength="1000" data-vote-reason="${d.id}" placeholder="Conte brevemente o porquê…">${esc(draft.reason || "")}</textarea>
        ${needReason ? `<small class="field-help">${esc(selectedOption?.label || "Esta opção")} exige um motivo.</small>` : ""}
      </label>
      <div class="vote-actions">
        <button type="button" class="btn btn-primary" data-action="submit-vote" data-id="${d.id}" ${!draft.option ? "disabled" : ""}>${myVote ? "Atualizar voto" : "Registrar voto"} ${icon("arrowRight")}</button>
      </div>`;
  }

  if (fmt.mechanic === "escolha") {
    const min = d.config.min ?? 1;
    const max = d.config.max ?? d.options.length;
    return `<p class="vote-hint">Escolha de ${min} a ${max} opções · <strong>${draft.choices.length} selecionada${draft.choices.length === 1 ? "" : "s"}</strong></p>
      <div class="vote-options">
        ${d.options
          .map((o, index) => {
            const selected = draft.choices.includes(o.key);
            return `<button type="button" class="vote-opt vote-opt--multi${selected ? " is-selected" : ""}" data-action="vote-choice" data-index="${index}" aria-pressed="${selected}">
              <span class="radio-dot"></span>
              <span class="vote-opt-copy"><span class="vote-opt-label">${esc(o.label)}</span>${o.hint ? `<small>${esc(o.hint)}</small>` : ""}</span>
            </button>`;
          })
          .join("")}
      </div>
      <div class="vote-actions">
        <button type="button" class="btn btn-primary" data-action="submit-vote" data-id="${d.id}" ${draft.choices.length < min ? "disabled" : ""}>${myVote ? "Atualizar voto" : "Registrar voto"} ${icon("arrowRight")}</button>
      </div>`;
  }

  if (fmt.mechanic === "nota") {
    const min = d.config.scaleMin ?? 0;
    const max = d.config.scaleMax ?? 10;
    return `<p class="vote-hint">Dê uma nota de ${min} a ${max} para cada opção.</p>
      <div class="score-list">
        ${d.options
          .map(
            (o) => `<label class="score-row">
              <span class="score-top"><span>${esc(o.label)}</span><output>${draft.scores[o.key] ?? min}</output></span>
              <input type="range" min="${min}" max="${max}" step="1" value="${draft.scores[o.key] ?? min}" data-score-key="${o.key}" data-delib-id="${d.id}" aria-label="${esc(o.label)}" />
            </label>`,
          )
          .join("")}
      </div>
      <div class="vote-actions">
        <button type="button" class="btn btn-primary" data-action="submit-vote" data-id="${d.id}">${myVote ? "Atualizar voto" : "Registrar voto"} ${icon("arrowRight")}</button>
      </div>`;
  }

  if (fmt.mechanic === "pontos") {
    const budget = d.config.budget ?? 10;
    const used = Object.values(draft.points || {}).reduce((a, b) => a + Number(b), 0);
    return `<p class="vote-hint">Distribua até ${budget} pontos · restam <strong>${budget - used}</strong></p>
      <div class="points-list">
        ${d.options
          .map((o) => {
            const value = draft.points[o.key] ?? 0;
            return `<div class="points-row">
              <span>${esc(o.label)}</span>
              <div class="stepper">
                <button type="button" data-action="vote-points" data-id="${d.id}" data-key="${o.key}" data-delta="-1" ${value <= 0 ? "disabled" : ""} aria-label="Diminuir ${esc(o.label)}">−</button>
                <output>${value}</output>
                <button type="button" data-action="vote-points" data-id="${d.id}" data-key="${o.key}" data-delta="1" ${used >= budget ? "disabled" : ""} aria-label="Aumentar ${esc(o.label)}">+</button>
              </div>
            </div>`;
          })
          .join("")}
      </div>
      <div class="vote-actions">
        <button type="button" class="btn btn-primary" data-action="submit-vote" data-id="${d.id}" ${used < 1 ? "disabled" : ""}>${myVote ? "Atualizar voto" : "Registrar voto"} ${icon("arrowRight")}</button>
      </div>`;
  }

  if (fmt.mechanic === "ordem") {
    return `<p class="vote-hint">Ordene da mais para a menos preferida.</p>
      <ol class="order-list">
        ${draft.order
          .map((key, index) => {
            const option = d.options.find((o) => o.key === key);
            if (!option) return "";
            return `<li class="order-row">
              <span class="order-num">${index + 1}</span>
              <span class="order-label">${esc(option.label)}</span>
              <span class="order-moves">
                <button type="button" data-action="vote-order" data-id="${d.id}" data-index="${index}" data-delta="-1" ${index === 0 ? "disabled" : ""} aria-label="Subir ${esc(option.label)}">${icon("chevronUp")}</button>
                <button type="button" data-action="vote-order" data-id="${d.id}" data-index="${index}" data-delta="1" ${index === draft.order.length - 1 ? "disabled" : ""} aria-label="Descer ${esc(option.label)}">${icon("chevronDown")}</button>
              </span>
            </li>`;
          })
          .join("")}
      </ol>
      <div class="vote-actions">
        <button type="button" class="btn btn-primary" data-action="submit-vote" data-id="${d.id}">${myVote ? "Atualizar voto" : "Registrar voto"} ${icon("arrowRight")}</button>
      </div>`;
  }
  return "";
}

function votedBannerHtml(d, fmt) {
  const response = state.myVotes[d.id];
  return `<div class="voted-banner">
    <span class="checkmark">${icon("check")}</span>
    <div class="voted-banner-body">
      <strong>Voto registrado</strong>
      <small>${esc(voteSummary(d, response))}</small>
    </div>
    <button type="button" data-action="edit-vote" data-id="${d.id}">Alterar voto</button>
  </div>
  <p class="side-note">Você pode alterar enquanto a rodada estiver aberta.</p>`;
}

function observerPanelHtml(d, fmt) {
  const choiceHint =
    fmt.mechanic === "escolha"
      ? `Formato: escolha de ${d.config.min ?? 1} a ${d.config.max ?? d.options.length} opções por pessoa.`
      : "";
  return `<section class="panel observer-panel">
    <div class="panel-head"><h2>Opções em votação</h2><span class="soft-note">${esc(fmt.name)}</span></div>
    ${choiceHint ? `<p class="vote-hint">${esc(choiceHint)}</p>` : ""}
    <div class="observer-opts">
      ${d.options
        .map(
          (option, index) =>
            `<div class="observer-opt"><span class="opt-key">${index + 1}</span><span>${esc(option.label)}</span></div>`,
        )
        .join("")}
    </div>
    <p class="side-note">Você acompanha, mas não vota. Quem vota: pessoas elegíveis de <strong>${esc(targetDisplay(d.target, d.includeChildren))}</strong>. O resultado aparece quando a votação encerrar.</p>
  </section>`;
}

function votePanelHtml(d, fmt) {
  if (d.status !== "open" || isExpired(d)) return "";
  if (!isEligible(d)) return observerPanelHtml(d, fmt);
  const hasVote = Boolean(state.myVotes[d.id]);
  const editing = !hasVote || state.editingVote[d.id];
  return `<section class="panel">
    <div class="panel-head"><h2>Seu voto</h2><span class="soft-note">${hasVote ? "Registrado · pode alterar" : "Escolha uma opção"}</span></div>
    ${editing ? voteBoxHtml(d, fmt) : votedBannerHtml(d, fmt)}
  </section>`;
}

function aboutCardHtml(fmt) {
  const group = groupOf(fmt);
  return `<section class="panel side-panel">
    <div class="about-head">
      <span class="fmt-ico fmt-ico--${group.id}">${icon(fmt.id)}</span>
      <div><h3>${esc(fmt.name)}</h3><p>${esc(fmt.tagline)}</p></div>
    </div>
    <p class="side-lede">${esc(fmt.lede)}</p>
    <ul class="when-list when-list--compact">${fmt.when.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
  </section>`;
}

function participationCardHtml(d) {
  const ballots = allBallots(d);
  const voted = ballots.length;
  const total = d.eligible || eligibleCount(d.target, d.includeChildren);
  const pct = total ? Math.min(100, Math.round((voted / total) * 100)) : 0;
  const colors = ["teal", "rust", "slate", "ochre", "green"];
  const shown = ballots.slice(0, 6);
  return `<section class="panel side-panel">
    <h3>Participação</h3>
    <div class="part-num"><strong>${voted} de ${total}</strong><span>${pct}%</span></div>
    <div class="bar-track"><i style="width:${pct}%"></i></div>
    <div class="avatar-row">
      ${shown
        .map(
          (b, i) =>
            `<span class="avatar avatar--${colors[i % colors.length]}" title="${esc(b.name)}">${esc(b.name.slice(0, 1))}</span>`,
        )
        .join("")}
      ${ballots.length > shown.length ? `<span class="avatar-more">+${ballots.length - shown.length}</span>` : ""}
    </div>
    <p class="side-note">${d.status === "draft" ? "A rodada ainda não foi aberta." : d.status === "closed" ? "A votação foi encerrada e o resultado está congelado." : "Votam as pessoas elegíveis do destino; toda a organização pode acompanhar."}</p>
  </section>`;
}

function originCardHtml(d) {
  return `<section class="panel side-panel">
    <h3>Origem</h3>
    <p class="side-lede">Nascida na conversa de <strong>#${esc(d.origin.channel)}</strong>.</p>
    <a class="link-btn" href="#/channels/d/${d.id}">${icon("chat")} Abrir conversa em Canais</a>
  </section>`;
}

function outcomeHtml(d) {
  if (!isClosedLike(d)) return "";
  if (d.outcome) {
    return `<section class="panel outcome-panel">
      <span class="outcome-mark">${icon("check")}</span>
      <div>
        <p class="eyebrow">Resultado publicado</p>
        <h2>O que decidimos</h2>
        <p class="outcome-text">${esc(d.outcome.content)}</p>
        ${d.outcome.reviewAt ? `<p class="outcome-review">Revisão sugerida: ${esc(d.outcome.reviewAt)}</p>` : ""}
      </div>
    </section>`;
  }
  if (isExpired(d)) return "";
  if (state.viewer === "observer") {
    return `<section class="panel">
      <h2>Resultado ainda não publicado</h2>
      <p class="side-note" style="margin-top:4px">Só quem criou ou um Owner pode publicar o texto do que foi decidido. O resultado da votação já está disponível acima.</p>
    </section>`;
  }
  const text = state.outcomeDrafts[d.id] || "";
  return `<section class="panel outcome-form-panel">
    <h2>Publicar resultado</h2>
    <p class="side-note" style="margin-top:4px">Só quem criou ou um Owner pode publicar. O texto aparece para todos e pode ir para o canal de origem.</p>
    <label class="field" style="margin-top:10px">
      <span class="field-label">O que decidimos</span>
      <textarea rows="3" maxlength="4000" data-outcome-input="${d.id}" placeholder="Ex.: Ficou decidido que...">${esc(text)}</textarea>
    </label>
    <div class="vote-actions"><button type="button" class="btn btn-primary" data-action="publish-outcome" data-id="${d.id}">Publicar resultado</button></div>
  </section>`;
}

function resultsPanelHtml(d) {
  return `<section class="panel">
    <div class="panel-head"><h2>Resultado</h2><span class="soft-note">${isExpired(d) ? "prazo vencido · resultado efetivo" : "congelado no encerramento"}</span></div>
    ${resultsHtml(d)}
  </section>`;
}

/* ── Shell ──────────────────────────────────────────────────── */

function notifItemHtml(n, isMail) {
  const iconName = n.kind === "opened" ? "nav_deliberacoes" : n.kind === "deadline" ? "clock" : "check";
  if (isMail) {
    return `<button type="button" class="mail-item${n.read ? "" : " is-unread"}" data-action="open-notif" data-notif="${n.id}">
      <span class="mail-from">OrgMap &lt;avisos@orgmap.local&gt;</span>
      <strong>${esc(n.title)}</strong>
      <span class="notif-body">${esc(n.body)}</span>
      <span class="mail-link">${icon("link")} Abrir no OrgMap</span>
    </button>`;
  }
  return `<button type="button" class="notif-item notif-item--${n.kind}${n.read ? "" : " is-unread"}" data-action="open-notif" data-notif="${n.id}">
    <span class="notif-icon notif-icon--${n.kind}">${icon(iconName)}</span>
    <span class="notif-copy">
      <span class="notif-top"><strong>${esc(n.title)}</strong>${n.read ? "" : `<span class="unread-dot" aria-label="Não lida"></span>`}</span>
      <span class="notif-body">${esc(n.body)}</span>
      <span class="notif-meta">${esc(n.meta)}</span>
    </span>
  </button>`;
}

function notifDrawerHtml() {
  if (!state.notifOpen) return "";
  const unread = unreadNotifications();
  const isMail = state.notifTab === "mail";
  return `<div class="notif-backdrop" data-action="close-notifs"></div>
  <aside class="notif-drawer" role="dialog" aria-label="Notificações">
    <header class="notif-head">
      <div><p class="eyebrow">Cooperativa Onda</p><h2>Notificações</h2></div>
      <button type="button" class="icon-btn" data-action="close-notifs" aria-label="Fechar">${icon("x")}</button>
    </header>
    <div class="notif-tabs" role="tablist" aria-label="Canal da notificação">
      <button type="button" role="tab" class="notif-tab${!isMail ? " is-active" : ""}" data-action="notif-tab" data-tab="bell" aria-selected="${!isMail}">${icon("bell")} Sino ${unread ? `<span class="tab-count">${unread}</span>` : ""}</button>
      <button type="button" role="tab" class="notif-tab${isMail ? " is-active" : ""}" data-action="notif-tab" data-tab="mail" aria-selected="${isMail}">${icon("mail")} E-mail</button>
    </div>
    <div class="notif-list">
      ${state.notifications.map((n) => notifItemHtml(n, isMail)).join("")}
    </div>
    <footer class="notif-foot">
      <button type="button" class="link-btn" data-action="mark-all-read">Marcar todas como lidas</button>
      <p class="side-note">${isMail ? "E-mails simulados: cada um aponta para a mesma deliberação." : "Eventos simulados: abertura, prazo vencido e resultado publicado."}</p>
    </footer>
  </aside>`;
}

function linkGateHtml(id) {
  const d = getDelib(id);
  if (!d) {
    return `<div class="link-gate">
      <div class="link-gate-card">
        <p class="eyebrow">Link compartilhado</p>
        <h1>Esta deliberação não está disponível</h1>
        <p class="link-gate-lede">O link pode ter expirado ou ser de outra organização. Entre com uma conta que tenha acesso ou volte ao catálogo.</p>
        <a class="btn btn-secondary btn-full" href="#/deliberations">Voltar ao catálogo</a>
      </div>
    </div>`;
  }
  return `<div class="link-gate">
    <div class="link-gate-card">
      <img src="../assets/orgmap-logo.svg" alt="OrgMap" class="link-gate-logo" />
      <p class="eyebrow">Cooperativa Onda · link compartilhado</p>
      <h1>Entre para abrir esta deliberação</h1>
      <p class="link-gate-lede">Você abriu um link compartilhado. Entre com sua conta para ver o contexto, votar (se for elegível) ou acompanhar o resultado.</p>
      <p class="link-gate-url">${icon("link")} <code>orgmap.work/deliberations/${esc(id)}?organizationId=onda</code></p>
      <div class="link-gate-actions">
        <button type="button" class="btn btn-primary btn-full" data-action="link-login" data-viewer="ravi" data-id="${esc(id)}">Entrar como Ravi · Owner</button>
        <button type="button" class="btn btn-secondary btn-full" data-action="link-login" data-viewer="observer" data-id="${esc(id)}">Entrar como Marina · Círculo Produto</button>
      </div>
      <p class="side-note">Demonstração de dois perfis. Marina é observadora nas deliberações do Círculo Operações: vê a página, mas não vota. O título só aparece depois do login.</p>
      <a class="link-btn" href="#/deliberations">Voltar ao catálogo</a>
    </div>
  </div>`;
}

function shell(content, active, options = {}) {
  const nav = [
    { id: "home", label: "Início", stub: true },
    { id: "structure", label: "Estrutura", stub: true },
    { id: "governance", label: "Governança", stub: true },
    { id: "chat", label: "Canais", href: "#/channels" },
    { id: "boards", label: "Quadros", stub: true },
    { id: "nav_deliberacoes", label: "Deliberações", href: "#/deliberations" },
    { id: "book", label: "Base de conhecimento", stub: true },
  ];
  const viewer =
    state.viewer === "observer"
      ? { name: "Marina", role: "Produto · observadora", initial: "M", color: "slate" }
      : { name: "Ravi", role: "Owner", initial: "R", color: "teal" };
  const unread = unreadNotifications();
  const bell = `<button type="button" class="rail-bell${unread ? " has-unread" : ""}" data-action="toggle-notifs" aria-label="Notificações${unread ? ` (${unread} não lidas)` : ""}">${icon("bell")}${unread ? `<span class="bell-badge">${unread}</span>` : ""}</button>`;
  return `<aside class="rail">
    <div class="rail-brand">
      <img src="../assets/orgmap-logo.svg" alt="OrgMap" class="brand-logo" />
      <span class="brand-mark">${icon("nav_deliberacoes")}</span>
    </div>
    <button type="button" class="org-switch" data-action="stub">
      <span class="org-dot">${icon("structure")}</span>
      <span class="org-switch-copy"><strong>Cooperativa Onda</strong><small>34 membros</small></span>
      ${icon("chevronDown")}
    </button>
    <nav class="rail-nav" aria-label="Navegação principal">
      ${nav
        .map((item) => {
          const isActive =
            (item.href === "#/channels" && active === "canais") ||
            (item.href === "#/deliberations" && active === "deliberacoes");
          if (item.href)
            return `<a class="nav-item${isActive ? " is-active" : ""}" href="${item.href}">${icon(item.id)}<span>${item.label}</span></a>`;
          return `<button type="button" class="nav-item" data-action="stub">${icon(item.id)}<span>${item.label}</span></button>`;
        })
        .join("")}
    </nav>
    <p class="rail-proto">Protótipo · dados fictícios</p>
    <div class="rail-user">
      <span class="avatar avatar--${viewer.color} avatar--md">${viewer.initial}</span>
      <span class="rail-user-copy"><strong>${viewer.name}</strong><small>${viewer.role}</small></span>
      ${bell}
    </div>
  </aside>
  <main class="main${options.flush ? " main--flush" : ""}">
    <div class="mobile-bar">
      <img src="../assets/orgmap-logo.svg" alt="OrgMap" />
      <div class="mobile-nav">
        <a href="#/deliberations" class="${active === "deliberacoes" ? "is-active" : ""}">Deliberações</a>
        <a href="#/channels" class="${active === "canais" ? "is-active" : ""}">Canais</a>
        ${bell.replace("rail-bell", "rail-bell mobile-bell")}
      </div>
    </div>
    ${content}
  </main>${notifDrawerHtml()}`;
}

/* ── Catálogo ───────────────────────────────────────────────── */

function formatCardHtml(fmt) {
  const group = groupOf(fmt);
  return `<button type="button" class="format-card" data-action="start-format" data-format="${fmt.id}" data-mode="page">
    <span class="format-card-top">
      <span class="fmt-ico fmt-ico--${group.id}">${icon(fmt.id)}</span>
      ${fmt.badge ? `<span class="fmt-badge">${esc(fmt.badge)}</span>` : ""}
    </span>
    <span class="format-name">${esc(fmt.name)}</span>
    <span class="format-tagline">${esc(fmt.tagline)}</span>
    <span class="mini-preview">${miniPreview(fmt)}</span>
    <span class="format-cta">Usar este formato ${icon("arrowRight")}</span>
  </button>`;
}

function groupHtml(group) {
  return `<div class="format-group">
    <div class="group-head">
      <span class="group-dot group-dot--${group.id}"></span>
      <div><h3>${esc(group.name)}</h3><p>${esc(group.hint)}</p></div>
    </div>
    <div class="group-cards">
      ${FORMATS.filter((f) => f.group === group.id).map(formatCardHtml).join("")}
    </div>
  </div>`;
}

function listRowHtml(d) {
  const fmt = byFormat(d.formatId);
  const group = groupOf(fmt);
  const status = statusMeta(d);
  const voted = allBallots(d).length;
  const eligible = d.eligible || eligibleCount(d.target, d.includeChildren);
  const pct = eligible ? Math.min(100, Math.round((voted / eligible) * 100)) : 0;
  const openInfo =
    d.status === "draft"
      ? `<span class="delib-row-count">só você vê</span>`
      : isExpired(d)
        ? `<span class="delib-row-count">resultado pronto · falta publicar</span>`
        : d.status === "open"
          ? `<span class="progress-inline"><i style="width:${pct}%"></i></span><span class="delib-row-count">${voted} de ${eligible}</span>`
          : `<span class="delib-row-count">resultado congelado</span>`;
  const deadline =
    d.status === "open" && d.deadline && !isExpired(d)
      ? `<span class="delib-row-deadline">${icon("clock")} ${esc(fmtDeadline(d.deadline))}</span>`
      : isExpired(d) && d.deadline
        ? `<span class="delib-row-deadline">${icon("clock")} venceu ${esc(fmtDeadline(d.deadline))}</span>`
        : "";
  return `<button type="button" class="delib-row" data-action="open-detail" data-id="${d.id}">
    <span class="fmt-ico fmt-ico--${group.id} fmt-ico--sm">${icon(fmt.id)}</span>
    <span class="delib-row-main">
      <span class="delib-row-title">${esc(d.title)}</span>
      <span class="delib-row-meta"><span>${esc(fmt.name)}</span><span>·</span><span>${esc(targetDisplay(d.target, d.includeChildren))}</span>${d.origin ? `<span>·</span><span class="meta-channel">${icon("chat")} #${esc(d.origin.channel)}</span>` : ""}</span>
    </span>
    <span class="delib-row-side">
      ${deadline}
      ${openInfo}
      <span class="pill pill--${status.tone}">${status.label}</span>
    </span>
    <span class="row-chev">${icon("chevronRight")}</span>
  </button>`;
}

function nowStripHtml() {
  const open = state.deliberations.filter((d) => d.status === "open" && !isExpired(d));
  if (!open.length) return "";
  return `<div class="now-strip" aria-label="Deliberações abertas agora">
    <span class="now-strip-label"><span class="pulse-dot"></span> Abertas agora</span>
    ${open
      .map((d) => {
        const fmt = byFormat(d.formatId);
        const group = groupOf(fmt);
        const voted = allBallots(d).length;
        const eligible = d.eligible || eligibleCount(d.target, d.includeChildren);
        const hasVote = Boolean(state.myVotes[d.id]);
        const canVote = isEligible(d);
        const statusText = hasVote ? "você votou" : canVote ? "falta seu voto" : "você acompanha";
        return `<button type="button" class="now-item" data-action="open-detail" data-id="${d.id}">
          <span class="fmt-ico fmt-ico--${group.id} fmt-ico--xs">${icon(fmt.id)}</span>
          <span class="now-item-copy">
            <strong>${esc(d.title)}</strong>
            <small>${esc(fmt.name)} · ${voted} de ${eligible} · ${statusText}</small>
          </span>
          <span class="now-item-cta">${hasVote || !canVote ? "Ver" : "Votar"} ${icon("arrowRight")}</span>
        </button>`;
      })
      .join("")}
  </div>`;
}

function catalogHtml() {
  const counts = {
    open: state.deliberations.filter((d) => d.status === "open" && !isExpired(d)).length,
    closed: state.deliberations.filter((d) => isClosedLike(d)).length,
    draft: state.deliberations.filter((d) => d.status === "draft").length,
  };
  const tabs = [
    { id: "open", label: "Abertas", count: counts.open },
    { id: "closed", label: "Encerradas", count: counts.closed },
    { id: "draft", label: "Rascunhos", count: counts.draft },
  ];
  const items = state.deliberations.filter((d) =>
    state.listTab === "open"
      ? d.status === "open" && !isExpired(d)
      : state.listTab === "closed"
        ? isClosedLike(d)
        : d.status === "draft",
  );
  const emptyText = {
    open: "Nenhuma deliberação aberta agora.",
    closed: "Nada encerrado por aqui ainda.",
    draft: "Você não tem rascunhos.",
  };

  return `<div class="page">
    <header class="page-head">
      <div class="page-head-copy">
        <p class="eyebrow">Decisões leves da organização</p>
        <h1>Deliberações</h1>
        <p class="page-lede">Escolha como o grupo vai se posicionar — e lance para qualquer parte da organização.</p>
      </div>
      <button type="button" class="btn btn-primary btn-lg" data-action="scroll-formats">${icon("plus")} Nova deliberação</button>
    </header>

    ${nowStripHtml()}

    <section class="formats-section" id="formatos">
      <div class="section-head">
        <div>
          <h2>Comece por um formato</h2>
          <p class="section-sub">Nove formas de decidir, com nome em português e exemplo do que o voto produz.</p>
        </div>
        <span class="soft-note">Consulta e decisão usam respostas fixas; priorização aceita opções livres.</span>
      </div>
      <div class="format-groups">${GROUPS.map(groupHtml).join("")}</div>
    </section>

    <section class="mine-section">
      <div class="section-head">
        <div>
          <h2>Suas deliberações</h2>
          <p class="section-sub">O que está aberto, o que já fechou e os seus rascunhos.</p>
        </div>
        <div class="tabs" role="tablist" aria-label="Filtrar deliberações">
          ${tabs
            .map(
              (tab) =>
                `<button type="button" class="tab${state.listTab === tab.id ? " is-active" : ""}" data-action="tab" data-tab="${tab.id}" role="tab" aria-selected="${state.listTab === tab.id}">${tab.label}<span class="tab-count">${tab.count}</span></button>`,
            )
            .join("")}
        </div>
      </div>
      ${items.length ? `<div class="delib-list">${items.map(listRowHtml).join("")}</div>` : `<div class="empty-state">${emptyText[state.listTab]}</div>`}
    </section>
  </div>`;
}

/* ── Composer ───────────────────────────────────────────────── */

function defaultSample(fmt, options) {
  const sample = { option: null, choices: [] };
  if (fmt.mechanic === "nota") {
    const scores = [8, 6, 5, 4];
    sample.scores = Object.fromEntries(options.map((o, i) => [o.key, scores[i % scores.length]]));
  }
  if (fmt.mechanic === "pontos") {
    const budget = fmt.budget ?? 10;
    const weights = options.map((_, i) => 1 / Math.pow(i + 1, 1.1));
    const counts = allocateCounts(budget, weights);
    sample.points = Object.fromEntries(options.map((o, i) => [o.key, counts[i] ?? 0]));
  }
  if (fmt.mechanic === "ordem") sample.order = options.map((o) => o.key);
  return sample;
}

function createDraft(formatId, mode, extra = {}) {
  const fmt = byFormat(formatId);
  const options = cloneOptions(fmt);
  return {
    formatId,
    mode,
    title: extra.title || "",
    context: extra.context || "",
    options,
    target: extra.target || (mode === "channel" ? "operacoes" : "org"),
    includeChildren: extra.includeChildren ?? true,
    deadline: "",
    config: { reasonRequired: fmt.config?.reason === "REQUIRED" },
    min: fmt.min ?? 1,
    max: fmt.max ?? Math.min(2, options.length),
    scaleMin: fmt.scale?.[0] ?? 0,
    scaleMax: fmt.scale?.[1] ?? 10,
    budget: fmt.budget ?? 10,
    sample: defaultSample(fmt, options),
    error: "",
    fromMessage: extra.fromMessage || null,
  };
}

function startComposer(formatId, mode, extra = {}) {
  const draft = createDraft(formatId, mode, extra);
  if (extra.fromMessage) {
    const message = state.messages.find((m) => m.id === extra.fromMessage);
    if (message) {
      draft.context = `A partir da conversa em #${state.activeChannel}:\n“${message.text}” — ${message.author}`;
      draft.title = "Novo horário da assembleia geral";
    }
  }
  state.draft = draft;
  state.targetOpen = false;
  state.eligibleOpen = false;
  navigate(mode === "channel" ? `/channels/novo/${formatId}` : `/deliberations/novo/${formatId}`);
}

function ensureDraft(formatId, mode) {
  if (!state.draft || state.draft.formatId !== formatId || state.draft.mode !== mode) {
    state.draft = createDraft(formatId, mode);
    state.eligibleOpen = false;
  }
  return state.draft;
}

function nextOptionKey(options) {
  const max = options.reduce((acc, option) => {
    const match = /^o(\d+)$/.exec(option.key || "");
    return match ? Math.max(acc, Number(match[1])) : acc;
  }, 0);
  return "o" + (max + 1);
}

function targetPickerHtml(draft) {
  const node = STRUCTURE[draft.target];
  const kids = node ? childrenOf(node.id) : [];
  const hasKids = draft.target !== "org" && kids.length > 0;
  const eligible = eligibleCount(draft.target, draft.includeChildren);
  return `<div class="target-picker">
    <button type="button" class="target-btn" data-action="toggle-target" aria-expanded="${state.targetOpen}">
      <span class="target-btn-icon">${icon("structure")}</span>
      <span class="target-btn-copy">
        <strong>${esc(targetName(draft.target))}</strong>
        <small>${node ? esc(node.type) : "Organização"} · ${eligible} pessoas elegíveis</small>
      </span>
      ${icon("chevronDown")}
    </button>
    ${
      state.targetOpen
        ? `<div class="target-menu">
      <button type="button" class="target-opt${draft.target === "org" ? " is-selected" : ""}" data-action="pick-target" data-target="org">
        <span class="target-opt-label">${icon("globe")} Organização inteira</span>
        <span class="target-opt-meta">${STRUCTURE.org.count} membros</span>
      </button>
      <p class="target-menu-title">Unidades da estrutura</p>
      ${STRUCTURE_ORDER.map((id) => {
        const item = STRUCTURE[id];
        return `<button type="button" class="target-opt target-opt--node${draft.target === id ? " is-selected" : ""}" data-action="pick-target" data-target="${id}" style="--depth:${nodeDepth(id)}">
          <span class="target-opt-label">${icon("structure")} ${esc(item.name)}</span>
          <span class="target-opt-meta">${esc(item.type)} · ${item.count}</span>
        </button>`;
      }).join("")}
      <p class="target-menu-foot">Hoje: círculos. O mesmo seletor vale para áreas, diretorias, squads e unidades.</p>
    </div>`
        : ""
    }
    ${
      hasKids
        ? `<label class="switch-row">
      <input type="checkbox" data-draft-field="includeChildren" ${draft.includeChildren ? "checked" : ""} />
      <span>Incluir subunidades</span>
      <small>${kids.map((k) => esc(k.name)).join(", ")}</small>
    </label>`
        : ""
    }
    <div class="eligible-preview">
      <button type="button" class="link-btn" data-action="toggle-eligible" aria-expanded="${state.eligibleOpen}">${state.eligibleOpen ? "Ocultar" : "Ver"} quem vai poder votar (${eligible})</button>
      ${
        state.eligibleOpen
          ? `<div class="eligible-box">
        <p class="eligible-dest">${icon("users")} ${esc(targetDisplay(draft.target, draft.includeChildren))} · ${eligible} pessoa${eligible === 1 ? "" : "s"}</p>
        <div class="eligible-chips">${eligiblePeople(draft.target, draft.includeChildren).map((name) => `<span>${esc(name)}</span>`).join("")}</div>
        <p class="field-help">Lista ilustrativa. Na abertura vira um snapshot: quem entrar ou sair da unidade depois não muda esta votação.</p>
      </div>`
          : ""
      }
    </div>
  </div>`;
}

function composerFieldsHtml(draft, fmt, compact = false) {
  const group = groupOf(fmt);
  const optionWord = fmt.mechanic === "escolha" ? "opções" : "opções";
  return `<div class="form-section">
    ${draft.fromMessage ? `<div class="from-message-note">${icon("chat")} Contexto puxado de uma mensagem de <strong>#${esc(state.activeChannel)}</strong>.</div>` : ""}
    <label class="field">
      <span class="field-label">Título <em>*</em></span>
      <input type="text" maxlength="200" data-draft-field="title" value="${esc(draft.title)}" placeholder="Ex.: Novo horário da assembleia geral" aria-required="true" />
    </label>
    <label class="field">
      <span class="field-label">Contexto <span class="opt-tag">opcional</span></span>
      <textarea rows="${compact ? 3 : 4}" maxlength="20000" data-draft-field="context" placeholder="O que o grupo precisa saber para responder?">${esc(draft.context)}</textarea>
    </label>
    ${
      fmt.mechanic === "posicao"
        ? `<div class="field">
      <span class="field-label">Respostas do formato</span>
      <div class="fixed-options">
        ${draft.options
          .map(
            (option, index) => `<span class="fixed-opt"><span class="opt-key">${index + 1}</span><span>${esc(option.label)}${option.requireReason ? ' <em>*</em>' : ""}</span></span>`,
          )
          .join("")}
      </div>
      <p class="field-help">As respostas fazem parte do formato. Para opções livres, use Múltipla escolha.</p>
    </div>`
        : `<div class="field">
      <span class="field-label">${fmt.mechanic === "ordem" || fmt.mechanic === "pontos" || fmt.mechanic === "nota" ? "Alternativas" : "Opções"}</span>
      <div class="opt-editor">
        ${draft.options
          .map(
            (option, index) => `<div class="opt-row">
            <span class="opt-key">${index + 1}</span>
            <input type="text" maxlength="160" data-draft-option="${index}" value="${esc(option.label)}" placeholder="Opção ${index + 1}" aria-label="${optionWord} ${index + 1}" />
            <button type="button" class="icon-btn" data-action="remove-option" data-index="${index}" ${draft.options.length <= 2 ? "disabled" : ""} aria-label="Remover ${esc(option.label)}">${icon("trash")}</button>
          </div>`,
          )
          .join("")}
      </div>
      <button type="button" class="add-opt" data-action="add-option">${icon("plus")} Adicionar opção</button>
    </div>`
    }

    <div class="config-block">
      ${fmt.mechanic === "posicao" ? `<label class="check-row"><input type="checkbox" data-draft-field="reasonRequired" ${draft.config.reasonRequired ? "checked" : ""} /><span>Exigir motivo em todas as respostas</span></label>` : ""}
      ${
        fmt.mechanic === "escolha"
          ? `<div class="config-grid">
        <label class="field"><span class="field-label">Mínimo de escolhas</span><input type="number" min="0" max="${draft.options.length}" data-draft-field="min" value="${draft.min}" /></label>
        <label class="field"><span class="field-label">Máximo de escolhas</span><input type="number" min="1" max="${draft.options.length}" data-draft-field="max" value="${draft.max}" /></label>
      </div>`
          : ""
      }
      ${
        fmt.mechanic === "nota"
          ? `<div class="config-grid">
        <label class="field"><span class="field-label">Nota mínima</span><input type="number" min="0" max="99" data-draft-field="scaleMin" value="${draft.scaleMin}" /></label>
        <label class="field"><span class="field-label">Nota máxima</span><input type="number" min="1" max="100" data-draft-field="scaleMax" value="${draft.scaleMax}" /></label>
      </div>`
          : ""
      }
      ${
        fmt.mechanic === "pontos"
          ? `<label class="field"><span class="field-label">Pontos por participante</span><input type="number" min="1" max="100" data-draft-field="budget" value="${draft.budget}" /></label>
             <p class="field-help">Cada pessoa recebe esse total e distribui entre as alternativas.</p>`
          : ""
      }
      ${fmt.mechanic === "ordem" ? `<p class="field-help">Cada pessoa ordena todas as alternativas; o placar combina as posições.</p>` : ""}
    </div>

    <div class="field">
      <span class="field-label">Quem responde <span class="field-hint">destino da deliberação</span></span>
      ${targetPickerHtml(draft)}
    </div>

    <label class="field">
      <span class="field-label">Prazo de votação <span class="opt-tag">opcional</span></span>
      <input type="datetime-local" data-draft-field="deadline" value="${esc(draft.deadline)}" />
      <span class="field-help">Sem prazo, a votação fica aberta até alguém encerrar.</span>
    </label>
  </div>
  ${draft.error ? `<p class="form-error" role="alert">${esc(draft.error)}</p>` : ""}
  <div class="form-actions">
    <span class="form-actions-note">${draft.mode === "channel" ? "Ao abrir, um card aparece em #operações e os elegíveis são notificados." : "Rascunho fica só com você até abrir a votação."}</span>
    <button type="button" class="btn btn-secondary" data-action="save-draft">Salvar rascunho</button>
    <button type="button" class="btn btn-primary" data-action="publish-delib" data-publish-btn ${validateDraft(draft, true) ? "disabled" : ""}>Abrir votação ${icon("arrowRight")}</button>
  </div>`;
}

function sampleBallotFor(draft) {
  const fmt = byFormat(draft.formatId);
  const sample = draft.sample;
  if (fmt.mechanic === "posicao" && sample.option) {
    return { memberId: "sample", name: "Você", response: { option: sample.option, reason: "" } };
  }
  if (fmt.mechanic === "escolha" && sample.choices?.length) {
    return { memberId: "sample", name: "Você", response: { choices: [...sample.choices] } };
  }
  if (fmt.mechanic === "nota" && sample.scores) {
    return { memberId: "sample", name: "Você", response: { scores: { ...sample.scores } } };
  }
  if (fmt.mechanic === "pontos" && sample.points) {
    return { memberId: "sample", name: "Você", response: { points: { ...sample.points } } };
  }
  if (fmt.mechanic === "ordem" && sample.order) {
    return { memberId: "sample", name: "Você", response: { order: [...sample.order] } };
  }
  return null;
}

function sampleResultFor(draft) {
  const fmt = byFormat(draft.formatId);
  const base = demoBallots(fmt, draft.options, 24, draft.config).slice(0, 16);
  const ballot = sampleBallotFor(draft);
  return tallyBallots(fmt, draft.options, ballot ? [...base, ballot] : base, draft.config);
}

function sampleWidgetHtml(draft, fmt) {
  const result = sampleResultFor(draft);
  const basis = `<p class="sample-basis">Simulação: ${result.totalBallots} voto${result.totalBallots === 1 ? "" : "s"} de exemplo${sampleBallotFor(draft) ? " + o seu" : ""}</p>`;
  const bars = `${basis}<div class="sample-bars">${barRows(result)}</div>`;

  if (fmt.mechanic === "posicao") {
    return `<div class="sample-opts">
      ${draft.options
        .map(
          (o, index) =>
            `<button type="button" class="sample-opt${draft.sample.option === o.key ? " is-selected" : ""}" data-action="sample-option" data-index="${index}">
              <span class="sample-mark"></span><span>${esc(o.label)}</span>
            </button>`,
        )
        .join("")}
    </div>${bars}`;
  }

  if (fmt.mechanic === "escolha") {
    return `<div class="sample-opts">
      ${draft.options
        .map(
          (o, index) =>
            `<button type="button" class="sample-opt sample-opt--multi${draft.sample.choices.includes(o.key) ? " is-selected" : ""}" data-action="sample-choice" data-index="${index}">
              <span class="sample-mark"></span><span>${esc(o.label)}</span>
            </button>`,
        )
        .join("")}
    </div>${bars}`;
  }

  if (fmt.mechanic === "nota") {
    const min = draft.scaleMin ?? 0;
    const max = draft.scaleMax ?? 10;
    return `<div class="sample-steps">
      ${draft.options
        .map((o) => {
          const value = draft.sample.scores?.[o.key] ?? min;
          return `<div class="sample-step-row">
            <span class="sample-step-label">${esc(o.label)}</span>
            <span class="stepper">
              <button type="button" data-action="sample-score" data-key="${o.key}" data-delta="-1" ${value <= min ? "disabled" : ""} aria-label="Diminuir nota de ${esc(o.label)}">−</button>
              <output>${value}</output>
              <button type="button" data-action="sample-score" data-key="${o.key}" data-delta="1" ${value >= max ? "disabled" : ""} aria-label="Aumentar nota de ${esc(o.label)}">+</button>
            </span>
          </div>`;
        })
        .join("")}
    </div>${bars}`;
  }

  if (fmt.mechanic === "pontos") {
    const budget = draft.budget ?? 10;
    const used = Object.values(draft.sample.points || {}).reduce((a, b) => a + Number(b), 0);
    return `<p class="sample-used">${used >= budget ? "Todos os pontos distribuídos" : `Restam <strong>${budget - used}</strong> de ${budget} pontos`}</p>
      <div class="sample-steps">
        ${draft.options
          .map((o) => {
            const value = draft.sample.points?.[o.key] ?? 0;
            return `<div class="sample-step-row">
              <span class="sample-step-label">${esc(o.label)}</span>
              <span class="stepper">
                <button type="button" data-action="sample-point" data-key="${o.key}" data-delta="-1" ${value <= 0 ? "disabled" : ""} aria-label="Tirar ponto de ${esc(o.label)}">−</button>
                <output>${value}</output>
                <button type="button" data-action="sample-point" data-key="${o.key}" data-delta="1" ${used >= budget ? "disabled" : ""} aria-label="Dar ponto a ${esc(o.label)}">+</button>
              </span>
            </div>`;
          })
          .join("")}
      </div>${bars}`;
  }

  if (fmt.mechanic === "ordem") {
    const order = draft.sample.order || draft.options.map((o) => o.key);
    return `<ol class="sample-order">
      ${order
        .map((key, index) => {
          const option = draft.options.find((o) => o.key === key);
          if (!option) return "";
          return `<li>
            <span class="order-num">${index + 1}</span>
            <span class="sample-order-label">${esc(option.label)}</span>
            <span class="order-moves">
              <button type="button" data-action="sample-order" data-index="${index}" data-delta="-1" ${index === 0 ? "disabled" : ""} aria-label="Subir ${esc(option.label)}">${icon("chevronUp")}</button>
              <button type="button" data-action="sample-order" data-index="${index}" data-delta="1" ${index === order.length - 1 ? "disabled" : ""} aria-label="Descer ${esc(option.label)}">${icon("chevronDown")}</button>
            </span>
          </li>`;
        })
        .join("")}
    </ol>${bars}`;
  }

  return bars;
}

function formatAsideHtml(fmt, draft) {
  const group = groupOf(fmt);
  const interactionHint = {
    posicao: "Selecione uma opção para simular o efeito no resultado.",
    escolha: `Selecione de ${draft.min} a ${draft.max} opções para simular o efeito.`,
    nota: "Ajuste as notas e veja a média mudar.",
    pontos: `Distribua até ${draft.budget} pontos e veja a proporção mudar.`,
    ordem: "Mude a ordem e veja o placar mudar.",
  }[fmt.mechanic] || "Exemplo de resultado com dados fictícios.";
  return `<div class="aside-card">
    <p class="eyebrow">Sobre este formato</p>
    <h2>Como funciona</h2>
    <p class="aside-lede">${esc(fmt.lede)}</p>
    <div class="aside-divider"></div>
    <div class="sample-head"><h3>Prévia</h3><span class="soft-tag">exemplo</span></div>
    <p class="sample-hint">${esc(interactionHint)}</p>
    ${sampleWidgetHtml(draft, fmt)}
    <div class="sample-result">
      <p class="sample-result-title">Como ler o resultado</p>
      <p class="sample-result-text">${esc(fmt.resultNote)}</p>
    </div>
    <div class="aside-divider"></div>
    <details class="when-details"><summary>Quando usar</summary>
      <ul class="when-list">${fmt.when.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
    </details>
  </div>`;
}

function refreshComposerPreview() {
  const draft = state.draft;
  const aside = document.querySelector(".format-aside");
  if (!draft || !aside) return;
  const fmt = byFormat(draft.formatId);
  if (!fmt) return;
  aside.innerHTML = formatAsideHtml(fmt, draft);
}

function composerPageHtml(draft, fmt) {
  const group = groupOf(fmt);
  return `<div class="page">
    <button type="button" class="back-link" data-action="change-format" data-mode="page">${icon("arrowLeft")} Deliberações</button>
    <div class="composer-head">
      <span class="fmt-ico fmt-ico--${group.id}">${icon(fmt.id)}</span>
      <div class="composer-head-copy">
        <p class="eyebrow">${esc(group.name)}</p>
        <h1>${esc(fmt.name)}</h1>
        <p class="page-lede">${esc(fmt.tagline)}</p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-action="change-format" data-mode="page">Trocar formato</button>
    </div>
    <div class="composer-grid">
      <aside class="format-aside">${formatAsideHtml(fmt, draft)}</aside>
      <div class="form-card" id="composer-form">${composerFieldsHtml(draft, fmt)}</div>
    </div>
  </div>`;
}

function syncPublishButtons() {
  const draft = state.draft;
  if (!draft) return;
  const disabled = Boolean(validateDraft(draft, true));
  document.querySelectorAll("[data-publish-btn]").forEach((button) => {
    button.disabled = disabled;
  });
}

function validateDraft(draft, publishing) {
  if (publishing && !draft.title.trim()) return "Dê um título para a deliberação.";
  if (publishing && draft.options.some((o) => !o.label.trim()))
    return "Todas as opções precisam de um nome.";
  const fmt = byFormat(draft.formatId);
  if (fmt.mechanic === "escolha") {
    if (!Number.isFinite(draft.min) || draft.min < 0) return "Mínimo de escolhas inválido.";
    if (!Number.isFinite(draft.max) || draft.max < 1 || draft.max > draft.options.length)
      return "Revise o máximo de escolhas.";
    if (draft.min > draft.max) return "O mínimo não pode ser maior que o máximo.";
  }
  if (fmt.mechanic === "nota") {
    if (draft.scaleMax <= draft.scaleMin) return "A nota máxima precisa ser maior que a mínima.";
  }
  if (fmt.mechanic === "pontos") {
    if (!Number.isFinite(draft.budget) || draft.budget < 1) return "Informe um orçamento de pontos.";
  }
  return "";
}

function saveDraft(publish) {
  const draft = state.draft;
  if (!draft) return;
  const error = validateDraft(draft, publish);
  if (error) {
    draft.error = error;
    render(true);
    toast(error, "error");
    return;
  }
  const fmt = byFormat(draft.formatId);
  const options = draft.options
    .filter((o) => o.label.trim())
    .map((o, index) => ({
      key: o.key || "o" + (index + 1),
      label: o.label.trim(),
      hint: o.hint || "",
      requireReason: Boolean(o.requireReason),
    }));
  const eligible = eligibleCount(draft.target, draft.includeChildren);
  const id = "d-" + (++idSeq + 100);
  const delib = {
    id,
    formatId: draft.formatId,
    title: draft.title.trim() || "Deliberação sem título",
    context: draft.context.trim(),
    options,
    target: draft.target,
    includeChildren: draft.includeChildren,
    status: publish ? "open" : "draft",
    deadline: draft.deadline || "",
    createdBy: "Ravi",
    createdLabel: "agora",
    origin: draft.mode === "channel" ? { channel: state.activeChannel } : null,
    outcome: null,
    config: {
      reasonRequired: Boolean(draft.config.reasonRequired),
      min: draft.min,
      max: draft.max,
      scaleMin: draft.scaleMin,
      scaleMax: draft.scaleMax,
      budget: draft.budget,
    },
    eligible,
    ballots: publish ? demoBallots(fmt, options, eligible, draft.config) : [],
  };
  state.deliberations.unshift(delib);
  state.draft = null;
  state.targetOpen = false;
  state.eligibleOpen = false;

  if (draft.mode === "channel") {
    if (publish) {
      state.messages.push({
        id: "m-" + Date.now(),
        type: "deliberation",
        delibId: id,
        author: "Ravi",
        time: "agora",
      });
      navigate(`/channels/d/${id}`);
      toast("Deliberação publicada em #operações");
    } else {
      navigate("/channels");
      toast("Rascunho salvo — só você vê");
    }
  } else if (publish) {
    navigate(`/deliberations/${id}`);
    toast("Deliberação publicada");
  } else {
    state.listTab = "draft";
    navigate("/deliberations");
    toast("Rascunho salvo — só você vê");
  }
}

/* ── Página de detalhe ──────────────────────────────────────── */

function confirmCloseHtml(d) {
  return `<div class="confirm-strip" role="alertdialog" aria-label="Confirmar encerramento da votação">
    <span class="confirm-mark">${icon("lock")}</span>
    <div class="confirm-copy">
      <strong>Encerrar a votação?</strong>
      <p>O resultado fica congelado e ninguém pode votar depois. Não há como reabrir.</p>
    </div>
    <div class="confirm-actions">
      <button type="button" class="btn btn-secondary btn-sm" data-action="cancel-close">Cancelar</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="close-round" data-id="${d.id}">Encerrar agora</button>
    </div>
  </div>`;
}

function expiredStripHtml(d) {
  return `<div class="deadline-strip" role="status">
    <span class="confirm-mark">${icon("clock")}</span>
    <div class="confirm-copy">
      <strong>Encerrada por prazo em ${esc(fmtDeadline(d.deadline))}</strong>
      <p>O prazo venceu. O resultado já está fechado e não aceita mais votos. Consolide o encerramento para publicar o resultado.</p>
    </div>
    ${state.viewer === "observer" ? "" : `<div class="confirm-actions"><button type="button" class="btn btn-primary btn-sm" data-action="close-round" data-id="${d.id}">Consolidar encerramento</button></div>`}
  </div>`;
}

function shareStripHtml(d) {
  return `<div class="share-strip" role="status">
    <span class="share-mark">${icon("link")}</span>
    <div class="share-copy">
      <strong>Link copiado</strong>
      <p><code>https://orgmap.work/deliberations/${esc(d.id)}?organizationId=onda</code></p>
      <p class="side-note">Quem abrir cai no login e volta para esta deliberação. Simule a chegada como visitante${d.id === "d-choose" ? " e entre como Marina para ver o modo observador" : ""}.</p>
    </div>
    <button type="button" class="btn btn-secondary btn-sm" data-action="open-link-sim" data-id="${d.id}">Abrir como visitante</button>
  </div>`;
}

function observerBannerHtml(d) {
  if (state.viewer !== "observer") return "";
  const eligible = isEligible(d);
  return `<div class="observer-banner" role="status">
    <span class="observer-mark">${icon("eye")}</span>
    <div class="observer-copy">
      <strong>Você está vendo como Marina · Círculo Produto</strong>
      <p>${eligible ? `Como o destino é ${esc(targetDisplay(d.target, d.includeChildren))}, Marina é elegível nesta votação.` : `Esta deliberação é de ${esc(targetDisplay(d.target, d.includeChildren))}: Marina pode acompanhar, mas não vota.`}</p>
    </div>
    <button type="button" class="btn btn-secondary btn-sm" data-action="switch-viewer" data-viewer="ravi">Voltar para Ravi</button>
  </div>`;
}

function detailPageHtml(id) {
  const d = getDelib(id);
  if (!d) return `<div class="page"><p class="empty-state">Deliberação não encontrada.</p></div>`;
  const fmt = byFormat(d.formatId);
  const group = groupOf(fmt);
  const status = statusMeta(d);
  const canManage = state.viewer !== "observer";
  const closedLike = isClosedLike(d);

  return `<div class="page">
    <button type="button" class="back-link" data-action="go-catalog">${icon("arrowLeft")} Deliberações</button>
    <header class="detail-head">
      <div class="detail-head-main">
        <div class="head-badges">
          <span class="pill pill--${status.tone}">${status.label}</span>
          <span class="pill pill--ghost">${icon(fmt.id)} ${esc(fmt.name)}</span>
          <span class="pill pill--ghost">${icon("structure")} ${esc(targetDisplay(d.target, d.includeChildren))}</span>
          ${d.origin ? `<span class="pill pill--ghost">${icon("chat")} #${esc(d.origin.channel)}</span>` : ""}
        </div>
        <h1>${esc(d.title)}</h1>
        <p class="detail-meta">
          <span>Criada por ${esc(d.createdBy)}</span><span>·</span><span>${esc(d.createdLabel)}</span>
          ${d.status === "open" && d.deadline && !isExpired(d) ? `<span>·</span><span>${icon("clock")} Prazo ${esc(fmtDeadline(d.deadline))}</span>` : ""}
          ${isExpired(d) && d.deadline ? `<span>·</span><span>${icon("clock")} Venceu em ${esc(fmtDeadline(d.deadline))}</span>` : ""}
          ${d.status === "closed" && d.deadline ? `<span>·</span><span>Encerrada em ${esc(fmtDeadline(d.deadline))}</span>` : ""}
        </p>
      </div>
      <div class="detail-actions">
        ${d.status === "draft" && canManage ? `<button type="button" class="btn btn-primary" data-action="open-draft" data-id="${d.id}">${icon("play")} Abrir votação</button>` : ""}
        ${d.status === "open" && !isExpired(d) && canManage ? `<button type="button" class="btn btn-secondary" data-action="ask-close" data-id="${d.id}">${icon("lock")} Encerrar votação</button>` : ""}
        ${d.status !== "draft" ? `<button type="button" class="btn btn-secondary" data-action="copy-link" data-id="${d.id}">${icon("link")} Copiar link</button>` : ""}
      </div>
    </header>

    ${observerBannerHtml(d)}
    ${state.shareDelib === d.id ? shareStripHtml(d) : ""}

    <div class="detail-grid">
      <div class="detail-main">
        ${state.confirmClose === d.id ? confirmCloseHtml(d) : ""}
        ${isExpired(d) ? expiredStripHtml(d) : ""}
        ${d.context ? `<section class="panel"><h2>Contexto</h2><p class="context-text">${esc(d.context)}</p></section>` : ""}
        ${d.status === "draft" ? `<section class="panel draft-panel"><span class="note-badge">${icon("lock")}</span><div><h2>Rascunho privado</h2><p class="side-note" style="margin-top:4px">Só você vê este rascunho. Ao abrir a votação, os elegíveis são notificados e o card aparece no canal de origem${d.origin ? " (#operações)" : ""}.</p></div></section>` : ""}
        ${votePanelHtml(d, fmt)}
        ${closedLike ? resultsPanelHtml(d) : ""}
        ${outcomeHtml(d)}
      </div>
      <aside class="detail-side">
        ${aboutCardHtml(fmt)}
        ${participationCardHtml(d)}
        ${d.origin ? originCardHtml(d) : ""}
      </aside>
    </div>
  </div>`;
}

/* ── Canais ─────────────────────────────────────────────────── */

function avatarHtml(name, colorClass, size = "") {
  return `<span class="avatar avatar--${colorClass}${size ? " " + size : ""}">${esc(name.slice(0, 1))}</span>`;
}

function chatMessageHtml(message) {
  return `<div class="msg">
    ${avatarHtml(message.author, message.color || "teal", "avatar--md")}
    <div class="msg-body">
      <div class="msg-head"><span class="msg-author">${esc(message.author)}</span><span class="msg-time">${esc(message.time)}</span></div>
      <p class="msg-text">${esc(message.text)}</p>
      ${message.sourceForDelib ? `<button type="button" class="msg-action" data-action="from-message" data-message="${message.id}">${icon("nav_deliberacoes")} Criar deliberação a partir desta mensagem</button>` : ""}
    </div>
  </div>`;
}

function chatCardHtml(message) {
  const d = getDelib(message.delibId);
  if (!d) return "";
  const fmt = byFormat(d.formatId);
  const status = statusMeta(d);
  const voted = allBallots(d).length;
  const eligible = d.eligible || eligibleCount(d.target, d.includeChildren);
  const myVote = state.myVotes[d.id];
  const closedLike = isClosedLike(d);
  const result = closedLike ? tally(d) : null;
  return `<div class="msg-delib">
    ${avatarHtml(message.author, "teal", "avatar--md")}
    <div class="msg-body">
      <div class="msg-head"><span class="msg-author">${esc(message.author)}</span><span class="msg-time">${esc(message.time)}</span></div>
      <div class="dcm${closedLike ? " dcm--closed" : ""}${currentDelibId() === d.id ? " is-open" : ""}">
        <div class="dcm-head">
          <span class="dcm-eyebrow">${icon(fmt.id)} Deliberação · ${esc(fmt.name)}</span>
          <span class="pill pill--${status.tone}">${status.label}</span>
        </div>
        <h3>${esc(d.title)}</h3>
        ${d.status === "open" && !isExpired(d) ? `<p class="dcm-question">${esc(fmt.options[0]?.label || "")} · ${esc(fmt.options[1]?.label || "")}${fmt.options[2] ? " · " + esc(fmt.options[2].label) : ""}</p>` : ""}
        <div class="dcm-meta">
          <span>${icon("structure")} ${esc(targetDisplay(d.target, d.includeChildren))}</span>
          <span>·</span>
          <span>${d.status === "open" && d.deadline && !isExpired(d) ? `${icon("clock")} até ${esc(fmtDeadline(d.deadline))}` : isExpired(d) ? "resultado fechado · falta publicar" : d.status === "closed" ? "resultado congelado" : "rascunho"}</span>
          <span>·</span>
          <span>${voted} de ${eligible} votaram</span>
        </div>
        ${myVote && d.status === "open" && !isExpired(d) ? `<div class="dcm-voted">${icon("check")} Você votou: ${esc(voteSummary(d, myVote))}</div>` : ""}
        ${result ? `<div class="dcm-mini-results">${barRows(result, { limit: 3, compact: true })}</div>` : ""}
        ${d.outcome ? `<p class="dcm-outcome">${esc(d.outcome.content)}</p>` : ""}
        <div class="dcm-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="open-panel" data-id="${d.id}">${d.status === "open" && !isExpired(d) ? (isEligible(d) ? (myVote ? "Ver voto" : "Votar") : "Ver") : "Ver resultado"}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="open-detail" data-id="${d.id}">Abrir página</button>
        </div>
      </div>
    </div>
  </div>`;
}

function chatFeedHtml() {
  return `<div class="day-sep"><span>Hoje</span></div>
    ${state.messages
      .map((message) => (message.type === "deliberation" ? chatCardHtml(message) : chatMessageHtml(message)))
      .join("")}`;
}

function channelPickerHtml() {
  return `<header class="panel-head-bar">
      <div class="ph-title">${icon("nav_deliberacoes")} Nova deliberação</div>
      <button type="button" class="icon-btn" data-action="close-panel" aria-label="Fechar">${icon("x")}</button>
    </header>
    <div class="panel-scroll"><div class="panel-body">
      <div>
        <h2 style="font-size:21px;letter-spacing:-.025em;margin:0 0 4px">Como o grupo vai se posicionar?</h2>
        <p class="side-needed side-note" style="margin-top:0">Escolha um formato. O destino inicial é <strong>Círculo Operações</strong> e pode ser alterado no lançamento.</p>
      </div>
      <div class="picker-list">
        ${GROUPS.map(
          (group) => `<p class="picker-group-title">${esc(group.name)}</p>
          ${FORMATS.filter((f) => f.group === group.id)
            .map(
              (fmt) => `<button type="button" class="picker-item" data-action="start-format" data-format="${fmt.id}" data-mode="channel">
                <span class="fmt-ico fmt-ico--${group.id}">${icon(fmt.id)}</span>
                <div><strong>${esc(fmt.name)}</strong><small>${esc(fmt.tagline)}</small></div>
                ${icon("chevronRight")}
              </button>`,
            )
            .join("")}`,
        ).join("")}
      </div>
      <a href="#/deliberations" class="link-btn">Ver o catálogo completo ${icon("arrowUpRight")}</a>
    </div></div>`;
}

function channelComposerHtml(draft, fmt) {
  const group = groupOf(fmt);
  return `<header class="panel-head-bar">
      <button type="button" class="icon-btn" data-action="change-format" data-mode="channel" aria-label="Voltar aos formatos">${icon("arrowLeft")}</button>
      <div class="ph-title">Nova deliberação</div>
      <button type="button" class="icon-btn" data-action="close-panel" aria-label="Fechar">${icon("x")}</button>
    </header>
    <div class="panel-scroll"><div class="panel-body">
      <div class="panel-format-head">
        <span class="fmt-ico fmt-ico--${group.id}">${icon(fmt.id)}</span>
        <div><h2>${esc(fmt.name)}</h2><p>${esc(fmt.tagline)}</p></div>
      </div>
      <p class="side-lede" style="margin:0">${esc(fmt.lede)}</p>
      <details class="when-details"><summary>Quando usar</summary><ul class="when-list when-list--compact">${fmt.when.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></details>
      <div class="form-card form-card--panel">${composerFieldsHtml(draft, fmt, true)}</div>
    </div></div>`;
}

function channelPanelHtml(panel) {
  if (panel.type === "picker") return channelPickerHtml();
  if (panel.type === "composer") {
    const fmt = byFormat(panel.formatId);
    if (!fmt) return "";
    const draft = ensureDraft(panel.formatId, "channel");
    return channelComposerHtml(draft, fmt);
  }
  if (panel.type === "detail") {
    const d = getDelib(panel.id);
    if (!d) return `<header class="panel-head-bar"><div class="ph-title">Deliberação</div><button type="button" class="icon-btn" data-action="close-panel">${icon("x")}</button></header><div class="panel-body"><p class="side-note">Deliberação não encontrada.</p></div>`;
    const fmt = byFormat(d.formatId);
    const group = groupOf(fmt);
    const status = statusMeta(d);
    const canManage = state.viewer !== "observer";
    const closedLike = isClosedLike(d);
    return `<header class="panel-head-bar">
        <div class="ph-title">${icon("nav_deliberacoes")} Deliberação</div>
        <button type="button" class="icon-btn" data-action="close-panel" aria-label="Fechar">${icon("x")}</button>
      </header>
      <div class="panel-scroll"><div class="panel-body">
        <div class="head-badges">
          <span class="pill pill--${status.tone}">${status.label}</span>
          <span class="pill pill--ghost">${icon(fmt.id)} ${esc(fmt.name)}</span>
          <span class="pill pill--ghost">${icon("structure")} ${esc(targetDisplay(d.target, d.includeChildren))}</span>
        </div>
        <div>
          <h2 style="font-size:23px;line-height:1.18;letter-spacing:-.03em;margin:0 0 6px">${esc(d.title)}</h2>
          <p class="detail-meta"><span>Criada por ${esc(d.createdBy)}</span><span>·</span><span>${esc(d.createdLabel)}</span>${d.status === "open" && d.deadline && !isExpired(d) ? `<span>·</span><span>${icon("clock")} Prazo ${esc(fmtDeadline(d.deadline))}</span>` : ""}${isExpired(d) && d.deadline ? `<span>·</span><span>${icon("clock")} Venceu em ${esc(fmtDeadline(d.deadline))}</span>` : ""}</p>
        </div>
        ${d.context ? `<p class="context-text">${esc(d.context)}</p>` : ""}
        ${state.confirmClose === d.id ? confirmCloseHtml(d) : ""}
        ${isExpired(d) ? expiredStripHtml(d) : ""}
        ${d.status === "draft" ? `<div class="draft-panel panel"><span class="note-badge">${icon("lock")}</span><div><h2>Rascunho privado</h2><p class="side-note">Só você vê. Abra a votação para publicar.</p></div></div>${canManage ? `<button type="button" class="btn btn-primary btn-full" data-action="open-draft" data-id="${d.id}">${icon("play")} Abrir votação</button>` : ""}` : ""}
        ${d.status === "open" && !isExpired(d) ? (isEligible(d) ? `<div class="panel-head" style="margin-top:2px"><h2>Seu voto</h2><span class="soft-note">${state.myVotes[d.id] ? "Registrado · pode alterar" : "Escolha uma opção"}</span></div>${!state.myVotes[d.id] || state.editingVote[d.id] ? voteBoxHtml(d, fmt) : votedBannerHtml(d, fmt)}${canManage ? `<div class="vote-actions" style="justify-content:flex-start;margin-top:2px"><button type="button" class="btn btn-secondary btn-sm" data-action="ask-close" data-id="${d.id}">${icon("lock")} Encerrar votação</button></div>` : ""}` : observerPanelHtml(d, fmt)) : ""}
        ${closedLike ? `<section class="panel" style="padding:16px">${resultsHtml(d)}</section>${outcomeHtml(d)}` : ""}
        <p class="side-note">Participação: <strong>${allBallots(d).length} de ${d.eligible || eligibleCount(d.target, d.includeChildren)}</strong> · ${esc(group.name)}</p>
      </div></div>
      <footer class="panel-footer"><button type="button" class="btn btn-secondary btn-full" data-action="open-detail" data-id="${d.id}">Abrir página inteira ${icon("arrowUpRight")}</button></footer>`;
  }
  return "";
}

function channelsHtml(panel) {
  const hasPanel = Boolean(panel);
  return `<div class="channels${hasPanel ? " channels--panel" : ""}">
    <aside class="channel-side">
      <div class="cs-head"><h2>Canais</h2><button type="button" class="icon-btn" data-action="stub" aria-label="Buscar">${icon("search")}</button></div>
      <p class="cs-label">Conversas</p>
      <button type="button" class="channel-item" data-action="stub"><span class="hash">#</span> geral</button>
      <button type="button" class="channel-item is-active" data-action="stub"><span class="hash">#</span> operações <em>3</em></button>
      <button type="button" class="channel-item" data-action="stub"><span class="hash">#</span> produto</button>
      <button type="button" class="channel-item" data-action="stub"><span class="hash">#</span> comunidade</button>
      <p class="cs-label">Diretas</p>
      <button type="button" class="channel-item" data-action="stub"><span class="avatar avatar--teal avatar--xs">A</span> Ana</button>
      <button type="button" class="channel-item" data-action="stub"><span class="avatar avatar--slate avatar--xs">B</span> Bruno</button>
      <div class="cs-footer"><button type="button" class="cs-new" data-action="stub">${icon("plus")} Criar canal</button></div>
    </aside>
    <section class="chat">
      <header class="chat-head">
        <div><h2># operações <span class="chat-unit">${icon("structure")} Círculo Operações</span></h2><p>12 membros · conversa vinculada ao círculo</p></div>
        <div class="chat-head-actions">
          <button type="button" class="icon-btn" data-action="stub" aria-label="Buscar na conversa">${icon("search")}</button>
          <button type="button" class="icon-btn" data-action="stub" aria-label="Pessoas do canal">${icon("users")}</button>
        </div>
      </header>
      <div class="chat-feed" id="chat-feed">${chatFeedHtml()}</div>
      <div class="chat-composer">
        <div class="composer-box">
          <textarea data-channel-input placeholder="Escreva em #operações…" rows="1">${esc(state.channelDraft)}</textarea>
          <div class="composer-bar">
            <div class="composer-tools">
              <button type="button" class="tool" data-action="stub">Aa</button>
              <button type="button" class="tool" data-action="stub">@</button>
              <button type="button" class="tool" data-action="stub">☺</button>
              <span class="tool-sep"></span>
              <button type="button" class="tool tool-delib" data-action="channel-new">${icon("plus")} Deliberação</button>
            </div>
            <button type="button" class="send-btn" data-action="channel-send" ${state.channelDraft.trim() ? "" : "disabled"}>Enviar</button>
          </div>
        </div>
        <p class="composer-hint">Enter para enviar · Shift+Enter para nova linha</p>
      </div>
    </section>
    ${hasPanel ? `<aside class="channel-panel">${channelPanelHtml(panel)}</aside>` : ""}
  </div>`;
}

/* ── Ações ──────────────────────────────────────────────────── */

function parseRoute() {
  const raw = location.hash.replace(/^#/, "") || "/deliberations";
  const path = raw.split("?")[0];
  const parts = path.split("/").filter(Boolean);

  if (parts[0] === "channels") {
    if (parts[1] === "d" && parts[2]) return { view: "channels", panel: { type: "detail", id: decodeURIComponent(parts[2]) } };
    if (parts[1] === "novo" && parts[2]) return { view: "channels", panel: { type: "composer", formatId: decodeURIComponent(parts[2]) } };
    if (parts[1] === "novo") return { view: "channels", panel: { type: "picker" } };
    return { view: "channels", panel: null };
  }
  if (parts[0] === "deliberations") {
    if (parts[1] === "novo" && parts[2]) return { view: "composer", formatId: decodeURIComponent(parts[2]) };
    if (parts[1]) return { view: "detail", id: decodeURIComponent(parts[1]) };
    return { view: "catalog" };
  }
  if (parts[0] === "link" && parts[1]) return { view: "link", id: decodeURIComponent(parts[1]) };
  return { view: "catalog" };
}

function navigate(path) {
  const next = "#" + path;
  if (location.hash === next) render();
  else location.hash = path;
}

function render(keepScroll = false) {
  const y = window.scrollY;
  const feed = document.getElementById("chat-feed");
  const feedScroll = feed ? feed.scrollTop : null;
  const route = parseRoute();

  let html = "";
  if (route.view === "catalog") {
    html = shell(catalogHtml(), "deliberacoes");
  } else if (route.view === "composer") {
    const fmt = byFormat(route.formatId);
    if (!fmt) {
      html = shell(catalogHtml(), "deliberacoes");
    } else {
      const draft = ensureDraft(route.formatId, "page");
      html = shell(composerPageHtml(draft, fmt), "deliberacoes");
    }
  } else if (route.view === "detail") {
    html = shell(detailPageHtml(route.id), "deliberacoes");
  } else if (route.view === "link") {
    html = linkGateHtml(route.id);
  } else if (route.view === "channels") {
    html = shell(channelsHtml(route.panel), "canais", { flush: true });
  }

  root.innerHTML = html;
  if (keepScroll) window.scrollTo(0, y);
  const nextFeed = document.getElementById("chat-feed");
  if (nextFeed) {
    if (feedScroll !== null) nextFeed.scrollTop = feedScroll;
    else if (route.view === "channels" && location.hash.includes("scrollBottom")) nextFeed.scrollTop = nextFeed.scrollHeight;
  }
}

function submitVote(id) {
  const d = getDelib(id);
  if (!d) return;
  if (isExpired(d)) {
    toast("Esta votação encerrou pelo prazo.", "error");
    return;
  }
  if (!isEligible(d)) {
    toast("Você acompanha esta deliberação, mas não vota.", "error");
    return;
  }
  const fmt = byFormat(d.formatId);
  const draft = ensureVoteDraft(d, fmt);
  let error = "";
  if (fmt.mechanic === "posicao") {
    if (!draft.option) error = "Selecione uma opção.";
    else {
      const option = d.options.find((o) => o.key === draft.option);
      if ((option?.requireReason || d.config.reasonRequired) && !draft.reason.trim())
        error = `Informe o motivo para “${option?.label || "esta opção"}”.`;
    }
  } else if (fmt.mechanic === "escolha") {
    const min = d.config.min ?? 1;
    if (draft.choices.length < min)
      error = `Escolha pelo menos ${min} opção${min === 1 ? "" : "s"}.`;
  } else if (fmt.mechanic === "pontos") {
    const used = Object.values(draft.points || {}).reduce((a, b) => a + Number(b), 0);
    if (used < 1) error = "Distribua pelo menos um ponto.";
    else if (used > (d.config.budget ?? 10)) error = "Você passou do orçamento de pontos.";
  }
  if (error) {
    toast(error, "error");
    return;
  }
  state.myVotes[id] = clone(draft);
  state.editingVote[id] = false;
  delete state.voteDrafts[id];
  toast("Voto registrado");
  render(true);
}

function closeRound(id) {
  const d = getDelib(id);
  if (!d || d.status !== "open") return;
  if (state.viewer === "observer") {
    toast("Só quem criou ou um Owner pode encerrar.", "error");
    return;
  }
  const wasExpired = isExpired(d);
  d.status = "closed";
  state.confirmClose = null;
  state.notifications.forEach((n) => {
    if (n.kind === "deadline" && n.delibId === id) n.read = true;
  });
  toast(wasExpired ? "Encerramento consolidado — resultado congelado" : "Rodada encerrada — resultado congelado");
  render(true);
}

function openDraft(id) {
  const d = getDelib(id);
  if (!d || d.status !== "draft") return;
  const fmt = byFormat(d.formatId);
  d.status = "open";
  d.eligible = eligibleCount(d.target, d.includeChildren);
  d.ballots = demoBallots(fmt, d.options, d.eligible, d.config);
  if (d.origin?.channel && !state.messages.some((m) => m.delibId === d.id)) {
    state.messages.push({
      id: "m-" + Date.now(),
      type: "deliberation",
      delibId: d.id,
      author: "Ravi",
      time: "agora",
    });
  }
  toast("Deliberação aberta para votação");
  render(true);
}

function publishOutcome(id) {
  const d = getDelib(id);
  if (!d) return;
  if (state.viewer === "observer") {
    toast("Só quem criou ou um Owner pode publicar o resultado.", "error");
    return;
  }
  const text = (state.outcomeDrafts[id] || "").trim();
  if (!text) {
    toast("Escreva o que foi decidido antes de publicar.", "error");
    return;
  }
  d.outcome = { content: text, reviewAt: null };
  state.outcomeDrafts[id] = "";
  if (!state.notifications.some((n) => n.kind === "outcome" && n.delibId === id)) {
    state.notifications.unshift({
      id: "n-outcome-" + id,
      kind: "outcome",
      delibId: id,
      title: "Resultado publicado",
      body: `${d.title} · veja o resultado e o que foi decidido.`,
      meta: "agora · enviado aos elegíveis",
      read: true,
    });
  }
  toast("Resultado publicado · elegíveis notificados · card atualizado no canal");
  render(true);
}

function sendChannelMessage() {
  const text = state.channelDraft.trim();
  if (!text) return;
  state.messages.push({ id: "m-" + Date.now(), author: "Ravi", color: "green", time: "agora", text });
  state.channelDraft = "";
  render(true);
  const feed = document.getElementById("chat-feed");
  if (feed) feed.scrollTop = feed.scrollHeight;
}

/* ── Eventos ────────────────────────────────────────────────── */

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) {
    if (state.targetOpen && !event.target.closest(".target-picker")) {
      state.targetOpen = false;
      render(true);
    }
    return;
  }
  const action = target.dataset.action;
  const draft = state.draft;

  switch (action) {
    case "stub":
      event.preventDefault();
      toast("Protótipo: só Deliberações e Canais estão navegáveis.");
      break;
    case "scroll-formats":
      document.getElementById("formatos")?.scrollIntoView({ behavior: "smooth", block: "start" });
      break;
    case "start-format":
      startComposer(target.dataset.format, target.dataset.mode || "page");
      break;
    case "change-format":
      state.draft = null;
      state.targetOpen = false;
      navigate(target.dataset.mode === "channel" ? "/channels/novo" : "/deliberations");
      break;
    case "toggle-target":
      if (!draft) break;
      state.targetOpen = !state.targetOpen;
      render(true);
      break;
    case "pick-target":
      if (!draft) break;
      draft.target = target.dataset.target;
      state.targetOpen = false;
      state.eligibleOpen = false;
      render(true);
      break;
    case "toggle-eligible":
      if (!draft) break;
      state.eligibleOpen = !state.eligibleOpen;
      render(true);
      break;
    case "add-option":
      if (!draft) break;
      if (draft.options.length >= 30) {
        toast("Máximo de 30 opções.");
        break;
      }
      draft.options.push({ key: nextOptionKey(draft.options), label: "", hint: "", requireReason: false });
      draft.sample = defaultSample(byFormat(draft.formatId), draft.options);
      render(true);
      {
        const inputs = [...document.querySelectorAll("[data-draft-option]")];
        inputs[inputs.length - 1]?.focus();
      }
      break;
    case "remove-option":
      if (!draft) break;
      if (draft.options.length <= 2) {
        toast("Precisa de pelo menos 2 opções.");
        break;
      }
      draft.options.splice(Number(target.dataset.index), 1);
      draft.sample = defaultSample(byFormat(draft.formatId), draft.options);
      render(true);
      break;
    case "sample-option":
      if (!draft) break;
      draft.sample.option = draft.options[Number(target.dataset.index)]?.key || null;
      render(true);
      break;
    case "sample-choice": {
      if (!draft) break;
      const key = draft.options[Number(target.dataset.index)]?.key;
      if (!key) break;
      if (draft.sample.choices.includes(key)) {
        draft.sample.choices = draft.sample.choices.filter((k) => k !== key);
      } else if (draft.sample.choices.length >= (draft.max || 2)) {
        toast(`Você atingiu o limite de ${draft.max} escolhas.`);
        break;
      } else {
        draft.sample.choices.push(key);
      }
      render(true);
      break;
    }
    case "sample-score": {
      if (!draft) break;
      const min = draft.scaleMin ?? 0;
      const max = draft.scaleMax ?? 10;
      const current = draft.sample.scores?.[target.dataset.key] ?? min;
      const next = Math.max(min, Math.min(max, current + Number(target.dataset.delta)));
      draft.sample.scores[target.dataset.key] = next;
      render(true);
      break;
    }
    case "sample-point": {
      if (!draft) break;
      const budget = draft.budget ?? 10;
      const used = Object.values(draft.sample.points || {}).reduce((a, b) => a + Number(b), 0);
      const current = draft.sample.points?.[target.dataset.key] ?? 0;
      const delta = Number(target.dataset.delta);
      if (delta > 0 && used >= budget) {
        toast("Você já distribuiu todos os pontos.");
        break;
      }
      const next = Math.max(0, current + delta);
      draft.sample.points[target.dataset.key] = next;
      render(true);
      break;
    }
    case "sample-order": {
      if (!draft) break;
      const index = Number(target.dataset.index);
      const nextIndex = index + Number(target.dataset.delta);
      const order = [...draft.sample.order];
      if (nextIndex < 0 || nextIndex >= order.length) break;
      [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
      draft.sample.order = order;
      render(true);
      break;
    }
    case "save-draft":
      saveDraft(false);
      break;
    case "publish-delib":
      saveDraft(true);
      break;
    case "tab":
      state.listTab = target.dataset.tab;
      render(true);
      break;
    case "go-catalog":
      navigate("/deliberations");
      break;
    case "open-detail":
      navigate(`/deliberations/${target.dataset.id}`);
      break;
    case "open-panel":
      navigate(`/channels/d/${target.dataset.id}`);
      break;
    case "open-panel-from-detail":
      navigate(`/channels/d/${target.dataset.id}`);
      break;
    case "close-panel":
      navigate("/channels");
      break;
    case "channel-new":
      state.draft = null;
      state.targetOpen = false;
      navigate("/channels/novo");
      break;
    case "from-message":
      startComposer("checagem", "channel", { fromMessage: target.dataset.message });
      break;
    case "vote-option": {
      const id = currentDelibId();
      const d = id && getDelib(id);
      if (!d) break;
      const vote = ensureVoteDraft(d, byFormat(d.formatId));
      vote.option = d.options[Number(target.dataset.index)]?.key || "";
      render(true);
      break;
    }
    case "vote-choice": {
      const id = currentDelibId();
      const d = id && getDelib(id);
      if (!d) break;
      const fmt = byFormat(d.formatId);
      const vote = ensureVoteDraft(d, fmt);
      const key = d.options[Number(target.dataset.index)]?.key;
      if (!key) break;
      const max = d.config.max ?? d.options.length;
      if (vote.choices.includes(key)) {
        vote.choices = vote.choices.filter((k) => k !== key);
      } else if (vote.choices.length >= max) {
        toast(`Você atingiu o limite de ${max} escolhas.`);
        break;
      } else {
        vote.choices.push(key);
      }
      render(true);
      break;
    }
    case "vote-points": {
      const d = getDelib(target.dataset.id);
      if (!d) break;
      const vote = ensureVoteDraft(d, byFormat(d.formatId));
      const budget = d.config.budget ?? 10;
      const used = Object.values(vote.points).reduce((a, b) => a + Number(b), 0);
      const delta = Number(target.dataset.delta);
      const next = (vote.points[target.dataset.key] || 0) + delta;
      if (next < 0) break;
      if (delta > 0 && used >= budget) {
        toast("Você já distribuiu todos os pontos.");
        break;
      }
      vote.points[target.dataset.key] = next;
      render(true);
      break;
    }
    case "vote-order": {
      const d = getDelib(target.dataset.id);
      if (!d) break;
      const vote = ensureVoteDraft(d, byFormat(d.formatId));
      const index = Number(target.dataset.index);
      const nextIndex = index + Number(target.dataset.delta);
      if (nextIndex < 0 || nextIndex >= vote.order.length) break;
      const order = [...vote.order];
      [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
      vote.order = order;
      render(true);
      break;
    }
    case "submit-vote":
      submitVote(target.dataset.id);
      break;
    case "edit-vote": {
      const id = target.dataset.id;
      state.editingVote[id] = true;
      state.voteDrafts[id] = state.myVotes[id] ? clone(state.myVotes[id]) : null;
      if (!state.voteDrafts[id]) {
        state.voteDrafts[id] = emptyResponse(getDelib(id), byFormat(getDelib(id).formatId));
      }
      render(true);
      break;
    }
    case "ask-close":
      state.confirmClose = target.dataset.id;
      render(true);
      break;
    case "cancel-close":
      state.confirmClose = null;
      render(true);
      break;
    case "close-round":
      closeRound(target.dataset.id);
      break;
    case "open-draft":
      openDraft(target.dataset.id);
      break;
    case "publish-outcome":
      publishOutcome(target.dataset.id);
      break;
    case "copy-link": {
      const id = target.dataset.id;
      if (!id) break;
      state.shareDelib = id;
      const url = `https://orgmap.work/deliberations/${id}?organizationId=onda`;
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).catch(() => {});
      toast("Link copiado.");
      render(true);
      break;
    }
    case "open-link-sim":
      if (target.dataset.id) navigate(`/link/${target.dataset.id}`);
      break;
    case "link-login":
      switchViewer(target.dataset.viewer === "observer" ? "observer" : "ravi");
      if (target.dataset.id) navigate(`/deliberations/${target.dataset.id}`);
      break;
    case "switch-viewer":
      switchViewer(target.dataset.viewer === "observer" ? "observer" : "ravi");
      toast(state.viewer === "observer" ? "Agora vendo como Marina (observadora)" : "Agora vendo como Ravi (Owner)");
      render(true);
      break;
    case "toggle-notifs":
      state.notifOpen = !state.notifOpen;
      render(true);
      break;
    case "close-notifs":
      state.notifOpen = false;
      render(true);
      break;
    case "notif-tab":
      state.notifTab = target.dataset.tab === "mail" ? "mail" : "bell";
      render(true);
      break;
    case "open-notif": {
      const notification = getNotification(target.dataset.notif);
      if (!notification) break;
      notification.read = true;
      state.notifOpen = false;
      navigate(`/deliberations/${notification.delibId}`);
      break;
    }
    case "mark-all-read":
      state.notifications.forEach((n) => {
        n.read = true;
      });
      toast("Notificações marcadas como lidas");
      render(true);
      break;
    case "channel-send":
      sendChannelMessage();
      break;
    default:
      break;
  }
});

document.addEventListener("input", (event) => {
  const target = event.target;
  if (target.matches("[data-draft-field]")) {
    const draft = state.draft;
    if (!draft) return;
    const field = target.dataset.draftField;
    const numeric = ["min", "max", "scaleMin", "scaleMax", "budget"];
    if (target.type === "checkbox") draft[field] = target.checked;
    else draft[field] = numeric.includes(field) ? Number(target.value) : target.value;
    syncPublishButtons();
    refreshComposerPreview();
    return;
  }
  if (target.matches("[data-draft-option]")) {
    const draft = state.draft;
    if (!draft) return;
    const option = draft.options[Number(target.dataset.draftOption)];
    if (option) option.label = target.value;
    syncPublishButtons();
    refreshComposerPreview();
    return;
  }
  if (target.matches("[data-vote-reason]")) {
    const id = target.dataset.voteReason;
    const d = getDelib(id);
    if (!d) return;
    const fmt = byFormat(d.formatId);
    ensureVoteDraft(d, fmt).reason = target.value;
    return;
  }
  if (target.matches("[data-score-key]")) {
    const id = target.dataset.delibId;
    const d = getDelib(id);
    if (!d) return;
    const fmt = byFormat(d.formatId);
    const vote = ensureVoteDraft(d, fmt);
    vote.scores[target.dataset.scoreKey] = Number(target.value);
    const output = target.closest(".score-row")?.querySelector("output");
    if (output) output.textContent = target.value;
    return;
  }
  if (target.matches("[data-outcome-input]")) {
    state.outcomeDrafts[target.dataset.outcomeInput] = target.value;
    return;
  }
  if (target.matches("[data-channel-input]")) {
    state.channelDraft = target.value;
    const send = document.querySelector(".send-btn");
    if (send) send.disabled = !state.channelDraft.trim();
  }
});

document.addEventListener("change", (event) => {
  const target = event.target;
  if (target.matches('[data-draft-field="includeChildren"]') && state.draft) {
    state.draft.includeChildren = target.checked;
    render(true);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.target.matches("[data-channel-input]") && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendChannelMessage();
  }
});

window.addEventListener("hashchange", () => {
  state.targetOpen = false;
  state.confirmClose = null;
  render();
});

function currentDelibId() {
  const hash = location.hash;
  const panelMatch = /^#\/channels\/d\/([^/?]+)/.exec(hash);
  if (panelMatch) return decodeURIComponent(panelMatch[1]);
  const detailMatch = /^#\/deliberations\/([^/?]+)/.exec(hash);
  if (detailMatch && detailMatch[1] !== "novo") return decodeURIComponent(detailMatch[1]);
  return null;
}

render();
