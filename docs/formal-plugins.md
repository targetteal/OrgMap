# Organograma, Cargos e Objetivos

Os três plugins têm ativação por organização em **Configurações → Módulos e integrações**. Para começar com dados formais, ative Organograma. Para manter a estrutura completa, ative também Cargos e Objetivos. A pessoa proprietária ajusta permissões delegadas em **Configurações → Permissões administrativas**. A decisão de autorização é aplicada pela API e pelos workers.

| Plugin | Rota | Responsabilidade |
| --- | --- | --- |
| Organograma | `/organograma` | Níveis e unidades formais, reporte entre posições, ocupações com vigência, importações, vistas, capturas e cenários. |
| Cargos | `/cargos` | Catálogo, fichas versionadas, publicação na Base, propriedades tipadas, faixas salariais sob permissão e escuta do trabalho praticado. |
| Objetivos | `/goals` | Objetivos, responsáveis, períodos, indicadores, medições, desdobramento e padrões por cargo. |

A ocupação associa membro e posição. A posição tem sua própria identidade, mesmo vaga. Círculos e papéis continuam a representar vínculos da estrutura viva. A visão que cruza os dois contextos usa a identidade do membro e tem como destino os círculos reais em que ele energiza papéis.

Em **Configurar níveis, unidades e posições**, ordene e renomeie níveis. O Organograma impede uma troca que colocaria uma unidade antes de sua superior. A revisão de remoção mostra as unidades que precisam mudar de nível primeiro. Na ficha da posição, revise a ocupação ou transferência antes de confirmar, com data e horário efetivos opcionais. Uma alteração prevista conserva a ocupação vigente até a data escolhida. O painel de revisão mostra o reporte, as metas individuais visíveis e a diferença frente à gestão no diretório quando esse dado está disponível.

## Objetivos

- **OKR** preserva os objetivos e resultados-chave existentes.
- **Meta tradicional** acompanha um indicador com valor inicial, alvo, unidade de medida, período e histórico. A medição usa o mesmo mecanismo de histórico e concorrência já empregado pelos resultados-chave.
- **Marco** representa uma entrega binária, com progresso de 0% ou 100% e histórico de confirmação.
- **Lista de entregas** acompanha 2 a 25 entregas distintas, com confirmação e comentário por item. O progresso é a fração de entregas concluídas.

O tipo independe do responsável e do objetivo superior. A unidade formal é um vínculo de contexto com autorização própria; o responsável continua sendo pessoa, papel ou círculo. Um padrão por cargo gera metas individuais para ocupantes elegíveis no período. A instância guarda a versão do padrão e conserva seus próprios valores. Em **Objetivos → Configurações**, a pessoa proprietária pode habilitar desdobramento, vínculo de unidade formal e padrões por cargo.

## Importar um primeiro recorte

CSV e XLSX de uma aba aceitam as colunas `nivel`, `unidade`, `posicao` e `chave`. As colunas opcionais são `unidade_pai`, `reporte`, `membro_id` e `cargo_id`. Para fontes com outros nomes, use o mapeamento de colunas no importador. Use a chave da posição na coluna de reporte. A revisão compara o lote com a revisão vigente do mapa, indica referências indisponíveis e mantém as linhas originais como evidência. Documentos complementares podem ser anexados ao lote de acordo com a política de uploads da organização.

PDFs com texto selecionável e apresentações `.pptx` podem abrir um rascunho com trechos e números de páginas ou slides. O importador sugere linhas quando encontra colunas ou rótulos reconhecíveis. Se houver só texto livre, acrescente as linhas durante a revisão. Revise toda sugestão antes de salvar. A extração ocorre no navegador, com limite de 15 MB e 80 páginas ou slides por arquivo. Para digitalizações e formatos antigos, preencha as linhas usando a fonte como evidência ou importe uma planilha. [PDF.js](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html) [fflate](https://github.com/101arrowz/fflate)

Depois de conciliar o rascunho, envie para publicação. O job aparece em **Importação e exportação** da Plataforma. Um worker autorizado revalida o rascunho e a revisão. Unidades equivalentes sob o mesmo ascendente são reaproveitadas. Em um lote posterior com o mesmo nome de arquivo e a mesma chave da posição, a publicação atualiza o registro existente. Se a posição veio de uma importação antiga ou foi cadastrada à mão, use **Vincular posição existente** na primeira revisão. Colunas de reporte, membro e cargo ausentes preservam os valores já registrados. Uma linha ausente do lote preserva a posição no mapa.

## Catálogo de cargos na Base

Em **Cargos → Catálogo**, combine família, grade e completude e consulte a matriz. A ficha abre suas posições formais e pessoas ocupantes, e uma ficha arquivada pode indicar um cargo sucessor ativo. Na alteração de uma propriedade, confira a conversão prevista. Valores sem conversão só são limpos mediante confirmação e permanecem acessíveis no histórico da ficha.

Com a Base ativa, a pessoa proprietária pode publicar o catálogo em **Cargos → Catálogo**. As páginas são coleções nativas da Base, com até 200 fichas por página e 25 páginas. Cada registro oferece as informações compartilháveis da ficha, a versão, cinco colunas fixas e até sete propriedades do catálogo. Salários e respostas da escuta ficam nas superfícies com suas permissões específicas.

Edite as fichas em Cargos. A coleção é publicada em modo de leitura para os membros da organização. Depois da primeira publicação, salvar uma ficha ou aplicar sua revisão por consentimento atualiza o registro e aciona as automações nativas configuradas na Base. Desativar Cargos pausa a manutenção do catálogo. As páginas publicadas seguem disponíveis na Base e podem ser arquivadas lá. Use **Sincronizar com a Base** para atualizar a coleção depois de reativar a Base ou restaurar páginas arquivadas.

## Cenários no Organograma

Em **Organograma → Histórico → Cenários**, proponha renomear ou mover unidades e posições existentes ou alterar reportes. A prévia registra a revisão de partida, a data prevista e o mapa proposto. O círculo selecionado recebe uma proposta em Governança. A pessoa com permissão de manutenção pode aplicar o cenário após a versão vinculada da proposta ter sido adotada por consentimento e aplicada em Governança. Se o mapa já tiver mudado, crie um cenário atualizado para revisão.

Entre duas capturas, confira mudanças de nome, nível, unidade, reporte, titularidade e ocupante. Quem pode manter o Organograma consulta a data e a autoria dos eventos entre as revisões, além da proposta vinculada quando houver. Para investigar o trabalho presente, **Formal e vivo** abre o recorte de uma unidade, mostra pessoas e papéis e permite registrar uma tensão vinculada ao círculo de destino.

## Conferir as jornadas no navegador

O roteiro em [tests/browser/formal-journeys.ts](../tests/browser/formal-journeys.ts) usa a aplicação local, Playwright e dados fictícios. Informe a URL do banco de QA em `MIGRATION_DATABASE_URL` e `DATABASE_URL`, o módulo Playwright instalado em `ORGMAP_BROWSER_PLAYWRIGHT` e, se necessário, o binário Chromium em `ORGMAP_BROWSER_CHROMIUM`. O roteiro lê os passos de teste versionados em `tests/browser/formal-journey-steps.json` e usa por padrão `http://127.0.0.1:5369`. Execute `node --import tsx tests/browser/formal-journeys.ts`. A galeria e o resultado de cada etapa são gravados em `.orgmap/qa/formal-journeys/evidence/`. Passe os IDs das jornadas para executar só um subconjunto.

## Rastreabilidade das jornadas

| Jornada | Entrada e resultado verificável |
| --- | --- |
| J01 · Ativar e configurar | **Módulos e integrações** exibe a ativação por organização. O teste integrado desativa e reativa plugins, verifica o bloqueio de rotas e lê novamente os vínculos dependentes. No navegador, os três switches e os links da navegação apareceram na organização fictícia. |
| J02 · Importar e conciliar | **Organograma → Importar** abre o rascunho. Os testes verificam a publicação pelo worker, a reimportação com o mesmo ID e os trechos de origem de PDF e PPTX. |
| J03 · Manter fichas | **Cargos → Catálogo**. O teste compara permissões de leitura salarial, publica uma coleção nativa com a ficha e confirma o evento `record.updated` da Base após a revisão. |
| J04 · Manter posições | **Organograma → detalhe da posição**. Teste cria uma posição vaga, ocupa a cadeira e verifica rejeição de um ciclo de reporte. A edição usa revisão otimista do mapa. |
| J05 · Encontrar no mapa | **Organograma → Estrutura ou Pessoas**. As vistas operam sobre as unidades e posições da mesma API e abrem detalhe por link. O lançamento pela navegação principal foi conferido no navegador. |
| J06 · Comparar pares | **Organograma → Comparar unidades** mostra posições ocupadas, vagas, reportes, fichas vinculadas e progresso visível. Os denominadores acompanham as contagens. |
| J07 · Definir e desdobrar | **Objetivos → Adicionar objetivo**. Teste cria OKR, meta tradicional vinculada à unidade e objetivo superior, marco e instância de padrão por cargo. |
| J08 · Registrar progresso | **Objetivos → detalhe**. Teste mede a meta em 37% e conclui o marco em 100%. Os recortes leem os valores da mesma autoridade de Objetivos. |
| J09 · A partir de mim | **Organograma → A partir de mim**. A vista parte do membro da sessão, permite consultar um recorte de outra pessoa sob as permissões da própria sessão e reúne cargo, posição, contatos, objetivos e papéis disponíveis. |
| J10 · Formal e vivo | **Organograma → Formal e vivo**. O port lê ocupações vivas e agrupa pessoas distintas por unidade formal e círculo de destino. |
| J11 · Comparar capturas e cenários | **Organograma → Histórico** compara capturas por IDs estáveis. O teste comprova a prévia separada, o bloqueio antes do consentimento e a aplicação do cenário já adotado. |
| J12 · Responder à escuta | **Cargos → Escuta da prática**. O teste usa membros fictícios, confirma recebimento e verifica supressão com amostra pequena e ausência de IDs de respondentes no agregado. |
| J13 · Revisar a ficha | **Cargos → Escuta → Preparar proposta**. O teste bloqueia aplicação prematura, conduz consentimento em Governança, aplica a revisão e confere o incremento da versão da ficha. |

Os testes de API estão em [formal-plugins.test.ts](../tests/server/formal-plugins.test.ts). As vistas comparativas e alternativas ainda precisam de homologação com dados representativos e percursos observados com RH/DHO.

## Limites desta versão

- Para planilhas, use um XLSX de aba única com valores. A conciliação oferece remoção de linhas idênticas, correção de vínculos e sugestões de grafias já aprovadas em lotes de mesmo nome.
- A escuta recebe frequências em responsabilidades da ficha e em tópicos autorizados pela pessoa que configura o ciclo. O resultado aparece após encerramento e cinco respostas, em frequências aproximadas. Práticas acrescentadas por participantes só aparecem como tópicos recorrentes quando pelo menos cinco pessoas informam o mesmo tópico. A aplicação só aceita a versão original da proposta vinculada após adoção e aplicação em Governança.
