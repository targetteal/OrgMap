import { useEffect, useRef, useState } from "react";
import { Activity, CheckCircle2, CircleAlert, Minus } from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { service, type Catalog } from "./model";
import { matchesChannelSession } from "./FluxerSession";
import { checkReadiness, clientOrigin } from "./FluxerReadiness";

type Check = { name: string; message: string; ok?: boolean };
type Settings = Pick<Catalog, "enabled" | "fluxerOrigin">;

// Deliberately avoid the full chat catalog. Opening settings must never
// provision a remote user, create channels, or start a Fluxer session.
export async function inspectCollaboration(c: FeatureContext, signal: AbortSignal) {
  const api = service(c);
  const checks: Check[] = [];
  const add = (name: string, message: string, ok?: boolean) => checks.push({ name, message, ok });
  try {
    if (!await matchesChannelSession(c, signal)) {
      add("Sessão", "A conta ou organização mudou. Recarregue a página.", false);
      return checks;
    }
    add("Sessão", "Conta e organização confirmadas", true);
  } catch {
    add("Sessão", "Não foi possível verificar sua conta. Confira a conexão.", false);
    return checks;
  }
  try {
    const { enabled, fluxerOrigin } = await api.get<Settings>("/plugins?diagnostics=1", signal);
    add("Permissões", "Acesso de proprietário confirmado", true);
    const start = performance.now();
    await Promise.all([
      api.get<Catalog>("?scope=resources", signal).then(
        () => add("Catálogo", "Leitura disponível em " + Math.round(performance.now() - start) + " ms", true),
        () => add("Catálogo", "Não foi possível ler os espaços.", false),
      ),
      enabled.includes("pages")
        ? api.get<{ available: boolean }>("/library-layout/all", signal).then(
            ({ available }) => add("Biblioteca", available ? "Organização da biblioteca acessível" : "Sincronização indisponível para esta conta", available),
            () => add("Biblioteca", "Falha ao consultar a biblioteca.", false),
          )
        : add("Biblioteca", "Base desativada"),
      (async () => {
        if (!enabled.includes("chat")) return add("Canais", "Desativados");
        const origin = clientOrigin(fluxerOrigin);
        if (!origin) return add("Canais", "Confira o endereço do Fluxer na instalação.", false);
        const status = await checkReadiness(origin, signal);
        if (status === "ready") return add("Canais", "Serviço e configuração de login disponíveis", true);
        add("Canais", status === "unconfigured" ? "Revise a configuração de login pelo OrgMap." : "O serviço não respondeu. Verifique o proxy e a rede.", false);
      })(),
    ]);
  } catch {
    add("Permissões", "Não foi possível confirmar o acesso às configurações.", false);
  }
  const order = ["Sessão", "Permissões", "Catálogo", "Biblioteca", "Canais"];
  return checks.sort((a,b) => order.indexOf(a.name) - order.indexOf(b.name));
}

export function CollaborationHealth({ context }: { context: FeatureContext }) {
  const current = useRef<AbortController | undefined>(undefined);
  const [checks, show] = useState<Check[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => {
    current.current?.abort();
    current.current = undefined;
  }, []);
  async function run() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 8000);
    setBusy(true);
    show([]);
    try {
      const result = await inspectCollaboration(context, controller.signal);
      if (current.current === controller) show(result);
    } finally {
      window.clearTimeout(timer);
      if (current.current === controller) {
        current.current = undefined;
        setBusy(false);
      }
    }
  }
  return <section className="plugin-health" aria-label="Diagnóstico da colaboração">
    <h3><Activity size={17}/> Diagnóstico da colaboração</h3>
    <p>Verifique o acesso e os serviços desta organização sem alterar configurações ou abrir conversas.</p>
    <button className="plugin-open" disabled={busy} onClick={() => void run()}>
      {busy ? "Verificando…" : checks.length ? "Verificar novamente" : "Verificar serviços"}
    </button>
    <div role="status">
      {checks.map(({ name, message, ok }) => {
        const Icon = ok === undefined ? Minus : ok ? CheckCircle2 : CircleAlert;
        return <div key={name} data-failed={ok === false}>
          <Icon aria-hidden="true" size={16}/><strong>{name}</strong><span>{message}</span>
        </div>;
      })}
    </div>
  </section>;
}
