import { governanceVocabulary } from "../../governance-vocabulary";
import { ArrowDown, ArrowLeft, ArrowUp, Building2, Check, Layers3, Pencil, Plus, Upload, UserRoundPlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import { Feedback, Form, Select, type OrganogramData, type Seat, type Unit, useSave } from "./shared";
import { StructureMap, type MapNode } from "./StructureMap";
import { FieldHelp, HelpTip } from "./FieldHelp";
import { organogramHelp } from "./organogram-help";
import "./organogram-builder.css";

type Level = OrganogramData["levels"][number];
type LevelDraft = { kind: "level"; id?: string; name: string; depth: number; parentId?: string };
type UnitDraft = { kind: "unit"; id?: string; name: string; abbreviation: string; levelId: string; parentId: string | null; staff: boolean };
type PositionDraft = { kind: "position"; id?: string; label: string; unitId: string; profileId: string | null; reportsTo: string | null; head: boolean };
type Draft = LevelDraft | UnitDraft | PositionDraft;
const draftId = "organogram-draft";
const panelTitles = {
  level: ["Novo nível", "Editar nível"],
  unit: ["Nova unidade", "Editar unidade"],
  position: ["Nova posição", "Editar posição"],
};

export function OrganogramBuilder({ context, model, profiles, initialSelection, refresh, onFinish, onImport }: {
  context: FeatureContext;
  model: OrganogramData;
  profiles: [string, string][];
  initialSelection: string | null;
  refresh: () => void;
  onFinish: (id: string | null) => void;
  onImport?: () => void;
}) {
  const { unit, position } = governanceVocabulary(context.bootstrap);
  const addUnitText = unit === "Unidade" ? "Nova unidade" : "Adicionar · " + unit;
  const addPositionText = position === "Posição" ? "Nova posição" : "Adicionar · " + position;
  const { busy: saving, error, save } = useSave(context, refresh);
  const [revisionBeforeSave, setRevisionBeforeSave] = useState<OrganogramData["revision"]>();
  const busy = saving || revisionBeforeSave === model.revision;
  const [selected, setSelected] = useState(initialSelection);
  const [levelSelection, setLevelSelection] = useState<string>();
  const [draft, setDraft] = useState<Draft | null>(() =>
    model.levels.length ? null : { kind: "level", name: "", depth: 0 });
  const [notice, setNotice] = useState("");
  const [reviewingRemoval, setReviewingRemoval] = useState(false);
  const [detail, setDetail] = useState("detail");
  const [pendingLevel, setPendingLevel] = useState<Level>();
  const [pendingUnit, setPendingUnit] = useState<Unit>();
  const [pendingPosition, setPendingPosition] = useState<Seat>();
  const [menuUnit, setMenuUnit] = useState<Unit>();
  const [menuStyle, setMenuStyle] = useState({ left: 0, top: 0 });
  const menu = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLElement>(null);
  const levels = pendingLevel && !model.levels.some((l) => l.id === pendingLevel.id)
    ? [...model.levels, pendingLevel].sort((a, b) => a.depth - b.depth) : model.levels;
  const units = pendingUnit && !model.units.some((u) => u.id === pendingUnit.id)
    ? [...model.units, pendingUnit] : model.units;
  const positions = pendingPosition && !model.positions.some((p) => p.id === pendingPosition.id)
    ? [...model.positions, pendingPosition] : model.positions;
  useEffect(() => {
    if (pendingLevel && model.levels.some((l) => l.id === pendingLevel.id)) setPendingLevel(undefined);
    if (pendingUnit && model.units.some((u) => u.id === pendingUnit.id)) setPendingUnit(undefined);
    if (pendingPosition && model.positions.some((p) => p.id === pendingPosition.id)) setPendingPosition(undefined);
  }, [model, pendingLevel, pendingUnit, pendingPosition]);
  const unitsById = new Map(units.map((u) => [u.id, u]));
  const positionsById = new Map(positions.map((p) => [p.id, p]));
  const selectedPosition = selected ? positionsById.get(selected) : undefined;
  const selectedUnit = selected ? unitsById.get(selected) : undefined;
  const currentUnit = selectedUnit ?? (selectedPosition ? unitsById.get(selectedPosition.unitId) : undefined);
  const currentLevel = levels.find((l) => l.id === levelSelection);
  const depth = (id: string) => levels.find((l) => l.id === id)?.depth ?? -1;
  const levelName = (id: string) => levels.find((l) => l.id === id)?.name;
  const unusedDepths = Array.from({ length: 16 }, (_, n) => n)
    .filter((n) => !levels.some((l) => l.depth === n));

  function focusEditor() {
    requestAnimationFrame(() => editor.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true }));
  }
  function openDraft(next: Draft) {
    menu.current?.hidePopover();
    setDraft(next);
    setReviewingRemoval(false);
    setNotice("");
    setLevelSelection(next.kind === "level" ? next.id : undefined);
    focusEditor();
  }
  function addLevel() {
    if (unusedDepths.length) openDraft({ kind: "level", name: "", depth: unusedDepths[0] });
  }
  function addUnit(parent?: Unit, forceLevel?: Level) {
    if (!levels.length) return addLevel();
    const preferred = forceLevel ?? (parent ? levels.find((l) => l.depth > depth(parent.levelId)) : currentLevel ?? levels[0]);
    if (parent && !preferred) {
      const nextDepth = unusedDepths.find((value) => value > depth(parent.levelId));
      if (nextDepth !== undefined) {
        openDraft({ kind: "level", name: "", depth: nextDepth, parentId: parent.id });
        return;
      }
    }
    openDraft({ kind: "unit", name: "", abbreviation: "", levelId: preferred?.id ?? "",
      parentId: parent?.id ?? null, staff: false });
    setSelected(parent?.id ?? null);
  }
  function addPosition(unit: Unit) {
    setSelected(unit.id);
    openDraft({ kind: "position", label: "", unitId: unit.id, profileId: null, reportsTo: null, head: false });
  }
  function showAdd(id: string, button: HTMLElement) {
    if (busy) return;
    const unit = unitsById.get(id);
    if (!unit) return;
    const bounds = button.getBoundingClientRect();
    setMenuUnit(unit);
    setMenuStyle({ left: Math.max(8, Math.min(bounds.left, window.innerWidth - 248)),
      top: Math.min(bounds.bottom + 5, window.innerHeight - 145) });
    menu.current?.showPopover();
  }
  function inspect(id: string) {
    if (busy) return;
    const unit = unitsById.get(id);
    if (draft) {
      if (draft.kind === "unit" && unit && !descendsFrom(unit, draft.id)) {
        const parentDepth = depth(unit.levelId);
        const suggestedLevel = levels.find((level) => level.depth > parentDepth);
        const levelId = !draft.id && depth(draft.levelId) <= parentDepth
          ? suggestedLevel?.id ?? "" : draft.levelId;
        setDraft({ ...draft, parentId: unit.id, levelId });
      } else if (draft.kind === "position") {
        if (unit) setDraft({ ...draft, unitId: unit.id });
        else if (id !== draft.id && positionsById.has(id)) setDraft({ ...draft, reportsTo: id });
      }
      return;
    }
    setSelected(id);
    setLevelSelection(undefined);
    setNotice("");
  }
  function descendsFrom(unit: Unit, ancestor: string | undefined) {
    if (!ancestor) return false;
    const seen = new Set<string>();
    let cursor: Unit | undefined = unit;
    while (cursor && !seen.has(cursor.id)) {
      if (cursor.id === ancestor) return true;
      seen.add(cursor.id);
      cursor = cursor.parentId ? unitsById.get(cursor.parentId) : undefined;
    }
    return false;
  }
  function unitWarning(input: UnitDraft) {
    const parent = input.parentId ? unitsById.get(input.parentId) : undefined;
    if (!input.levelId) return parent && !levels.some((level) => level.depth > depth(parent.levelId))
      ? "Crie um nível abaixo do nível da unidade superior para adicionar esta unidade."
      : "Escolha um nível para esta unidade.";
    if (parent && depth(parent.levelId) >= depth(input.levelId))
      return "A unidade superior precisa estar em um nível acima.";
    if (input.id && units.some((u) => u.parentId === input.id && depth(u.levelId) <= depth(input.levelId)))
      return "O nível deve ficar acima dos níveis das unidades subordinadas.";
    return "";
  }
  function reportWarning(input: PositionDraft) {
    const seen = new Set<string>(input.id ? [input.id] : []);
    let cursor = input.reportsTo;
    while (cursor) {
      if (seen.has(cursor)) return "Esse reporte fecharia um ciclo. Escolha outra posição.";
      seen.add(cursor);
      cursor = positionsById.get(cursor)?.reportsTo ?? null;
    }
    return "";
  }
  async function write<T>(...args: Parameters<typeof save<T>>) {
    const revision = model.revision;
    const result = await save<T>(...args);
    if (result) setRevisionBeforeSave(revision);
    return result;
  }
  async function commit(input: Draft) {
    if (busy) return;
    const revision = input.id ? { method: "PATCH", version: Number(model.revision) } : undefined;
    if (input.kind === "level" && input.name.trim()) {
      const body = { name: input.name.trim(), depth: input.depth };
      const result = await write<{ id: string }>("/organogram/levels" + (input.id ? "/" + input.id : ""), body, revision);
      if (!result) return;
      if (!input.id) setPendingLevel({ ...body, id: result.id });
      if (input.parentId) {
        openDraft({ kind: "unit", name: "", abbreviation: "", levelId: result.id, parentId: input.parentId, staff: false });
        setNotice("Nível salvo · " + body.name);
        return;
      }
      setLevelSelection(result.id);
      setNotice("Nível salvo · " + body.name);
    } else if (input.kind === "unit" && input.name.trim() && !unitWarning(input)) {
      const body = { name: input.name.trim(), abbreviation: input.abbreviation.trim(), levelId: input.levelId,
        parentId: input.parentId, staff: input.staff };
      const result = await write<{ id: string }>("/organogram/units" + (input.id ? "/" + input.id : ""), body, revision);
      if (!result) return;
      if (!input.id) setPendingUnit({ ...body, id: result.id });
      setSelected(result.id);
      setNotice((unit === "Unidade" ? "Unidade salva" : unit) + " · " + body.name);
    } else if (input.kind === "position" && input.label.trim() && input.unitId && !reportWarning(input)) {
      const body = { label: input.label.trim(), unitId: input.unitId, reportsTo: input.reportsTo, head: input.head };
      const result = await write<{ id: string }>("/organogram/positions" + (input.id ? "/" + input.id : ""),
        { ...body, ...(context.bootstrap.modules.positions ? { profileId: input.profileId } : {}) }, revision);
      if (!result) return;
      if (!input.id) setPendingPosition({ ...body, id: result.id, profileId: input.profileId, profileTitle: profiles.find(([id]) => id === input.profileId)?.[1] ?? null, memberId: null, memberName: null });
      setSelected(result.id);
      setNotice((position === "Posição" ? "Posição salva" : position) + " · " + body.label);
    } else return;
    setDraft(null);
    focusEditor();
  }
  async function moveLevel(item: Level, offset: number) {
    const ids = levels.map((l) => l.id);
    const index = ids.indexOf(item.id);
    [ids[index], ids[index + offset]] = [ids[index + offset], ids[index]];
    if (await write("/organogram/levels/order", { ids }, { version: Number(model.revision) }))
      setNotice("Ordem dos níveis atualizada.");
  }

  const workspaceUnit = draft?.kind === "position" ? draft.unitId : draft?.kind === "unit"
    ? draft.parentId : currentUnit?.id;
  const reportId = draft?.kind === "position" ? draft.reportsTo : selectedPosition?.reportsTo;
  const nodes: MapNode[] = units
    .filter((u) => draft?.kind !== "unit" || draft.id !== u.id)
    .map((u) => ({ id: u.id, title: u.name, abbreviation: u.abbreviation, parentId: u.parentId, staff: u.staff, type: levelName(u.levelId) ?? unit }));
  if (draft?.kind === "unit") nodes.push({
    id: draft.id ?? draftId, title: draft.name.trim() || addUnitText, abbreviation: draft.abbreviation,
    parentId: draft.parentId, staff: draft.staff, type: levelName(draft.levelId) ?? unit, draft: true,
  });
  for (const p of positions) {
    if (draft?.kind === "position" && p.id === draft.id) continue;
    if (p.id !== reportId && p.unitId !== workspaceUnit) continue;
    nodes.push({ id: p.id, parentId: p.unitId, title: p.label, kind: "position", type: p.head ? "Titular" : position,
      subtitle: p.memberName ?? "Vaga", reportsTo: p.reportsTo });
  }
  if (draft?.kind === "position") nodes.push({
    id: draft.id ?? draftId, parentId: draft.unitId, title: draft.label.trim() || addPositionText,
    type: draft.head ? "Titular" : position, kind: "position", draft: true, reportsTo: draft.reportsTo,
    subtitle: selectedPosition?.memberName ?? "Vaga",
  });
  const focus = draft && draft.kind !== "level" ? draft.id ?? draftId : selected;
  const badge = draft?.kind === "level" && draft.name.trim() ? draft : null;
  const levelChips = [...levels.filter((l) => l.id !== badge?.id), ...(badge ? [{ ...badge, id: draftId }] : [])]
    .sort((a, b) => a.depth - b.depth);
  const warning = draft?.kind === "unit" ? unitWarning(draft) : draft?.kind === "position" ? reportWarning(draft) : "";
  const linked = currentLevel ? units.filter((unit) => unit.levelId === currentLevel.id) : [];
  const rank = currentLevel ? levels.indexOf(currentLevel) : -1;
  const hasDraftChanges = !!draft && (draft.kind === "position" ? !!draft.label.trim() : !!draft.name.trim());
  const heading = draft ? draft.kind === "unit" && unit !== "Unidade" ? (draft.id ? "Editar · " + unit : addUnitText)
    : draft.kind === "position" && position !== "Posição" ? (draft.id ? "Editar · " + position : addPositionText)
    : panelTitles[draft.kind][draft.id ? 1 : 0]
    : currentLevel?.name ?? selectedPosition?.label ?? selectedUnit?.name ?? "Monte a estrutura";

  return (
    <section className="structure-builder" aria-label="Editor do organograma">
      <header className="builder-top">
        <div>
          <button className="builder-back" onClick={() => onFinish(selected)} disabled={busy || hasDraftChanges}><ArrowLeft size={15} aria-hidden="true" /> Organograma</button>
          <h2>Editar estrutura</h2>
        </div>
        <div className="formal-actions">
          {onImport && <button className="builder-import" title="Importar planilha"
            aria-label="Importar planilha" onClick={onImport} disabled={busy || hasDraftChanges}>
            <Upload size={16} aria-hidden="true" /><span>Importar planilha</span>
          </button>}
          <button className="primary" onClick={() => onFinish(selected)} disabled={busy || hasDraftChanges}>Concluir edição</button>
        </div>
      </header>
      <div className="builder-stage">
        <section className="builder-canvas" aria-label="Estrutura em edição">
          <div className="builder-levels" role="group" aria-label="Níveis do organograma">
            <Layers3 size={17} aria-hidden="true" />
            <strong>Níveis</strong>
            <div className="builder-chips">
              {levelChips.map((l) => l.id === draftId
                ? <span className="builder-level-draft" key={l.id}>{l.name} · Rascunho</span>
                : <button key={l.id} aria-pressed={l.id === levelSelection} onClick={() => {
                    setLevelSelection(l.id); setReviewingRemoval(false); setNotice("");
                  }} disabled={busy || !!draft}>{l.name}</button>)}
            </div>
            <button onClick={addLevel} disabled={busy || !!draft || !unusedDepths.length}><Plus size={15} aria-hidden="true" /> Novo nível</button>
          </div>
          <StructureMap nodes={nodes} selected={selected} detail={detail} onDetail={setDetail} onChoose={inspect}
            focusNode={focus} focusBranch drawReports onAdd={draft ? undefined : showAdd} empty={
              <div className="builder-empty">
                <Building2 size={28} strokeWidth={1.5} aria-hidden="true" />
                <strong>O organograma começa aqui</strong>
                <p>{levels.length ? "Crie a primeira unidade para começar o mapa." : "Crie um nível, como Diretoria, para adicionar unidades ao mapa."}</p>
                {!draft && <button onClick={() => levels.length ? addUnit() : addLevel()} disabled={busy}>
                  <Plus size={16} aria-hidden="true" />{levels.length ? "Adicionar primeira unidade" : "Criar primeiro nível"}
                </button>}
              </div>
            } />
          <footer className="builder-map-footer">
            <span>{units.length} {units.length === 1 ? "unidade" : "unidades"} · {positions.length} {positions.length === 1 ? "posição" : "posições"}</span>
            {!!units.length && <button onClick={() => addUnit()} disabled={busy || !!draft || !levels.length}>
              <Plus size={14} aria-hidden="true" /> {unit} no topo
            </button>}
          </footer>
        </section>
        <aside className="builder-editor" ref={editor} aria-labelledby="structure-editor-title">
          <div className="builder-editor-heading">
            <div>
              {draft ? (
                <div className="builder-draft-label">
                  <small>Rascunho</small>
                  <HelpTip topic="Rascunho">
                    O contorno tracejado indica a prévia. Confirme a criação ou salve as alterações para aplicar as mudanças ao organograma.
                  </HelpTip>
                </div>
              ) : (
                <small>{currentLevel ? "Nível" : selectedPosition ? position : selectedUnit ? levelName(selectedUnit.levelId) : "Organograma"}</small>
              )}
              <h3 id="structure-editor-title">{heading}</h3>
            </div>
            {draft && <button className="builder-close" aria-label="Cancelar edição" title="Cancelar edição" disabled={busy}
              onClick={() => setDraft(null)}><X size={17} /></button>}
          </div>
          {notice && <p className="builder-notice" role="status"><Check size={15} aria-hidden="true" /> {notice}</p>}
          <Feedback busy={busy} error={error} />
          {draft ? <>
            <Form key={draft.kind + (draft.id ?? "-nova")} busy={busy}
              onSubmit={() => void commit(draft)}>
              {draft.kind === "level" && <>
                <p className="builder-hint">{draft.parentId
                  ? "Crie um nível para adicionar uma unidade abaixo de " + unitsById.get(draft.parentId)?.name + "."
                  : "Um nível organiza unidades do mesmo tipo, como Diretoria ou Gerência."}</p>
                <FieldHelp label="Nome do nível" help={organogramHelp.level}>
                  {(attrs) => <input {...attrs} data-autofocus required maxLength={180} value={draft.name}
                    placeholder="Diretoria" onChange={(event) => setDraft({ ...draft, name: event.target.value })} />}
                </FieldHelp>
                {!draft.id && <Select label="Ordem do nível" help={organogramHelp.levelOrder} value={String(draft.depth)}
                  options={unusedDepths.filter((n) => {
                    const parent = draft.parentId ? unitsById.get(draft.parentId) : undefined;
                    return !parent || n > depth(parent.levelId);
                  }).map((n) => [String(n), n === 0 ? "1 · Topo" : String(n + 1)])}
                  onChange={(value) => setDraft({ ...draft, depth: Number(value) })} />}
              </>}
              {draft.kind === "unit" && <>
                <p className="builder-hint">{unit === "Unidade" ? "Uma unidade é uma área da organização. Por exemplo, Operações pode ser uma unidade do nível Diretoria." : "Aqui, “" + unit + "” é o nome usado para uma unidade do organograma. Escolha o nível e onde ela ficará."}</p>
                <FieldHelp label="Nome" help={organogramHelp.unitName}>
                  {(attrs) => <input {...attrs} data-autofocus required maxLength={180} value={draft.name} placeholder="Operações"
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })} />}
                </FieldHelp>
                <Select label="Nível" help={organogramHelp.level} value={draft.levelId} required
                  options={[["", "Escolher nível"], ...levels.map((l): [string, string] => [l.id, l.name])]}
                  onChange={(value) => setDraft({ ...draft, levelId: value })} />
                <Select label={unit + " superior"} help={organogramHelp.parentUnit} value={draft.parentId ?? ""}
                  options={[["", "Topo do organograma"], ...units.filter((u) => !descendsFrom(u, draft.id)).map((u): [string, string] => [u.id, u.name])]}
                  onChange={(value) => setDraft({ ...draft, parentId: value || null })} />
                <p className="builder-hint">Clique em uma unidade do mapa para mudar o vínculo.</p>
                <details className="mare-disclosure quiet builder-options"><summary>Sigla e assessoria</summary>
                  <FieldHelp label="Sigla" help={organogramHelp.abbreviation}>
                    {(attrs) => <input {...attrs} maxLength={24} value={draft.abbreviation}
                      onChange={(event) => setDraft({ ...draft, abbreviation: event.target.value })} />}
                  </FieldHelp>
                  <FieldHelp label="Unidade de staff" help={organogramHelp.staff} checkbox>
                    {(attrs) => <input {...attrs} type="checkbox" checked={draft.staff}
                      onChange={(event) => setDraft({ ...draft, staff: event.target.checked })} />}
                  </FieldHelp>
                </details>
              </>}
              {draft.kind === "position" && <>
                <p className="builder-hint">
                  A posição é o lugar que alguém ocupa numa unidade.{" "}
                  {context.bootstrap.modules.positions
                    ? "A ficha de cargo descreve o trabalho e pode ser usada em várias posições."
                    : "Ela aparece no mapa mesmo quando está vaga."}
                </p>
                <FieldHelp label={position === "Posição" ? "Título da posição" : "Título · " + position} help={organogramHelp.positionTitle}>
                  {(attrs) => <input {...attrs} data-autofocus required maxLength={180} value={draft.label} placeholder="Gestão de Operações"
                    onChange={(event) => setDraft({ ...draft, label: event.target.value })} />}
                </FieldHelp>
                <Select label={unit} help={organogramHelp.positionUnit} value={draft.unitId} required options={units.map((u) => [u.id, u.name])}
                  onChange={(value) => setDraft({ ...draft, unitId: value })} />
                <Select label="Reporta para" help={organogramHelp.reportsTo} value={draft.reportsTo ?? ""}
                  options={[["", "Sem reporte formal"], ...positions.filter((p) => p.id !== draft.id).map((p): [string, string] =>
                    [p.id, p.label + " · " + (unitsById.get(p.unitId)?.name ?? "")])]}
                  onChange={(value) => setDraft({ ...draft, reportsTo: value || null })} />
                <p className="builder-hint">No mapa, clique numa unidade para mover a posição ou em outra posição para definir o reporte.</p>
                <details className="mare-disclosure quiet builder-options">
                  <summary>{context.bootstrap.modules.positions ? "Cargo e liderança da unidade" : "Liderança da unidade"}</summary>
                  {context.bootstrap.modules.positions && <Select label="Cargo" help={organogramHelp.profile} value={draft.profileId ?? ""} options={profiles}
                    onChange={(value) => setDraft({ ...draft, profileId: value || null })} />}
                  <FieldHelp label="Titular da unidade" help={organogramHelp.head} checkbox>
                    {(attrs) => <input {...attrs} type="checkbox" checked={draft.head}
                      onChange={(event) => setDraft({ ...draft, head: event.target.checked })} />}
                  </FieldHelp>
                </details>
              </>}
              {warning && <p className="builder-warning" role="status">{warning}</p>}
              <button className="primary" disabled={!!warning}>{draft.id ? "Salvar alterações"
                : draft.kind === "level" ? "Criar nível" : draft.kind === "unit" ? (unit === "Unidade" ? "Criar unidade" : addUnitText) : (position === "Posição" ? "Criar posição" : addPositionText)}</button>
            </Form>
          </> : currentLevel ? <>
            <p className="builder-hint">{linked.length} {linked.length === 1 ? "unidade usa" : "unidades usam"} este nível.</p>
            <button className="primary" data-autofocus onClick={() => addUnit(undefined, currentLevel)} disabled={busy}><Plus size={16} aria-hidden="true" /> Adicionar {unit === "Unidade" ? "unidade" : unit} deste nível</button>
            <div className="builder-secondary">
              <button onClick={() => openDraft({ kind: "level", ...currentLevel })} disabled={busy}><Pencil size={15} aria-hidden="true" /> Renomear</button>
              <button aria-label={"Subir " + currentLevel.name} disabled={busy || rank <= 0}
                onClick={() => void moveLevel(currentLevel, -1)}><ArrowUp size={15} aria-hidden="true" /></button>
              <button aria-label={"Descer " + currentLevel.name} disabled={busy || rank >= levels.length - 1}
                onClick={() => void moveLevel(currentLevel, 1)}><ArrowDown size={15} aria-hidden="true" /></button>
            </div>
            <button className="builder-back" disabled={busy} onClick={() => setReviewingRemoval(!reviewingRemoval)}>Revisar remoção de {currentLevel.name}</button>
            {reviewingRemoval && (linked.length ? <div>
              <p>Mova as unidades que usam este nível antes de removê-lo.</p>
              <ul>{linked.map((u) => <li key={u.id}>{u.name}</li>)}</ul>
            </div> : <div>
              <p>Nenhuma unidade usa este nível.</p>
              <button disabled={busy} onClick={async () => {
                if (await write("/organogram/levels/" + currentLevel.id, undefined, { method: "DELETE", version: Number(model.revision) })) {
                  setPendingLevel(undefined); setLevelSelection(undefined); setReviewingRemoval(false); setNotice("Nível removido.");
                }
              }}>Remover nível {currentLevel.name}</button>
            </div>)}
          </> : selectedPosition ? <>
            <p className="builder-hint">{currentUnit?.name} · {selectedPosition.memberName ?? "Vaga"}</p>
            {selectedPosition.reportsTo && <p>Reporta para {positionsById.get(selectedPosition.reportsTo)?.label}.</p>}
            <button data-autofocus onClick={() => openDraft({ kind: "position", ...selectedPosition })} disabled={busy}>
              <Pencil size={15} aria-hidden="true" /> Editar {position === "Posição" ? "posição" : position}
            </button>
          </> : selectedUnit ? <>
            <p className="builder-hint">{positions.filter((p) => p.unitId === selectedUnit.id).length} posições nesta unidade.</p>
            <button className="primary" data-autofocus onClick={() => addPosition(selectedUnit)} disabled={busy}>
              <UserRoundPlus size={16} aria-hidden="true" /> Adicionar {position === "Posição" ? "posição" : position}
            </button>
            <button onClick={() => addUnit(selectedUnit)} disabled={busy}>
              <Building2 size={16} aria-hidden="true" /> Adicionar {unit === "Unidade" ? "unidade" : unit} abaixo
            </button>
            <button className="builder-back" onClick={() => openDraft({ kind: "unit", ...selectedUnit })} disabled={busy}>
              <Pencil size={15} aria-hidden="true" /> Editar {unit === "Unidade" ? "unidade" : unit}
            </button>
          </> : <p className="builder-hint">Selecione uma unidade no mapa para adicionar uma unidade abaixo, criar uma posição ou editar seus vínculos.</p>}
        </aside>
      </div>
      <div className="formal-popover builder-add-menu" role="group" aria-label="Adicionar ao mapa" ref={menu} popover="auto" style={menuStyle}>
        {menuUnit && <>
          <small>Em {menuUnit.name}</small>
          <button className="formal-menu-choice" onClick={() => addUnit(menuUnit)}><Building2 size={16} aria-hidden="true" /> {unit} abaixo</button>
          <button className="formal-menu-choice" onClick={() => addPosition(menuUnit)}><UserRoundPlus size={16} aria-hidden="true" /> {unit === "Unidade" && position === "Posição" ? "Posição nesta unidade" : position + " · " + unit}</button>
        </>}
      </div>
    </section>
  );
}
