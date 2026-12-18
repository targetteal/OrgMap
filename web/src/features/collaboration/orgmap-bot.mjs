// Node.js 22+. Defina ORGMAP_BOT_TOKEN no ambiente e execute node orgmap-bot.mjs.
// Para conectar seu agente, substitua apenas a função responder.
// Use commandId para identificar reenvios. Nunca inclua a chave na resposta.
import { setTimeout as esperar } from "node:timers/promises";

async function responder({ instruction, commandId }, signal) {
  // Exemplo local. Seu agente pode usar até 6 mil caracteres na proposta.
  return "Conexão confirmada. Recebi seu pedido. " + instruction.slice(0, 300);
}

const endpoint = new URL(process.env.ORGMAP_BOT_URL || "__ORGMAP_ENDPOINT__");
if (
  endpoint.protocol !== "https:" &&
  !(
    endpoint.protocol === "http:" &&
    (["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname) ||
      endpoint.hostname.endsWith(".localhost"))
  )
)
  throw new Error("Use HTTPS ou um servidor local.");
const token = process.env.ORGMAP_BOT_TOKEN;
if (!/^ombot_[a-f0-9-]{36}\.[0-9a-f]{64}$/.test(token || ""))
  throw new Error("Confira ORGMAP_BOT_TOKEN no ambiente.");
const headers = { Authorization: "Bearer " + token, Origin: endpoint.origin };
const recent = new Map();
async function receber() {
  const response = await fetch(endpoint, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (response.status === 204) return;
  if (response.status !== 200) throw new Error("Consulta recusada");
  const { commandId, instruction } = await response.json();
  if (typeof commandId !== "string" || typeof instruction !== "string")
    throw new Error("Pedido inválido");
  const signal = AbortSignal.timeout(24000);
  const text =
    recent.get(commandId) ??
    (await responder({ instruction, commandId }, signal));
  if (typeof text !== "string" || !text.trim() || text.length > 6000)
    throw new Error("Proposta inválida");
  recent.set(commandId, text);
  if (recent.size > 50) recent.delete(recent.keys().next().value);
  const sent = await fetch(endpoint, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ commandId, text }),
    redirect: "error",
    signal,
  });
  if (sent.status !== 204) throw new Error("Proposta não confirmada");
  console.log("Proposta entregue para revisão.");
}
console.log("Buscando pedidos. Use Ctrl+C para sair.");
for (;;) {
  try {
    await receber();
    await esperar(1800);
  } catch {
    console.error(
      "Não foi possível confirmar a operação. Confira a conexão e os pedidos no OrgMap.",
    );
    await esperar(6000);
  }
}
