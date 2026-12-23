export const statuses = [
  { id: "todo", label: "A fazer" },
  { id: "doing", label: "Em andamento" },
  { id: "done", label: "Concluído" },
] as const;

export type Status = (typeof statuses)[number]["id"];
export type StatusOption = { id: string; label: string; phase: Status; color?: string; rank?: number };
export const maxStatusOptions = 30;

export function isStatus(value: unknown): value is Status {
  return statuses.some(status => status.id === value);
}

export function validStatusLabel(value: unknown): value is string {
  return typeof value === "string" && value === value.trim() && value.length > 0 &&
    value.length <= 40 && !/[\u0000-\u001f\u007f]/.test(value);
}

export function statusChoices(options: readonly StatusOption[] = []): StatusOption[] {
  return statuses.flatMap(status => [
    { ...status, phase: status.id },
    ...options.filter(option => option.phase === status.id),
  ]);
}

export function statusValue(row: { status: Status; stage?: string }, options: readonly StatusOption[] = []) {
  return options.find(option => option.id === row.stage && option.phase === row.status)?.id ?? row.status;
}
