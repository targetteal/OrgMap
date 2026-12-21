# Piloto de Deliberações em Canais

O Owner ativa **Deliberações** uma vez por organização. O **+** de Canais
abre o compositor nos canais de texto e anúncios vinculados. O OrgMap
confere se a pessoa pode ver o canal e enviar mensagens antes de preparar o
card. O resultado da rodada segue o eleitorado da deliberação.

## Versão e atualização

A versão de produção parte da `main` em `ec2b5491`. A última migration
comum é `960_position_successor_teardown_reviewed_baseline.sql`. Os 203
arquivos de migrations e atestações da `main` foram preservados. Deliberações
acrescenta 961–970.

O ensaio atualizou um PostgreSQL 18 a partir da 960. As 188 entradas
anteriores do ledger, com os checksums e as datas de aplicação, foram
preservadas. O banco atualizado e uma instalação limpa chegaram a 198
entradas e ao mesmo fingerprint. Conferimos também que a reaplicação
preserva o ledger.

| Baseline | Fingerprint observado |
| --- | --- |
| 960 | `a92c2328dc2f7e4c9d04f1301da848e224a92a66d945b5f6d8c1fe79c7028f90` |
| 970 | `eed4f610b68509b0f0365310b6ae9224e50eae7cb2d80b60a2525ff9566dba45` |

O SHA-256 do snapshot revisado 970 é
`e2262059b3c9a8d5cd14931ef294e66b44066c375520e25a59f2fb997ae44297`.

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
de código precisa preservar as migrations 961–970, as atestações e o catálogo
de deleção. O preparador da versão anterior rejeita esse ledger. Considere
restauração somente após avaliar as gravações feitas desde o backup e obter
autorização específica.
