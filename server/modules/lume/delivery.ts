// The model can suggest a tool. Only a validated tool result can create a review card.
export type ReviewTool = "prepararEmenda" | "prepararContribuicao";
export function requestedReview(
  question: string,
  stage?: string,
  canAmend = false,
): ReviewTool | undefined {
  const q = question
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (
    /\b(nao (quero|prepare|faca|crie|gere)|sem (preparar|criar|gerar)|como (faco|preparar)|explique)\b/.test(
      q,
    )
  )
    return;
  if (!/\b(prepare|preparar|rascunhe|gere|monte|quero|faca|crie|use)\b/.test(q))
    return;
  if (canAmend && /\bemenda\b/.test(q) && q.length > 70)
    return "prepararEmenda";
  if (
    ((stage === "OBJECT" && /\bobjecao\b/.test(q)) ||
      (stage === "REACT" && /\breacao\b/.test(q))) &&
    q.length > 65
  )
    return "prepararContribuicao";
}
// A first-person account after an explicit request belongs to its author.
// Never append plausible damage from other participants or the proposal.
export function accountText(question: string, kind: string, reason: string) {
  if (kind !== "objection" && kind !== "reaction") return reason;
  const match = question.match(
    /^[^.!?\n:]{0,130}?(objeção|reação)\s*[.:\n]\s*([\s\S]+)$/iu,
  );
  if (
    !match ||
    !match[1].toLowerCase().startsWith(kind === "objection" ? "ob" : "re")
  )
    return reason;
  const text = match[2].trim();
  return text.length >= 15 && text.length <= 2400 ? text : reason;
}
export function safeAnswer(raw: string) {
  const text = raw.replace(/\s*\{\s*\}\s*$/, "").trim();
  if (
    !text ||
    /[{}]|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-|preparar(?:Contribuicao|Previa|Emenda|Tensao)|<\/?(?:tool|function)|\b(?:preparei|gerei|criei|rascunhei|salvei|registrei|enviei|efetivei|apliquei|aprovei|agendei|abri|alterei|atualizei|montei)\b|(?:prévia|emenda|proposta|objeção|reação) (?:está |foi )?(?:pronta|preparada|gerada|criada)\b/iu.test(
      text,
    )
  )
    return;
  return text;
}
