import { BotAccess, type AccessChange } from "./BotAccess";
import type { FeatureContext } from "../../feature-contract";
import { useRef, useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck } from "lucide-react";
import type { AgentProfile } from "../../../../packages/contracts/agent-jobs";
import type { service } from "./model";
import "./personal-bots.css";

async function downloadExample() {
  const { default: example } = await import("./orgmap-bot.mjs?raw");
  const source = example.replace(
    "__ORGMAP_ENDPOINT__",
    window.location.origin + "/api/v1/bots/requests",
  );
  const url = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "orgmap-bot.mjs";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
export function PersonalBots({
  manageOnly = false,
  agents,
  channel,
  members,
  api,
  path,
  busy,
  working,
  done,
}: {
  manageOnly?: boolean;
  agents: AgentProfile[];
  channel?: string;
  members: FeatureContext["members"];
  api: ReturnType<typeof service>;
  path: string;
  busy: boolean;
  working: (busy: boolean) => void;
  done: (id?: string) => void;
}) {
  const [name, rename] = useState("");
  const [issued, issue] = useState<{ token: string; id: string }>();
  const [error, report] = useState("");
  const [copied, mark] = useState(false);
  const [change, ask] = useState<AccessChange>();
  const [reveal, show] = useState(false);
  const retry = useRef<
    { label: string; secret: string; key: string } | undefined
  >(undefined);
  const mine = agents.filter((a) => a.installationId);
  async function create() {
    const label = name.trim();
    if (!label || busy) return;
    working(true);
    report("");
    try {
      if (retry.current?.label !== label)
        retry.current = {
          label,
          secret: hex(crypto.getRandomValues(new Uint8Array(32))),
          key: crypto.randomUUID(),
        };
      const { secret, key } = retry.current;
      const secretHash = hex(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(secret),
          ),
        ),
      );
      const { id } = await api.post(path + "/bots", { label, secretHash }, key);
      retry.current = undefined;
      issue({ token: "ombot_" + id + "." + secret, id });
    } catch (e) {
      report(
        (e as { code?: string }).code === "STATE_CONFLICT"
          ? "Escolha outro nome ou desconecte um dos seus bots."
          : "Não foi possível confirmar a criação. Tente novamente.",
      );
    } finally {
      working(false);
    }
  }
  const [verify, requireVerification] = useState(false);
  async function confirm() {
    if (!change || busy) return;
    const { bot, action } = change;
    const id = bot.installationId ?? bot.id.slice(4);
    working(true);
    report("");
    try {
      await api.post(
        path + "/bots/" + id + "/" + action,
        action === "unshare" ? { grantId: bot.channelGrant?.id } : {},
      );
      done(action === "share" ? bot.id : undefined);
    } catch (e) {
      if (manageOnly) {
        requireVerification(true);
        report(
          (e as { code?: string }).code === "FORBIDDEN"
            ? "Acesso recusado. Confira as permissões do canal."
            : (e as { code?: string }).code === "STATE_CONFLICT"
              ? "Já existe um bot com esse nome no canal."
              : "Alteração sem confirmação. Consulte os acessos antes de tentar outra vez.",
        );
        return;
      }
      report(
        (e as { code?: string }).code === "STATE_CONFLICT"
          ? "Já existe um bot com esse nome no canal."
          : "Não foi possível confirmar a alteração. Reabra o painel para conferir o acesso.",
      );
    } finally {
      working(false);
    }
  }
  if (issued)
    return (
      <div className="co-personal-bots">
        <div className="co-bot-head">
          <KeyRound size={19} />
          <div>
            <h3>Chave de {name.trim()}</h3>
            <p>
              Copie agora. Ao sair, você não poderá consultar esta chave
              novamente.
            </p>
          </div>
        </div>
        <div className="co-bot-key">
          <code>{reveal ? issued.token : "ombot_••••••••••••••••••"}</code>
          <button onClick={() => show(!reveal)}>
            {reveal ? "Ocultar" : "Mostrar"}
          </button>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(issued.token);
                mark(true);
                report("");
              } catch {
                show(true);
                report("Selecione a chave e copie manualmente.");
              }
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? "Copiada" : "Copiar"}
          </button>
        </div>
        <p>
          Defina <code>ORGMAP_BOT_TOKEN</code> no ambiente do seu agente. O
          exemplo para Node.js 22 já inclui o endereço deste OrgMap e não contém
          a chave.
        </p>
        <button
          type="button"
          className="co-bot-download"
          onClick={() =>
            void downloadExample().catch(() =>
              report("Não foi possível baixar o exemplo. Tente novamente."),
            )
          }
        >
          Baixar exemplo de conexão · .mjs
        </button>
        <details>
          <summary>Usar outro ambiente</summary>
          <code className="co-bot-url">
            {window.location.origin}/api/v1/bots/requests
          </code>
          <p>
            Use a chave como Bearer. Busque com GET e devolva{" "}
            <code>{"{commandId, text}"}</code> com POST em JSON, usando Origin
            igual a {window.location.origin}. O pedido expira em 30 segundos.
          </p>
          {channel && (
            <>
              <code className="co-bot-url">
                {window.location.origin}/api/v1/bots/fluxer-messages
              </code>
              <p>
                Para publicar uma mensagem diretamente em {channel}, envie POST
                em JSON com <code>{"{content}"}</code> e{" "}
                <code>Authorization: Bearer &lt;chave&gt;</code>.
              </p>
            </>
          )}
        </details>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button
            className="co-primary"
            onClick={() => done("bot_" + issued.id)}
          >
            {manageOnly ? "Ver acessos" : "Ir para pedidos"}
          </button>
        </footer>
      </div>
    );
  return (
    <div className="co-personal-bots">
      {(!manageOnly || !change) && (
        <div className="co-bot-head">
          <ShieldCheck size={20} />
          <div>
            <h3>Novos bots começam privados</h3>
            <p>
              {manageOnly
                ? "O bot recebe apenas pedidos enviados a ele. Compartilhar em " +
                  channel +
                  " permite que outras pessoas façam pedidos, sem liberar o histórico."
                : channel
                  ? "Escolha se quer compartilhar com o canal. Cada pessoa revisa as próprias respostas."
                  : "Só você pode enviar pedidos aos seus bots nesta página."}
            </p>
          </div>
        </div>
      )}
      {!change && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // React portals still bubble submit events to the page assistant.
            e.stopPropagation();
            void create();
          }}
        >
          <label>
            Nome do bot
            <input
              autoFocus
              value={name}
              placeholder="Ex. Curadoria"
              disabled={busy}
              maxLength={64}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <button
            className="co-primary"
            disabled={busy || !name.trim() || mine.length >= 12}
          >
            <KeyRound size={15} />
            Gerar chave
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {verify ? (
        <button
          autoFocus
          type="button"
          className="co-primary"
          onClick={() => done()}
        >
          Conferir acessos
        </button>
      ) : (
        <BotAccess
          agents={agents}
          channel={channel}
          members={members}
          change={change}
          ask={(v) => {
            report("");
            ask(v);
          }}
          busy={busy}
          confirm={() => void confirm()}
        />
      )}
    </div>
  );
}
