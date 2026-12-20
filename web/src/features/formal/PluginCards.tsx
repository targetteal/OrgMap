import { useState } from "react";
import { ArrowUpRight, Goal, Network, FileUser } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { Dialog } from "../../ui";
import { resourcePath } from "./shared";

export const formalPlugins = [
  {
    id: "organogram",
    name: "Organograma",
    path: "/organograma",
    Icon: Network,
    description:
      "Unidades, posições, linhas de reporte e histórico da estrutura formal.",
  },
  {
    id: "positions",
    name: "Cargos",
    path: "/cargos",
    Icon: FileUser,
    description:
      "Catálogo de fichas, propriedades da organização e escuta sobre o trabalho praticado.",
  },
  {
    id: "goals",
    name: "Objetivos",
    path: "/goals",
    Icon: Goal,
    description:
      "OKRs, metas tradicionais, marcos, listas de entregas e desdobramento.",
  },
] as const;
type Plugin = (typeof formalPlugins)[number];
export function FormalPluginCards({ context: c }: { context: FeatureContext }) {
  const can = c.bootstrap.membership.orgRole === "OWNER";
  const [pending, setPending] = useState<Plugin>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [override, setOverride] = useState<Partial<Record<Plugin["id"], boolean>>>(
      {},
    );
  async function toggle(plugin: Plugin, active: boolean) {
    setBusy(true);
    setError("");
    try {
      const path = resourcePath(c, "/administration/settings");
      const { data } = await c.api<{
        version: number;
        settings: { modules: Record<string, boolean> };
      }>(path);
      await c.api(path, {
        method: "PUT",
        version: data.version,
        body: {
          settings: {
            ...data.settings,
            modules: { ...data.settings.modules, [plugin.id]: active },
          },
        },
      });
      setOverride({ ...override, [plugin.id]: active });
      setPending(undefined);
      c.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Não foi possível alterar o plugin.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {formalPlugins.map((plugin) => {
        const active =
          override[plugin.id] ?? c.bootstrap.modules[plugin.id] === true;
        return (
          <div className="plugin-option" key={plugin.id} data-active={active}>
            <span className="plugin-symbol">
              <plugin.Icon size={21} aria-hidden="true" />
            </span>
            <div>
              <h3>{plugin.name}</h3>
              <p>{plugin.description}</p>
              {active && (
                <button
                  className="plugin-open"
                  onClick={() => c.navigate(plugin.path)}
                >
                  Abrir <ArrowUpRight size={14} />
                </button>
              )}
            </div>
            <button
              type="button"
              role="switch"
              aria-label={plugin.name}
              aria-checked={active}
              disabled={!can || busy}
              onClick={() =>
                active ? setPending(plugin) : void toggle(plugin, true)
              }
            >
              <span aria-hidden="true">
                <i />
              </span>
            </button>
          </div>
        );
      })}
      {pending && (
        <Dialog
          title={"Desativar " + pending.name + "?"}
          hideClose={busy}
          onClose={() => setPending(undefined)}
        >
          <p>
            Os dados serão preservados. As telas e integrações do plugin ficarão
            indisponíveis até a reativação.
          </p>
          <div className="form-actions">
            <button disabled={busy} onClick={() => setPending(undefined)}>
              Cancelar
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void toggle(pending, false)}
            >
              Desativar
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
