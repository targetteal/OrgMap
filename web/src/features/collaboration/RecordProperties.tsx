import { useContext, useEffect, useState } from "react";
import { Download, Paperclip, Plus, X } from "lucide-react";
import { automaticProperties, filesPerCell, type PropertySpec } from "../../../../packages/contracts/collection-property";
import type { CollectionData } from "./CollectionData";
import { useLibraryPopover } from "./LibraryPopover";
import { encode, service } from "./model";
import { RecordContext } from "./RecordContext";
import "./record-properties.css";

export type RecordProperty = {
  recordId: string;
  sequence: string;
  assetId: string;
  createdAt: string | null;
  createdBy: string | null;
  editedAt: string | null;
  editedBy: string | null;
};

const empty = new Map<string, RecordProperty>();
export function useRecordProperties(collectionId: string, data?: CollectionData) {
  const record = useContext(RecordContext);
  const enabled = !!data?.fields.some(({ spec }) =>
    spec?.kind === "files" || spec?.kind === "sequence" || automaticProperties.some(kind => kind === spec?.kind),
  );
  const path = record && enabled ? "/rooms/" + record.roomId + "/record-properties/" +
    collectionId + (record.path ? "?parent=" + encodeURIComponent(record.path) : "") : "";
  const scope = record && path ? record.context.organizationId + ":" + record.context.bootstrap.membership.id +
    ":" + record.context.bootstrap.authorizationRevision + ":" + path : "";
  const context = record?.context;
  const [result, setResult] = useState<{ scope: string; rows: Map<string, RecordProperty> }>();
  useEffect(() => {
    if (!scope || !context) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const fetch = async () => {
      try {
        const { records } = await service(context).get<{ records: RecordProperty[] }>(path, controller.signal);
        if (!controller.signal.aborted) setResult({ scope, rows: new Map(records.map(row => [row.recordId, row])) });
      } catch {
        if (!controller.signal.aborted) setResult({ scope, rows: empty });
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(fetch, 3500);
      }
    };
    void fetch();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [scope]);
  return result?.scope === scope ? result.rows : empty;
}

export function recordPropertyText(spec: PropertySpec, metadata?: RecordProperty, members?: ReadonlyMap<string, string>) {
  if (!metadata) return "";
  switch (spec.kind) {
    case "sequence": return (spec.prefix ? spec.prefix + "-" : "") + metadata.sequence;
    case "createdAt":
    case "editedAt": {
      const date = metadata[spec.kind];
      return date ? new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
    }
    case "createdBy":
    case "editedBy": return members?.get(metadata[spec.kind] ?? "") ?? "";
    default: return "";
  }
}

type Attachment = { id: string; name: string };
export function RecordFiles({ label, value, resource, changeFile }: {
  label: string;
  value: string;
  resource?: string;
  changeFile?: (id: string, add: boolean) => boolean;
}) {
  const context = useContext(RecordContext)?.context;
  const popover = useLibraryPopover("start");
  const open = popover.open;
  const [files, setFiles] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ids = value ? value.split(",") : [];
  const base = context && "/organizations/" + context.organizationId + "/platform";
  const endpoint = base && resource && base + "/resources/collection-record/" + resource;
  const platformEnabled = !!context && context.bootstrap.modules.platform !== false;
  const available = !!endpoint && platformEnabled;
  useEffect(() => {
    if (!open || !context || !endpoint || !available || !value) return;
    const controller = new AbortController();
    setLoading(true);
    context.api<{ items: Attachment[] }>(endpoint + "/files?ids=" + encodeURIComponent(value), { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setFiles(data.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Não foi possível consultar os arquivos.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, endpoint, available, value]);

  async function upload(selected: File[]) {
    if (!context || !endpoint || !changeFile || busy || !selected.length) return;
    setError("");
    if (selected.length > filesPerCell - ids.length) {
      setError("Cada célula aceita até " + filesPerCell + " arquivos.");
      return;
    }
    if (selected.some(file => file.size > 5 * 1024 * 1024 || !file.size)) {
      setError("Escolha arquivos com conteúdo de até 5 MB cada.");
      return;
    }
    setBusy(true);
    let failed = 0;
    try {
      for (const file of selected) {
        try {
          const { data } = await context.api<Attachment>(endpoint + "/uploads", {
            method: "POST",
            body: { name: file.name, mime: file.type || "application/octet-stream",
              base64: encode(new Uint8Array(await file.arrayBuffer())) },
          });
          if (changeFile(data.id, true)) setFiles(previous => [...previous, data]);
          else failed++;
        } catch {
          failed++;
        }
      }
      if (failed) setError(failed === 1 ? "Um arquivo não pôde ser anexado." : failed + " arquivos não puderam ser anexados.");
    } finally {
      setBusy(false);
    }
  }

  async function download(item: Attachment) {
    if (!context || !base) return;
    setError("");
    try {
      const { data } = await context.api<{ base64: string; name: string }>(base + "/files/" + item.id + "/download");
      const bytes = Uint8Array.from(atob(data.base64), character => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = data.name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Não foi possível baixar o arquivo.");
    }
  }

  return <>
    <button ref={popover.trigger} type="button" className="cv-record-action" aria-label={label}
      aria-expanded={open} aria-haspopup="dialog" aria-controls={popover.id}
      onClick={() => { setError(""); popover.toggle("input,button:not(:disabled)"); }}>
      <Paperclip size={14} aria-hidden="true" />
      {ids.length ? ids.length + (ids.length === 1 ? " arquivo" : " arquivos") : "Anexar"}
    </button>
    <div className="library-popover cv-record-files" id={popover.id} ref={popover.panel}
      popover="auto" role="dialog" aria-label={label} onToggle={popover.sync} onKeyDown={popover.navigate}>
        <strong>Arquivos do item</strong>
        {!available && <small role="status">{platformEnabled ? "Aguardando o item ser salvo." : "Uploads indisponíveis neste espaço."}</small>}
        {available && !ids.length && <small>Nenhum arquivo anexado.</small>}
        {available && ids.map(id => {
          const file = files.find(item => item.id === id);
          return <div key={id} className="cv-record-file">
            <button type="button" disabled={!file} onClick={() => file && void download(file)}>
              <Download size={15} aria-hidden="true" />
              <span>{file?.name ?? (loading ? "Carregando…" : "Arquivo indisponível")}</span>
            </button>
            {changeFile && <button type="button" title="Remover da célula" aria-label={"Remover " + (file?.name ?? "arquivo")}
              onClick={() => { if (!changeFile(id, false)) setError("Não foi possível remover o arquivo."); }}>
              <X size={14} aria-hidden="true" />
            </button>}
          </div>;
        })}
        {available && changeFile && ids.length < filesPerCell && (
          <label className="cv-record-upload">
            <Plus size={15} aria-hidden="true" />{busy ? "Enviando…" : "Adicionar arquivo"}
            <input type="file" multiple aria-label="Adicionar arquivo" disabled={busy}
              onChange={event => {
                const selected = [...(event.target.files ?? [])];
                event.target.value = "";
                void upload(selected);
              }} />
          </label>
        )}
        {error && <small role="alert">{error}</small>}
    </div>
  </>;
}
