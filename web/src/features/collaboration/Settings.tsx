import { CollaborationHealth } from "./CollaborationHealth";
import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  Globe2,
  BookOpen,
  MessagesSquare,
  PanelsTopLeft,
} from "lucide-react";
import type { FeatureContext, FeatureDefinition } from "../../feature-contract";
import { ids, pluginNames, paths } from "./metadata";
import { service, type Catalog } from "./model";
import { Dialog } from "../../ui";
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
function Settings({ context: c }: { context: FeatureContext }) {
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
    <section className="om-plugins">
      <h2>Plugins de {c.bootstrap.organization.name}</h2>
      <span className="plugin-announcement" role="status">
        {status}
      </span>
      <p>
        {owner
          ? "Escolha as ferramentas disponíveis para toda a organização. Cada uma pode ser reativada sem perder o conteúdo salvo."
          : "A pessoa proprietária da organização pode ativar os plugins."}
      </p>
      {error && <p role="alert">{error}</p>}
      {enabled
        ? ids.map((id) => {
            const Icon = icons[id],
              active = enabled.includes(id);
            return (
              <div className="plugin-option" key={id} data-active={active}>
                <span className="plugin-symbol">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <div>
                  <h3>{pluginNames[id]}</h3>
                  <p id={"plugin-description-" + id}>{description[id]}</p>
                  {active && (
                    <button
                      className="plugin-open"
                      aria-label={"Abrir " + pluginNames[id]}
                      onClick={() => c.navigate(paths[id])}
                    >
                      Abrir <ArrowUpRight size={14} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label={pluginNames[id]}
                  aria-checked={active}
                  aria-describedby={"plugin-description-" + id}
                  disabled={!owner || busy}
                  onClick={() => (active ? ask(id) : void change(id, true))}
                >
                  <span aria-hidden="true">
                    <i />
                  </span>
                </button>
              </div>
            );
          })
        : !error && <p>Carregando…</p>}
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
export const feature: FeatureDefinition = {
  id: "plugins",
  module: "platform",
  matches: (path) => path === "/plugins",
  label: "Plugins",
  Component: ({ context }) => (
    <Settings
      key={context.organizationId + context.bootstrap.membership.id}
      context={context}
    />
  ),
};
