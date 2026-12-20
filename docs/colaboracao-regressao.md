# Colaboração: matriz de regressão

Use esta matriz para revisar mudanças em Canais, Quadros e Base. Cada plugin continua independente. A página é a fonte do conteúdo. Cada cartão é uma ocorrência com posição própria. Uma anotação de conversa guarda a referência e, quando disponível, o endereço da mensagem ou tópico. O texto e a autoria ficam no Fluxer.

## Matriz de capacidades

| Capacidade | Fluxer (Canais, plugin `chat`) | Freero (Quadros, plugin `boards`) | Base (plugin `pages`) |
| --- | --- | --- | --- |
| Ativação | Plugin independente por organização; desativar corta rotas e preserva dados. | Plugin independente; idem. | Plugin independente; idem. |
| Modelo principal | Servidor externo opcional em iframe de origem separada; uma guild por organização no modo multi-org; canais, subcanais, fóruns, DMs e bots. OrgMap segue como autoridade de catálogo e autorização. | Editor embutido no bundle web; quadros pessoais e oficinas em grupo com notas, formas, conexões, frames, apresentação, votos e rodadas. | Bibliotecas, coleções, páginas de registro, campos tipados, relações, rollups, fórmulas, tabelas/kanban, histórico e links canônicos. |
| Persistência | Armazenamento próprio do Fluxer; vínculo/projeção no OrgMap. | Documentos Yjs persistidos no PostgreSQL do OrgMap via `/rooms/:roomId/drawing`; sem serviço externo. Limites de update/merge de 16 MiB e validação de coleções compartilhadas em `server/modules/collaboration/drawing.ts`. | PostgreSQL do OrgMap; documentos compartilhados também usam Yjs; segredo de webhooks cifrado em `ORGMAP_DATA_DIR/base-webhooks.key`. |
| Tempo real | Cliente/iframe Fluxer externo; bridge projeta eventos e o OrgMap entrega avisos/notificações. | Yjs para edição concorrente e SSE para avisos de atualização, frames e snapshots. | Documentos Yjs compartilhados, SSE e sincronização condicional de registros. |
| Identidade e autorização | SSO OIDC RS256 + PKCE S256; subject isolado por `(organização, membro)`; guard de rota, RLS e fila de revogação/suspensão. | Autorização decidida no servidor/RLS; documento aceita apenas coleções permitidas (elementos, settings, tags, células, formas, etc.). | Autorização no servidor/RLS; projeções e prévias com escopo ACL; conteúdo de webhook é opt-in e limitado ao recorte autorizado. |
| Integrações | Bots/webhooks multi-organização, edge proxy com origens e `frame-ancestors`, refresh de anexos, importação de histórico com estado local e reconciliação manual em respostas incertas. | Referências e prévias de páginas da Base, molduras, busca, links, exportação e comandos de apresentação/oficina. | Automações por evento e transição de propriedade, webhooks assinados com proteção de URL/DNS/redirect e histórico de execuções. |
| Operação | Opcional em Docker/Coolify (`--profile fluxer`), emissor OIDC em `ops/fluxer/`, bootstrap e edge próprios; fork versionado com avisos. | Sem container dedicado; bundle versionado em `web/src/features/collaboration/BoardFreero/` com avisos de terceiros preservados. | Sem serviço externo; chave de webhooks deve ser guardada com o backup. |

## Testes de referência

| Frente | Arquivos e foco declarado |
| --- | --- |
| Fluxer — servidor/HTTP | `tests/server/fluxer-bridge.test.ts` (guard, fallback e indisponibilidade sem quebrar Base/Quadros), `fluxer-routes.test.ts` (links canônicos e rejeição de DM/rota estranha), `fluxer-catalog.test.ts`, `fluxer-identity.test.ts`, `fluxer-access.test.ts`, `fluxer-access-queue.test.ts`, `fluxer-events.test.ts`, `fluxer-notices.test.ts`, `fluxer-installation.test.ts`, `fluxer-marco-2.test.ts`, `fluxer-multi-org-provisioning.test.ts`. |
| Fluxer — OIDC/ops | `ops/fluxer/issuer.test.mjs`, `issuer-production.test.mjs`, `edge-proxy.test.mjs`, `attachment-refresh.test.mjs`, `agent-delivery.test.mjs`, `agent-guard.test.mjs`, `local-origins.test.mjs`, `managed-channel-admission.test.mjs`, `sso-discovery.test.mjs`, `history.test.mjs`, `history-export.test.mjs`, `history-safety.test.mjs`; `session-guard.test.mjs` é pulado sem o fork local. |
| Fluxer — UI | `web/src/features/collaboration/FluxerOrigin.test.ts`, `FluxerSession.test.tsx`, `FluxerResources.test.ts`, `FluxerSpaceModal.test.tsx`, `ChannelPage.test.ts`. |
| Freero — modelos/UI | `web/src/features/collaboration/Board.test.tsx`, `BoardFreero*.test.ts` (sync, projeção, geometria, frames, notas, changes, ink, find, drop, bundle), `BoardSelection.test.ts`, `BoardFrames.test.ts`, `BoardPagePlacement.test.ts`, `BoardPresentation*.test.ts`, `BoardVoteModel.test.ts`, `BoardVotes.test.tsx`, `BoardResize.test.ts`, `BoardAnchors.test.ts`, `BoardNeighbors.test.ts`, `BoardNavigation.test.ts`, `Reader*.test.*`, `RoomStream.test.ts`, `BoardFreero/nativeSync.test.ts`. |
| Freero — servidor | `tests/server/collaboration.test.ts` (documentos Yjs, backlinks e localização de quadro), `tests/server/notification-work-goals-meetings.test.ts` (rotas de desenho/histórico e revogação), `tests/server/room-visits.test.ts`; `web/src/features/collaboration/BoardFreeroBundle.test.ts` cobre integridade do bundle e créditos. |
| Base — servidor | `tests/server/collaboration.test.ts`, `collaboration-automation-events.test.ts`, `collaboration-automation-projection.test.ts`, `collaboration-library-layout.test.ts`, `collaboration-record-pages-migration.test.ts`, `collaboration-agent-jobs.test.ts`, `collaboration-saved-messages.test.ts`, `collaboration-message-reads.test.ts`, `collaboration-table-preferences.test.ts`, `interoperability-base-automations.test.ts`, `base-webhook-transport.test.ts`, `tests/editor/collaboration.test.ts`. |
| Base — UI | `web/src/features/collaboration/Page.test.tsx`, `PageSearch.test.ts`, `PageTransfer.test.ts`, `PagePublicEdition.test.ts`, `Collection*.test.*` (rollup, protocolo, clipboard, lixeira, formulário, peek), `TableModel.test.ts`, `TablePaste.test.ts`, `Relation*.test.*`, `Record*.test.*`, `LibraryShelves.test.tsx`, `LibraryPageDrag.test.ts`, `AutomationEditor.test.tsx`, `automationModel.test.ts`, `SavedViews.test.tsx`. |

## Validação local antes de publicar

Use duas contas fictícias, duas organizações isoladas e um canal nominal privado. Execute o build, os testes web e os testes de colaboração, Fluxer e operações descritos em [testing.md](testing.md). Use um banco isolado com as migrations atuais. Confira os testes ignorados quando faltar o checkout do fork.

1. Entre em um canal diferente do padrão e escreva um rascunho. Alterne com a Base e os Quadros. Confira sala, texto e quantidade de documentos carregados. Após 60 segundos fora, o cliente oculto deve ser descartado. Troque a conta, revogue o acesso e interrompa a verificação em ensaios separados. Nenhuma conversa anterior deve reaparecer sem validação.
2. Confira que o título e o ID de um canal nominal privado ficam fora da busca e dos dois catálogos para quem perdeu acesso. O detalhe deve responder 404. O titular ainda pode revogar a própria credencial de bot. Um terceiro não pode fazê-lo.
3. Abra uma mensagem, use **Anotar na Base pessoal**, salve e volte pela referência. Confira o destino e a privacidade da página. Repita com a Base desativada e com uma DM, onde o atalho deve ficar indisponível.
4. Abra a mesma página em dois cartões. Mova um deles, edite o conteúdo, desconecte e reconecte a segunda conta, recarregue e confira posições e texto. A abertura de uma prévia completa durante a validação condicional deve produzir um único ID por lote.
5. Indisponibilize o Fluxer de teste. Confira que a Base e os Quadros continuam abrindo. A consulta `?scope=resources` preserva os títulos autorizados e dispensa sondagens, rotas remotas e provisionamento.
6. Meça primeira abertura, retorno e editor utilizável separadamente. Alterne a ordem das versões, use a mesma máquina, registre mediana e P95 e conte falhas à parte. Repita em homologação com o proxy real, redes limitadas e perfis móveis. Confira voz, anexos, notificações em segundo plano, automações e restauração de backups antes da liberação ampla.

## Implantação e reversão

- Publique primeiro a API com os filtros de acesso e o suporte ao novo parâmetro. Uma API antiga pode ignorar o filtro e rejeitar a criação de uma anotação. Depois publique a interface. O proxy pode ser atualizado separadamente. Confira negociação de Brotli, gzip e identidade e o cabeçalho Vary.
- Comece por uma organização de teste. Acompanhe erros de autorização, tempo até o editor ficar pronto, chamadas por catálogo e memória do cliente retido. Preserve os avisos do fork e as licenças dos editores.
- Em caso de regressão, restaure o cliente anterior ou a imagem anterior do proxy conforme a origem do problema. Mantenha a correção dos canais privados na API. As anotações são páginas Yjs comuns. Nenhuma migration ou restauração de dados é necessária para desfazer as mudanças de interface.

## Integração entre as ferramentas

- A partir de 1120 px, o cabeçalho e a lateral usam os mesmos destinos de Canais, Base e Quadros. Em telas menores, use a navegação compacta. Só os plugins habilitados aparecem. A retomada de uma página, quadro ou canal pertence à conta, à organização e à revisão atual da autorização.
- Em Canais, **Mais opções de Canais → Referências do canal** busca as páginas visíveis que citam o canal. **Ver nos quadros** consulta as ocorrências da página. Dois cartões da mesma página podem levar a posições diferentes. As consultas são paginadas e revalidam canal, página e quadro. Um link textual comum não cria automaticamente uma referência estruturada. Mensagens diretas ficam fora desse percurso.
- Para quem administra a organização, **Plugins → Verificar serviços** verifica a sessão, a autorização de proprietário, a leitura do catálogo, o acesso à configuração da biblioteca e a prontidão do login de Canais. Nenhuma conta do Fluxer é criada por essa operação. Um resultado positivo não comprova entrega de notificações ou convergência entre editores. Para falhas de vínculo individual, consulte [a instalação do Fluxer](../ops/fluxer/installation.md).

### Contrato e desempenho

O contrato em `packages/contracts/fluxer-bridge.ts` é copiado no build do fork. Para novos comandos, inclua a forma da mensagem, a direção permitida e o teste de rejeição de mensagens inválidas. A origem e a janela de origem são conferidas na recepção. A autorização do objeto continua no servidor. Reaplique o adaptador em uma cópia de teste e execute a suíte do proxy com o checkout do upstream disponível.

O proxy agrupa sondagens concorrentes e reutiliza por dois segundos apenas o resultado público positivo da configuração de login. A interface pode preparar uma consulta de prontidão sem credenciais ao apontar para Canais, quando o endereço está configurado no cliente. Uma única entrada na mesma origem pode consumi-la em até 1,5 s. O foco e a retomada usam uma verificação comum de sessão seguida do catálogo autorizado. Não armazene permissões nessa otimização.

Para comparar versões, use o mesmo intervalo de intenção antes do clique. Registre separadamente a primeira abertura em contexto limpo, a volta com a sessão retida e o acesso por link direto. Verifique se o browser recebeu `Content-Encoding: br` ou `gzip`. A publicação do novo cliente exige reconstruir o fork e seu proxy. Para reverter, restaure a interface anterior antes de retirar as consultas novas do servidor e mantenha as correções de privacidade.
