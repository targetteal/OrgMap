import { GuidedPreview } from "./GuidedPreview";
import { str, type OrganogramData, type Seat, type Unit } from "./shared";

type Levels = OrganogramData["levels"];

export function UnitDraftPreview({
  draft,
  unit,
  units,
  levels,
}: {
  draft: FormData | null;
  unit?: Unit;
  units: Unit[];
  levels: Levels;
}) {
  const title = draft ? str(draft, "name") : unit?.name;
  const abbreviation = draft ? str(draft, "abbreviation") : unit?.abbreviation;
  const levelId = draft ? str(draft, "levelId") : unit?.levelId ?? levels[0]?.id;
  const level = levels.find((item) => item.id === levelId);
  const parentId = draft ? str(draft, "parentId") : unit?.parentId;
  const byId = new Map(units.map((item) => [item.id, item]));
  const branch: Unit[] = [];
  const seen = new Set(unit ? [unit.id] : []);
  let cursor = parentId;
  while (cursor && !seen.has(cursor)) {
    const parent = byId.get(cursor);
    if (!parent) break;
    branch.unshift(parent);
    seen.add(cursor);
    cursor = parent.parentId;
  }
  const parent = branch.at(-1);
  const parentLevel = levels.find((item) => item.id === parent?.levelId);
  const cycle = !!cursor && seen.has(cursor);
  const invalidLevel = !!level && !!parentLevel && parentLevel.depth >= level.depth;
  const children = unit ? units.filter((item) => item.parentId === unit.id) : [];
  const invalidChild = level && children.some((child) =>
    levels.some((item) => item.id === child.levelId && item.depth <= level.depth),
  );
  const staff = draft ? draft.has("staff") : unit?.staff;

  return (
    <GuidedPreview title="Prévia no organograma" hint="Confira onde esta unidade ficará.">
      {cycle ? (
        <p className="guided-warning">Escolha uma unidade superior fora deste ramo.</p>
      ) : (
        <ol className="guided-branch">
          {branch.length > 3 && <li><small>Demais unidades superiores</small></li>}
          {branch.slice(-3).map((item) => (
            <li key={item.id}>
              <small>{levels.find((entry) => entry.id === item.levelId)?.name}</small>
              <strong>{item.name}</strong>
            </li>
          ))}
          <li className="guided-highlight">
            <small>{level?.name ?? "Nível a escolher"}{staff ? " · Staff" : ""}</small>
            <strong>{title || "Nova unidade"}{abbreviation ? " · " + abbreviation : ""}</strong>
          </li>
        </ol>
      )}
      {!parentId && <p>Esta unidade aparece no topo do seu ramo.</p>}
      {invalidLevel && <p className="guided-warning">A unidade superior precisa estar em um nível acima.</p>}
      {invalidChild && <p className="guided-warning">Este nível precisa ficar acima dos níveis das unidades filhas.</p>}
      {!!children.length && (
        <p>Unidades diretamente ligadas a este ramo: {children.map((child) => child.name).join(", ")}.</p>
      )}
    </GuidedPreview>
  );
}

export function PositionDraftPreview({
  draft,
  position,
  defaultUnit,
  units,
  positions,
  profiles,
  hasCatalog,
}: {
  draft: FormData | null;
  position?: Seat;
  defaultUnit?: string;
  units: Unit[];
  positions: Seat[];
  profiles: [string, string][];
  hasCatalog: boolean;
}) {
  const unitId = draft ? str(draft, "unitId") : position?.unitId ?? defaultUnit ?? units[0]?.id;
  const unit = units.find((item) => item.id === unitId);
  const title = draft ? str(draft, "label") : position?.label;
  const profileId = draft ? str(draft, "profileId") : position?.profileId;
  const profile = profiles.find(([id]) => id === profileId)?.[1];
  const reportId = draft ? str(draft, "reportsTo") : position?.reportsTo;
  const report = positions.find((item) => item.id === reportId);
  const head = draft ? draft.has("head") : position?.head;

  return (
    <GuidedPreview title="Prévia da posição" hint="A posição aparece na unidade, mesmo quando está vaga.">
      <ol className="guided-branch">
        <li><small>Unidade</small><strong>{unit?.name ?? "Escolha uma unidade"}</strong></li>
        <li className="guided-highlight">
          <small>{head ? "Titular da unidade" : "Posição"}</small>
          <strong>{title || "Nova posição"}</strong>
        </li>
      </ol>
      <dl className="guided-facts">
        {hasCatalog && <div><dt>Ficha de cargo</dt><dd>{profileId ? profile ?? position?.profileTitle ?? "Ficha vinculada" : "Sem ficha vinculada"}</dd></div>}
        <div><dt>Reporta para</dt><dd>{report?.label ?? "Sem reporte definido"}</dd></div>
        <div><dt>Ocupação</dt><dd>{position?.memberName ?? "Vaga"}</dd></div>
      </dl>
    </GuidedPreview>
  );
}
