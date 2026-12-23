# Base-2 · Fechamento editorial

Rodada de 22 de dezembro de 2026 na worktree isolada. Página de teste [Oficina · Fechamento editorial](http://base-2.orgmap.localhost:5244/knowledge/ff27d0e4-d64b-4f31-bc17-634fafeda81e). A conta da Oficina de Bases tem quatro pautas com prazo, canal e custo. Use essa página para reproduzir as verificações sem modificar as pautas anteriores.

## O que merece ser testado em conjunto

| Jornada | Resultado esperado | Cobertura automatizada |
| --- | --- | --- |
| Filtrar por prazo e canal, ordenar por custo e nome, abrir um registro e voltar | A consulta mantém os critérios da vista de origem. Outras vistas conservam as respectivas escolhas. | ViewEngine, Page, SavedViews |
| Mudar uma opção, renomear e converter a propriedade | A prévia informa incompatibilidades e bloqueia perda de valores. A troca entre opções atualiza as linhas em conjunto. | PropertyEditor, PropertyParity, colaboração no servidor |
| Organizar os campos da página e criar um formulário | Ordem, seções, campos fixados e visibilidade podem ser compartilhados. A prévia do formulário não cria resposta. | CollectionForm e testes de layout |
| Colar um intervalo, preencher e desfazer | A operação respeita a ordem e as colunas visíveis. O histórico recusa destinos modificados por outro editor. | TablePaste, TablePreferences e testes da grade |
| Vincular em outra base e remover no destino | A relação recíproca usa a mesma célula de origem. A atualização compara o valor anterior e exige acesso às duas páginas. | collaboration.test.ts com conta proprietária e membro sem acesso ao destino |
| Rodar um botão com mais de uma etapa | O servidor usa a configuração salva, verifica a autorização e reverte a transação se uma etapa falhar. | Teste HTTP com criação remota, condição, notificação, repetição e revogação |
| Alternar cartões, datas e gráficos | A galeria e o quadro escolhem a prévia e os campos. O calendário e a linha do tempo preservam a hora no reagendamento. Gráficos aceitam agrupamento, série, contagem e medidas numéricas. | Page, ViewEngine, testes de calendário e linha do tempo |

## Revisão crítica

- **Tabela.** O primeiro passe sacrificava títulos curtos para caber na largura disponível. Em Safari apareciam “P…”, “C…” e “C…”. A largura automática agora reserva mais espaço para os nomes, o status e as datas. Larguras manuais prevalecem.
- **Menus.** O editor podia tomar foco entre pressionar e soltar o mouse no Safari. O popover mantém o foco interno durante o clique. O painel de vistas usa o mesmo seletor pesquisável das configurações. O seletor de vistas salvas fica oculto enquanto estiver vazio.
- **Escolhas pessoais.** As alterações temporárias ficam na aba por organização, membro, revisão de acesso, página e base. Em vista salva, “Aplicar à vista compartilhada” publica os ajustes no documento colaborativo. A busca de texto permanece pessoal.
- **Cartões.** Propriedades administrativas ficam ocultas por padrão e podem voltar pela configuração. Escolher imagem de arquivo exige acesso ao recurso. Um cartão sem imagem preserva o título e os campos.
- **Origem dos dados.** As relações são projetadas pelo catálogo autorizado. O servidor compara o estado anterior em edições concorrentes e evita sobrescrever uma relação individual já preenchida.

## Limites explícitos

Uma base admite 1.000 linhas, 64 propriedades e 100 opções por seleção. O orçamento de texto compartilhado continua em 300 mil caracteres. Há até 50 condições em três níveis e 12 critérios de ordenação. Uma sequência tem até 12 etapas. O editor de expressões usa um repertório próprio de funções.

Os lembretes internos e as sequências usam a infraestrutura das páginas compartilhadas de primeiro nível. Em páginas pessoais ou aninhadas o calendário externo continua disponível para datas. Desfazer e refazer na grade cobrem a última operação em massa ou inserção. Alterações visuais da tabela são próprias de cada usuário. Esta rodada não certifica equivalência integral ao Notion.


## Evidências da rodada

- Em Safari, a pessoa de teste abriu a Galeria, escolheu Canal igual a Blog e salvou a vista “Pautas do blog”. Abriu “Revisar entrevista”, mudou Custo de 280 para 320, fixou Canal, aplicou o layout à base e voltou pela ação “Voltar à vista Pautas do blog”. A galeria voltou com 2 de 4 itens e custo atualizado. Uma nova sessão HTTP leu os dados persistidos e confirmou filtro, página independente, campo fixado e valor.
- No calendário, os quatro itens começaram sem data porque Período estava vazio. Escolher Prazo moveu os quatro para dezembro, incluindo a entrevista no dia 22 e a publicação no dia 26. O submenu permaneceu aberto durante a escolha e devolveu o foco ao controle certo.
- A notificação interna “Revisar entrevista · Prazo” chegou uma única vez, cerca de 89 segundos depois do vencimento sob carga alta. O destino retornado pela API inclui a base e o registro corretos. O serviço local da worktree passou a executar como processo interativo. O endpoint de saúde respondeu HTTP 200 com 204 migrações, em cerca de um segundo na medição após a troca.
- A sessão de controle do Safari foi interrompida no início da verificação do gráfico. CollectionChart.test.tsx montou a interface no DOM, verificou os cinco formatos, o total de 1.490, a soma de 1.000 para Blog, a abertura do item a partir da barra e a divisão em três séries.
- A suíte de colaboração do cliente passou em 441 casos e a integração de colaboração no servidor passou em 36. Após o último ajuste dos seletores foram reexecutados 38 casos focados. O motor de consultas passou em cinco casos, incluindo isolamento de preferências e compatibilidade com vistas antigas. Contagens de rodadas parciais se sobrepõem.
- Build local aprovado. O empacotador avisa sobre módulos com diretivas e arquivos maiores que 500 kB. Nenhuma publicação ou alteração de ambiente externo.
