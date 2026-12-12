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

Os fluxos administrativos de exclusão que usam
`ORGMAP_LIFECYCLE_ACCEPTANCE_DATABASE_URL`,
`ORGMAP_LIFECYCLE_RECEIPT_DATABASE_URL` e
`ORGMAP_LIFECYCLE_RECEIPT_OPERATORS_FILE` exigem provisionamento próprio. A
preparação padrão aplica a seleção integral de migrations, sem definir
`MIGRATION_SCOPE` nem `MIGRATION_MAX_PREFIX`.

O volume `data` em `/var/lib/orgmap` guarda mídia, arquivos de configuração
privados e o registro de vínculo da instalação. O banco contém as referências e
os metadados. O conteúdo de avatares, capas, identidade visual e anexos fica em
disco no diretório `blobs` desse volume em uma instalação nova. Em PostgreSQL
18, o volume do banco fica montado em `/var/lib/postgresql`.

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
