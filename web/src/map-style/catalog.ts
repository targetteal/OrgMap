import { DEFAULT_MAP_STYLE, type MapStyle, type MapStyleChoiceKey, type MapStyleRangeKey } from "../../../packages/contracts/map-style";

/** Plain-language labels for the map style editor. Written for people who
 * do not know design vocabulary: say what changes on the map. */
export type ChoiceControl<K extends MapStyleChoiceKey = MapStyleChoiceKey> = {
  kind: "choice"; key: K; label: string; hint: string;
  options: { value: MapStyle[K]; label: string }[];
};
export type RangeControl = { kind: "range"; key: MapStyleRangeKey; label: string; hint: string; format: (value: number) => string; fine: true };
export type MapStyleControl = ChoiceControl | RangeControl;
export type MapStyleSection = { id: string; title: string; hint: string; controls: MapStyleControl[] };

const choice = <K extends MapStyleChoiceKey>(key: K, label: string, hint: string, options: ChoiceControl<K>["options"]): ChoiceControl =>
  ({ kind: "choice", key, label, hint, options }) as unknown as ChoiceControl;
const times = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "×";
const percent = (value: number) => Math.round(value * 100) + "%";

const fine = (key: MapStyleRangeKey, label: string, hint: string, format: (value: number) => string): RangeControl => ({ kind: "range", key, label, hint, format, fine: true });
const onOff = (key: "textureRoles" | "faces" | "cascade", label: string, hint: string) => choice(key, label, hint, [{ value: "off", label: "Não" }, { value: "on", label: "Sim" }]);

export const mapStyleSections: MapStyleSection[] = [
  {
    id: "colors", title: "Cores e fundo", hint: "O clima geral do mapa. As cores seguem a paleta da organização.",
    controls: [
      choice("fill", "Como a cor muda de um nível para outro", "Ajuda a perceber o que está dentro do quê.", [
        { value: "steps", label: "Escurece a cada nível" },
        { value: "alternate", label: "Alterna claro e escuro" },
        { value: "flat", label: "Mesma cor em todos" },
        { value: "light", label: "Tudo bem claro" },
      ]),
      choice("background", "Fundo atrás do mapa", "Aparece em volta da organização.", [
        { value: "plain", label: "Liso" },
        { value: "dots", label: "Pontilhado" },
        { value: "grid", label: "Quadriculado" },
        { value: "paper", label: "Papel" },
        { value: "white", label: "Branco" },
      ]),
      fine("fillStrength", "Força da cor", "Em 0% os círculos ficam brancos; em 100% usam a cor cheia.", percent),
    ],
  },
  {
    id: "circles", title: "Círculos", hint: "A linha e o espaço de cada círculo.",
    controls: [
      choice("border", "Linha em volta do círculo", "Tracinhos e pedaços também mostram quantos itens o círculo tem.", [
        { value: "line", label: "Linha simples" },
        { value: "double", label: "Linha dupla" },
        { value: "ticks", label: "Tracinhos, 1 por papel" },
        { value: "segments", label: "Em pedaços, 1 por item" },
        { value: "none", label: "Sem linha" },
      ]),
      choice("strokeColor", "Cor da linha", "A cor de destaque usa a cor principal da organização.", [
        { value: "soft", label: "Suave" },
        { value: "ink", label: "Escura" },
        { value: "primary", label: "Cor de destaque" },
        { value: "surface", label: "Branca" },
      ]),
      fine("borderWeight", "Espessura da linha", "Mais grossa fica mais fácil de ver de longe.", times),
      fine("strokeFall", "Linha mais fina nos círculos de dentro", "Deixa os círculos de fora mais marcados.", percent),
      fine("rim", "Brilho na borda", "Um reflexo leve que dá volume, sem usar sombra.", percent),
      fine("spacing", "Espaço entre os círculos", "Mais espaço deixa o mapa mais arejado. O mapa se reorganiza.", times),
      fine("nameSpace", "Espaço para o nome no topo", "Mais espaço deixa o nome e os números mais legíveis; os itens de dentro ficam um pouco menores.", times),
    ],
  },
  {
    id: "textures", title: "Texturas", hint: "Um desenho leve dentro dos círculos, que ajuda a separar os níveis.",
    controls: [
      choice("texture", "Desenho dentro dos círculos", "Dá personalidade sem mudar as cores.", [
        { value: "none", label: "Nenhum" },
        { value: "dots", label: "Pontinhos" },
        { value: "lines", label: "Riscos finos" },
        { value: "checks", label: "Xadrez" },
        { value: "grid", label: "Quadriculado" },
        { value: "waves", label: "Ondas" },
        { value: "grain", label: "Granulado" },
      ]),
      choice("textureWhere", "Onde o desenho aparece", "Só nos de dentro deixa o círculo de fora liso.", [
        { value: "all", label: "Em todos os círculos" },
        { value: "inner", label: "Só nos círculos de dentro" },
        { value: "alternate", label: "Um nível sim, outro não" },
      ]),
      onOff("textureRoles", "Desenho também nos papéis", "Mais suave que nos círculos."),
      fine("textureStrength", "Intensidade do desenho", "Mais fraco deixa os nomes mais fáceis de ler.", percent),
      fine("textureScale", "Tamanho do desenho", "Maior fica mais visível de longe.", times),
    ],
  },
  {
    id: "roles", title: "Papéis", hint: "As bolinhas dentro de cada círculo.",
    controls: [
      choice("roleFill", "Cor de fundo do papel", "Branco é como hoje; as outras opções tiram o “vazio” das bolinhas.", [
        { value: "white", label: "Branco" },
        { value: "tint", label: "Cor do círculo, mais clara" },
        { value: "neutral", label: "Cinza-claro" },
        { value: "level", label: "Igual ao círculo" },
      ]),
      choice("vacant", "Papel sem ninguém", "Usa a cor de alerta e aparece na legenda, para ficar claro onde falta gente.", [
        { value: "plain", label: "Igual aos outros" },
        { value: "dashed", label: "Linha tracejada" },
        { value: "hatch", label: "Riscado de alerta" },
        { value: "tint", label: "Fundo de alerta" },
      ]),
      choice("roleSize", "Tamanho dos papéis", "“Maior com mais pessoas” mostra onde há mais gente. O mapa se reorganiza para caber os tamanhos novos.", [
        { value: "uniform", label: "Todos iguais" },
        { value: "people", label: "Maior com mais pessoas" },
      ]),
      fine("roleTint", "Quanto de cor no papel", "Vale para “Cor do círculo, mais clara”.", percent),
    ],
  },
  {
    id: "people", title: "Pessoas", hint: "Quem cuida de cada papel.",
    controls: [
      choice("people", "Como mostrar quem cuida do papel", "As fotos usam o perfil de cada pessoa. No anel, cada trecho é uma pessoa; o nome aparece ao passar o mouse.", [
        { value: "photos", label: "Fotos" },
        { value: "initials", label: "Iniciais" },
        { value: "ring", label: "Anel em trechos" },
        { value: "ringPhotos", label: "Anel e fotos" },
        { value: "none", label: "Não mostrar" },
      ]),
      onOff("faces", "Rostos na borda dos círculos", "Ficam por dentro da borda, embaixo; o mapa abre espaço para eles. Aparecem quando o círculo está grande o bastante na tela."),
    ],
  },
  {
    id: "names", title: "Nomes e números", hint: "Onde e como aparecem os nomes.",
    controls: [
      choice("circleNames", "Nome dos círculos", "Vale para círculos que têm outros círculos ou papéis dentro.", [
        { value: "arc", label: "Curvo no topo" },
        { value: "pill", label: "Numa etiqueta no topo" },
      ]),
      choice("nameCase", "Letras do nome do círculo", "Maiúsculas ocupam mais espaço; nomes longos podem ficar menores.", [
        { value: "normal", label: "Normais" },
        { value: "upper", label: "MAIÚSCULAS" },
      ]),
      choice("count", "Números de cada círculo", "Abaixo do nome, o número só aparece onde cabe sem encostar no nome. A etiqueta mostra só os papéis.", [
        { value: "none", label: "Não mostrar" },
        { value: "below", label: "Abaixo do nome" },
        { value: "badge", label: "Etiqueta na borda" },
      ]),
      choice("countOf", "O que contar", "Pessoas conta cada uma uma vez só, mesmo que cuide de vários papéis dentro do círculo.", [
        { value: "roles", label: "Papéis" },
        { value: "rolesCircles", label: "Papéis e círculos" },
        { value: "all", label: "Papéis, círculos e pessoas" },
      ]),
      choice("header", "Título no canto do mapa", "Repete o nome do círculo aberto, em tamanho grande.", [
        { value: "none", label: "Sem título" },
        { value: "title", label: "Título com nível" },
      ]),
      choice("nameWeight", "Peso da letra", "Letra mais forte lê melhor em telas pequenas.", [
        { value: "regular", label: "Leve" },
        { value: "semibold", label: "Normal" },
        { value: "bold", label: "Forte" },
      ]),
      fine("nameScale", "Tamanho dos nomes de círculo", "Os nomes nunca passam do espaço que o círculo tem.", times),
      fine("roleScale", "Tamanho dos nomes de papel", "Os nomes nunca passam do espaço que o papel tem.", times),
    ],
  },
  {
    id: "legend", title: "Legenda", hint: "Uma caixinha que explica o que cada coisa significa.",
    controls: [
      choice("legend", "Mostrar legenda", "A legenda se monta sozinha a partir das suas escolhas.", [
        { value: "off", label: "Não mostrar" },
        { value: "corner", label: "No canto do mapa" },
      ]),
    ],
  },
  {
    id: "motion", title: "Movimento", hint: "Como o mapa se mexe ao aproximar e afastar.",
    controls: [
      choice("motion", "Velocidade", "Se você pediu menos movimento nas preferências de acessibilidade, o mapa não anima.", [
        { value: "quick", label: "Mais rápido" },
        { value: "normal", label: "Normal" },
        { value: "calm", label: "Mais calmo" },
      ]),
      onOff("cascade", "Itens de dentro aparecem um a um", "Ao abrir um círculo, o que está dentro surge em sequência."),
    ],
  },
];

export type MapStylePreset = { id: string; name: string; description: string; style: Partial<MapStyle> };
export const mapStylePresets: MapStylePreset[] = [
  { id: "today", name: "Mapa de hoje", description: "O mapa como sempre foi.", style: {} },
  { id: "polished", name: "Caprichado", description: "Linha dupla, pontinhos leves e papéis com um toque de cor.", style: { border: "double", texture: "dots", textureStrength: 0.35, nameWeight: "bold", roleFill: "tint", roleTint: 0.3, rim: 0.5, cascade: "on" } },
  { id: "atlas", name: "Atlas", description: "Nomes em maiúsculas, título grande, rostos na borda e fundo pontilhado.", style: { border: "double", texture: "dots", textureWhere: "inner", textureStrength: 0.4, roleFill: "tint", people: "ringPhotos", faces: "on", nameCase: "upper", count: "below", countOf: "all", header: "title", background: "dots", legend: "corner", cascade: "on" } },
  { id: "dial", name: "Mostrador", description: "Um tracinho por papel na borda e a quantidade numa etiqueta.", style: { border: "ticks", fill: "light", circleNames: "pill", strokeColor: "ink", borderWeight: 1.25, strokeFall: 0.5, rim: 0.7, count: "badge", roleFill: "neutral", people: "initials", legend: "corner" } },
  { id: "engraving", name: "Gravura", description: "Só linhas e riscos, como um desenho impresso.", style: { fill: "alternate", fillStrength: 0.35, texture: "lines", textureWhere: "alternate", textureStrength: 0.45, border: "line", strokeColor: "ink", borderWeight: 1.75, strokeFall: 0.65, vacant: "hatch", nameCase: "upper", count: "below", nameWeight: "bold", background: "paper" } },
  { id: "topography", name: "Topografia", description: "Cores alternadas e ondas, como um mapa de relevo.", style: { fill: "alternate", texture: "waves", textureWhere: "alternate", textureStrength: 0.6, roleFill: "tint", background: "dots", header: "title", cascade: "on" } },
  { id: "vacancies", name: "Onde falta gente", description: "Papéis sem ninguém saltam aos olhos.", style: { fill: "light", border: "none", roleFill: "tint", vacant: "tint", people: "ring", nameCase: "upper", count: "below", countOf: "all", legend: "corner" } },
  { id: "people", name: "Papéis são pessoas", description: "Um trecho de anel por pessoa, fotos e rostos na borda.", style: { people: "ringPhotos", fill: "light", border: "double", faces: "on", vacant: "hatch", nameCase: "upper" } },
  { id: "weight", name: "Peso real", description: "Papéis maiores quando têm mais gente.", style: { roleSize: "people", roleFill: "tint", people: "ringPhotos", legend: "corner" } },
];
export const presetStyle = (preset: MapStylePreset): MapStyle => ({ ...DEFAULT_MAP_STYLE, ...preset.style });
export function sectionIsDefault(section: MapStyleSection, style: MapStyle) {
  return section.controls.every(control => style[control.key] === DEFAULT_MAP_STYLE[control.key]);
}
