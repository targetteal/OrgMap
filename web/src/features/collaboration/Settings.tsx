import { CollaborationHealth } from "./CollaborationHealth";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowUpRight,
  Globe2,
  BookOpen,
  MessagesSquare,
  PanelsTopLeft,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { ids, pluginNames, paths } from "./metadata";
import { service, type Catalog } from "./model";
import { Dialog } from "../../ui";
import { ToolCard } from "../administration/ToolCard";
import { useLocalization } from "../../localization";
import "./settings.css";
const description = {
  chat: "Canais temáticos, subcanais, discussões e mensagens diretas.",
  pages: "Páginas pessoais e compartilhadas, edição simultânea e referências.",
  boards: "Quadros pessoais e oficinas em grupo com notas, conexões e desenho.",
};
const impact = {
  chat: "Os canais, fóruns e conversas diretas ficarão indisponíveis. As referências a mensagens na Base deixarão de exibir o texto de origem.",
  pages:
    "As páginas pessoais e compartilhadas ficarão indisponíveis. Os cartões nos quadros deixarão de mostrar o conteúdo dessas páginas.",
  boards:
    "Os quadros e as oficinas ficarão indisponíveis. Antes de continuar, peça à equipe que confirme a sincronização dos desenhos em andamento.",
};
type Plugin = (typeof ids)[number];
const icons = { chat: MessagesSquare, pages: BookOpen, boards: PanelsTopLeft };
export function CollaborationPluginSettings({ context: c, children, busy: settingsBusy }: { context: FeatureContext; children: (busy: boolean) => ReactNode; busy: boolean }) {
  const { locale } = useLocalization();
  const pt = locale === "pt-BR";
  const [confirmation, ask] = useState<Plugin>();
  const [status, announce] = useState("");
  const [enabled, set] = useState<Catalog["enabled"]>(),
    [busy, pending] = useState(false),
    [error, report] = useState("");
  const owner = c.bootstrap.membership.orgRole === "OWNER";
  const reading = useRef<AbortController | null>(null);
  const writing = useRef(false);
  useEffect(() => {
    set(undefined);
    report("");
    function load() {
      if (writing.current || document.hidden) return;
      reading.current?.abort();
      const ctrl = new AbortController();
      reading.current = ctrl;
      void service(c)
        .get<Pick<Catalog, "enabled">>("/plugins", ctrl.signal)
        .then(
          (r) => {
            if (!ctrl.signal.aborted) {
              set(r.enabled);
              ask((current) =>
                current && r.enabled.includes(current) ? current : undefined,
              );
              report("");
            }
          },
          () => {
            if (!ctrl.signal.aborted) {
              ask(undefined);
              set(undefined);
              report("Não foi possível consultar os plugins.");
            }
          },
        );
    }
    load();
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    const timer = setInterval(load, 15000);
    return () => {
      reading.current?.abort();
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
      clearInterval(timer);
    };
  }, [c.organizationId, c.bootstrap.membership.id]);
  async function change(id: Plugin, active: boolean) {
    if (
      writing.current ||
      !enabled ||
      !owner ||
      active === enabled.includes(id)
    )
      return;
    announce("");
    reading.current?.abort();
    writing.current = true;
    pending(true);
    report("");
    try {
      const result = await service(c).post<Pick<Catalog, "enabled">>(
        "/settings",
        {
          plugin: id,
          active,
        },
      );
      set(result.enabled);
      ask(undefined);
      announce(pluginNames[id] + (active ? " · Ativado" : " · Desativado"));
      window.dispatchEvent(new Event("orgmap:plugins"));
    } catch {
      ask(undefined);
      report("Não foi possível confirmar a mudança. Recarregue para conferir.");
    } finally {
      writing.current = false;
      pending(false);
    }
  }
  return (
    <section className="admin-tool-catalog" aria-label={pt ? "Ferramentas da organização" : "Organization tools"}>
      <p className="admin-catalog-feedback" role="status">{status}</p>
      {!owner && <p className="admin-readonly-note">{pt ? "A pessoa proprietária pode ativar Canais, Base de conhecimento e Quadros." : "The organization owner can enable Channels, Knowledge Base and Boards."}</p>}
      {error && <p role="alert">{error}</p>}
      {!enabled && !error && <p role="status">{pt ? "Carregando plugins de colaboração…" : "Loading collaboration plugins…"}</p>}
      <div className="admin-tool-grid">
        {children(busy)}
        {enabled && ids.map(id => {
          const active = enabled.includes(id);
          return <ToolCard key={id} name={pluginNames[id]} description={description[id]} Icon={icons[id]}
            active={active} canManage={owner} busy={busy || settingsBusy} language={pt ? "pt" : "en"}
            onOpen={() => c.navigate(paths[id])} onChange={() => active ? ask(id) : void change(id, true)} />;
        })}
      </div>
      {owner && enabled && <CollaborationHealth
        key={[c.organizationId, c.session.account.id, c.bootstrap.membership.id,
          c.bootstrap.authorizationRevision, enabled.join(",")].join(":")} context={c} />}
      {confirmation && (
        <Dialog
          title={"Desativar " + pluginNames[confirmation] + "?"}
          hideClose={busy}
          onClose={() => {
            if (!writing.current) ask(undefined);
          }}
        >
          <div className="edit-form plugin-confirm">
            <p>{impact[confirmation]}</p>
            <p>
              A mudança vale para toda a organização. O conteúdo salvo e os
              vínculos serão preservados.
            </p>
            {confirmation === "pages" && (
              <aside>
                <Globe2 size={18} aria-hidden="true" />
                <div>
                  <strong>Links públicos continuam ativos</strong>
                  <p>
                    Para retirar uma cópia da web, revogue o link em Páginas
                    públicas.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    className="plugin-open"
                    onClick={() => {
                      ask(undefined);
                      c.navigate("/administration/pages");
                    }}
                  >
                    Revisar páginas públicas <ArrowUpRight size={15} />
                  </button>
                </div>
              </aside>
            )}
            <div className="form-actions">
              <button disabled={busy} onClick={() => ask(undefined)}>
                Cancelar
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void change(confirmation, false)}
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
