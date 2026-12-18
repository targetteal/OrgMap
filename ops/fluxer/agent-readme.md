# Entrega de agente por webhook: QA local

`agent-delivery.mjs` resolve a sessão OrgMap em `/api/v1/me` e exige correspondência entre conta, membro ativo, organização e canal na concessão local explícita. O webhook fica preso ao canal e a entrega só é confirmada após resposta com ID de mensagem, canal e webhook. `agent-qa.mjs` cria o webhook apenas na comunidade isolada de teste, grava credencial privada ignorada pelo Git e verifica a mensagem via API Fluxer. A negação de outro canal ocorre no adaptador antes da chamada ao webhook.

É uma prova local de entrega de webhook, sem bot nativo. A concessão é arquivo local de QA, não um fluxo de consentimento nem integração de permissões durável do produto. Quem possui o token de webhook pode usá-lo fora deste adaptador; mantenha-o privado. Não execute com dados ou serviços de produção.
