// @vitest-environment node
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { request } from 'node:http';
import { SignJWT } from 'jose';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from './server.js';
import { loadConfig } from './auth.js';

const config = loadConfig({ GOOGLE_CLOUD_PROJECT: 'demo-ata', MCP_RESOURCE_URL: 'https://ata.example/mcp', MCP_OAUTH_ISSUER: 'https://login.example/', MCP_OAUTH_JWKS_URL: 'https://login.example/jwks', MCP_PREVIEW_SECRET: 'x'.repeat(32) });
const actor = { uid: 'u', unitId: 'a', role: 'user', scopes: ['ata:read', 'ata:write'] };
let listener, url, service;
beforeEach(async () => {
  service = { read: vi.fn().mockResolvedValue({ items: [], nextCursor: null }), change: vi.fn().mockResolvedValue({ digest: 'digest', changes: [{ path: 'units/a/members/m', after: { name: 'Ana' } }], applied: false, changed: true }) };
  const app = createApp({ config, service, authenticate: async token => { if (token !== 'valid') throw new Error('secret-internal-error'); return actor; } });
  listener = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  url = `http://127.0.0.1:${listener.address().port}`;
});
afterEach(async () => { listener.closeAllConnections(); await new Promise(resolve => listener.close(resolve)); });

describe('MCP Streamable HTTP endpoint', () => {
  it('advertises protected resource metadata and requires a bearer token', async () => {
    const metadata = await (await fetch(`${url}/.well-known/oauth-protected-resource/mcp`)).json();
    expect(metadata).toMatchObject({ resource: config.resource, scopes_supported: ['ata:read', 'ata:write', 'ata:delete'] });
    const unauthorized = await fetch(`${url}/mcp`, { method: 'POST' });
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get('www-authenticate')).toContain('resource_metadata');
    const invalid = await fetch(`${url}/mcp`, { method: 'POST', headers: { Authorization: 'Bearer invalid' } });
    expect(invalid.status).toBe(401);
    expect(await invalid.text()).not.toContain('secret-internal-error');
  });
  it('rejects unexpected origins and host headers', async () => {
    expect((await fetch(`${url}/mcp`, { method: 'POST', headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    const status = await new Promise(resolve => {
      const req = request(`${url}/health`, { headers: { Host: 'evil.example' } }, res => { res.resume(); resolve(res.statusCode); });
      req.end();
    });
    expect(status).toBe(403);
  });
  it('rejects malformed and oversized bodies', async () => {
    const headers = { Authorization: 'Bearer valid', 'Content-Type': 'application/json' };
    expect((await fetch(`${url}/mcp`, { method: 'POST', headers, body: '{' })).status).toBe(400);
    expect((await fetch(`${url}/mcp`, { method: 'POST', headers, body: JSON.stringify({ value: 'x'.repeat(140000) }) })).status).toBe(413);
  });
  it('rejects credentials in query parameters before authentication', async () => {
    expect((await fetch(`${url}/mcp?token=secret`, { method: 'POST' })).status).toBe(400);
  });
  it('PAT mode never advertises an OAuth provider', async () => {
    listener.closeAllConnections();
    await new Promise(resolve => listener.close(resolve));
    const app = createApp({ config: { ...config, mode: 'pat', issuer: null }, service, authenticate: async () => { throw new Error('INVALID_TOKEN'); } });
    listener = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    url = `http://127.0.0.1:${listener.address().port}`;
    const metadata = await fetch(`${url}/.well-known/oauth-protected-resource/mcp`);
    expect(metadata.status).toBe(404);
    expect(await metadata.json()).toMatchObject({ error: 'oauth_not_supported' });
    const denied = await fetch(`${url}/mcp`, { method: 'POST' });
    expect(denied.status).toBe(401);
    expect(denied.headers.get('www-authenticate')).not.toContain('resource_metadata');
  });
  it('uses the official SDK to discover and call tools, binds previews to user and detects tampering', async () => {
    const client = new Client({ name: 'integration-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { Authorization: 'Bearer valid' } } }));
    try {
      expect((await client.listTools()).tools.map(t => t.name)).toEqual(['ata_capabilities', 'ata_read', 'ata_preview_change', 'ata_apply_change']);
      const capabilities = await client.callTool({ name: 'ata_capabilities', arguments: {} });
      expect(JSON.parse(capabilities.content[0].text).resources.find(r => r.resource === 'members').editableFields.properties).toHaveProperty('name');
      await client.callTool({ name: 'ata_read', arguments: { unitId: 'a', resource: 'members' } });
      expect(service.read).toHaveBeenCalledWith(actor, expect.objectContaining({ ageGroup: '11+', limit: 25 }));
      const preview = await client.callTool({ name: 'ata_preview_change', arguments: { unitId: 'a', resource: 'members', id: 'm', action: 'update', data: { name: 'Ana' } } });
      const { confirmationToken } = JSON.parse(preview.content[0].text);
      const altered = confirmationToken.slice(0, -8) + 'AAAAAAAA';
      expect((await client.callTool({ name: 'ata_apply_change', arguments: { confirmationToken: altered, approval: 'APROVAR' } })).isError).toBe(true);
      for (const [uid, expiration] of [['other-user', '5m'], ['u', Math.floor(Date.now() / 1000) - 60]]) {
        const invalid = await new SignJWT({ edit: {}, digest: 'digest' }).setProtectedHeader({ alg: 'HS256' }).setSubject(uid).setIssuer(config.resource).setAudience('ata:commit').setJti('invalid').setIssuedAt().setExpirationTime(expiration).sign(config.secret);
        expect((await client.callTool({ name: 'ata_apply_change', arguments: { confirmationToken: invalid, approval: 'APROVAR' } })).isError).toBe(true);
      }
      await client.callTool({ name: 'ata_apply_change', arguments: { confirmationToken, approval: 'APROVAR' } });
      expect(service.change.mock.calls.at(-1)).toEqual([actor, expect.objectContaining({ id: 'm' }), 'digest', expect.any(String)]);
    } finally { await client.close(); }
  });
});
