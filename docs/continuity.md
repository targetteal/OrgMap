# Continuidade do OrgMap

## Antes de publicar

O workflow `continuity.yml` roda em pull requests. Os dois workflows de publicação de imagens dependem da verificação da revisão que vai para a imagem. A verificação local equivalente usa Node 22.13 ou mais recente, a partir da raiz.

```sh
npm ci
npm ci --prefix scripts/continuity
scripts/continuity/node_modules/.bin/playwright install chromium
npm run build
node scripts/test-web.mjs --test-concurrency=4
npm run test:continuity
```

Com Chrome já instalado, use `QA_BROWSER=chrome npm run test:continuity`. O teste monta os componentes reais de proteção e o CSS em uma página local isolada, verifica 11 larguras, testa a ocultação dos dados privados e valida 100 ordens de exploração. Também testa a autorização do fluxo SSE com membros fictícios e a validação dos contadores. Os testes de componentes cobrem a pausa e retomada de consultas, mudanças de conta, rascunhos e ações de navegação. A matriz com sessão depende do ambiente integrado descrito abaixo.

## Exploração autenticada

Use uma instalação descartável com dados fictícios, sem tráfego externo, com o login local em inglês e a conta de teste em português. A instalação precisa dos 13 destinos de `scripts/continuity/live.mjs`, canal de texto inicial com editor vazio, criação de espaços habilitada e cliente integrado. Use uma conta exclusiva para evitar concorrência em rascunhos e configurações. A sessão de teste altera o rascunho e o limpa, sem enviar mensagens. A resposta de criação do espaço é simulada. As leituras e a navegação usam o app local. Não aponte um proxy local para produção.

Defina `ORG_QA_EMAIL` e `ORG_QA_PASSWORD` pelo cofre local ou por entrada silenciosa, sem gravar credenciais na árvore. Informe a origem local de QA. O comando aceita localhost, 127.0.0.1 ou qa.orgmap.localhost e exige identificação explícita da massa sintética.

```sh
ORG_QA_FIXTURE=synthetic ORG_QA_URL=http://127.0.0.1:5173 QA_ROUNDS=2 QA_SEED=17 npm run test:journeys
```

Cada volta percorre os 156 pares dirigidos. A semente permite reproduzir o percurso. O teste falha ao perder a conversa confirmada, o rascunho ou o foco do menu, repetir a verificação ao voltar da Base, identificar cobertura indevida depois de criar, expor a conversa durante a revalidação simulada, detectar tela sem superfície por pelo menos 100 ms, encontrar erro JS, destino inacessível, largura excedida ou título novo no menu. As janelas de 300 ms por destino e 1050 ms em Canais testam navegação rápida. Um indicador de espera ainda visível fica registrado e exige análise separada. Uma área parcialmente vazia pode escapar ao detector.

O diretório local ignorado `test-results/continuity/` guarda capturas e `report.json`. Cada passo identifica os módulos por índice na lista fixa de destinos, o tempo da janela, o maior período vazio, o excesso horizontal, se ainda carregava e quantas consultas de sessão, documentos e pedidos de login foram observados. A duração do passo inclui a espera programada. Compare memória após aquecer a primeira volta, com a mesma página e versão do navegador. O coletor de lixo é acionado só no teste. Aumente `QA_ROUNDS` até 50 para ensaios de duração. Não envie capturas de dados reais ao CI.

## Métricas opcionais

Sem configuração, o servidor não registra a rota de coleta e o navegador não inicia observadores. Para um piloto autorizado, configure no servidor `ORGMAP_UX_SAMPLE_PERCENT` como inteiro entre 1 e 100. O cliente sorteia uma vez por documento após a resposta autenticada de `/me` e respeita DNT e Global Privacy Control. A sessão de login só participa depois de consultar `/me`.

O cliente envia uma matriz de contagens para `POST /api/v1/ux-metrics` na mesma origem, com sessão e CSRF. Não são enviados texto, mensagens, URLs, pilhas de erro ou identificadores no corpo. O servidor rejeita formatos inesperados e agrega por processo. Os registros de aplicação `orgmap.ux.v1` contêm contagens combinadas a cada minuto com atividade e ao encerrar. Não há gravação no banco ou envio a terceiros. Os controles e registros de acesso HTTP da instalação continuam valendo.

| Métrica | Interpretação |
|---|---|
| workspaceCover | Tempo visível do bloqueio de acesso da organização |
| chatCover | Tempo da proteção interna de Canais, que pode coincidir com a externa |
| moduleWait | Tempo de indicadores de carregamento conhecidos |
| interaction | Eventos de interação que o navegador disponibiliza via Event Timing |
| layoutShift | Quantidade de deslocamentos de pelo menos 0,1 sem entrada recente |
| frameLoad | Carregamentos de documentos incorporados, inclusive a primeira abertura |
| error | Erros globais e rejeições não tratadas, sem a mensagem |

As faixas de duração terminam em 100, 250, 500, 1000 e 2500 ms, seguidas de uma faixa acima desse limite. Eventos de contagem ocupam a primeira coluna. As métricas não representam INP ou CLS oficiais. Não some tempos de sobreposições simultâneas. A amostragem é indicativa e não serve para decisões de autorização. O envio é de melhor esforço, sem fila persistente. Para desligar, retire a variável e reinicie conforme o processo de mudança autorizado. Novas consultas de sessão desativam a coleta, e lotes antigos deixam de ser aceitos.

## Compatibilidade e reversão

O aviso opcional `presenceOnly` só é emitido para entrada ou saída de terceiros quando nenhuma atualização mais forte está pendente. Clientes antigos continuam lendo a sala. Sem o aviso, clientes novos preservam a leitura. Uma nova conexão precisa reconciliar o documento mesmo quando outra assinatura acabou de existir. O limite de retenção de Canais segue em 60 segundos e uma sessão revogada ou uma mudança de escopo invalida o reaproveitamento. Para reverter, restaure as imagens anteriores do app e frontend. Não há alteração de esquema, de dados persistidos ou do cliente incorporado.
