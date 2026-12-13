# Publicação e uso do MCP em produção

## Ambiente

- Projeto: `sacramentalmeeting` (`172425824852`).
- Região: `southamerica-east1`, a mesma do Firestore.
- Serviço: `ata-mcp`, com zero instâncias mínimas, máximo de uma, 1 CPU, 512 MiB, concorrência 20.
- Endpoint configurado: `https://ata-mcp-172425824852.southamerica-east1.run.app/mcp`.
- Primeiro modo de autenticação: PAT, conforme escolhido após comparar com o Construlove.
- Execução: `ata-mcp-runtime@sacramentalmeeting.iam.gserviceaccount.com`.
- Build: `ata-mcp-build@sacramentalmeeting.iam.gserviceaccount.com`.
- Imagens: `southamerica-east1-docker.pkg.dev/sacramentalmeeting/ata-mcp/server`.
- Segredos separados: `ata-mcp-preview-secret` e `ata-mcp-pat-pepper`, versão 1, com replicação em São Paulo.

O runtime tem `roles/datastore.user` e `roles/firebaseauth.viewer`, explicitamente autorizados. O primeiro permite acesso ao banco inteiro: o isolamento por unidade é validado pelo código, inclusive em cada transação. Não há Owner/Editor na conta de execução. O builder tem escrita no repositório de imagens, leitura apenas no bucket de fontes e gravação de logs. O runtime só acessa os dois segredos individualmente. Nenhuma chave JSON de service account foi criada.

O bucket privado `sacramentalmeeting-mcp-build-source` tem expiração de objetos após sete dias. `.gcloudignore` permite só os arquivos necessários ao backend; planilhas, credenciais e demais arquivos locais não são enviados. `mcpReceipts.expiresAt` e `mcpApiKeys.expiresAt` possuem TTL. Cloud Run/Build, Artifact Registry, Secret Manager e Firestore podem gerar cobranças; máximo de instâncias não é um teto financeiro.

## Repetir o deploy pela CLI

Executar no WSL, a partir da raiz do repositório, com Node 24.12+ e sessão gcloud autorizada:

```bash
npm ci
export MCP_AUTH_MODE=pat
bash scripts/mcp-deploy.sh
```

O script verifica o código, constrói a imagem no Cloud Build, resolve o digest imutável, publica no Cloud Run e executa os testes públicos de produção. Para publicar uma imagem já construída:

```bash
export MCP_AUTH_MODE=pat
export MCP_SKIP_BUILD=1
export MCP_IMAGE_TAG=TAG_JA_CONSTRUIDA
bash scripts/mcp-deploy.sh
```

`scripts/mcp-provision.sh` prepara/valida versões dos segredos, permissões por segredo, TTLs e configuração do bucket já existente. Não vincula faturamento, não cria as contas e não atribui permissões globais silenciosamente. O projeto, bucket, contas e permissões foram provisionados separadamente após autorização explícita.

O serviço permite invocação pública no IAM para que clientes externos enviem PAT; o aplicativo autentica todas as ferramentas. São públicos somente saúde e informação do modo de autenticação. O uso de `--allow-unauthenticated` no Cloud Run não libera os dados da aplicação.

## Configurar um cliente local no Windows com WSL

1. Confirmar acesso ao aplicativo com o usuário que usará a IA.
2. Emitir uma chave individual com `scripts/mcp-keys.mjs`, conforme `MCP.md`. Não compartilhar a mesma chave entre pessoas; preferir uma chave por cliente.
3. Configurar o cliente para executar a ponte local. Exemplo para Claude Desktop, em `mcpServers`:

```json
{
  "mcpServers": {
    "ata-sacramental": {
      "command": "wsl.exe",
      "args": [
        "-d", "Ubuntu", "--cd", "/home/yopan/projects/atasacramental", "--",
        "env", "ATA_MCP_CREDENTIALS=/home/yopan/projects/atasacramental/.mcp-credentials/claude.json",
        "node", "/home/yopan/projects/atasacramental/server/mcp/bridge.mjs"
      ]
    }
  }
}
```

4. Ajustar o arquivo de credenciais conforme o cliente e garantir que `node` esteja disponível no WSL usado por ele. Se necessário, substituir `node` pelo caminho absoluto do Node instalado.
5. Reiniciar o cliente e verificar `ata_capabilities`, `ata_read`, `ata_preview_change`, `ata_apply_change`.
6. Solicitar uma leitura da unidade. Para escrita, revisar toda a prévia e confirmar a chamada de aplicação na interface do cliente. Manter aprovação humana de ferramentas de escrita habilitada.

Clientes com MCP remoto e header configurável podem usar a URL HTTPS e o PAT diretamente no header `Authorization`, guardado no cofre de credenciais desse cliente. Clientes sem essas opções precisam da ponte ou de integração específica. Não selecionar “sem autenticação” para tentar contornar o PAT. A conexão nativa autenticada do ChatGPT web continua pendente de OAuth; isso não bloqueia Claude Desktop/Codex/clientes compatíveis com PAT.

## Rotação e revogação

```bash
node scripts/mcp-keys.mjs --action list --email EMAIL_DO_USUARIO
node scripts/mcp-keys.mjs --action revoke --email EMAIL_DO_USUARIO --key-id ID_DA_CHAVE
node scripts/mcp-keys.mjs --action issue --email EMAIL_DO_USUARIO --label Claude --output .mcp-credentials/claude-rotacionada.json
```

Atualizar o caminho no cliente e remover com segurança a credencial antiga. Se o pepper for comprometido, revogar todas as chaves, criar nova versão do segredo, publicar o runtime apontando para essa versão e emitir novas chaves. Se apenas uma chave vazar, revogar só essa chave; não é necessário trocar o pepper.

## Homologação e rollback

- `npm run verify`: guard, lint, testes e builds web/MCP.
- `MCP_AUTH_MODE=pat node scripts/harness/mcp-live-smoke.mjs URL_MCP`: saúde, modo PAT e recusa de acesso anônimo, token inválido, origem inválida e credenciais em URL.
- `node scripts/harness/mcp-authenticated-smoke.mjs ARQUIVO_PRIVADO --write-test`: usar somente uma chave temporária de administrador com escopo delete; cria uma família sintética inativa, verifica leitura e isolamento e remove a família no mesmo teste. Não altera membros/atas reais.
- Revogar a chave temporária e executar o mesmo script com `--expect-revoked`.
- Para rollback, listar revisões com `gcloud run revisions list --service=ata-mcp --region=southamerica-east1 --project=sacramentalmeeting` e direcionar o tráfego a uma revisão saudável com `gcloud run services update-traffic ata-mcp --to-revisions=REVISAO=100 ...`. Não restaurar uma revisão com pepper/credenciais comprometidos.

## OAuth opcional no futuro

O modo `hybrid` permite adicionar OAuth sem interromper chaves PAT. Configure issuer/JWKS, registro dos clientes, PKCE e audience igual à URL MCP. Depois use `MCP_AUTH_MODE=hybrid` e as variáveis `MCP_OAUTH_ISSUER`/`MCP_OAUTH_JWKS_URL` no script de deploy. A verificação prévia consulta metadados e chaves públicas antes da publicação. Nenhuma conta Auth0 é necessária no modo PAT.
