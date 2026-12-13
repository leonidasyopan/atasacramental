# Comparação do MCP: Ata Sacramental e Construlove

Repositório consultado: [leonidasyopan/diretorio-acervo-construcao](https://github.com/leonidasyopan/diretorio-acervo-construcao), branch `main`, em 12/12/2026.

| Aspecto | Construlove | Implementação inicial do Ata |
| --- | --- | --- |
| Transporte remoto | HTTPS, JSON-RPC, Firebase Function `partnerMcp`, rewrite `/api/mcp` | SDK MCP oficial, Streamable HTTP, `/mcp`, processo independente |
| Identificação | PAT individual enviado em `Authorization: Bearer` | Access token OAuth JWT vinculado explicitamente ao Firebase UID |
| Credencial armazenada | HMAC-SHA256 com pepper no Secret Manager; chave de 32 bytes aleatórios | Chaves públicas JWKS do provedor; vínculo issuer/subject -> UID |
| Ciclo de vida | Chaves expiram em 90 dias, limite de três ativas por usuário, revogação | Token OAuth com idade máxima de uma hora, vínculo desativável, conta/allowlist revalidadas |
| Cliente local | Extensão `.mcpb` no Claude Desktop, ponte stdio -> HTTPS | Conexão remota OAuth; ponte local ainda não incluída inicialmente |
| Autoridade | Elegibilidade e propriedade verificadas no servidor | Papel, escopos, unidade e allowlist verificados no servidor |
| Escrita | Preview/commit e operações explicitamente permitidas | Prévia assinada, versão dos documentos, transação, recibo e auditoria |
| Descoberta OAuth | Retorna `404 oauth_not_supported`, não anuncia OAuth | Protected Resource Metadata e challenge OAuth |

## Evidências do Construlove

- [`functions/src/mcp/patAuth.js`](https://github.com/leonidasyopan/diretorio-acervo-construcao/blob/main/functions/src/mcp/patAuth.js): geração criptográfica, expiração de 90 dias e HMAC.
- [`functions/src/mcp/managePartnerMcpKey.js`](https://github.com/leonidasyopan/diretorio-acervo-construcao/blob/main/functions/src/mcp/managePartnerMcpKey.js): emissão/revogação após login Firebase, teto de chaves e consentimento.
- [`functions/src/mcp/partnerMcp.js`](https://github.com/leonidasyopan/diretorio-acervo-construcao/blob/main/functions/src/mcp/partnerMcp.js): autenticação PAT, consulta do usuário, controle de origem e rejeição explícita de OAuth.
- [`mcp-extension/server/index.mjs`](https://github.com/leonidasyopan/diretorio-acervo-construcao/blob/main/mcp-extension/server/index.mjs): ponte local que injeta o header, usa HTTPS e recusa redirecionamentos.
- [`mcp-extension/manifest.json`](https://github.com/leonidasyopan/diretorio-acervo-construcao/blob/main/mcp-extension/manifest.json): credencial configurável marcada `sensitive: true` no Claude Desktop.

## Conclusão

O uso de um provedor OAuth externo não é uma condição para toda integração com IA. É possível reutilizar o modelo PAT para clientes que aceitam headers de autenticação ou uma ponte local. Segurança continua dependendo de chaves individuais, entropia, armazenamento somente do hash, expiração, revogação e autorização em toda operação. Não usar uma chave administrativa compartilhada nem entregar credenciais do Firebase às IAs.

A disponibilidade de PAT não equivale à compatibilidade com OAuth. Para plugins autenticados nativos no ChatGPT, a [documentação oficial](https://developers.openai.com/plugins/build/auth) prevê OAuth 2.1. Uma ponte local no Claude Desktop resolve um fluxo diferente. A conexão de cada produto deve ser validada no cliente real.

Cloud Run e Cloud Functions são alternativas de hospedagem para a mesma ideia. Em ambos os casos o uso de computação gerenciada no projeto Firebase exige faturamento habilitado. A opção de PAT elimina a dependência do provedor OAuth para os clientes compatíveis, mas não elimina os custos de hospedagem, armazenamento, build ou operações no Firestore.
