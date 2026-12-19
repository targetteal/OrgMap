# Canais no host local

Uma instalação atende uma organização vinculada a uma comunidade. O Fluxer é a única interface de Canais. Sem configuração, vínculo ou acesso confirmado, as conversas ficam indisponíveis. A configuração é privada e feita pelo operador. Exige contas SSO e canais previamente conferidos. Não provisiona usuários nem copia mensagens.

## 1. Vincular

Use um arquivo regular exclusivo do usuário, modo 0600, fora da árvore servida pelo Vite. Não edite o integration.json regenerado pelo dev:local. Estrutura do arquivo privado, com valores indicativos:

```json
{
  "localFluxer": {
    "org": "<UUID da organização>",
    "api": "http://localhost:18820",
    "guild": "<ID da comunidade>",
    "channels": { "<UUID da sala OrgMap>": "<ID do canal Fluxer>" },
    "recipients": [{
      "memberId": "<UUID do membro>",
      "accountId": "<UUID da conta>",
      "subject": "<ID do usuário Fluxer já vinculado por SSO>",
      "subjectToken": "<sessão individual dessa pessoa no Fluxer>"
    }]
  }
}
```

Confira a relação conta ↔ membro ↔ usuário no cadastro aprovado antes de usar. Não reutilize credenciais de administrador. Cada destinatário exige uma sessão individual. A leitura remota confirma o ID do usuário, a comunidade e os canais. O catálogo ainda exige membro ativo, vínculo de conta, acesso local e plugin habilitado. A identidade no navegador precisa coincidir com o vínculo. Se uma sessão expirar, substitua-a no arquivo privado durante uma janela de manutenção.

## 2. Configurar

Exemplo de coordenadas públicas e caminhos privados. Use as portas e o hostname da instalação escolhida. O shell e o cliente devem ter hostnames diferentes para separar cookies.

```sh
export VITE_FLUXER_SHELL=http://orgmap.localhost:5230
export VITE_FLUXER_URL=http://localhost:18820
export ORGMAP_FLUXER_ISSUER=https://orgmap.localhost:18444
export ORGMAP_FLUXER_ORG='<UUID da organização>'
export ORGMAP_FLUXER_CONFIG="$HOME/.orgmap-private/channels.json"
export ORGMAP_FLUXER_CA="$HOME/.orgmap-private/ca.crt"
export ORGMAP_FLUXER_TLS_DIR="$HOME/.orgmap-private/issuer"
export ORGMAP_FLUXER_CLIENT_ID=orgmap-local
export ORGMAP_FLUXER_API_PORT=3330
export ORGMAP_FLUXER_UPSTREAM="$HOME/fluxer-local/upstream"
export ORGMAP_FLUXER_UPSTREAM_PORT=18821
export ORGMAP_FLUXER_FORK=1
node --import tsx ops/fluxer/doctor.ts "$ORGMAP_FLUXER_ORG" --config-only
```

O emissor local usa server.crt, server.key e client-secret no diretório TLS. Chave e segredo privados exigem modo 0600. O segredo deve ter pelo menos 32 caracteres. O certificado precisa cobrir o hostname do emissor e ser confiável pela CA configurada. Use um motor isolado na porta de backend, com origem pública igual a VITE_FLUXER_URL, IdP e cliente correspondentes, escopos openid profile, PKCE S256 e retorno em /auth/sso/callback. O emissor escuta apenas em 127.0.0.1. Se o motor roda em contêiner, comprove a resolução e conectividade locais ao emissor sem expor a porta publicamente. Não reutilize o Compose ou as credenciais da Oficina.

## 3. Iniciar e verificar

Em checkout isolado do Fluxer no commit 73f52a332d410bdb102bb266075560c2af54d987, com dependências já instaladas, aplique o adaptador e compile as origens exatas. Repita o build caso as origens mudem.

```sh
node ops/fluxer/apply-local-fork.mjs
(cd "$ORGMAP_FLUXER_UPSTREAM/fluxer_app" && export FLUXER_OFFLINE=1 && node_modules/.bin/rspack build --mode production && node_modules/.bin/tsx scripts/build-sw.mjs)
```

Na partida planejada, inicie cada processo abaixo uma vez, com as mesmas variáveis e o motor local configurado.

```sh
node --import tsx ops/fluxer/serve-issuer.ts
node ops/fluxer/qa-proxy.mjs
npm run dev:local -- --hostname=orgmap.localhost --web-port=5230 --api-port=3330
```

Execute `node --import tsx ops/fluxer/doctor.ts "$ORGMAP_FLUXER_ORG"`. A saída usa índices na ordem dos destinatários e contagens, sem credenciais. CONFIG_VALID verifica o arquivo e as origens. REMOTE_BINDINGS_VALID exige proxy, política de iframe, descoberta TLS e leitura remota. PARTIAL indica canais negados omitidos. SUBJECT_MISMATCH exige revisar a identidade, DENIED exige revisar os acessos. Não amplie permissões para silenciar o diagnóstico. Verifique também a entrada normal em /channels, pois o diagnóstico não substitui a sessão e a RLS do OrgMap.

## 4. Testar a entrada e a troca de conta

1. Em um perfil limpo, entre no OrgMap e abra Canais. O quadro de autorização confirma que pertence à tela ativa de Canais e envia o formulário automaticamente. A sessão do OrgMap basta.
2. Saia pelo menu da conta e entre como outra pessoa vinculada no mesmo navegador. Se o cliente ainda estiver conectado à conta anterior, o OrgMap mantém as conversas ocultas. O cliente encerra a sessão anterior e solicita uma nova autorização uma vez. Se a conta continuar divergindo, use **Usar minha conta do OrgMap** para repetir. Confira o nome e as permissões da nova conta.
3. Confira também uma conta sem vínculo. O cliente não deve mostrar conversas nem oferecer um segundo login.

A API do OrgMap aceita apenas páginas e quadros em POST /rooms. Mensagens, edições, reações e conversas diretas são operações exclusivas do Fluxer. A leitura do acervo continua sujeita às permissões do OrgMap. O vínculo não migra as mensagens antigas.

## 5. Recuperar ou desativar

Use **Reiniciar entrada** se o SSO falhar. Entre pelo OrgMap. O proxy exige SSO ativo e retorno exato nesta instalação. Nenhum parâmetro de URL reativa o cliente anterior. Para acervos anteriores, consulte a [importação de histórico](history.md). Mensagens do Fluxer permanecem no motor. Não há sincronização reversa automática.

Para desativar na próxima partida, retire ORGMAP_FLUXER_CONFIG e as variáveis da integração do ambiente do supervisor. Preserve os arquivos privados, mapas, volumes e bancos. Remover o atalho não revoga a sessão no Fluxer. Para retirar acesso efetivo, revogue também o vínculo e a sessão no motor.

## Criação gerenciada de canais

A opção é configurada por instalação. A guarda para a imagem arm64 `2026.1213.174433` é aplicada por `apply-managed-channel-admission.mjs` a uma cópia do diretório `dist` da API. A aplicação exige a revisão exata da imagem e confere o SHA-256 do artefato antes de inserir a chamada. O servidor derivado exige a configuração privada `/etc/orgmap-fluxer-channel-admission.json` com `guild`, `endpoint` e `token`.

A consulta ocorre antes da escrita do canal, com o ID recém-gerado, o usuário autenticado, o pai e as permissões efetivas calculadas pelo Fluxer. Para a comunidade configurada, só HTTP 204 admite a criação. Resposta divergente, redirecionamento, timeout e erro de rede recusam o pedido. Na comunidade gerida, a aprovação OrgMap substitui a necessidade de cargos de gestão somente para a criação do canal de texto com audiência nominal. O Fluxer ainda exige um membro humano ativo na comunidade e conserva as restrições de capacidade e categoria. A guarda admite somente negar a leitura geral e conceder leitura às pessoas confirmadas. Outras permissões ou formatos de criação são recusados pelo fluxo gerido. A mesma API aplica as verificações de permissão nativas às comunidades não geridas. A configuração privada fica montada somente para leitura e o token nunca é enviado ao cliente Fluxer.

O receptor `fluxerChannelAdmission` no OrgMap autentica a instalação por token, resolve o membro a partir do vínculo do servidor e consulta a política atual. O cliente da criação deve enviar `X-Audit-Log-Reason: orgmap-create:<UUID>` com o identificador da intenção aprovada. O receptor compara nome, tipo, categoria e audiência efetiva. O ID Fluxer é reservado no PostgreSQL antes de devolver 204. Uma segunda tentativa com a mesma operação recebe recusa e preserva o ID para reconciliação.

O receptor opcional de recibo recebe apenas a operação e o sujeito, ambos verificados contra o registro da instalação. Ele lê o canal pelo ID reservado com uma credencial de leitura da instalação e exige a mesma comunidade, categoria, nome, tipo e audiência. Enquanto a API Fluxer não localiza o ID, a operação fica pendente. A verificação grava a primeira confirmação no PostgreSQL e preserva o horário em novas consultas. O recibo confirma a observação do canal e não concede acesso.

A publicação experimental de vínculos exige que o canal verificado negue leitura geral e que cada concessão direta corresponda a um membro ativo mapeado. O UUID publicado identifica o canal no OrgMap. O catálogo de vínculos cruza RLS com uma leitura no Fluxer feita com a identidade atual do membro. O catálogo do OrgMap preserva os identificadores históricos. A opção de código `managedLinks` do adaptador local agrega os vínculos autorizados ao mesmo catálogo consumido pela navegação de Canais.

Com a opção de criação gerida, `GET /collaboration/fluxer-channel-creation` retorna os escopos da pessoa e os leitores ativos vinculados. A sessão normal confirma nome, círculo e leitores com `POST /collaboration/fluxer-channel-intents`. O servidor guarda a intenção por cinco minutos e devolve o corpo nativo a submeter. A guarda verifica novamente categoria, ocupação e a validade dos leitores antes de reservar o canal. A confirmação usa idempotência e não inclui a pessoa autora automaticamente. A API atual cobre canais de texto e audiência nominal.

A migração aditiva de prefixo 999 cria as tabelas de operações e vínculos e inclui sua limpeza no cursor de salas do Work. A atestação usa o mesmo prefixo para acompanhar a migração na seleção e segue a revisão 998. Execute a migração pelo fluxo normal da instalação antes de ativar a guarda.

Para ativar, configure o bloco privado `localFluxer.managedCreation` com `serviceToken` de 64 dígitos hexadecimais, `receiptReaderMemberId` de um destinatário vinculado e `circleCategories` com IDs dos círculos associados às categorias Fluxer. Use no servidor Fluxer derivado o mesmo token e o receptor interno dessa instalação OrgMap. A composição HTTP normal registra a guarda e as rotas de intenção e recuperação quando o adaptador fornece o módulo. Se a opção estiver ausente, o modo anterior continua disponível. Se qualquer dependência da criação gerenciada estiver indisponível, o fluxo recusa a escrita.

O compositor confirma os leitores no Maré e encaminha a operação aprovada apenas à janela Fluxer vinculada. A sessão do OrgMap recupera o recibo sem credencial de serviço no navegador. A configuração atual da Oficina permanece em uso.

## Anexos privados e voz

Para validar anexos protegidos na instalação integrada local, configure `FLUXER_MEDIA_PROXY_ATTACHMENT_SIGNATURE_MODE=enforce` e um segredo próprio da instalação em `FLUXER_MEDIA_PROXY_ATTACHMENT_URL_SECRETS_BASE64`, com pelo menos 32 bytes antes da codificação. Guarde o segredo no arquivo privado de ambiente. Defina `ORGMAP_FLUXER_PROTECTED_ATTACHMENTS=1` na ponte OrgMap e exponha ao navegador somente a origem da ponte. A renovação consulta o acesso nativo ao histórico de cada canal com a credencial da pessoa. Um link assinado emitido para um leitor é válido pelo prazo definido pelo Fluxer, portanto deve continuar fora de logs e URLs compartilhadas em outros domínios.

`VITE_FLUXER_VOICE=1` habilita apenas a delegação de microfone para a origem configurada do iframe. A permissão do navegador continua necessária. Requer um LiveKit configurado e conectividade UDP ou TCP para a mídia. A ponte local aceita apenas o WebSocket de sinalização na rota esperada. A ativação é explícita por instalação.

## 6. Produção em Docker/Coolify

Os caminhos `.orgmap/...` citados acima são apenas rascunho local de QA, ignorado pelo Git. Em contêiner, use o volume persistente `/var/lib/orgmap`:

- O vínculo privado fica em `/var/lib/orgmap/fluxer.json` (modo `0600`, dono `node`) e pode ser apontado por `ORGMAP_FLUXER_ACTIVE_CONFIG`; se a variável estiver vazia e o arquivo existir, o runtime o utiliza.
- O diretório TLS do emissor fica em `/var/lib/orgmap/fluxer-issuer/` com `server.key`, `server.crt` e `client-secret`, todos `0600`.
- `ORGMAP_FLUXER_ISSUER_HOST=0.0.0.0` libera a escuta na rede interna; o padrão continua `127.0.0.1`. `ORGMAP_FLUXER_ISSUER_PORT` define a porta quando a URL pública HTTPS não traz porta (padrão do perfil Coolify: `8443`).
- O emissor aceita `ORGMAP_FLUXER_ISSUER` e o callback `VITE_FLUXER_URL + /auth/sso/callback` com HTTPS público. Para falar com a API OrgMap pela rede Docker (por exemplo `ORGMAP_FLUXER_API_ORIGIN=http://app:3001`), defina `ORGMAP_FLUXER_ALLOW_INTERNAL_API=1`; sem o opt-in, apenas `http://127.0.0.1:<porta>` ou HTTPS são aceitos.
- Para compilar o fork apontando para a shell pública, defina `ORGMAP_FLUXER_SHELL_ORIGIN`, `VITE_FLUXER_URL` e `ORGMAP_FLUXER_ISSUER` em HTTPS; sem elas, valem as coordenadas locais de QA.
- No Coolify, ative o perfil `fluxer` do `compose.coolify.yaml` (serviços `fluxer-issuer` e `fluxer`); veja [docs/coolify.md](../../docs/coolify.md#perfil-fluxer-opcional).
