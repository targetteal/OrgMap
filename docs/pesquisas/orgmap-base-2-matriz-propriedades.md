# Base-2 · contrato de propriedades

Levantamento antes da implementação, 22/12/2026. Referências de comportamento do Notion em [propriedades](https://www.notion.com/help/database-properties), [botões](https://www.notion.com/help/database-buttons), [relações](https://www.notion.com/help/relations-and-rollups) e [layouts](https://www.notion.com/help/layouts). Mantemos Maré e o controle de acesso do OrgMap.

Cada linha cruza as superfícies abaixo. P = página e painel lateral, T = tabela, C = cartões de Kanban e galeria, V = lista, calendário, timeline, mapa e gráfico, F = formulário, G = gestão de propriedades. E = editar valor e acessar configuração pelo nome, A = abrir item e editar ali, I = inserir valor, L = ler, X = executar, G = configurar definição compartilhada. Em F nenhuma ação depende de um registro ainda inexistente.

|Tipo|Hoje → critério de aceite|P|T|C|V|F|G|
|---|---|---|---|---|---|---|---|
|Texto, URL, telefone, e-mail|Digitação e link → validar conversão e preservar texto|E|E|A|A|I|G|
|Número, duração|Valor cru → formato, moeda, precisão, percentual|E|E|A|A|I|G|
|Caixa|Alternar → manter valores ao converter|E|E|A|A|I|G|
|Seleção, múltipla|Lista fixa → buscar, criar com Enter, aplicar, renomear, cor, ordem, remover sem trocar índices em uso|E|E|A|A|I|G|
|Status|Criar por fase → gerir opções sem quebrar Kanban|E|E|A|A|I|G|
|Pessoa|Diretório → limite único ou múltiplo|E|E|A|A|I|G|
|Data e período|Intervalo → hora, formato, lembrete|E|E|A|A|I|G|
|Localização|Coordenadas → manter mapa e validação|E|E|A|A|I|G|
|Arquivos|Anexar → preservar referências, abrir, remover|E|E|A|A|—|G|
|Botão|Configuração distante → ação e automação da base no nome, confirmação no valor|X|X|A|A|—|G|
|ID sequencial|Prefixo inicial → alterar preservando número|L|L|A|A|—|G|
|Criação, edição, autores|Auditoria → proteger metadados|L|L|A|A|—|G|
|Relação|Destino → cardinalidade, inversa, criar vinculado|E|E|A|A|I|G|
|Consulta e agregação|Origem → editar dependências e validar destino|L|L|A|A|—|G|
|Fórmula|Operandos → sugestões, validação e prévia|L|L|A|A|—|G|

Critérios comuns para propriedades personalizadas. Nome e ícone abrem menu contextual. Permitir renomear, trocar ícone e tipo, duplicar, ocultar, ordenar e remover com proteção de dados. Distinguir alterações da base e da página. Conferir teclado, cancelamento, conflito, bloqueio, conta sem acesso, persistência após recarga e retorno à vista de origem. Esta matriz é alvo de teste, não atestado de conclusão.

## Resultado da rodada de 22/12

O nome e o ícone configuram a propriedade. O valor edita o registro ou executa a ação. O mesmo menu aparece em P, T, na edição dos cartões em C e no detalhe de G. Em P, o organizador permite criar uma propriedade, reorganizar e ocultar campos só naquela página. Em T, a ordem da definição é compartilhada. Em V, abrir um registro dá acesso ao editor da página. O gráfico agrega registros e mantém as ações de configuração na gestão da base.

### Decisões de produto

- Cada seleção tem até 20 índices persistentes. Ao remover uma opção sem uso, o índice fica reservado. Digitar o mesmo nome permite reativá-la. Reordenar muda a apresentação sem reescrever valores. Uma opção em uso fica protegida, inclusive se o item estiver na lixeira.
- Os três grupos de Status continuam estáveis para filtros e automações. Status personalizados admitem nome, cor, fase, ordem e remoção sem uso. Mudar de grupo acompanha os registros no Kanban.
- Duplicar uma propriedade copia a definição sem duplicar anexos ou valores. Excluir requer coluna vazia. Converter mantém o identificador e valida as linhas antes de aplicar. Uma seleção com duas opções marcadas impede a redução para seleção única. Dependências locais impedem remoção e mudanças incompatíveis. A checagem não inventaria consumidores externos a esse documento.
- Botões separam configuração e execução. A lista de automações usa a base de origem. Confirmação opcional inicia com foco em Cancelar. O nome do botão acompanha a propriedade.
- Números mantêm o valor bruto e recebem formato de leitura em português, incluindo percentual, real, dólar e euro. Pessoa aceita limite individual. Datas personalizadas aceitam hora local, intervalo e formato. O lembrete é um calendário .ics com alarme de 15 minutos para importar. Não há serviço de notificações em segundo plano. O Período usado pelo calendário e pela timeline continua baseado em dias civis.
- Relações têm limite padrão de um item, com até 12 na opção múltipla. A relação inversa é calculada em Referências a este item, respeitando o catálogo visível. Criar e vincular em outra página compartilhada valida as duas páginas e opera na mesma transação. Não há gravação remota a partir de bases aninhadas. Consulta e agregação usam os vínculos visíveis. Fórmula mantém dois operandos numéricos e quatro operações, com prévia de até três linhas.
- Anexos exigem um registro para associar o arquivo. ID e auditoria são calculados. O prefixo é configurável sem alterar o número. O formulário interno permite criar opções sem enviar o rascunho. Acesso público não recebeu poderes de edição da estrutura.

### Evidências locais

- Safari, Oficina de Bases, conta de teste. Criar Podcast com Enter na Pauta piloto, recarregar, conferir persistência, restaurar Newsletter. Bloquear Número, converter Seleção em Seleção múltipla e voltar. Conferir a automação de Registrar revisão, ligar a confirmação, cancelar a execução e restaurar a configuração.
- Safari, Galeria de pautas. Abrir Revisão da edição, voltar à vista salva e conferir a opção criada na edição do cartão. Remover Podcast ali. Na tabela, abrir Revisão por teclado em painel lateral, verificar Blog e Newsletter e acessar criação de propriedade pelo organizador. Cancelar sem criar coluna. A revisão visual motivou correções de truncamento, confirmação, controles das ações e alinhamento.
- PropertyParity.test.tsx percorre o catálogo completo pelo nome sem executar nenhuma ação e testa o formulário. PropertyEditor.test.ts cobre conversões, lixeira, referências, agregação, datas, ordem e cores de status, duplicação e configuração de botão. A suíte da interface passou em 411 testes.
- tests/server/collaboration.test.ts passou em 36 testes. Inclui conflito, outra organização, página de origem incorreta, destino privado negado ao segundo usuário e criação autorizada do vínculo conferida no documento de destino. O teste de execução exige automação ativa associada ao botão e registro válido.
- Build de produção local e git diff --check passaram. Vite manteve avisos de tamanho de pacotes e diretivas. A checagem manual se concentrou em página, painel, tabela e galeria. Os demais casos têm cobertura automatizada e inspeção do caminho compartilhado, sem reprodução manual de todas as combinações. Nenhuma publicação.
