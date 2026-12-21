import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { FeatureContext } from "../../feature-contract";
import { Notice } from "../../ui";
import { FieldHelp } from "./FieldHelp";
import "./formal.css";

export function resourcePath(context: FeatureContext, path: string) {
  return "/organizations/" + context.organizationId + path;
}
export function useResource<T>(
  context: FeatureContext,
  path: string | null,
  tick = 0,
) {
  const target = path ? resourcePath(context, path) : null;
  const [state, setState] = useState<{
    target: string | null;
    data?: T;
    error?: string;
  }>({ target: null });
  useEffect(() => {
    if (!target) return;
    const abort = new AbortController();
    void context.api<T>(target, { signal: abort.signal }).then(
      ({ data }) => {
        if (!abort.signal.aborted) setState({ target, data });
      },
      (error: Error) => {
        if (!abort.signal.aborted) setState({ target, error: error.message });
      },
    );
    return () => abort.abort();
  }, [
    target,
    tick,
    context.bootstrap.authorizationRevision,
    context.api,
    context.session.account.id,
  ]);
  return state.target === target ? state : { target };
}
export function useSave(context: FeatureContext, refresh: () => void) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function save<T = unknown>(
    path: string,
    data: unknown,
    options: { method?: string; version?: number } = {},
  ) {
    setError("");
    setBusy(true);
    try {
      const result = await context.api<T>(resourcePath(context, path), {
        method: "POST",
        body: data,
        ...options,
      });
      refresh();
      return result.data;
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Não foi possível salvar.",
      );
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { save, error, busy };
}
export function Workspace({ children }: { children: ReactNode }) {
  return <section className="formal-workspace">{children}</section>;
}
export function Block({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section className="formal-block">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function Feedback({ error, busy }: { error?: string; busy?: boolean }) {
  return (
    <>
      {error && <Notice>{error}</Notice>}
      {busy && <p role="status">Salvando…</p>}
    </>
  );
}
export function Form({
  children,
  id,
  onSubmit,
  busy,
  label,
  onChange,
}: {
  children: ReactNode;
  id?: string;
  onSubmit: (data: FormData) => void;
  busy?: boolean;
  label?: string;
  onChange?: (data: FormData) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(new FormData(event.currentTarget));
  }
  return (
    <form
      id={id}
      className="formal-form"
      onSubmit={submit}
      onChange={
        onChange
          ? (event) => onChange(new FormData(event.currentTarget))
          : undefined
      }
    >
      <fieldset disabled={busy}>
        {children}
        {label && <button className="primary">{label}</button>}
      </fieldset>
    </form>
  );
}
export function Select({
  label,
  name,
  options,
  value,
  onChange,
  required,
  initial,
  help,
}: {
  label: string;
  name?: string;
  options: [string, string][];
  value?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  initial?: string;
  help?: string;
}) {
  const control = (attrs?: { id: string; "aria-describedby": string }) => (
    <select
      {...attrs}
      name={name}
      aria-label={label}
      value={value}
      defaultValue={value === undefined ? initial : undefined}
      required={required}
      onChange={(event) => onChange?.(event.target.value)}
    >
      {options.map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  );
  if (help) return <FieldHelp label={label} help={help}>{control}</FieldHelp>;
  return (
    <label>
      {label}
      {control()}
    </label>
  );
}
export const str = (data: FormData, key: string) =>
  String(data.get(key) ?? "").trim();
export const nil = (data: FormData, key: string) => str(data, key) || null;
export type Unit = {
  id: string;
  name: string;
  levelId: string;
  parentId: string | null;
  abbreviation: string;
  staff: boolean;
};
export type Seat = {
  id: string;
  label: string;
  unitId: string;
  profileId: string | null;
  profileTitle: string | null;
  reportsTo: string | null;
  memberId: string | null;
  memberName: string | null;
  head: boolean;
};
export type OrganogramData = {
  revision: string;
  levels: { id: string; name: string; depth: number }[];
  units: Unit[];
  positions: Seat[];
  capabilities: { manage: boolean; import: boolean };
};
export type ProfileDigest = { id: string; title: string; archived: boolean };
