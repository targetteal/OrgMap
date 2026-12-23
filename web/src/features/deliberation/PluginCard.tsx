import { useEffect, useState } from "react";
import { ArrowUpRight, ClipboardCheck } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { Button, Dialog } from "../../ui";
import { ToolCard } from "../administration/ToolCard";
import { deliberationService } from "./model";
import { deliberationTranslator } from "./messages";

type Impact = { count: number; rounds: { id: string; title: string; closesAt: string | null }[] };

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
  const [impact, setImpact] = useState<Impact>();
  const owner = c.bootstrap.membership.orgRole === "OWNER";

  useEffect(() => {
    const controller = new AbortController();
    void deliberationService(c).get<{ enabled: boolean }>("/plugins", controller.signal)
      .then(result => { if (!controller.signal.aborted) setEnabled(result.enabled); })
      .catch(() => { if (!controller.signal.aborted) setError(t("Não foi possível carregar.")); });
    return () => controller.abort();
  }, [c.api, c.organizationId, c.bootstrap.membership.id, locale]);

  async function inspect() {
    setError("");
    setImpact(undefined);
    setBusy(true);
    setConfirm(true);
    try {
      setImpact(await deliberationService(c).get<Impact>("/impact"));
    } catch {
      setError(t("Não foi possível carregar."));
    } finally {
      setBusy(false);
    }
  }

  async function change(active: boolean) {
    if (!owner || busy || settingsBusy || active === enabled) return;
    setBusy(true);
    setError("");
    try {
      const result = await deliberationService(c).post<{ enabled: boolean }>("/settings", { enabled: active });
      setEnabled(result.enabled);
      setConfirm(false);
      window.dispatchEvent(new Event("orgmap:plugins"));
    } catch {
      if (!active) {
        await inspect();
        setError(t("Não foi possível desativar. Confira as votações e tente novamente."));
      } else setError(t("Não foi possível salvar. Tente novamente."));
    } finally {
      setBusy(false);
    }
  }

  return <>
    {error && !confirm && <p role="alert">{error}</p>}
    {enabled !== undefined && <ToolCard
      name={t("Deliberações")}
      description={t("Decisões leves da organização: consulte, priorize e registre o resultado.")}
      Icon={ClipboardCheck} active={enabled} busy={busy || settingsBusy} canManage={owner}
      language={locale === "pt-BR" ? "pt" : "en"}
      onOpen={() => c.navigate("/deliberations")}
      onChange={() => enabled ? void inspect() : void change(true)}
    />}
    {confirm && <Dialog title={impact?.count ? t("Conclua as votações primeiro") : t("Desativar Deliberações?")} hideClose={busy}
      onClose={() => { if (!busy) setConfirm(false); }}>
      {error && <p role="alert">{error}</p>}
      {!impact && busy && <p role="status">{t("Carregando…")}</p>}
      {!!impact?.count && <>
        <p>{t("Votações pendentes")} · <strong>{impact.count}</strong></p>
        <p>{t("Abra cada votação para conferir a participação e encerrar. Até lá, o plugin continua ativo.")}</p>
        <div className="delib-impact">
          {impact.rounds.map(round =>
            <Button key={round.id} onClick={() => c.navigate("/deliberations/" + round.id)}>
              <span>{round.title}<small>{round.closesAt ? new Date(round.closesAt).toLocaleString(locale) : t("Sem prazo")}</small></span>
              <ArrowUpRight aria-hidden="true" size={16} />
            </Button>
          )}
        </div>
      </>}
      {impact?.count === 0 && <p>{t("Desativar preserva as deliberações. Os cards já publicados continuam no canal.")}</p>}
      <div className="form-actions">
        <Button disabled={busy} onClick={() => setConfirm(false)}>{t("Cancelar")}</Button>
        {impact?.count === 0 && <Button disabled={busy || settingsBusy} className="danger" onClick={() => void change(false)}>{t("Desativar")}</Button>}
        {!impact && !busy && <Button onClick={() => void inspect()}>{t("Verificar novamente")}</Button>}
      </div>
    </Dialog>}
  </>;
}
