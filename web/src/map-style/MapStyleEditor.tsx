import { useEffect, useRef, useState } from "react";
import { Redo2, RotateCcw, Search, SlidersHorizontal, Undo2, X } from "lucide-react";
import { DEFAULT_MAP_STYLE, mapStyleRanges, sameMapStyle, type MapStyle } from "../../../packages/contracts/map-style";
import { errorMessage } from "../api";
import { Button, Notice } from "../ui";
import { mapStylePresets, mapStyleSections, presetStyle, sectionIsDefault, type MapStyleControl, type MapStyleSection } from "./catalog";
import { circleFill } from "./pack-decor";
import type { MapStyleState } from "./useMapStyle";
import "./map-style-editor.css";

type Scope = "personal" | "organization";
const normalize = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");
function controlText(section: MapStyleSection, control: MapStyleControl) {
  return normalize([section.title, section.hint, control.label, control.hint, ...(control.kind === "choice" ? control.options.map(o => o.label) : [])].join(" "));
}

/** Side panel to customize the circles map. The draft is drawn live on the
 * real map; nothing is stored until the person saves. */
export function MapStyleEditor({ state, draft, onDraft, onClose, notify }: {
  state: MapStyleState;
  draft: MapStyle;
  onDraft: (style: MapStyle) => void;
  onClose: () => void;
  notify: (message: string) => void;
}) {
  const personalAllowed = state.organization.allowPersonal;
  const [scope, setScope] = useState<Scope>(personalAllowed || !state.canManageOrganization ? "personal" : "organization");
  const [allowPersonal, setAllowPersonal] = useState(state.organization.allowPersonal);
  const [history, setHistory] = useState<{ past: MapStyle[]; future: MapStyle[] }>({ past: [], future: [] });
  const [fine, setFine] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const readOnly = scope === "personal" && !personalAllowed;
  const saved = scope === "organization" ? state.organization.style : state.personal ?? state.organization.style;
  const dirty = !sameMapStyle(draft, saved) || (scope === "organization" && allowPersonal !== state.organization.allowPersonal);

  function change(next: MapStyle) {
    if (sameMapStyle(next, draft)) return;
    setHistory(h => ({ past: [...h.past.slice(-49), draft], future: [] }));
    onDraft(next);
  }
  function undo() {
    const previous = history.past.at(-1);
    if (!previous) return;
    setHistory(h => ({ past: h.past.slice(0, -1), future: [draft, ...h.future] }));
    onDraft(previous);
  }
  function redo() {
    const next = history.future[0];
    if (!next) return;
    setHistory(h => ({ past: [...h.past, draft], future: h.future.slice(1) }));
    onDraft(next);
  }
  function switchScope(next: Scope) {
    setScope(next);
    setHistory({ past: [], future: [] });
    setError("");
    onDraft(next === "organization" ? state.organization.style : state.personal ?? state.organization.style);
  }
  async function save() {
    setBusy(true); setError("");
    try {
      if (scope === "organization") {
        await state.saveOrganization({ style: draft, allowPersonal });
        notify("Estilo do mapa salvo para toda a organização.");
      } else {
        if (!state.savePersonal(sameMapStyle(draft, state.organization.style) ? null : draft)) throw new Error("Não foi possível guardar neste navegador.");
        notify("Seu estilo do mapa foi salvo.");
      }
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  function useOrganizationStyle() {
    state.savePersonal(null);
    onDraft(state.organization.style);
    setHistory({ past: [], future: [] });
    notify("Você voltou a usar o estilo da organização.");
  }

  const q = normalize(query.trim());
  const sections = mapStyleSections.map(section => ({
    section,
    controls: section.controls.filter(control => (fine || control.kind !== "range" || q) && (!q || controlText(section, control).includes(q))),
    hiddenFine: fine || q ? 0 : section.controls.filter(control => control.kind === "range").length,
  })).filter(item => item.controls.length);

  return <aside className="sx-style-editor" aria-labelledby="sx-style-editor-title" onKeyDown={event => {
    if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); onClose(); }
  }}>
    <header className="sx-style-editor-head">
      <h2 id="sx-style-editor-title" ref={heading} tabIndex={-1}>Personalizar mapa</h2>
      <Button title="Fechar sem salvar" ariaLabel="Fechar sem salvar" onClick={onClose}><X size={16}/></Button>
    </header>
    {state.canManageOrganization && <div className="sx-style-scope" role="radiogroup" aria-label="Para quem é este estilo">
      {([["personal", "Só para mim"], ["organization", "Para todos"]] as const).map(([value, label]) =>
        <button key={value} type="button" role="radio" aria-checked={scope === value} onClick={() => switchScope(value)}>{label}</button>)}
    </div>}
    {readOnly ? <div className="sx-style-body">
      <Notice>A organização usa o mesmo estilo de mapa para todas as pessoas.</Notice>
    </div> : <>
      <ol className="sx-style-steps" aria-label="Como usar">
        <li><b>1</b>Escolha um estilo</li><li><b>2</b>Ajuste</li><li><b>3</b>Salve</li>
      </ol>
      <div className="sx-style-tools">
        <Button title="Desfazer" disabled={!history.past.length} onClick={undo}><Undo2 size={15}/><span>Desfazer</span></Button>
        <Button title="Refazer" disabled={!history.future.length} onClick={redo}><Redo2 size={15}/><span>Refazer</span></Button>
        <Button title="Mostrar ajustes finos, como espessura e intensidade" pressed={fine} onClick={() => setFine(v => !v)}><SlidersHorizontal size={15}/><span>Ajustes finos</span></Button>
      </div>
      <div className="sx-style-body">
        <label className="sx-style-search">
          <Search size={15} aria-hidden="true"/>
          <span className="sx-sr-only">Procurar ajuste</span>
          <input type="search" placeholder="Procurar ajuste, por exemplo: foto" value={query} onChange={event => setQuery(event.target.value)}/>
        </label>
        {!q && <section className="sx-style-section" aria-labelledby="sx-style-presets">
          <h3 id="sx-style-presets">Estilos prontos</h3>
          <p className="sx-style-hint">Um ponto de partida. Depois ajuste o que quiser.</p>
          <div className="sx-style-presets">{mapStylePresets.map(preset => {
            const style = presetStyle(preset), active = sameMapStyle(style, draft);
            return <button key={preset.id} type="button" className="sx-style-preset" aria-pressed={active} onClick={() => change(style)}>
              <PresetThumb style={style}/>
              <span><strong>{preset.name}</strong><small>{preset.description}</small></span>
            </button>;
          })}</div>
        </section>}
        {sections.map(({ section, controls, hiddenFine }) => <section key={section.id} className="sx-style-section" aria-labelledby={"sx-style-" + section.id}>
          <div className="sx-style-section-head">
            <h3 id={"sx-style-" + section.id}>{section.title}</h3>
            {!sectionIsDefault(section, draft) && <button type="button" className="sx-style-reset" onClick={() => change({ ...draft, ...Object.fromEntries(section.controls.map(c => [c.key, DEFAULT_MAP_STYLE[c.key]])) })}>
              <RotateCcw size={12} aria-hidden="true"/>Voltar ao de hoje
            </button>}
          </div>
          <p className="sx-style-hint">{section.hint}</p>
          {controls.map(control => <StyleControl key={control.key} control={control} style={draft} onChange={change}/>)}
          {hiddenFine > 0 && <button type="button" className="sx-style-more" onClick={() => setFine(true)}>+ {hiddenFine} {hiddenFine === 1 ? "ajuste fino" : "ajustes finos"}</button>}
        </section>)}
        {q && !sections.length && <p className="sx-style-hint">Nenhum ajuste com “{query.trim()}”. Tente “cor”, “linha” ou “nome”.</p>}
        {scope === "organization" && <label className="sx-style-allow">
          <input type="checkbox" checked={allowPersonal} onChange={event => setAllowPersonal(event.target.checked)}/>
          <span><strong>Permitir que cada pessoa use o próprio estilo</strong><small>Quem não personalizar vê o estilo da organização.</small></span>
        </label>}
        {error && <Notice>{error}</Notice>}
      </div>
      <footer className="sx-style-foot">
        {scope === "personal" && state.personal && <button type="button" className="sx-style-link" onClick={useOrganizationStyle}>Usar o estilo da organização</button>}
        <span className="toolbar-spacer"/>
        <Button onClick={onClose}>Cancelar</Button>
        <Button className="primary" disabled={busy || !dirty} onClick={save}>{busy ? "Salvando…" : scope === "organization" ? "Salvar para a organização" : "Salvar para mim"}</Button>
      </footer>
    </>}
  </aside>;
}

function StyleControl({ control, style, onChange }: { control: MapStyleControl; style: MapStyle; onChange: (style: MapStyle) => void }) {
  const id = "sx-style-control-" + control.key;
  if (control.kind === "range") {
    const range = mapStyleRanges[control.key], value = style[control.key];
    return <div className="sx-style-control">
      <label htmlFor={id}>{control.label} <output htmlFor={id}>{control.format(value)}</output></label>
      <input id={id} type="range" min={range.min} max={range.max} step={range.step} value={value} onChange={event => onChange({ ...style, [control.key]: Number(event.target.value) })}/>
      <small>{control.hint}</small>
    </div>;
  }
  return <fieldset className="sx-style-control">
    <legend>{control.label}</legend>
    <div className="sx-style-choices">{control.options.map(option =>
      <label key={option.value} className={style[control.key] === option.value ? "selected" : ""}>
        <input type="radio" name={id} value={option.value} checked={style[control.key] === option.value} onChange={() => onChange({ ...style, [control.key]: option.value })}/>
        {option.label}
      </label>)}</div>
    <small>{control.hint}</small>
  </fieldset>;
}

/** Three nested circles with the preset's fill and outline. */
function PresetThumb({ style }: { style: MapStyle }) {
  const stroke = style.border === "none" ? "transparent" : "var(--mare-map-stroke)";
  return <svg className="sx-style-thumb" viewBox="0 0 48 48" aria-hidden="true">
    <circle cx={24} cy={24} r={21} style={{ fill: circleFill(style, 0), stroke }}/>
    {style.border === "double" && <circle cx={24} cy={24} r={18.6} fill="none" style={{ stroke }}/>}
    {style.border === "ticks" && [0, 1, 2, 3].map(i => { const a = -Math.PI / 2 + (i + .5) * Math.PI / 2; return <line key={i} x1={24 + 21 * Math.cos(a)} y1={24 + 21 * Math.sin(a)} x2={24 + 17.5 * Math.cos(a)} y2={24 + 17.5 * Math.sin(a)} style={{ stroke: "var(--mare-map-stroke)", strokeWidth: 1.6 }}/>; })}
    <circle cx={19} cy={27} r={10} style={{ fill: circleFill(style, 1), stroke }}/>
    <circle cx={33} cy={21} r={6} style={{ fill: style.vacant === "tint" ? "var(--mare-warning-bg)" : "var(--mare-surface)", stroke: style.vacant === "plain" || style.vacant === "dashed" ? "var(--mare-map-stroke)" : "var(--mare-warning)", strokeDasharray: style.vacant === "dashed" ? "2 2" : undefined }}/>
    {(style.people === "ring" || style.people === "ringPhotos") && <path d="M19 19 A8 8 0 0 1 27 27" fill="none" style={{ stroke: "var(--mare-primary)", strokeWidth: 2 }}/>}
    {style.texture !== "none" && <g style={{ fill: "var(--mare-map-stroke)" }} opacity={.6}>{[[12, 14], [16, 36], [30, 34], [38, 30], [24, 8]].map(([x, y]) => <circle key={x + "-" + y} cx={x} cy={y} r={.9}/>)}</g>}
  </svg>;
}
