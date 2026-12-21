# Loomio — inventário de decisão e integração como plugin no OrgMap

Pesquisa pública sobre o Loomio (docs 3.19.0, guias, código-fonte AGPL e grupo de demonstração), feita em **18/12/2026**, com dois artefatos:

1. **SPA de inventário** — [`index.html`](index.html): a plataforma inteira em 5 camadas, os 16 mecanismos de decisão com protótipos interativos e prints oficiais, os 5 processos guiados, a matriz de encaixe e a leitura preliminar para o OrgMap.
2. **Investigação de arquitetura** — [`integracao-plugin.md`](integracao-plugin.md): como um plugin de deliberação poderia viver no OrgMap, separado das propostas de governança existentes — domínio, modelo de dados, RLS, portas, UI, fatias de implementação, custo/risco e perguntas em aberto.

## Abrir a SPA

```sh
open docs/pesquisas/loomio-2026-12-18/index.html
# ou, se preferir servir localmente:
python3 -m http.server 8791 --directory docs/pesquisas/loomio-2026-12-18
# http://127.0.0.1:8791/index.html
```

É HTML + CSS + JavaScript sem dependências externas, exceto a fonte Manrope e as imagens locais. Hash routing:

- `#/` — visão geral, gramática do Loomio e mapa da plataforma
- `#/metodos` — os 16 mecanismos (Propostas, Enquetes, Tempo & presença); `#/metodos/<id>` abre o protótipo, prints, regras e encaixe
- `#/processos` — os 5 processos guiados; `?p=consent|advice|simple…`
- `#/plataforma` — inventário dos 49 recursos em 5 camadas (prints e notas por área)
- `#/orgmap` — matriz de encaixe, recortes de plugin e sequência sugerida
- `#/fontes` — fontes, limites e método

Os protótipos rodam 100% no navegador com votos fictícios. A apuração ilustrativa do STV segue Scottish STV com cota Droop; não substitui a apuração oficial do Loomio.

## O que a investigação conclui (resumo)

- **Plugin próprio `deliberation`**, não extensão de Governança: tabelas `deliberation_*`, ativação em `deliberation_settings.enabled` (padrão dos plugins atuais, com RLS + `403 MODULE_DISABLED` + Configurações → Plugins), UI “Deliberações”.
- **Modelo**: `deliberation` (pauta + contexto rico + autoria + público) → `round` (método + opções + regras + prazo + estado) → `ballot` (uma resposta por membro elegível) → `outcome` (texto publicado + data de revisão). `template`/tipo é configuração salva; a rodada guarda snapshot.
- **Público v1**: snapshot dos membros ativos `MEMBER` da organização em `deliberation_round_voters` na abertura; sem `GUEST`; público restrito/círculo fica como extensão do mesmo schema.
- **Métodos v1**: posição (Sense check, Advice, Gradients) + Choose, Score, Allocate, Rank. STV fica em Governança (extensão da eleição existente); Time poll/Event em Reuniões; Consent/Consensus ficam fora para não duplicar Governança/O2.
- **Resultado só após fechar**, congelado em `result jsonb`; sem reabrir na v1. Outcome é texto humano; não aplica mudança nenhuma (não é decisão de governança).
- **Fatia A** (servidor/RLS + UI/plugin + notificações/i18n) é o começo recomendado; **B** cobre tipos personalizados e regras (público restrito, quórum, anônimo/pesos, lembretes); **C** cobre STV, Time poll/Event e promoção à Governança.
- **Não fazer**: 4º sub-plugin de collaboration (acopla domínios), novo kind em `gov_proposals` (contamina invariantes de governança), anônimo como flag em ballot com `member_id` (não é anônimo de verdade).

Detalhes, evidências de código, alternativas, riscos e critérios de pronto estão em [`integracao-plugin.md`](integracao-plugin.md).

## Fontes e limites

- Documentação oficial do Loomio (docs 3.19.0, nov. 2026), guias de processos, `how-it-works`, changelog.
- Código-fonte: `github.com/loomio/loomio` (AGPL-3.0), em especial `config/poll_templates.yml`, `config/discussion_templates.yml` e `config/locales/client.en.yml`.
- Grupo público de demonstração: `loomio.com/demo-cooperatives` (3 capturas próprias; as demais 68 vêm dos docs oficiais).
- OrgMap: leitura de `docs/` e do código em 18/12/2026 (governança, reuniões, quadros, canais, runtime/composição, migrations). Não é aceite de produto nem especificação.
- Não foi feito login, teste interno, compra de plano nem instalação auto-hospedada do Loomio.

## Estrutura da pasta

```
index.html            SPA (entrada)
styles.css            estilos da SPA
data.js               conteúdo do inventário (métodos, processos, plataforma, encaixe, fontes)
app.js                rotas, protótipos, apuração, lightbox
assets/               fonte Manrope, logos Loomio e OrgMap
shots/                71 capturas (68 docs + 3 grupo demo)
integracao-plugin.md  investigação de arquitetura do plugin no OrgMap
README.md             este arquivo
```

## Verificação já feita

- `node --check data.js` e `node --check app.js` passaram.
- Teste de ponta a ponta via Chrome headless/CDP: voto e outcome em Sense check, motivo obrigatório em Consent, limite em Choose, Score, Allocate, Rank, Time poll, STV (13 cédulas → Ana e Bruno), Question round, lightbox, filtros da matriz e abas de processo — **0 erros de console**.
- Capturas de QA desktop e mobile geradas (scratch local, fora do repositório).

## Registro histórico de A1, A2 e A3

Consulte a [implementação de Deliberações no OrgMap](implementacao-orgmap.md) para as jornadas F0 a F5 na main atual.

O plugin **Deliberações** foi implementado no OrgMap, separado de Governança:

- **Servidor:** `server/modules/deliberation/` + migration `999_z_deliberation_core.sql` com atestado revisado (`reviewed/deliberation-core-999.json`); RLS própria, extensão das funções de teardown/exclusão, notificações `DeliberationOpened`/`DeliberationOutcomePublished` e adapter de registry (`deliberation`).
- **UI:** feature `/deliberations` (lista, criação, detalhe, voto, resultado, outcome), cartão em Configurações → Plugins, link na navegação e i18n em 8 locales.
- **Métodos v1:** `POSITION` (posição), `CHOOSE`, `SCORE`, `ALLOCATE`, `RANK`.
- **Testes que passaram:** `tests/server/deliberation.test.ts` (2/2), `tests/server/migration-plan.test.ts` (16/16), `tests/server/organization-deletion-catalog.test.ts` (10/10), `npm run test:foundation-migrations` (5/5), `tests/server/notification-presentation.test.ts` (4/4), `web/tests/deliberation-messages.test.ts` (2/2), `web/tests/deliberation-feature.test.tsx` (1/1), `npm run typecheck` e `npm run build`.
- **Fora da v1:** templates customizados, público restrito/círculo, anônimo/pesos/quórum, lembretes, comentários/anexos próprios, STV, Time poll/Event e promoção à Governança.

Desenho de produto aprovado: [`desenho-deliberacoes.md`](desenho-deliberacoes.md) · jornadas e user steps (fase 0): [`jornadas-deliberacoes.md`](jornadas-deliberacoes.md) · plano de implementação: [`plano-implementacao.md`](plano-implementacao.md) · protótipo clicável: [`prototipo-orgmap/index.html`](prototipo-orgmap/index.html).

Detalhes de uso e limites em [`server/modules/deliberation/README.md`](../../../server/modules/deliberation/README.md).
