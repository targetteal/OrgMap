import { Bot, LockKeyhole, UsersRound, Unplug } from "lucide-react";
import type { AgentProfile } from "../../../../packages/contracts/agent-jobs";
import type { FeatureContext } from "../../feature-contract";
export type AccessChange = {
  bot: AgentProfile;
  action: "revoke" | "share" | "unshare";
};
export function BotAccess({
  agents,
  channel,
  members,
  change,
  ask,
  busy,
  confirm,
}: {
  agents: AgentProfile[];
  channel?: string;
  members: FeatureContext["members"];
  change?: AccessChange;
  ask: (change?: AccessChange) => void;
  busy: boolean;
  confirm: () => void;
}) {
  const visible = agents.filter((a) => a.installationId || a.channelGrant);
  if (!visible.length) return null;
  return (
    <div className="co-bot-list">
      <h3>{channel ? "Quem pode usar cada bot" : "Meus bots nesta página"}</h3>
      {visible.map((bot) => {
        const grant = bot.channelGrant;
        const own = !!bot.installationId;
        const owner =
          grant && members.find((m) => m.id === grant.sharedBy)?.displayName;
        const action = change?.bot.id === bot.id ? change.action : undefined;
        return (
          <div className="co-access" key={bot.id}>
            <div className="co-bot-row">
              <Bot size={17} />
              <strong>{bot.label}</strong>
              <small>
                {grant ? <UsersRound size={13} /> : <LockKeyhole size={13} />}
                {grant ? "No canal" : "Só você"}
              </small>
            </div>
            {!own && (
              <p>
                Compartilhado por {owner ?? "um membro do canal"}. O responsável
                pela conexão pode ler os pedidos enviados ao bot.
              </p>
            )}
            {!change && (
              <div className="co-access-actions">
                {channel && own && !grant && (
                  <button
                    disabled={busy}
                    onClick={() => ask({ bot, action: "share" })}
                  >
                    <UsersRound size={15} />
                    Compartilhar no canal
                  </button>
                )}
                {grant?.canWithdraw && (
                  <button
                    disabled={busy}
                    onClick={() => ask({ bot, action: "unshare" })}
                  >
                    <LockKeyhole size={15} />
                    Retirar do canal
                  </button>
                )}
                {own && (
                  <button
                    disabled={busy}
                    onClick={() => ask({ bot, action: "revoke" })}
                  >
                    <Unplug size={14} />
                    Desconectar
                  </button>
                )}
              </div>
            )}
            {action && (
              <div className="co-access-confirm">
                <p>
                  {action === "share" ? (
                    <>
                      Qualquer pessoa com acesso a <b>{channel}</b> poderá
                      enviar pedidos a {bot.label}. O bot receberá o texto de
                      cada pedido. O histórico do canal e a chave continuam
                      privados.
                    </>
                  ) : action === "unshare" ? (
                    "O bot voltará a ser pessoal. Os pedidos e propostas dos demais participantes perderão a validade. Mensagens publicadas permanecem."
                  ) : (
                    "A chave perde a validade para todos e as propostas pendentes ficam indisponíveis. As mensagens já publicadas permanecem."
                  )}
                </p>
                <footer>
                  <button autoFocus disabled={busy} onClick={() => ask()}>
                    Cancelar
                  </button>
                  <button
                    disabled={busy}
                    className="co-primary"
                    onClick={confirm}
                  >
                    {action === "share"
                      ? "Confirmar compartilhamento"
                      : action === "unshare"
                        ? "Confirmar retirada"
                        : "Revogar chave"}
                  </button>
                </footer>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
