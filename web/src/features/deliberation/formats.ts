import { Compass, MessageSquare, Waves, Check, Hand, ListChecks, SlidersHorizontal, Coins, ListOrdered } from "lucide-react";
import { deliberationFormats, type DeliberationFormat } from "../../../../packages/contracts/deliberation";

export const formatGroups = [
  { title: "Consultar o grupo", formats: ["direction", "advice", "gradient"] },
  { title: "Decidir", formats: ["proposal","optIn","choice"] },
  { title: "Priorizar", formats: ["score","allocation","ranking"] },
] as const;

export const formats = {
  direction: { name: "Checagem de rumo", icon: Compass, short: "Descubra onde uma ideia precisa mudar.", read: "Leia a distribuição das posições e os motivos.", options: ["Parece bom", "Pode melhorar", "Precisa repensar"] },
  advice: { name: "Aconselhamento", icon: MessageSquare, short: "Peça conselhos antes de decidir.", read: "Leia os conselhos antes de decidir.", options: ["Aconselhar", "Sem conselho"] },
  gradient: { name: "Gradiente de concordância", icon: Waves, short: "Meça nuances de apoio e resistência.", read: "Veja em quais posições o grupo se concentra.", options: ["Endosso entusiástico", "Concordo, com pequena ressalva", "Apoio com reservas", "Abstenho", "Preciso de mais conversa", "Não gosto, mas apoio", "Discordo seriamente", "Veto"] },
  proposal: { name: "Proposta clássica", icon: Check, short: "Convide o grupo a tomar posição sobre uma proposta.", read: "Leia a distribuição das posições e os motivos.", options: ["Concordo","Abstenho","Discordo"] },
  optIn: { name: "Adesão", icon: Hand, short: "Saiba quem aceita participar de uma ação.", read: "Compare aceites e recusas.", options: ["Aceito","Recuso"] },
  choice: { name: "Múltipla escolha", icon: ListChecks, short: "Escolha uma ou mais alternativas de uma lista.", read: "Compare quantas pessoas escolheram cada opção.", options: ["Alternativa A","Alternativa B","Alternativa C"] },
  score: { name: "Nota em escala", icon: SlidersHorizontal, short: "Avalie cada alternativa na mesma escala.", read: "Compare as médias de cada opção.", options: ["Alternativa A","Alternativa B","Alternativa C"] },
  allocation: { name: "Distribuição de pontos", icon: Coins, short: "Distribua um orçamento comum entre alternativas.", read: "Veja para onde o grupo destinou mais pontos.", options: ["Alternativa A","Alternativa B","Alternativa C"] },
  ranking: { name: "Ordem de preferência", icon: ListOrdered, short: "Ordene as alternativas da preferida à última.", read: "Compare os pontos atribuídos pela ordem.", options: ["Alternativa A","Alternativa B","Alternativa C"] },
} as const;

export function isFormat(value: string | null | undefined): value is DeliberationFormat {
  return !!value && Object.hasOwn(deliberationFormats,value);
}
