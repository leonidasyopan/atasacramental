import { createLocalJWKSet, jwtVerify } from 'jose';

const issuer = new URL(process.env.MCP_OAUTH_ISSUER);
const jwks = new URL(process.env.MCP_OAUTH_JWKS_URL);
const resource = new URL(process.env.MCP_RESOURCE_URL);
for (const url of [issuer, jwks, resource]) {
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('OAuth URLs must use HTTPS without credentials/query/fragment');
}
const get = async url => {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!res.ok) throw new Error(`OAuth discovery HTTP ${res.status}`);
  return res.json();
};
const discovery = await get(new URL('.well-known/openid-configuration', issuer.href.endsWith('/') ? issuer : `${issuer.href}/`));
if (discovery.issuer !== issuer.href || discovery.jwks_uri !== jwks.href) throw new Error('OAuth issuer/JWKS do not match discovery');
if (!discovery.code_challenge_methods_supported?.includes('S256')) throw new Error('OAuth provider must support PKCE S256');
if (!discovery.response_types_supported?.includes('code')) throw new Error('OAuth provider must support authorization code');
for (const endpoint of [discovery.authorization_endpoint, discovery.token_endpoint]) {
  if (new URL(endpoint).protocol !== 'https:') throw new Error('OAuth endpoint is not HTTPS');
}
const keys = await get(jwks);
if (!keys.keys?.some(k => (k.kty === 'RSA' || k.kty === 'EC') && !k.d)) throw new Error('No asymmetric public signing keys');
console.info('OAuth discovery, PKCE, authorization code and public JWKS verified.');

// Optional independently obtained user access token. Read from environment, never print it.
if (process.env.MCP_TEST_ACCESS_TOKEN) {
  const { payload } = await jwtVerify(process.env.MCP_TEST_ACCESS_TOKEN, createLocalJWKSet(keys), { issuer: issuer.href, audience: resource.href, algorithms: ['RS256', 'ES256'], requiredClaims: ['sub', 'iat', 'exp'], maxTokenAge: '1h' });
  if (!payload.scope?.split(' ').includes('ata:read')) throw new Error('Access token lacks ata:read');
  console.info('User access token signature, audience, issuer, expiry and read scope verified (token not logged).');
}
