import { fromFluxer, toFluxer, type ShellMessage } from "../../../../packages/contracts/fluxer-bridge";
import { Hash, Search, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { RequestError } from "../../api";
import type { FeatureContext } from "../../feature-contract";

export type ChannelCreationChoices = {
  general: boolean;
  circles: { id: string; name: string }[];
  readers: { id: string; name: string }[];
};
type Approval = Omit<Extract<ShellMessage, { type: "orgmap:channel-create" }>, "type">;

export function FluxerChannelComposer({
  context, choices, frame, origin, guild, scopeKey, suspended = false, onClose, onConfirmed,
}: {
  context: FeatureContext;
  choices: ChannelCreationChoices;
  frame: HTMLIFrameElement;
  origin: string;
  guild: string;
  scopeKey: string;
  suspended?: boolean;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const field = useId();
  const controller = useRef<AbortController | null>(null);
  const [slug, setSlug] = useState("");
  const [circleId, setCircleId] = useState(choices.general ? "" : choices.circles[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [readerIds, setReaders] = useState<string[]>([]);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState(() => sessionStorage.getItem(scopeKey) ?? "");
  const key = useRef<{ draft: string; value: string } | undefined>(undefined);
  const selected = choices.readers.filter(({ id }) => readerIds.includes(id));
  const visible = choices.readers.filter(({ name }) =>
    name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const base = "/organizations/" + context.organizationId + "/collaboration";

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node || suspended) return;
    node.showModal();
    return () => node.close();
  }, [suspended]);
  useEffect(() => () => controller.current?.abort(), []);

  async function confirm(signal: AbortSignal, operationId: string, refused = false) {
    try {
      const result = await context.api<{ confirmed: boolean }>(base + "/fluxer-channel-recovery", {
        method: "POST", body: { operationId }, signal,
        expectedSessionCsrf: context.session.csrfToken,
      });
      if (!result.data.confirmed) {
        setIssue("A publicação ainda não foi confirmada. Você pode verificar novamente.");
        return;
      }
      sessionStorage.removeItem(scopeKey);
      onConfirmed();
    } catch (error) {
      if (signal.aborted) return;
      if (refused && error instanceof RequestError && error.code === "RESOURCE_NOT_FOUND") {
        sessionStorage.removeItem(scopeKey);
        setOperation("");
        key.current = undefined;
        setIssue("O Fluxer recusou a criação. Confira seus acessos e tente novamente.");
        return;
      }
      setIssue("Ainda não foi possível confirmar a criação. Verifique a mesma operação.");
    }
  }

  function writeNative(approval: Approval, signal: AbortSignal) {
    return new Promise<boolean>((resolve) => {
      const target = frame.contentWindow;
      let timer: number;
      const done = (refused: boolean) => {
        window.clearTimeout(timer);
        window.removeEventListener("message", receive);
        signal.removeEventListener("abort", cancel);
        resolve(refused);
      };
      const cancel = () => done(false);
      const receive = (event: MessageEvent) => {
        const data = fromFluxer(event, target, origin);
        if (data?.type === "orgmap:channel-result" && data.operationId === approval.operationId)
          done(data.refused);
      };
      if (!target || signal.aborted) return resolve(false);
      timer = window.setTimeout(cancel, 11_000);
      window.addEventListener("message", receive);
      signal.addEventListener("abort", cancel, { once: true });
      const { operationId, guildId, draft } = approval;
      toFluxer(target, { type: "orgmap:channel-create", operationId, guildId, draft }, origin);
    });
  }

  async function submit() {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setIssue("");
    setBusy(true);
    try {
      if (operation) {
        await confirm(abort.signal, operation);
        return;
      }
      const draft = { name: slug, circleId: circleId || null, readerIds };
      const serialized = JSON.stringify(draft);
      if (key.current?.draft !== serialized)
        key.current = { draft: serialized, value: crypto.randomUUID() };
      const { data: approval } = await context.api<Approval>(base + "/fluxer-channel-intents", {
        method: "POST", body: draft, key: key.current.value, signal: abort.signal,
        expectedSessionCsrf: context.session.csrfToken,
      });
      if (approval.guildId !== guild) throw Error("INVALID_GUILD");
      sessionStorage.setItem(scopeKey, approval.operationId);
      setOperation(approval.operationId);
      const refused = await writeNative(approval, abort.signal);
      if (!abort.signal.aborted) await confirm(abort.signal, approval.operationId, refused);
    } catch {
      if (!abort.signal.aborted)
        setIssue("Não foi possível aprovar o canal. Confira suas escolhas e tente novamente.");
    } finally {
      if (!abort.signal.aborted) setBusy(false);
      controller.current = null;
    }
  }

  const ready = /^[a-z0-9][a-z0-9_-]{0,99}$/.test(slug) && readerIds.length > 0 &&
    readerIds.length <= 99 && (choices.general || !!circleId);
  if (suspended) return null;
  return (
    <dialog
      ref={dialog}
      className="fluxer-channel-composer"
      aria-labelledby={title}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    >
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <header>
          <Hash size={20} aria-hidden />
          <h2 id={title}>Novo canal</h2>
          <button type="button" aria-label="Fechar" disabled={busy} onClick={onClose}><X size={18} /></button>
        </header>
        {!operation ? (
          <>
            <div className="fluxer-channel-fields">
              <label htmlFor={field}>
                Nome do canal
                <input id={field} value={slug} autoFocus maxLength={100} required
                  pattern={"[a-z0-9][a-z0-9_\\-]{0,99}"} disabled={busy}
                  placeholder="ex. planejamento"
                  onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/\s+/g, "-"))}
                />
              </label>
              <label>
                Local
                <select value={circleId} disabled={busy} onChange={(event) => setCircleId(event.target.value)}>
                  {choices.general && <option value="">Geral · sem círculo</option>}
                  {choices.circles.map((circle) => <option key={circle.id} value={circle.id}>{circle.name}</option>)}
                </select>
              </label>
            </div>
            <fieldset className="fluxer-channel-readers" disabled={busy}>
              <legend>Quem pode ler</legend>
              <label className="fluxer-channel-search">
                <Search size={16} aria-hidden />
                <input aria-label="Buscar pessoas" placeholder="Buscar pessoas" value={query}
                  onChange={(event) => setQuery(event.target.value)} />
              </label>
              <div className="fluxer-channel-options">
                {visible.map(({ id, name }) => (
                  <label key={id}>
                    <input type="checkbox" checked={readerIds.includes(id)} onChange={(event) =>
                      setReaders(event.target.checked ? [...readerIds, id] : readerIds.filter((value) => value !== id))} />
                    {name}
                  </label>
                ))}
                {!visible.length && <p>Nenhuma pessoa encontrada.</p>}
              </div>
            </fieldset>
            <aside className="fluxer-channel-audience" aria-live="polite">
              <strong>{selected.length ? "Acesso escolhido" : "Escolha pelo menos uma pessoa"}</strong>
              {!!selected.length && <p>{selected.map(({ name }) => name).join(", ")}</p>}
              <small>Vincular a um círculo não amplia o acesso. Administradores do Fluxer mantêm suas permissões.</small>
            </aside>
          </>
        ) : (
          <p role="status">{busy ? "Confirmando a criação…" : "Existe uma criação que ainda precisa ser verificada."}</p>
        )}
        {issue && <p role="alert" className="fluxer-channel-error">{issue}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>{operation ? "Fechar" : "Cancelar"}</button>
          <button type="submit" className="fluxer-channel-submit" disabled={busy || (!operation && !ready)}>
            {busy ? "Aguarde…" : operation ? "Verificar criação" : "Confirmar e criar"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
