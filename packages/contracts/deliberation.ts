/** Stable product formats and the voting mechanics used to interpret their ballots. */
export const deliberationFormats = {
  direction: "POSITION",
  advice: "POSITION",
  gradient: "POSITION",
  proposal: "POSITION",
  optIn: "POSITION",
  choice: "CHOOSE",
  score: "SCORE",
  allocation: "ALLOCATE",
  ranking: "RANK",
} as const;
export type DeliberationFormat = keyof typeof deliberationFormats;
