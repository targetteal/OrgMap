# Estrutura e decisões · avaliação de prontidão

**Recomendação — manter em desenvolvimento.** Branch local `feat/estruturas-e-decisoes`, base `2c096eb9`. Nenhum merge ou deploy. O teste confirma operações úteis em cinco arranjos. Ainda não comprova que uma organização nova consegue configurar e operar todos os fluxos sozinha.

## Leitura da matriz

A [matriz](matriz.csv) mantém os 34 resultados do estudo de compatibilidade, seus passos e aceites anteriores, o critério revisado e a pendência por organização. A coluna de tela usa caminhos relativos à galeria entregue separadamente. Uma tela relacionada pode ilustrar só a primeira etapa. “Verificada” exige o critério revisado aplicável ao arranjo. “Parcial” indica alguma etapa ou condição testada, inclusive por API. “Fora do modelo” vale só para a configuração montada. As sete jornadas adiadas pelo estudo foram retomadas nas rodadas 20 e 21. O aceite é o critério revisado da matriz. Os passos anteriores permitem conferir onde a solução mudou. O conjunto reúne rodadas sucessivas na branch, sem uma repetição integral em um único commit.

| Cobertura | Combinações |
|---|---:|
| Verificada | 157 |
| Parcial | 0 |
| Não testada integralmente e sem percurso por organização | 0 |
| Fora do modelo montado | 13 |
| Adiada no estudo | 0 |
| Total | 170 |

J01, J02, J06, J07, J08, J09, J10, J11, J12, J14, J15, J16, J17, J18, J19, J20, J21, J22, J23, J24, J25, J26, J27, J28, J32, J33 e J34 cobriram os critérios revisados nos cinco casos. J05 foi verificada em quatro casos com papéis. J03, J04, J13, J29, J30 e J31 foram verificadas nos três casos formais. Para J14, o encerramento de acesso foi ensaiado com a suspensão do vínculo na organização, sem excluir a conta. As 35 verificações da API são verificações de comportamento, não jornadas adicionais. O mesmo vale para os testes automatizados do repositório.

| Organização | Verificadas | Fora do modelo inicial |
|---|---:|---|
| Mosaico | 34 | Nenhuma |
| Atlas | 34 | Nenhuma |
| Horizonte | 33 | J05, autonomia por papel |
| Semente | 28 | J03, J04, J13, J29, J30 e J31 |
| Nexo | 28 | J03, J04, J13, J29, J30 e J31 |

As seis exclusões em Semente e Nexo exigem organograma formal para importar posições, consultar reporte, transferir unidades ou planejar e aplicar cenários. Os ensaios temporários de J08 e J12 estão contabilizados e identificados separadamente. Os 13 casos excluídos não contam como passagens.

## O que mudou nas seis frentes

1. **Estrutura.** A referência usa o identificador da unidade, posição, círculo ou papel existente. A cooperação admite reciprocidade e ciclos. Dependência relaciona duas equipes. Representação liga uma equipe ao papel ou à posição que fala por ela. Nenhum vínculo por si confere permissão ou cria chefia. Não há cadastro paralelo de acordos por pessoa.
2. **Autoridade.** A organização descreve o assunto, onde vale, quem decide, o período e o limite opcional em reais. A decisão registra a versão e os ocupantes. Aprovar e consentir exigem resposta explícita. Consultar permite parecer. Informar permite acompanhar. Troca de ocupante exige revisar. Para efetivar uma transferência também é necessária a permissão de gestão do organograma. É possível exigir aprovação para mover uma unidade. Essa escolha é explícita e vale até a retirada da regra.
3. **Experiência.** A administração escolhe e antevê a entrada. A pessoa acessa a ficha pelo mapa, consulta o responsável, envia a proposta e acompanha a rodada. Uma transferência começa arrastando a unidade. A revisão de metas aceita participantes da estrutura e remove repetições.
4. **Persistência.** Migrações aditivas 987 a 992, política de isolamento por organização, versões e registro de eventos. Negociação usa o módulo de metas. O acordo preserva os termos negociados. Alterar uma métrica continua sendo operação independente.
5. **Validação.** Cinco organizações fictícias criadas na interface. Contas e dados estruturais preparados por API, convites em ambiente local, seis contas com sessões separadas. A cooperativa da décima segunda rodada foi configurada pela interface. A autonomia de pessoas sem treinamento ainda depende do piloto humano. Capturas anteriores usam o frontend da base e posteriores usam a branch, com bases de teste recriadas. Alguns pares mostram o ponto inicial e a ação que passou a existir.
6. **Operação.** Build concluído com aviso de tamanho de pacotes. Passaram 902 + 8 testes web e 27 testes selecionados de integração com PostgreSQL e 19 de migração. A primeira execução em Docker sofreu falha de armazenamento. O ensaio foi repetido em PostgreSQL 18.7 local isolado. Uma cópia física com WAL foi iniciada separadamente. Contagem de organizações, quantidade de registros e resumo do conteúdo ordenado de 55 documentos de estrutura e decisões coincidiram. A instância restaurada foi encerrada.

## Evidências por arranjo

| Organização | Referências usadas na negociação | Transferência verificada | Verificações de API |
|---|---|---|---:|
| Mosaico | liderança Comercial e papel de Triagem | duas aprovações e dois consentimentos | 9 |
| Horizonte | direção e liderança Comercial com ocupante coincidente | duas aprovações | 8 |
| Semente | círculo Formação e papel de formação | sem organograma formal no caso | 5 |
| Atlas | papel de Produto e liderança de Atendimento | uma aprovação, destino sem titular | 8 |
| Nexo | papel do Norte e núcleo Sul | sem organograma formal no caso | 5 |

As cinco verificações comuns foram visibilidade, decisão em duas rodadas, cooperação cíclica, privacidade da negociação e ativação reversível. Os três casos formais acrescentaram transferência, ciclo de reporte recusado e republicação de importação sem duplicar posição. Na Mosaico, dois cenários e recusa de aplicação antes da decisão. A rodada de metas mudou o prazo de quatro para cinco horas, coletou aceites, reabriu a versão vigente e negou acesso a outra conta.

Ensaios adicionais em cada organização verificaram a entrada com e sem organograma, restaurando a configuração inicial. Propostas vinculadas aceitaram R$ 2.499 e R$ 2.500 e recusaram R$ 2.501. Mandato vencido, referência sem ocupante, lista vazia e decisor trocado foram recusados sem criar decisão. A recusa não guarda o pedido para retomada automática. Testes de largura no seletor usaram respostas sintéticas com 0, 1 e 1.000 referências entre 320 e 1.920 px. Não medem desempenho do servidor em escala.

Testes de regressão duráveis em `tests/server/structure-decisions.test.ts`, `tests/server/goals.integration.test.ts`, `tests/server/administration.test.ts`, `tests/browser/hybrid-goal-contracting.ts` e `web/tests/organization-entry.test.ts`. O procedimento de testes do projeto está em [testing.md](../testing.md). Os ensaios locais das cinco organizações dependem de dados descartáveis. A matriz explicita os percursos a repetir.

## Segunda rodada · verificações complementares

A galeria reúne 1.032 capturas organizadas por modelo e 350 comparações. Os pares identificam o estado de referência, que pode ser a main, a primeira rodada local ou uma etapa da mesma jornada. Cada série usou dados fictícios. As 35 verificações de API da primeira rodada são uma medida diferente das 35 combinações da matriz verificadas após a segunda rodada.

- **Continuidade.** Submetemos uma proposta de governança e reabrimos o mesmo endereço em quatro estados do organograma, desativado, ativado, desativado e reativado. Conferimos IDs, ocupantes, revisões e conteúdo vigente e restauramos as configurações. Em ambientes sem governança, ela foi ativada temporariamente para o teste. Na Semente, o servidor recusou a tentativa no círculo raiz. A autora pôde propor no círculo de que participava.
- **Autoridade e sucessão.** A autora preparou uma proposta sem receber permissão de definir sua própria autoridade. A vaga impediu resposta e reenvio. A nova rodada substituiu os participantes, retirou a consulta do antigo ocupante e preservou a autoria original no histórico. Na Semente, a autoatribuição foi ativada temporariamente no círculo. Uma pessoa de fora foi barrada e uma integrante assumiu. O teste restaurou a configuração. A mudança de propósito por edição direta foi recusada e encaminhada por proposta. Nos outros três casos com papéis, conferimos também dois ocupantes na mesma ficha.
- **Proteção de transferências.** Abra a ficha da unidade, entre em Responsabilidades, defina uma autoridade e marque “Exigir aprovação para mover esta unidade”. A regra impede alterar a unidade superior diretamente. Ao arrastar, o responsável obrigatório aparece na proposta. É possível adicionar participantes. Trocar a autoridade invalida a proposta anterior. O servidor verifica a regra ao aplicar um cenário que muda a unidade superior. O caminho de cenário com decisão de governança já aprovada ainda precisa de um ensaio completo. A proteção não se propaga a outras unidades.
- **Mudança concorrente.** Uma segunda equipe foi movida enquanto havia uma transferência aprovada. O servidor recusou a aplicação desatualizada. A autora comparou as origens, confirmou a atual e solicitou nova rodada. O teste conferiu que as respostas foram zeradas e que o vínculo independente e as duas origens permaneceram registrados.
- **Suspensão.** A mesma sessão perdeu leitura e voto após suspensão. A tela indicou “Decisão em espera”. O teste cancelou a pendência e reativou a conta fictícia. Nas três estruturas formais, a troca de posição com vigência futura preservou outras atribuições. Na Nexo, a ocupação passou a incluir também o círculo da função. O teste inicial esperava apenas o papel, foi corrigido e repetido. A recuperação de uma conta definitivamente encerrada está fora desse ensaio.
- **Vínculos.** Exercitamos reciprocidade, destino incompatível, filtragem de funções elegíveis, vigência inválida e correção. Renomear o assunto manteve a referência e a versão anterior. A validação usa três tipos específicos. Não foi implementado um editor genérico de relações.

## Terceira rodada · privacidade e histórico

- **Entrada com convite.** Nas cinco organizações, a busca de uma integrante sem posição não revelou o grupo restrito nem a informação pessoal. Nos casos com cargos, a ficha não expôs a faixa salarial. Nos demais o módulo estava indisponível.
- **Enviar só uma sugestão.** Duas pessoas registraram interpretações divergentes em páginas pessoais. Em Compartilhar página, a autora redigiu a sugestão em branco, conferiu o texto e o destinatário e enviou. O destinatário viu a autoria da sugestão e apresentou objeção. A autora leu a justificativa. A página, seu título e o texto original permaneceram privados. Quatro casos permitiram testar entradas e saídas de círculos. Na Semente, a governança recusou a mudança direta. A décima oitava rodada verificou a mudança por papéis criados com governança.
- **Escuta.** Em Mosaico, Horizonte e Atlas, quatro respostas não geraram agregado visível. Com cinco respostas, o agregado apareceu e o comentário isolado permaneceu oculto. Semente e Nexo não usavam esse módulo. J22 verifica a parcela aplicável a cada modelo. O teste adicional de J12 aparece na décima oitava rodada.
- **Histórico.** Uma conta vinculou uma página compartilhada e outra aprovou. A autoridade mudou e a decisão conservou a autoria e a versão original da regra. Ao arquivar a página, o histórico deixou de fornecer o título e o endereço. Os testes de integração cobrem também a desativação do módulo. Esta evidência vale para páginas da Base. Falta testar revogação individual de anexos e documentos abertos em outras abas.

## Quarta rodada · troca de revisores das metas

J11 combinou dois planos em cada organização. No primeiro, a contraproposta mudou o prazo de quatro para cinco horas. No segundo, o grupo de revisão mudou depois do aceite da entrega e antes da aprovação coletiva. A preparação do segundo plano e as mudanças na estrutura usaram a API. A coordenação conferiu a troca na interface, confirmou a equipe e solicitou uma nova rodada. A conta anterior perdeu acesso e o servidor recusou o voto na primeira rodada. A segunda rodada publicou a revisão 2, mantendo a versão 1 do compromisso de cinco horas.

Na Mosaico, Atlas e Nexo houve troca de ocupante de um papel. No Horizonte mudou a pessoa na posição. Na Semente, uma pessoa de fora do círculo não pôde se atribuir o papel. O ensaio prosseguiu em Formação com dois integrantes habilitados. Um deles saiu do papel e o outro aprovou a segunda rodada. A opção de autoatribuição foi desativada após o ensaio.

## Quinta rodada · vocabulário e linhas de reporte

- **Nomes locais.** Em Configurações → Dados da organização, a prévia mostra como os termos aparecem na escolha de responsáveis. Em Mosaico, Atlas e Horizonte, usamos Área e Posto para unidade e posição. Em Semente e Nexo, usamos Área e Função para círculo e papel. Salvamos, reabrimos e buscamos por Área. Os nomes locais também são usados na seleção de revisores de metas e nas principais ações do editor do organograma. Textos explicativos ainda podem mencionar os conceitos originais. As configurações antigas continuam válidas.
- **Comitê.** Usamos um círculo com dois vínculos de cooperação. Na Semente, usamos o círculo Formação que já existia. Criamos os vínculos via API e consultamos pela interface. Uma conta desse coletivo não pôde aprovar a decisão de outra equipe. O decisor indicado aprovou. Restauramos os termos iniciais e verificamos identificadores, vínculos e subordinação. O teste cobre o resultado revisado de J15. A criação de tipos arbitrários com propriedades próprias do aceite anterior continua fora dessa implementação.
- **Vendas.** A preparação criou Vendas dentro de Comercial. Conferimos o nível e a unidade superior no editor, criamos duas posições vagas e tentamos fazer a chefia se reportar à posição subordinada. A tela desabilitou o salvamento até a correção, sem apagar o título em edição. A ficha da posição subordinada confirmou o novo título depois de reabrir. O teste de vigência futura de ocupação é separado, em J14.

## Sexta rodada · reorganização e objeções

- **J29.** Em Mosaico, Horizonte e Atlas, a equipe Sucesso do cliente partiu de Comercial. Os dois cenários previam destinos diferentes, Experiência e Operações. As propostas foram criadas e aprovadas por API. Conferimos as alternativas no navegador, aplicamos a primeira pela interface e repetimos pela API. A data de aplicação foi a mesma e a revisão não avançou novamente. O servidor recusou aplicar a segunda alternativa sobre o mapa alterado.
- **J30.** A tela agora compara o vínculo inicial, o proposto e o vigente quando o cenário está desatualizado. Usamos “Preparar nova versão” para partir do mapa atual. Registramos pela API uma objeção sobre a cobertura dos chamados em aberto. Na interface, mudamos o destino para Comercial e voltamos pelo novo rascunho até a decisão anterior. O texto da objeção permaneceu visível na aba Decisão da proposta original. A nova proposta exigiu outra decisão. A tentativa de aplicar sem aprovação foi recusada. O vínculo com o cenário anterior só é exibido quando a conta ainda pode consultar a respectiva proposta.
- **Limite de modelo.** Em Horizonte e Atlas a criação inicial foi recusada com Governança desligada. Ativamos o módulo para os ensaios e restauramos os valores originais em seguida. Naquela rodada, esses quatro casos ficaram parciais. A sétima rodada cobre a configuração original. O teste de aprovação usa a conta habilitada no círculo de origem. Não demonstra uma aprovação hierárquica sem círculo. A data planejada não executa a mudança automaticamente.

## Sétima rodada · cenários sem Governança

No Horizonte e na Atlas, a administração abriu Organograma → Histórico → Cenários futuros → Definir quem aprova. Na primeira organização escolheu a posição Direção Comercial. Na segunda, o papel Priorizar entregas. A regra vale para os cenários do organograma inteiro, com Governança desligada. A referência acompanha os ocupantes da função. Nenhuma pessoa recebe poder de editar o organograma por aprovar um cenário.

1. A conta administradora enviou dois cenários para Relacionamento, um em Comercial e outro em Operações. Outra conta aprovou ambos sem que o mapa mudasse. Uma terceira conta recebeu recusa de acesso.
2. A autora aplicou a primeira alternativa. A repetição devolveu a mesma data de aplicação. A segunda ficou desatualizada. A tela comparou os três estados e o servidor recusou a tentativa de aplicá-la.
3. A autora preparou uma nova versão a partir do mapa vigente. A conta revisora apresentou uma objeção. Ao mudar o destino para Experiência, a nova proposta ficou pendente, sem herdar aprovações. A autora consultou a objeção pelo vínculo de origem. As duas organizações mantiveram Governança desligada durante todo o percurso.
4. No teste de integração, uma regra específica de transferência exigiu aprovação adicional. O servidor recusou omitir essa regra, trocar os participantes, reutilizar a decisão após troca de ocupante ou aplicar a mudança depois de ativar Governança. O teste de repetição confirmou uma única aplicação. Com Governança ligada, continua valendo o fluxo de propostas do círculo. Uma transferência protegida nesse fluxo continua bloqueada pelo servidor.

Os testes representam uma regra geral de cenários e regras adicionais por unidade que muda de lugar. Não cobrem toda combinação de política local, de origem e de destino. A data prevista no formulário não cria um agendamento. O responsável confirma o horário após aprovação.

## Oitava rodada · execução agendada

J31 foi exercitada em Mosaico, Horizonte e Atlas com o serviço local em execução, relógio real e contas distintas. As aprovações usaram a API. Na interface, agendamos para o dia seguinte e remarcamos para segundos depois. O servidor recusou a aplicação antecipada e o cancelamento com versão antiga. Uma transferência concorrente por API levou Projetos de Comercial para Experiência antes da execução prevista para Operações.

O serviço bloqueou a mudança uma vez. A interface mostrou a divergência e permitiu preparar outra versão. Sem nova aprovação, o servidor recusou a aplicação. Depois do novo aceite e da confirmação de horário na interface, o serviço transferiu Projetos para Operações. Conferimos o resultado após recarregar, o histórico das duas versões, a manutenção da parceria com Comercial e a mesma data de aplicação ao repetir o pedido.

O teste de integração adicional executou duas chamadas concorrentes ao serviço no mesmo processo. Também cobriu cancelamento e horário vencido. Não aguardamos um dia inteiro. Ainda é preciso testar recuperação após interrupção e o caso em que o serviço não consegue abrir a sessão da conta suspensa.

## Nona rodada · o que acontece com a objeção depois de uma transferência

Retomamos as objeções registradas em J30 na configuração de origem de Mosaico, Horizonte e Atlas. A API recusou aplicar o cenário contestado. Criamos pela API uma nova proposta ligada a ele, com outro destino e o compromisso de preservar o canal de atendimento. A alternativa também foi recusada até receber a aprovação competente. Verificamos que a revisão do mapa e a unidade superior continuavam intactas após essa aprovação.

A autora aplicou a alternativa pela interface. Conferimos o novo destino por API e no histórico. O servidor continuou recusando a versão contestada e o texto da discordância anterior foi preservado. A fonte na Mosaico é a proposta do círculo. Na Horizonte e na Atlas é a decisão da posição ou papel configurado. Os cenários anteriores também estavam desatualizados, portanto a recusa isolada não prova qual condição prevaleceu. Naquela rodada ainda faltava reproduzir o efeito de um parecer majoritário. O teste foi concluído na décima sexta rodada.

## Décima rodada · retirada e reativação de Deliberações

Em cada organização, a conta proprietária ativou o plugin e abriu uma votação por API. Outra conta votou. Em Configurações → Módulos e plugins, a tentativa de desativar mostrou a votação aberta e permitiu chegar diretamente a ela. Uma requisição direta de desativação também foi recusada. O servidor negou a análise de impacto para a conta sem permissão administrativa.

A proprietária encerrou a votação pela interface, conferiu o resultado e desativou o plugin. Tanto ela como a pessoa que votou receberam recusa ao consultar o registro. A reativação pela tela recuperou o mesmo identificador, o estado encerrado e o resultado completo. O ensaio restaurou a configuração inicial nas cinco organizações. Cada uma tem oito capturas na galeria.

No banco descartável de integração, um gatilho de teste provocou falha após a gravação da configuração. A transação preservou a versão ativa, o conteúdo e a recusa a outra organização. Um teste concorrente iniciou uma votação como membro enquanto a proprietária solicitava desativação. Apenas uma das duas operações pôde prosseguir. Uma suspensão durante a retirada impediu o acesso depois da reativação. A suíte de Deliberações passou em três repetições consecutivas. Essas verificações cobrem a reversão transacional, sem substituir restauração de uma versão inteira em homologação.

## Décima primeira rodada · quem vota e quem pode ler

Na J16, uma consulta pode usar um círculo, uma unidade do organograma ou a organização inteira. A prévia mostra o caminho até a unidade e o nome de quem participa. A opção “Restringir a leitura” reserva a pergunta e o resultado a quem pode votar, à pessoa responsável e aos proprietários. A consulta não é anônima. No encerramento, as justificativas podem identificar a pessoa. A mudança de nome de uma equipe não refaz a lista registrada ao abrir.

Nas cinco organizações, a proprietária escolheu o destino, conferiu a lista e abriu a consulta na interface. Outra sessão recebeu acesso e votou por API. Uma terceira conta não obteve a pergunta, os comentários ou uma correspondência na busca de Deliberações. O mesmo link na interface mostrou a orientação genérica de acesso. O voto permaneceu após a troca de nome, a restauração do nome e o encerramento. Consultas de leitura aberta anteriores à mudança continuaram disponíveis. No teste final, uma pessoa de outro grupo com o mesmo nome não obteve acesso por link. Cada caso tem sete capturas.

- Na Mosaico, Horizonte e Atlas, duas unidades Atendimento ficaram em Comercial e Operações. A Nexo usou dois núcleos com o mesmo nome em ramos diferentes. Os homônimos desses quatro casos foram preparados pela API após a rodada. O último par de prévias permite comparar cadastros atuais e não representa uma segunda publicação.
- A Semente rejeitou uma mudança direta. O círculo raiz da organização fictícia não tinha participantes. Para testar uma mudança válida, Acolhimento criou por proposta outro círculo Formação. A proprietária usou o modo de preparação para a primeira ocupação e retomou a operação. A consulta foi aberta no segundo Formação. A renomeação e a restauração seguiram propostas de Acolhimento. A pessoa do primeiro Formação não obteve leitura.
- A API recusa publicar uma consulta restrita em canal, trocar o responsável por alguém fora do público ou abrir com uma lista diferente da prévia enviada. As migrações 989 e 990 foram aplicadas ao ambiente local já populado. A suíte de migração passou nos 19 testes. Os testes da interface, compilação e verificação de tipos também passaram.

As permissões respeitam o vínculo ativo na organização. A participação é fixada na abertura. Sair apenas da unidade não revoga o convite daquela rodada. A montagem de homônimos, a votação e a troca de nomes nesta rodada usaram chamadas de API, sem intervenção direta no banco. A evidência não mede facilidade de uso por pessoas sem treinamento.

## Décima segunda rodada · grupos, prestação de contas e reporte

A J19 começou em cinco cooperativas vazias, uma por série de testes. Elas são organizações separadas e não herdam as políticas dos cinco modelos originais. Na série da Mosaico, a cooperativa se chama Raízes. A criação de Assembleia geral, Conselho fiscal e Célula de compras usou apenas a interface. Cada grupo ocupa um círculo no mapa, dentro do contêiner da organização. Essa localização não atribui chefia nem poder de decisão.

A célula presta contas ao conselho e o conselho à assembleia. A interface recusou fechar um ciclo de reporte. Os dois reportes de teste foram retirados. A reabertura em outra sessão confirmou os grupos, as duas prestações de contas e a ausência de participantes. O roteiro de vínculos foi repetido separadamente nas cinco organizações originais, com grupos da própria estrutura. Três tentativas iniciais de reabertura usaram a organização errada no roteiro e foram repetidas com a sessão correta.

Reporte não aceita ciclos, mesmo entre assuntos distintos. A prestação de contas verifica ciclos por assunto. Só contam períodos com vigência simultânea. Os testes de interface cobriram o mapa e o botão de criação nas larguras 320, 390, 768 e 1280 px na Raízes.

## Décima terceira rodada · conflitos entre autoridades

Nas cinco organizações, a administração atribuiu a avaliação de carreira a uma função. Ao indicar outra para o mesmo assunto, o formulário mostrou a regra existente e manteve as escolhas. Ao corrigir o assunto para “Prioridade das entregas”, foi possível salvar. Uma segunda conta encontrou as duas respostas pesquisando por assunto. As funções são dados de teste e não recomendações de gestão.

O servidor compara assunto sem distinção de acento, maiúsculas e espaços repetidos. A vigência inclui o último dia. Duas áreas distintas podem ter regras diferentes. Uma regra da organização inteira cobre todas as áreas. Tetos de valor não eliminam a sobreposição porque ambos começam em zero. Regras antigas conflitantes impedem o andamento de propostas vinculadas enquanto o conflito se aplicar. Isso não protege ações sem regra vinculada.

## Décima quarta rodada · uma pessoa, duas equipes

Na J07, a administração procurou a pessoa antes de adicionar uma participação. A conta da própria pessoa repetiu a busca depois da mudança, encontrou uma ficha e abriu a regra de prioridades. A ficha apresenta quem orienta cada assunto, a função e a área de origem. O detalhe explica o vínculo e permite conferir a regra. A verificação incluiu nomes dos ocupantes, área, função responsável, preservação de todos os vínculos anteriores por ID e leitura em 390 px.

A segunda participação foi preparada pelas APIs locais. Mosaico, Horizonte e Atlas receberam uma posição em Comercial. A Nexo recebeu um papel no Núcleo Leste. Na Semente, a administração usou o modo de preparação, atribuiu o papel em Acolhimento e retomou a operação. Os testes de perfil não medem facilidade de cadastrar essa participação pela interface. As capturas mostram duas etapas da jornada e contas distintas. A visualização não concede novas permissões. As regras locais não passam automaticamente a subunidades.

A suíte web passou com 900 testes da aplicação e 8 do editor, incluindo os casos novos de vigência, múltiplos vínculos e subunidades. O teste de alteração de acesso recebeu uma resposta simulada específica para a consulta de autoridades.

## Décima quinta rodada · conciliar a próxima planilha

A J03 foi exercitada com CSV no organograma da Mosaico, da Horizonte e da Atlas. Os três testes usaram duas contas fictícias temporariamente com o mesmo nome, restaurado ao final. Na interface, associamos Setor a Unidade e cada matrícula ao ID local correto. Nenhuma posição foi gerada com matrícula pendente. A escolha vale para o lote atual. O produto não mantém uma tabela permanente de matrículas externas.

A primeira carga criou duas posições. A repetição manteve os IDs e a contagem. A terceira mudou um título, sem trocar os ocupantes. A prévia mostra cada posição por extenso e permite editar uma linha por vez. Uma edição pendente bloqueou o envio até a revisão. A segunda sessão usou API para aplicar outra carga e repetir a publicação do mesmo lote. A primeira sessão recebeu uma recusa por prévia antiga, atualizou a prévia, conferiu o título concorrente e concluiu a revisão. As posições conservaram seus IDs e ocupantes quando a coluna de pessoa foi omitida. Os trabalhos de publicação foram processados apenas no ambiente local de teste.

A primeira execução revelou um código de erro sem tradução. Corrigimos a mensagem e repetimos o teste nos três casos. O build e os 910 testes web passaram. Não se extrapola a validação do CSV para PDF, apresentações ou planilhas XLSX.

## Décima sexta rodada · discordar e preservar o registro

Na J23, cinco contas votaram por API numa consulta aberta à organização em cada arranjo. Quatro apoiaram a mudança e uma registrou uma preocupação com os pedidos urgentes. A responsável publicou o encaminhamento na interface. Nem os votos nem o texto publicado alteraram a versão da estrutura. A API recusou uma tentativa de alteração por uma pessoa sem permissão. Depois da decisão autorizada, verificamos novamente a recusa usando a conta de alguém que votou a favor e conferimos que a versão permaneceu intacta.

Nos três organogramas, a gestão alterou o nome da unidade Expedição. Na Nexo, uma alteração direta autorizada mudou o propósito do papel. Na Semente, o modo direto foi recusado até para a proprietária. A proposta do círculo exigia participação de duas pessoas. A tentativa de decidir com um consentimento foi recusada. A segunda integrante respondeu pela interface. A proposta foi adotada e aplicada em seguida. A versão anterior permaneceu vigente até a aplicação. As alterações e etapas de governança usaram a API local, salvo a resposta indicada.

A pessoa que discordou abriu o resultado novamente nas cinco organizações e encontrou sua justificativa. A consulta era identificada e visível na organização. Os testes de leitura restrita estão descritos na J16. Os módulos desativados antes do teste foram desativados novamente. As capturas mostram a consulta e a alteração estrutural como operações distintas. Não há vínculo automático entre ambas.

## Décima sétima rodada · delegação com limite e espera

Em cada organização, abrimos propostas vinculadas de R$ 2.499 e R$ 2.500 e verificamos a recusa de R$ 2.501. Depois da abertura, alteramos a vigência da primeira autoridade para uma data passada. A conta responsável encontrou a proposta no filtro de espera e não conseguiu aprovar. O ensaio não dependeu de avançar o relógio. O teste de integração também cobriu o cancelamento e a retirada do caso da espera.

Na segunda proposta, desocupamos uma posição nos três organogramas e um papel na Semente e na Nexo. A vacância interrompeu as respostas sem encaminhar o caso à chefia. A pessoa que entrou não encontrou a proposta e recebeu uma recusa ao tentar responder pelo ID. A autora conferiu a troca e abriu uma segunda rodada. Só então a pessoa nova teve acesso e aprovou. A nova rodada começou sem respostas. A anterior permaneceu no histórico da decisão. Na Semente, a nova ocupação foi configurada em preparação e o modelo voltou à operação.

As mutações foram feitas pela API e as consultas pelo navegador, em sessões independentes. A fila aparece ao carregar os dados e preserva a audiência autorizada. Propostas já abertas ficam retidas. Pedidos sem autoridade válida desde o início continuam recusados antes da criação. A fila não infere autoridade para operações avulsas, não cria um rascunho com o pedido recusado e não inicia a segunda rodada por conta própria.

## Décima oitava rodada · mudança de papéis, desligamento e sigilo

Na Semente, o círculo aprovou dois papéis por proposta, com consentimento dos dois participantes. Na Nexo, a gestão pôde criá-los diretamente. Programamos a saída do primeiro papel e a entrada no segundo para o mesmo instante. Na ficha e nos dados do servidor, verificamos a preservação de um papel independente na Semente e dois na Nexo. A segunda ocupação também tinha prazo. Suspendemos o vínculo com a organização, conferimos que a sessão aberta perdeu leitura e aprovação e reativamos depois do prazo. O papel vencido não voltou. A decisão continuou em espera, sem sucessor, e a autora pôde cancelá-la. O teste usa duas vigências coordenadas pela API. Não comprova transferência atômica dos dois papéis nem exclusão definitiva da conta. Na Semente, as ocupações foram agendadas em preparação, seguida de retorno à operação.

A autora da sugestão original passou por dois círculos por meio de papéis com vigência limitada. Testamos a busca, o acesso direto e o texto que chegou à pessoa destinatária antes, durante e depois das participações. A nota pessoal continuou privada. No fim, os vínculos da autora eram os mesmos do início.

Em uma etapa adicional ativamos temporariamente Cargos e Organograma nas duas organizações fictícias para testar a escuta. O resultado ficou oculto com quatro respostas. Com cinco, apareceu o agregado, sem o tema mencionado por uma única pessoa nem IDs de respondentes. As configurações anteriores foram restauradas, com igualdade conferida por API, e o acesso aos módulos voltou a ser recusado. Os registros fictícios de ensaio continuam armazenados com os módulos desligados. As telas de escuta representam essa etapa opcional. Os processos de automação de escuta e transferência que permaneceram abertos após o registro dos resultados foram encerrados localmente.

## Décima nona rodada · transferência entre áreas

Em cada organização, Comercial exigiu aprovação para liberar Expansão regional e Operações exigiu consentimento para recebê-la. A tela identificou as duas funções e os ocupantes atuais. Antes do envio, foi preciso confirmar as regras. Duas contas responderam separadamente. Conferimos o vínculo original até a aplicação e o novo destino após recarregar o organograma.

A API recusou edição direta nos cinco casos. Também recusou o cenário em lote em Mosaico, Horizonte, Atlas e Semente. O teste automatizado em PostgreSQL recusou omissão e troca de participante ou rito, duplicação de regra na área e resposta depois de alterar a regra. A proposta desatualizada permite cancelamento. A saída para o topo fica bloqueada quando exige revisão e ainda não tem um destino selecionável nesse fluxo.

Em Semente e Nexo ativamos o organograma temporariamente e usamos papéis como responsáveis. Restauramos os módulos e verificamos o bloqueio de acesso ao mapa. Em Semente conferimos a política efetiva de um círculo participante. Em Nexo comparamos vínculos, nomes e ocupantes de papéis e círculos, sem ensaio de cenário em lote. Os dados de teste permanecem isolados. O critério de J08 cobre a transferência de unidades. Não há ensaio equivalente de movimentação de círculos.

## Vigésima rodada · ordem e revisão das decisões

J17 e J33 estavam adiadas no estudo. Testamos os critérios revisados nas cinco organizações. Cada ensaio partiu de uma proposta com duas funções, cada uma com um ocupante distinto. No fluxo em sequência, a segunda função não pôde decidir antes da primeira, depois de uma objeção nem no início da rodada revista. Pessoas repetidas em etapas diferentes são recusadas. A escolha de sequência vale para aquela proposta. Não há geração automática de extensões nem imposição de uma ordem para todas as compras da organização.

No segundo ensaio, vinculamos uma página compartilhada, reduzimos a cotação de R$ 4.000 para R$ 3.500 e conferimos que apenas a segunda aprovação caiu. Após alterar a página no editor, o servidor recusou concluir com as aprovações antigas. A revisão reiniciou as duas etapas. Depois de ambas, o autor registrou a conclusão uma vez e a repetição foi recusada. A ação registra a providência declarada pelo autor. Não cria ordem de compra externa. A verificação de acesso à fonte inclui a página privada, o módulo desligado e o arquivamento. A versão da página usa a revisão da linha no PostgreSQL, de modo conservador. Uma alteração de metadados pode exigir nova análise.

## Rodada 21 · disponibilidade, fontes e reaproveitamento

- **J27 e J28.** A mesma pessoa recebeu 60% e 55% na primeira semana e 55% na seguinte. Uma terceira conta fez uma sugestão, sem consultar o plano ou editar o total. A pessoa contestou os 115% e informou que o conflito persistia mesmo a 100%. Após outro ajuste, confirmou melhora a 90%. A soma serve como sinal. O histórico semanal tem oito registros. A edição exige gestão das configurações e a consulta individual também é permitida à pessoa afetada. Os grupos e nomes são os registrados no momento da distribuição.
- **J20.** Em Responsabilidades, duas relações com a mesma origem entraram como texto. A publicação ficou bloqueada até completar a relação ambígua. O servidor confirmou os mesmos identificadores no mapa. O leitor reconhece “coopera com” e “depende de” entre equipes preexistentes, com assunto após dois-pontos. Outras frases exigem interpretação manual. O lote aceita até 30 linhas. Um teste de API verificou recusa de referência externa, nome desatualizado, falta de permissão e repetição sem duplicação.
- **J21.** Comparamos práticas de duas áreas para o mesmo assunto, com limites de R$ 1.000 e R$ 2.000. O rascunho recebeu texto e assunto. A escolha de função e de R$ 750 foi explícita. A próxima tentativa preservou o limite local. A operação reutiliza autoridades descritivas vigentes, sem biblioteca de modelos ou cópia de regras obrigatórias.
- **J32.** Um pedido vago abriu um roteiro local com alternativas. Testamos uma função já disponível e um pedido de extensão que podia ser baixado para revisão. A configuração ficou idêntica. O roteiro não consulta documentos, envia solicitações ou constrói plugins.

## Condições para liberar

- **Autoridade obrigatória.** Limites financeiros continuam restritos a propostas vinculadas. Transferências ficam protegidas quando a regra é ativada. Ainda é preciso testar os demais caminhos de escrita, incluindo importação e remoção. A política de transferência é permanente até sua retirada, não admite teto financeiro nem vigência temporária e não substitui permissões de acesso.
- **Privacidade e continuidade.** Conferir revogação de anexos, abas abertas e acessos após desligamento definitivo. Preservar histórico sem reabrir material restrito.
- **Mudança estrutural.** Verificar em homologação a continuidade do serviço, a recuperação após indisponibilidade e a suspensão da conta responsável antes do horário marcado.
- **Cobertura.** Repetir os fluxos críticos no candidato final de homologação. Conferir os 13 casos fora do modelo se os módulos forem ativados. Revisar a atribuição de quem pode planejar disponibilidade e o tratamento de histórico após remoção de equipes.
- **Homologação.** Medir espaço livre, cópia e restauração do banco e arquivos em ambiente separado, aplicar as migrações sobre uma cópia da versão anterior e executar testes por conta e organização. Confirmar compatibilidade com a versão anterior antes da reversão. Conferir tempo de consulta, bloqueios de banco, falhas de autorização, conflitos e erros de servidor sob carga.
- **Reversão.** Diante de vazamento, efeito duplicado, decisão incorreta ou falha de migração, interromper novas alterações pelos mecanismos operacionais disponíveis, preservar evidências e suspender a expansão. Voltar o aplicativo à versão anterior apenas após ensaio de compatibilidade, mantendo tabelas aditivas e dados. Reconciliar eventos posteriores ao backup antes de considerar restauração. Revalidar os acessos e as cinco entradas. Não há chave global de desligamento demonstrada.

## Teste com pessoas que nunca usaram o OrgMap

Recrutar uma dupla por arranjo, uma pessoa administradora e outra participante. Usar uma organização vazia e nomes inéditos. Evitar mencionar os rótulos dos botões. Pedir que pensem em voz alta e registrar a primeira escolha, tempo, retornos, erros e pedidos de ajuda. Obter consentimento antes de gravar.

1. “Monte sua equipe como ela trabalha hoje. Mostre onde outra pessoa começará e entre com a segunda conta.”
2. “Mostre duas equipes que cooperam sem mandar uma na outra. Quem pode autorizar uma compra de R$ 2.500? E de R$ 2.501?”
3. “Envie uma proposta, discorde com a outra conta, altere os termos e descubra qual versão vale.”
4. “Troque quem ocupa a função, tente agir com a conta antiga e explique quem pode continuar.”
5. “Combine um prazo de atendimento com outra equipe. Peça cinco horas em vez de quatro e mostre o que ficou valendo.”
6. “Se houver hierarquia, transfira uma equipe com aprovação. Caso contrário, mude uma parceria sem criar chefia. Encontre a decisão original.”
7. “Você recebeu dois plantões que se sobrepõem. O total voltou a 100%, mas o conflito continua. Como você avisa isso e verifica se foi resolvido?”
8. “Adapte a regra de viagem de outra área sem trazer o limite dela. Depois altere só a cotação de um pedido e mostre quais confirmações continuam válidas.”

Critério proposto para o piloto — todas as duplas devem identificar corretamente quem decide e reconhecer impedimentos sem produzir ação indevida. Pelo menos quatro das cinco devem concluir cada tarefa aplicável sem orientação, com relato separado para tarefas de menor amostra. Repetir com novos participantes após corrigir erros críticos. Nenhuma sessão humana foi realizada nesta rodada.
