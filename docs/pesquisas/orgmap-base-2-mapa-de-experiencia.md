# Mapa de experiência do OrgMap Base-2

Worktree `main-2`, branch `Base-2` · 22 de dezembro de 2026

## Síntese

| Prioridade | Trabalho | Evidência do problema |
| --- | --- | --- |
| P0 | Status configurável no lugar e escolha consistente de valores | Tabela e galeria abriram o seletor do navegador com três valores fixos. Nenhuma oferece criar e aplicar uma opção ali. |
| P0 | Mover páginas reais na sidebar | A linha da página fornece um link para arraste. A árvore tem hierarquia, mas os destinos de encaixe pertencem à organização dos atalhos. A API já consegue mover uma página para dentro de outra e devolvê-la à raiz. |
| P1 | Comentar e sugerir a partir do trecho | Com o texto selecionado, a barra flutuante mostrou formatação. Para iniciar a revisão foi preciso abrir o painel superior. O ciclo de comentário e as decisões individuais funcionaram na página de teste. |
| P1 | Manter a vista e a origem ao abrir itens | O percurso de retorno já existe. A abertura varia por vista e a memória da vista é da sessão. Falta verificar o mesmo contrato em todas as entradas e deixar a origem inequívoca em links diretos. |
| P1 | Unificar edição contextual de blocos e propriedades | Há ferramentas reutilizáveis de bloco e popovers estilizados em alguns tipos. O aceite deve acompanhar a tarefa e o foco em cada superfície. |
| P2 | Acabamento das vistas, ícones e leitura em pouco espaço | A hierarquia precisa funcionar com cartões sem capa, nomes longos, páginas em vários níveis e painel lateral. |

Evidência abaixo distingue **Safari**, **API local**, **teste automatizado**, **código** e **feedback anterior**. As referências externas foram lidas na documentação oficial. A reprodução interativa foi feita no OrgMap.

## Biblioteca e sidebar

### S1. Mover antes, depois e para dentro

- **Referência.** A sidebar do Notion permite reordenar páginas, aninhar, retirar de um nível e mover entre seções. O destino é sinalizado antes de soltar. Mudanças para áreas privadas podem alterar quem tem acesso. [Sidebar do Notion](https://www.notion.com/help/navigate-with-the-sidebar)
- **OrgMap.** No Safari, vi raízes separadas, páginas recolhíveis, página ativa e criação de página pessoal. A tentativa de preparar a segunda página pelo Safari perdeu a sessão de automação antes de concluir o gesto. No código, a página arrastável envia `text/uri-list` com efeito de copiar link. A árvore monta filhos pela posição do pai e segue a ordem do catálogo, por criação. O módulo de atalhos já tem destinos de encaixe e inserção. Pela API, movi duas páginas pessoais fictícias para testar pai e raiz. Confirmei a leitura após cada operação e a recusa de ciclo e de encaixe numa página de outra audiência. [Linha de página](../../web/src/features/collaboration/LibraryPageName.tsx#L112) · [Árvore](../../web/src/features/collaboration/index.tsx#L510) · [Arraste de atalhos](../../web/src/features/collaboration/LibraryShelfDrag.ts#L41) · [Comando de posição](../../server/modules/collaboration/index.ts#L910)
- **Aceite.** Numa árvore com três níveis, a mesma página pode ir entre irmãs, entrar em outra pasta e voltar à raiz. Antes de soltar, o destino distingue linha de inserção de encaixe. Nome longo e pasta recolhida ainda permitem identificar o alvo. A árvore rola durante o gesto, Esc cancela, e o foco volta à página movida. Ao recarregar, posição e ordem se mantêm. Destinos sem permissão, ciclos e mudanças de audiência preservam a posição anterior. O menu acessível deve operar com as mesmas regras.
- **Decisão.** Ordem da árvore compartilhada ou por pessoa. Ordem dos atalhos continua pertencendo à biblioteca pessoal. Para o primeiro incremento, usar destinos da mesma audiência e preservar o fluxo explícito de compartilhar uma página pessoal.

### S2. Identidade, navegação e clareza sobre atalhos

- **Referência.** A sidebar organiza navegação, conteúdo recente, favoritos e hierarquia. A largura e as seções podem ser ajustadas. [Sidebar do Notion](https://www.notion.com/help/navigate-with-the-sidebar)
- **OrgMap.** No Safari, Atalhos, Recentes, Organização, Pessoal, filtro por círculo, busca e redimensionamento estavam visíveis. Há navegação por breadcrumb. Pelo código, o ícone de um atalho pode ser configurado no organizador, e a página tem um ícone próprio na aparência. São dois lugares onde a identidade pode divergir. A suíte de atalhos cobre hierarquia, conflito, revogação e teclado para seções. [Organizador e ícones de atalhos](../../web/src/features/collaboration/LibraryShelves.tsx#L943) · [Ícone da página](../../web/src/features/collaboration/PageStudio.tsx)
- **Aceite.** A mesma página aparece na árvore, em Recentes e em um atalho com identidade reconhecível. Se houver uma substituição de ícone no atalho, seu alcance fica claro. Ao voltar de uma busca ou de um item, a árvore preserva expansão, seleção e rolagem. A ação diferencia adicionar atalho, mover página e tirar o atalho.
- **Em aberto.** Testar arraste real entre as duas áreas, nomes longos em níveis profundos, ícone simultaneamente no cabeçalho e na sidebar e uma janela estreita. O teste da API de S1 cobre o vínculo de pai, não a interação visual da árvore.

## Editor, blocos e ações contextuais

### E1. Inserir, transformar e mover blocos

- **Referência.** No Notion, barra, alça do bloco e menu de inserção são entradas contextuais. O menu também oferece ações sobre o bloco, e o arraste mostra guias de posição. [Escrita e edição no Notion](https://www.notion.com/help/writing-and-editing-basics)
- **OrgMap.** Colei dois parágrafos no Safari e a estrutura foi mantida. A suíte do editor passou nos casos de inserir checklist, código, divisor e tabela pelo menu, mover blocos, manter o cursor, duplicar seleção e preservar marcas e referências. Existe uma alça de bloco e movimento pelo teclado. A execução manual do atalho de barra nesta sessão não mostrou o menu antes de sair com Esc, então a presença do menu fica corroborada pela suíte, sem aceite manual neste percurso. [Alça do bloco](../../web/src/features/collaboration/PageGrip.tsx) · [Testes do editor](../../web/src/features/collaboration/Page.test.tsx#L591)
- **Aceite.** Executar a mesma transformação pela alça e pelo comando de teclado. Arrastar entre dois blocos, aninhar onde permitido, colar texto formatado, cancelar um menu e desfazer. Conferir posição final, marcas, referências e foco antes e depois. Um bloco de base colado segue o contrato próprio do conteúdo, com testes para identidade do original e cópia.

### E2. Um contrato de interação para popovers

- **OrgMap.** No Safari, “Adicionar coluna” na galeria abriu um formulário contextual com nome e tipos, incluindo Status, Relação e Consultar valor. Status em célula abriu o menu do sistema. Pelo código, seleção e multisseleção já usam `ChoiceCell`, e relações usam seu próprio seletor. Nem toda interface com aparência de chip tem a mesma interação. [Seletores de propriedades](../../web/src/features/collaboration/CollectionProperty.tsx#L271) · [Seleção de valores](../../web/src/features/collaboration/CollectionProperty.tsx#L401)
- **Aceite.** Partir do valor atual e navegar por teclado e ponteiro. Ações disponíveis têm a mesma sequência e nomenclatura na tabela, no cartão e no item. Enter confirma o valor indicado, Esc cancela e devolve o foco. O popover fica dentro da área visível e lida com texto longo, vazio, carregamento e permissão insuficiente. Use Status, Canal e uma Relação como controles contrastantes do teste.

## Bases, visão e página do item

### B1. Criar e aplicar um Status sem sair do campo

- **Referência e requisito.** O Notion agrupa estados em três fases e documenta criar estados personalizados pela configuração da propriedade. A criação **pelo valor**, numa única operação de criar e aplicar, é o requisito do Ravi. [Status no Notion](https://www.notion.com/help/guides/status-property-gives-clarity-on-tasks)
- **OrgMap.** Na tabela e na galeria de Pautas, abri Status de Pauta piloto. Safari expôs exatamente A fazer, Em andamento e Concluído. O item também renderiza um `select`. O conjunto está fixado no modelo das linhas, no tipo Status adicional, em filtros de vistas e em regras ou projeções de automação. O gráfico calcula as contagens a partir dos mesmos três valores. [Estados da linha](../../packages/content/collection-data.ts#L22) · [Filtro das vistas](../../packages/contracts/collection-views.ts#L43) · [Status na base](../../web/src/features/collaboration/Collection.tsx#L759) · [Propriedades do item](../../web/src/features/collaboration/BaseItemFields.tsx) · [Gráfico](../../web/src/features/collaboration/CollectionChart.tsx#L39) · [Automação](../../server/modules/collaboration/automation-projection.ts#L42)
- **Aceite.** Abrir o valor, procurar “Aguardando aprovação”, criar na fase definida e aplicar na mesma interação. O item e a tabela mostram o novo valor, o segundo item pode escolhê-lo e o quadro, o filtro, o gráfico e as regras passam a reconhecê-lo. Recarregar e abrir por outro membro autorizado mantém o resultado. Uma pessoa sem direito de alterar o esquema pode escolher valores permitidos. Testar nome repetido, tentativas concorrentes, falha entre criação e aplicação e dados que já usam os três IDs antigos.
- **Decisão.** Definir quem cria opções, a fase padrão e o tratamento de estados já usados ao renomear, recolorir ou arquivar uma opção. Preservar a semântica de concluído nas regras vigentes. Primeiro alinhar o Status nativo da linha e as colunas adicionais do tipo Status.

### B2. Propriedades, relações e visualizações

- **Referência.** No Notion, visibilidade, filtros, ordenação, agrupamento e modo de abertura pertencem à vista. O layout das propriedades do item pode ser definido para toda a base. As galerias podem usar mídia como prévia. [Configuração de vistas](https://www.notion.com/help/views-filters-and-sorts) · [Layout de itens](https://www.notion.com/help/layouts) · [Propriedades](https://www.notion.com/help/database-properties)
- **OrgMap.** No Safari, alternei Tabela e Galeria, encontrei as vistas salvas e abri o menu de coluna na galeria. Os testes do editor validaram edição na mesma coleção pela tabela e pelo quadro, filtro sem perda de itens, formulário e relações. A organização de propriedades na página do item é salva por página. Relatos anteriores apontaram diferença de altura entre cartões com e sem capa e duplicidade percebida entre o seletor de layout e a aba da vista. O contrato de vista atual tem layout, status, ordem, nome, capa e formato de gráfico. [Vistas salvas](../../web/src/features/collaboration/SavedViews.tsx) · [Contrato](../../packages/contracts/collection-views.ts#L57) · [Cobertura de relações](../../web/src/features/collaboration/RelationPicker.test.tsx)
- **Aceite.** Em uma base existente e em uma recém-criada, definir uma vista configurada, voltar de outra e comparar o resultado ao recarregar. Especificar o alcance de visibilidade, filtros, ordem e propriedades. Em galeria, comparar itens com e sem capa sem perder a leitura rápida de título e status. Em relação, escolher um item autorizado e conferir o mesmo valor e resultado derivado na tabela e no painel do item. Repetir o roteiro em quadro, lista, calendário e timeline, e registrar os controles próprios de gráfico, mapa e formulário.
- **Em aberto.** Inspeção funcional de todas as vistas com densidade realista, modos estreitos e combinações de filtros. Definir padrão da base para propriedades e o que pode ser ajustado por item. Validar relação removida, revogada e indisponibilidade transitória com outra conta. As suítes cobrem parte desses contratos, mas não os cliques em todos os layouts.

### B3. Abrir item, editar e retornar à vista

- **Referência.** O Notion permite configurar o modo de abertura por vista, incluindo painel lateral, destaque central e página inteira. [Modos de abertura](https://www.notion.com/help/views-filters-and-sorts)
- **OrgMap.** Testes anteriores no Safari verificaram abertura na lateral pela seta da tabela, edição de Canal pela página de Pauta piloto e retorno à Galeria de pautas com a busca preservada, inclusive pelo Voltar do navegador. Pelo código, a volta usa memória por sessão; a origem do item pode vir na rota e a descoberta em link direto busca um vínculo único na página superior. A suíte de servidor reafirmou identidade, conteúdo e propriedades da página própria. [Estado de retorno](../../web/src/features/collaboration/BaseItemRoute.ts#L23) · [Origem no servidor](../../server/modules/collaboration/record-pages.ts#L206) · [Painel lateral](../../web/src/features/collaboration/RoomView.tsx)
- **Aceite.** De cada vista, abrir o mesmo item no modo escolhido. Editar um campo no painel, ampliar para página inteira, mover-se entre as propriedades e o conteúdo e voltar. A linha, seleção, aba, filtros e rolagem voltam ao estado de origem. Testar também abertura pela Biblioteca, URL direto, item movido de pasta, vínculo ambíguo, recarga e unsaved write. Definir o que precisa persistir entre sessões.

## Comentários e sugestões

### R1. Partir do trecho e deixar o escopo claro

- **Referência.** Google Docs documenta selecionar o conteúdo, comentar, responder, resolver e reabrir a conversa. O comentário acompanha o ponto de revisão e pode ser retomado pelo painel. [Comentários no Google Docs](https://support.google.com/docs/answer/65129?hl=en)
- **OrgMap, Safari.** No documento pessoal fictício, selecionei “aguarda revisão”. A barra flutuante apareceu sem Comentar ou Sugerir. Pelo botão superior, abri o painel, publiquei um comentário ancorado, respondi, resolvi, abri Concluídas e reabri. O trecho e a resposta continuaram na conversa. No percurso anterior sem seleção, “Comentar” abriu um formulário cujo texto não explicitava o alcance de página inteira. [Barra de seleção](../../web/src/features/collaboration/PageTools.tsx) · [Início do comentário e captura](../../web/src/features/collaboration/PageReview.tsx#L530)
- **Aceite.** Selecionar, acionar Comentar perto do trecho e ver a âncora no rascunho. Um comentário de página inteira declara seu alcance. Enviar, responder, resolver, reabrir e localizar o trecho sem perder a posição. Após recarga, as conversas e o estado permanecem. Repetir com segundo autor e com edição simultânea do trecho.

### R2. Sugerir, comparar e decidir

- **Referência.** No Google Docs, a edição sugerida é marcada no documento. A revisão permite decidir caso a caso e pré-visualizar o documento com e sem as alterações antes de decidir todas. [Sugestões no Google Docs](https://support.google.com/docs/answer/6033474?hl=en)
- **OrgMap, Safari.** No mesmo documento, propus trocar “aguarda revisão” por “foi revisado”. Vi o original riscado e o substituto sublinhado no corpo. Aceitei e o corpo mudou. Em seguida sugeri “será publicado” e rejeitei. O corpo manteve “foi revisado”. As decisões também aparecem no painel. Isso confirma que a comparação no documento já existe. A lacuna está em encontrar a ação a partir da seleção, distinguir o modo contínuo da sugestão pontual e avaliar várias propostas com contexto. Pelo código, a decisão espera a confirmação do servidor e aceita apenas se localizar a âncora atual. [Aplicação e conflito](../../web/src/features/collaboration/PageReview.tsx#L594)
- **Aceite.** Iniciar proposta pontual no trecho selecionado e manter um modo contínuo identificável para várias alterações. O usuário vê o alcance suportado antes de começar, inclusive a restrição de um parágrafo quando aplicável. Original e resultado ficam claros no corpo e no painel. Aceitar e rejeitar produzem efeitos distintos e verificáveis. Quando o texto muda antes do aceite, oferecer voltar ao trecho e propor novamente sem sobrescrever a edição concorrente. Decisão em lote e prévia global são itens separados, condicionados ao desenho das permissões.
- **Em aberto.** Revisão com comentarista separado, dois autores, menções/avisos, decisão após conflito real entre sessões, teclado na sequência inteira e viewport estreita. A prova visual foi no documento pessoal, com a mesma pessoa propondo e decidindo.

## Evidência e próximos testes de aceite

| Ambiente | Cobertura realizada | Limite |
| --- | --- | --- |
| Safari desktop, conta fictícia da Oficina de Bases | Biblioteca, criação de página pessoal, colagem de dois parágrafos, seleção de trecho, comentário com resposta, resolver e reabrir, aceitar e rejeitar, tabela e galeria, Status e abertura do menu de tipos. | O arraste de página na árvore, a viewport estreita e o ciclo com dois papéis não concluíram nesta sessão. |
| API da instância isolada | Criar páginas pessoais fictícias, mover para dentro, reler o catálogo, retirar para a raiz, recusar ciclo e mudança de audiência. As duas páginas criadas pela API foram arquivadas ao final. | A API valida mudança de posição e regras de acesso. Ordem manual entre irmãs e indicação de destino exigem implementação e teste de interface. |
| Suítes automatizadas da worktree | **65 testes web e 38 de servidor passaram.** Incluem edição, referências, biblioteca e atalhos, formulário, relações, projeção da base, registros vinculados e limites de acesso para páginas pessoais. | Passar nessas suítes confirma os contratos existentes. Os critérios de paridade do mapa são testes adicionais. |

[Base fictícia Pautas](http://base-2.orgmap.localhost:5244/knowledge/cd735252-c678-4b5e-84e0-2fcc41f3019e) · [Guia de publicação](http://base-2.orgmap.localhost:5244/knowledge/940134a3-1773-43a2-b89f-7d2dc1abe04c) · [Documento pessoal criado para revisão](http://base-2.orgmap.localhost:5244/knowledge/41ba5087-44da-4050-a8f4-99babae134a0)

Sequência de implementação sugerida pelo mapa. Primeiro, definir o esquema de Status e os escopos de ordem da sidebar, com compatibilidade para os dados existentes. Em seguida, entregar os dois fluxos prioritários com os mesmos critérios em todas as entradas. Em revisão, começar pelas ações na seleção e pela indicação explícita do escopo do comentário, preservando a comparação no documento e a confirmação da decisão no servidor.
