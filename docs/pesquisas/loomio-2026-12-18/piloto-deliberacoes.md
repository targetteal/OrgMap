# Piloto de Deliberações em Canais

O piloto habilita **Deliberações** em uma organização e concede publicação
automática em um único canal de texto. As outras organizações começam com
o plugin desativado. Na organização piloto, os membros ativos podem criar e
participar conforme o eleitorado da rodada.

## Versão e atualização

A base do piloto incorpora `main` em `0d3cd889`. A última migração comum
é `954_collaboration_fluxer_marco_2_reviewed_baseline.sql`. Os 194 arquivos
compartilhados em `server/migrations/` são idênticos. As migrações 955–964
entram em sequência, sem renumerar as aplicadas.

O ensaio aplicou a `main` em PostgreSQL 18, registrou uma organização fictícia,
e atualizou o banco com o migrador do piloto. As 182 entradas anteriores do
ledger, incluindo checksums e datas de aplicação, foram preservadas. Uma
instalação limpa chegou ao mesmo fingerprint e a reaplicação preservou o
ledger. A organização existente começou com Deliberações desativado.

| Baseline | Fingerprint observado |
| --- | --- |
| 954 | `f0ecad547a8f7ef40d00155ff1522e22bf954454bcbeb6c02a4c56a7996096dc` |
| 964 | `e60bb0f6e3692cbe6da9754a749b5d0d77c9b54b4e1d448ac1d2a810519884b8` |

O SHA-256 do snapshot revisado 964 é
`5a01616cf4e99c903bd84fae13d1d867c996618de1f88c2a0e9d4dc6d5bf5881`.

Use o procedimento de backup e atualização do [host](../../docker.md) e as
instruções do [Coolify](../../coolify.md). O mesmo commit deve fornecer o
aplicativo, o dispatcher e o cliente Fluxer. O build do cliente é necessário
para que o card abra a votação no painel de Canais.

## Autorizar uma organização e um canal

1. Escolha a organização, seu Owner e um canal de teste no Fluxer vinculado ao
   OrgMap. Confirme a audiência do canal antes de publicar títulos e
   resultados agregados.
2. Crie no Fluxer um webhook dedicado nesse canal. Registre o UUID da
   organização e da sala OrgMap, os IDs do servidor, do canal e do webhook
   Fluxer, e o token em um arquivo privado com modo `0600`, pertencente ao
   usuário de execução. Use o formato abaixo com uma entrada. A origem
   `apiOrigin` é o HTTPS público do Fluxer. `publicOrigin` é
   exatamente a origem HTTPS do OrgMap.
3. No recurso Coolify, aponte `ORGMAP_DELIBERATION_CARDS_FILE` para o arquivo
   dentro do volume persistente, por exemplo
   `/var/lib/orgmap/deliberation-cards.json`. A API e o dispatcher leem a
   mesma configuração. Se a instalação já usa o bloco `deliberationCards`
   no JSON de integração, mantenha uma única fonte de concessões.
4. O Owner abre **Administração → Módulos e plugins** e ativa **Deliberações**
   na organização piloto. O webhook autoriza a publicação apenas na sala
   informada.

```json
{
  "apiOrigin": "https://chat.orgmap.example",
  "publicOrigin": "https://orgmap.example",
  "channels": [{
    "organizationId": "<UUID da organização>",
    "roomId": "<UUID da sala no OrgMap>",
    "guildId": "<ID do servidor Fluxer>",
    "channelId": "<ID do canal Fluxer>",
    "webhookId": "<ID do webhook dedicado>",
    "webhookToken": "<token mantido no arquivo privado>"
  }]
}
```

## Aceite do piloto

- Abra o canal e use **+ → Nova deliberação**. Salve um rascunho e confira
  que nenhuma mensagem apareceu no canal. **Abrir votação** deve publicar
  um card no canal informado.
- Abra o card e registre um voto no painel de Canais. Verifique também um
  membro ativo fora do eleitorado, que acompanha a rodada em leitura.
- Encerre uma rodada manualmente e outra por prazo. Confira que o mesmo ID de
  mensagem recebeu o resumo e que o resultado completo abre pelo card.
- Confira que um canal sem concessão pode abrir o compositor quando estiver
  vinculado, mas o envio automático só aparece no canal piloto. O fallback é
  **Copiar link**. Uma organização sem ativação recebe `MODULE_DISABLED`.

Registre o SHA de cada imagem, o resultado de `/api/ready`, os IDs dos cards
e os responsáveis pelo aceite antes de ampliar a ativação.

## Evidência do ensaio local

A organização fictícia **Oficina de Operações · Piloto** tem um único canal
Fluxer, **#operacoes**, com um webhook dedicado. O OrgMap responde em
`http://core.orgmap.localhost:5233` (API na porta `3333`). O Fluxer usa
`http://localhost:18984`. O banco de dados, a instância do Fluxer e o destino
de e-mail são exclusivos do ensaio.

No Chrome, o Owner ativou o plugin em **Módulos e plugins**. A rodada criada
pelo **+** de Canais publicou o card ao abrir a votação. Um voto registrado
no painel persistiu. O fechamento atualizou a mensagem `1584222600798666752`
com a contagem de votos. O card e o painel de resultado abriram também em
390 px. Uma segunda rodada expirou no worker e o Fluxer confirmou a edição
da mensagem `1584222907121270784` com o resultado sem votos.

O ensaio usa um vínculo local e verifica o comportamento de Canais. O aceite
da organização real inclui o vínculo gerenciado, a conferência de um
observador e a validação dos serviços no ambiente de destino.

## Pausar e retomar

Para pausar o plugin na organização piloto, use **Desativar Deliberações**.
Para pausar apenas os cards do canal, revogue o webhook no Fluxer, retire sua
entrada do arquivo privado e reinicie os processos pelo supervisor da
instalação na janela autorizada. Os dados históricos do OrgMap são
preservados. As mensagens já publicadas permanecem no Fluxer. A moderação
do canal pode removê-las se a política da organização exigir.

Se o piloto falhar, preserve o banco e os logs para diagnóstico. A reversão
de versão deve usar um procedimento ensaiado com backup e volumes da mesma
instalação. Preserve as migrações aplicadas e o ledger.
