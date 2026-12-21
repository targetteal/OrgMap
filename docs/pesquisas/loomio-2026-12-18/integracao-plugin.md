# Plugin de deliberação no OrgMap — investigação de arquitetura

**Status:** investigação de Fase 0, sem código, sem migrations e sem alterações no schema · 18/12/2026
**Pergunta:** como integrar as formas de tomada de decisão do Loomio (o inventário da SPA irmã) no OrgMap como um **plugin** — considerando que a organização tem vários membros e que essas “propostas” são um tipo novo, diferente das propostas de governança que o OrgMap já tem.
**Base:** leitura do código e da documentação do OrgMap em `main` (18/12/2026), mais o inventário do Loomio em [`index.html`](index.html). Nada disto é especificação fechada: é mapa de decisão e recorte para a próxima conversa.

---

## 0. Resposta curta

1. **Criar um domínio próprio, não estender Governança.** Um módulo `server/modules/deliberation`, com tabelas `deliberation_*`, ativação por organização e RLS própria. As propostas de governança (`gov_proposals`) continuam sendo o que são: mudança de acordo com revisão imutável, workflow, objeções, eleição e aplicação em estrutura/documentos. A deliberação do plugin é outra coisa: coleta de posições, notas, pontos, ordens e resultados para uma pauta — **não aplica mudança nenhuma**.
2. **O objeto do plugin não se chama “proposta”.** Na interface: **Deliberações** (o plugin), **deliberação** (a pauta: título + contexto rico + autoria + público), **rodada** (a votação/enquete com método, opções, regras e prazo), **resposta/voto** (uma por membro elegível por rodada) e **resultado publicado** (outcome). Evita colisão com “Propostas” de Governança e com `proposals` do servidor.
3. **Ativação no mesmo padrão dos plugins atuais**, mas com tabela própria: `deliberation_settings(organization_id, enabled)`. Ativar/desativar em Configurações → Plugins, bloqueando API (`403 MODULE_DISABLED`) **e** RLS; desativar preserva os dados. Não usamos `collaboration_settings` para isso.
4. **Público:** por padrão, todos os membros ativos da organização (`member_type='MEMBER'`, não `GUEST`), congelados numa tabela `deliberation_round_voters` no momento da abertura. Recortar para membros selecionados ou para um círculo fica como extensão do mesmo schema; não bloqueia a primeira fatia.
5. **Métodos na primeira fatia (motor único):** posição (Sense check, Advice, Gradients), Choose, Score, Allocate e Rank. STV fica para a eleição existente de Governança (extensão); Time poll e Event ficam para Reuniões (extensão); Consent e Consensus **não** entram no plugin, para não duplicar Governança/O2. “Tipos de proposta” = **tipos de deliberação** = presets/templates que combinam método + opções + regras + textos padrão.
6. **Apuração no fechamento**, não em tempo real: o resultado é congelado quando a rodada fecha (manual ou por prazo) e só então visível. Alinha com o que os Quadros já fazem (totais apenas após o encerramento) e evita vazamento de agregados por RLS durante a votação.
7. **Três recortes:** A (núcleo do plugin: posição + 4 enquetes + resultado), B (tipos personalizados + regras: público restrito, quórum, anônimo/pesos se houver demanda, templates), C (agenda: Time poll/Event em Reuniões e promoção à Governança). **Começar por A**, com A1 (servidor/RLS) e A2 (interface) como fatias verificáveis.

---

## 1. O terreno hoje (Fase 0)

### 1.1 O que “plugin” significa hoje no código

Hoje “plugin” é uma coisa bem concreta e estreita:

- O módulo `collaboration` contém **três sub-plugins** — `chat`, `pages`, `boards` — guardados numa linha por organização em `collaboration_settings(organization_id, enabled text[])`, com `CHECK (cardinality(enabled) <= 3 AND enabled <@ ARRAY['chat','pages','boards'])` (`server/migrations/947_collaboration.sql`).
- Na API, cada rota chama `requireEnabled(ctx, kind)`; se o plugin não está no array, responde `403 MODULE_DISABLED` (`server/modules/collaboration/index.ts`: `enabled`, `requireEnabled`).
- No banco, as políticas RLS das tabelas do plugin também verificam o array ativo (ex.: `collaboration_workshop_rounds` exige `'boards' = ANY(s.enabled)` em `server/migrations/973_collaboration_workshop_rounds.sql`). Desativar bloqueia leitura/escrita sem apagar dados.
- A ativação é um `POST …/collaboration/settings` com `{plugin, active}`; só o proprietário pode (políticas `owner_insert`/`owner_update` em `collaboration_settings` checam `members.org_role='OWNER'` e `status='ACTIVE'`). A tela é `web/src/features/collaboration/Settings.tsx`, em `/plugins`, com confirmação e aviso de impacto. A navegação (`PluginLinks.tsx`) consulta `/collaboration/plugins` e mostra só o que está ativo.
- **Não existe um registro genérico de plugins.** O nome técnico `collaboration` é a infraestrutura interna dos três; `/plugins` é uma tela da feature `collaboration`, com os três ids fixos no frontend (`web/src/features/collaboration/metadata.ts`).

**Consequência:** “pensar como plugin” no OrgMap significa repetir esse padrão de produto (uma chave por organização, uma entrada na navegação, uma URL, um cartão em Configurações → Plugins, bloqueio de API e RLS, dados preservados ao desativar), mas **não** significa encaixar a deliberação dentro de `collaboration_settings` nem dentro do módulo `collaboration`. O dono da deliberação deve ser um módulo novo.

### 1.2 Módulos opcionais e bootstrap (o outro mecanismo de ativação)

Existe um segundo mecanismo, para módulos de primeira classe:

- `organizationSettings` guarda `settings.modules: { goals, work, meetings, governance }` (`server/modules/administration/domain.ts`, com validação fechada das quatro chaves e schema em `schemas.ts`).
- O runtime tem `ModuleName = "work" | "goals" | "governance" | "meetings"`, `registerModuleScope({module, routePrefixes, resourceTypes})` e `assertModuleAvailable` (`server/src/runtime.ts`). O `bootstrap` devolve `modules` para a interface (`server/src/app.ts`), e a UI usa isso para esconder rotas e navegação (ex.: `/goals` quando `bootstrap.modules.goals === false` em `web/src/App.tsx`).
- A composição registra os escopos em `server/integration/index.ts` (`registerModuleScope` para `work`, `goals`, `governance`, `meetings`), e o `availableAdapter` do registry consulta `assertResourceAvailable`.

**Leitura:** os módulos opcionais (`goals`, `meetings`) são flags no documento de configuração da organização; os plugins (`chat`, `pages`, `boards`) são outro padrão, com tabela própria e lista fechada. Para a deliberação, o **padrão de plugin** é o mais fiel ao que você pediu — ativável por organização, desligável sem perda, com tela própria em `/plugins`. Isso também evita mexer na união fechada `ModuleName` e na validação de `settings.modules`. A interface pode declarar o manifesto com `module: "platform"` (é o que os três plugins de collaboration fazem em `web/src/features/collaboration/metadata.ts`) e cuidar da visibilidade da entrada na navegação pelo estado do plugin.

*Alternativa considerada:* transformar deliberação em um quarto item de `settings.modules` e um `ModuleName` novo. Dá mais trabalho (união fechada em runtime, integração, contrato web, validação de settings, bootstrap) e mistura o conceito de “plugin” com “módulo do produto”. Fica como opção se o produto decidir que deliberação é um módulo permanente e não um plugin.

### 1.3 Membros, tenancy e RLS (o que já está pronto para nos servir)

- `members(organization_id, id, account_id, org_role IN ('OWNER','MEMBER'), status, member_type IN ('MEMBER','GUEST'))`; uma conta pode ter vários vínculos, um por organização (`UNIQUE(organization_id, account_id)`), e todo dado do plugin é isolado por `organization_id` (chave composta nas FKs).
- `Ctx` carrega `org`, `member` e `c` (cliente da transação); `core.tenant(request, options, handler)` resolve sessão, valida vínculo ativo, adquire o lock da organização e define `orgmap.organization_id` para as políticas RLS (`server/src/runtime.ts`, `server/src/app.ts`).
- O `collaboration` aproveita um segundo GUC, `orgmap.collaboration_member_id`, setado em `scope.authorize`, para políticas de “linha própria”: em `973_collaboration_workshop_rounds.sql`, a política de `collaboration_workshop_choices` só permite ver as escolhas do próprio membro, e a de inserção de rodada exige `started_by = membro atual`. É exatamente o desenho que precisamos para os votos (`orgmap.deliberation_member_id`).
- **Governança é mais frouxa no banco:** as tabelas `gov_*` usam política RLS só de tenant (`organization_id = current_setting('orgmap.organization_id')`) e deixam a ACL fina no serviço. Para o plugin novo, faz sentido copiar o padrão mais estrito de collaboration (tenant + plugin ativo + própria linha quando couber) e ainda manter a autorização no serviço.
- `GUEST` é um caminho separado (grants específicos). Para a deliberação, o caminho natural é **não** incluir `GUEST` na primeira versão: o plugin checa `ctx.member.member_type === 'MEMBER'`.

### 1.4 As propostas de governança — por que não reusar

`server/modules/governance/domain.ts` e `STATUS.md` mostram o que uma proposta de governança é:

- kinds `GOVERNANCE`, `DOCUMENT`, `ELECTION`; branch/changeset tipada; revisões imutáveis; workflow configurável (`PRESENT → CLARIFY → REACT → OBJECT → DECIDE` ou simplificado); métodos `MANUAL_FACILITATED`, `CONSENT_ROUND` e `CONSENT_WINDOW`; snapshot da política; eleitorado; quórum/abstenção/revote; objeções com revisão humana; decisão separada da aplicação (`APPLY`, `applyStructure`, `applyElection`, `applyField`); contratos de documento e eleição; histórico `gov_history`.
- Ou seja: Governança é um **motor de mudança de acordo**, com consequência sobre a estrutura e os documentos. A deliberação do Loomio é um **motor de expressão e registro**: posições, notas, pontos, ordens, disponibilidade; não toca em acordo, papel, círculo ou documento.

Reusar `gov_proposals` criaria uma proposta que nunca aplica nada, com campos de workflow/objeção que não significam o mesmo, política de governança sobrando e o risco de confundir os snapshots e a ACL de governança. É também o que você já intuiu: é outro tipo de coisa. **Não reusar tabelas, rotas, permissões nem o nome.**

### 1.5 Rodadas de votação dos Quadros — o que aprender (e o que não reusar)

As rodadas de `Quadros` (`collaboration_workshop_rounds` + `collaboration_workshop_choices`, em `server/migrations/973_collaboration_workshop_rounds.sql` e `server/modules/collaboration/workshop-rounds.ts`) são a coisa mais parecida que existe hoje:

- uma rodada é de um quadro/área; congela um snapshot dos cartões (`items` JSONB); quota 1–12 escolhas; uma rodada aberta por quadro; prazo opcional até 2h; escolhas por membro em tabela própria; `totals` JSONB na rodada; totais só são retornados após o encerramento; o servidor guarda votos por membro e os fechamentos/controles são do autor ou OWNER.
- **Lições que vamos usar:** (a) resultados só depois de fechar simplificam privacidade e apuração; (b) votos em tabela própria e RLS de linha própria; (c) snapshot/imutabilidade do que está sendo votado; (d) checar o prazo depois do lock para não aceitar voto atrasado.
- **Por que não serve de base:** está presa a um `room` do tipo board e a cartões que vivem num snapshot Yjs; só implementa “escolher até N cartões”; não tem público/eleitorado, tipos, templates, outcome, motivos, nota, pontos, ordem, STV ou tempo. Reusar seria forçar o domínio novo dentro de um modelo de oficina.

### 1.6 Pontos de composição que o plugin vai tocar

- **Composição:** `createIntegrationEnvironment` em `server/integration/index.ts` monta portas, adapters e o `ResourceRegistry`; `createOrgMapIntegration` roda a lista `plugins` e registra os módulos. Um `createDeliberationModule()` novo entra nessa lista. O registry aceita adapters `registerResourceAdapter(type, adapter)` (contrato em `server/modules/platform/ports.ts`), usados por comentários, notificações, busca e exportações; `availableAdapter` já envolve adapters de módulos com o gate de disponibilidade.
- **Notificações:** o contrato `packages/contracts/notifications.ts` define `NotificationEvent` como união fechada e `NotificationIntent` com `ref:{type,id}`, `recipients`, `followers`, `context`. O módulo chama `core.publishNotification(ctx, intent)`; `server/integration/index.ts` registra o publisher que enfileira via `enqueueNotification(ctx, registry, intent)`. A apresentação (assunto, texto, link, ajuda de preferência) fica em `server/modules/platform/notification-presentation.ts` — com traduções nas oito línguas e um mapa de destinos (`paths`, hoje com `proposal`, `goal`, `meeting` etc.). O catálogo de eventos para preferências fica em `server/modules/platform/catalog.ts` (`notificationEvents`). Eventos novos exigem passar por esses pontos.
- **Comentários/anexos:** existem como portas de plataforma (`createCommentThreadPort`, `ResourceAccessPort` com ações `read/comment/attach/follow/export/...`). Não é automático: é preciso registrar um adapter para o recurso. Para a primeira fatia, a deliberação pode não ter comentários próprios — o contexto rico pode apontar para uma página/canal existente. Registro de recurso fica como incremento para busca, notificação e comentários.
- **Interface:** `web/src/feature-contract.ts` define `FeatureModule`/`FeatureDefinition`; `web/src/features/registry.ts` registra features com `deferredFeature(...)`; `web/src/App.tsx` monta navegação, breadcrumbs e conteúdo. O padrão de plugins de collaboration (`metadata.ts`, `PluginLinks.tsx`, `Settings.tsx`) mostra como esconder a entrada quando o plugin está desligado e como listar o cartão em `/plugins`.
- **i18n:** oito locales (pt-BR, en-US, es-ES, fr-FR, de-DE, it-IT, ja-JP, nl-NL) com catálogos por feature (`messages.ts` + `messages/`), erros formatados a partir do código no cliente. Toda tela nova nasce com os oito catálogos.
- **Migrations e ciclo de vida:** migrations são aditivas, com prefixo `\d{3}_` (`server/src/migration-selection.ts`); o estado atual passa por baselines revisados e um plano em `server/src/migration-plan.ts`, com atestações para os últimos arquivos 999. Tabelas novas entram nas funções de teardown e de exclusão de organização (vide o bloco `DO $migration$` de `973_collaboration_workshop_rounds.sql`, que acrescenta as duas tabelas às listas de inventário usadas por `work_teardown_batch`, `foundation_teardown_batch` e `orgmap_deletion_assert_*`), e os testes de migração/lifecycle precisam passar. Testes de servidor rodam em PostgreSQL temporário isolado (`docs/testing.md`), e módulos têm test-runner próprio (ex.: `server/modules/governance/test-runner.ts`).

### 1.7 Conclusões do diagnóstico

- Não há nada hoje que sirva de motor genérico de deliberação: há votação de oficina (presa a quadro/cartão) e votação de governança (presa a proposta que muda acordo). O plugin é um domínio novo de verdade.
- O OrgMap já tem os tijolos que o plugin precisa: organização/membros ativos, tenancy, RLS, transação com lock, versão/idempotência, notificações, rich document, i18n, shell/rotas lazy, upload/blobs, padrão de plugin ativável.
- O maior custo não é a matemática dos métodos (é pequena); é **RLS/autorização**, **ciclo de vida/migrations**, **integração de UI/navegação/plugin** e **testes de isolamento**. O desenho abaixo é orientado a manter essas partes simples de provar.

---

## 2. Decisões de arquitetura

| # | Decisão | Recomendação | Por quê | Alternativa rejeitada |
|---|---|---|---|---|
| D1 | Nome e fronteira | Módulo `deliberation`; UI **Deliberações**; tabelas/rotas `deliberation_*`/`/deliberations` | Evita colisão com “Propostas” e com `gov_proposals`; deixa claro que não aplica mudança | Chamar de `proposal`/“Propostas” (colide com Governança); chamar de `poll` (estreita demais: há posição, ordem etc.) |
| D2 | Ativação | `deliberation_settings(organization_id PK, enabled boolean)` + `requireEnabled` → 403 + RLS checando `enabled`; cartão em `/plugins` | Segue o padrão de plugin que o produto já tem; desativar preserva dados; desacopla de `collaboration_settings` | Reusar `collaboration_settings` (mistura donos e exige ALTER no CHECK); `settings.modules`/`ModuleName` (união fechada e outro conceito) |
| D3 | Modelo | `deliberation` ⊃ `round` ⊃ `ballot`; `outcome` por rodada; `template` opcional; snapshot da config na rodada | “Pauta” e “votação” são coisas diferentes; permite Sense check → Choose na mesma pauta no futuro; snapshot protege o histórico | Um único registro `poll` com tudo (dificulta múltiplas rodadas e histórico); reusar `gov_proposals` |
| D4 | Público | Snapshot de membros ativos `MEMBER` em `deliberation_round_voters` na abertura; MVP = organização inteira | Denominador determinístico, elegibilidade verificável em RLS, base para público restrito depois | Consultar `members` a cada voto (muda no meio da votação); `GUEST` já na v1 (outro caminho de grants, custo sem pedido) |
| D5 | Métodos | Motor de posição + Choose, Score, Allocate, Rank; STV/Time/Event fora do plugin | Cobre o valor central com poucos formatos de resposta; não duplica consentimento/O2 nem a agenda | Incluir Consent/Consensus (duplica Governança/O2); incluir STV/Time/Event agora (mais custo e integrações) |
| D6 | Apuração | Fechamento congela `result` JSONB; resultados só após fechar; sem voto após fechar; sem reabrir na v1 | Alinha com Quadros; evita agregados durante a votação; auditoria simples | Resultados ao vivo (exige agregado seguro sob RLS); reabrir (complica resultado, anônimo e prazos) |
| D7 | Tipos/templates | Presets embutidos na v1; templates por organização e snapshot na rodada na fatia B | “Diferentes tipos de proposta” já funcionam com presets; template custom é incremento previsível | Templates custom já na v1 (mais CRUD/validação/UI sem necessidade demonstrada) |
| D8 | Relação com Governança | Sem FK e sem reuso; na v1, só um caminho manual “abrir nova proposta” com contexto copiado; promoção por porta depois | Mantém os dois domínios limpos; evita acoplar governança antes de o uso provar que vale | `deliberation.outcome` aplicando mudança (seria governança de novo); FK para `gov_proposals` (acopla ciclo de vida) |
| D9 | Interface | Feature `deliberation` lazy, rota `/deliberations`, entrada de navegação visível só com plugin ativo; `/plugins` vira página de composição com cartões de collaboration + deliberação | Reusa shell, tema, i18n e o conceito de `/plugins` | Fazer `/plugins` importar a tela de deliberação diretamente (acopla features); colocar a deliberação como 4º cartão dentro de `collaboration/Settings.tsx` |
| D10 | Notificações | Eventos novos `DeliberationOpened`, `DeliberationOutcomePublished` (e lembrete depois), com adapter `deliberation` no registry | Notificação é parte do que faz uma deliberação circular; o padrão já existe | Notificar por e-mail próprio (duplica infra e preferências) |

---

## 3. Modelo de domínio proposto

### 3.1 Vocabulário

| Termo técnico | Rótulo de UI | O que é | O que não é |
|---|---|---|---|
| `deliberation` | **Deliberação** (pauta) | Container: título, contexto rico, autoria, público, arquivamento | Uma proposta de governança; um acordo |
| `round` | **Rodada** | O método configurado e executado: tipo, opções, regras, prazo, estado, resultado | Um comentário; um quadro; uma proposta formal |
| `ballot` | **Resposta / voto** | A resposta de um membro elegível numa rodada, validada pelo método | Texto livre; reação; voto de governança |
| `outcome` | **Resultado publicado** | O texto que o autor/OWNER publica depois de fechada a rodada, com data de revisão opcional | Decisão aplicada; mudança de estrutura |
| `template` | **Tipo de deliberação** (fatia B) | Configuração salva: método, opções padrão, regras, textos | Obrigatório para existir uma deliberação |
| `voter` | **Eleitor elegível** | Snapshot de quem podia votar naquela rodada | Todos os membros a qualquer momento |

### 3.2 Entidades e invariantes

```mermaid
erDiagram
  deliberation_settings ||--o{ deliberations : "habilita"
  deliberations ||--o{ deliberation_rounds : "contém"
  deliberation_rounds ||--o{ deliberation_round_voters : "congela elegíveis"
  deliberation_rounds ||--o{ deliberation_ballots : "recebe"
  deliberation_rounds ||--o| deliberation_outcomes : "registra"
  deliberation_templates ||--o{ deliberations : "origem opcional"
```

**`deliberation_settings`** — `organization_id uuid PRIMARY KEY REFERENCES organizations(id)`, `enabled boolean NOT NULL DEFAULT false`. Linha ausente = plugin desligado (mesmo padrão de collaboration: `rows[0]?.enabled ?? []`). Só OWNER altera (RLS + API).

**`deliberations`** — `organization_id`, `id`, `title text` (1–200), `description text` (plano derivado, p/ busca/lista) + `description_rich jsonb` (validado por `packages/content`, como já ocorre em Governança/Objetivos), `created_by uuid` (membro), `template_id uuid NULL`, `audience_kind text DEFAULT 'ORGANIZATION' CHECK (audience_kind IN ('ORGANIZATION'))` (o CHECK cresce na fatia B), `archived_at timestamptz NULL`, `created_at`, `updated_at`, `version int`. PK `(organization_id, id)`; FK composta de membro `(organization_id, created_by)`.

**`deliberation_rounds`** — `organization_id`, `deliberation_id`, `id`, `ordinal int`, `method text` (allowlist em código: `POSITION`, `CHOOSE`, `SCORE`, `ALLOCATE`, `RANK` na v1), `config jsonb` (validado por método), `options jsonb` (array não vazio; chaves estáveis geradas pelo servidor; limite, ex., 30 opções), `state text CHECK IN ('DRAFT','OPEN','CLOSED')`, `created_by`, `opened_at`, `closes_at timestamptz NULL`, `closed_at timestamptz NULL`, `result jsonb NULL` (snapshot no fechamento), `created_at`, `updated_at`, `version int`. PK `(organization_id, id)`; FK composta para `deliberations`; índices `(organization_id, deliberation_id, ordinal)` e um índice parcial para garantir **no máximo uma rodada não fechada por deliberação** (`WHERE state IN ('DRAFT','OPEN')`). `method`, `config` e `options` são **imutáveis depois de `OPEN`**; mudar exigiria nova rodada. `ordinal` único por deliberação. *(Na v1 a UI cria/exibe uma rodada; o schema já comporta mais.)*

**`deliberation_round_voters`** — `organization_id`, `round_id`, `member_id`, `added_by`, `added_at`, PK `(organization_id, round_id, member_id)`; FKs compostas para round e membro (`ON DELETE CASCADE` do round). Populada na abertura da rodada com `INSERT … SELECT` de `members` ativos `MEMBER` (exclui `GUEST` e `SUSPENDED`). É o snapshot de elegibilidade, o denominador de participação/quórum e o futuro ponto de recorte de público. Não muda durante a rodada.

**`deliberation_ballots`** — `organization_id`, `round_id`, `member_id`, `response jsonb NOT NULL`, `version int`, `cast_at`, `updated_at`, PK `(organization_id, round_id, member_id)`. FK composta para round e membro (e `FOREIGN KEY (organization_id, round_id, member_id) REFERENCES deliberation_round_voters` para forçar elegibilidade). Regra de negócio: upsert enquanto a rodada está `OPEN` e `now < closes_at`; depois do prazo/`CLOSED`, a escrita falha. O conteúdo de `response` é validado no domínio (ver 3.4).

**`deliberation_outcomes`** — `organization_id`, `round_id`, `id`, `author_id`, `content text`, `content_rich jsonb NULL`, `review_at date NULL`, `published_at timestamptz`, `version int`, `created_at`, `updated_at`; `UNIQUE (organization_id, round_id)` (um outcome por rodada); FK composta para round e autor. Só pode ser publicado com a rodada `CLOSED`; autor ou OWNER publicam; publicar notifica os eleitores. Integralidade do texto via `packages/content`. Edição posterior versionada (ou imutável — decisão em aberto, mas o default seguro é edição com versão e registro de `updated_at`).

**`deliberation_templates`** *(fatia B)* — `organization_id`, `id`, `name`, `method`, `config`, `options`, `created_by`, `archived_at`, `version`, timestamps. Editar template **não** afeta rodadas existentes, porque a rodada guarda `method/config/options` (snapshot). Presets embutidos (v1) podem ser só constantes no código do servidor/cliente, sem tabela.

**Ligações futuras (não na v1):** `deliberation_promotions(organization_id, id, round_id, proposal_id, created_by, created_at)` para a promoção à Governança (sem FK cruzada; o vínculo é por porta/registry); `deliberation_audience`/`audience_kind` para público restrito; `deliberation_review_reminders` ou reuso do worker/dispatcher de notificações para a data de revisão.

### 3.3 Estados e quem pode o quê

**Rodada:**

```
DRAFT ──(abrir)──▶ OPEN ──(fechar manual / prazo)──▶ CLOSED
```

- `DRAFT`: visível só para o autor (e para leitura de OWNER? recomendação: não, draft é privado como em Governança; OWNER só lê depois de publicada). Autor edita/exclui; nada de votos/elegíveis.
- `OPEN`: a abertura congela `method/config/options`, insere os `voters` e define `opened_at`/`closes_at` (prazo opcional na v1; a UI sugere um padrão). Membros elegíveis votam e podem alterar/remover a própria resposta enquanto aberto e antes do prazo. Autor ou OWNER podem fechar antes.
- `CLOSED`: nenhuma escrita em ballot. A efetivação do fechamento (manual **ou** por `now >= closes_at`) grava `closed_at` e o snapshot `result` sob lock; é idempotente. `closed` é terminal (sem reabrir na v1).
- **Prazos:** a checagem de prazo acontece depois do lock da rodada, como em `workshop-rounds.ts` (`ends_at > clock_timestamp()` na condição do UPDATE); um voto que chega atrasado faz rollback e recebe `409 VERSION_CONFLICT` (ou 422/erro equivalente definido na implementação).

**Deliberação:** `archived_at` (arquivar/desarquivar pelo autor ou OWNER) em vez de estados extras; publicada = tem ao menos uma rodada não-DRAFT; rascunho sem rodada aberta é privado. Excluir de fato só rascunho sem rodada publicada; publicada se arquiva (preserva histórico e resultados).

**Quem pode:**

| Ação | Autor | OWNER | Outro MEMBER | GUEST |
|---|---|---|---|---|
| Criar deliberação | — | sim | sim | não |
| Editar rascunho / abrir rodada | sim | não edita texto alheio | não | não |
| Votar | sim (se elegível) | sim (se elegível) | sim (se elegível) | não |
| Fechar rodada | sim | sim | não | não |
| Publicar outcome | sim | sim | não | não |
| Arquivar deliberação publicada | sim | sim | não | não |
| Ativar/desativar plugin | — | sim | não | não |
| Criar/editar templates (fatia B) | — | sim (membros depois, se fizer sentido) | não | não |

*(“OWNER não edita texto alheio” é uma escolha de moderação: o OWNER pode arquivar, que é o botão seguro; edição de conteúdo é sempre do autor. Se moderação exigir mais, entra como decisão explícita.)*

### 3.4 Métodos, respostas e apuração (v1)

Todos os métodos compartilham a mesma casca (deliberação/rodada/eleitorado/outcome) e mudam apenas a **validação da resposta**, o **formato do resultado** e a **UI de voto**. A config é um JSON pequeno, validado por método; o servidor rejeita chaves extras.

| Método (engine) | Tipos embutidos v1 | `response` | Regras de validação | Apuração (`result`) |
|---|---|---|---|---|
| `POSITION` | **Sense check**, **Advice**, **Gradients** | `{option: key, reason?: string}` | `option` ∈ opções; motivo obrigatório quando a opção/template exigir (advice/objeção etc.); tamanho limite (ex.: 1.000) | Contagem por opção; total; lista de motivos (autor, opção, texto) |
| `CHOOSE` | **Choose** | `{choices: key[]}` | mínimo/máximo (config), sem duplicata, todas ∈ opções | Contagem por opção; % das seleções; total de votos e seleções |
| `SCORE` | **Score** | `{scores: {key: int}}` | todas as opções presentes; inteiro `min..max` (ex.: 0–10) | Soma, média e nº de votantes por opção; ordenação por média |
| `ALLOCATE` | **Allocate** | `{points: {key: int}}` | inteiro ≥ 0; soma ≤ `budget` | Total de pontos; % dos pontos distribuídos; média entre quem deu > 0; nº de apoiadores |
| `RANK` | **Rank** | `{order: key[]}` | permutação completa das opções (v1), sem duplicata | Pontos `n..1` por posição; % dos pontos; média; votantes; ordenação |

- **Sem voto “em branco”** na v1: abstenção é não votar (coerente com Loomio, onde não há opção embutida de abstenção em polls; e com o snapshot de eleitores).
- **Resultado só depois de fechar.** A apuração é feita no fechamento (lendo os ballots da rodada) e gravada em `result jsonb` junto de `closed_at`; a leitura do resultado é a leitura desse snapshot. Isso evita a pergunta "como agregar ballots de outros membros durante a votação sob RLS?" e casa com o comportamento que os Quadros já têm.
- **Fora da v1 (e por quê):**
  - *Majority / Proposal clássico* — é só um `POSITION` com 2–3 opções e, no máximo, um campo de regra (`quorumPct`, `supportPct`). Barato de acrescentar na fatia B, junto com o cálculo de “atingiu” (o resultado continua sendo leitura, não aplicação).
  - *STV* — engine de apuração por rodadas (cota Droop/Hare, sobra, eliminação, empates). Melhor lugar é a eleição que Governança já tem, como extensão, com auditoria e exportação de cédulas; dentro do plugin vira uma promessa grande demais para o ganho.
  - *Time poll / Event* — é agenda e calendário (fusos, convites `.ics`, RSVP); o OrgMap já tem Reuniões e calendário. Combina como extensão de Reuniões; não como motor de deliberação.
  - *Question round / Opt-in* — Question round é conversa estruturada (o OrgMap tem comentários/etapa `CLARIFY`); Opt-in é um `CHOOSE` com mínimo = máximo = 1. Não merecem engine próprio.
  - *Consent / Consensus* — já existem (ou têm lugar) em Governança/O2; duplicar criaria duas semânticas de objeção/bloqueio.
- **Texto do resultado vs. decisão:** o resultado é uma leitura calculada; o **outcome** é um texto humano publicado por autor/OWNER. Não há veredito automático que “aprova” nada, mesmo em Majority na fatia B — o máximo é o `result` trazer os números e um helper de leitura (“quórum atingido?”, “maioria?”). Isso mantém o plugin fora do negócio de decidir acordos.

---

## 4. Banco, RLS e autorização

Tudo abaixo é um **esboço de desenho**, não SQL final. O padrão a copiar está em `947_collaboration.sql` (políticas de settings e owner) e `973_collaboration_workshop_rounds.sql` (políticas de escolhas e de rodada, grants por coluna, checagem do plugin ativo).

### 4.1 Policies (esboço)

- **`deliberation_settings`**: `SELECT` para o tenant; `INSERT`/`UPDATE(enabled)` apenas quando o membro atual (`orgmap.deliberation_member_id`) é `OWNER` ativo (`EXISTS (SELECT 1 FROM members m WHERE … m.org_role='OWNER' AND m.member_type='MEMBER' AND m.status='ACTIVE')`), espelhando `collaboration_settings`. `GRANT SELECT, INSERT, UPDATE(enabled)`.
- **`deliberations`, `deliberation_rounds`, `deliberation_templates`**: `USING`/`WITH CHECK` de tenant + plugin ativo (`EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = <tabela>.organization_id AND s.enabled)`) + membro ativo `MEMBER`. Rascunho: a policy pode exigir `created_by = member atual` para linhas `DRAFT`, ou o serviço filtra; recomendo a policy (defesa em profundidade), como o collaboration faz com DM.
- **`deliberation_round_voters`**: leitura permitida a quem é eleitor daquela rodada (policy com `EXISTS` do próprio `member_id` = GUC) — isso permite ao servidor contar elegíveis e, depois, mostrar “quem falta votar” para os próprios eleitores; escrita apenas no ato de abertura (pelo mesmo caminho do servidor, com policy que exige round `DRAFT` → `OPEN` no mesmo comando ou `SELECT` do dono). Se preferir simplicidade máxima na v1, a inserção pode ficar coberta pelo `WITH CHECK` do round ao abrir — mas o desenho de referência é o snapshot via `INSERT … SELECT`.
- **`deliberation_ballots`**:
  - `SELECT` próprio: `member_id = current_setting('orgmap.deliberation_member_id')` e existe voter row;
  - `SELECT` de todos quando a rodada está `CLOSED` **e** quem consulta é eleitor (para a apuração/leitura pós-fechamento);
  - `INSERT`/`UPDATE`/`DELETE` só da própria linha, só com round `OPEN` e `closes_at` ainda no futuro, e com voter row; `GRANT SELECT, INSERT, UPDATE(response, version), DELETE`.
  - Anonimato (fatia B, se existir) **não pode** ser um flag em cima dessa tabela: exige armazenamento sem vínculo de membro (ex.: recibos/participação em tabela separada), porque a coluna `member_id` já está lá. Por isso fica fora da v1.
- **`deliberation_outcomes`**: leitura para membro ativo/elegível (tenant+enabled); escrita via serviço (autor ou OWNER); `GRANT SELECT, INSERT, UPDATE(content, content_rich, review_at, version)`.
- **Todas**: `ENABLE ROW LEVEL SECURITY`, `FOR orgmap_app`; FKs compostas; nunca trigger de bypass; o GUC `orgmap.deliberation_member_id` é setado em `scope.authorize` como em collaboration (`SELECT set_config('orgmap.collaboration_member_id', …)`), e a limpeza/rollback acompanha a transação do tenant.

### 4.2 Serviço e tenant

- `scope(mode, owner)`: rejeita `GUEST`, exige `member_type === 'MEMBER'`, seta `orgmap.deliberation_member_id`; `owner=true` para toggle de plugin e para quem controla rodada/arquivamento (OWNER). `core.tenant(request, scope, handler)` já dá lock da organização, CSRF/Origin, idempotência e `If-Match`/versão onde aplicável.
- Leitura e escrita usam o mesmo `ctx.c` da transação; nenhum pool paralelo, nenhum SQL cruzado em tabelas de Governança/Structure. Consultas às tabelas de fundação (`members`, `organizations`) seguem o que os outros módulos já fazem (tenant-scoped).
- `If-Match`/`version` nas mutações de deliberação/rodada/outcome; `409 VERSION_CONFLICT` em concorrência; ballot é upsert natural por `(organization_id, round_id, member_id)` (idempotente) com o lock da rodada garantindo o prazo.
- Para público restrito/círculo (fatia B), a resolução de quem são os membros do círculo deve vir de uma **porta de Structure** (ex.: um `listCircleMemberIds`/`membershipReasons` já existente em `FoundationStructurePort`/`StructurePorts`), não de um JOIN direto em `circle_memberships` dentro do módulo de deliberação. Na v1 (público = organização inteira) não há essa dependência.

### 4.3 Limites e capacidades

- Título ≤ 200; descrição rica validada por `packages/content` com texto plano derivado; opções ≤ 30; rótulo de opção curto; motivo ≤ 1.000; `config` por método com chaves fechadas; no máximo uma rodada não fechada por deliberação; sem reabertura; sem edição de método/opções após `OPEN`.
- Datas/horas em UTC no banco; exibição no fuso da organização (`organizations.time_zone`/preferências); `closes_at` é instante, não data local.
- `result` é derivado de ballots e opções e nunca aceito de fora; o servidor recalcula ao fechar.

---

## 5. Integração com o resto do OrgMap

### 5.1 Servidor e composição

- Novo `server/modules/deliberation/` (`plugin.ts`/`index.ts`, `domain.ts`, `service.ts` ou equivalente, `ports.ts`, test-runner próprio) seguindo o desenho dos outros módulos. `createDeliberationModule()` entra na lista `plugins` de `createOrgMapIntegration` em `server/integration/index.ts`.
- **Settings/ativação:** `GET /api/v1/organizations/:organizationId/deliberations/plugins` → `{enabled: boolean}`; `POST …/deliberations/settings` `{enabled: boolean}` só OWNER (e RLS). (Nomes exatos podem ser `…/deliberation/…` no singular; o importante é ficar fora de `/collaboration`.)
- **Rotas do recurso (v1):** todas sob `/api/v1/organizations/:organizationId/deliberations`:
  - `GET /` (lista; filtros: abertas, encerradas, minhas, arquivadas; paginação por cursor no padrão da casa);
  - `POST /` (criar rascunho: título, contexto rico, tipo/método e config/opções iniciais; ou criar direto com a primeira rodada DRAFT);
  - `GET /:id` (detalhe: contexto, rodada atual, meu voto, se já fechada o resultado/outcome);
  - `PATCH /:id` (título/contexto enquanto rascunho; arquivar/desarquivar via campo ou rota dedicada);
  - `POST /:id/rounds` (adicionar rodada DRAFT; na v1 a UI usa para a rodada única);
  - `POST /:id/rounds/:roundId/open` (abrir: congela config, materializa voters, define prazo);
  - `POST /:id/rounds/:roundId/close` (fechar: autor/OWNER; congela `closed_at` + `result`);
  - `PUT /:id/rounds/:roundId/ballot` (registrar/alterar voto; corpo `response`; só OPEN e dentro do prazo);
  - `DELETE /:id/rounds/:roundId/ballot` (retirar voto enquanto OPEN);
  - `POST /:id/rounds/:roundId/outcome` ou `PUT` (publicar/editar outcome; só CLOSED; autor/OWNER);
  - `GET /:id/rounds/:roundId/results` (opcional se o detalhe já devolve; quando CLOSED).
  - Sempre: allowlists de body (como `body(request, [...])` nos outros módulos), schemas de resposta, idempotência/versão, `409/403/404` coerentes.
- **Portas:** na v1, o módulo consome só `core` (tenant, `publishNotification`, `organizationSettings` se precisar de fuso). Expõe, opcionalmente, uma porta de leitura para outros módulos (ex.: `getDeliberationSummary`) e o adapter de registry. Para a fatia C, consome uma porta de Governança para promoção e uma de Structure para círculos.
- **Registry:** registrar `deliberation` (`ResourceAccessPort`): `authorize` (read/follow; comment/attach só se adotarmos comentários/anexos), `lookup` (título + destino `/deliberations/:id`), `notificationEligible`, `search` (título/descrição), `notificationMail` opcional. Como o gate é plugin-style (não `ModuleScope`), o próprio adapter checa o `enabled` (ou envolve com um wrapper equivalente ao `availableAdapter`). Isso habilita notificação com link e, de graça, busca/mention no futuro.
- **Notificações:** acrescentar `DeliberationOpened` e `DeliberationOutcomePublished` (e, na fatia B, `DeliberationVoteReminder`) em `packages/contracts/notifications.ts`, no catálogo `notificationEvents` de `server/modules/platform/catalog.ts`, nas cópias de `notification-presentation.ts` (8 locales) e no mapa `paths` → `/deliberations/…`; publicar via `core.publishNotification` com `ref:{type:'deliberation', id}`, `recipients` = eleitores (`nominal: true`). O adapter de registry resolve `lookup`/destino. Enviar no máximo uma notificação por evento de abertura/outcome (evitar spam em organizações grandes; o texto é do template existente).
- **Comentários/anexos:** fora da v1. O contexto rico já aceita links/menções; se o produto pedir conversa dentro da deliberação, registra-se o adapter de comentários (`createCommentThreadPort` já é usado por outros módulos) ou se usa `ResourceAccessPort` com `comment`/`attach` e os blobs da plataforma. Decidir na fatia B.
- **Exportação:** a v1 não precisa de export; se necessário, entra como `exportKinds` no adapter do registry (reaproveita jobs/workbook existentes). O histórico/resultado já fica no banco.
- **Teardown e exclusão:** acrescentar todas as tabelas `deliberation_*` às funções de inventário de teardown/exclusão (o mesmo mecanismo do bloco final de `973_collaboration_workshop_rounds.sql`) e garantir que a exclusão de organização e os testes de lifecycle as esvaziem. Isso não é opcional: sem isso, os testes de exclusão/lifecycle acusam sobra de tenant.
- **Migrations:** arquivo(s) aditivos `\d{3}_deliberation_*.sql`, com RLS/grants já no mesmo arquivo; seguir o fluxo de revisão vigente (o estado atual tem baselines/atestações revisados e um plano em `server/src/migration-plan.ts` com ordem explícita para os 999). Em concreto: combinar com quem mantém migrations o prefixo/ordem e o checkpoint revisado antes de escrever SQL; rodar os testes de plano de migrations (instalação nova + upgrade) e o test-runner do módulo em PostgreSQL isolado.

### 5.2 Interface

- **Feature nova** `web/src/features/deliberation/`: `metadata.ts` com `{ id: 'deliberation', module: 'platform', label: 'Deliberações', matches: path => path === '/deliberations' || path.startsWith('/deliberations/'), collapseSidebar: … }`, `Component` carregado por `deferredFeature(() => import('./deliberation'))` em `web/src/features/registry.ts`. Manter o padrão de metadata leve separado do chunk pesado (o histórico recente reduziu bundle inicial assim).
- **Rotas:** `/deliberations` (lista + filtros), `/deliberations/new` (assistente de criação: tipo → título/contexto → opções → regras → revisão), `/deliberations/:id` (detalhe: contexto, cartão da rodada com voto, resultado e outcome). A lista e o detalhe devem funcionar a 390 px, com estados vazios/erro/carregando — seguir os componentes e tokens Maré, não criar botão/modal/nav paralelos.
- **Navegação:** a entrada “Deliberações” aparece na rail só quando o plugin está ativo. O padrão de `PluginLinks` busca `/collaboration/plugins`; para deliberação, ou se estende esse componente com um segundo fetch `/deliberations/plugins`, ou se cria um `DeliberationLinks` irmão. A rota não deve renderizar conteúdo quando o plugin está desligado (o servidor responde 403/`MODULE_DISABLED`; a UI mostra o estado indisponível genérico).
- **Configurações → Plugins:** hoje `/plugins` é `web/src/features/collaboration/Settings.tsx`, com três cards fixos. Para não acoplar features, o desenho limpo é promover a página a uma composição de shell (ex.: um componente de página em `web/src/features/platform/` ou `web/src/` que renderiza `<CollaborationPlugins/>` e `<DeliberationPlugin/>`), cada feature exportando seu bloco de cartões e consumindo sua própria API de settings. Se o custo disso assustar na primeira fatia, a alternativa mínima é o `Settings.tsx` renderizar um slot importado de deliberação — funciona, mas é dívida de acoplamento explícita.
- **i18n:** criar `messages.ts` + `messages/*.ts` nos oito locales para a feature nova (títulos, rótulos de método, estados, erros, descrições de opção, botões, acessibilidade); atualizar `primaryPages`/breadcrumbs em `web/src/App.tsx` com “Deliberações”; as mensagens de erro do servidor continuam por código (o cliente formata). Textos autorais (título, contexto, opções, outcome) nunca são traduzidos.
- **Tema/organização:** usar tokens Maré e tema da organização (nada de cor fixa); editor de contexto com o `RichTextEditor` compartilhado e leitura com `RichTextView`; estados de voto e resultado com barras simples (sem gráficos novos complexos) e números tabulares.
- **Sem**: realtime/Yjs, comentários, anexos, notificações push, app mobile dedicado na v1.

### 5.3 Mapa de arquivos que mudam

| Área | Arquivo/feature | Mudança |
|---|---|---|
| Migrations | `server/migrations/…_deliberation_*.sql` + `server/src/migration-plan.ts` | Tabelas, RLS, grants, inclusão no plano/atestação revisada e no inventário de teardown |
| Servidor | `server/modules/deliberation/*` (novo) | Domínio, validação, apuração, rotas, test-runner |
| Composição | `server/integration/index.ts` | `createDeliberationModule()` na lista de plugins; adapter de registry; (opcional) portas |
| Notificações | `packages/contracts/notifications.ts`, `server/modules/platform/catalog.ts`, `notification-presentation.ts`, `web/src/features/platform/messages.ts` | Union de eventos, catálogo, cópias em 8 locales, destinos |
| Shell/rotas web | `web/src/features/registry.ts`, `web/src/App.tsx` | Feature registrada, breadcrumb/nav, `/plugins` composto |
| UI web | `web/src/features/deliberation/*` (novo), `web/src/features/collaboration/Settings.tsx` (ou página de plugins promovida) | Lista, criação, detalhe, voto, resultado, outcome, cartão de plugin, i18n, testes |
| Testes | `tests/server/deliberation*.test.ts`, test-runner do módulo, `web/tests` + testes próximos | Isolamento de tenant, RLS, plugin on/off, prazos, validação por método, apuração, lifecycle |
| Docs | `docs/…`, README do módulo | Como ativar, o que não faz, limites (sem reabrir, resultados após fechar etc.) |

---

## 6. Recortes, alternativas e custo

### 6.1 Caminhos possíveis (e por que ficar com o A)

| Caminho | Como seria | Custo | Risco | O que não resolve |
|---|---|---|---|---|
| **A. Plugin próprio (`deliberation`)** *(recomendado)* | Módulo novo com settings/tabelas/RLS/rotas próprias; UI própria; `/plugins` composta | Médio (várias frentes: RLS, motor, UI, i18n, notificações) | Médio, mas isolado: erro fica no módulo novo; nada de governança é tocado | Discussão/anexos (linkar Base/Canais), decisão formal (Governança), agenda (Reuniões) |
| **B. 4º sub-plugin de collaboration** | `enabled` ganha `'deliberation'`, lógica dentro de `server/modules/collaboration` (ou tabelas lá), UI dentro da feature collaboration | Menor no começo (reusa settings/gate/plugin page) | Alto acoplamento: módulo `collaboration` já é enorme e é dono de chat/pages/boards; CHECK/array e RLS dependem de uma tabela de outro domínio; naming “collaboration” fica errado | Nada de conceitual; e cria dívida: separar depois exigiria migrar dados/rotas |
| **C. Novo tipo/kind em `gov_proposals`** | `CONSULTATION` com workflow reduzido, sem apply; ou tabelas de votação no módulo governance | Baixo para o CRUD inicial (reusa propostas/rodadas) | Muito alto: contamina máquina de estados, política, eleitorado, objeções, aplicação, snapshots e ACL de governança; conceitos não batem | Não resolve a diferença conceitual; mistura decisão formal com consulta e vira dívida de produto |

O caminho **A** é o único que honra “é outro tipo de coisa” sem criar dívida estrutural. O **B** é tentador pela tela de plugins pronta, mas você pagaria em acoplamento exatamente onde o OrgMap está mais sensível (RLS e dono de dados).

### 6.2 Fatias recomendadas (caminho A)

**Fatia A — núcleo do plugin** (recomendada para começar)

- **A1 · Servidor + banco (base de tudo):**
  - migration com settings, deliberações, rodadas, voters, ballots, outcomes; RLS/grants; inclusão no plano revisado e no inventário de teardown;
  - módulo `deliberation`: endpoints de settings/plugin, CRUD de deliberação, abrir/fechar rodada, ballot, outcome; `scope` com `GUEST` fora e GUC `orgmap.deliberation_member_id`;
  - validação e apuração de `POSITION` (Sense check, Advice, Gradients), `CHOOSE`, `SCORE`, `ALLOCATE`, `RANK`; `result` congelado; prazos e locks;
  - testes de servidor em PG isolado: duas organizações, RLS (voto próprio, rascunho alheio, voter snapshot), plugin desligado → 403/RLS, desligar/religar preserva dados, prazo após lock, ballots inválidos, autor/OWNER, idempotência/versão, teardown.
- **A2 · Interface + ativação:**
  - feature `deliberation` (lista, assistente de criação, detalhe com voto/resultado/outcome), metadata/registry/App e i18n nos 8 locales;
  - cartão “Deliberações” em `/plugins` com confirmação/impacto (padrão do cartão de collaboration);
  - entrada de navegação visível só com o plugin ativo; rota bloqueada quando desligado;
  - testes web (modelos/componentes/rotas) + verificação visual em desktop e 390 px com dados sintéticos.
- **A3 · Acabamento que fecha o ciclo:**
  - notificações `DeliberationOpened`/`DeliberationOutcomePublished` (eventos + catálogo + copy 8 locales + adapter de registry lookup/notificationEligible);
  - README do módulo e página de ajuda curta (como ativar, como funciona cada tipo, o que não faz);
  - varredura de acessibilidade/teclado e revisão de textos da UI.

**Tamanho:** A1 é o grosso (migrations/RLS + motor + testes); A2 é comparável em esforço de UI/i18n; A3 é menor. No total, um plugin médio. **Não inclui** templates custom, público restrito, anônimo/pesos/quórum, comentários/anexos, STV, Time poll/Event, promoção à Governança, nem worker de lembrete de revisão.

**Critérios de pronto de A (o que precisa passar para dizer “funciona”):**

1. Como membro de uma organização com o plugin ativo, crio uma deliberação do tipo Sense check, abro, voto, vejo que meu voto não aparece para outro membro antes de fechar, altero meu voto enquanto aberto e, após fechar (manual ou pelo prazo), vejo o resultado correto; publico o outcome e outro membro elegível o vê com a data.
2. Score/Allocate/Rank/Choose obedecem validações (soma do orçamento, nota fora da faixa, ordem incompleta, limite de escolhas) e a apuração confere com casos calculados à mão.
3. Plugin desligado: API responde `403 MODULE_DISABLED`, RLS não devolve linhas, a entrada some da navegação; religar restaura dados e acesso. Outra organização não vê nada (RLS/tenant).
4. Rascunho de outra pessoa não é legível; `GUEST` não participa; membro suspenso não vota; eleitor que entrou depois da abertura não vota (não está no snapshot).
5. Fechar uma rodada após o prazo não aceita voto atrasado (rollback + erro); fechar duas vezes é idempotente e não muda `result`.
6. `npm run typecheck`, `npm run build`, testes web e test-runner do módulo passam; testes de migração/plano (instalação nova + upgrade) passam; exclusão de organização não deixa linhas `deliberation_*`.
7. A tela funciona a 390 px e desktop, nos 8 locales da UI nova, com editor de contexto usando o componente compartilhado e sem cores fixas fora do tema.

**Fatia B — tipos personalizados e regras** (depois de A, conforme demanda):

- templates por organização (CRUD com snapshot; admin pode habilitar membros para criar, como no Loomio), presets extras de `POSITION` (`Majority`, `Proposal clássico`) com `quorumPct`/`supportPct` de leitura;
- público `SELECTED` (escolher membros) e, via porta de Structure, `CIRCLE`; a tabela `deliberation_round_voters` já é o encaixe;
- quórum e requisitos de apoio; resultados visíveis para todos/motivos restritos;
- anônimo (exige tabela/desenho sem `member_id`, pois o voto não pode ser vinculável) e pesos de voto (só se a política pedir; anônimo e peso não combinam);
- lembretes (“faltam X horas”) e lembrete da data de revisão (worker/dispatcher no padrão do `governance-consent`, com entradas em `createPlatformWorker`/`createIntegratedDispatcher` — custo de infraestrutura real, não é só um campo de data);
- comentários/anexos (adapter de comentários/blob da plataforma) se “discutir dentro da deliberação” for requisito.

**Fatia C — vizinhos** (fora do plugin, em paralelo ou depois):

- **Governança:** STV como método de contagem da eleição existente (`ELECTION`), com auditoria/exportação de cédulas; outcome com data de revisão no registro de propostas, se fizer sentido para o fluxo formal; “promover” uma deliberação para proposta de governança via porta (o plugin guarda `deliberation_promotions` sem FK cruzada; o fluxo escolhe círculo/tipo e cria rascunho de proposta com contexto copiado).
- **Reuniões:** Time poll (disponibilidade) e Event (presença, `.ics`, RSVP) como extensão do calendário/agendamento existente, não como métodos do plugin de deliberação.
- **Discussão:** a deliberação nasce com contexto rico e pode apontar para uma página/canal; não precisa de fórum próprio.

---

## 7. Riscos e armadilhas (o que eu vigiaria na implementação)

1. **Colisão de vocabulário.** “Proposta” já é Governança; “voto” já é rodada de Governança; “rodada” já é Quadros. Usar `deliberation_*` no banco, “Deliberações” na UI e nomes de métodos explícitos (evitar rótulos genéricos como “Proposta 1”).
2. **RLS de ballot e agregação.** Não tentar calcular resultados em tempo real lendo ballots alheios sob política own-only. Fechar → snapshot `result` é mais simples e mais seguro; se um dia quiser ao vivo, desenhar um agregado com função/objeto próprio, não afrouxar a policy.
3. **Gate duplicado.** Toda rota e toda policy precisam checar o plugin (API → `MODULE_DISABLED`; RLS → `enabled`). Testar desligar com dados existentes e religar; não apagar nada.
4. **Lifecycle/teardown.** Tabelas novas fora das funções de inventário fazem os testes de exclusão de organização falharem ou deixam lixo. Seguir o bloco final de `973` e rodar a suíte de lifecycle/migrations.
5. **Uniões fechadas.** `NotificationEvent` é união fechada (contrato + apresentação + catálogo + i18n); `ModuleName` também. O desenho escolhido (gate próprio, UI com `module: "platform"`) evita a segunda; a primeira é trabalho inevitável se houver notificação.
6. **`/plugins` acoplado.** Hoje a tela mora dentro de `collaboration/Settings.tsx`. Se a deliberação for pendurada ali sem cuidado, vira dependência cruzada de features; planejar a página de plugins composta (ou aceitar explicitamente a dívida).
7. **Migration review.** O regime atual tem plano/atestações revisados; um arquivo novo não é “só jogar o SQL”. Combinar o fluxo antes de codar; não alterar migrations aplicadas.
8. **Anônimo não é flag.** `member_id` no ballot impede anonimato real. Se for requisito futuro, desenhar agora o caminho (ex.: tabela de recibos/participação separada) para não ter que migrar dados depois; na v1, não prometer.
9. **Prazos e locks.** Checar `now` depois de obter o lock da rodada; um voto atrasado deve dar rollback em tudo (ballot não fica).
10. **Escopo do outcome.** Outcome não aplica nada e não vira decisão de governança sozinho. Deixar isso explícito na UI (“resultado publicado; para mudar um acordo, abra uma proposta de governança”) para não confundir as pessoas nem criar expectativa de efeito jurídico/organizacional.

---

## 8. Perguntas em aberto (decisões que eu não tomei sozinho)

1. **Nome visível:** “Deliberações” é o favorito; alternativas: “Consultas”, “Decisões”, “Enquetes”. O rótulo da unidade (pauta/rodada/resultado) também precisa combinar com o vocabulário da organização (o OrgMap tem `vocabulary.circle/role/member`; dá para adicionar termos depois).
2. **Quem cria:** todos os `MEMBER` ativos (recomendado, é o que “vários membros” sugere) ou só OWNER/papéis específicos? Quem aprova publicação?
3. **Público já na v1:** organização inteira basta, ou já precisa entregar “só estas pessoas”/“este círculo” no primeiro recorte? (A tabela de voters já está pronta para os dois, mas o port para círculo é trabalho extra.)
4. **Tipos:** os presets embutidos (Sense check, Advice, Gradients, Choose, Score, Allocate, Rank) bastam para iniciar, ou “diferentes tipos de propostas” significa já ter tipos como “orçamento”, “política”, “eleição” com campos próprios? (Minha leitura: o tipo é a combinação método + textos; campos específicos de domínio, se existirem, são um segundo produto.)
5. **Resultado:** só depois de fechar (recomendado, alinha Quadros) ou precisa de acompanhamento ao vivo?
6. **Prazo:** obrigatório ou opcional? (recomendo opcional, com default sugerido de 7 dias.)
7. **Outcome:** sempre texto humano (recomendado) ou Majority/Quórum já exige um veredito automático no resultado?
8. **Discussão:** a deliberação precisa de comentários/anexos próprios ou basta o contexto rico com links para Base/Canais? (Recomendo a segunda na v1.)
9. **Horizonte:** anônimo, pesos, quórum e lembretes são requisitos reais de alguma organização ou ficam em “se pedir”? (Muda o desenho do ballot e o custo de workers.)
10. **Promoção:** “promover para proposta de governança” é desejado já ou fica manual (copiar contexto/abrir Nova proposta) até o uso provar que vale?
11. **Escala:** qual o porte típico de organização (dezenas/centenas/milhares de membros)? Isso define se o snapshot de eleitores por rodada precisa de cuidado extra de volume.
12. **Moderação:** OWNER pode arquivar deliberação publicada de outra pessoa? (Recomendo sim; editar não.)

---

## 9. Fontes internas consultadas (para quem for implementar)

- Arquitetura e mapas: `docs/architecture.md`, `server/README.md`, `web/README.md`, `docs/testing.md`, `docs/colaboracao/README.md`.
- Plugins de collaboration: `server/migrations/947_collaboration.sql`, `server/modules/collaboration/index.ts` (`enabled`, `requireEnabled`, `scope`, settings), `web/src/features/collaboration/{metadata.ts,Settings.tsx,PluginLinks.tsx}`, `web/src/features/registry.ts`, `web/src/feature-contract.ts`.
- Rodadas de Quadros: `server/migrations/973_collaboration_workshop_rounds.sql`, `server/modules/collaboration/workshop-rounds.ts`.
- Governança: `server/modules/governance/domain.ts`, `server/modules/governance/plugin.ts`, `server/modules/governance/ports.ts`, `server/modules/governance/STATUS.md`.
- Tenancy/RLS/módulos: `server/src/runtime.ts`, `server/src/app.ts` (bootstrap e `modules`), `server/modules/administration/domain.ts` e `schemas.ts` (settings), `server/migrations/001_foundation.sql`, `server/migrations/100_governance.sql` (padrão de policies só-tenant em `gov_*`).
- Composição/notificações/registry: `server/integration/index.ts` (`createIntegrationEnvironment`, `createOrgMapIntegration`, `availableAdapter`, `registerResourceAdapter`, `createCommentThreadPort`), `server/modules/platform/ports.ts` (`ResourceAccessPort`, `ResourceRegistry`), `packages/contracts/notifications.ts`, `server/modules/platform/{notification-presentation.ts,catalog.ts}`, `server/modules/goals/notifications.ts` (exemplo de uso).
- Migrations/lifecycle: `server/src/migration-selection.ts`, `server/src/migration-plan.ts`, `server/migrations/997_collaboration_protected_rows.sql`, `server/migrations/999_collaboration_webhooks_whole_content.sql`, bloco de teardown em `973`.
- Inventário Loomio que originou esta investigação: [`index.html`](index.html), [`data.js`](data.js), [`README.md`](README.md) desta pasta.
