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

### Canais e Fluxer (experimental / local)

> **Estado atual:** a integração Canais/Fluxer funciona em ambiente **local/experimental**
> para uma organização vinculada manualmente (via `ops/fluxer/installation.md`,
> proxy `ops/fluxer/qa-proxy.mjs`, fork visual `ops/fluxer/apply-local-fork.mjs`
> e middleware `/orgmap-oidc` do servidor de desenvolvimento). Ela **ainda não
> está habilitada em `compose.coolify.yaml`/produção**, pois aguarda a
> implementação de provisionamento automático multi-organização (1 organização =
> 1 comunidade Fluxer, identidade criada automaticamente pelo login do OrgMap)
> e empacotamento do proxy/fork Maré no stack de produção.

O plugin `chat` fornece o catálogo de salas, permissões e políticas do OrgMap.
Quando o adaptador local do Fluxer está configurado, a renderização das conversas
acontece em um iframe Fluxer na origem configurada, enquanto o OrgMap continua
sendo a autoridade de catálogo, vínculos e autorização (fail-closed), com emissor
OIDC em `ops/fluxer/serve-issuer.ts` (RS256 + PKCE S256).

Sem configuração de Fluxer, o OrgMap opera normalmente com Base, Quadros e Lume;
em produção, mantenha o plugin `chat` desativado até a entrega da integração
multi-organização. Detalhes do fluxo experimental local estão em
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
