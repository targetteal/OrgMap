import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { Button, Dialog } from "../../ui";
import { ToolCard } from "../administration/ToolCard";
import { deliberationService } from "./model";
import { deliberationTranslator } from "./messages";

export function DeliberationPluginCard({ context: c, settingsBusy }: {
  context: FeatureContext;
  settingsBusy: boolean;
}) {
  const { locale } = useLocalization();
  const t = deliberationTranslator(locale);
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const owner = c.bootstrap.membership.orgRole === "OWNER";

  useEffect(() => {
    const controller = new AbortController();
    void deliberationService(c).get<{ enabled: boolean }>("/plugins", controller.signal)
      .then(result => { if (!controller.signal.aborted) setEnabled(result.enabled); })
      .catch(() => { if (!controller.signal.aborted) setError(t("Não foi possível carregar.")); });
    return () => controller.abort();
  }, [c.api, c.organizationId, c.bootstrap.membership.id, locale]);

  async function change(active: boolean) {
    if (!owner || busy || settingsBusy || active === enabled) return;
    setBusy(true);
    setError("");
    try {
      const result = await deliberationService(c).post<{ enabled: boolean }>("/settings", { enabled: active });
      setEnabled(result.enabled);
      window.dispatchEvent(new Event("orgmap:plugins"));
    } catch {
      setError(t("Não foi possível salvar. Tente novamente."));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  return <>
    {error && <p role="alert">{error}</p>}
    {enabled !== undefined && <ToolCard
      name={t("Deliberações")}
      description={t("Decisões leves da organização: consulte, priorize e registre o resultado.")}
      Icon={ClipboardCheck} active={enabled} busy={busy || settingsBusy} canManage={owner}
      language={locale === "pt-BR" ? "pt" : "en"}
      onOpen={() => c.navigate("/deliberations")}
      onChange={() => enabled ? setConfirm(true) : void change(true)}
    />}
    {confirm && <Dialog title={t("Desativar Deliberações?")} hideClose={busy}
      onClose={() => { if (!busy) setConfirm(false); }}>
      <p>{t("Desativar preserva as deliberações. Os cards já publicados continuam no canal.")}</p>
      <div className="form-actions">
        <Button disabled={busy} onClick={() => setConfirm(false)}>{t("Cancelar")}</Button>
        <Button disabled={busy || settingsBusy} className="danger" onClick={() => void change(false)}>{t("Desativar")}</Button>
      </div>
    </Dialog>}
  </>;
}
