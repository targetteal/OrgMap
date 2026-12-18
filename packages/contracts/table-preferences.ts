export const calculations = {
  count: "Preenchidos",
  empty: "Vazios",
  unique: "Únicos",
  sum: "Soma",
  mean: "Média",
  min: "Mínimo",
  max: "Máximo",
};
export type Calculation = keyof typeof calculations;
export type TableSettings = {
  widths: Record<string, number>;
  calculations: Record<string, Calculation>;
};
export type TablePreferences = TableSettings & { version: number };
export type TableChange = { column: string } & (
  | { kind: "width"; value: number | null }
  | { kind: "calculation"; value: Calculation | null }
);
export const emptyPreferences = (): TablePreferences => ({
  widths: {},
  calculations: {},
  version: 0,
});
export const maxWidth = 680;
export function minimumWidth(column: string) {
  switch (column) {
    case "name":
      return 204;
    case "status":
      return 137;
    case "period":
      return 172;
    default:
      return 124;
  }
}
export function validCalculation(
  value: unknown,
  kind?: string,
): value is Calculation {
  return (
    typeof value === "string" &&
    Object.hasOwn(calculations, value) &&
    !["formula", "duration"].includes(kind ?? "") &&
    (kind === "number" || ["count", "empty", "unique"].includes(value))
  );
}
export function changedSettings(
  current: TableSettings,
  change: TableChange,
): TableSettings {
  const widths = { ...current.widths },
    totals = { ...current.calculations };
  if (change.kind === "width") {
    if (change.value === null) delete widths[change.column];
    else widths[change.column] = change.value;
  } else if (change.value === null) delete totals[change.column];
  else totals[change.column] = change.value;
  return { widths, calculations: totals };
}
