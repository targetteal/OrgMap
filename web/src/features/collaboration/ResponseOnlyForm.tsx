import { useEffect, useRef, useState, type FormEvent } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { CollectionData } from "./CollectionData";
import { service } from "./model";

type Field = { id: string; label: string; kind: "text" | "number" | "checkbox"; required: boolean };
type FormShape = { fields: Field[] };
type Grant = { id: string; collectionId: string; recipient: string };
type Scope = { context: FeatureContext; roomId: string };

export function ResponseOnlyForm({ context, roomId, grantId }: Scope & { grantId: string }) {
  const api = service(context);
  const path = "/forms/" + roomId + "/" + grantId;
  const scope = [context.organizationId, context.bootstrap.membership.id, context.bootstrap.authorizationRevision, path].join("/");
  const [form, set] = useState<{ scope: string; data?: FormShape }>();
  const [busy, wait] = useState(false);
  const pending = useRef<{ payload: string; key: string } | undefined>(undefined);
  const sending = useRef(false);
  const [saved, done] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    const request = new AbortController();
    void service(context).get<FormShape>(path, request.signal)
      .then(data => { if (!request.signal.aborted) set({ scope, data }); })
      .catch(() => { if (!request.signal.aborted) set({ scope }); });
    return () => request.abort();
  }, [context.api, scope, path]);
  const data = form?.scope === scope ? form.data : undefined;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || sending.current) return;
    const values = new FormData(event.currentTarget);
    const cells = Object.fromEntries(data.fields.flatMap(field => {
      const value = String(values.get(field.id) ?? "");
      return value ? [[field.id, value]] : [];
    }));
    const body = { name: values.get("name"), cells };
    const payload = JSON.stringify([scope, body]);
    if (pending.current?.payload !== payload)
      pending.current = { payload, key: crypto.randomUUID() };
    sending.current = true;
    wait(true);
    report("");
    try {
      await api.post(path, body, pending.current.key);
      done(true);
    } catch {
      report("Não foi possível enviar. Confira os campos e sua permissão de resposta.");
    } finally {
      sending.current = false;
      wait(false);
    }
  }
  return <section className="collab-collection-form" aria-label="Formulário de resposta">
    <h1>Enviar resposta</h1>
    {form?.scope !== scope ? <p role="status">Carregando formulário…</p> :
      !data ? <p role="alert">Formulário indisponível.</p> :
      saved ? <p role="status">Resposta enviada.</p> :
      <form onSubmit={submit}>
        <label>Título da resposta<input name="name" required maxLength={100} /></label>
        {data.fields.map(field => <label key={field.id}>
          {field.label || "Campo"}
          {field.kind === "checkbox" ? <select name={field.id} required={field.required} defaultValue="">
            <option value="">Selecione</option><option value="true">Sim</option><option value="false">Não</option>
          </select> : <input name={field.id} type={field.kind} step={field.kind === "number" ? "any" : undefined}
            required={field.required} maxLength={100} />}
        </label>)}
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>Enviar resposta</button>
      </form>}
  </section>;
}

export function ResponseGrants({ context, roomId, collectionId, data }: Scope & {collectionId: string; data: CollectionData}) {
  const path = "/rooms/" + roomId + "/response-grants";
  const [open, show] = useState(false);
  const [grants, update] = useState<Grant[]>([]);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const members = context.members.filter(member => member.status === "ACTIVE");
  const fields = data.fields.filter(field => !field.spec || ["number", "checkbox"].includes(field.spec.kind));
  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void service(context).get<{ grants: Grant[] }>(path, request.signal).then(result => {
      if (!request.signal.aborted) update(result.grants);
    }).catch(() => { if (!request.signal.aborted) report("Concessões indisponíveis."); });
    return () => request.abort();
  }, [open, path, context.api]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const recipient = String(values.get("recipient") ?? "");
    wait(true);
    report("");
    try {
      const result = await service(context).post(path, {
        collectionId, recipient,
        fields: fields.flatMap(field => {
          const setting = values.get(field.id);
          return setting === "optional" || setting === "required" ? [{ id: field.id, required: setting === "required" }] : [];
        }),
      });
      update(items => [...items, { id: result.id, collectionId, recipient }]);
    } catch {
      report("Não foi possível conceder o acesso.");
    } finally { wait(false); }
  }
  async function revoke(id: string) {
    wait(true);
    report("");
    try {
      await service(context).post(path + "/" + id + "/revoke", {});
      update(items => items.filter(item => item.id !== id));
    } catch { report("Não foi possível revogar o acesso."); }
    finally { wait(false); }
  }
  return <div className="collab-collection-form">
    <button type="button" aria-expanded={open} onClick={() => show(value => !value)}>Permitir apenas resposta</button>
    {open && <>
      <p>O link dá acesso aos campos escolhidos. Permissões que a pessoa já tem continuam válidas.</p>
      <form onSubmit={save}>
        <label>Pessoa convidada
          <select name="recipient" required defaultValue="">
            <option value="">Selecione</option>
            {members.map(member => <option key={member.id} value={member.id}>{member.displayName}</option>)}
          </select>
        </label>
        {fields.map(field => <label key={field.id}>{field.label || "Propriedade"}
          <select name={field.id} defaultValue="">
            <option value="">Oculto</option><option value="optional">Opcional</option><option value="required">Obrigatório</option>
          </select>
        </label>)}
        <button type="submit" disabled={busy}>Conceder acesso ao formulário</button>
      </form>
      {grants.filter(grant => grant.collectionId === collectionId).map(grant =>
        <p key={grant.id}>
          <a href={"/knowledge/form/" + roomId + "/" + grant.id} target="_blank" rel="noreferrer">
            Link do formulário · {members.find(member => member.id === grant.recipient)?.displayName ?? "Pessoa convidada"}
          </a>
          {" "}<button type="button" disabled={busy} onClick={() => void revoke(grant.id)}>Revogar</button>
        </p>)}
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}
