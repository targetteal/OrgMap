import { useEffect, useState } from "react";
import { ArrowUpRight, ClipboardCheck } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { Dialog } from "../../ui";

const base = (c: FeatureContext) =>
  "/organizations/" + c.organizationId + "/deliberations";

const copy = {
  title: "Deliberações",
  description:
    "Decisões leves para toda a organização: posição, escolha, nota, pontos e ordem, com resultado e registro.",
  owner:
    "Escolha se as deliberações estão disponíveis para toda a organização. Desativar preserva os dados salvos.",
  notOwner: "A pessoa proprietária da organização pode ativar os plugins.",
  disableTitle: "Desativar Deliberações?",
  disableBody:
    "As deliberações ficarão indisponíveis para a organização até serem reativadas. O conteúdo, votos e resultados salvos serão preservados.",
  loading: "Carregando…",
  error: "Não foi possível consultar o plugin.",
  confirmError: "Não foi possível confirmar a mudança. Recarregue para conferir.",
  open: "Abrir",
};

export function DeliberationPluginCard({ context: c }: { context: FeatureContext }) {
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const owner = c.bootstrap.membership.orgRole === "OWNER";

  useEffect(() => {
    const controller = new AbortController();
    setEnabled(undefined);
    setError("");
    c.api<{ enabled: boolean }>(base(c) + "/plugins", { signal: controller.signal })
      .then(
        (result) => {
          if (!controller.signal.aborted) setEnabled(result.data.enabled);
        },
        () => {
          if (!controller.signal.aborted) setError(copy.error);
        },
      );
    return () => controller.abort();
  }, [c.organizationId, c.bootstrap.membership.id]);

  async function change(active: boolean) {
    if (!owner || busy || active === enabled) return;
    setBusy(true);
    setError("");
    try {
      const result = await c.api<{ enabled: boolean }>(base(c) + "/settings", {
        method: "POST",
        body: { enabled: active },
      });
      setEnabled(result.data.enabled);
      window.dispatchEvent(new Event("orgmap:plugins"));
    } catch {
      setError(copy.confirmError);
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  return (
    <section className="om-plugins" aria-label={copy.title}>
      <h2>{copy.title}</h2>
      <p>{owner ? copy.owner : copy.notOwner}</p>
      {error && <p role="alert">{error}</p>}
      {enabled === undefined ? (
        !error && <p>{copy.loading}</p>
      ) : (
        <div className="plugin-option" data-active={enabled}>
          <span className="plugin-symbol">
            <ClipboardCheck size={21} aria-hidden="true" />
          </span>
          <div>
            <h3>{copy.title}</h3>
            <p id="plugin-deliberation-description">{copy.description}</p>
            {enabled && (
              <button
                type="button"
                className="plugin-open"
                aria-label={copy.open + " " + copy.title}
                onClick={() => c.navigate("/deliberations")}
              >
                {copy.open} <ArrowUpRight size={14} />
              </button>
            )}
          </div>
          <button
            type="button"
            role="switch"
            aria-label={copy.title}
            aria-checked={enabled}
            aria-describedby="plugin-deliberation-description"
            disabled={!owner || busy}
            onClick={() => (enabled ? setConfirm(true) : void change(true))}
          >
            <span aria-hidden="true">
              <i />
            </span>
          </button>
        </div>
      )}
      {confirm && (
        <Dialog
          title={copy.disableTitle}
          hideClose={busy}
          onClose={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <div className="edit-form plugin-confirm">
            <p>{copy.disableBody}</p>
            <div className="form-actions">
              <button type="button" disabled={busy} onClick={() => setConfirm(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void change(false)}
              >
                {busy ? "Desativando…" : "Desativar"}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
