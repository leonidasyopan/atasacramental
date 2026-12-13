import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

// Never dump SDK errors: transports may include headers or sensitive response data.
try {
  const key = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const resource = new URL(key.resource);
  assert.equal(resource.protocol, 'https:');
  if (process.argv.includes('--expect-revoked')) {
    const res = await fetch(resource, { method: 'POST', headers: { Authorization: `Bearer ${key.token}`, 'Content-Type': 'application/json' }, body: '{}', redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(res.status, 401, 'Revoked PAT still accepted');
    console.info('Production PAT revocation verified.');
  } else {
    const client = new Client({ name: 'ata-production-smoke', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(resource, { requestInit: { headers: { Authorization: `Bearer ${key.token}` }, redirect: 'error' } }));
    const call = async (name, args) => {
      const result = await client.callTool({ name, arguments: args });
      assert.ok(!result.isError, 'MCP tool returned an error');
      return JSON.parse(result.content[0].text);
    };
    const testId = `mcp_smoke_${randomBytes(8).toString('hex')}`;
    let created = false;
    try {
      const capabilities = await call('ata_capabilities', {});
      assert.equal(capabilities.unitId, key.unitId);
      const tools = await client.listTools();
      assert.equal(tools.tools.length, 4);
      if (process.argv.includes('--write-test')) {
        const preview = await call('ata_preview_change', { unitId: key.unitId, resource: 'households', id: testId, action: 'create', data: { name: 'Teste técnico MCP (temporário)', active: false } });
        assert.ok(preview.changed);
        assert.ok((await call('ata_apply_change', { confirmationToken: preview.confirmationToken, approval: 'APROVAR' })).applied);
        created = true;
        const read = await call('ata_read', { unitId: key.unitId, resource: 'households', id: testId });
        assert.equal(read.data.active, false);
        const crossUnit = await client.callTool({ name: 'ata_read', arguments: { unitId: 'mcp_forbidden_unit', resource: 'members' } });
        assert.equal(crossUnit.isError, true, 'PAT crossed unit boundary');
      }
      console.info('Authenticated production MCP: tools, PAT identity and scoped access verified.');
    } finally {
      if (created) {
        const preview = await call('ata_preview_change', { unitId: key.unitId, resource: 'households', id: testId, action: 'delete', data: {} });
        await call('ata_apply_change', { confirmationToken: preview.confirmationToken, approval: 'APROVAR' });
        assert.equal(await call('ata_read', { unitId: key.unitId, resource: 'households', id: testId }), null);
        console.info('Temporary inactive smoke household removed. Production create/read/delete verified.');
      }
      await client.close();
    }
  }
} catch {
  console.error('Authenticated MCP smoke failed. Credentials and response details suppressed.');
  process.exitCode = 1;
}
