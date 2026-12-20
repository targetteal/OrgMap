# Arquitetura do OrgMap

OrgMap é um monorepo TypeScript, com frontend React/Vite e um servidor Fastify/PostgreSQL organizado em módulos de domínio. A composição do servidor liga os módulos por ports e contratos; cada domínio mantém suas tabelas, regras e autorização.

```mermaid
flowchart LR
  UI[web · React/Vite] --> API[server/src · HTTP e identidade]
  API --> Composition[server/integration · composição]
  Composition --> Domains[server/modules · domínios]
  Domains --> DB[(PostgreSQL · RLS)]
  Composition --> Workers[Workers · e-mail, arquivos e deliveries]
  Shared[packages · conteúdo, contratos e i18n] --> UI
  Shared --> Domains
```

## Mapa do código

| Pasta | Dono / papel |
| --- | --- |
| `web/src/App.tsx` | Rotas, sessão e composição do shell principal. |
| `web/src/features/` | Interfaces dos módulos de domínio. |
| `web/src/account/`, `accessibility/`, `localization/`, `editor/` | Capacidades compartilhadas da interface. |
| `web/src/*Shell*`, `*Menu*`, `Structure*` | Shell, navegação e exploração da estrutura. |
| `web/public/` | Marca, fontes e assets servidos pelo app. |
| `server/src/` | Fundação HTTP, identidade, persistência e migrations. |
| `server/modules/` | Regras e serviços de domínio. |
| `server/integration/` | Adapters, ports entre módulos e launchers. |
| `server/modules/collaboration/` | Base de conhecimento, Quadros, Canais e adaptador Fluxer. |
| `server/modules/lume/` | Assistente Lume, memória e contexto (opcional). |
| `ops/fluxer/` | Emissor OIDC, proxy/QA local e adaptadores do fork Fluxer. |
| `ops/docker/` | Imagens, runtime e operador de instalações Docker/Coolify. |
| `server/ops/` | Backup, recuperação e vínculo de host/dados. |
| `server/iam-mail/` | Fila e worker de mensagens da conta. |
| `server/migrations/` | SQL versionado e checkpoints revisados. |
| `packages/content/` | Documento rico, validação, renderer e colaboração. |
| `packages/contracts/` | Contratos compartilhados. |
| `packages/i18n/` | Localização e mensagens compartilhadas. |

## Domínios

| Servidor | Interface | Responsabilidade |
| --- | --- | --- |
| `structure` | Exploração + `structure-advanced` | Círculos, papéis, definições, vínculos e estrutura. |
| `governance` | `governance` | Tensões, propostas, restrições, rodadas e decisões. |
| `o2` | `o2` + painel de reuniões | Pacote O2, papéis essenciais e processo. |
| `work` | `work` | Projetos, tarefas, vistas, recursos e participação. |
| `meetings` | `meetings` | Agendamento, pauta, condução e atas. |
| `administration` | `administration` | Organização, configuração, aparência e publicação. |
| `platform` | `platform` | Pesquisa, arquivos, notificações e jobs transversais. |
| `goals` | `goals` | Objetivos, indicadores e progresso. |
| `interoperability` | `interoperability` | Federação, APIs e integrações. |
| `collaboration` | `collaboration` | Plugins `chat` (Canais), `pages` (Base) e `boards` (Quadros/Freero), com Webhooks da Base e ponte Fluxer opcional. |
| `deliberation` | `deliberation` | Formatos, eleitorado por unidade, rodadas, resultados e notificações de prazo. |
| `lume` | `lume` | Assistente opcional com provedor OpenAI-compatible; sem chave, fica desregistrado. |

## Colaboração e integrações

Os três plugins de colaboração são ativados por organização (`chat`, `pages`,
`boards`) e compartilham o módulo `collaboration`. A Base guarda páginas,
coleções, automações e webhooks assinados cuja chave fica em
`ORGMAP_DATA_DIR/base-webhooks.key`. Os Quadros usam o editor Freero embutido
no bundle web e persistem documentos Yjs no PostgreSQL, sem serviço externo.
Os Canais podem usar a interface clássica ou um iframe Fluxer servido por uma
origem separada; o OrgMap continua sendo a autoridade de catálogo e autorização.
O Fluxer é opcional, distribuído em imagem própria, e se conecta por SSO OIDC
através do emissor em `ops/fluxer/`. Deliberações tem ativação própria e usa
ports de Estrutura e Canais para definir o eleitorado e resolver a mensagem de origem.
O dispatcher da Plataforma executa os trabalhos de prazo e encaminha as notificações.
O Lume é opcional e só é montado quando há
`ORGMAP_LUME_API_KEY`. Veja [plugins.md](plugins.md).

## Limites a preservar

- **Organização e identidade:** sessão e contexto de organização precisam ser revalidados. RLS/ACL do servidor são a autoridade; visibilidade na UI não concede permissão.
- **Dados de domínio:** acesse outro módulo pelo port/adapter da composição. Evite SQL cruzado ou duplicar suas regras no frontend.
- **Migrations:** acrescente arquivos novos; não reescreva SQL já aplicado nem os checksums revisados para contornar um upgrade.
- **Conteúdo rico:** use `packages/content` e os componentes de `web/src/editor`; não trate HTML arbitrário como documento válido.
- **Visual:** use os tokens de [Maré](../DESIGN.md) e o tema da organização. Evite cores fixas ou novos estilos paralelos de botão, modal e navegação.
- **Colaboração:** plugins são independentes e a autorização é decidida no servidor; uma rota de Canais/Fluxer ou Quadro não pode ampliar acesso por si só. O License do Freero e os avisos embutidos não podem ser removidos do bundle.
- **Estado local:** `.orgmap/`, dependências, builds, credenciais e dados de execução são ignorados pelo Git.

## Encontrar o lugar certo para uma alteração

Parta da rota em `App.tsx` e do módulo em `web/src/features`. Siga seu cliente HTTP até o plugin do módulo em `server/modules`, depois serviço/port e migrations. Contratos de cada módulo ficam próximos do código. Consulte o [guia de testes](testing.md).
