// @vitest-environment node
import { createApp } from './server.js';
import { createKeyManagementRouter } from './keyManagement.js';
import { loadConfig } from './auth.js';
import { createPatAuthenticator } from './pat.js';
import { createAdminFirestoreMock } from '../../test/harness/adminFirestore.js';

const config = loadConfig({ GOOGLE_CLOUD_PROJECT: 'demo-ata', MCP_RESOURCE_URL: 'https://ata.example/mcp', MCP_AUTH_MODE: 'pat', MCP_PAT_PEPPER: 'p'.repeat(32), MCP_PREVIEW_SECRET: 's'.repeat(32) });
let listener, url, mock, firebaseAuth, claims;
beforeEach(async () => {
  claims = { uid: 'u', email_verified: true, auth_time: Date.now() / 1000 };
  mock = createAdminFirestoreMock({ 'users/u': { role: 'user', unitId: 'a' }, 'allowedUsers/u@example.com': { role: 'user', unitId: 'a' }, 'users/other': { role: 'user', unitId: 'a' }, 'allowedUsers/other@example.com': { role: 'user', unitId: 'a' } });
  firebaseAuth = { verifyIdToken: vi.fn(async token => { if (token !== 'firebase-session') throw new Error('DO_NOT_LOG_ME'); return claims; }), getUser: vi.fn(async uid => ({ email: `${uid}@example.com`, emailVerified: true, disabled: false })) };
  const app = createApp({ config, service: {}, authenticate: createPatAuthenticator(config, mock.db, firebaseAuth), keyManagement: createKeyManagementRouter({ config, db: mock.db, firebaseAuth }) });
  listener = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  url = `http://127.0.0.1:${listener.address().port}/api/mcp/keys`;
});
afterEach(async () => { listener.closeAllConnections(); await new Promise(resolve => listener.close(resolve)); });
const headers = { Authorization: 'Bearer firebase-session', 'Content-Type': 'application/json', Origin: 'https://demo-ata.web.app' };
const create = (data = {}) => fetch(url, { method: 'POST', headers, body: JSON.stringify({ label: 'Meu Claude', ...data }) });

describe('Self-service key management', () => {
  it('requires a revoked-token-aware Firebase session, not an MCP PAT, and allows only the app origin', async () => {
    expect((await fetch(url)).status).toBe(401);
    const invalid = await fetch(url, { headers: { Authorization: 'Bearer ata_pat_v1_fake' } });
    expect(invalid.status).toBe(401);
    expect(await invalid.text()).not.toContain('DO_NOT_LOG_ME');
    expect((await fetch(url, { headers: { ...headers, Origin: 'https://evil.example' } })).status).toBe(403);
    const preflight = await fetch(url, { method: 'OPTIONS', headers: { Origin: headers.Origin, 'Access-Control-Request-Method': 'POST' } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(headers.Origin);
    await fetch(url, { headers });
    expect(firebaseAuth.verifyIdToken).toHaveBeenCalledWith('firebase-session', true);
  });
  it('requires verified email and recent authentication for writes', async () => {
    claims.email_verified = false;
    expect((await create()).status).toBe(403);
    claims.email_verified = true;
    claims.auth_time -= 3600;
    expect((await create()).status).toBe(401);
    expect((await fetch(url, { headers })).status).toBe(200);
    expect([...mock.store.keys()].filter(k => k.startsWith('mcpApiKeys/'))).toHaveLength(0);
  });
  it('issues once, stores only HMAC, lists only metadata, and revokes idempotently', async () => {
    const response = await create({ access: 'write', days: 30 });
    expect(response.status).toBe(201);
    const key = await response.json();
    expect(key.token).toMatch(/^ata_pat_v1_/);
    expect(key.scopes).toEqual(['ata:read', 'ata:write']);
    expect(key.unitId).toBe('a');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(JSON.stringify([...mock.store.values()])).not.toContain(key.token);
    const listed = await (await fetch(url, { headers })).json();
    expect(listed.keys[0]).toMatchObject({ keyId: key.keyId, label: 'Meu Claude' });
    expect(JSON.stringify(listed)).not.toContain(key.token);
    expect(JSON.stringify(listed)).not.toContain('activeHashes');
    const auth = createPatAuthenticator(config, mock.db, firebaseAuth);
    expect((await auth(key.token)).uid).toBe('u');
    expect((await fetch(`${url}/${key.keyId}`, { method: 'DELETE', headers })).status).toBe(204);
    const size = mock.store.size;
    expect((await fetch(`${url}/${key.keyId}`, { method: 'DELETE', headers })).status).toBe(204);
    expect(mock.store.size).toBe(size);
    await expect(auth(key.token)).rejects.toThrow('INVALID_TOKEN');
  });
  it('never trusts caller UID, unit, scopes or roles and blocks other users keys', async () => {
    for (const extra of [{ uid: 'other' }, { unitId: 'other' }, { role: 'superadmin' }, { scopes: ['ata:delete'] }]) expect((await create(extra)).status).toBe(400);
    const key = await (await create()).json();
    claims.uid = 'other';
    const list = await (await fetch(url, { headers })).json();
    expect(list.keys).toEqual([]);
    expect((await fetch(`${url}/${key.keyId}`, { method: 'DELETE', headers })).status).toBe(404);
    expect((await createPatAuthenticator(config, mock.db, firebaseAuth)(key.token)).uid).toBe('u');
  });
  it('enforces role scope limits and the three-active-key ceiling', async () => {
    mock.set('users/u', { role: 'music', unitId: 'a' });
    mock.set('allowedUsers/u@example.com', { role: 'music', unitId: 'a' });
    expect((await create({ access: 'write' })).status).toBe(403);
    expect((await create({ access: 'write', allowDelete: true })).status).toBe(403);
    for (let i = 0; i < 3; i++) expect((await create()).status).toBe(201);
    expect((await create()).status).toBe(409);
    const listed = await (await fetch(url, { headers })).json();
    expect(listed.availableScopes).toEqual(['ata:read']);
  });
  it('removes formerly granted write scopes immediately when the user becomes read-only', async () => {
    const key = await (await create({ access: 'write' })).json();
    mock.set('users/u', { role: 'music', unitId: 'a' });
    mock.set('allowedUsers/u@example.com', { role: 'music', unitId: 'a' });
    expect((await createPatAuthenticator(config, mock.db, firebaseAuth)(key.token)).scopes).toEqual(['ata:read']);
    expect((await (await fetch(url, { headers })).json()).keys[0].scopes).toEqual(['ata:read']);
  });
});
