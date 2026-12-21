import { useState } from "react";
import { Map as MapIcon, RotateCcw } from "lucide-react";
import { DEFAULT_MAP_STYLE, sameMapStyle, type MapStyleSetting } from "../../../packages/contracts/map-style";
import { errorMessage } from "../api";
import type { FeatureContext } from "../feature-contract";
import { Button, Notice } from "../ui";
import { mapStylePresets, presetStyle } from "./catalog";
import { useMapStyle } from "./useMapStyle";
import "./map-style-editor.css";

/** Administração > Aparência: what the organization's circles map looks like,
 * whether people may use their own style, and where to change it. It saves on
 * its own, like the editor on the map, instead of joining a settings section:
 * the style lives in `display`, which belongs to another section. */
export function OrganizationMapStyleCard({ context, disabled, onEdit }: { context: FeatureContext; disabled: boolean; onEdit: () => void }) {
  const state = useMapStyle(context);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setting = state.organization;
  const preset = mapStylePresets.find(item => sameMapStyle(presetStyle(item), setting.style));
  async function save(next: MapStyleSetting, message: string) {
    setBusy(true); setError("");
    try { await state.saveOrganization(next); context.notify(message); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  if (!state.released) return null;
  return <fieldset className="organization-map-style" disabled={disabled || busy}>
    <legend>Mapa de círculos</legend>
    <p className="muted">Como os círculos, as linhas e os nomes aparecem no mapa para toda a organização.</p>
    <p>Estilo atual: <strong>{preset ? preset.name : "Personalizado"}</strong>{preset ? " · " + preset.description : ""}</p>
    <label className="sx-checkbox">
      <input type="checkbox" checked={setting.allowPersonal} onChange={event => save({ ...setting, allowPersonal: event.target.checked },
        event.target.checked ? "Cada pessoa pode usar o próprio estilo do mapa." : "Todas as pessoas veem o estilo da organização.")}/>
      Permitir que cada pessoa use o próprio estilo
    </label>
    <div className="organization-map-style-actions">
      <Button onClick={onEdit}><MapIcon size={15}/>Editar no mapa</Button>
      {!sameMapStyle(setting.style, DEFAULT_MAP_STYLE) && <Button onClick={() => save({ ...setting, style: { ...DEFAULT_MAP_STYLE } }, "O mapa voltou ao estilo padrão.")}><RotateCcw size={14}/>Voltar ao mapa padrão</Button>}
    </div>
    <small>Vale para todas as pessoas e convidados e é salvo na hora. As mudanças anteriores ficam no histórico das configurações.</small>
    {error && <Notice>{error}</Notice>}
  </fieldset>;
}
