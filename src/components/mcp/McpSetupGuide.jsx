import { MCP_RESOURCE_URL } from '../../config/mcp';

export default function McpSetupGuide() {
  return (
    <section className="card" aria-labelledby="mcp-setup-heading">
      <div className="card-header"><h2 id="mcp-setup-heading">Como conectar sua IA</h2></div>
      <div className="card-body mcp-guide">
        <ol>
          <li>Crie uma chave nesta página, com um nome para identificar o cliente. Use uma chave diferente para cada aplicativo.</li>
          <li>Guarde a chave: ela será exibida uma única vez. Escolha somente as permissões necessárias.</li>
          <li>Configure um dos clientes abaixo e reinicie o aplicativo de IA.</li>
          <li>Peça: “Consulte as capacidades do Ata Sacramental sem alterar nenhum dado”. Antes de editar, revise a prévia e confirme a aplicação no cliente.</li>
        </ol>
        <details open>
          <summary>Claude Desktop</summary>
          <ol>
            <li><a href="/mcp/ata-sacramental.mcpb" download>Baixe a extensão Ata Sacramental</a>.</li>
            <li>Abra o arquivo no Claude Desktop ou use Configurações → Extensões → Instalar extensão.</li>
            <li>Cole sua chave no campo protegido “Chave de acesso” e salve. Não a cole na conversa.</li>
            <li>Ative a extensão, reinicie o Claude e confira as ferramentas do Ata Sacramental. Mantenha a confirmação de ações de escrita habilitada.</li>
          </ol>
        </details>
        <details>
          <summary>Codex e outros clientes com MCP local</summary>
          <ol>
            <li><a href="/mcp/ata-sacramental-client.mjs" download>Baixe o cliente local</a> e baixe sua credencial JSON ao criar a chave.</li>
            <li>Instale Node.js 22 ou superior. Guarde ambos os arquivos em uma pasta privada no seu computador.</li>
            <li>Configure um servidor MCP stdio com comando <code>node</code>, argumento apontando para o cliente baixado e variável <code>ATA_MCP_CREDENTIALS</code> apontando para seu JSON. No Linux/macOS, restrinja o JSON com <code>chmod 600</code>.</li>
            <li>Reinicie o cliente e habilite confirmação para alterações. O cliente local não exige clonar o repositório nem instalar pacotes npm.</li>
          </ol>
        </details>
        <details>
          <summary>Clientes com MCP remoto e chave Bearer</summary>
          <p>Informe este endereço no cliente e guarde sua chave no campo seguro de autenticação Bearer:</p>
          <p><code className="mcp-endpoint">{MCP_RESOURCE_URL}</code></p>
          <p>O suporte depende do aplicativo. Se ele não aceitar chave Bearer, use o cliente local ou uma integração compatível.</p>
        </details>
        <details>
          <summary>ChatGPT no navegador</summary>
          <p>A conexão nativa autenticada exige OAuth e não está disponível no modo de chave pessoal atual. Não selecione “sem autenticação” para tentar contornar esse requisito. O Codex pode usar o cliente local acima.</p>
        </details>
        <p className="mcp-note">Para desconectar uma IA, revogue sua chave nesta página. A revogação impede novas chamadas; não desfaz alterações já confirmadas.</p>
      </div>
    </section>
  );
}
