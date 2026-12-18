// Skills exposed to people. Their implementation and authorship live on the server.
export const assistants = {
  pauta: {
    label: "Pauta",
    description: "Reúne perguntas da discussão ou da página.",
  },
  relator: {
    label: "Relator",
    description: "Organiza contribuições recentes em um registro com tópicos.",
  },
  arquivo: {
    label: "Arquivo",
    description: "Encontra páginas e quadros da organização pelo título.",
  },
} as const;
export type AssistantId = keyof typeof assistants;
