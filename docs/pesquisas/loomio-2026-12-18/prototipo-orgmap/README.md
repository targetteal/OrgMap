# Protótipo clicável — Deliberações no OrgMap

Revisão visual do desenho em [`../desenho-deliberacoes.md`](../desenho-deliberacoes.md). É um arquivo estático, sem backend: o estado vive na memória da página e os dados são fictícios.

## Como abrir

- Direto no navegador: abra `index.html` (funciona por `file://`).
- Ou, a partir da raiz do repositório:

```sh
python3 -m http.server 8791 --bind 127.0.0.1 --directory docs/pesquisas/loomio-2026-12-18
# http://127.0.0.1:8791/prototipo-orgmap/
```

## Rotas do protótipo

| Rota | Tela |
| --- | --- |
| `#/deliberations` | Central de deliberações: catálogo de 9 formatos + lista |
| `#/deliberations/novo/checagem` | Composer visual (troque `checagem` por qualquer formato; o catálogo abre o caminho certo) |
| `#/deliberations/d-pos` | Página de uma deliberação aberta (votar, encerrar, publicar resultado) |
| `#/deliberations/d-closed` | Deliberação encerrada com resultado e outcome |
| `#/deliberations/d-prazo` | Deliberação aberta com prazo vencido: “Encerrada por prazo”, consolidar e publicar resultado |
| `#/link/d-choose` | Gate de login de link compartilhado (perfis Ravi e Marina/observadora) |
| `#/channels` | Canais: conversa `# operações` com cards de deliberação |
| `#/channels/d/d-pos` | Canais com o painel lateral da deliberação aberta |
| `#/channels/novo` | Painel lateral “Nova deliberação” (escolha de formato) |
| `#/channels/novo/checagem` | Composer dentro do painel lateral |

## O que dá para clicar

- **Abertas agora**: faixa no topo do catálogo com as deliberações em andamento e atalho para votar.
- **Sino de notificações**: badge com não lidas; clique abre a central com abas **Sino** e **E-mail**. Três eventos simulados: abertura, prazo vencido e resultado publicado. Clicar leva ao deep link da deliberação e marca como lida.
- **Copiar link** na deliberação aberta ou encerrada: mostra faixa com o link e o botão **Abrir como visitante**, que simula o login com retorno à deliberação. No gate, escolha **Ravi (Owner)** ou **Marina (Círculo Produto)**; Marina é observadora nas deliberações do Círculo Operações (vê opções e não vota).
- **Encerrada por prazo**: em `d-prazo`, o prazo venceu, o resultado efetivo aparece, votar fica bloqueado e autor/Owner vê **Consolidar encerramento**; depois libera o formulário de **Publicar resultado**, que atualiza o card no canal e notifica os elegíveis.
- **Ver quem vai poder votar (N)**: no composer, expande a lista de pessoas elegíveis do destino (e subunidades) com aviso de snapshot.
- Cartão de formato → composer com explicação + **prévia interativa nos 9 formatos** (opção, escolha, notas, pontos e ordem mudam o resultado de exemplo; editar o nome das alternativas atualiza a prévia ao vivo).
- “Quem responde” → árvore da estrutura, “Incluir subunidades”, contagem de pessoas elegíveis e lista de quem vai poder votar.
- “Abrir votação” → cria a deliberação, abre a página e, quando veio de Canais, posta o card na conversa.
- Votar (rádio, múltipla escolha, nota, pontos, ordem) → banner “Voto registrado” + alterar voto.
- “Encerrar votação” → pede confirmação (resultado congelado, sem volta) + formulário de outcome.
- Em Canais: botão “Deliberação” no composer, “Criar deliberação a partir desta mensagem” e clique no card da deliberação (painel lateral).
- Salvar rascunho → aparece na aba Rascunhos e não posta card em Canais.

## Limites

- Protótipo de produto: não grava, não autentica, não envia e-mails e não usa dados reais. O sino/e-mail, os dois perfis de login do link e o botão “Copiar link” são simulações de demonstração.
- A estrutura mock tem círculos e subcírculos; “área, gerência, diretoria, squad, unidade” ainda não existem como entidades. O seletor e o modelo já tratam tudo como “unidade da estrutura”.
- Só o tema claro e as larguras de desktop/tablet/mobile básicas estão cobertos.
