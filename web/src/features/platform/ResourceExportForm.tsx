import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { errorMessage } from "../../api";
import type { FeatureContext } from "../../feature-contract";
import { Button, Notice } from "../../ui";

export type ExportCapabilities = {
  actions: Record<string, boolean>;
  exportKinds: string[];
};

export function ResourceExportForm({ context, resource, capabilities, disabled = false, onQueued }: {
  context: FeatureContext;
  resource: { type: string; id: string };
  capabilities?: ExportCapabilities;
  disabled?: boolean;
  onQueued: () => void;
}) {
  const [format, setFormat] = useState("JSON");
  const [selectedKind, setSelectedKind] = useState("");
  const [privateIntent, setPrivateIntent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const retry = useRef<{ input: string; key: string } | null>(null);
  const includePrivate = privateIntent && capabilities?.actions["export-private"] === true;
  const kinds = capabilities?.exportKinds ?? [];
  const kind = kinds.includes(selectedKind) ? selectedKind : kinds[0];
  const allowed = includePrivate ? capabilities?.actions["export-private"] : capabilities?.actions.export;

  async function queue() {
    if (inFlight.current || disabled || !allowed || !kind) return;
    const body = { resourceType: resource.type, resourceIds: [resource.id], kind, format, includePrivate };
    const input = JSON.stringify(body);
    if (retry.current?.input !== input) retry.current = { input, key: crypto.randomUUID() };
    const key = retry.current.key;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await context.api("/organizations/" + context.organizationId + "/platform/exports", { method: "POST", body, key });
    } catch (failure) {
      setError(errorMessage(failure));
      return;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    retry.current = null;
    setPrivateIntent(false);
    context.notify("Exportação na fila.");
    onQueued();
  }

  return <div className="structure-export-options">
    {error && <Notice>{error}</Notice>}
    <label className="field">Conteúdo
      <select value={kind ?? ""} disabled={disabled || busy || !kinds.length} onChange={event => setSelectedKind(event.target.value)}>
        {kinds.map(value => <option key={value} value={value}>
          {value === "task-definitions-v2" ? "Tarefas com responsáveis" : value === "RESOURCES" ? "Dados do recurso" : value}
        </option>)}
      </select>
    </label>
    <label className="field">Formato
      <select value={format} disabled={disabled || busy} onChange={event => setFormat(event.target.value)}>
        <option>JSON</option><option>CSV</option><option>XLSX</option>
      </select>
    </label>
    {capabilities?.actions["export-private"] && <label className="platform-private-intent">
      <input type="checkbox" checked={includePrivate} disabled={disabled || busy}
        onChange={event => setPrivateIntent(event.target.checked)} />
      Incluir dados privados neste recurso
    </label>}
    <Button disabled={!allowed || !kind || disabled || busy} onClick={() => void queue()}>
      <Download size={15} aria-hidden="true" /> {busy ? "Solicitando…" : "Exportar"}
    </Button>
  </div>;
}
