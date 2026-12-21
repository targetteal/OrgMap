# Jornadas e user steps — Deliberações

Fase 0 (diagnóstico e decisão), aprovada em 19/12/2026. O mapa fecha as jornadas e user steps antes de mexer no produto; o protótipo recebeu as peças P0 descritas em §6.

Base atual: protótipo clicável em [`prototipo-orgmap/`](prototipo-orgmap/index.html), plugin no branch `wip/deliberacao-historico` e eventos de notificação já existentes no servidor (`DeliberationOpened`, `DeliberationOutcomePublished`).

## 1. Modelo em uma página

### Atores

| Ator | Quem é | Pode |
| --- | --- | --- |
| **Autor** | Membro ativo que criou a deliberação | Editar rascunho, abrir, encerrar, publicar outcome, arquivar; votar se for elegível |
| **Owner** | Dono da organização | Encerrar, publicar outcome, arquivar, ativar/desativar plugin |
| **Elegível** | Membro ativo do destino (fotografado na abertura) | Votar, alterar/retirar voto enquanto aberta, ver resultado |
| **Observador** | Membro ativo da organização fora do destino | Ver a deliberação, acompanhar, ver resultado/outcome; não vota |
| **Visitante** | Sem sessão | Cai no login/registro e volta ao destino |
| **Sistema** | Plataforma | Notificações, prazo, bloqueio de voto vencido |

Fora: `GUEST`, contas de outra organização, pessoas de fora da organização.

### Estados

`Rascunho` → `Aberta` → `Encerrada` → `Outcome publicado` → `Arquivada`

- **Rascunho**: só o autor vê; não aparece em listas alheias nem posta card em Canais.
- **Aberta**: elegíveis votam e podem mudar o voto; prazo opcional.
- **Encerrada**: resultado congelado; voto bloqueado; sem reabertura na v1. Pode ser encerrada manualmente ou por prazo vencido.
- **Outcome**: texto "O que decidimos", publicado depois de encerrar; pode ser editado por autor/Owner.
- **Arquivada**: sai das listas principais; dados e link preservados.

### Visibilidade × elegibilidade

- **Quem vê**: todos os membros ativos da organização (mesmo modelo dos canais ligados a círculo).
- **Quem vota**: apenas o snapshot de membros ativos do destino (+ subunidades, se marcado) na abertura.
- O snapshot não muda se a estrutura/pessoas mudarem depois.
- Pessoa não elegível vê a página em modo leitura e entende por quê, sem formulário de voto.

## 2. Inventário de jornadas candidatas

Códigos: `P0` = primeira fatia; `P1` = logo depois; `P2` = depende de decisão/entidade futura.

### Chegada (como a deliberação encontra a pessoa)

| ID | Entrada | Ator | O que a pessoa quer | Hoje | Prio |
| --- | --- | --- | --- | --- | --- |
| J1 | Card em canal do Fluxer (Canais) | Elegível, observador | Ver o que é e votar sem sair da conversa | Protótipo tem card + painel lateral | P0 |
| J2 | Link compartilhado | Qualquer membro | Abrir a deliberação e votar ou ver resultado | Rota existe; protótipo não modela gate de login nem "copiar link" na aberta | P0 |
| J3 | Notificação no sino | Elegível, autor | Ser levado direto ao ponto de ação | Evento e copy existem; **clique é bloqueado pela allowlist do cliente** (ver §5) | P0 |
| J4 | E-mail de notificação | Elegível | Mesmo destino, a partir da caixa de entrada | Mesmo pipeline de J3; depende de preferências/canal | P0 |
| J5 | Página da unidade/área | Membro da unidade | Ver decisões abertas daquela parte da organização | Não existe entidade área; seletor já trata como unidade | P2 |
| J6 | Lista "Abertas agora"/catálogo | Membro | Descobrir pelo OrgMap o que está aberto | Protótipo tem faixa no catálogo | P0 |
| J7 | DM ou bot no Fluxer | Membro | Receber um lembrete/convite no DM | Não existe decisão de bot/DM | P2 |

### Criação

| ID | Entrada | Ator | O que a pessoa quer | Hoje | Prio |
| --- | --- | --- | --- | --- | --- |
| J8 | Catálogo → composer visual | Autor | Escolher formato, entender e lançar | Protótipo completo | P0 |
| J9 | A partir de mensagem no canal | Autor | Transformar uma discussão em deliberação | Protótipo completo (contexto citado) | P0 |
| J10 | Rascunho → retomar → abrir | Autor | Preparar com calma e abrir depois | Protótipo e backend | P0 |
| J11 | A partir de reunião/ata/página | Autor | Registrar uma decisão a partir de outro objeto | Não existe | P2 |
| J12 | Duplicar/reusar deliberação anterior | Autor | Repetir um formato já usado | Não existe | P2 |

### Participação

| ID | Entrada | Ator | O que a pessoa quer | Hoje | Prio |
| --- | --- | --- | --- | --- | --- |
| J13 | Votar pelo painel lateral do canal | Elegível | Votar mantendo a conversa à vista | Protótipo completo | P0 |
| J14 | Votar pela página da deliberação | Elegível | Votar pelo link/notificação | Protótipo completo | P0 |
| J15 | Votar após login (deep link) | Elegível | Abrir link sem sessão e votar | Não modelado no protótipo | P0 |
| J16 | Observar sem ser elegível | Observador | Entender a decisão e acompanhar | Só placeholder no protótipo | P1 |
| J17 | Alterar/retirar voto | Elegível | Mudar de posição antes de fechar | Protótipo e backend | P0 |
| J18 | Lembrete de voto para quem falta | Autor | Destravar participação antes do prazo | Não existe (backend expõe contagem) | P1 |

### Fechamento e retorno

| ID | Entrada | Ator | O que a pessoa quer | Hoje | Prio |
| --- | --- | --- | --- | --- | --- |
| J19 | Encerrar manualmente | Autor, Owner | Congelar o resultado com segurança | Protótipo (com confirmação) e backend | P0 |
| J20 | Encerrar por prazo | Sistema, autor | Resultado válido sem depender de alguém clicar | Backend trata prazo como encerramento efetivo; falta UX de consolidação | P0 |
| J21 | Publicar outcome | Autor, Owner | Contar o que foi decidido | Protótipo e backend | P0 |
| J22 | Ver resultado depois | Qualquer membro | Consultar o resultado/outcome via canal, link ou histórico | Protótipo mostra; falta histórico/arquivadas funcionais | P0 |
| J23 | Arquivar/desarquivar | Autor, Owner | Tirar da lista sem perder | Backend tem endpoint, sem UI no protótipo | P1 |

### Bordas

| ID | Situação | Comportamento esperado |
| --- | --- | --- |
| J24 | Plugin Deliberações desligado | Rotas/links respondem indisponível; dados preservados; cards em Canais ficam sem conteúdo sensível |
| J25 | Canais desligado | Deliberação continua funcionando standalone; vínculo de origem sem link acessível; ao religar, cards voltam |
| J26 | Pessoa muda de unidade/sai da org após abrir | Rodada não muda (snapshot); quem saiu não vota; quem entrou não vota |
| J27 | Autor não é Owner | Pode encerrar/publicar; Owner também pode |
| J28 | Destino sem elegíveis | Abrir é bloqueado com aviso e sugestão de incluir subunidades/trocar destino |
| J29 | Duas abas/edição concorrente | Segunda escrita recebe 409; UI recarrega o estado |
| J30 | Voto após prazo | Rejeitado; tela mostra encerrada por prazo |
| J31 | Link de outra organização / conta errada | Sem vazamento de título/conteúdo; volta ao login ou mostra indisponível |

## 3. Jornadas priorizadas (P0) com user steps

### J-A — "Nasceu no canal e vota sem sair da conversa"

**Para quem:** autor e elegíveis dentro de um canal do Fluxer.\
**Pré-condição:** plugins Deliberações e Canais ativos; canal pode estar ligado a uma unidade.

1. Na conversa, o assunto pede decisão. O autor clica **+ Deliberação** na barra do composer (ou **Criar deliberação a partir desta mensagem** no menu da mensagem).
2. Abre o painel lateral **Nova deliberação** com os 9 formatos; o contexto cita a mensagem de origem.
3. Escolhe um formato; o composer mostra "Como funciona" + prévia interativa; destino já vem com a unidade do canal (ou Organização inteira), prazo opcional.
4. Clica **Abrir votação**. O sistema cria a deliberação aberta, posta o **card** na conversa e notifica os elegíveis.
5. O elegível clica **Votar** no card. O painel lateral abre a deliberação (contexto, voto, "Sobre este formato").
6. Vota (posição, escolha, nota, pontos ou ordem), vê **Voto registrado**, pode **Alterar voto** enquanto aberta. O card passa a mostrar "Você votou: …".
7. Ao encerrar/publicar outcome (J-D), o card reflete status e resultado.

**Critério de pronto (protótipo):** com Canais ativo, o caminho acima funciona em um fluxo contínuo; rascunho não posta card; card mostra estado e voto da pessoa.

**Já existe:** protótipo completo; backend de criação/abertura/voto e notificação de abertura.\
**Falta confirmar:** canal real do Fluxer (o protótipo simula); comportamento com plugins desligados.

### J-B — "Alguém me mandou o link"

**Para quem:** membro da organização que recebe o link por chat, e-mail, documento ou mensagem.\
**Pré-condição:** rota `/deliberations/:id` pública para a organização (com sessão).

1. Quem compartilha abre a deliberação e clica **Copiar link**. O link contém `/deliberations/:id?organizationId=<org>` (origem absoluta, sem depender do canal).
2. Destinatário abre o link.
3. **Sem sessão:** cai no login/registro com retorno preservado (`orgmap.returnTo`); depois de entrar, aterra na deliberação.
4. **Conta sem acesso àquela organização / id inexistente:** tela segura "não disponível", sem título nem conteúdo.
5. **Membro observador:** vê contexto, estado e "quem vota"; se aberta, não aparece formulário de voto — aparece explicação do destino. Resultado só depois de encerrar.
6. **Membro elegível:** vota direto ou altera o voto.
7. **Deliberação encerrada:** quem abre pelo link cai no resultado + outcome.

**Critério de pronto (protótipo):** link aberto em aba anônima simula login → retorno à deliberação; estados elegível/observador/encerrada distintos; "Copiar link" visível também na deliberação aberta.

**Já existe:** backend de detalhe e rota; login já preserva `returnTo` no app.\
**Falta:** affordance de copiar link na aberta; modelar gate e observador no protótipo; testar deep link real.

### J-C — "Chegou pela notificação (sino ou e-mail)"

**Para quem:** elegíveis da rodada (e autor, quando aplicável).\
**Pré-condição:** eventos `DeliberationOpened` e `DeliberationOutcomePublished` já emitidos pelo módulo; preferências de notificação da plataforma.

1. Evento dispara notificação no sino para os elegíveis do snapshot; e-mail conforme preferência.
2. Sino mostra não lidas; clicar no item leva a `/deliberations/:id?organizationId=<org>`.
3. Sem sessão: login com retorno preservado.
4. Aterra na deliberação: se aberta, vê "Seu voto"; se outcome publicado, vê resultado + outcome em destaque.
5. Marcar como lida não vota; voltar depois mantém o estado.
6. Preferências do módulo "Deliberações" permitem silenciar app/e-mail por evento.

**Critério de pronto (protótipo):** simular um "sino" com 2 notificações (aberta e outcome) e provar o clique até a tela de ação; repetir o caminho por um "e-mail" mock.

**Gap real já identificado:** o servidor já gera destino `/deliberations/:id?organizationId=…` (`notificationDestination`), mas a allowlist do cliente em `web/src/features/platform/notification-presentation.ts` (`safeNotificationDestination`) não inclui `deliberations` — **o clique na notificação é descartado hoje**. É o primeiro item de implementação.

### J-D — "Encerrar, publicar e contar o que decidiu"

**Para quem:** autor, Owner, elegíveis e observadores.

1. No prazo ou quando a decisão estiver madura, Autor/Owner clica **Encerrar votação**.
2. Aparece confirmação inline: "O resultado fica congelado e ninguém pode votar depois. Não há como reabrir." → **Cancelar** ou **Encerrar agora**.
3. Encerrada: resultado calculado e congelado; voto some da tela; contagem de participação vira "X de Y votaram".
4. Autor/Owner escreve **O que decidimos** (outcome) e publica. O outcome aparece em destaque e pode ser corrigido depois (mesma permissão).
5. Notificação `DeliberationOutcomePublished` sai para os elegíveis; no canal de origem, o card atualiza com resultado e outcome (ou um card de resultado é postado — decisão em §4).
6. Qualquer membro que abrir depois pelo link/notificação/histórico vê resultado + outcome; arquivar tira das listas sem apagar.

**Prazo sem clique:** passado o prazo, a leitura já trata como encerrada e mostra resultado efetivo; a UI deve deixar explícito "Encerrada por prazo" e oferecer a Autor/Owner **Consolidar encerramento** / **Publicar resultado** (backend já aceita).

**Critério de pronto (protótipo):** encerrar → resultado → publicar → card no canal + notificação (mock) funcionando; confirmação obrigatória.

## 4. Decisões pendentes (para fechar a fase 0)

1. **Destino do card após outcome:** atualizar o card existente no canal (recomendado, menos ruído) ou postar um novo card "Resultado publicado"? O desenho anterior falava em novo card; o protótipo atual atualiza o existente.
2. **Quem recebe notificação:** hoje o backend notifica os elegíveis do snapshot. Autor não elegível e Owner ficam de fora. Incluir autor/Owner no outcome? (Recomendo: elegíveis + autor no outcome.)
3. **Link na deliberação aberta:** "Copiar link" na página aberta (recomendo sim; hoje só aparece na encerrada no protótipo).
4. **Observador:** só leitura, sem "Seguir" nem comentário na v1 (recomendo sim; acompanhar fica para depois).
5. **DM/bot no Fluxer, página da unidade e "criar a partir de reunião/ata":** ficam P2, fora da primeira fatia (recomendo).
6. **Card no canal quando Canais/Fluxer está desligado:** placeholder seguro "Deliberação indisponível" (sem título) ou ocultar? (Recomendo ocultar o conteúdo e manter o link inativo.)

## 5. Distância entre o que existe e as jornadas

| Peça | Estado hoje | Falta para as jornadas P0 |
| --- | --- | --- |
| Catálogo, composer, prévia, voto, outcome, confirmação | Protótipo funcional | Levar para o app real; adicionar "Copiar link" na aberta |
| Card em Canais + painel lateral | Protótipo visual + backend de voto | Integração real com Canais/Fluxer e estados de plugin desligado |
| Link `/deliberations/:id` | Rota e backend existem | Modelar login/retorno, observador e link inválido no protótipo; testar no app |
| Notificação (sino + e-mail) | Eventos, copy, catálogo e adapter prontos | **Allowlist do cliente bloqueia `/deliberations`**; validar clique, preferências e e-mail |
| Prazo vencido | Backend trata como encerrado efetivo | UI "Encerrada por prazo" + consolidar/publicar resultado |
| Unidade/área | Estrutura só tem círculos | P2; seletor já trata como unidade e o modelo não depende de "círculo" |

## 6. Próximo passo (depois de aprovado)

1. **Feito no protótipo** (19/12/2026): sino com 3 notificações (abertura, prazo vencido, resultado) + aba E-mail e deep links; gate de login para link compartilhado com perfis Ravi/Owner e Marina/observadora; "Copiar link" na deliberação aberta + faixa com simulação de visitante; estado observador somente leitura (opções visíveis, sem voto); estado "Encerrada por prazo" com consolidar e publicar resultado; outcome atualizando card no canal e notificando; conferir elegíveis (J37) no composer. QA: `verify-prototype.mjs` e `verify-jornadas.mjs` passando.
2. Só então fatiar implementação no app: (a) allowlist de notificação + deep link; (b) copiar link e estados de acesso; (c) card/painel real em Canais/Fluxer; (d) prazo/consolidação; (e) notificações e preferências; (f) J37 (lista de elegíveis) e J33 (aviso de prazo vencido).

## 7. Apêndice — jornadas adicionais sugeridas

Acrescentadas depois da primeira leitura do mapa. Não substituem J1–J31; cobrem situações que ficaram de fora.

| ID | Jornada | Por que importa | Prio sugerida |
| --- | --- | --- | --- |
| J32 | **Deliberação órfã**: criada pelo catálogo/sem canal e precisa de uma conversa | Direção do Ravi: comentários na própria deliberação; opcionalmente anunciar/publicar em um canal do Fluxer depois | P1 — aprovado (comentários) |
| J33 | **Prazo venceu, e agora?** Aviso ao autor/Owner para consolidar e publicar outcome | O prazo fecha na leitura; alguém precisa saber que venceu e agir | P0 — aprovado e no protótipo |
| J34 | **Lembrete automático de prazo** a quem ainda não votou (ex.: 24 h antes) | Votação com prazo morre sem lembrete; diferente da cutucada manual J18 | P1 |
| J35 | **Minha fila de decisões** ("precisa do meu voto") | Vista pessoal/filtro no catálogo e possível indicador no shell; responde "o que depende de mim?" | P1 — aprovado |
| J36 | **Prorrogar prazo** antes de vencer | Decisão quase sempre precisa de mais tempo; hoje rodada aberta não edita | P1 — aprovado; exige API |
| J37 | **Conferir quem são os elegíveis antes de abrir** | Expandir a contagem em lista (unidade + subunidades); evita lançar para o grupo errado | P0 — aprovado e no protótipo |
| J38 | **Cancelar/descartar** rascunho ou aberta sem votos | Criou por engano, link vazou; definir se arquiva com motivo/aviso e o que aparece no histórico | P1 |
| J39 | **Autor sai da organização ou fica impedido** | Quem encerra/publica? Owner assume ou transfere autoria | P1 — borda de permissão |
| J40 | **Compartilhar o resultado onde a conversa está** | Publicar outcome em um canal mesmo quando a deliberação não nasceu nele | P1 — aprovado |
| J41 | **Registro pesquisável de decisões** | "O que já decidimos sobre X?": busca por texto, unidade, formato, período, outcome | P1 — aprovado |
| J42 | **Resultado sem vencedor claro / empate** | Explicar a leitura e sugerir próximo passo (conversa, nova deliberação) em vez de forçar um "vencedor" | P1 — estado/texto |
| J43 | **Escalar outcome para Governança** | Checagem de rumo ou outcome vira proposta formal/rodada de consentimento no módulo Governança | P2 — **condicional**: só para organizações com método de governança orgânica (sociocracia etc.) e Governança habilitada |
| J44 | **Deliberação em página/quadro/ata de reunião** | Card vivo na Base/Quadro ou registro de decisão a partir de uma reunião | P2 |
| J45 | **Agente do canal ajuda a criar** | Agente resume a conversa e propõe rascunho de deliberação no canal | P2 — **adiado**: ainda não há agente no canal |
| J46 | **Quórum/validade e votos especiais** (anônimo, restrito, delegação, peso) | Organizações formais podem exigir legitimidade; hoje não há limiar | Fora da v1 — decisão de produto |
| J47 | **Ver motivos/resultado parcial durante a votação** | Elegível indeciso quer ler motivos antes de fechar; hoje resultado fica oculto até encerrar | Fora da v1 — manter oculto |
| J48 | **Exportar a decisão** (PDF/CSV/ata/Base) | Registro para prestação de contas ou consultoria | P2 |
| J49 | **Painel de participação para Owner** | Auditoria: quais unidades decidem, quem participa, deliberações paradas | P2 |

**Leitura rápida:** as que mais mudam o desenho P0/P1 são J32 (deliberação órfã), J33/J34 (prazo e lembretes), J35 (minha fila), J36 (prorrogar), J37 (conferir elegíveis) e J38/J39 (cancelar e autoria). J43 (Governança) é estratégica, mas condicional ao método de governança da organização. J45 depende do agente do canal (inexistente por ora). J46/J47 são decisões de escopo, não lacunas acidentais.

### Decisões do Ravi na revisão (19/12/2026)

- **J33 e J37 entram no P0**; **J32, J35, J36, J40 e J41 ficam P1**. J34 segue P1.
- **J32:** a direção preferida é **comentários na própria deliberação** (em vez de exigir um canal); em deliberações nascidas em canal, a conversa continua no canal.
- **J43:** só faz sentido em organizações que trabalham com governança orgânica (sociocracia, holacracia etc.); não é jornada universal do produto.
- **J45:** adiado até existir agente do canal; não há agente hoje.
- **J46/J47:** fora da v1; manter resultado/motivos ocultos até encerrar e sem voto anônimo/delegação.
