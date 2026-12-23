# Deliberações

O plugin oferece nove formatos em três grupos. Cada rodada guarda o formato e usa
uma das cinco mecânicas de apuração: posição, escolha, nota, pontos ou ordem.
Ative em **Configurações → Plugins**. A ausência de configuração equivale a
desligado. A API responde com `403 MODULE_DISABLED` nas operações do domínio
quando o plugin está desligado, e a RLS mantém o conteúdo protegido.

Antes de desativar, encerre as votações abertas ou cancele as que não receberam votos. Uma rodada cujo prazo venceu também precisa ser consolidada. A análise em Configurações mostra até cinco pendências por vez. A configuração e a abertura de rodadas usam um bloqueio transacional por organização. Se uma votação começar após a consulta de impacto, a retirada é recusada com HTTP 409. Desativar preserva os registros e reativar aplica as permissões vigentes.

## Destino e acesso

Qualquer membro interno ativo pode criar. O rascunho é privado a quem o criou.
Por padrão, depois da abertura todos os membros internos ativos podem consultar a deliberação. Esse comportamento é preservado para registros existentes.
A pessoa responsável escolhe a organização, um círculo ou uma unidade formal e pode incluir subunidades. Círculos usam o modelo ativo de participação. Unidades formais usam ocupações vigentes, com uma entrada por membro interno ativo. O identificador distingue grupos homônimos.

Ao selecionar um grupo, a opção **Restringir a leitura** limita pergunta e resultado ao público registrado, ao responsável atual e aos proprietários da organização. Não se pode combinar essa opção com publicação em canal. Uma transferência de responsabilidade fica limitada aos participantes da lista. A interface envia os identificadores previstos ao abrir uma consulta restrita. Divergência com a lista atual interrompe a abertura com HTTP 409. O servidor sempre calcula o público e recusa um destino vazio.

A lista de quem pode votar é fixada na abertura. Uma mudança de nome ou unidade não reescreve essa lista. Suspensões do vínculo com a organização continuam valendo para todos os acessos.

O servidor aplica autorização por organização, estado e elegibilidade. Enquanto
a rodada está aberta, a resposta é acessível só a quem votou. A participação fica
no snapshot, separada das respostas, e sustenta a fila pessoal e os lembretes.
O resultado é congelado no encerramento. A pessoa responsável e os Owners podem
publicar um texto com o que foi decidido, sem efeito sobre outros módulos.

## API

O prefixo é `/api/v1/organizations/:organizationId/deliberations`.

| Caminho | Comportamento |
| --- | --- |
| `GET /plugins`, `POST /settings` | Consulta de ativação e configuração por Owner. |
| `GET /impact` | Apenas Owner. Total de rodadas abertas, incluindo as vencidas sem consolidação, e até cinco atalhos. |
| `GET /formal-targets` | Unidades disponíveis com identificador, nome e unidade superior. |
| `POST /audience-preview` | Prévia com `targetId` e `includeChildren`. |
| `GET /` | Busca `q`, `status`, `pending=1`, `format`, `entityId`, `from`, `to`, `page` (30 itens). |
| `POST /` | Cria rascunho ou abre na mesma transação com `open: true`. |
| `GET /:id`, `PATCH /:id` | Detalhe e ajuste de rascunho com `If-Match`. |
| `POST /:id/archive`, `POST /:id/transfer` | Arquivo e transferência de responsabilidade por Owner. O criador permanece identificado. |
| `POST /:id/rounds/:roundId/open`, `/close`, `/cancel` | Abre, consolida ou cancela rascunho ou rodada aberta sem votos. O cancelamento arquiva. |
| `PATCH /:id/rounds/:roundId` | Prorroga prazo antes de vencer, com `If-Match`. |
| `PUT` ou `DELETE /:id/rounds/:roundId/ballot` | Registra, altera ou remove o voto próprio dentro da janela. |
| `PUT /:id/rounds/:roundId/outcome` | Publica ou atualiza o texto após encerrar. |
| `/platform/resources/deliberation/:id/comments` | Comentários da plataforma, sob o prefixo da organização. |

## Prazo, notificações e origens

Abrir com prazo ou prorrogá-lo registra wakes em `platform_scope_wakes`. O dispatcher
`deliberation` adquire o mesmo lock de rodada usado pelo voto e pelo encerramento
manual. Ele envia um lembrete aos elegíveis ativos que ainda precisam votar quando
faltam até 24 horas, fecha a rodada vencida, consolida o resultado e avisa a pessoa
responsável e os Owners ativos. Os marcadores ficam na transação que grava as
notificações. Uma extensão preserva o lembrete já enviado para aquela rodada.
Sino e e-mail usam as preferências da plataforma e o link
`/deliberations/:id?organizationId=…`.

A origem de Canais é validada pelo leitor de mensagens do Fluxer sob a autoridade
de quem está acessando. A deliberação guarda a referência, e o link de origem
só aparece enquanto houver acesso ao canal. A citação no texto é uma ação
explícita porque o texto da deliberação pode ser lido em toda a organização.
Veja [implementação e decisão de integração](../../../docs/pesquisas/loomio-2026-12-18/implementacao-orgmap.md).

## Schema

A base está em `961_deliberation_core.sql`, atestada pela 962. As extensões de
formato, prazo, audiência, participação e origem estão na 963, atestadas pela 964.
As seis tabelas entram no inventário de deleção e no teardown do contexto Work.
