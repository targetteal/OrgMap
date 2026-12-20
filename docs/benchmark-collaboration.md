# Tempo até poder trabalhar em Canais, Base e Quadros

O script [benchmark-collaboration.mjs](../scripts/benchmark-collaboration.mjs) mede seis jornadas em Chromium. Ele usa um ambiente local já ativo. Não inicia servidores nem troca a versão em execução.

## Preparar o ambiente

Use uma organização descartável com dados fictícios. A conta precisa conseguir entrar por e-mail e senha, escrever no canal inicial, editar uma página e abrir o quadro de teste. A navegação pode atualizar presença, histórico e marcadores de leitura. Use o login em inglês e o menu do OrgMap em português.

Para instalar o Playwright opcional fora do projeto, execute em Bash na raiz do repositório.

```bash
tooling="$(mktemp -d)"
npm install --prefix "$tooling" --no-save playwright@1.64.1
"$tooling/node_modules/.bin/playwright" install chromium
export ORGMAP_QA_PLAYWRIGHT="$tooling/node_modules/playwright"
```

O script também aceita um Playwright já disponível no projeto. Use `ORGMAP_QA_CHROMIUM` para indicar um executável compatível, se necessário.

```bash
export ORGMAP_QA_URL=http://qa.orgmap.localhost:5299
export ORGMAP_QA_FLUXER=http://localhost:21990
read -r -p "E-mail fictício de QA: " ORGMAP_QA_EMAIL
read -rs -p "Senha de QA: " ORGMAP_QA_PASSWORD
printf '\n'
export ORGMAP_QA_EMAIL ORGMAP_QA_PASSWORD
ORGMAP_QA_RUNS=1 node scripts/benchmark-collaboration.mjs
```

As origens devem ser locais, distintas e sem barra final. Use `localhost`, um subdomínio de `.localhost`, `127.0.0.1` ou `[::1]`. Se o cliente de Canais estiver em outra porta local para comparação, `ORGMAP_QA_FLUXER_PORT` remapeia a conexão no Chromium mantendo a origem de autenticação. Por padrão, o script escolhe a primeira página e o primeiro quadro do catálogo. Para comparar versões, exporte os mesmos IDs em `ORGMAP_QA_PAGE` e `ORGMAP_QA_BOARD`.

## Comparar duas versões

Use o mesmo script, máquina, Chromium, dados e configuração de build nas duas versões. Mantenha o computador sem outras tarefas pesadas. Faça uma rodada de verificação por versão e descarte-a. Alterne lotes de dez rodadas entre versões, invertendo qual começa a cada par, até obter pelo menos 30 rodadas completas de cada uma. Registre o commit do servidor e do cliente de Canais em cada lote.

```bash
# Execute uma vez por lote, ajustando o nome do arquivo e a versão local.
ORGMAP_QA_RUNS=10 node scripts/benchmark-collaboration.mjs "$tooling/antes-01.json"
# Ao terminar todos os lotes
unset ORGMAP_QA_EMAIL ORGMAP_QA_PASSWORD
```

Sem caminho de saída, o JSON vai para a saída padrão. Arquivos existentes são preservados. A contagem aceita 1 a 100 rodadas e o padrão é 30. O relatório inclui os tempos por rodada em `rows` e o resumo em milissegundos em `summaryMs`. Para consolidar lotes, reúna as observações de cada métrica por versão e ordene-as. Calcule a mediana (média dos dois valores centrais se a quantidade for par) e o P95 (posição ⌈0,95 × n⌉, começando por 1). Evite tirar a média dos percentis dos lotes.

Confira `complete`, `requested` e o tamanho de cada amostra. Uma falha registra a etapa e produz saída diferente de zero. Uma resposta HTTP 429 interrompe o lote e registra `rate-limit`. Aguarde a janela de limitação terminar antes de retomar. Duas falhas consecutivas na mesma etapa encerram a coleta. Investigue e registre as falhas antes de comparar. Um lote incompleto pode conter tempos parciais.

## O que cada tempo representa

Cada rodada parte de um contexto novo com a sessão autenticada do OrgMap copiada em memória. O login fica fora da medição. O cache do navegador começa isolado por rodada e é compartilhado entre as etapas da mesma rodada.

| Campo | Início | Primeiro sinal de uso |
| --- | --- | --- |
| `firstClick` | Clique em Canais após abrir a Base, sem espera deliberada sobre o botão | Editor de conversa visível |
| `reload` | Início da recarga da página em Canais | Editor de conversa visível |
| `returnBase` | Clique em Canais após entrar na Base | Editor de conversa visível |
| `returnBoard` | Clique em Canais após entrar em Quadros | Editor de conversa visível |
| `base` | Navegação direta para a página escolhida | Editor ProseMirror visível e editável |
| `freero` | Navegação direta para o quadro escolhido | Quadro nativo visível com busca ou botão de abrir cartão |

As saídas de Canais aguardam a área de destino aparecer e a conversa sumir antes do retorno. O script alterna a ordem dos retornos e das duas entradas diretas a cada rodada. Antes das entradas diretas, descarta o documento de Canais.

A página e o iframe registram os próprios tempos em `requestAnimationFrame` com `performance.timeOrigin + performance.now()`. Em Canais conta o primeiro quadro com editor visível a partir do momento em que o iframe também está visível no OrgMap. O script verifica se essa visibilidade se manteve. O tempo de resposta do Playwright fica fora do cálculo. Isso aproxima a primeira oportunidade de interação, sem medir a entrega de mensagens, a sincronização completa nem o instante físico de exibição na tela.

## Metas de mediana para o teste local

| Jornada | Meta |
| --- | ---: |
| Primeira abertura de Canais | 600 ms |
| Recarga autenticada | 300 ms |
| Retorno pela Base ou por Quadros, medidos separadamente | 100 ms |
| Base editável | 250 ms |
| Freero pronto | 300 ms |

Compare também o P95 por jornada. Em lotes com menos de 20 amostras, ele corresponde ao pior tempo observado. Trate esses lotes como exploratórios. Registre falhas separadamente e investigue regressões repetíveis. Não compare estes números diretamente com medições que incluíam a espera do Playwright.

Os retornos devem preservar o iframe e seu documento (`reloadedReturns` igual a zero). As entradas diretas na Base e no Freero devem chegar ao sinal de uso sem pedidos à origem de Canais (`chatRequestsDuringDirect` igual a zero). O contador cobre requisições da página e exclui tráfego interno entre servidores.

O script sinaliza erros de jornada, remontagens e pedidos indevidos com código de saída 1. Os tempos orientam a revisão e não reprovam uma versão automaticamente.

## Prova local de abertura única do Fluxer

A hipótese é manter o documento de Canais aberto enquanto o OrgMap autoriza a sessão. O experimento se limita ao ambiente de QA com o host do OrgMap em um subdomínio de `.localhost` e o cliente em `localhost`. A instalação legada não oferece a rota auxiliar.

1. Em uma cópia isolada do fork fixado, aplique `node ops/fluxer/apply-local-fork.mjs` com `ORGMAP_FLUXER_RUNTIME_CONFIG=1` e `ORGMAP_FLUXER_UPSTREAM` apontando para o checkout. Recompile o cliente e o service worker e pré-comprima os arquivos como na instalação local.
2. Compile o OrgMap com `VITE_ORGMAP_INLINE_SSO=1` e a URL local do cliente. Ative `ORGMAP_FLUXER_INLINE_SSO=1` no processo que serve o middleware de QA e no proxy do fork. Mantenha as mesmas origens, CA, organização e emissor. Nenhuma alteração no emissor, no banco ou no cadastro do cliente OAuth é necessária.
3. Use `ORGMAP_QA_EXPECT_INLINE=1 ORGMAP_QA_RUNS=1 node scripts/benchmark-collaboration.mjs` com as variáveis de QA acima. Exija uma carga do script de configuração do cliente, uma resposta auxiliar, uma conclusão de SSO e nenhum quadro auxiliar restante. Os contadores são `clientBoots`, `inlineResults` e `ssoCompletions`. Compare com o fluxo comum sem exigir esses valores. O marcador de abertura é o primeiro quadro visível do editor, excluindo a exibição transitória do formulário de login.
4. Para desativar, retire as duas flags, recompilhe a interface e reinicie apenas os serviços de QA afetados. O proxy deixa de oferecer a opção e o cliente usa a navegação padrão.

### Autorização e falhas

O cliente continua executando `startSsoLogin`. Antes de enviar o pedido de autorização, ele negocia um canal privado com o OrgMap. Sem confirmação em 500 ms, segue a navegação original. O OrgMap aceita somente a janela ativa de Canais com origem exata, organização identificada e permissão visível. A janela auxiliar usa as mesmas verificações do login comum, incluindo sessão, catálogo, emissor, origem de retorno e estado. O código volta no fragmento de um documento inerte da origem do Fluxer. O cliente lê o resultado diretamente pela política de mesma origem do navegador. O canal transmite o pedido inicial e o índice da janela, sem transmitir código, token ou credenciais.

O roteador do próprio Fluxer abre o callback normal. Ele preserva o vínculo do cliente, a verificação de estado, o tratamento de MFA e a conclusão da sessão. O OrgMap segue verificando a identidade antes de liberar a conversa. Depois do início da autorização, recusa, cancelamento ou resultado inconsistente interrompem a tentativa. Não iniciar um segundo pedido automático. A janela temporária é removida na conclusão, na saída da ferramenta ou ao expirar o prazo.

Antes de qualquer ampliação, testar MFA interativo, troca de contas, expiração de sessão, navegadores adicionais, chamadas, anexos e notificações. Medir uma amostra maior sem carga concorrente e investigar diferenças na recarga autenticada.

## Retomada entre ferramentas e inicialização experimental

Com dados fictícios, abra Canais, digite um rascunho sem enviar e visite Projetos, Reuniões, Base e Quadros. Volte após cada visita. Até 60 segundos fora de Canais, a mesma janela pode ser reutilizada depois de confirmar sessão e acesso. Meça do clique ao primeiro quadro com editor visível. Registre também a identidade de `iframe.contentWindow`, novos documentos e conexões WebSocket. A janela deve ficar oculta nas outras ferramentas. Verifique descarte por expiração, alteração de conta, organização ou permissões e perda de conexão. A ponte ainda não informa se há chamada ativa.

Na entrada direta em Canais, atrase separadamente estrutura e membros. Confira se a solicitação do catálogo começa após o bootstrap, antes do fim da dependência lenta. O aproveitamento vale para uma única montagem no mesmo contexto durante até um segundo. Repita em Base e Quadros e confirme que não houve solicitação antecipada de acesso ao chat. No QA fixo, compare o tamanho e o tempo de `/collaboration/fluxer-authorization` com os de `/collaboration` na mesma organização. Preserve os controles de acesso nas duas rotas.

A preparação antecipada da tela de login e o adiamento de emojis e migração de dispositivos ficam desligados por padrão. Para comparar, use dois checkouts limpos da mesma revisão do Fluxer. Em apenas um, passe `ORGMAP_FLUXER_DEFER_BOOT=1` ao aplicar o adaptador ou `--build-arg ORGMAP_FLUXER_DEFER_BOOT=1` ao construir a imagem. Alterne os clientes com o mesmo OrgMap, emissor e perfil de rede, em contextos novos. Compare o tempo até o início do SSO e até o editor utilizável. Para voltar ao padrão, use a imagem anterior ou recompile em checkout limpo sem a opção. Esta opção é independente da prova de abertura única.

## Como comparar inicialização do cliente e abertura do quadro

Use dois clientes compilados a partir da mesma revisão fixada do Fluxer, com o mesmo modo de configuração, compressão e servidor. Alterne a ordem do cliente anterior e do candidato em cada par. Use contextos independentes e o mesmo conjunto de dados fictícios. Execute testes pesados e builds fora da janela de medição.

- Na primeira entrada, conte documentos, solicitações de descoberta, conclusões do SSO e conexões. Cronometre a preparação entre a solicitação do documento de Canais e o início do SSO. Meça também do fim da resposta de conclusão ao editor visível. Esses intervalos fazem parte do total. Não some medianas. Na recarga com sessão, verifique que não ocorre outro login.
- Os downloads antecipados de login são de arquivos estáticos com integridade conferida, sem credenciais de sessão no conteúdo. A reutilização da descoberta pública no documento vale por até cinco segundos para a mesma origem e a API local correspondente. Não equivale a reutilizar a autorização de uma conta. Teste separadamente os redirecionamentos, as falhas e o cliente fora do OrgMap.
- O codec pode começar a carregar com a sessão ativa. As permissões, a identificação da conta e a entrega de mensagens continuam passando pelo gateway. Confirme a disponibilidade do seletor rápido e dos dispositivos de mídia tanto antes quanto depois das tarefas ociosas.
- No Freero, separe primeira visita, retorno na mesma aba e abertura em outra aba. Registre o fim da transferência do pacote, a criação do iframe, o evento de carregamento e os controles visíveis. Verifique os catálogos de ícones, a abertura de uma página no quadro, a edição e a reconexão. Não desative a sandbox nem reaproveite um documento privado de outro quadro.
