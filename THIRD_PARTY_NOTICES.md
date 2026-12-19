# Avisos de terceiros

O OrgMap é distribuído sob a [licença MIT](LICENSE). Este documento reúne os
componentes de terceiros incorporados ou distribuídos junto com o projeto e as
licenças aplicáveis. Os arquivos de licença originais permanecem em seus
diretórios de origem.

## Fontes incorporadas

| Fonte | Origem | Licença | Arquivo |
| --- | --- | --- | --- |
| Manrope | The Manrope Project Authors | SIL Open Font License 1.1 | [`web/public/fonts/manrope-OFL.txt`](web/public/fonts/manrope-OFL.txt) |
| DM Sans | Colophon Foundry / Google Fonts | SIL Open Font License 1.1 | [`web/public/fonts/dm-sans-OFL.txt`](web/public/fonts/dm-sans-OFL.txt) |
| DM Mono | Colophon Foundry / Google Fonts | SIL Open Font License 1.1 | [`web/public/fonts/dm-mono-OFL.txt`](web/public/fonts/dm-mono-OFL.txt) |

## Quadros: editor Freero

Os Quadros usam um pacote pré-compilado do editor
[Freero](https://github.com/antonber/freero), fixado na revisão
`e4d5cbefd537ca99f9add973b7bf2bc4263d7d84` e distribuído em
[`web/src/features/collaboration/BoardFreero/native.bundle.bin`](web/src/features/collaboration/BoardFreero/native.bundle.bin),
acompanhado de
[`native.manifest.json`](web/src/features/collaboration/BoardFreero/native.manifest.json).

- **Freero** é licenciado sob MIT. O pacote embute o texto da licença do Freero,
  os avisos de terceiros do Freero e a licença OFL da Manrope dentro de
  `<template id="third-party-notices">`.
- O manifesto lista as 63 dependências empacotadas. A maioria é MIT, com os
  seguintes avisos relevantes:
  - `@blocknote/ariakit`, `@blocknote/core` e `@blocknote/react` — MPL-2.0;
  - `dompurify` — MPL-2.0 OU Apache-2.0;
  - `highlight.js` — BSD-3-Clause;
  - os demais pacotes estão listados com versão, licença e URL de origem em
    `native.manifest.json`.
- Reconstrução do pacote (fora do build Docker):
  1. Faça um checkout limpo de `github.com/antonber/freero` na revisão
     `e4d5cbefd537ca99f9add973b7bf2bc4263d7d84` e instale as dependências do
     workspace web (`npm ci --workspace @freero/web --include-workspace-root --ignore-scripts --no-audit --no-fund`).
  2. Com `esbuild` disponível no ambiente, rode
     `node web/src/features/collaboration/BoardFreero/build.mjs <caminho-do-checkout>`.
  3. O script gera `native.bundle.bin` e `native.manifest.json` com hash e
     lista de dependências.

## Canais: Fluxer (opcional)

O OrgMap pode se integrar a uma instalação externa do
[Fluxer](https://github.com/fluxerapp/fluxer), distribuído sob
AGPL-3.0-or-later. A imagem `ghcr.io/fluxerapp/fluxer:2026.1213.174433` é
opcional, declarada apenas no perfil `fluxer` do `compose.coolify.yaml` e não é
redistribuída pelo OrgMap: o operador que ativar o perfil baixa a imagem
diretamente da origem. A arte visual do Fluxer (logotipo, ícones e avatares)
é licenciada sob CC BY-SA 4.0, e materiais de terceiros mantêm seus termos em
`fluxer_static/THIRD_PARTY_LICENSES.md` no repositório do Fluxer.

Os arquivos em `ops/fluxer/` que aplicam patches em um checkout do Fluxer
(`apply-local-fork.mjs`, `apply-managed-channel-admission.mjs`,
`managed-channel-admission.mjs` e os módulos auxiliares) são derivados do
Fluxer e permanecem sob AGPL-3.0-or-later quando aplicados ao código do Fluxer.
O emissor OIDC (`issuer.ts`, `serve-issuer.ts`) e as ferramentas locais de QA
são código do OrgMap.

## Lume (opcional)

O módulo Lume é opcional e fica desabilitado por padrão quando
`ORGMAP_LUME_API_KEY` não está definido. Quando habilitado, usa os seguintes
pacotes:

| Pacote | Licença |
| --- | --- |
| `@mastra/core` | Apache-2.0 |
| `@ai-sdk/openai-compatible` | Apache-2.0 |
| `zod` | MIT |

Esses pacotes trazem suas próprias dependências transitivas, cujas licenças
acompanham cada pacote instalado em `node_modules`.

## Demais dependências npm

As bibliotecas de runtime e desenvolvimento declaradas em `package.json`,
`web/package.json` e `packages/*/package.json` mantêm suas licenças originais
(principalmente MIT, ISC e Apache-2.0). O arquivo `package-lock.json` fixa as
versões auditáveis.
