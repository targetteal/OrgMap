# Ensaio do OrgMap no Coolify

Use Docker Compose com base na raiz e arquivo `/compose.coolify.yaml`. Aponte o
domínio para `app:3001`. O Fastify serve o Vite, a API e os WebSockets nessa
porta. O PostgreSQL 18 só aceita conexões pelo socket compartilhado. Nenhum dos
dois serviços publica porta no host.

## Variáveis

Cadastre as variáveis do painel apenas para execução. O build usa
`node:24-bookworm-slim`, compila o frontend com `npm run build` e mantém
`tsx` entre as dependências de execução.

| Variável | Origem e uso |
| --- | --- |
| `ORGMAP_DB_PASSWORD` | Obrigatória no PostgreSQL e no comando de instalação. Use 64 caracteres hexadecimais gerados em canal seguro. |
| `ORGMAP_PUBLIC_URL` | Origem HTTPS canônica do ensaio. O runtime deriva `ALLOWED_ORIGINS` e `COOKIE_SECURE`. A sessão persistente fica no banco. |
| `BREVO_API_KEY`, `ORGMAP_MAIL_FROM` | Opcionais no ensaio. Configure ambos para enviar via Brevo. Sem chave, o SMTP local guarda as mensagens no volume, sem enviar para fora. O transporte local usa `SMTP_PORT` ou o padrão interno do app. |
| `DATABASE_URL`, `MIGRATION_DATABASE_URL` | O instalador gera a primeira para o papel restrito `orgmap_app` e fornece a segunda só ao processo de migração. |
| `PLATFORM_DISPATCH_DATABASE_URL`, `IAM_MAIL_ENV_FILE`, `IAM_MAIL_DISPATCH_DATABASE_URL`, `ORGMAP_ENABLE_IAM_MAIL` | Definidas pelo instalador e pelo runtime nos arquivos privados dos dois workers. |
| `ORGMAP_INTEGRATION_CONFIG`, `PLATFORM_BLOBS_DIRECTORY`, `ORGMAP_LIFECYCLE_LEDGER_DIRECTORY`, `ORGMAP_HOST_LEASE_TOKEN` | O instalador gera a configuração privada de mídia e define o vínculo com o banco e os dados. O supervisor cria o token de posse para seus processos. O diretório de blobs fica no JSON de integração. |
| `ORGMAP_MFA_KEY_FILE` | Caminho do arquivo privado da chave MFA. Antes de testar MFA, forneça a chave do ensaio no caminho indicado no Compose, com modo 0600 e dono UID 1000. |
| `ORGMAP_CURSOR_SECRET`, `ORGMAP_PROFILE_CURSOR_SECRET` | Opcionais. Sem configuração própria, o servidor gera chaves de paginação a cada início. |
| `PORT`, `ORGMAP_HTTP_HOST`, `ORGMAP_WEB_DIRECTORY` | Definidas no Compose ou na imagem para disponibilizar a API e o frontend. |
| `ORGMAP_DATA_DIR` | Diretório persistente da instalação no contêiner (`/var/lib/orgmap`). A chave `base-webhooks.key` e os dados opcionais do Lume ficam nesse volume. |
| `ORGMAP_LUME_API_KEY`, `ORGMAP_LUME_BASE_URL`, `ORGMAP_LUME_MODEL`, `ORGMAP_LUME_ORGANIZATIONS` | Opcionais. Sem `ORGMAP_LUME_API_KEY`, o assistente Lume não sobe. `ORGMAP_LUME_ORGANIZATIONS` aceita lista separada por vírgula ou `*` (padrão). |

Os fluxos administrativos de exclusão que usam
`ORGMAP_LIFECYCLE_ACCEPTANCE_DATABASE_URL`,
`ORGMAP_LIFECYCLE_RECEIPT_DATABASE_URL` e
`ORGMAP_LIFECYCLE_RECEIPT_OPERATORS_FILE` exigem provisionamento próprio. A
preparação padrão aplica a seleção integral de migrations, sem definir
`MIGRATION_SCOPE` nem `MIGRATION_MAX_PREFIX`.

O volume `data` em `/var/lib/orgmap` guarda mídia, arquivos de configuração
privados e o registro de vínculo da instalação. O banco contém as referências e
os metadados. O conteúdo de avatares, capas, identidade visual e anexos fica em
disco no diretório `blobs` desse volume em uma instalação nova. Também ficam nele
a chave de webhooks da Base (`base-webhooks.key`) e os dados opcionais do Lume
(`lume/`).
Em PostgreSQL 18, o volume do banco fica montado em `/var/lib/postgresql`.

## Construir e iniciar

Com as variáveis do painel disponíveis no ambiente autorizado do operador:

```sh
docker compose -f compose.coolify.yaml build app
docker compose -f compose.coolify.yaml up -d --wait postgres
docker compose -f compose.coolify.yaml stop app
docker compose -f compose.coolify.yaml run --rm --no-deps \
  -e ORGMAP_DB_PASSWORD --entrypoint node app \
  --import tsx ops/docker/operator.ts prepare
docker compose -f compose.coolify.yaml up -d --wait app
```

No Coolify, rode a preparação com o mesmo projeto, arquivo Compose e volumes
gerados para o recurso. Fixe o Git SHA do build. O comando `prepare` roda o
mesmo migrador de `npm run db:migrate` e pode ser repetido com o app parado,
pois a instalação precisa de posse exclusiva durante a migração. Assim a API
e os workers têm somente as credenciais de execução. O start normal da imagem é
`node --import tsx ops/docker/runtime.ts`.

Verifique `/api/ready`, a página inicial e a tela de registro. Para testar uma
instalação nova, use volumes e credenciais exclusivos do ensaio.

## Canais / Fluxer Multi-Organização (`--profile fluxer`)

O `compose.coolify.yaml` inclui o perfil opcional `fluxer` para rodar Canais de
forma totalmente integrada e multi-organização (1 organização do OrgMap = 1
servidor no Fluxer, 1 identidade Fluxer isolada por vínculo `(organização, membro)`,
SSO nativo no Fastify via `/orgmap-oidc` + `/api/v1/fluxer-oidc/*` e zero
assistente de setup ou Altcha).

Serviços adicionais com `--profile fluxer`:
- `fluxer`: motor oficial `ghcr.io/fluxerapp/fluxer:2026.1213.174433` com
  `FLUXER_INSTANCE_SETUP_CONFIGURED=true`, `FLUXER_SSO_ENFORCED=true`,
  `FLUXER_SSO_AUTO_PROVISION=true` e socket privado `fluxer-socket:/run/fluxer`.
- `fluxer-bootstrap`: inicializador one-shot idempotente que autentica no socket
  de operador `/run/fluxer/operator.sock`, cria a conta de serviço `orgmap_system`,
  gera a Admin API Key e grava `/var/lib/fluxer-orgmap/fluxer-service.json`.
- `fluxer-edge`: imagem pré-compilada `ghcr.io/targetteal/orgmap-fluxer-edge`
  (publicada via `.github/workflows/fluxer-edge.yml`) servindo o cliente Maré com
  origens injetadas em runtime (`/orgmap-runtime.js`), `frame-ancestors` restrito
  a `ORGMAP_PUBLIC_URL` e proxy HTTP/WebSocket na porta interna `8080`.

No Coolify, aponte um segundo domínio HTTPS (ex.: `https://chat.orgmap.exemplo.org`)
para `fluxer-edge:8080` e preencha no painel:

| Variável | Uso |
| --- | --- |
| `ORGMAP_FLUXER_API_URL` | `http://fluxer:8080` (rede interna do Compose). |
| `ORGMAP_FLUXER_PUBLIC_URL` | Origem HTTPS pública apontada para `fluxer-edge:8080` (ex.: `https://chat.orgmap.exemplo.org`). |
| `ORGMAP_FLUXER_DOMAIN` | Hostname de `ORGMAP_FLUXER_PUBLIC_URL` (ex.: `chat.orgmap.exemplo.org`). |
| `ORGMAP_FLUXER_OIDC_SECRET` | Segredo OIDC de 64 caracteres hexadecimais (gerado como `ORGMAP_DB_PASSWORD`). |
| `ORGMAP_FLUXER_CLIENT_ID` | Opcional; padrão `orgmap-fluxer`. |
| `ORGMAP_FLUXER_ISSUER` | Opcional; padrão `${ORGMAP_PUBLIC_URL}/api/v1/fluxer-oidc`. |
| `ORGMAP_FLUXER_EDGE_IMAGE` | Opcional; padrão `ghcr.io/targetteal/orgmap-fluxer-edge:latest`. |
| `ORGMAP_DELIBERATION_CARDS_FILE` | Opcional. Caminho do arquivo privado das concessões de Deliberações, acessível pela API e pelo dispatcher. Veja o [piloto de Deliberações](pesquisas/loomio-2026-12-18/piloto-deliberacoes.md). |
