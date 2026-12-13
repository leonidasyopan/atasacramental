import assert from 'node:assert/strict';

const resource = new URL(process.argv[2]);
assert.equal(resource.protocol, 'https:');
assert.equal(resource.pathname, '/mcp');
const request = (path, options = {}) => fetch(new URL(path, resource), { ...options, signal: AbortSignal.timeout(20000), redirect: 'error' });
assert.equal((await request('/health')).status, 200, 'MCP health failed');
const metadataResponse = await request('/.well-known/oauth-protected-resource/mcp');
const metadata = await metadataResponse.json();
if (process.env.MCP_AUTH_MODE === 'pat') {
  assert.equal(metadataResponse.status, 404);
  assert.equal(metadata.error, 'oauth_not_supported');
} else {
  assert.equal(metadataResponse.status, 200);
  assert.equal(metadata.resource, resource.href);
  assert.ok(metadata.authorization_servers.length);
}
const denied = await request('/mcp', { method: 'POST' });
assert.equal(denied.status, 401, 'Anonymous access must be denied');
assert.match(denied.headers.get('www-authenticate'), process.env.MCP_AUTH_MODE === 'pat' ? /Bearer realm=/ : /resource_metadata=/);
const invalid = await request('/mcp', { method: 'POST', headers: { Authorization: 'Bearer invalid-smoke-test' } });
assert.equal(invalid.status, 401, 'Invalid bearer must be denied');
const origin = await request('/mcp', { method: 'POST', headers: { Origin: 'https://invalid.example' } });
assert.equal(origin.status, 403, 'Unexpected browser origin must be denied');
const query = await request('/mcp?token=never-a-real-token', { method: 'POST' });
assert.equal(query.status, 400, 'Credentials in query strings must be rejected');
const management = await request('/api/mcp/keys');
assert.equal(management.status, process.env.MCP_AUTH_MODE === 'oauth' ? 404 : 401, 'Key management must require a Firebase session or be disabled');
const allowedOrigin = process.env.MCP_WEB_ORIGIN || 'https://sacramentalmeeting.web.app';
const preflight = await request('/api/mcp/keys', { method: 'OPTIONS', headers: { Origin: allowedOrigin, 'Access-Control-Request-Method': 'POST' } });
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get('access-control-allow-origin'), allowedOrigin);
const rejectedOrigin = await request('/api/mcp/keys', { headers: { Origin: 'https://invalid.example' } });
assert.equal(rejectedOrigin.status, 403, 'Untrusted origins must not access key management');
const patManagement = await request('/api/mcp/keys', { headers: { Authorization: `Bearer ata_pat_v1_0123456789abcdef_${'A'.repeat(43)}` } });
assert.equal(patManagement.status, process.env.MCP_AUTH_MODE === 'oauth' ? 404 : 401, 'MCP PAT must not authorize key management');
console.info('Live MCP smoke passed: health, auth mode, access denial, management Firebase-session boundary and CORS.');
