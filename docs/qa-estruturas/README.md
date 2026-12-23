# Estrutura e decisões · avaliação de prontidão

**Recomendação — manter em desenvolvimento.** Branch local `feat/estruturas-e-decisoes`, base `2c096eb9`. Nenhum merge ou deploy. O teste confirma operações úteis em cinco arranjos. Ainda não comprova que uma organização nova consegue configurar e operar todos os fluxos sozinha.

## Leitura da matriz

A [matriz](matriz.csv) mantém os 34 resultados do estudo de compatibilidade, seus passos e aceites anteriores, o critério revisado e a pendência por organização. A coluna de tela usa caminhos relativos à galeria entregue separadamente. Uma tela relacionada pode ilustrar só a primeira etapa. “Verificada” exige o critério revisado aplicável ao arranjo. “Parcial” indica alguma etapa ou condição testada, inclusive por API. “Fora do modelo” vale só para a configuração montada. As sete jornadas adiadas pelo estudo permanecem visíveis.

| Cobertura | Combinações |
|---|---:|
| Verificada | 10 |
| Parcial | 87 |
| Não testada integralmente e sem percurso por organização | 25 |
| Fora do modelo montado | 13 |
| Adiada no estudo | 35 |
| Total | 170 |

J01 e J06 cobriram os critérios revisados nos cinco casos. As 35 verificações da API são verificações de comportamento, não jornadas adicionais. O mesmo vale para os testes automatizados do repositório.

## O que mudou nas seis frentes

1. **Estrutura.** A referência usa o identificador da unidade, posição, círculo ou papel existente. Um vínculo de cooperação admite reciprocidade e ciclos. Nenhum vínculo por si confere permissão ou cria chefia. Não há cadastro paralelo de acordos por pessoa.
2. **Autoridade.** A organização descreve o assunto, onde vale, quem decide, o período e o limite opcional em reais. A decisão registra a versão e os ocupantes. Aprovar e consentir exigem resposta explícita. Consultar permite parecer. Informar permite acompanhar. Troca de ocupante exige revisar. Para efetivar uma transferência também é necessária a permissão de gestão do organograma.
3. **Experiência.** A administração escolhe e antevê a entrada. A pessoa acessa a ficha pelo mapa, consulta o responsável, envia a proposta e acompanha a rodada. Uma transferência começa arrastando a unidade. A revisão de metas aceita participantes da estrutura e remove repetições.
4. **Persistência.** Migrações aditivas 987 e 988, política de isolamento por organização, versões e registro de eventos. Negociação usa o módulo de metas. O acordo preserva os termos negociados. Alterar uma métrica continua sendo operação independente.
5. **Validação.** Cinco organizações fictícias criadas na interface. Contas e dados estruturais preparados por API, convites em ambiente local, seis contas com sessões separadas. A configuração do zero sem assistência permanece uma hipótese a testar. Capturas anteriores usam o frontend da base e posteriores usam a branch, com bases de teste recriadas. Alguns pares mostram o ponto inicial e a ação que passou a existir.
6. **Operação.** Build concluído com aviso de tamanho de pacotes. Passaram 896 + 8 testes web e 27 testes selecionados de integração com PostgreSQL. A primeira execução em Docker sofreu falha de armazenamento. O ensaio foi repetido em PostgreSQL 18.7 local isolado. Uma cópia física com WAL foi iniciada separadamente. Contagem de organizações, quantidade de registros e resumo do conteúdo ordenado de 55 documentos de estrutura e decisões coincidiram. A instância restaurada foi encerrada.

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

## Condições para liberar

- **Autoridade obrigatória.** Hoje o limite restringe apenas decisões que referenciam a regra. Um editor autorizado ainda pode editar o organograma diretamente. Definir quais operações exigem decisão e aplicar essa exigência no servidor em todos os caminhos correspondentes. Testar regras empatadas, escopos incompatíveis, destino vago, saída do responsável e revalidação de pendências. Nenhuma pessoa deve herdar poder por proximidade no mapa.
- **Privacidade e continuidade.** Completar J10, J12, J14, J22, J26 e J34 com contas distintas e revogação durante a sessão. Conferir busca, totais, anexos, cópias compartilhadas e acessos após desligamento. Preservar histórico sem reabrir material restrito.
- **Mudança estrutural.** Completar J13 e J29–J31. Alterar a base depois da aprovação, exigir nova revisão, comparar alternativas e demonstrar que aplicação repetida não duplica efeitos. Não prometer agendamento nesta versão.
- **Cobertura.** Resolver as pendências da matriz para o escopo de lançamento. As adiadas J17, J20, J21, J27, J28, J32 e J33 precisam de decisão explícita de escopo antes de qualquer alegação de cobertura total.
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

Critério proposto para o piloto — todas as duplas devem identificar corretamente quem decide e reconhecer impedimentos sem produzir ação indevida. Pelo menos quatro das cinco devem concluir cada tarefa aplicável sem orientação, com relato separado para tarefas de menor amostra. Repetir com novos participantes após corrigir erros críticos. Nenhuma sessão humana foi realizada nesta rodada.
