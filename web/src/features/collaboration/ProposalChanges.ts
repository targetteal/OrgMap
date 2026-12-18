export type Change = { kind: "same" | "remove" | "add"; text: string };

// Both lists are bounded by the page contract. Match unchanged lines in
// order, including repeated paragraphs, so insertion doesn't mark the tail.
export function proposalChanges(before: string[], after: string[]): Change[] {
  if (before.length > 120 || after.length > 120)
    throw new RangeError("Too many proposal blocks");
  const rows = Array.from(
    { length: before.length + 1 },
    () => new Uint8Array(after.length + 1),
  );
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--) {
      rows[i][j] =
        before[i] === after[j]
          ? 1 + rows[i + 1][j + 1]
          : Math.max(rows[i + 1][j], rows[i][j + 1]);
    }
  const changes: Change[] = [];
  let i = 0,
    j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      changes.push({ kind: "same", text: before[i++] });
      j++;
    } else if (
      j === after.length ||
      (i < before.length && rows[i + 1][j] >= rows[i][j + 1])
    ) {
      changes.push({ kind: "remove", text: before[i++] });
    } else changes.push({ kind: "add", text: after[j++] });
  }
  return changes;
}
