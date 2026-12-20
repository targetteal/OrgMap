import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { CatalogPage } from "./CatalogPage";
import { ComposerPage } from "./ComposerPage";
import { DetailRoute } from "./DetailRoute";
import { isFormat } from "./formats";
import { deliberationMetadata } from "./metadata";
import { deliberationTranslator } from "./messages";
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

export const feature: FeatureDefinition = {
  ...deliberationMetadata,
  Component: DeliberationFeature,
};

export default DeliberationFeature;
