# Módulo `deliberation` — plugin Deliberações

Plugin ativável por organização para decisões leves: **posição** (Sense check, Advice, Gradients), **escolha múltipla** (Choose), **nota** (Score), **pontos** (Allocate) e **ordem** (Rank). É um domínio próprio — não reusa `gov_proposals`, não aplica mudanças em acordos e não depende de `collaboration`.

## Ativação

- `deliberation_settings(organization_id, enabled)`; linha ausente = desligado.
- `GET /api/v1/organizations/:organizationId/deliberations/plugins` → `{enabled}` (qualquer membro ativo).
- `POST …/deliberations/settings` `{enabled: boolean}` → só OWNER (RLS + rota).
- Plugin desligado: API responde `403 MODULE_DISABLED` e as políticas RLS escondem as tabelas. Desligar preserva dados.
- UI: cartão na página Configurações → Plugins (`/plugins`) e link “Deliberações” na navegação quando ativo.

## Modelo

```
deliberations
  └─ deliberation_rounds (method, config, options congeladas, state DRAFT/OPEN/CLOSED, result)
       ├─ deliberation_round_voters (snapshot dos members ACTIVE/MEMBER na abertura)
       ├─ deliberation_ballots  (1 resposta por membro; RLS própria enquanto OPEN)
       └─ deliberation_outcomes (1 por rodada; só depois de CLOSED)
```

- Público v1: todos os membros ativos `MEMBER` da organização (sem `GUEST`).
- Quem cria: qualquer `MEMBER` ativo. Rascunho é privado ao autor; autor ou OWNER abre/fecha/arquiva; outcome por autor ou OWNER.
- `method`/`config`/`options` são imutáveis após a abertura. Editar template no futuro não muda rodadas existentes.
- Resultado: só depois de fechar; congelado em `deliberation_rounds.result`. Fechamento manual (`POST …/close`) ou por prazo (a leitura computa o resultado quando `closes_at` passou; o fechamento persiste). Sem reabertura na v1.
- Datas: `closes_at` opcional; votos atrasados são recusados com `409 VERSION_CONFLICT`.

## API (sob `/api/v1/organizations/:organizationId/deliberations`)

| Método | Rota | Quem | Função |
|---|---|---|---|
| GET | `/plugins` | membro | estado do plugin |
| POST | `/settings` | OWNER | liga/desliga |
| GET | `/` | membro | lista (RLS esconde rascunhos alheios) |
| POST | `/` | membro | cria deliberação + rodada DRAFT |
| GET | `/:id` | membro | detalhe com rodadas, meu voto, resultado e outcome |
| PATCH | `/:id` | autor | título/contexto (só rascunho; `If-Match`) |
| POST | `/:id/archive` | autor/OWNER | arquiva/desarquiva |
| POST | `/:id/rounds/:rid/open` | autor | congela config, materializa eleitores, abre (`closesAt` opcional) |
| POST | `/:id/rounds/:rid/close` | autor/OWNER | fecha e grava `result` (idempotente) |
| PUT | `/:id/rounds/:rid/ballot` | membro elegível | registra/altera voto enquanto OPEN |
| DELETE | `/:id/rounds/:rid/ballot` | membro elegível | retira voto enquanto OPEN |
| PUT | `/:id/rounds/:rid/outcome` | autor/OWNER | publica/edita outcome (rodada fechada) |

Respostas de voto são validadas no servidor (`domain.ts`): opção existente, motivo obrigatório por opção/config, limites de escolha, faixa de nota, orçamento de pontos, permutação completa no ranking.

## Notificações e registry

- Eventos `DeliberationOpened` e `DeliberationOutcomePublished` (contrato em `packages/contracts/notifications.ts`; copy em `notification-presentation.ts`; catálogo em `platform/catalog.ts`). Publicados via `core.publishNotification` para os eleitores da rodada (o autor é omitido pelo pipeline).
- Adapter `deliberation` no `ResourceRegistry` (`ports.ts`): `lookup`, `notificationEligible`, `authorize` (read/follow) e `search`; seta o GUC `orgmap.deliberation_member_id` antes de ler sob RLS.

## Limites da v1 (conscientes)

- Sem comentários/anexos próprios (o contexto pode linkar páginas/canais), sem templates customizados, sem público restrito/círculo, sem anônimo/pesos/quórum, sem lembretes, sem STV/Time poll/Event (esses ficam em Governança/Reuniões), sem reabertura, sem exclusão física de deliberação publicada (só arquivar).
- A UI usa o mesmo texto plano `description`; `descriptionRich` já é aceito e validado pelo servidor para a próxima fatia.

## Verificação

```sh
npm run typecheck
MIGRATION_DATABASE_URL='postgres://orgmap_migrator:orgmap_local_only@127.0.0.1:55432/orgmap' \
DATABASE_URL='postgres://orgmap_app:orgmap_app_local_only@127.0.0.1:55432/orgmap' \
node --import tsx --test tests/server/deliberation.test.ts

TSX_TSCONFIG_PATH=web/tsconfig.json node --import tsx --test \
  web/tests/deliberation-messages.test.ts web/tests/deliberation-feature.test.tsx

npm run build --workspace web
```

`tests/server/deliberation.test.ts` cobre: validação/apuração dos cinco métodos; ativação owner-only; rascunho privado; `If-Match`; snapshot de eleitores; RLS de voto próprio; fechamento; outcome; plugin off/on; isolamento entre organizações; prazo expirado.
