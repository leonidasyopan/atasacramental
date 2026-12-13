// Local stdio bridge for clients that cannot attach an HTTP Authorization header.
import { readFile, stat } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { MCP_RESOURCE_URL } from '../../src/config/mcp.js';

const credentialPath = process.env.ATA_MCP_CREDENTIALS;
let credential;
if (process.env.ATA_MCP_PAT) {
  // Desktop extension receives this via its protected user_config, never model text.
  credential = { token: process.env.ATA_MCP_PAT, resource: MCP_RESOURCE_URL };
} else {
  if (!credentialPath) throw new Error('Set ATA_MCP_CREDENTIALS to the private credential JSON file');
  const permissions = await stat(credentialPath);
  if (process.platform !== 'win32' && (permissions.mode & 0o077)) throw new Error('Credential file must be private (chmod 600)');
  credential = JSON.parse(await readFile(credentialPath, 'utf8'));
}
const { token, resource } = credential;
const url = new URL(resource);
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/mcp' || !/^ata_pat_v1_[a-f0-9]{16}_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid credential file');
const remote = new Client({ name: 'ata-sacramental-local-bridge', version: '1.0.0' });
await remote.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` }, redirect: 'error' } }));
const local = new Server({ name: 'ata-sacramental', version: '1.0.0' }, { capabilities: { tools: {} } });
local.setRequestHandler(ListToolsRequestSchema, () => remote.listTools());
local.setRequestHandler(CallToolRequestSchema, req => remote.callTool(req.params));
local.onclose = () => { void remote.close(); };
await local.connect(new StdioServerTransport());
// stdout is reserved for JSON-RPC; never log credentials or tools here.
