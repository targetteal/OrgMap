# Desenho — Deliberações no OrgMap

Status: **desenho aprovado** em 19/12/2026 e **protótipo clicável publicado** em [`prototipo-orgmap/index.html`](prototipo-orgmap/index.html) (revisão visual em andamento). Nada disso está implementado no app ainda; o plugin atual (formulário + dropdown) será substituído por este desenho depois do protótipo aprovado.

## Decisões já acordadas

- Nome da seção: **Deliberações**.
- Catálogo em português com 9 formatos em 3 grupos, em cima de 5 mecânicas de apuração:

| Grupo | Formato | Voto | Mecânica |
|---|---|---|---|
| Consultar | Checagem de rumo | Parece bom · Pode melhorar · Precisa repensar + motivo | Posição |
| Consultar | Aconselhamento | Aconselhar · Sem conselho + motivo | Posição |
| Consultar | Gradiente de concordância | 8 tons, do endosso ao veto | Posição |
| Decidir | Proposta clássica | Concordo · Abstenho · Discordo | Posição |
| Decidir | Adesão | Aceito · Recuso | Posição |
| Decidir | Múltipla escolha | Marcar uma ou várias opções | Escolha |
| Priorizar | Nota em escala | Dar nota a cada opção | Nota |
| Priorizar | Distribuição de pontos | Distribuir pontos entre opções | Pontos |
| Priorizar | Ordem de preferência | Arrastar para ordenar | Ordem |

- Fora da primeira rodada: Maioria e Rodada de perguntas (quórum/limiar e fluxo sem placar); STV, Enquete de horários e Evento continuam em Governança/Reuniões.
- **Um destino por deliberação**: organização inteira **ou** uma unidade da estrutura, com opção de incluir subunidades.
- A estrutura do OrgMap vai suportar organizações hierárquicas genéricas (área, gerência, coordenação, diretoria, squad, unidade etc.), não só sociocracia/holacracia/O2. O desenho usa o termo **unidade da estrutura** e nunca depende de "círculo" no vocabulário ou no modelo.
- Deliberações pode ser usada **standalone** (plugin próprio) e **dentro de Canais** (quando os dois plugins estiverem ativos).

## Vocabulário

- **Formato**: o que a pessoa escolhe e entende — nome em português, explicação, preview visual. Ex.: Checagem de rumo.
- **Mecânica**: motor de apuração — Posição, Escolha, Nota, Pontos, Ordem. Não aparece como dropdown.
- **Deliberação**: instância lançada — título, contexto, formato, destino, origem (canal/mensagem opcional).
- **Rodada**: votação em si — aberta/encerrada, prazo, participantes elegíveis congelados na abertura, resultado congelado no encerramento.
- **Resultado (outcome)**: texto do que foi decidido, escrito por quem criou ou por um Owner, só depois de encerrar.

## Quem vê e quem vota

- **Visibilidade:** todos os membros ativos da organização veem a deliberação e podem acompanhar (mesmo modelo dos canais vinculados a círculo, que continuam visíveis para membros internos).
- **Elegibilidade:** votam os membros ativos do **destino** — se for a organização inteira, todos; se for uma unidade, os membros ativos dessa unidade e, quando marcado, das subunidades.
- A lista de eleitores é **fotografada na abertura** (`deliberation_round_voters`). Mudança posterior na estrutura ou nas pessoas não altera uma rodada em andamento.
- Se o destino não tiver nenhum membro elegível, a abertura é bloqueada com aviso ("Nenhuma pessoa elegível neste destino; inclua subunidades ou escolha outro destino").

## A. Plugin Deliberações (standalone)

### 1. `/deliberations` — Central de deliberações

- Cabeçalho: título + botão **Nova deliberação**.
- Bloco **Comece por um formato**: 9 cartões grandes agrupados em três faixas:
  - **Consultar o grupo** — Checagem de rumo, Aconselhamento, Gradiente de concordância.
  - **Decidir** — Proposta clássica, Adesão.
  - **Priorizar e escolher** — Múltipla escolha, Nota em escala, Distribuição de pontos, Ordem de preferência.
- Cada cartão tem: nome, frase curta, "quando usar" (2–3 linhas), **mini-preview visual do voto e do resultado** (ex.: três chips coloridos na Checagem; barras na Nota; bolinhas/pontos na Distribuição) e CTA **Ver como funciona** / **Usar este formato**.
- Abaixo, **Suas deliberações**: filtros Abertas · Encerradas · Rascunhos · Todas. Cada linha mostra status, formato, destino, prazo, votos ("8 de 12") e leva para `/deliberations/:id`.
- Estado vazio: o catálogo já ocupa a parte de cima; abaixo, um convite curto para criar a primeira.

### 2. `/deliberations/novo/:formato` — Composer visual

Tela cheia, em duas colunas (não é wizard, não tem dropdown de tipo):

- **Coluna esquerda (fixa, "Sobre este formato")**: nome, frase, quando usar, exemplo de voto com resultado ao vivo (voto de demonstração que não grava), e uma frase sobre o que o resultado mostra.
- **Coluna direita (o lançamento)**:
  1. Título e contexto (com suporte a citar mensagem/canal quando veio de Canais).
  2. Opções do formato (começam preenchidas com o preset em português; editáveis; preview do voto à direita).
  3. **Destino**: seletor com busca e árvore da estrutura — "Organização inteira" + unidades existentes; toggle **Incluir subunidades**; contagem de pessoas elegíveis ("12 membros").
  4. **Prazo** opcional (data e hora).
- Rodapé fixo: **Salvar rascunho** e **Abrir votação**.
- Link **Trocar formato** no topo volta à grade de cartões.
- O mesmo componente pode abrir como painel lateral a partir de Canais.

### 3. `/deliberations/:id` — Página da deliberação

- Cabeçalho: status (Rascunho · Aberta · Encerrada · Arquivada), formato, destino, prazo, autoria; ações conforme permissão (Editar rascunho, Abrir votação, Encerrar, Arquivar/Desarquivar).
- Corpo em duas colunas:
  - Principal: contexto, card **Seu voto** (controles por formato) e, depois de encerrar, **Resultado** (barras/ordem/pontos + motivos).
  - Lateral: **Sobre este formato** (explicação reaproveitada do composer), **Quem participa** (contagem de elegíveis e quem já votou — nomes só para quem vota), **Origem** (link para o canal/mensagem, se houver).
- Depois de votar: voto aparece resumido ("Seu voto: Pode melhorar · Alterar voto") enquanto aberto.
- Depois de encerrar: resultado congelado + seção de **Outcome** ("O que decidimos") para autor/Owner, com data de revisão opcional; quando publicado, aparece em destaque no topo do corpo.

### 4. Preview do formato

- No catálogo e no composer, **Experimentar** (ou o próprio cartão) mostra um resultado de exemplo sem gravar: na Checagem, barras; na Nota, médias; na Distribuição, pontos; na Ordem, um placar.
- O objetivo é a pessoa entender o método e o que ele produz antes de lançar, sem jargão.

## B. Dentro de Canais

Disponível quando **Deliberações** e **Canais** estão ativos. A conversa continua sendo o lugar da discussão; a deliberação é um objeto de primeira classe que aparece nela.

### Entradas

- **Botão no composer** (ao lado de Aa, @, emoji e agente): **Deliberação**. Abre o painel lateral **Nova deliberação** com o mesmo catálogo de cartões e o composer em duas colunas.
- **Menu de uma mensagem → "Criar deliberação a partir desta mensagem"**: pré-preenche contexto com a citação e a origem, modo "Levar fontes para a Base".
- **Destino pré-preenchido**: se o canal está vinculado a uma unidade, o destino é essa unidade (com "incluir subunidades" ligado); se o canal não tem unidade, o destino é a organização inteira. Sempre visível e editável.

### Card na conversa

Mensagem de sistema/estruturada, visualmente um cartão (não um post comum):

- Linha de cima: selo **Deliberação** + formato.
- Título e pergunta/contexto curtos.
- Linha de metadados: destino, prazo, "3 de 12 votaram" (ou "Você não votou").
- Ações: **Votar** (abre o painel lateral já na deliberação) ou **Abrir** (vai para `/deliberations/:id` em página inteira).
- Variantes:
  - **Aberta**: botão Votar; depois de votar, "Você votou: Pode melhorar · Alterar voto".
  - **Encerrada**: mini-resultado (barra do mais votado, distribuição compacta) + **Ver resultado**.
  - **Outcome publicado**: trecho do outcome em destaque + link.
- **Canal e rascunho**: "Salvar rascunho" dentro de Canais não posta card; o rascunho fica com o autor (na lista de deliberações). Só quando **Abrir votação** é que o card aparece no canal e as notificações saem.
- **Fechamento e outcome**: ao encerrar, o card atualiza o status; ao publicar outcome, um novo card de resultado (ou o próprio card atualizado, em destaque) aparece no canal.

### Painel lateral em Canais

- Ao clicar no card, abre uma gaveta à direita (mesmo padrão de leitura ao lado de páginas) com a deliberação completa: contexto, voto, resultado, outcome.
- Isso permite votar sem sair da conversa; em telas estreitas vira tela cheia.
- Rodapé: **Abrir página inteira** (`/deliberations/:id`) e **Voltar para a conversa**.

### Ciclo de vida entre plugins

- Desativar **Deliberações**: cards em Canais ficam indisponíveis (referência preservada no banco, sem expor conteúdo); a rota global devolve indisponível.
- Desativar **Canais**: a deliberação continua existindo e funcionando standalone; o vínculo de origem fica sem link acessível, e os dados do canal não são perdidos. Ao reativar, os cards voltam.
- Não há uma segunda configuração de ativação para "dentro de Canais": basta os dois plugins ativos.

## C. Fluxo ponta a ponta

1. A conversa do canal "Operações" levanta "qual o horário da assembleia?".
2. Alguém clica **Deliberação** no composer (ou no menu da mensagem).
3. No painel lateral, escolhe **Checagem de rumo** no cartão; vê explicação + exemplo de resultado.
4. Preenche título "Novo horário da assembleia", contexto vindo da conversa, opções já presetadas; destino pré-preenchido com a unidade do canal; prazo.
5. **Abrir votação** → card no canal + notificação (sino e e-mail) para os elegíveis.
6. Pessoas votam pelo card → painel lateral, com motivo; o card passa a mostrar o voto delas.
7. No prazo ou quando o autor encerra, o resultado é congelado; o card mostra "Encerrada · 9 de 12".
8. Autor/Owner publica o outcome; card de resultado aparece no canal e os elegíveis são notificados.
9. A página `/deliberations/:id` é a fonte completa para o histórico.

## D. Estrutura futura (hierarquia genérica)

- O alvo é modelado como **destino**: `ORGANIZATION` ou uma **unidade da estrutura** (`target_node_id`), não "círculo".
- Hoje a árvore da estrutura tem círculos; amanhã pode ter área, gerência, coordenação, diretoria, squad, unidade etc. O seletor e a regra de elegibilidade não mudam: usam a árvore e os membros das unidades + subunidades opcionais.
- O seletor mostra o nome/tipo de cada unidade ("Área Comercial", "Diretoria", "Squad de Onboarding") e busca; se a estrutura for só um círculo raiz, mostra "Organização inteira" e as unidades existentes.
- Regra de elegibilidade fica no servidor no momento da abertura; a UI só exibe a contagem antes de abrir.
- O resultado é congelado com o destino e a lista de participantes daquela rodada.

## E. O que muda no que já existe

- Sai a tela de formulário com dropdown e a lista pobre; entra o catálogo + composer visual + página de deliberação.
- O backend ganha **destino** por deliberação (organização ou unidade, com incluir subunidades) e **origem opcional** (canal/mensagem); a elegibilidade passa a ser derivada do destino na abertura.
- Canais ganha: botão no composer, menu de mensagem, card de deliberação, painel lateral e cards de resultado.
- O domínio de votação (5 mecânicas, apuração, RLS, outcome, notificações) permanece; o que muda é o produto em cima dele.
- Antes de codar: aprovar este documento → eu monto um protótipo clicável estático dessas telas (fora do app) → Ravi aprova → implemento.

## Pontos para confirmar

1. Visibilidade: todos os membros ativos veem; só elegíveis do destino votam — ok?
2. Na conversa, o voto abre no **painel lateral** (não inline no card) — ok?
3. "Criar deliberação a partir desta mensagem" entra na primeira fatia ou fica para depois? (Recomendo primeira fatia só se for barato; senão, composer + card + painel primeiro.)
4. Publicar outcome gera um card de resultado no canal de origem automaticamente? (Recomendo sim.)
