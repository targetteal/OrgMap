# Fila de reconciliação — QA local

`FluxerAccessQueue` persiste arquivos por evento, com escrita temporária, fsync e rename; registra somente identificadores, estado, tentativas e próximo horário. Recebe credenciais apenas por `portFor`, em memória. Um único objeto e processo deve ter posse exclusiva do diretório. Não é uma fila multiprocesso nem um mecanismo transacional de produção.

Exemplo de ligação ao hook, com funções e identificadores obtidos de configuração privada confiável do QA:

```ts
import { FluxerAccessQueue } from "../../ops/fluxer/access-queue.js";
import { localFluxerAccess } from "../../ops/fluxer/access-local.js";

const queue = new FluxerAccessQueue(".orgmap/fluxer/access/private-queue");
const binding = { organizationId, roomId, memberId, accountId,
  guildId, channelId, subject }; // valores de mapeamento verificado do servidor
const options = {
  // true apenas quando evidência atual e completa confirma que não tem acesso;
  // false apenas quando confirma acesso restaurado; falhas devem lançar erro.
  isStillDenied: async b => await currentAuthoritativeDenial(b),
  portFor: async b => localFluxerAccess({
    api: "http://localhost:18780", subjectToken: await tokenFor(b.subject),
    guildAdminToken: await guildTokenFor(b.guildId),
  }),
};
// Depois da alteração confirmada, com ID estável da alteração persistida:
await queue.enqueue(eventId, binding);
await queue.runDue(options);
// Ao iniciar e periodicamente, chamar queue.runDue(options) outra vez.
```

Um mesmo evento com binding igual é deduplicado mesmo depois de concluído; com binding diferente gera erro. Use ID diferente para cada alteração real, inclusive após restauração. A fila consulta a participação na comunidade separadamente da leitura de um canal. Só pula a remoção quando a consulta administrativa da pessoa na comunidade devolve 404 com UNKNOWN_MEMBER e a sessão da pessoa não tem acesso ao canal. Após uma remoção, exige as duas confirmações de novo. A recusa de leitura de um canal pode vir como 403 ou 404 com UNKNOWN_CHANNEL. Nos dois casos, a credencial administrativa precisa confirmar a existência e o vínculo exato do canal com a comunidade. Uma resposta genérica, uma identidade divergente ou uma falha de rede mantém a tentativa pendente. Se o token do usuário expirar, a tentativa permanece pendente e exige credencial válida ou outro mecanismo verificável.

Enfileirar somente quando houver decisão de retirada da comunidade inteira. Uma mudança limitada a um canal, papel ou círculo exige reconciliar as permissões específicas em vez de remover a pessoa de todos os canais.

Não solicitar terminação de sessões aqui: ela invalida o próprio token necessário para confirmar acesso em retentativas. Isso permanece trabalho separado e não comprovado. A remoção da guild revoga todos os seus canais. Falha de persistência deve ser reportada e bloquear o encaminhamento; não capturar e ignorar. Esse exemplo pressupõe uma fonte durável de eventos ou varredura de reconciliação: um hook após commit pode cair antes de enfileirar e, sozinho, não garante entrega. Também há janela entre consultar autorização e remover na qual o estado pode mudar; não existe transação distribuída. Não afirmar revogação imediata ou proteção de acesso direto ao Fluxer com essa fila isolada. Não iniciar o worker nem alterar o hook automaticamente.

Teste: `./node_modules/.bin/tsx --test tests/server/fluxer-access-queue.test.ts`. Exercita restart, falha após remoção, reexecução, deduplicação, ausência de segredo persistido, autorização restaurada e falha de consulta. Testes usam diretórios temporários e adaptador simulado; não tocam na Oficina.

## Restrição de um canal

Use uma fila separada para uma decisão explícita sobre leitura de canal, com diretório próprio e escopo fixado na construção.

```ts
const channelQueue = new FluxerAccessQueue(privateChannelPath, "channel");
await channelQueue.enqueue(eventId, binding);
await channelQueue.runDue({
  isStillDenied: channelReadDenied,
  portFor,
  suspendNotices: binding => suspendFluxerNotices(
    bridge,
    binding,
    fn => core.withWorkerContext(binding.organizationId, binding.memberId, fn),
  ),
});
```

O registro v2 de canal é incompatível com o consumidor v1 de saída da comunidade. Uma fila rejeita os registros da outra. O callback deve validar a organização, o vínculo, o canal e a decisão de leitura enquanto o usuário ainda é membro da comunidade. Não inferir essa decisão de uma política de criação de canais ou da simples associação a um círculo.

O adaptador identifica a conta, confirma a comunidade do canal e lê as permissões específicas da pessoa. Logo antes de gravar, consulta novamente a decisão. Retira VIEW_CHANNEL da lista de permissões concedidas e inclui esse bit nas recusas, preservando os outros bits. Confere a gravação, a leitura efetiva e a permanência na comunidade. Erro ou resultado inconclusivo mantém o trabalho pendente. Não promove acesso nem desfaz uma restrição anterior automaticamente. A API de substituição não garante escrita condicional. Uma edição administrativa simultânea ainda pode causar perda de uma alteração intermediária. Usar apenas no QA local com escritor único.

A fila de canal exige a suspensão dos avisos antes de concluir a tarefa. Importe `suspendFluxerNotices` de `server/modules/collaboration/fluxer-checkpoints.ts`. Após confirmar a recusa no Fluxer, a fila salva `suspend-notices`. Se faltar o callback ou a operação local falhar, o trabalho permanece nessa etapa e a retomada não repete o bloqueio remoto. O checkpoint é limitado ao mesmo vínculo e a retomada de leituras cria uma linha de base sem retroativos. O procedimento depende do registro do evento na fila e da conclusão da suspensão antes da reabertura. Ele não detecta uma mudança feita diretamente no servidor externo entre leituras.
