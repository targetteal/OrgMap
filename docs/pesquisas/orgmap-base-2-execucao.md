# Execução do mapa de experiência da Base-2

Worktree `main-2`, branch `Base-2`, na Oficina de Bases local. O [mapa de experiência](orgmap-base-2-mapa-de-experiencia.md) registra as referências e os roteiros originais.

| Trabalho | Entrega e evidência |
| --- | --- |
| B1 · Status | Tabela, cartões e página do item usam o mesmo seletor com busca, chips e criação no lugar. O servidor cria e aplica em uma transação e compara o valor esperado. Filtro, quadro, gráfico, lista, calendário, timeline, formulário interno e CSV reconhecem a opção. A automação tem `recordStage` para o valor exato e mantém `recordStatus` para as três fases. |
| S1 · Arraste de páginas | Inserção antes/depois, encaixe em página e soltura na raiz da mesma audiência. O teste de interface simula o gesto, verifica a marca de inserção e cobre ciclo e audiência incompatível. `Alt` + `↑` e `Alt` + `↓` reordenam entre irmãs. O vínculo de pai é compartilhado. A ordem entre irmãs é pessoal e fica no navegador. |
| S2 · Identidade na sidebar | Páginas da árvore, recentes e atalhos sem substituição exibem o ícone da própria página. A busca do ícone é feita para linhas visíveis e usa a mesma autorização da prévia de página. |
| R1/R2 · Revisão | A seleção do editor oferece Comentar trecho e Sugerir edição no trecho. O rascunho explicita o alcance. O teste do editor abre o rascunho e confere a âncora. A decisão individual e o modo contínuo continuam disponíveis. |
| B3 · Base → item → base | As opções da vista permitem escolher painel lateral ou página inteira. Vistas salvas guardam a escolha. Ao retornar, a base reapresenta o item de origem e restaura a configuração mantida na sessão. |
| E1/E2/B2 · Editor, popovers e vistas | Suítes de colaboração cobrem blocos, inserção por comando, movimentação, relações, formatos de vista e filtros. O seletor de Status usa a infraestrutura de popovers da biblioteca, com navegação por teclado e retorno de foco. A galeria usa o mesmo chip da tabela e uma prévia compacta do item. |

## Percursos conferidos com a conta de teste

- No Safari de desktop, em Pautas de demonstração, criei **Aguardando aprovação** na fase Em andamento pelo campo de Pauta piloto. O gráfico horizontal contou um item nesse valor. A galeria e a página própria exibiram o mesmo valor.
- Mudei o item para **Concluído** dentro da página e usei **Voltar à vista Galeria de pautas**. A mesma aba voltou ativa e o cartão exibiu o valor salvo. A API autenticada confirmou a opção nova e o estado restaurado após reiniciar a instância.
- A revisão contextual e o arraste real da árvore ficaram sem confirmação manual nesta rodada. Durante essa segunda parte, o Safari permaneceu na tela de carregamento. Os testes de interface exercitam o rascunho contextual e a sequência de soltar antes/depois, aninhar e retirar para a raiz.
- O build de produção passou, assim como 401 testes web de colaboração e 36 testes de servidor. Na instância reiniciada, uma sessão de teste confirmou bootstrap, estrutura, membros, catálogo da Biblioteca, prévia do ícone, propriedades do item e catálogo de automações.

## Decisões de produto e cobertura restante

- A base compartilha o catálogo de Status com as colunas adicionais do tipo Status. Quem pode editar a base pode criar opções. A fase inicial sugerida vem do valor atual. Renomear, recolorir, arquivar e migrar valores usados ainda precisam de interface e política próprias.
- A escolha de abrir em painel ou página inteira é da vista. O retorno a filtros, rolagem e seleção tem alcance de sessão. A política de acesso existente continua governando páginas pessoais, registros protegidos e itens vinculados.
- A revisão usa a seleção de texto existente e a resolução individual. Prévia global, decisão em lote e política de notificações com mais de um autor continuam pendentes. A cobertura manual em janela estreita e com dois papéis também está pendente.
