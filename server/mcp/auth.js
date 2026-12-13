import { createRemoteJWKSet, jwtVerify } from 'jose';
import { identityKey } from './policy.js';

export const scopesSupported = ['ata:read', 'ata:write', 'ata:delete'];

export function loadConfig(env) {
  const https = key => {
    const value = new URL(env[key]);
    if (value.protocol !== 'https:' || value.username || value.password || value.hash || value.search) throw new Error(`Invalid ${key}`);
    return value.href;
  };
  const resource = https('MCP_RESOURCE_URL').replace(/\/$/, '');
  if (new URL(resource).pathname !== '/mcp') throw new Error('MCP_RESOURCE_URL must end in /mcp');
  const mode = env.MCP_AUTH_MODE || 'oauth';
  if (!['oauth', 'pat', 'hybrid'].includes(mode)) throw new Error('Invalid MCP_AUTH_MODE');
  const issuer = mode !== 'pat' ? https('MCP_OAUTH_ISSUER') : null;
  const jwks = mode !== 'pat' ? https('MCP_OAUTH_JWKS_URL') : null;
  const pepper = env.MCP_PAT_PEPPER?.trim();
  if (mode !== 'oauth' && (!pepper || Buffer.byteLength(pepper) < 32)) throw new Error('MCP_PAT_PEPPER must contain at least 32 bytes');
  if (!env.GOOGLE_CLOUD_PROJECT || !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(env.GOOGLE_CLOUD_PROJECT)) throw new Error('GOOGLE_CLOUD_PROJECT required');
  if (!env.MCP_PREVIEW_SECRET || Buffer.byteLength(env.MCP_PREVIEW_SECRET) < 32) throw new Error('MCP_PREVIEW_SECRET must contain at least 32 bytes');
  const origins = (env.MCP_ALLOWED_ORIGINS || '').split(',').filter(Boolean).map(v => {
    const url = new URL(v);
    if (url.protocol !== 'https:' || url.origin !== v) throw new Error('Invalid MCP_ALLOWED_ORIGINS');
    return v;
  });
  const managementOrigins = [`https://${env.GOOGLE_CLOUD_PROJECT}.web.app`, `https://${env.GOOGLE_CLOUD_PROJECT}.firebaseapp.com`];
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  return { mode, resource, issuer, jwks, pepper, projectId: env.GOOGLE_CLOUD_PROJECT, secret: new TextEncoder().encode(env.MCP_PREVIEW_SECRET), origins, managementOrigins, port, host: env.MCP_BIND_HOST || '127.0.0.1' };
}

export async function resolveFirebaseActor(db, firebaseAuth, uid, scopes) {
  if (typeof uid !== 'string' || !uid || uid.includes('/')) throw new Error('FORBIDDEN');
  const [user, profile] = await Promise.all([firebaseAuth.getUser(uid), db.collection('users').doc(uid).get()]);
  if (user.disabled || !user.emailVerified || !user.email || !profile.exists) throw new Error('FORBIDDEN');
  const allowed = await db.collection('allowedUsers').doc(user.email.toLowerCase()).get();
  if (!allowed.exists || allowed.data().role !== profile.data().role || allowed.data().unitId !== profile.data().unitId) throw new Error('FORBIDDEN');
  return { uid, unitId: profile.data().unitId, role: profile.data().role, scopes };
}

export function createAuthenticator(config, db, firebaseAuth, verify = jwtVerify) {
  const jwks = createRemoteJWKSet(new URL(config.jwks));
  return async token => {
    const { payload } = await verify(token, jwks, { issuer: config.issuer, audience: config.resource, algorithms: ['RS256', 'ES256'], requiredClaims: ['sub', 'exp', 'iat'], maxTokenAge: '1h', clockTolerance: 5 });
    if (typeof payload.sub !== 'string' || typeof payload.scope !== 'string') throw new Error('INVALID_TOKEN');
    const scopes = payload.scope.split(' ').filter(s => scopesSupported.includes(s));
    if (!scopes.includes('ata:read')) throw new Error('INSUFFICIENT_SCOPE');
    const link = await db.collection('mcpIdentities').doc(identityKey(config.issuer, payload.sub)).get();
    if (!link.exists || link.data().enabled !== true) throw new Error('FORBIDDEN');
    // Check the allowlist on every call so removing access does not wait for a UI login.
    return resolveFirebaseActor(db, firebaseAuth, link.data().uid, scopes);
  };
}
