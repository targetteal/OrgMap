# Plano de implementação — Deliberações (do protótipo ao app)

Status: planejamento (19/12/2026). Base de partida: branch `wip/deliberacao-historico` (`3ca11822`, plugin A1+A2+A3 já implementado) e protótipo aprovado em `prototipo-orgmap/`. Regra: **não portar o protótipo como código de produção**; portar a base A1–A3 para a linha atual e reconstruir a UI sobre ela.

## 1. O que já existe

- **Backend**: `server/modules/deliberation/domain.ts` (métricas POSITION, CHOOSE, SCORE, ALLOCATE, RANK), `index.ts` (list/create/detail/patch/archive/open/close/ballot/outcome/settings), `ports.ts` (adapter de registry: lookup/authorize/search) e `server/migrations/999_z_deliberation_core.sql` com RLS e snapshot de elegíveis (`deliberation_round_voters`).
- **Notificações**: eventos `DeliberationOpened` e `DeliberationOutcomePublished` já no catálogo, apresentação em `server/modules/platform/notification-presentation.ts` (destino `/deliberations/:id`) e adapter web.
- **UI atual**: `web/src/features/deliberation/index.tsx` (1.069 linhas) com lista/form/dropdown/detalhe simples; não é o desenho aprovado. `messages.ts` tem 77 chaves em 8 locales.
- **Plataforma reutilizável**: pipeline de notificações/e-mail (`platform/notification-mail.ts`, worker/outbox), `CommentsThread` + `server/modules/platform/comments.ts`, bridge de leitura do Fluxer (`fluxer-events.ts` / `fluxer-source`), `returnTo` de login e `platform/scheduling.ts` com `platform_worker_scopes`.
- **Protótipo**: `prototipo-orgmap/` com 9 formatos, catálogo, composer, prévia, voto, encerramento, prazo vencido, notificações (sino/e-mail), link compartilhado, observador e conferência de elegíveis.

## 2. Lacunas reais entre o protótipo e o app

1. **UI aprovada não existe no app**: o catálogo de 9 formatos, prévia interativa, composer visual, observador e estados de encerramento estão só no protótipo estático.
2. **Formato não é persistido**: o backend conhece 5 métodos; “Checagem de rumo”, “Proposta clássica”, etc. são presets. É preciso guardar a identidade visual do formato (ou derivar de forma explícita) para reabrir a deliberação com o nome/ícone certos.
3. **Elegibilidade não aparece no DTO**: `detail()` devolve `myBallot`, `voterCount`, `canManage`, `result`, mas não `isEligible`, contagem/lista de elegíveis, nome de quem criou nem processo de “ver quem vai poder votar” antes de abrir.
4. **Deep link de notificação está bloqueado no cliente**: o servidor gera `/deliberations/:id?organizationId=…`, mas a allowlist de `web/src/features/platform/notification-presentation.ts` (`safeNotificationDestination`) só aceita `channels|boards|...`; falta `deliberations`. As preferências web (`web/src/features/platform/index.tsx`) também não listam o módulo `deliberation`.
5. **Prazo vencido**: o backend calcula `expired`/`effectiveClosed` na leitura e o endpoint `close` persiste, mas não existe worker/agendamento que consolide no vencimento nem notifique autor/Owner (J33). `platform_worker_scopes`/dispatcher existem para isso.
6. **Fluxer/Canais**: Canais é o Fluxer embutido em iframe. O OrgMap **lê** mensagens via bridge (`fluxer-source`), mas **não publica** mensagens/cards (comentário explícito em `FluxerBots.tsx`: “Publishing to Fluxer is a separate capability”). Card na conversa + painel lateral dentro do Fluxer **não é só frontend**; depende de decidir bot/webhook/API do Fluxer ou cair para link compartilhado.
7. **P1 sem lastro**: comentários (J32), prorrogar prazo (J36), minha fila (J35), busca/filtros (J41), lembrete automático (J34), cancelar/descartar e autoria (J38/J39) não têm rota/coluna/worker; comentários podem reutilizar `platform_comments`, mas exigem autorização `comment` no adapter e UI.
8. **Preferências e locais**: novos textos de notificações precisam entrar em `NotificationEvent`/catálogo/apresentação (`packages/contracts/notifications.ts`, `server/modules/platform/catalog.ts`, `notification-presentation.ts`, 8 locales).

## 3. Decisões técnicas propostas (defaults)

- **Formato**: adicionar `format` em `deliberation_rounds` (chave fechada dos 9 formatos; coluna aditiva, backfill por método/config/opções ou fallback “custom”); backend valida que o método é compatível com o formato. O catálogo de presets compartilhado fica em `packages/contracts` (chaves) e a copy visual/traduções em `web/src/features/deliberation/formats.ts` + `messages.ts`.
- **Destino genérico**: manter `target`/`includeChildren` como unidade da estrutura; não usar “círculo” na API/UI; snapshot de elegíveis já existente em `deliberation_round_voters`.
- **Prazos**: agendar `PlatformSchedulingPort` ao abrir rodada com `closesAt`; worker próprio (`deliberation/worker.ts`) finaliza rodadas vencidas e emite `DeliberationDeadlineReached` para autor + Owners; idempotência por `deadline_notified_at`.
- **Link**: rota real `/deliberations/:id?organizationId=…`; login continua via `orgmap.returnTo`; “Copiar link” é ação de UI (clipboard + query da org); não existe link público sem login.
- **Observador**: todos os membros ativos veem; `isEligible=false` só vê opções/resultado quando encerrado, sem formulário de voto; ações de gerir só autor/Owner.
- **Canais/Fluxer**: **spike bloqueante** antes de estimar/mexer. Se o Fluxer não permitir publicar/editar card, o fallback é: criar deliberação a partir de mensagem via `fluxer-source`, compartilhar link; card/painel ficam para depois.
- **Comments (P1)**: reutilizar `platform_comments`/`CommentsThread`, com autorização `comment` no adapter de deliberação; não criar tabela própria.

## 4. Fatias, na ordem

### F0 — Portar a base para a linha atual

Pré-requisito para tudo. A branch atual está sobre histórico antigo; a `main` de produção usa migrations sequenciais e já tem Google Drive/Fluxer marcos.

- Criar branch `feat/deliberacoes` a partir da `main` atual; portar por patch o conteúdo de `wip/deliberacao-historico` (backend, migration, UI A2/A3, notificações, testes, docs).
- Resolver conflitos esperados em `server/integration/index.ts`, `server/integration/config.ts`, `server/src/migration-plan.ts`, `tests/server/migration-plan.test.ts`, `server/src/organization-deletion-catalog.ts`, `packages/contracts/notifications.ts`, `server/modules/platform/*`.
- Renumerar a migration para o próximo número sequencial da `main` (confirmar o tail; hoje o histórico antigo usa `999_z_...` e a linha atual chega em ~954), gerar `<migração>_reviewed_baseline.sql` + JSON em `migrations/reviewed/` + digest em `migration-plan.ts` (receita `orgmap-integration-planning/references/migration-attestation.md`).
- Ajustar o teste de catálogo de deleção (contagem de tabelas) e atestações.
- **Pronto**: `npm run typecheck`, `npm run build`; testes `tests/server/deliberation.test.ts`, `migration-plan.test.ts`, `organization-deletion-catalog.test.ts`, `foundation-migrations.test.ts`, `notification-presentation.test.ts`; web `deliberation-feature`/`deliberation-messages` verdes na branch nova.

### F1 — UI aprovada: catálogo, composer, prévia e detalhe (P0 base)

Pode ser feita em paralelo com F2/F3 depois de F0.

- **Migration**: `format` na rodada + `deadline_notified_at` (pode ir junto de F3 numa migration só, se preferir); atestar uma única migration nova.
- **Server** (`server/modules/deliberation/`):
  - `POST /deliberations`: aceitar `format` (whitelist dos 9) e validar compatibilidade com método/config/opções; `GET /deliverations?`/detail devolver `format`, `createdByName`/`author`, `isEligible`, `eligibleCount` e (autor/Owner ou todos) lista de elegíveis.
  - `POST /deliberations/audience-preview` (ou `GET .../deliverations/audience?target&includeChildren`): contagem + nomes do snapshot antes de abrir (J37); mesma regra usada na abertura; nunca expor para fora da organização.
  - `GET /deliverations/:id` já devolve opções/resultado só quando `effectiveClosed`; revisar se `draft`/arquivada não vaza para não-autor (RLS/consulta).
- **Web** (`web/src/features/deliberation/`):
  - `formats.ts`: 9 presets (nome, grupo, promessa, “como funciona”, “quando usar”, “como ler”, exemplo/prévia) mapeando para método/config/opções.
  - `CatalogPage.tsx`: 3 grupos, faixa “Abertas agora”, abas Abertas/Encerradas/Rascunhos, “Suas deliberações”.
  - `ComposerPage.tsx`: campos do protótipo, seletor de destino (unidade + incluir subunidades), `Ver quem vai poder votar (N)`, salvar rascunho/abrir votação; 9 prévias interativas.
  - `DetailPage.tsx` + `VoteBox.tsx` + `Results.tsx` + `OutcomePanel.tsx`: voto nos 5 métodos, alterar voto, confirmação de encerramento, resultado congelado, outcome.
  - Reaproveitar `model.ts`/`deliberationService`; trocar a UI de formulário/dropdown; manter rota `/deliverations` e `/deliverations/new` (parâmetro de formato; não copiar URL de hash do protótipo).
  - `messages.ts`: substituir/expandir as 77 chaves para a copy nova em pt-BR + 7 locales; manter teste que exige todas as chaves nos 8 locales; CSS com tokens Maré (`--mare-*`) e tema da organização.
- **Testes/QA**: `web/tests/deliberation-feature.test.tsx` (catálogo 9, composer, voto, resultado, estados), `deliberation-messages.test.ts`, `tests/server/deliberation.test.ts` (formatos, preview, autorização); inspeção visual no navegador em desktop/mobile com o stack real.

### F2 — Entradas: link compartilhado, notificação, e-mail e observador (J-B/J-C)

- **Server**: completar DTO/consulta com `isEligible` e `eligibleCount` (se não saiu em F1), `creatorName`; garantir que `POST ballot` já rejeita não elegível (já rejeita; cobrir com teste); definir/listar recipients de notificação (elegíveis do snapshot; autor/Owner no outcome conforme decisão pendente).
- **Web**:
  - Adicionar `deliberations` à regex de `safeNotificationDestination` e listar o módulo `deliberation` em `web/src/features/platform/index.tsx` (preferências/copy); testes web e server de apresentação.
  - Sino/lista de notificações com deep link para `/deliverations/:id?organizationId=…`; verificar `returnTo` quando não logado; abrir link com outra org deve dar estado seguro (sem vazar título).
  - “Copiar link” + feedback na página aberta/encerrada; rota de link direto; estado **observador** (`isEligible=false`): mostra contexto + opções, sem formulário, com explicação do destino.
  - E-mail: validar `platform/notification-mail.ts` com os eventos `Deliberation*` (assunto, link com `organizationId`, preferências).
- **Pronto**: abrir link em aba anônima → login → volta à deliberação; notificação do sino e e-mail levam ao detalhe; observador não vota; membro de outra org não vê título; testes de allowlist + componente.

### F3 — Ciclo de vida: prazo, consolidação e aviso ao autor (J-D/J33)

- **Migration**: `deadline_notified_at` em `deliberation_rounds` (e, se F1 já não adicionou, `format`); atestar; atualizar deleção/teardown se tabela/coluna mudar (colunas não mudam catálogo, migration sim).
- **Worker**: `server/modules/deliberation/worker.ts` (ou `deadline-worker.ts`) usando `PlatformWorker`/dispatcher e `ScopeSchedulingPort`; ao abrir rodada com `closesAt`, agendar wake; worker busca rodadas `OPEN` com `closes_at <= clock_timestamp()`, finaliza/persiste resultado, marca `deadline_notified_at` e publica `DeliberationDeadlineReached` para autor + Owners (deduplicar por rodada); compor em `server/integration/index.ts` nos dois pontos (HTTP não; standalone worker + dispatcher).
- **Notificações**: novo evento em `packages/contracts/notifications.ts`, `server/modules/platform/catalog.ts`, `notification-presentation.ts` (8 locales; destino `/deliverations/:id`), preferência `deliberationHelp`; teste `notification-presentation.test.ts`.
- **Rotas**: `PUT outcome` já aceita rodada expirada e finaliza; validar que `POST close` e `PUT outcome` não duplicam resultado/notificação; `POST close` continua só autor/Owner; `GET` expõe `expired`/`effectiveClosed`.
- **Web**: estados “Encerrada por prazo” (resultado efetivo, sem voto), botão **Consolidar encerramento** para autor/Owner (chama close), depois formulário de outcome; confirmação e toasts; copy nos 8 locales; itens no sino.
- **Testes**: `tests/server/deliberation.test.ts` (worker: vence, notifica uma vez, retry idempotente, autor/Owner certos, rodada fechada à mão não notifica de novo); testes de integração com `createPlatformWorker`/dispatcher; web estado por prazo.

### F4 — Canais/Fluxer: origem, card, painel e resultado (J-A/J40)

**F4.0 Spike bloqueante (1º, antes de estimar):**
- Verificar API/bot/webhook do Fluxer para publicar mensagem/card/embed com link/botão e, se possível, editar mensagem; verificar identidade do bot, permissões e bindings de canal existentes (`fluxer-bridge.ts`, `fluxer-access.ts`, `FluxerBots.tsx`).
- Confirmar se é possível abrir o painel do OrgMap “dentro” do Fluxer ou se o card só leva por link para `/deliverations/:id` (o Canais é iframe do Fluxer; painel nativo dentro da conversa pode não ser viável).
- Entregável: decisão curta + payload de exemplo + fallback se não houver publicação: criar a partir de mensagem via `fluxer-source` e compartilhar link manualmente.

**Se o spike aprovar publicação:**
- Schema: guardar origem (`channel/room id`, `message id`, provider) em `deliberations`/tabela própria com RLS; validar origem via `fluxer-source`.
- Server: port/adapter de publicação no módulo de colaboração/integração (sem rede na transação; outbox/retry; erros classificados), postar card ao abrir, atualizar ou postar resultado conforme decisão; testes com duplo do Fluxer; não vazar conteúdo se Canais/Deliberações estiver desligado.
- Web: ação “Criar deliberação a partir desta mensagem” (reaproveitar padrão de `FluxerGovernanceDraft.tsx`/`prepareMessageDraft`), composer com origem citada, card/link; estados de canal desligado.

Com o plugin ativo, o compositor de Canais oferece **Nova deliberação** no menu `+` e aceita `/deliberacao`. Ambos abrem a escolha de formato com a unidade do canal pré-selecionada. Uma resposta explícita com o comando pode usar a mensagem respondida como origem. Em canais com webhook dedicado, **Abrir votação** publica o card nativo com título e link. **Copiar link** permite compartilhar a votação quando o canal não tem essa autorização.

### F5 — P1 aprovado (depois do ciclo P0)

Ordem sugerida e arquivos:

| Jornada | Entrega técnica | Arquivos/rotas |
| --- | --- | --- |
| **J35 Minha fila** | `?pending=1` na lista (abertas + elegível + sem voto) e `myBallot`/`isEligible` no DTO; aba “Do meu voto” no catálogo; possível badge no shell | `deliberation/index.ts`, `CatalogPage.tsx`, `model.ts` |
| **J36 Prorrogar prazo** | `PATCH /rounds/:roundId` com `closesAt` (só autor/Owner, rodada aberta e não vencida; lock/advisory; auditoria); reagendar wake; UI com confirmação | rota nova, `worker.ts`, `DetailPage.tsx` |
| **J34 Lembrete automático** | worker/agenda envia `DeliberationDeadlineSoon` (ex.: 24 h antes) só para elegíveis sem voto; coluna `reminder_sent_at` para idempotência; novo evento/preferência | migration, `worker.ts`, notificações 8 locales |
| **J41 Registro pesquisável** | lista com `q`, `status`, `entityId`, `format`, período e paginação; frontend busca/filtros/arquivadas; índice se necessário | `GET /deliverations`, `CatalogPage.tsx` |
| **J32 Comentários** | reutilizar `platform_comments`/`CommentsThread`; adapter de deliberação autoriza `comment`; UI na página (não no card); notificação padrão `CommentAdded` ou evento próprio; copy 8 locales | `deliberation/ports.ts`, `platform/comments.ts`, `DetailPage.tsx`, `CommentsThread.tsx` |
| **J38/J39 Cancelar/autoria** | regra para rascunho/cancelar aberta sem votos (arquivar em vez de apagar), Owner assume/transfere; UI | `deliberation/index.ts`, `DetailPage.tsx` |
| **J42 Empate/sem vencedor** | estado/ texto de leitura do resultado + sugestão de próximo passo; sem mudança de regra | `Results.tsx`, `messages.ts` |

Cada item entra com teste próprio e QA no navegador; não fazer tudo num só PR.

### F6 — Condicional/estacionamento (não entra no ciclo P0/P1)

- **J43 Escalar para Governança**: só em organizações com método de governança orgânica e módulo Governança habilitado; precisa decidir como detectar o método (configuração da org) e criar proposta/rodada via porta de Governança; antes é spike de produto.
- **J44** página/quadro/ata, **J45** agente do canal (não há agente), **J7** DM/bot Fluxer, **J48** exportação, **J49** painel do Owner.
- **J46/J47**: fora da v1 (quórum/anônimo/delegação; ver motivos/resultado antes de encerrar).

## 5. Dependências e ordem

```text
F0 (portar para main)
 ├─ F1 (UI aprovada) ── F2 (entradas/observador)
 │                    └─ F3 (prazo/worker/outcome)
 ├─ F4.0 spike Fluxer ── F4 (se viável)
 └─ F5 (P1, após F1–F3; J35/J36/J34/J41 antes de J32)
```

**Menor entrega real recomendada:** F0 + F1 + F2 + F3 = todo o P0 aprovado, com notificações, link, observador, prazo e outcome; F4 só depois do spike; F5 fatiado.

## 6. Riscos e cuidados

- **Fluxer**: não prometer card/painel antes do spike; publicação é capacidade separada e o Canais é iframe externo.
- **Migrations**: cada mudança nova precisa de par revisado + JSON + digest + testes de plano; nunca editar migration aplicada; atualizar catálogo de exclusão/teardown.
- **RLS/isolamento**: `isEligible`, lista de elegíveis e comentários só dentro da organização; não vazar título/opções para não membros; rascunhos privados.
- **Worker**: notificação de prazo não pode duplicar; retries e locks; não fazer I/O externo dentro da transação.
- **i18n**: todo texto novo entra nos 8 locales; `web/tests/deliberation-messages.test.ts` falha se faltar chave.
- **UI**: usar tokens Maré e tema; QA visual em navegador real; não usar fixture no app real; protótipo jsdom não substitui teste de integração.
- **Escopo**: comentários, busca e prorrogação são P1; não misturar com o PR do P0.

## 7. Critério de pronto (por fatia)

- `npm run typecheck` e `npm run build` verdes;
- testes do domínio + area afetada (notificação, migração, deleção, web/mensagens) verdes;
- QA real no navegador dos caminhos da fatia (inclusive 390 px quando for UI);
- doc da fatia atualizado (`server/modules/deliberation/README.md`, `docs/pesquisas/loomio-2026-12-18/*`);
- nenhum segredo/credencial em arquivo/log do branch; worktrees/DBs temporários limpos ou preservados com motivo.
