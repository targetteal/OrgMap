import { useEffect, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { RequestError } from "../../api";
import type { FeatureContext } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { ComposerPage } from "./ComposerPage";
import { DetailPage } from "./DetailPage";
import { isFormat } from "./formats";
import { deliberationService, type DeliberationDetail } from "./model";
import { deliberationTranslator } from "./messages";
import { errorText } from "./view";
import "./deliberation.css";

export function DetailRoute({ c, id, edit = false, inChannel = false }: {
  c: FeatureContext; id: string; edit?: boolean; inChannel?: boolean;
}) {
  const { locale, formatError, formatInstant } = useLocalization();
  const t = deliberationTranslator(locale);
  const [detail, setDetail] = useState<DeliberationDetail>();
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void deliberationService(c).get<DeliberationDetail>("/" + encodeURIComponent(id), controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setUnavailable(false);
        setError("");
        setDetail(data);
      })
      .catch(reason => {
        if (controller.signal.aborted) return;
        setDetail(undefined);
        setUnavailable(reason instanceof RequestError && ["RESOURCE_NOT_FOUND","ACTION_DENIED"].includes(reason.code));
        setError(errorText(reason,t,formatError));
      });
    return () => controller.abort();
  },[c.api,c.organizationId,id,revision,locale]);
  const round = detail?.rounds.at(-1);
  useEffect(() => {
    if ((round?.channelCardStatus !== "PENDING" && round?.channelCardResultStatus !== "PENDING") || error) return;
    const timer = window.setTimeout(() => reload(value => value + 1), 3000);
    return () => clearTimeout(timer);
  }, [round?.id, round?.channelCardStatus, round?.channelCardResultStatus, revision, error]);
  useEffect(() => {
    if (round?.state !== "OPEN" || round.effectiveClosed || !round.closesAt) return;
    const delay = Date.parse(round.closesAt) - Date.now();
    const timer = window.setTimeout(() => reload(value => value + 1), Math.max(250,Math.min(delay + 250,2_147_483_647)));
    return () => clearTimeout(timer);
  },[round?.id,round?.state,round?.effectiveClosed,round?.closesAt]);
  if (unavailable) return <div className="delib-shell">
    <section className="delib-block delib-unavailable" role="alert">
      <LockKeyhole size={24} aria-hidden="true" />
      <h2>{t("Consulta indisponível")}</h2>
      <p>{t("O link pode estar incorreto ou sua conta pode não ter acesso. Confira a organização selecionada e confirme o convite com quem enviou o link.")}</p>
      {!inChannel && <button className="delib-secondary" onClick={() => c.navigate("/deliberations")}>{t("Voltar para deliberações")}</button>}
    </section>
  </div>;
  if (error || !detail) return <div className="delib-shell">
    <p role={error ? "alert" : "status"}>{error || t("Carregando…")}</p>
    {!inChannel && <button className="delib-back" onClick={() => c.navigate("/deliberations")}>{t("Voltar para deliberações")}</button>}
  </div>;
  if (inChannel && !detail.deliberation.publishedAt)
    return <div className="delib-shell"><p role="alert">{t("Não foi possível carregar.")}</p></div>;
  if (edit && detail.canManage && round?.state === "DRAFT" && !detail.deliberation.archivedAt)
    return <ComposerPage c={c} format={isFormat(round.format) ? round.format : "proposal"} existing={detail} t={t} formatError={formatError}/>;
  return <DetailPage c={c} t={t} detail={detail} inChannel={inChannel} formatError={formatError} formatInstant={formatInstant}
    reload={() => reload(value => value + 1)} />;
}
