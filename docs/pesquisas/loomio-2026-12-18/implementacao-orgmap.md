# Implementação de Deliberações no OrgMap

O [plano](plano-implementacao.md), o [desenho](desenho-deliberacoes.md), as
[jornadas](jornadas-deliberacoes.md) e o [protótipo estático](prototipo-orgmap/index.html)
registram a aprovação. A app usa suas próprias rotas React, API e PostgreSQL.

## Fluxer

A API publica mensagens e embeds com um bot que tenha `SEND_MESSAGES` e
`EMBED_LINKS`. Um bot pode editar conteúdo que ele próprio publicou. Um webhook
pode publicar com `wait=true` e editar a própria mensagem. O conteúdo e o link
poderiam usar este payload ilustrativo, mantendo as menções desativadas.

```json
{
  "embeds": [{
    "title": "Deliberação",
    "description": "Abra no OrgMap para consultar a votação.",
    "url": "https://orgmap.example/deliberations/22222222-2222-4222-8222-222222222222?organizationId=11111111-1111-4111-8111-111111111111"
  }],
  "allowed_mentions": { "parse": [] }
}
```

A instalação do Marco 2 provisiona webhooks dentro de uma concessão de entrega
de bot por canal. `fluxer-multi-org-bots.ts` valida a concessão, a audiência e
o vínculo do webhook e `fluxer-admin-client.ts` confirma o ID devolvido.
A leitura usa outro port, `fluxer-source`, com a credencial da pessoa e a ACL
do canal. Os grants de bot existentes não autorizam a publicação de uma
deliberação. O iframe do Fluxer já envia mensagens de controle à janela pai com
verificação de origem e de frame. A abertura de um painel por clique em embed
exigiria uma extensão do cliente Fluxer e uma interação validada sob SSO.

**Publicação ao abrir a votação.** Uma deliberação iniciada pelo `+`, por
`/deliberacao` ou a partir de uma mensagem atende ao mesmo fluxo de publicação.
Em canais autorizados, o formulário informa que **Abrir votação** envia o
título e o link ao canal. Salvar rascunho guarda o destino para abertura
posterior. O dispatcher publica um embed nativo e confirma o ID retornado pelo
Fluxer. Em Canais, clicar no card abre a deliberação ao lado da conversa.
Em telas estreitas o painel ocupa a área da conversa e fecha pelo botão no
topo. O painel permite votar, alterar o voto e consultar resultados com as
mesmas permissões da página de Deliberações. A ação de abrir em página inteira
e os links abertos fora do Canais seguem a rota normal do OrgMap.

A instalação opta em cada canal no objeto `deliberationCards` do arquivo
privado `ORGMAP_INTEGRATION_CONFIG`. O objeto contém `apiOrigin`,
`publicOrigin` (OrgMap) e `channels`. Cada entrada informa `organizationId`,
`roomId`, `guildId`, `channelId`, `webhookId` e `webhookToken` de um webhook
dedicado. O OrgMap verifica o vínculo local e o destino do próprio webhook
antes de escrever. O envio usa o mesmo nonce nas tentativas dentro da janela
de deduplicação e fica pendente até haver confirmação. **Copiar link** segue
disponível para outros canais ou para um envio sem confirmação.

Quando a votação encerra manualmente ou por prazo, o dispatcher edita a mesma
mensagem no Fluxer. O card mostra o estado, a participação e até quatro
opções com os valores agregados, sem nomes ou motivos individuais. Em caso
de empate ou ausência de votos, o card indica esse estado. O link abre o
resultado completo, sujeito às permissões do OrgMap. Cancelar uma votação
aberta sinaliza o cancelamento no mesmo card.

[API de mensagens do Fluxer](https://docs.fluxer.com/http-api/messages/) ·
[API de webhooks do Fluxer](https://docs.fluxer.com/http-api/webhooks/)

## Migrações e prova

| SQL | Atestação | Fingerprint observado em PostgreSQL 18 |
| --- | --- | --- |
| 955 | 956 | `bde440c4615a64ae4b67a0154814214d3b73c5b79ba5cb31f90fc0eb7aa1833c` |
| 957 | 958 | `9d8845919882ab101b78f8ef5426479998ff7bedc84ecb0577060e94880ccc37` |
| 959 | 960 | `7365c3b7b21eb8737ab7747beb3d31b6636b6910cd2e240d448b0cd996e36c79` |
| 961 | 962 | `60043d1899d98e85730bdb6a4075cdbc961d5b32b2f0f76b6e055f17d7f2901c` |
| 963 | 964 | `e60bb0f6e3692cbe6da9754a749b5d0d77c9b54b4e1d448ac1d2a810519884b8` |

Cada fingerprint foi medido em dois bancos descartáveis. Os pares têm manifests
em `server/migrations/reviewed` e digests no plano de migração. A base 954 é o
checkpoint anterior. A 957 atualiza o formato das rodadas preexistentes com
mapeamento inequívoco e preserva as posições históricas como `custom`.

O QA usou Chrome em 1440×1000 e 390×844, em `qa.orgmap.localhost:5232`, API
`127.0.0.1:3332`, PostgreSQL 18 isolado em `127.0.0.1:55462` e um coletor SMTP local.
O fluxo passou pelo catálogo, prévia interativa dos nove formatos, composer, lista de elegíveis da unidade, abertura,
voto, comentários, encerramento, outcome, observador, link e retorno pós-login.
O dispatcher consolidou um prazo real, gerou um único aviso à pessoa responsável
e lembrou uma pessoa que ainda não tinha votado. O sino abriu o detalhe e o
coletor SMTP recebeu o deep link. O QA de Canais usa uma instância Fluxer isolada
na porta `18982` e um webhook de teste vinculado a `#operacoes`. No encerramento
manual e no encerramento por prazo, o Fluxer confirmou a atualização do mesmo
ID de mensagem. O teste por prazo verificou também a apresentação sem votos.

As verificações incluíram typecheck, build, 32 testes de servidor nas áreas de
Deliberações, plano de migrações, deleção e apresentação de notificações, 5 testes
de migrations de fundação e 31 testes de eventos, bridge e acesso do Fluxer.
A suíte web passou com 761 testes e o DOM do editor com 8 testes.
Os registros e as capturas da execução ficam em `.orgmap/qa/` desta worktree.

## Escopo estacionado

F6 ficou fora desta entrega. J43 é condicional ao método de governança orgânica
e a Governança habilitada. J44 (página, quadro e ata), J7 (DM/bot), J48 (exportação)
e J49 (painel de participação) permanecem no plano. J45 depende de um agente no
canal. J46 e J47 ficam fora da v1, incluindo quórum, voto anônimo, delegação,
peso e leitura de respostas ou resultados parciais. STV e votação de horários
ou eventos também ficaram fora.
