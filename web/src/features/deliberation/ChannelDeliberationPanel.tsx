import { useEffect, useRef } from "react";
import { Maximize2, X } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { useLocalization } from "../../localization";
import { DetailRoute } from "./DetailRoute";
import { deliberationTranslator } from "./messages";

export function ChannelDeliberationPanel({ context, id, verified, onClose }: {
  context: FeatureContext;
  id: string;
  verified: boolean;
  onClose: () => void;
}) {
  const { locale } = useLocalization();
  const t = deliberationTranslator(locale);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, [id]);
  return <aside
    className="fluxer-deliberation"
    aria-label={t("Deliberações")}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.stopPropagation();
      onClose();
    }}
  >
    <div className="fluxer-deliberation-bar">
      <strong>{t("Deliberações")}</strong>
      <button type="button" title={t("Abrir em página inteira")} aria-label={t("Abrir em página inteira")}
        disabled={!verified} onClick={() => context.navigate("/deliberations/" + id)}>
        <Maximize2 size={17} aria-hidden />
      </button>
      <button type="button" ref={close} title={t("Fechar deliberação")} aria-label={t("Fechar deliberação")}
        onClick={onClose}>
        <X size={19} aria-hidden />
      </button>
    </div>
    {!verified && <p className="delib-shell" role="status">{t("Carregando…")}</p>}
    <div className="fluxer-deliberation-content" hidden={!verified}>
      <DetailRoute key={id} c={context} id={id} inChannel />
    </div>
  </aside>;
}
