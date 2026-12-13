# MCP do Ata Sacramental

O servidor em `server/mcp/` expõe os dados do aplicativo via **MCP Streamable HTTP**. É um processo separado do SPA: publicar somente Firebase Hosting não publica o MCP. Não há alteração nas permissões públicas do site.

## Produção com PAT (modelo Construlove)

O primeiro deploy usa `MCP_AUTH_MODE=pat`, sem exigir Auth0 ou outro provedor externo. A URL configurada é `https://ata-mcp-172425824852.southamerica-east1.run.app/mcp`. Ver a [comparação com Construlove](MCP-CONSTRULOVE-COMPARISON.md) e o [roteiro de produção](MCP-PRODUCTION.md).

Cada chave tem 32 bytes aleatórios, escopos explícitos, validade máxima de 90 dias e vínculo ao usuário/unidade. O banco guarda somente HMAC-SHA256 com pepper separado no Secret Manager. São permitidas até três chaves ativas por usuário. Revogação, expiração, conta desabilitada e divergência de perfil/allowlist impedem novas chamadas. Até um superadmin com PAT fica restrito à unidade em que a chave foi emitida. Não há gravação de `lastUsedAt` em leituras.

Em modo PAT, os metadados OAuth retornam `404 oauth_not_supported`; o servidor não anuncia um provedor inexistente. `MCP_AUTH_MODE=oauth` mantém o fluxo OAuth descrito adiante; `hybrid` aceita ambos, com todas as configurações requeridas para cada um. O padrão do carregador de configuração permanece `oauth` por compatibilidade; o script de deploy escolhe `pat` explicitamente.

Os usuários criam, listam e revogam suas próprias chaves em **menu → Conectar IA (MCP)** (`/conectar-ia`). A tela usa a sessão Firebase e nunca envia UID, papel ou unidade escolhidos pelo cliente para conceder acesso. Emissão e revogação exigem e-mail verificado e login recente de até cinco minutos. Reautenticação Google usa popup; e-mail/senha usa confirmação de senha. Somente o HMAC é persistido; a chave completa aparece uma única vez e não vai para localStorage/sessionStorage.

A tela oferece extensão Claude Desktop (`/mcp/ata-sacramental.mcpb`), cliente local independente (`/mcp/ata-sacramental-client.mjs`) e instruções por cliente. Os artefatos são reconstruídos em `npm run build`, não contêm credenciais e não exigem acesso ao repositório. A extensão marca o campo de chave como sensível e se conecta somente ao endpoint fixo do Ata Sacramental.

A API de autosserviço (`GET/POST/DELETE /api/mcp/keys`) aceita **somente ID tokens Firebase**, com revogação verificada. Não aceita PAT nem token OAuth. Origem de navegador permitida somente dos domínios oficiais Firebase do projeto. As permissões disponíveis são calculadas pelo servidor; o usuário nunca concede a si mesmo um papel ou acesso a outra unidade. A API de gestão não é exposta nas ferramentas da IA. Listagens retornam somente metadados, sem token/HMAC ou índice interno de chaves.

A CLI continua disponível para operações administrativas, fora das ferramentas da IA:

```bash
# A sessão gcloud do administrador é usada em memória; nenhuma service-account key é criada.
node scripts/mcp-keys.mjs --action check --email EMAIL_DO_USUARIO
node scripts/mcp-keys.mjs --action issue --email EMAIL_DO_USUARIO --label Claude --output .mcp-credentials/claude.json
node scripts/mcp-keys.mjs --action list --email EMAIL_DO_USUARIO
node scripts/mcp-keys.mjs --action revoke --email EMAIL_DO_USUARIO --key-id ID_DA_CHAVE
```

Emissão padrão da CLI: `ata:read,ata:write`; na interface, consulta é o padrão. Para uma chave administrativa que precise excluir registros, pode-se informar `--scopes=ata:read,ata:write,ata:delete`; o servidor permite esse escopo somente a admin/superadmin e continua aplicando papel e integridade referencial. Música recebe somente leitura; contadores mantêm o escopo de frequência. O arquivo da CLI é criado com modo `0600` em diretório `0700`, sem sobrescrever arquivos existentes, e seu conteúdo não aparece nos logs. `.mcp-credentials/` é ignorado pelo Git; uploads Cloud Build e Docker usam allowlists. Não colar a chave em conversas com a IA ou em URLs.

Para clientes locais, a ponte `server/mcp/bridge.mjs` lê `ATA_MCP_CREDENTIALS` apontando para esse JSON e expõe as quatro ferramentas via stdio, enviando a chave apenas como header HTTPS e recusando redirecionamentos. O JSON de configuração do cliente contém somente o caminho do arquivo, nunca o valor da chave. O modo PAT não substitui o requisito OAuth da conexão nativa autenticada no ChatGPT web.

## Operações disponíveis

| Recurso | Operações |
| --- | --- |
| `atas` | Consultar, criar rascunho, editar todos os campos do formulário, finalizar atomicamente com histórico, excluir com histórico (superadmin) |
| `members`, `households` | Consultar, criar, editar, ativar/desativar, associar membro à família, mesclar famílias atomicamente (até 200 membros), excluir |
| `discourseInvites` | Consultar, criar, editar/status, excluir (superadmin); sincroniza posições nos rascunhos na mesma transação |
| `attendance` | Consultar, criar, editar contagem simples e detalhada, excluir (superadmin) |
| `leaders`, `unit` | Consultar e editar configuração; líderes podem ser criados/excluídos por admin da unidade |
| `memory`, `calendar`, `discourseTopics`, `recognitions`, `visitors` | Consultar, criar/editar e excluir configurações |
| `speakerLog` | Consultar, criar registro histórico, excluir (superadmin); registros oficiais são mantidos ao editar/finalizar atas |

Os IDs são definidos pelo cliente para permitir repetição segura de criações. Para configurações, use `id` igual ao recurso (ex.: `memory`). Para `unit`, use o próprio `unitId`. Para frequência, use `YYYY-MM-DD`. Campos de data/hora, autoria, status da ata e propriedade de posições são controlados pelo servidor, nunca enviados pela IA.

`ata_capabilities` informa ações permitidas e o JSON Schema dos campos editáveis de cada recurso para o usuário atual. `ata_read` consulta um registro ou página (25 registros por padrão, máximo 100). `nextCursor` é baseado na página bruta, antes do filtro de idade: continue mesmo se a página filtrada vier vazia. Membros usam `11+`, com idade desconhecida elegível; diretório completo usa `ageGroup: "all", includeInactive: true`. Consultar um membro por ID também permite editar um cadastro inativo. Não há exportação irrestrita em uma chamada.

`ata_preview_change` recebe `unitId`, `resource`, `id`, `action` (`create`, `update`, `delete`, `finalize`) e `data` com os campos a alterar. Retorna todos os efeitos, inclusive sincronização de convites/histórico, e `confirmationToken`, válido por cinco minutos. A prévia não grava. `ata_apply_change` recebe esse comprovante e `approval: "APROVAR"`; revalida permissões/versões e aplica os efeitos e a auditoria atomicamente. `STALE_PREVIEW` exige nova prévia e nova revisão do usuário. Repetir o mesmo comprovante não repete a gravação.

Exemplo de prévia:

```json
{
  "unitId": "SUA_UNIDADE",
  "resource": "atas",
  "id": "reuniao-2026-12-13",
  "action": "create",
  "data": { "data": "2026-12-13", "oracao1": "Nome confirmado" }
}
```

Gestão de usuários, papéis, allowlist, vínculos OAuth, regras de segurança, código-fonte e deploy não são ferramentas da IA. Essas ações administrativas permanecem fora do MCP. Não há shell, acesso arbitrário a caminhos do Firestore, URLs fornecidas pelo modelo ou execução de código.

## Autenticação e permissões

Nos modos `oauth` e `hybrid`, o MCP é um **OAuth Resource Server**, não implementa um servidor de login próprio. Configure um provedor OAuth 2.1 externo com Authorization Code + PKCE S256, consentimento, redirect URIs exatas e renovação/revogação de tokens. O provedor precisa oferecer metadados OAuth/OIDC, JWKS e um mecanismo de registro de clientes compatível com cada IA (registro prévio, CIMD ou registro dinâmico, conforme o cliente).

Registre uma API com identificador exato `https://SEU_DOMINIO/mcp`, incluindo o caminho. Os access tokens JWT devem ter `iss` exato, `aud` contendo esse identificador, `sub` estável, `iat`, `exp` e `scope` separado por espaços. Duração máxima de uma hora. Algoritmos aceitos: RS256 ou ES256. Escopos: `ata:read`, `ata:write`, `ata:delete`; leitura é sempre obrigatória. Nunca configure um ID token ou token genérico do Firebase como credencial do MCP. Tokens OAuth não são encaminhados ao Firestore.

Cada `iss` + `sub` precisa estar vinculado explicitamente a um Firebase UID existente, com e-mail verificado, conta habilitada e perfil/allowlist concordantes. Nenhum vínculo automático por e-mail ou por argumento da IA. Um administrador confiável executa:

```bash
export GOOGLE_CLOUD_PROJECT="SEU_PROJETO"
# ADC de um administrador autorizado; não enviar credenciais à IA.
node scripts/mcp-link-identity.mjs --issuer https://SEU_PROVEDOR/ --subject SUJEITO_OAUTH --uid UID_FIREBASE
# Revogação imediata nas próximas chamadas:
node scripts/mcp-link-identity.mjs --issuer https://SEU_PROVEDOR/ --subject SUJEITO_OAUTH --disable
```

Vínculos ficam em `mcpIdentities/{sha256(JSON.stringify([issuer, subject]))}`. O runtime consulta vínculo, conta, perfil e allowlist a cada chamada. `music` só lê; `counter` só opera frequência; `user` edita dados operacionais; `admin` também configura unidade/líderes; `superadmin` pode operar outras unidades e fazer exclusões restritas. Todos precisam dos escopos correspondentes. Não existe exceção de superadmin por e-mail no MCP.

**O Admin SDK ignora `firestore.rules`.** Por isso `policy.js` autoriza toda operação e o serviço relê o perfil na transação de escrita. A política é deliberadamente mais restritiva que regras legadas em alguns casos. Ao mudar papéis/permissões no produto, atualize também esta política e seus testes. As novas coleções `mcpIdentities`, `mcpAudit` e `mcpReceipts` não possuem regras de cliente e permanecem negadas pelo padrão do Firestore.

## Configuração e execução

Use Node **24.12 ou superior** e instale as dependências com o lockfile:

```bash
npm ci
npm run mcp:build
export GOOGLE_CLOUD_PROJECT="SEU_PROJETO"
export MCP_RESOURCE_URL="https://SEU_DOMINIO/mcp"
export MCP_OAUTH_ISSUER="https://SEU_PROVEDOR/"
export MCP_OAUTH_JWKS_URL="https://SEU_PROVEDOR/.well-known/jwks.json"
# Gerar um segredo aleatório com pelo menos 32 bytes e injetá-lo via Secret Manager:
# MCP_PREVIEW_SECRET=<segredo de alta entropia, nunca versionado>
npm run mcp:start
```

O processo recusa configurações incompletas, URLs de produção sem HTTPS, chaves curtas e variáveis de emulador. Escuta `127.0.0.1:8080` por padrão. Em contêiner, configure `MCP_BIND_HOST=0.0.0.0`. `PORT` é configurável. `MCP_ALLOWED_ORIGINS` aceita origens HTTPS exatas separadas por vírgula, sem barra final; por padrão nenhuma origem de navegador é permitida. Clientes servidor-a-servidor sem `Origin` funcionam. Só adicione origens exigidas pelos clientes efetivamente usados.

O runtime usa Application Default Credentials. Em Cloud Run, associe uma service account exclusiva com `roles/datastore.user` e permissão de leitura de usuários do Firebase Auth (por exemplo, `roles/firebaseauth.viewer`), sem Owner/Editor, Hosting Admin ou permissões de alteração do Auth. A conta administrativa usada para vincular identidades deve ser separada da conta de execução. O acesso administrativo do Firestore não é isolado por unidade via IAM; para uma fronteira mais forte use projetos/bancos separados. Não distribuir arquivos de service account a clientes de IA.

As dependências do backend ficam no workspace `@atasacramental/mcp`. A imagem final instala somente esse workspace. Auditoria específica: `npm audit --workspace=@atasacramental/mcp --omit=dev`. Dependências antigas do frontend permanecem com alertas que exigem migrações de versão principal; não são instaladas na imagem de execução do MCP.

Construa a imagem a partir da raiz:

```bash
docker build -f server/mcp/Dockerfile -t ata-mcp .
```

Publique em um serviço HTTPS separado (ex.: Cloud Run), com as variáveis acima e segredo no Secret Manager. O proxy de entrada deve preservar o Host público configurado, terminar TLS e impedir acesso HTTP público sem redirecionamento. Não habilite `trust proxy` indiscriminadamente. Há limite local de 60 requisições/minuto por IP; configure também limite global no gateway e limite de instâncias/custos para instalações com várias réplicas. O serviço é stateless; não exige afinidade de sessão.

Configurar TTL em `mcpReceipts.expiresAt` limita o armazenamento de recibos. O TTL é assíncrono; comprovantes expiram independentemente da limpeza. Defina retenção e IAM para `mcpAudit` conforme a política da organização. Auditoria registra UID, unidade, operação, ID e hash, sem conteúdo dos membros; esses identificadores ainda são dados restritos. Logs do proxy não devem registrar Authorization, corpos nem comprovantes. Rotacionar `MCP_PREVIEW_SECRET` invalida prévias pendentes; compartilhar o mesmo segredo entre réplicas.

## Conectar as IAs

Após publicar e configurar o OAuth, adicione a URL `https://SEU_DOMINIO/mcp` como servidor MCP remoto e escolha OAuth no cliente. Use escopo de leitura inicialmente e habilite escrita/exclusão apenas para quem precisar. Exija aprovação de chamadas `ata_apply_change` no cliente.

- ChatGPT: adicionar servidor MCP personalizado no fluxo de plugins/conectores disponível na conta; instruções oficiais em [conectar MCP personalizado](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).
- Claude e outros clientes: usar o fluxo de servidor remoto/Streamable HTTP e OAuth oferecido pelo produto. Os detalhes e a disponibilidade variam por plano, versão e administrador.
- Muse, Grok Bot ou outro produto sem suporte a MCP remoto autenticado não podem usar este servidor diretamente. É necessário um cliente/ponte compatível que preserve autenticação individual e aprovação; não substituir OAuth por chave administrativa compartilhada.

O campo `approval` e a instrução ao modelo **não comprovam aprovação humana**. A IA pode preenchê-los. A interface do cliente deve exigir a confirmação humana da chamada; para garantir aprovação independente do cliente, será necessário um fluxo de aprovação no aplicativo autenticado. O servidor protege a integridade da prévia, suas versões, autoria, prazo e repetição, mas não atesta quem clicou no cliente. Comprovantes assinados contêm os dados da edição, sem criptografá-los: trate a conversa e os comprovantes como dados pessoais restritos.

## Validação e limites

`npm run verify` inclui guard, lint, todos os testes, build web e build MCP. Os testes do MCP usam JWTs assinados de verdade, cliente oficial do protocolo contra HTTP local e um double transacional de Firestore que rejeita leituras após escritas. Não substituem um teste com Firestore e OAuth reais em homologação. Validar login, recusa/revogação, tentativa entre unidades e uma alteração reversível antes de liberar produção.

Depois do build, `node scripts/harness/mcp-package-smoke.mjs` instala o pacote de produção em diretório temporário, audita as dependências isoladas e inicia o processo real para validar saúde, descoberta OAuth e recusa de acesso anônimo, sem operações no banco. Requer rede para o registro npm. Não substitui o build da imagem Docker.

Frequência detalhada permite até 200 membros por alteração para limitar leituras/transação. Históricos oficiais usam até 100 linhas. Mesclagem usa `action: "merge", resource: "households", id: "ORIGEM", data: { "targetId": "DESTINO" }`, movendo os membros e desativando a origem na mesma transação, preservando os IDs dos membros. O MCP recebe dados estruturados, sem upload/leitura direta de planilhas; a IA pode preparar cadastros individualmente a partir de arquivos que o usuário fornecer ao cliente. Não há incremento automático de frequência das famílias nesta versão. Exclusão da unidade inteira é bloqueada. Membros/famílias com referências não podem ser excluídos (`HAS_REFERENCES`); prefira desativação para preservar o histórico. Em caso de atas duplicadas para uma data, sincronização de convites exige resolução explícita em vez de escolher silenciosamente uma.

Referências: [autorização MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization), [segurança do transporte](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), [SDK oficial](https://ts.sdk.modelcontextprotocol.io/server).
