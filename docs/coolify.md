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
| `ORGMAP_DATA_DIR` | Diretório persistente da instalação no contêiner (`/var/lib/orgmap`). A chave `base-webhooks.key`, os dados opcionais do Lume e o JSON privado de Fluxer ficam nesse volume. |
| `ORGMAP_LUME_API_KEY`, `ORGMAP_LUME_BASE_URL`, `ORGMAP_LUME_MODEL`, `ORGMAP_LUME_ORGANIZATIONS` | Opcionais. Sem `ORGMAP_LUME_API_KEY`, o assistente Lume não sobe. `ORGMAP_LUME_ORGANIZATIONS` aceita lista separada por vírgula ou `*` (padrão). |
| `ORGMAP_FLUXER_ACTIVE_CONFIG`, `ORGMAP_FLUXER_ALLOW_INTERNAL_API` | Opcionais. Apontam o JSON privado do vínculo Fluxer (`0600`) e liberam URLs internas de rede Docker para a ponte. Se `ORGMAP_FLUXER_ACTIVE_CONFIG` estiver vazio e `/var/lib/orgmap/fluxer.json` existir, o runtime usa esse arquivo. |
| `ORGMAP_FLUXER_ORG`, `VITE_FLUXER_URL` | Opcionais; organização e origem pública do cliente Fluxer quando o vínculo está ativo. `VITE_FLUXER_SHELL` acompanha a origem pública do OrgMap. |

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
a chave de webhooks da Base (`base-webhooks.key`), os dados opcionais do Lume
(`lume/`), o JSON privado do Fluxer (`fluxer.json`) e o diretório TLS do emissor.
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

## Perfil Fluxer (opcional)

O `compose.coolify.yaml` traz o perfil `fluxer`, desligado por padrão. O deploy
sem o perfil continua subindo apenas PostgreSQL, preparação e aplicação. Com o
perfil, sobem também:

- `fluxer-issuer`: o emissor OIDC do OrgMap (`ops/fluxer/serve-issuer.ts`) na
  mesma imagem `coolify`, escutando em `0.0.0.0:8443` na rede interna, com o
  diretório TLS em `/var/lib/orgmap/fluxer-issuer` (volume `data`).
- `fluxer`: a imagem externa `ghcr.io/fluxerapp/fluxer:2026.1213.174433`, com o
  estado em `fluxer-data:/var/lib/fluxer`, sem porta publicada no host e SSO
  apontando para o emissor.

Variáveis do perfil (preencha no painel antes de ativar):

| Variável | Uso |
| --- | --- |
| `ORGMAP_FLUXER_ORG` | UUID da organização vinculada. |
| `ORGMAP_FLUXER_ISSUER` | Origem pública HTTPS do emissor OIDC. |
| `ORGMAP_FLUXER_ISSUER_PORT` | Porta de escuta do emissor no contêiner (padrão `8443`). |
| `ORGMAP_FLUXER_CLIENT_ID`, `ORGMAP_FLUXER_DOMAIN` | Cliente OIDC e domínio público do Fluxer. |
| `VITE_FLUXER_URL` | Origem pública HTTPS do cliente Fluxer (`FLUXER_PUBLIC_ORIGIN`). |
| `ORGMAP_FLUXER_ACTIVE_CONFIG` | JSON privado do vínculo Fluxer, por padrão `/var/lib/orgmap/fluxer.json`. |

Prepare o diretório TLS em `/var/lib/orgmap/fluxer-issuer/` com `server.crt`,
`server.key` e `client-secret`, todos legíveis apenas pelo dono (`0600`). O
certificado precisa cobrir o hostname do emissor e ser confiável pelo Fluxer
(o serviço `fluxer` monta o volume `data` somente para leitura e usa
`server.crt` como CA). Suba o perfil junto com a preparação:

```sh
docker compose -f compose.coolify.yaml build app fluxer-issuer
docker compose -f compose.coolify.yaml --profile fluxer up -d --wait
```

O emissor usa `http://app:3001` como API interna (`ORGMAP_FLUXER_ALLOW_INTERNAL_API=1`)
e aceita origens HTTPS públicas. Detalhes do vínculo, do fork e dos roteiros de
QA estão em `ops/fluxer/installation.md` e [plugins.md](plugins.md).
