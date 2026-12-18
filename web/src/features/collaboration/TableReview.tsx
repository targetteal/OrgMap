import { CsvInput } from "./TableCsv";
import { useRef, useEffect, useState } from "react";
import { X, ArrowRight, ClipboardList } from "lucide-react";
import { planPaste, type PastePlan } from "./TablePaste";
import type { CollectionData, Status } from "./CollectionData";
import "./table-review.css";

const changesPerPage = 40;

export function AppendRows({
  data,
  collections,
  status,
  text,
  change,
  review,
  close,
}: {
  data: CollectionData;
  collections?: ReadonlyMap<string, CollectionData>;
  status: Status;
  text: string;
  change: (text: string) => void;
  review: (plan: PastePlan) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, report] = useState("");
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector("textarea")?.focus();
  }, []);
  const columns = [
    "Nome",
    "Status",
    "Período",
    ...data.fields.map((f) => f.label),
  ];
  function prepare() {
    try {
      review(planPaste(data, [], "", 0, text, status, collections));
    } catch (e) {
      report(e instanceof Error ? e.message : "Confira os dados da planilha.");
    }
  }
  return (
    <dialog
      ref={ref}
      className="ct-review"
      aria-label="Colar novas linhas"
      onCancel={close}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) {
          e.preventDefault();
          prepare();
        }
      }}
    >
      <header>
        <ClipboardList size={19} />
        <strong>Colar novas linhas</strong>
        <button type="button" aria-label="Fechar" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <p>
        Copie uma ou mais colunas da planilha sem o cabeçalho. Comece pelo nome
        e siga a ordem abaixo.
      </p>
      <div className="ct-import">
        <CsvInput columns={columns} change={change} report={report} />
        <ol>
          {columns.map((label, i) => (
            <li key={i}>{label || "Sem nome"}</li>
          ))}
        </ol>
        <textarea
          aria-label="Dados da planilha"
          placeholder="Cole aqui as linhas da planilha"
          rows={6}
          value={text}
          onChange={(e) => {
            change(e.target.value);
            report("");
          }}
        />
        {error && <div role="alert">{error}</div>}
      </div>
      <footer>
        <button type="button" onClick={close}>
          Cancelar
        </button>
        <button type="button" disabled={!text.trim()} onClick={prepare}>
          Revisar
        </button>
      </footer>
    </dialog>
  );
}
export function PasteReview({
  plan,
  close,
  confirm,
  back,
}: {
  plan: PastePlan;
  close: () => void;
  confirm: () => void;
  back?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const diff = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const total = plan.preview.length;
  const pages = Math.max(1, Math.ceil(total / changesPerPage));
  const current = Math.min(page, pages - 1);
  const from = current * changesPerPage;
  const to = Math.min(from + changesPerPage, total);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => setPage(0), [plan]);
  function movePage(offset: number) {
    setPage(current + offset);
    if (diff.current) diff.current.scrollTop = 0;
  }
  return (
    <dialog
      ref={ref}
      aria-label="Revisar colagem"
      className="ct-review"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <ClipboardList size={19} />
        <strong>Revisar colagem</strong>
        <button aria-label="Fechar revisão" type="button" onClick={close}>
          <X size={17} />
        </button>
      </header>
      <p>
        {plan.preview.length === 1
          ? "1 alteração"
          : plan.preview.length + " alterações"}
        {plan.created > 0
          ? " · " +
            plan.created +
            (plan.created === 1 ? " novo item" : " novos itens")
          : ""}
      </p>
      <div className="ct-diff" ref={diff} tabIndex={0} aria-label="Alterações desta página">
        {plan.preview.slice(from, to).map((change, i) => (
          <section key={from + i}>
            {(i === 0 || plan.preview[from + i - 1].row !== change.row) && (
              <div className="ct-row-label">
                {change.isNew ? "Nova linha" : "Linha"} {change.row} · {change.destination || "Item sem nome"}
              </div>
            )}
            <div className={change.isNew ? "ct-pair" : "ct-comparison"}>
              <small>{change.label}</small>
              {!change.isNew && (
                <>
                  <span>{change.before || "Vazio"}</span>
                  <ArrowRight size={14} />
                </>
              )}
              <strong>{change.after || "Vazio"}</strong>
            </div>
          </section>
        ))}
      </div>
      {pages > 1 && (
        <nav className="ct-review-pages" aria-label="Páginas da revisão">
          <button type="button" onClick={() => movePage(-1)} disabled={current === 0}>Anterior</button>
          <span role="status">{from + 1}–{to} de {total}</span>
          <button type="button" onClick={() => movePage(1)} disabled={current + 1 === pages}>Próxima</button>
        </nav>
      )}
      <footer>
        <button type="button" onClick={back ?? close}>
          {back ? "Voltar" : "Cancelar"}
        </button>
        <button type="button" onClick={confirm}>
          Aplicar alterações
        </button>
      </footer>
    </dialog>
  );
}
