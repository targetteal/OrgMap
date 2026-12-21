# Plugins de colaboração e integrações opcionais

O OrgMap reúne quatro plugins de colaboração — **Canais**, **Base de conhecimento**,
**Quadros** e **Deliberações** — além de duas integrações opcionais: **Fluxer** (motor externo
de conversa com SSO transparente) e **Lume** (assistente com modelo
configurável).

Cada plugin de colaboração é ativado ou desativado de forma independente pela
pessoa proprietária da organização em **Configurações → Plugins** (`/plugins`).
A desativação apenas esconde a ferramenta e corta o acesso às rotas; o conteúdo
salvo é preservado e pode ser reaberto ao reativar o plugin.

## Estrutura formal e objetivos

A organização pode ativar Organograma, Cargos e Objetivos na mesma página de plugins. Cada ferramenta tem seu próprio acesso e URLs. Consulte [organograma, cargos e objetivos](formal-plugins.md) para configurar o recorte formal, importar um lote e conhecer os tipos de meta.

## Plugins

| Plugin | Chave | Rota | Descrição |
| --- | --- | --- | --- |
| Canais | `chat` | `/channels` | Canais temáticos, subcanais, fóruns, conversas diretas e, quando configurado, a interface Fluxer. |
| Base de conhecimento | `pages` | `/knowledge` | Bibliotecas, coleções, páginas de registro, campos, rollups, automações e webhooks. |
| Quadros | `boards` | `/boards` | Quadros pessoais e oficinas em grupo com editor Freero, notas, conexões, frames e histórico. |
| Deliberações | `deliberation_settings.enabled` | `/deliberations` | Consultas, decisões e priorização com voto, prazo e resultado. |

### Deliberações

Membros ativos podem iniciar deliberações. A votação pode abranger a organização inteira
ou uma unidade da Estrutura com suas subunidades. A lista de votantes é definida
na abertura. As deliberações publicadas ficam disponíveis para os membros da
organização, e o resultado aparece após o encerramento.

O worker da Plataforma avisa sobre prazo próximo, consolida o resultado ao vencer
o prazo e notifica a pessoa responsável e os Owners. O resultado publicado e
os comentários ficam no detalhe da deliberação. Em Canais/Fluxer, uma mensagem
autorizada pode servir de origem. Use **Copiar link** no detalhe para compartilhar
a deliberação e seu resultado no canal.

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

### Canais e Fluxer (multi-organização em Docker/Coolify)

O plugin `chat` integra cada organização do OrgMap a um servidor dedicado no
Fluxer (**1 organização = 1 guild**), com **1 identidade Fluxer isolada por
membro `(organização, membro)`** e login 100% transparente via OIDC nativo do
OrgMap (`/orgmap-oidc` e `/api/v1/fluxer-oidc/*`, RS256 + PKCE S256).

No Coolify, ative o perfil `--profile fluxer` do `compose.coolify.yaml`:
- `fluxer` sobe com `FLUXER_INSTANCE_SETUP_CONFIGURED=true`,
  `FLUXER_SSO_ENFORCED=true` e `FLUXER_SSO_AUTO_PROVISION=true` (sem wizard de
  setup nem Altcha);
- `fluxer-bootstrap` provisiona automaticamente a conta de serviço e a Admin API
  Key via socket Unix privado `/run/fluxer/operator.sock`;
- `fluxer-edge` (`ghcr.io/targetteal/orgmap-fluxer-edge`) serve o cliente Maré
  com origens configuradas em runtime (`/orgmap-runtime.js`) e `frame-ancestors`
  restrito à origem pública do OrgMap.

Veja as variáveis completas em [docs/coolify.md](coolify.md). O fluxo legado de
desenvolvimento local com vínculo manual continua documentado em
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
