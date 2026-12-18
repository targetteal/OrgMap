import {
  maxWebhookHeaders,
  webhookHeaderError,
  type WebhookHeader,
} from "../../../../packages/contracts/base-webhook-headers";
import "./WebhookHeaders.css";
import { useRef, useState } from "react";
import {
  Check,
  Copy,
  Globe,
  Plus,
  Send,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import type { FeatureContext } from "../../feature-contract";
import { service } from "./model";

export type Destination = {
  id: string;
  label: string;
  maskedUrl: string | null;
  state: "active" | "revoked";
  managed: boolean;
};
type TestResult = {
  ok: boolean;
  status: number | null;
  durationMs: number;
  error: "destination_blocked" | "timeout" | "network_error" | null;
};
export const destinationPath = "/automations/destinations";

export function WebhookTest({
  c,
  destination,
}: {
  c: FeatureContext;
  destination: Destination;
}) {
  const [busy, wait] = useState(false),
    [result, set] = useState<TestResult>(),
    [failed, fail] = useState(false);
  async function test() {
    wait(true);
    set(undefined);
    fail(false);
    try {
      set(
        (
          await service(c).post<{ result: TestResult }>(destinationPath, {
            action: "test",
            destinationId: destination.id,
          })
        ).result,
      );
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="ba-test">
      <button
        type="button"
        disabled={busy}
        onClick={test}
        title="Envia um evento fictício, sem dados da página"
      >
        <Send />
        {busy ? "Testando…" : "Enviar teste"}
      </button>
      <small role="status" data-ok={result?.ok ?? (failed ? false : undefined)}>
        {failed
          ? "Não foi possível confirmar o teste."
          : result && (
              <>
                {result.ok
                  ? "Recebido"
                  : result.error === "destination_blocked"
                    ? "Endereço bloqueado"
                    : result.error === "timeout"
                      ? "Tempo esgotado"
                      : result.status
                        ? "Recusado"
                        : "Falha na conexão"}
                {result.status ? " · HTTP " + result.status : ""} ·{" "}
                {result.durationMs} ms
              </>
            )}
      </small>
    </div>
  );
}

type HookProps = {
  c: FeatureContext;
  created: (item: Destination) => void;
  done: (item?: Destination) => void;
};
export function NewWebhook({ c, created, done }: HookProps) {
  const [url, link] = useState(""),
    [label, name] = useState(""),
    [busy, wait] = useState(false),
    [error, report] = useState("");
  const [saved, save] = useState<{
      destination: Destination;
      signingSecret?: string;
    }>(),
    [copied, copy] = useState(false);
  const [headers, setHeaders] = useState<WebhookHeader[]>([]);
  function changeHeaders(next: WebhookHeader[]) {
    key.current = crypto.randomUUID();
    setHeaders(next);
    report("");
  }
  const key = useRef(crypto.randomUUID());
  async function create() {
    if (busy) return;
    try {
      const invalid = webhookHeaderError(headers);
      if (invalid) return report(invalid);
      const endpoint = new URL(url.trim());
      if (
        endpoint.protocol !== "https:" ||
        endpoint.port ||
        endpoint.username ||
        endpoint.password ||
        endpoint.hash
      )
        throw Error();
    } catch {
      return report(
        "Use uma URL HTTPS pública na porta padrão, sem usuário, senha ou fragmento.",
      );
    }
    wait(true);
    report("");
    try {
      const result = await service(c).post<{
        destination: Destination;
        signingSecret?: string;
      }>(
        destinationPath,
        { action: "create", url: url.trim(), label: label.trim(), headers },
        key.current,
      );
      save(result);
      link("");
      setHeaders([]);
      created(result.destination);
    } catch {
      report(
        "Não foi possível cadastrar. Confira se a URL é pública, segura e acessível.",
      );
    } finally {
      wait(false);
    }
  }
  if (saved)
    return (
      <div className="ba-hook">
        <strong>
          <Check /> {saved.destination.label}
        </strong>
        <small>{saved.destination.maskedUrl}</small>
        {saved.signingSecret && (
          <>
            <small>
              Copie a chave de assinatura agora. Ela só aparece uma vez.
            </small>
            <div className="ba-line">
              <input
                aria-label="Chave de assinatura"
                type="password"
                readOnly
                onFocus={(e) => e.currentTarget.select()}
                value={saved.signingSecret}
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(saved.signingSecret!);
                    copy(true);
                  } catch {
                    report("Selecione a chave e copie pelo teclado.");
                  }
                }}
              >
                {copied ? <Check /> : <Copy />}
                {copied ? "Copiada" : "Copiar"}
              </button>
            </div>
          </>
        )}
        <WebhookTest c={c} destination={saved.destination} />
        {error && <small role="alert">{error}</small>}
        <button
          type="button"
          className="ba-primary"
          onClick={() => done(saved.destination)}
        >
          Concluir
        </button>
      </div>
    );
  return (
    <div
      className="ba-hook"
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          if (label.trim() && url.trim()) void create();
        }
      }}
    >
      <div className="ba-line">
        <Webhook />
        <strong>Novo webhook</strong>
        <button
          type="button"
          aria-label="Cancelar cadastro"
          disabled={busy}
          onClick={() => done()}
        >
          <X />
        </button>
      </div>
      <label>
        Nome do destino
        <input
          autoFocus
          autoComplete="off"
          maxLength={80}
          placeholder="Ex. Avisos de publicação"
          value={label}
          disabled={busy}
          onChange={(e) => {
            name(e.target.value);
            key.current = crypto.randomUUID();
          }}
        />
      </label>
      <label>
        URL do webhook
        <input
          type="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://…"
          value={url}
          disabled={busy}
          onChange={(e) => {
            link(e.target.value);
            key.current = crypto.randomUUID();
          }}
        />
      </label>
      <details className="ba-headers">
        <summary>
          Cabeçalhos personalizados
          {headers.length ? " · " + headers.length : ""}
        </summary>
        <small>
          Para autenticação ou identificação. Os valores são criptografados e
          usados também no teste.
        </small>
        {headers.map(({ name, value }, i) => (
          <div key={i}>
            <input
              aria-label={"Cabeçalho " + (i + 1)}
              autoComplete="off"
              spellCheck={false}
              placeholder="Authorization"
              maxLength={64}
              value={name}
              disabled={busy}
              onChange={(e) =>
                changeHeaders(
                  headers.map((h, j) =>
                    j === i ? { ...h, name: e.target.value } : h,
                  ),
                )
              }
            />
            <input
              aria-label={"Valor do cabeçalho " + (i + 1)}
              type="password"
              autoComplete="new-password"
              placeholder="Valor"
              maxLength={2048}
              value={value}
              disabled={busy}
              onChange={(e) =>
                changeHeaders(
                  headers.map((h, j) =>
                    j === i ? { ...h, value: e.target.value } : h,
                  ),
                )
              }
            />
            <button
              type="button"
              disabled={busy}
              aria-label={"Excluir cabeçalho " + (i + 1)}
              onClick={() => changeHeaders(headers.filter((_, j) => j !== i))}
            >
              <X />
            </button>
          </div>
        ))}
        {headers.length < maxWebhookHeaders && (
          <button
            type="button"
            className="ba-more"
            disabled={busy}
            onClick={() => changeHeaders([...headers, { name: "", value: "" }])}
          >
            <Plus />
            Adicionar cabeçalho
          </button>
        )}
      </details>
      <small>
        O endereço ficará oculto após o cadastro. O teste envia um evento
        fictício.
      </small>
      {error && <small role="alert">{error}</small>}
      <button
        className="ba-primary"
        type="button"
        onClick={create}
        disabled={!label.trim() || !url.trim() || busy}
      >
        {busy ? "Cadastrando…" : "Cadastrar webhook"}
      </button>
    </div>
  );
}
export function WebhookSettings({
  c,
  items,
  refresh,
  add,
}: {
  c: FeatureContext;
  items: Destination[];
  refresh: () => Promise<void>;
  add: (d: Destination) => void;
}) {
  const [creating, create] = useState(false),
    [remove, ask] = useState(""),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  async function revoke(id: string) {
    wait(true);
    report("");
    try {
      await service(c).post(destinationPath, {
        action: "revoke",
        destinationId: id,
      });
      ask("");
      await refresh();
    } catch {
      report(
        "Não foi possível revogar o destino. Confira as regras vinculadas.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <p>
        Destinos compartilhados pela organização. Testes enviam apenas eventos
        fictícios.
      </p>
      {error && <small role="alert">{error}</small>}
      {creating ? (
        <NewWebhook c={c} created={add} done={() => create(false)} />
      ) : (
        <button
          type="button"
          className="ba-primary"
          onClick={() => create(true)}
        >
          <Plus />
          Novo webhook
        </button>
      )}
      {items
        .filter((d) => d.state === "active")
        .map((d) => (
          <div key={d.id} className="ba-destination">
            <div className="ba-line">
              <Globe />
              <strong>{d.label}</strong>
              {d.managed && (
                <button
                  title="Revogar destino"
                  aria-label={"Revogar " + d.label}
                  disabled={busy}
                  onClick={() => ask(d.id)}
                >
                  <Trash2 />
                </button>
              )}
            </div>
            <small>{d.maskedUrl || "Destino do servidor"}</small>
            {remove === d.id ? (
              <>
                <small>
                  As regras que usam este destino serão pausadas. Os envios
                  pendentes serão cancelados.
                </small>
                <div className="ba-line">
                  <button disabled={busy} onClick={() => ask("")}>
                    Cancelar
                  </button>
                  <button disabled={busy} onClick={() => void revoke(d.id)}>
                    Confirmar revogação
                  </button>
                </div>
              </>
            ) : (
              d.managed && <WebhookTest c={c} destination={d} />
            )}
          </div>
        ))}
    </>
  );
}
