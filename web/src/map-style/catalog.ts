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

export const mapStyleSections: MapStyleSection[] = [
  {
    id: "circles", title: "Círculos", hint: "A cor e a linha de cada círculo.",
    controls: [
      choice("fill", "Como a cor muda de um nível para outro", "Ajuda a perceber o que está dentro do quê.", [
        { value: "steps", label: "Escurece a cada nível" },
        { value: "alternate", label: "Alterna claro e escuro" },
        { value: "flat", label: "Mesma cor em todos" },
        { value: "light", label: "Tudo bem claro" },
      ]),
      choice("border", "Linha em volta do círculo", "Os tracinhos mostram quantos papéis o círculo tem.", [
        { value: "line", label: "Linha simples" },
        { value: "double", label: "Linha dupla" },
        { value: "ticks", label: "Tracinhos, 1 por papel" },
        { value: "none", label: "Sem linha" },
      ]),
      { kind: "range", key: "borderWeight", label: "Espessura da linha", hint: "Mais grossa fica mais fácil de ver de longe.", format: times, fine: true },
    ],
  },
  {
    id: "textures", title: "Texturas", hint: "Um desenho leve dentro dos círculos. Os papéis continuam lisos.",
    controls: [
      choice("texture", "Desenho dentro dos círculos", "Dá personalidade sem mudar as cores.", [
        { value: "none", label: "Nenhum" },
        { value: "dots", label: "Pontinhos" },
        { value: "lines", label: "Riscos finos" },
        { value: "grain", label: "Granulado" },
      ]),
      { kind: "range", key: "textureStrength", label: "Intensidade do desenho", hint: "Mais fraco deixa os nomes mais fáceis de ler.", format: percent, fine: true },
    ],
  },
  {
    id: "roles", title: "Papéis", hint: "Como aparecem os papéis que ainda não têm ninguém.",
    controls: [
      choice("vacant", "Papel sem ninguém", "Usa a cor de alerta e aparece na legenda, para ficar claro onde falta gente.", [
        { value: "plain", label: "Igual aos outros" },
        { value: "dashed", label: "Linha tracejada" },
        { value: "hatch", label: "Riscado de alerta" },
        { value: "tint", label: "Fundo de alerta" },
      ]),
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
    ],
  },
  {
    id: "names", title: "Nomes", hint: "Onde e como aparecem os nomes.",
    controls: [
      choice("circleNames", "Nome dos círculos", "Vale para círculos que têm outros círculos ou papéis dentro.", [
        { value: "arc", label: "Curvo no topo" },
        { value: "pill", label: "Numa etiqueta no topo" },
      ]),
      choice("nameWeight", "Peso da letra", "Letra mais forte lê melhor em telas pequenas.", [
        { value: "regular", label: "Leve" },
        { value: "semibold", label: "Normal" },
        { value: "bold", label: "Forte" },
      ]),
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
    id: "motion", title: "Movimento", hint: "A velocidade ao aproximar e afastar.",
    controls: [
      choice("motion", "Velocidade", "Se você pediu menos movimento nas preferências de acessibilidade, o mapa não anima.", [
        { value: "quick", label: "Mais rápido" },
        { value: "normal", label: "Normal" },
        { value: "calm", label: "Mais calmo" },
      ]),
    ],
  },
];

export type MapStylePreset = { id: string; name: string; description: string; style: Partial<MapStyle> };
export const mapStylePresets: MapStylePreset[] = [
  { id: "today", name: "Mapa de hoje", description: "O mapa como sempre foi.", style: {} },
  { id: "polished", name: "Caprichado", description: "Linha dupla e pontinhos leves.", style: { border: "double", texture: "dots", textureStrength: 0.35, nameWeight: "bold" } },
  { id: "dial", name: "Mostrador", description: "Um tracinho por papel na borda de cada círculo.", style: { border: "ticks", fill: "light", circleNames: "pill" } },
  { id: "engraving", name: "Gravura", description: "Riscos finos e tons alternados, como um desenho impresso.", style: { fill: "alternate", texture: "lines", textureStrength: 0.45, border: "line", borderWeight: 1.25 } },
  { id: "vacancies", name: "Onde falta gente", description: "Papéis sem ninguém saltam aos olhos.", style: { fill: "light", vacant: "tint", legend: "corner" } },
  { id: "people", name: "Papéis são pessoas", description: "Um trecho de anel por pessoa, com as fotos.", style: { people: "ringPhotos", fill: "light", border: "line" } },
];
export const presetStyle = (preset: MapStylePreset): MapStyle => ({ ...DEFAULT_MAP_STYLE, ...preset.style });
export function sectionIsDefault(section: MapStyleSection, style: MapStyle) {
  return section.controls.every(control => style[control.key] === DEFAULT_MAP_STYLE[control.key]);
}
