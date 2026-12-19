import { useRef, useState } from "react";
import { parseDelimited } from "./TablePaste";
import { statuses, type CollectionData, type Row } from "./CollectionData";

function quoted(value: string) {
  return '"' + value.replaceAll('"', '""') + '"';
}

export function csvText(data: CollectionData, rows: Row[]) {
  const fields = data.fields.filter(
    (f) => !f.spec || f.spec.kind === "number" || f.spec.kind === "checkbox",
  );
  return [
    ["Nome", "Status", "Período", ...fields.map((f) => f.label)],
    ...rows.map((row) => [
      row.pageId ? "" : row.name,
      statuses.find((s) => s.id === row.status)!.label,
      row.period ?? "",
      ...fields.map((f) => row.cells[f.id] ?? ""),
    ]),
  ]
    .map((line) =>
      line
        .map((value) =>
          quoted(
            /^[\s]*[=+@-]/.test(value) && !/^-\d+(\.\d+)?$/.test(value)
              ? "'" + value
              : value,
          ),
        )
        .join(","),
    )
    .join("\r\n");
}

export function downloadCsv(data: CollectionData, rows: Row[]) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff", csvText(data, rows)], {
      type: "text/csv;charset=utf-8",
    }),
  );
  a.download = "vista.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function CsvInput({
  columns,
  change,
  report,
}: {
  columns: string[];
  change: (text: string) => void;
  report: (error: string) => void;
}) {
  const [matrix, set] = useState<string[][]>([]);
  const [map, assign] = useState<number[]>([]);
  const sequence = useRef(0);
  async function load(file?: File) {
    const version = ++sequence.current;
    set([]);
    report("");
    change("");
    if (!file) return;
    try {
      if (file.size > 512 * 1024) throw Error("Use um CSV de até 512 KB.");
      const source = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      if (version !== sequence.current) return;
      const grid = parseDelimited(source, ",");
      if (grid.length < 2)
        throw Error("Inclua cabeçalho e pelo menos uma linha.");
      set(grid);
      assign(
        columns.map((label) =>
          grid[0].findIndex(
            (x) => x.trim().toLowerCase() === label.toLowerCase(),
          ),
        ),
      );
    } catch (e) {
      if (version === sequence.current)
        report(e instanceof Error ? e.message : "CSV inválido.");
    }
  }
  return (
    <fieldset className="ct-csv">
      <legend>Importar CSV</legend>
      <small>
        UTF-8, separado por vírgulas, com cabeçalho. Revise o mapeamento antes
        de aplicar.
      </small>
      <input
        aria-label="Arquivo CSV"
        type="file"
        accept=".csv"
        onChange={(e) => void load(e.target.files?.[0])}
      />
      {matrix.length > 0 && (
        <>
          {columns.map((label, i) => (
            <label key={i}>
              {label}
              <select
                value={map[i] ?? -1}
                onChange={(e) => {
                  assign(
                    map.map((v, j) => (j === i ? Number(e.target.value) : v)),
                  );
                  change("");
                }}
              >
                <option value={-1}>Ignorar</option>
                {matrix[0].map((h, k) => (
                  <option key={k} value={k}>
                    {k + 1} · {h}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="button"
            disabled={!(map[0] >= 0)}
            onClick={() => {
              change(
                matrix
                  .slice(1)
                  .map((row) => map.map((k) => quoted(row[k] ?? "")).join("\t"))
                  .join("\n"),
              );
              report("");
            }}
          >
            Usar {matrix.length - 1} linhas
          </button>
        </>
      )}
    </fieldset>
  );
}
