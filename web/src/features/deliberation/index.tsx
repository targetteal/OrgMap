import { useEffect, useState } from "react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { CatalogPage } from "./CatalogPage";
import { ComposerPage } from "./ComposerPage";
import { DetailPage } from "./DetailPage";
import { isFormat } from "./formats";
import { deliberationMetadata } from "./metadata";
import { deliberationService, type DeliberationDetail } from "./model";
import { deliberationTranslator } from "./messages";
import { errorText } from "./view";
import "./deliberation.css";

function DeliberationFeature({ context }: { context: FeatureContext }) {
  return <DeliberationRoute key={context.organizationId + ":" + context.bootstrap.membership.id + ":" + context.path} c={context} />;
}

function DeliberationRoute({ c }: { c: FeatureContext }) {
  const { locale, formatError, formatInstant } = useLocalization();
  const t = deliberationTranslator(locale);
  const path = c.path.split(/[?#]/)[0];
  const query = new URLSearchParams(c.path.split("?")[1]);
  const detailId = path.match(/^\/deliberations\/([^/]+)$/)?.[1];
  if (detailId && detailId !== "new") return <DetailRoute c={c} id={detailId} edit={query.get("edit") === "1"} />;
  const format = query.get("format");
  if (path === "/deliberations/new" && isFormat(format))
    return <ComposerPage c={c} format={format} t={t} formatError={formatError} />;
  return <CatalogPage c={c} t={t} formatError={formatError} formatInstant={formatInstant} choosing={path === "/deliberations/new"} />;
}

function DetailRoute({ c, id, edit }: { c: FeatureContext; id: string; edit: boolean }) {
  const { locale, formatError, formatInstant } = useLocalization();
  const t = deliberationTranslator(locale);
  const [detail, setDetail] = useState<DeliberationDetail>();
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void deliberationService(c).get<DeliberationDetail>("/" + encodeURIComponent(id), controller.signal)
      .then(data => { if (!controller.signal.aborted) setDetail(data); })
      .catch(reason => { if (!controller.signal.aborted) setError(errorText(reason,t,formatError)); });
    return () => controller.abort();
  },[c.api,c.organizationId,id,revision,locale]);
  const round = detail?.rounds.at(-1);
  useEffect(() => {
    if (round?.channelCardStatus !== "PENDING" || error) return;
    const timer = window.setTimeout(() => reload(value => value + 1), 3000);
    return () => clearTimeout(timer);
  }, [round?.id, round?.channelCardStatus, revision, error]);
  useEffect(() => {
    if (round?.state !== "OPEN" || round.effectiveClosed || !round.closesAt) return;
    const delay = Date.parse(round.closesAt) - Date.now();
    const timer = window.setTimeout(() => reload(value => value + 1), Math.max(250,Math.min(delay + 250,2_147_483_647)));
    return () => clearTimeout(timer);
  },[round?.id,round?.state,round?.effectiveClosed,round?.closesAt]);
  if (error || !detail) return <div className="delib-shell">
    <p role={error ? "alert" : "status"}>{error || t("Carregando…")}</p>
    <button className="delib-back" onClick={() => c.navigate("/deliberations")}>{t("Voltar para deliberações")}</button>
  </div>;
  if (edit && detail.canManage && round?.state === "DRAFT" && !detail.deliberation.archivedAt)
    return <ComposerPage c={c} format={isFormat(round.format) ? round.format : "proposal"} existing={detail} t={t} formatError={formatError}/>;
  return <DetailPage c={c} t={t} detail={detail} formatError={formatError} formatInstant={formatInstant}
    reload={() => reload(value => value + 1)} />;
}

export const feature: FeatureDefinition = {
  ...deliberationMetadata,
  Component: DeliberationFeature,
};

export default DeliberationFeature;
