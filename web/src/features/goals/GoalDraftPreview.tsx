import { BarChart3, Flag, ListChecks, Target } from "lucide-react";
import { useId, useState } from "react";
import { formatDecimal } from "../../../../packages/i18n";
import { endOfGoalPeriod } from "../../../../packages/contracts/goal-period";
import { useLocalization } from "../../localization";
import { GuidedPreview } from "../formal/GuidedPreview";
import { goalTranslator } from "./messages";

const kinds = [
  { id: "OKR", label: "OKR", hint: "Combine resultados-chave", icon: Target },
  { id: "METRIC", label: "goalKind.metric", hint: "Acompanhe um indicador", icon: BarChart3 },
  { id: "MILESTONE", label: "Marco", hint: "Confirme um resultado único", icon: Flag },
  { id: "CHECKLIST", label: "Lista de entregas", hint: "Conclua entregas separadas", icon: ListChecks },
] as const;
type GoalKind = typeof kinds[number]["id"];

export function goalKindOptions(t: ReturnType<typeof goalTranslator>): [string, string][] {
  return kinds.map(({ id, label }) => [id, t(label)]);
}

export function GoalKindPicker({ value, onChange }: {
  value: GoalKind;
  onChange: (value: GoalKind) => void;
}) {
  const { locale } = useLocalization();
  const t = goalTranslator(locale);
  const id = useId();
  return <fieldset className="guided-goal-types">
    <legend>{t("Tipo de objetivo")}</legend>
    {kinds.map(({ id: key, label, hint, icon: Icon }) => (
      <label key={key}>
        <input name={id} type="radio" value={key} checked={value === key}
          aria-label={t(label)} aria-describedby={id + key} onChange={() => onChange(key)} />
        <Icon size={15} aria-hidden="true" />
        <span><strong>{t(label)}</strong><small id={id + key}>{t(hint)}</small></span>
      </label>
    ))}
  </fieldset>;
}

type Measure = { indicator?: string; unit?: string; initialValue?: string; targetValue?: string };
const scale = 1_000_000n;
function decimalUnits(value = "") {
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * scale + BigInt(fraction.padEnd(6, "0"));
}

function MetricPreview({ measure }: { measure?: Measure }) {
  const { locale, formatNumber } = useLocalization();
  const t = goalTranslator(locale);
  const [position, setPosition] = useState(50);
  const initial = decimalUnits(measure?.initialValue);
  const target = decimalUnits(measure?.targetValue);
  const example = initial === null || target === null || target <= 0n || target === initial;
  const start = example ? 10n * scale : initial;
  const end = example ? 4n * scale : target;
  const reading = start + (end - start) * BigInt(position) / 100n;
  const percentage = Number((reading - start) * 10_000n / (end - start)) / 100;
  const unit = example ? "h" : measure?.unit?.trim();
  const format = (value: bigint) => [formatDecimal(
    `${value / scale}.${(value % scale).toString().padStart(6, "0").replace(/0+$/, "") || "0"}`, locale,
  ), unit].filter(Boolean).join(" ");
  return (
    <>
      <div className="guided-preview-card">
        <small>{example ? t("Exemplo de indicador") : t("Indicador")}</small>
        <strong>{example ? t("Tempo de resposta") : measure?.indicator?.trim() || "—"}</strong>
        <dl className="guided-facts guided-facts-row">
          <div><dt>{t("Valor inicial")}</dt><dd>{format(start)}</dd></div>
          <div><dt>{t("Leitura simulada")}</dt><dd>{format(reading)}</dd></div>
          <div><dt>{t("Alvo")}</dt><dd>{format(end)}</dd></div>
        </dl>
      </div>
      <label className="guided-range">
        <span>{t("Simular avanço")} <strong>{formatNumber(percentage)}%</strong></span>
        <input type="range" min={0} max={100} value={position}
          onChange={(event) => setPosition(event.currentTarget.valueAsNumber)} />
      </label>
      {example && <p>{t("Preencha valores inicial e alvo distintos para simular seu indicador.")}</p>}
    </>
  );
}

function CompletionPreview({ kind, steps }: { kind: "MILESTONE" | "CHECKLIST"; steps?: string }) {
  const { locale } = useLocalization();
  const t = goalTranslator(locale);
  const [checkedRows, setCheckedRows] = useState<string[]>([]);
  const lines = steps?.split("\n").map((line) => line.trim()).filter(Boolean) ?? [];
  const checklist = kind === "CHECKLIST";
  const labels = checklist && lines.length ? lines
    : checklist ? [t("Revisar proposta"), t("Publicar versão final")]
      : [t("Confirmar conclusão")];
  const rows = labels.map((label, index) => ({ label, id: JSON.stringify([index, label]) }));
  const done = rows.filter(({ id }) => checkedRows.includes(id)).length;
  const percentage = Math.round(100 * done / rows.length);
  return <>
    {checklist && !lines.length && <p>{t("Exemplo de lista de entregas")}</p>}
    <div className="guided-completions">
      {rows.map(({ id, label }) => <label key={id}>
        <input type="checkbox" checked={checkedRows.includes(id)}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            setCheckedRows((previous) => checked ? [...previous, id] : previous.filter((key) => key !== id));
          }} />
        <span>{label}</span>
      </label>)}
    </div>
    <div className="guided-inline-value">
      <progress aria-label={t("Progresso simulado")} value={percentage} max={100} />
      <strong>{percentage}%</strong>
    </div>
  </>;
}

export function GoalDraftPreview({ kind, measure, steps }: { kind: GoalKind; measure?: Measure; steps?: string }) {
  const { locale } = useLocalization();
  const t = goalTranslator(locale);
  return <GuidedPreview title={t("Prévia do progresso")} hint={t("Experimente como funciona. A simulação fica fora do objetivo.")}>
    {kind === "METRIC" && <MetricPreview measure={measure} />}
    {(kind === "MILESTONE" || kind === "CHECKLIST") &&
      <CompletionPreview key={kind} kind={kind} steps={steps} />}
    {kind === "OKR" && <>
      <p>{t("Depois de criar o objetivo, adicione os resultados-chave e escolha como eles contribuem para o progresso.")}</p>
      <div className="guided-preview-card">
        <small>{t("Exemplo de objetivo")}</small>
        <strong>{t("Melhorar o atendimento")}</strong>
        <ul>
          <li>{t("Responder em até 4 horas")}</li>
          <li>{t("Atingir 90% de satisfação")}</li>
        </ul>
      </div>
    </>}
  </GuidedPreview>;
}

export function GoalPeriodPreview({ startsOn, months, endsOn }: {
  startsOn: string;
  months?: number;
  endsOn?: string;
}) {
  const { locale, formatDate } = useLocalization();
  const t = goalTranslator(locale);
  let finalDate = endsOn;
  if (months !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(startsOn) && Number.isInteger(months) && months >= 1 && months <= 120) {
    finalDate = endOfGoalPeriod(startsOn, months);
  }
  return <GuidedPreview title={t("Prévia do período")}>
    {startsOn && finalDate && finalDate >= startsOn
      ? <dl className="guided-facts guided-facts-row">
        <div><dt>{t("Início")}</dt><dd><time dateTime={startsOn}>{formatDate(startsOn)}</time></dd></div>
        <div><dt>{t("Fim")}</dt><dd><time dateTime={finalDate}>{formatDate(finalDate)}</time></dd></div>
      </dl>
      : <p>{t("Preencha as datas do período para conferir o intervalo.")}</p>}
  </GuidedPreview>;
}

type WeightedItem = { id: string; title: string; weight: string; excluded: boolean };
export function GoalSourcesPreview({ source, manual, krWeight, childWeight, keyResults, children, archived }: {
  source: string;
  manual: string;
  krWeight: string;
  childWeight: string;
  keyResults: WeightedItem[];
  children: WeightedItem[];
  archived: ReadonlySet<string>;
}) {
  const { locale } = useLocalization();
  const t = goalTranslator(locale);
  const both = source === "BOTH";
  const kr = decimalUnits(krWeight);
  const child = decimalUnits(childWeight);
  if (source === "MANUAL") return <GuidedPreview title={t("Como o progresso é calculado")}>
    {decimalUnits(manual) === null
      ? <p>{t("Progresso desconhecido")}</p>
      : <p>{t("Valor manual: {value}%.", { value: formatDecimal(manual, locale) })}</p>}
  </GuidedPreview>;
  const groups = [
    { enabled: source === "KEY_RESULTS" || (both && kr !== 0n), label: "Resultados-chave", items: keyResults },
    { enabled: source === "CHILD_GOALS" || (both && child !== 0n), label: "Objetivos filhos", items: children },
  ];
  return <GuidedPreview title={t("Como o progresso é calculado")}>
    {both && (kr === null || child === null || kr + child !== 100n * scale)
      ? <p className="guided-warning">{t("Ambos exige soma dos pesos das fontes igual a 100. Configuração e pesos são salvos juntos.")}</p>
      : both && <p>{t("Ambos: (resultados-chave × {krWeight} + objetivos filhos × {childWeight}) ÷ 100.", {
        krWeight: formatDecimal(krWeight, locale), childWeight: formatDecimal(childWeight, locale),
      })}</p>}
    {groups.filter(({ enabled }) => enabled).map(({ label, items }) => {
      const contributing = items.filter((item) => !item.excluded && !archived.has(item.id) && (decimalUnits(item.weight) ?? 0n) > 0n);
      return <div className="guided-preview-card" key={label}>
        <strong>{t(label)}</strong>
        {contributing.length ? <ul>{contributing.map((item) => <li key={item.id}>
          {item.title} · {t("Peso: {weight}", { weight: formatDecimal(item.weight, locale) })}
        </li>)}</ul> : <p>{t("Nenhum item contribui para esta fonte.")}</p>}
      </div>;
    })}
  </GuidedPreview>;
}
