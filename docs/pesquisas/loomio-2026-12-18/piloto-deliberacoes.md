# Piloto de Deliberações em Canais

O Owner ativa **Deliberações** uma vez por organização. O **+** de Canais
abre o compositor nos canais de texto e anúncios vinculados. O OrgMap
confere se a pessoa pode ver o canal e enviar mensagens antes de preparar o
card. O resultado da rodada segue o eleitorado da deliberação.

## Versão e atualização

A base do piloto incorpora `main` em `9e630b3f`. A última migração comum
é `954_collaboration_fluxer_marco_2_reviewed_baseline.sql`. Os 194 arquivos
compartilhados em `server/migrations/` são idênticos. As migrações 955–964
entram em sequência, sem renumerar as aplicadas.

O ensaio aplicou a `main` em `0d3cd889` em PostgreSQL 18, registrou uma
organização fictícia e atualizou o banco com o migrador do piloto. A `main`
em `9e630b3f` mantém os mesmos arquivos de migração. As 182 entradas anteriores do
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

## Ativar em Canais

1. Verifique a integração gerenciada de Canais no [Coolify](../../coolify.md).
   A conta de serviço já usada pela instalação deve conseguir administrar
   webhooks nos canais vinculados.
2. O Owner abre **Administração → Módulos e plugins** e ativa **Deliberações**.
   O mesmo controle vale para os canais vinculados daquela organização.
3. Na primeira publicação em um canal, o OrgMap cria ou reaproveita o webhook
   do canal. As rodadas seguintes reutilizam a mesma credencial. O rascunho
   não cria um webhook. O resultado edita a mensagem publicada.

Cada card aparece no canal de origem. Arquivar ou desvincular um canal
interrompe novas publicações automáticas nesse canal. Uma mensagem existente
só é editada se o Fluxer confirmar o vínculo com o mesmo canal, webhook e
deliberação.

## Aceite do piloto

- Abra o canal e use **+ → Nova deliberação**. Salve um rascunho e confira
  que nenhuma mensagem apareceu no canal. **Abrir votação** deve publicar
  um card no canal informado.
- Abra o card e registre um voto no painel de Canais. Verifique também um
  membro ativo fora do eleitorado, que acompanha a rodada em leitura.
- Encerre uma rodada manualmente e outra por prazo. Confira que o mesmo ID de
  mensagem recebeu o resumo e que o resultado completo abre pelo card.
- Repita o percurso em outro canal de texto e confira que cada mensagem
  apareceu somente no seu canal. Confira que rodadas sucessivas reutilizam o
  webhook. Uma organização com Deliberações desativado recebe `MODULE_DISABLED`.

Registre o SHA de cada imagem, o resultado de `/api/ready`, os IDs dos cards
e os responsáveis pelo aceite antes de ampliar a ativação.

## Piloto local

O OrgMap responde em `http://core.orgmap.localhost:5233` (API na porta
`3333`). O Fluxer responde em `http://localhost:18984`. O banco, a instância
Fluxer e o destino de e-mail são exclusivos do ensaio.

Na **Oficina de Operações · Piloto**, o Chrome abriu a votação pelo **+**,
registrou um voto no painel e encerrou a rodada nos canais **#operacoes** e
**#planejamento**. Em cada canal, a primeira publicação criou um webhook,
o outro canal não recebeu a mensagem e o resultado atualizou o card original.
Uma terceira rodada em **#operacoes** reutilizou o webhook do canal.

As mensagens confirmadas pelo Fluxer foram `1584239828910735360` em
**#operacoes**, `1584239891888209920` em **#planejamento** e
`1584239943197130752` na segunda rodada de **#operacoes**.

## Pausar e retomar

Para pausar Deliberações na organização, use **Desativar Deliberações**.
A revogação administrativa de acesso ao canal impede novas publicações por
quem perdeu essa permissão. Os dados históricos do OrgMap são preservados.
As mensagens já publicadas permanecem no Fluxer.

Se o piloto falhar, preserve o banco e os logs para diagnóstico. A reversão
de versão deve usar um procedimento ensaiado com backup e volumes da mesma
instalação. Preserve as migrações aplicadas e o ledger.
