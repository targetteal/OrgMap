import {
  Children,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  Check,
  CircleDot,
  Info,
  KeyRound,
  Search,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import type {
  ChannelPolicyInput,
  ChannelPolicyView,
} from "../../../../packages/contracts/collaboration";
import type { FeatureContext } from "../../feature-contract";
import { service } from "./model";
import "./ChannelPolicy.css";

type PolicyDraft = ChannelPolicyInput;
type MemberOption = { id: string; name: string };
type RoleOption = {
  id: string;
  name: string;
  circleId: string;
  circleName: string;
};

type Props = {
  c: FeatureContext;
  close: () => void;
  refresh: () => Promise<void>;
};

const modeLabels = {
  members: {
    title: "Todos os membros",
    detail: "Qualquer membro ativo pode criar canais.",
  },
  owners: {
    title: "Só proprietários",
    detail: "Restrinja a criação aos proprietários da organização.",
  },
  selected: {
    title: "Pessoas e papéis escolhidos",
    detail: "Combine pessoas e papéis O2 por círculo.",
  },
} as const;

function codeOf(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
}

function messageFor(error: unknown) {
  switch (codeOf(error)) {
    case "VERSION_CONFLICT":
      return "A política mudou em outra sessão. Confira a versão atual antes de salvar.";
    case "FORBIDDEN":
    case "ACTION_DENIED":
    case "AUTHORIZATION_REQUIRED":
      return "Sua permissão de proprietário mudou. A política não foi salva.";
    case "MODULE_DISABLED":
      return "O plugin de Canais está desativado nesta organização.";
    case "DOMAIN_INVARIANT":
      return "Alguma pessoa ou papel deixou de estar disponível. Atualize a política e tente novamente.";
    case "INVALID_REQUEST":
      return "A política não pôde ser validada. Confira a seleção e tente novamente.";
    default:
      return "Não foi possível atualizar a política. Tente novamente.";
  }
}

function normalizeDraft(
  view: ChannelPolicyView,
  members: MemberOption[],
  roles: RoleOption[],
): { draft: PolicyDraft; hiddenMembers: number; hiddenRoles: number } {
  const memberIds = new Set(members.map((member) => member.id));
  const roleKeys = new Set(roles.map((role) => role.id + ":" + role.circleId));
  const validMembers = view.members.filter((id) => memberIds.has(id));
  const validRoles = view.roles.filter((role) =>
    roleKeys.has(role.roleId + ":" + role.circleId),
  );
  return {
    draft: {
      revision: view.revision,
      mode: view.mode,
      // Keep server selections that are temporarily not visible in this
      // structure snapshot. Dropping them on an unrelated save would be a
      // surprising revocation; the server remains authoritative on submit.
      members: [...view.members],
      roles: [...view.roles],
    },
    hiddenMembers: view.members.length - validMembers.length,
    hiddenRoles: view.roles.length - validRoles.length,
  };
}

export function ChannelPolicy({ c, close, refresh }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const latest = useRef(c);
  latest.current = c;
  const titleId = useId();
  const descriptionId = useId();
  const [view, setView] = useState<ChannelPolicyView>();
  const [draft, setDraft] = useState<PolicyDraft>();
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState({ members: 0, roles: 0 });

  const members = useMemo<MemberOption[]>(
    () =>
      c.members
        .filter(
          (member) =>
            member.status === "ACTIVE" &&
            member.memberType === "MEMBER" &&
            member.orgRole !== "OWNER",
        )
        .map((member) => ({
          id: member.id,
          name: member.displayName.trim() || "Membro sem nome",
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [c.members],
  );

  const roles = useMemo<RoleOption[]>(() => {
    const nodes = c.structure?.nodes ?? [];
    return nodes
      .filter((node) => node.kind === "ROLE" && !node.pathRedacted)
      .flatMap((role) => {
        const parent = nodes.find(
          (node) =>
            node.nodeId === role.parentNodeId &&
            node.kind === "CIRCLE" &&
            !node.pathRedacted,
        );
        return parent
          ? [
              {
                id: role.entityId,
                name: role.name.trim() || "Papel sem nome",
                circleId: parent.entityId,
                circleName: parent.name.trim() || "Círculo sem nome",
              },
            ]
          : [];
      })
      .sort((a, b) =>
        (a.circleName + a.name).localeCompare(b.circleName + b.name, "pt-BR"),
      );
  }, [c.structure?.nodes]);

  function apply(viewValue: ChannelPolicyView) {
    const normalized = normalizeDraft(
      viewValue,
      members,
      viewValue.rolesEnabled ? roles : [],
    );
    setView(viewValue);
    setDraft(normalized.draft);
    setHidden({
      members: normalized.hiddenMembers,
      roles: normalized.hiddenRoles,
    });
  }

  async function load(showLoading = true) {
    const token = ++request.current;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    if (showLoading) setLoading(true);
    try {
      const value = await service(latest.current).get<ChannelPolicyView>(
        "/channel-policy",
        abort.signal,
      );
      if (token !== request.current) return;
      apply(value);
      setError("");
    } catch (cause) {
      if (token !== request.current || codeOf(cause) === "ABORT_ERR") return;
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(messageFor(cause));
    } finally {
      if (token === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open && typeof element.showModal === "function") {
      element.showModal();
    }
    void load();
    requestAnimationFrame(() => searchInput.current?.focus());
    return () => {
      request.current += 1;
      controller.current?.abort();
      if (element?.open) element.close();
    };
    // The dialog is opened for one organization/membership instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function dismiss() {
    if (busy) return;
    dialog.current?.close();
    close();
  }

  function updateMode(mode: PolicyDraft["mode"]) {
    setDraft((current) =>
      current
        ? {
            ...current,
            mode,
          }
        : current,
    );
    setError("");
  }

  function toggleMember(id: string) {
    setDraft((current) => {
      if (!current || current.mode !== "selected") return current;
      return {
        ...current,
        members: current.members.includes(id)
          ? current.members.filter((item) => item !== id)
          : [...current.members, id],
      };
    });
    setError("");
  }

  function toggleRole(option: RoleOption) {
    setDraft((current) => {
      if (!current || current.mode !== "selected") return current;
      const exists = current.roles.some(
        (role) =>
          role.roleId === option.id && role.circleId === option.circleId,
      );
      return {
        ...current,
        roles: exists
          ? current.roles.filter(
              (role) =>
                role.roleId !== option.id || role.circleId !== option.circleId,
            )
          : [
              ...current.roles,
              { roleId: option.id, circleId: option.circleId },
            ],
      };
    });
    setError("");
  }

  async function save() {
    if (!draft || busy || loading) return;
    const payload: PolicyDraft =
      draft.mode === "selected"
        ? {
            ...draft,
            members: [...draft.members],
            roles: [...draft.roles],
          }
        : { ...draft, members: [], roles: [] };
    setBusy(true);
    setError("");
    try {
      await service(latest.current).post<{ revision: number }>(
        "/channel-policy",
        payload,
        crypto.randomUUID(),
      );
      await refresh();
      dismiss();
    } catch (cause) {
      if (codeOf(cause) === "VERSION_CONFLICT") {
        await load();
        setError(messageFor(cause));
      } else {
        setError(messageFor(cause));
      }
    } finally {
      setBusy(false);
    }
  }

  const normalizedSearch = search
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const matches = (value: string) =>
    !normalizedSearch ||
    value
      .toLocaleLowerCase("pt-BR")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .includes(normalizedSearch);
  const visibleMembers = members.filter((member) => matches(member.name));
  const visibleRoles = roles.filter((role) =>
    matches(role.name + " " + role.circleName),
  );
  const selectedMembers = draft?.members.length ?? 0;
  const selectedRoles = draft?.roles.length ?? 0;
  const hasUnavailable = hidden.members > 0 || hidden.roles > 0;
  const dirty =
    !!draft &&
    !!view &&
    (view.mode !== draft.mode ||
      (draft.mode === "selected" &&
        (draft.members.length !== view.members.length ||
          draft.members.some((id) => !view.members.includes(id)) ||
          draft.roles.length !== view.roles.length ||
          draft.roles.some(
            (r) =>
              !view.roles.some(
                (v) => v.roleId === r.roleId && v.circleId === r.circleId,
              ),
          ))));

  return (
    <dialog
      ref={dialog}
      className="cp-policy"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-busy={busy || loading}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="cp-surface">
        <header className="cp-header">
          <div className="cp-heading">
            <span className="cp-eyebrow">
              <KeyRound size={14} aria-hidden="true" />
              Permissões de canais
            </span>
            <h2 id={titleId}>Quem pode criar canais?</h2>
            <p id={descriptionId}>
              A leitura, as DMs e a edição não mudam. Proprietários sempre podem
              criar canais.
            </p>
          </div>
          <button
            type="button"
            className="cp-close"
            aria-label="Fechar política de canais"
            disabled={busy}
            onClick={dismiss}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <main className="cp-body">
          {error && (
            <div className="cp-alert" role="alert">
              <AlertCircle size={17} aria-hidden="true" />
              <span>{error}</span>
              <button
                type="button"
                className="cp-alert-dismiss"
                aria-label="Dispensar aviso"
                onClick={() => setError("")}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          )}

          {loading && !draft ? (
            <div className="cp-loading" aria-live="polite">
              <span className="cp-spinner" aria-hidden="true" />
              <span>Carregando política…</span>
            </div>
          ) : draft && view ? (
            <>
              <fieldset className="cp-modes" disabled={busy || loading}>
                <legend>Permissão para criar</legend>
                <div className="cp-mode-grid">
                  {(["members", "owners", "selected"] as const).map((mode) => (
                    <label
                      key={mode}
                      className={
                        "cp-mode-card" +
                        (draft.mode === mode ? " is-selected" : "")
                      }
                    >
                      <input
                        type="radio"
                        name="channel-policy-mode"
                        value={mode}
                        checked={draft.mode === mode}
                        onChange={() => updateMode(mode)}
                      />
                      <span className="cp-mode-icon" aria-hidden="true">
                        {mode === "members" ? (
                          <UserRound size={17} />
                        ) : mode === "owners" ? (
                          <ShieldCheck size={17} />
                        ) : (
                          <CircleDot size={17} />
                        )}
                      </span>
                      <span className="cp-mode-copy">
                        <strong>{modeLabels[mode].title}</strong>
                        <small>{modeLabels[mode].detail}</small>
                      </span>
                      <span className="cp-mode-check" aria-hidden="true">
                        <Check size={14} />
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {draft.mode === "selected" && (
                <section
                  className="cp-selection"
                  aria-labelledby={titleId + "-selection"}
                >
                  <div className="cp-selection-heading">
                    <div>
                      <h3 id={titleId + "-selection"}>
                        Escolha quem pode criar
                      </h3>
                      <p>
                        Um papel O2 vale somente dentro do círculo exibido ao
                        lado.
                      </p>
                    </div>
                    <span className="cp-selection-count" role="status">
                      {selectedMembers + selectedRoles} selecionado
                      {selectedMembers + selectedRoles === 1 ? "" : "s"}
                    </span>
                  </div>

                  <label className="cp-search">
                    <Search size={16} aria-hidden="true" />
                    <span className="cp-visually-hidden">
                      Pesquisar pessoas e papéis
                    </span>
                    <input
                      ref={searchInput}
                      type="text"
                      role="searchbox"
                      value={search}
                      placeholder="Pesquisar pessoas ou papéis"
                      aria-label="Pesquisar pessoas e papéis"
                      disabled={busy}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                    {search && (
                      <button
                        type="button"
                        className="cp-search-clear"
                        aria-label="Limpar pesquisa"
                        onClick={() => {
                          setSearch("");
                          searchInput.current?.focus();
                        }}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </label>

                  {hasUnavailable && (
                    <p className="cp-note cp-note-warning">
                      <Info size={15} aria-hidden="true" />
                      Há seleções indisponíveis. Confira a lista antes de
                      salvar.
                      <button
                        type="button"
                        onClick={() => {
                          setDraft({
                            ...draft,
                            members: draft.members.filter((id) =>
                              members.some((m) => m.id === id),
                            ),
                            roles: draft.roles.filter(
                              (r) =>
                                view.rolesEnabled &&
                                roles.some(
                                  (role) =>
                                    role.id === r.roleId &&
                                    role.circleId === r.circleId,
                                ),
                            ),
                          });
                          setHidden({ members: 0, roles: 0 });
                        }}
                      >
                        Remover indisponíveis
                      </button>
                    </p>
                  )}

                  <div className="cp-option-columns">
                    <OptionGroup
                      title="Pessoas"
                      icon={<UserRound size={15} aria-hidden="true" />}
                      count={visibleMembers.length}
                      empty={
                        members.length
                          ? normalizedSearch
                            ? "Nenhuma pessoa encontrada."
                            : "Nenhum membro ativo disponível."
                          : "Nenhum membro ativo disponível."
                      }
                    >
                      {visibleMembers.map((member) => {
                        const selected = draft.members.includes(member.id);
                        return (
                          <button
                            key={member.id}
                            type="button"
                            className={
                              "cp-option" + (selected ? " is-selected" : "")
                            }
                            aria-pressed={selected}
                            disabled={busy}
                            onClick={() => toggleMember(member.id)}
                          >
                            <span className="cp-check" aria-hidden="true">
                              {selected && <Check size={13} />}
                            </span>
                            <span className="cp-option-copy">
                              <strong>{member.name}</strong>
                              <small>Membro ativo</small>
                            </span>
                          </button>
                        );
                      })}
                    </OptionGroup>

                    {view.rolesEnabled ? (
                      <OptionGroup
                        title="Papéis O2"
                        icon={<CircleDot size={15} aria-hidden="true" />}
                        count={visibleRoles.length}
                        empty={
                          roles.length
                            ? normalizedSearch
                              ? "Nenhum papel encontrado."
                              : "Nenhum papel com círculo visível."
                            : "Nenhum papel com círculo visível."
                        }
                      >
                        {visibleRoles.map((role) => {
                          const selected = draft.roles.some(
                            (item) =>
                              item.roleId === role.id &&
                              item.circleId === role.circleId,
                          );
                          return (
                            <button
                              key={role.id + ":" + role.circleId}
                              type="button"
                              className={
                                "cp-option" + (selected ? " is-selected" : "")
                              }
                              aria-pressed={selected}
                              disabled={busy}
                              onClick={() => toggleRole(role)}
                            >
                              <span className="cp-check" aria-hidden="true">
                                {selected && <Check size={13} />}
                              </span>
                              <span className="cp-option-copy">
                                <strong>{role.name}</strong>
                                <small>{role.circleName}</small>
                              </span>
                            </button>
                          );
                        })}
                      </OptionGroup>
                    ) : (
                      <div className="cp-disabled-group">
                        <div className="cp-group-title">
                          <CircleDot size={15} aria-hidden="true" />
                          <strong>Papéis O2</strong>
                        </div>
                        <p>
                          Papéis por círculo não estão disponíveis nesta
                          organização.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="cp-selection-footer">
                    <span>
                      {selectedMembers} pessoa{selectedMembers === 1 ? "" : "s"}{" "}
                      · {selectedRoles}{" "}
                      {selectedRoles === 1 ? "papel" : "papéis"}
                    </span>
                    <button
                      type="button"
                      className="cp-clear"
                      disabled={busy || (!selectedMembers && !selectedRoles)}
                      onClick={() =>
                        setDraft((current) =>
                          current
                            ? { ...current, members: [], roles: [] }
                            : current,
                        )
                      }
                    >
                      Limpar seleção
                    </button>
                  </div>
                </section>
              )}

              {draft.mode !== "selected" && (
                <div className="cp-general-note">
                  <ShieldCheck size={17} aria-hidden="true" />
                  <span>
                    {draft.mode === "members"
                      ? "Membros ativos poderão iniciar novos canais, inclusive em círculos diferentes."
                      : "A criação fica reservada aos proprietários. As permissões de leitura permanecem iguais."}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="cp-loading cp-loading-error" aria-live="polite">
              <AlertCircle size={20} aria-hidden="true" />
              <span>Não foi possível carregar a política.</span>
              <button type="button" onClick={() => void load()}>
                Tentar novamente
              </button>
            </div>
          )}
        </main>

        <footer className="cp-footer">
          <span className="cp-revision">
            {dirty ? "Alterações não salvas" : ""}
          </span>
          <div className="cp-footer-actions">
            <button type="button" disabled={busy} onClick={dismiss}>
              Cancelar
            </button>
            <button
              type="button"
              className="co-primary cp-save"
              disabled={busy || loading || !draft || !dirty}
              onClick={() => void save()}
            >
              {busy ? "Salvando…" : "Salvar política"}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}

function OptionGroup({
  title,
  icon,
  count,
  empty,
  children,
}: {
  title: string;
  icon: ReactNode;
  count: number;
  empty: string;
  children: ReactNode;
}) {
  return (
    <section className="cp-option-group" aria-label={title}>
      <div className="cp-group-title">
        {icon}
        <strong>{title}</strong>
        <span>{count}</span>
      </div>
      <div className="cp-options">
        {Children.count(children) ? (
          children
        ) : (
          <p className="cp-empty-option">{empty}</p>
        )}
      </div>
    </section>
  );
}
