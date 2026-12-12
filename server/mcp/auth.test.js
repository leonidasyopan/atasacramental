// @vitest-environment node
import { SignJWT, generateKeyPair, exportJWK } from 'jose';
import { createServer as httpServer } from 'node:http';
import { createAuthenticator, loadConfig } from './auth.js';
import { identityKey } from './policy.js';
import { createAdminFirestoreMock } from '../../test/harness/adminFirestore.js';

const env = { GOOGLE_CLOUD_PROJECT: 'demo-ata', MCP_RESOURCE_URL: 'https://ata.example/mcp', MCP_OAUTH_ISSUER: 'https://login.example/', MCP_OAUTH_JWKS_URL: 'https://login.example/jwks', MCP_PREVIEW_SECRET: 'x'.repeat(32) };
const config = loadConfig(env);

describe('MCP OAuth authentication', () => {
  it('fails closed for missing configuration and insecure URLs', () => {
    for (const bad of [{ MCP_RESOURCE_URL: 'http://ata.example/mcp' }, { MCP_PREVIEW_SECRET: '' }, { MCP_OAUTH_JWKS_URL: 'https://user:password@login.example/jwks' }, { MCP_RESOURCE_URL: 'https://ata.example/wrong' }]) expect(() => loadConfig({ ...env, ...bad })).toThrow();
  });
  it('binds identity to issuer + subject and rechecks user/allowlist every call', async () => {
    const path = `mcpIdentities/${identityKey(config.issuer, 'external-user')}`;
    const { db, set } = createAdminFirestoreMock({ [path]: { uid: 'u', enabled: true }, 'users/u': { unitId: 'a', role: 'user' }, 'allowedUsers/u@example.com': { unitId: 'a', role: 'user' } });
    const verify = vi.fn().mockResolvedValue({ payload: { sub: 'external-user', scope: 'ata:read ata:write' } });
    const firebase = { getUser: vi.fn().mockResolvedValue({ email: 'u@example.com', emailVerified: true, disabled: false }) };
    const auth = createAuthenticator(config, db, firebase, verify);
    expect(await auth('token')).toMatchObject({ uid: 'u', unitId: 'a', scopes: ['ata:read', 'ata:write'] });
    expect(verify.mock.calls[0][2]).toMatchObject({ audience: config.resource, issuer: config.issuer, algorithms: ['RS256', 'ES256'], maxTokenAge: '1h' });
    set(path, { uid: 'u', enabled: false });
    await expect(auth('token')).rejects.toThrow('FORBIDDEN');
    set(path, { uid: 'u', enabled: true });
    firebase.getUser.mockResolvedValue({ email: 'u@example.com', emailVerified: true, disabled: true });
    await expect(auth('token')).rejects.toThrow('FORBIDDEN');
  });
  it('cryptographically rejects a wrong audience, issuer, algorithm and expired JWT', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    // Local JWKS endpoint is test-only; production config rejects non-HTTPS URLs.
    const listener = httpServer((_req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ keys: [{ ...jwk, kid: 'test', alg: 'RS256' }] })); });
    await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
    try {
      const { db } = createAdminFirestoreMock();
      const auth = createAuthenticator({ ...config, jwks: `http://127.0.0.1:${listener.address().port}/jwks` }, db, {});
      const sign = ({ issuer = config.issuer, audience = config.resource, exp = '5m' } = {}) => new SignJWT({ scope: 'ata:read' }).setSubject('external-user').setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime(exp).setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(privateKey);
      // Valid signature gets as far as the explicit identity-link check.
      await expect(auth(await sign())).rejects.toThrow('FORBIDDEN');
      for (const data of [{ audience: 'other' }, { issuer: 'https://evil.example/' }, { exp: Math.floor(Date.now() / 1000) - 60 }]) {
        await expect(auth(await sign(data))).rejects.not.toThrow('FORBIDDEN');
      }
      const forged = await new SignJWT({ scope: 'ata:read' }).setSubject('external-user').setAudience(config.resource).setIssuer(config.issuer).setIssuedAt().setExpirationTime('5m').setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode('z'.repeat(32)));
      await expect(auth(forged)).rejects.toThrow();
    } finally { await new Promise(resolve => listener.close(resolve)); }
  });
});
