# Plugins de colaboração e integrações opcionais

O OrgMap reúne três plugins de colaboração — **Canais**, **Base de conhecimento**
e **Quadros** — além de duas integrações opcionais: **Fluxer** (motor externo
de conversa com SSO transparente) e **Lume** (assistente com modelo
configurável).

Cada plugin de colaboração é ativado ou desativado de forma independente pela
pessoa proprietária da organização em **Configurações → Plugins** (`/plugins`).
A desativação apenas esconde a ferramenta e corta o acesso às rotas; o conteúdo
salvo é preservado e pode ser reaberto ao reativar o plugin.

## Plugins

| Plugin | Chave | Rota | Descrição |
| --- | --- | --- | --- |
| Canais | `chat` | `/channels` | Canais temáticos, subcanais, fóruns, conversas diretas e, quando configurado, a interface Fluxer. |
| Base de conhecimento | `pages` | `/knowledge` | Bibliotecas, coleções, páginas de registro, campos, rollups, automações e webhooks. |
| Quadros | `boards` | `/boards` | Quadros pessoais e oficinas em grupo com editor Freero, notas, conexões, frames e histórico. |

### Base de conhecimento

A Base organiza páginas em bibliotecas e coleções e permite páginas de registro
com campos tipados, relações entre páginas e rollups calculados a partir de
outras coleções. Cada página mantém histórico de versões e pode ser referenciada
por links canônicos.

Automações podem disparar ações a partir de eventos de páginas e coleções. Os
webhooks assinados usam um segredo cifrado em repouso: em instalações operadas,
a chave persistente fica em `ORGMAP_DATA_DIR/base-webhooks.key` (por exemplo,
`/var/lib/orgmap/base-webhooks.key` no contêiner), com modo `0600`. Sem a chave,
os endereços e segredos existentes deixam de ser decifráveis; guarde-a junto ao
plano de backup. Em desenvolvimento ela fica em `.orgmap/base-webhooks.key`.

### Quadros (Freero)

Os Quadros usam o editor Freero empacotado em
`web/src/features/collaboration/BoardFreero/` (veja os avisos em
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)). A edição colaborativa usa
Yjs persistido no PostgreSQL do OrgMap por
`/api/v1/organizations/:org/collaboration/rooms/:roomId/drawing`; não há serviço
externo nem container dedicado. Frames e histórico de versões são servidos pelo
mesmo módulo de colaboração, com SSE para avisos de atualização.

### Canais e Fluxer (opcional)

O plugin `chat` fornece o catálogo de salas, permissões e políticas do OrgMap.
Quando um adaptador Fluxer está configurado, a renderização das conversas pode
acontecer em um iframe Fluxer na origem pública configurada, enquanto o OrgMap
continua sendo a autoridade de catálogo, vínculos e autorização (fail-closed).

O SSO é transparente via OIDC: o emissor (`ops/fluxer/serve-issuer.ts`) expõe
descoberta, `/authorize`, `/token`, `/jwks` e `/userinfo`, valida a sessão do
OrgMap e emite tokens RS256 com PKCE S256. O Fluxer é iniciado com
`FLUXER_SSO_ENABLED=true` e o emissor como issuer; a identidade é provisionada
por `username`.

Variáveis relevantes (todas opcionais; sem configuração o OrgMap funciona sem
Fluxer):

| Variável | Uso |
| --- | --- |
| `ORGMAP_FLUXER_ACTIVE_CONFIG` | Caminho do JSON privado (`0600`) com `localFluxer` (organização, comunidade, canais e destinatários). Em Docker/Coolify, se ausente, o runtime usa `/var/lib/orgmap/fluxer.json` quando existir. |
| `ORGMAP_FLUXER_ORG` | UUID da organização vinculada. |
| `VITE_FLUXER_URL` | Origem pública HTTPS do cliente Fluxer. |
| `ORGMAP_FLUXER_ALLOW_INTERNAL_API=1` | Permite que o emissor e a ponte usem uma URL interna de rede Docker (por exemplo `http://app:3001` e `http://fluxer:8080`) sem HTTPS. |
| `ORGMAP_FLUXER_ISSUER` | Origem pública HTTPS do emissor OIDC. |
| `ORGMAP_FLUXER_ISSUER_HOST` / `ORGMAP_FLUXER_ISSUER_PORT` | Interface de escuta (padrão `127.0.0.1`; use `0.0.0.0` em contêiner) e porta do emissor (padrão: porta da URL pública). |
| `ORGMAP_FLUXER_TLS_DIR` | Diretório privado com `server.key`, `server.crt` e `client-secret` (modo `0600`). |
| `ORGMAP_FLUXER_CLIENT_ID` | Identificador do cliente OIDC registrado no Fluxer. |
| `ORGMAP_FLUXER_DOMAIN` | Domínio público do Fluxer usado no perfil `fluxer` do Coolify. |

No Coolify, suba o OrgMap com o perfil `fluxer` do `compose.coolify.yaml`
(serviços `fluxer-issuer` e `fluxer` em rede interna, sem porta publicada no
host). Veja [docs/coolify.md](coolify.md) e os roteiros de QA e operação em
`ops/fluxer/installation.md`.

### Lume (opcional)

Lume é o assistente conversacional do OrgMap. Fica desabilitado por padrão e só
é registrado quando há uma chave configurada. As variáveis são:

| Variável | Uso |
| --- | --- |
| `ORGMAP_LUME_API_KEY` | Chave do provedor compatível com OpenAI. Sem ela, Lume não sobe e `/api/v1/lume/status` responde `enabled: false`. |
| `ORGMAP_LUME_BASE_URL` | URL base do provedor compatível (padrão `https://opencode.ai/zen/go/v1`). |
| `ORGMAP_LUME_MODEL` | Modelo usado nas conversas. |
| `ORGMAP_LUME_ORGANIZATIONS` | Lista de UUIDs separados por vírgula ou `*` (padrão) para todas as organizações. |

A persistência de Lume (memórias, contexto e conversas) respeita
`ORGMAP_DATA_DIR`; no contêiner isso direciona os arquivos para
`/var/lib/orgmap/lume`, no volume persistente. A voz local depende de ferramentas
do sistema e é desabilitada quando indisponível; o restante do assistente
continua funcionando.
