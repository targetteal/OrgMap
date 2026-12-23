import {
  statusChoices,
  statusValue,
  type CollectionData,
  type Row,
} from "./CollectionData";

export function quoted(value: string) {
  return '"' + value.replaceAll('"', '""') + '"';
}

export function csvText(data: CollectionData, rows: Row[]) {
  const statuses = statusChoices(data.statusOptions);
  const fields = data.fields.filter(
    (f) => !f.spec || f.spec.kind === "number" || f.spec.kind === "checkbox",
  );
  return [
    ["Nome", "Status", "Período", ...fields.map((f) => f.label)],
    ...rows.map((row) => [
      row.pageId ? "" : row.name,
      statuses.find((s) => s.id === statusValue(row, data.statusOptions))!
        .label,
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
