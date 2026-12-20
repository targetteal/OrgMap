# Organograma, Cargos e Objetivos

Os três plugins têm ativação por organização na página **Plugins**. Para começar com dados formais, ative Organograma. Para manter a estrutura completa, ative também Cargos e Objetivos. A pessoa proprietária ajusta permissões delegadas em **Configurações → Permissões administrativas**. A decisão de autorização é aplicada pela API e pelos workers.

| Plugin | Rota | Responsabilidade |
| --- | --- | --- |
| Organograma | `/organograma` | Níveis e unidades formais, reporte entre posições, ocupações com vigência, vistas e capturas. |
| Cargos | `/cargos` | Catálogo, fichas versionadas, modelos, propriedades tipadas, faixas salariais sob permissão e escuta do trabalho praticado. |
| Objetivos | `/goals` | Objetivos, responsáveis, períodos, indicadores, medições, desdobramento e padrões por cargo. |

A ocupação associa membro e posição. A posição tem sua própria identidade, mesmo vaga. Círculos e papéis continuam a representar vínculos da estrutura viva. A visão que cruza os dois contextos usa a identidade do membro e tem como destino os círculos reais em que ele energiza papéis.

## Objetivos

- **OKR** preserva os objetivos e resultados-chave existentes.
- **Meta tradicional** acompanha um indicador com valor inicial, alvo, unidade de medida, período e histórico. A medição usa o mesmo mecanismo de histórico e concorrência já empregado pelos resultados-chave.
- **Marco** representa uma entrega binária, com progresso de 0% ou 100% e histórico de confirmação.
- **Lista de entregas** acompanha 2 a 25 entregas distintas, com confirmação e comentário por item. O progresso é a fração de entregas concluídas.

O tipo independe do responsável e do objetivo superior. A unidade formal é um vínculo de contexto com autorização própria; o responsável continua sendo pessoa, papel ou círculo. Um padrão por cargo gera metas individuais para ocupantes elegíveis no período. A instância guarda a versão do padrão e conserva seus próprios valores. Em **Objetivos → Configurações**, a pessoa proprietária pode habilitar desdobramento, vínculo de unidade formal e padrões por cargo.

## Importar um primeiro recorte

CSV e XLSX de uma aba aceitam as colunas `nivel`, `unidade`, `posicao` e `chave`. As colunas opcionais são `unidade_pai`, `reporte`, `membro_id` e `cargo_id`. Use a chave da posição na coluna de reporte. A revisão compara o lote com a revisão vigente do mapa e mantém as linhas originais disponíveis como evidência. Documentos complementares podem ser anexados ao lote de acordo com a política de uploads da organização.

Depois de conciliar o rascunho, envie para publicação. O job aparece em **Importação e exportação** da Plataforma. Um worker autorizado revalida o rascunho e a revisão. Unidades equivalentes sob o mesmo ascendente são reaproveitadas. O fluxo atual acrescenta posições ao mapa. A movimentação posterior é feita nos detalhes do Organograma.

## Rastreabilidade das jornadas

| Jornada | Entrada e resultado verificável |
| --- | --- |
| J01 · Ativar e configurar | **Plugins** exibe três switches por organização. O teste integrado desativa e reativa plugins, verifica o bloqueio de rotas e lê novamente os vínculos dependentes. No navegador, os três switches e os links da navegação apareceram na organização fictícia. |
| J02 · Importar e conciliar | **Organograma → Importar** abre o rascunho. O teste integrado corrige duplicidade, publica, repete a operação e verifica a unidade. Outro lote percorre prévia, fila, worker e conclusão da Plataforma. |
| J03 · Manter fichas | **Cargos → Catálogo**. Teste salva uma ficha, lê ocupação e compara leitura de faixa entre proprietário e membro. |
| J04 · Manter posições | **Organograma → detalhe da posição**. Teste cria uma posição vaga, ocupa a cadeira e verifica rejeição de um ciclo de reporte. A edição usa revisão otimista do mapa. |
| J05 · Encontrar no mapa | **Organograma → Estrutura ou Pessoas**. As vistas operam sobre as unidades e posições da mesma API e abrem detalhe por link. O lançamento pela navegação principal foi conferido no navegador. |
| J06 · Comparar pares | **Organograma → Comparar unidades** mostra posições ocupadas, vagas, reportes, fichas vinculadas e progresso visível. Os denominadores acompanham as contagens. |
| J07 · Definir e desdobrar | **Objetivos → Adicionar objetivo**. Teste cria OKR, meta tradicional vinculada à unidade e objetivo superior, marco e instância de padrão por cargo. |
| J08 · Registrar progresso | **Objetivos → detalhe**. Teste mede a meta em 37% e conclui o marco em 100%. Os recortes leem os valores da mesma autoridade de Objetivos. |
| J09 · A partir de mim | **Organograma → A partir de mim**. A vista parte do membro da sessão, permite consultar um recorte de outra pessoa sob as permissões da própria sessão e reúne cargo, posição, contatos, objetivos e papéis disponíveis. |
| J10 · Formal e vivo | **Organograma → Formal e vivo**. O port lê ocupações vivas e agrupa pessoas distintas por unidade formal e círculo de destino. |
| J11 · Comparar capturas | **Organograma → Histórico**. Teste grava e lê uma captura formal. A interface compara dois registros por IDs estáveis e exibe as mudanças detectadas. |
| J12 · Responder à escuta | **Cargos → Escuta da prática**. O teste usa membros fictícios, confirma recebimento e verifica supressão com amostra pequena e ausência de IDs de respondentes no agregado. |
| J13 · Revisar a ficha | **Cargos → Escuta → Preparar proposta**. O teste bloqueia aplicação prematura, conduz consentimento em Governança, aplica a revisão e confere o incremento da versão da ficha. |

Os testes de API estão em [formal-plugins.test.ts](../tests/server/formal-plugins.test.ts). As vistas comparativas e alternativas ainda precisam de homologação com dados representativos e percursos observados com RH/DHO.

## Limites desta versão

- O importador analisa CSV e XLSX de aba única com valores. Fórmulas, macros e vínculos externos ficam fora desse contrato de importação. Documentos anexados servem de evidência, com leitura humana. A conciliação trata as linhas do lote, oferece remoção de linhas idênticas e permite corrigir vínculos. Correções inequívocas de nome de unidade e nível podem ser oferecidas em um lote posterior de mesmo nome, depois de salvas e publicadas. A atualização automática de posições importadas permanece como extensão.
- A ficha tem identidade própria em Cargos e guarda seus documentos no contrato de conteúdo rico do OrgMap. Visualizações e propriedades do catálogo operam no plugin. É possível vincular uma página da Base para consulta e usar as automações nativas dessa página. Sincronizar o catálogo como coleção da Base e disparar automações ao salvar a ficha ainda requerem um contrato entre módulos.
- Histórico compara capturas reais. A projeção de um cenário futuro governado no mapa, além da comparação de capturas, requer um contrato de mudança formal.
- A escuta recebe frequências em responsabilidades da ficha e em tópicos autorizados pela pessoa que configura o ciclo. O resultado aparece após encerramento e cinco respostas, em frequências aproximadas. Práticas acrescentadas por participantes só aparecem como tópicos recorrentes quando pelo menos cinco pessoas informam o mesmo tópico. A aplicação só aceita a versão original da proposta vinculada após adoção e aplicação em Governança.
