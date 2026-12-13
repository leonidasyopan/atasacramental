// @vitest-environment node
import { Timestamp } from 'firebase-admin/firestore';
import { issuePat, createPatAuthenticator, tokenHash } from './pat.js';
import { loadConfig } from './auth.js';
import { createAdminFirestoreMock } from '../../test/harness/adminFirestore.js';
import { authorize } from './policy.js';

const config = loadConfig({ GOOGLE_CLOUD_PROJECT: 'demo-ata', MCP_AUTH_MODE: 'pat', MCP_RESOURCE_URL: 'https://ata.example/mcp', MCP_PAT_PEPPER: 'p'.repeat(32), MCP_PREVIEW_SECRET: 's'.repeat(32) });
const setup = () => {
  const mock = createAdminFirestoreMock({ 'users/u': { role: 'user', unitId: 'a' }, 'allowedUsers/u@example.com': { role: 'user', unitId: 'a' } });
  const firebaseAuth = { getUser: vi.fn().mockResolvedValue({ email: 'u@example.com', emailVerified: true, disabled: false }) };
  return { ...mock, firebaseAuth, auth: createPatAuthenticator(config, mock.db, firebaseAuth) };
};
const options = { uid: 'u', label: 'Test', scopes: ['ata:read', 'ata:write'] };

describe('Personal access tokens', () => {
  it('requires a separate pepper and accepts PAT-only configuration without an OAuth provider', () => {
    expect(config.issuer).toBeNull();
    expect(() => loadConfig({ GOOGLE_CLOUD_PROJECT: 'demo-ata', MCP_AUTH_MODE: 'pat', MCP_RESOURCE_URL: 'https://ata.example/mcp', MCP_PREVIEW_SECRET: 's'.repeat(32) })).toThrow('MCP_PAT_PEPPER');
    expect(loadConfig({ GOOGLE_CLOUD_PROJECT: 'demo-ata', MCP_AUTH_MODE: 'pat', MCP_RESOURCE_URL: 'https://ata.example/mcp', MCP_PREVIEW_SECRET: 's'.repeat(32), MCP_PAT_PEPPER: `${'p'.repeat(32)}\n` }).pepper).toBe(config.pepper);
  });
  it('stores only HMAC, binds token to resource and unit, and rechecks the Firebase user', async () => {
    const { db, store, firebaseAuth, auth } = setup();
    const key = await issuePat(config, db, firebaseAuth, options);
    expect(key.token).toMatch(/^ata_pat_v1_[a-f0-9]{16}_[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify([...store.values()])).not.toContain(key.token);
    expect(await auth(key.token)).toMatchObject({ uid: 'u', unitId: 'a', keyId: key.keyId });
    expect(tokenHash(key.token, { ...config, resource: 'https://other.example/mcp' })).not.toBe(tokenHash(key.token, config));
    firebaseAuth.getUser.mockResolvedValue({ email: 'u@example.com', emailVerified: true, disabled: true });
    await expect(auth(key.token)).rejects.toThrow('FORBIDDEN');
  });
  it('rejects malformed, expired, revoked and unknown tokens', async () => {
    const { db, set, firebaseAuth, auth } = setup();
    const key = await issuePat(config, db, firebaseAuth, options);
    const path = `mcpApiKeys/${tokenHash(key.token, config)}`;
    const data = (await db.doc(path).get()).data();
    for (const token of ['garbage', key.token.slice(0, -1), `${key.token.slice(0, -2)}AA`]) await expect(auth(token)).rejects.toThrow();
    set(path, { ...data, expiresAt: Timestamp.fromMillis(Date.now() - 1) });
    await expect(auth(key.token)).rejects.toThrow('INVALID_TOKEN');
    set(path, { ...data, status: 'revoked' });
    await expect(auth(key.token)).rejects.toThrow('INVALID_TOKEN');
  });
  it('limits active keys per user to three and rejects privilege scopes and excessive lifetime', async () => {
    const { db, firebaseAuth } = setup();
    for (let i = 0; i < 3; i++) await issuePat(config, db, firebaseAuth, options);
    await expect(issuePat(config, db, firebaseAuth, options)).rejects.toThrow('MAX_ACTIVE_KEYS');
    await expect(issuePat(config, db, firebaseAuth, { ...options, scopes: ['ata:admin'] })).rejects.toThrow('INVALID_KEY_OPTIONS');
    await expect(issuePat(config, db, firebaseAuth, { ...options, days: 91 })).rejects.toThrow('INVALID_KEY_OPTIONS');
  });
  it('denies the token when unit membership or allowlist changes', async () => {
    const { db, set, firebaseAuth, auth } = setup();
    const key = await issuePat(config, db, firebaseAuth, options);
    set('users/u', { role: 'user', unitId: 'b' });
    set('allowedUsers/u@example.com', { role: 'user', unitId: 'b' });
    await expect(auth(key.token)).rejects.toThrow('FORBIDDEN');
    expect(() => authorize({ uid: 'u', role: 'superadmin', unitId: 'a', keyId: key.keyId, scopes: ['ata:read', 'ata:write'] }, 'b', 'members', 'read')).toThrow('FORBIDDEN');
  });
});
