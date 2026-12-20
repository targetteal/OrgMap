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

**Decisão para esta entrega:** usar a entrada **Criar deliberação a partir desta
mensagem** no menu de Canais quando a mensagem está aberta por link. O cliente
do fork também recebe `/deliberacao` em resposta à mensagem. A consulta usa o
mesmo leitor autenticado. A origem fica vinculada à deliberação e a unidade do
canal vem preenchida quando disponível. O resultado pode ser levado à conversa
com **Copiar link** e colagem no canal. Card automático, edição de card e painel
embutido dependem de uma concessão de escrita específica e de verificação em
uma instalação Fluxer isolada. Esta entrega não registra publicação remota.

[API de mensagens do Fluxer](https://docs.fluxer.com/http-api/messages/) ·
[API de webhooks do Fluxer](https://docs.fluxer.com/http-api/webhooks/)

## Migrações e prova

| SQL | Atestação | Fingerprint observado em PostgreSQL 18 |
| --- | --- | --- |
| 955 | 956 | `bde440c4615a64ae4b67a0154814214d3b73c5b79ba5cb31f90fc0eb7aa1833c` |
| 957 | 958 | `9d8845919882ab101b78f8ef5426479998ff7bedc84ecb0577060e94880ccc37` |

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
coletor SMTP recebeu o deep link. A prova de Fluxer é de documentação e código
do contrato de integração. O QA de navegador não anexou uma instância Fluxer.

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
