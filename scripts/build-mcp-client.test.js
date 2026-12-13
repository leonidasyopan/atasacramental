// @vitest-environment node
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import './build-mcp-client.mjs';

it('ships a sensitive-key extension and a standalone client that runs outside the repository', async () => {
  const archive = unzipSync(await readFile('public/mcp/ata-sacramental.mcpb'));
  const manifest = JSON.parse(strFromU8(archive['manifest.json']));
  expect(manifest.user_config.api_token.sensitive).toBe(true);
  expect(manifest.server.entry_point).toBe('server/index.mjs');
  const clientCode = await readFile('public/mcp/ata-sacramental-client.mjs');
  expect(Buffer.from(archive['server/index.mjs']).equals(clientCode)).toBe(true);
  expect(clientCode.toString()).not.toContain('/home/yopan');
  const directory = await mkdtemp(join(tmpdir(), 'ata-client-test-'));
  const client = new Client({ name: 'portable-test', version: '1' });
  try {
    await writeFile(join(directory, 'client.mjs'), clientCode);
    await writeFile(join(directory, 'network.mjs'), `
      globalThis.fetch = async (url, options) => {
        if (String(url) !== 'https://ata-mcp-172425824852.southamerica-east1.run.app/mcp') throw new Error('Wrong endpoint');
        if (new Headers(options.headers).get('Authorization') !== 'Bearer ' + process.env.ATA_MCP_PAT) throw new Error('Missing secure header');
        const rpc = JSON.parse(options.body);
        if (!Object.hasOwn(rpc, 'id')) return new Response(null, { status: 202 });
        let result = {};
        if (rpc.method === 'initialize') result = { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'mock', version: '1' } };
        if (rpc.method === 'tools/list') result = { tools: [{ name: 'test_read', inputSchema: { type: 'object' } }] };
        if (rpc.method === 'tools/call') result = { content: [{ type: 'text', text: 'portable-client-ok' }] };
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }), { headers: { 'Content-Type': 'application/json' } });
      };
    `);
    await client.connect(new StdioClientTransport({ command: process.execPath, cwd: directory, args: ['--import', join(directory, 'network.mjs'), join(directory, 'client.mjs')], env: { ...process.env, ATA_MCP_PAT: `ata_pat_v1_0123456789abcdef_${'A'.repeat(43)}` }, stderr: 'pipe' }));
    expect((await client.listTools()).tools[0].name).toBe('test_read');
    expect((await client.callTool({ name: 'test_read', arguments: {} })).content[0].text).toBe('portable-client-ok');
  } finally {
    await client.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 15000);
