# Importação de histórico

`history.mjs` recebe um export ordenado em `records`, mapa de canais de destino, ID da comunidade, função autenticada `call(method,path,body)` e caminho do estado. Cada registro contém `id`, `channel`, `author`, `text`, `sourceUrl`; uma resposta informa `replyTo`. Um tópico de fórum tem `kind: 'topic'` e `title`; suas respostas informam `topic` e `replyTo`. Pais precisam preceder filhos. `items` registra IDs e URLs de origem e destino.

Reexecuções com o mesmo estado ignoram itens já importados e rejeitam alterações no conteúdo original. Um envio com resposta incerta deixa `pending` e interrompe retomadas: examine o destino e reconcilie manualmente antes de retirar a pendência. Não executar importações concorrentes com o mesmo estado. O nonce oferece proteção temporária adicional para mensagens comuns. Os arquivos de estado devem ficar privados.

`history-export.mjs` lê as salas pela API OrgMap local, usa o nome fornecido ou um rótulo com o ID do autor na atribuição, converte a abertura de fóruns em tópicos, associa respostas ao pai e registra citações como links para o original. A operação de leitura `previewRooms` retorna `items` com os IDs dos autores, pais e citações e `pending` com os itens que precisam de correção. Mensagens removidas são omitidas. Se houver pendências, `records` é nulo e `exportRooms` recusa o lote. Os registros exportados mantêm o formato dos recibos existentes. `adoptExisting` confere conteúdo, link e ID antes de incorporar uma cópia anterior ao mapa.

Autores são exibidos como texto de atribuição; a identidade Fluxer é a do operador. Datas originais, anexos, edições e reações não são reproduzidos. Citações apontam para o original, não são referências nativas ao destino. O ensaio `history-export-qa.mjs` lê os dois espaços de QA e a cópia existente e impede qualquer escrita; o fórum de origem estava vazio. Tópico e citação foram verificados com fixture do contrato da API. Testar com `node --test ops/fluxer/history*.test.mjs`. O ensaio anterior `history-qa.mjs` escreve registros sintéticos na instância local.

O importador verifica a sequência de pais, títulos, IDs duplicados, existência de mapeamento e alterações da origem antes do primeiro envio. Confere o canal ou pai quando informado pelo recibo. Se o destino divergir após o envio, a pendência permanece para reconciliação. A leitura local recusa redirecionamento, histórico com janela incompleta e respostas a pais removidos. Esse mecanismo não garante reversão de uma escrita confirmada. Preserve o acervo original, o estado e os mapas privados.

Os novos recibos incluem o canal de origem e, para tópicos, o fórum de destino. Ao reutilizar um mapa antigo sem fórum salvo, o adaptador precisa implementar também GET /channels/:id. O importador confirma a comunidade e o pai antes de publicar. Respostas históricas usam replied_user=false para não notificar o autor citado.

Cada mapa tem um bloqueio local exclusivo durante a publicação. Um segundo processo com o mesmo caminho deve aguardar e reler o mapa. Uma interrupção abrupta pode deixar o diretório .lock ao lado do arquivo. Confira o processo responsável e reconcilie pendências com o destino antes de remover manualmente um bloqueio órfão. Não trate esse bloqueio como trava distribuída nem use mapas diferentes para o mesmo lote.

A adoção de cópia preexistente exige origem do Fluxer, comunidade, canal e ID do publicador fornecidos pelo operador, além do texto completo e dos links canônicos. A conta que publicou a cópia pode ser diferente da autoria original. Formatos antigos sem nome não comprovam a autoria por si mesmos. Tópicos e respostas precisam de reconciliação própria para preservar a hierarquia. A adoção simples recusa esses casos e publicações por webhook.

Quando a API devolve a referência da resposta, o recibo precisa apontar para a mensagem esperada, no canal e na comunidade previstos. Uma referência explicitamente nula ou divergente deixa a escrita pendente. A retomada fica bloqueada até reconciliação manual para evitar duplicação. Quando o POST omite a referência, o importador faz um GET do ID confirmado e confere mensagem, canal e vínculo antes de fechar o registro. Se a leitura falhar ou omitir o vínculo, o registro permanece pendente.


### Arquivos e autoria de origem

Para uma nova migração, use `identifiedRecords` da prévia. Ela mantém o ID de cada autor e recusa itens sem identidade. Para retomar um lote antigo, conserve o formato original de `records` usado pelos recibos. Um registro pode carregar `authorId` e os descritores `attachments`, com `id`, `filename`, `contentType`, `size` e `sha256`. O recibo conserva cada ID de autor de origem e cada correspondência de arquivo. A publicação continua assinada pela conta que executa a importação.

Para importar arquivos, forneça `readSourceAttachment({source, record})` e `readTargetAttachment({channelId, messageId, attachment})` usando os adaptadores autenticados da instalação. Os dois retornam os bytes, sem confiar em URLs arbitrários. O importador valida o SHA-256 antes do envio, publica multipart e baixa o arquivo confirmado pela API para comparar os bytes antes de fechar o recibo. Uma divergência após o envio mantém a operação pendente para reconciliação e impede novo envio automático. A adoção antiga, que confere somente texto e destino, recusa mensagens com arquivos. Exportações antigas sem descritores continuam legíveis. A API clássica de mensagens ainda precisa fornecer descritores de arquivos para automatizar a coleta na origem.

### Pacote de recuperação

`exportHistoryRecovery` em `history-recovery.mjs` recebe os recibos, a comunidade, o leitor da API e o leitor autenticado de arquivos. Percorre todas as páginas, confere o destino de cada recibo, separa cópias importadas das demais mensagens e inclui o conteúdo dos arquivos com SHA-256. Salve e verifique o pacote antes de qualquer remoção autorizada. A operação de exportar é somente leitura.
