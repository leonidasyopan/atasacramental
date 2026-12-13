import { createHmac, randomBytes } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { resolveFirebaseActor, scopesSupported } from './auth.js';

const syntax = /^ata_pat_v1_([a-f0-9]{16})_[A-Za-z0-9_-]{43}$/;
export const tokenHash = (token, config) => {
  if (!config.pepper || Buffer.byteLength(config.pepper) < 32) throw new Error('PAT_CONFIGURATION_MISSING');
  return createHmac('sha256', config.pepper).update(`${config.resource}\0${token}`).digest('hex');
};
const validScopes = scopes => Array.isArray(scopes) && scopes.includes('ata:read') && scopes.every(s => scopesSupported.includes(s));

export function createPatAuthenticator(config, db, firebaseAuth) {
  return async token => {
    // Reject junk before spending database reads; the HMAC, not the prefix, authenticates.
    if (!syntax.test(token)) throw new Error('INVALID_TOKEN');
    const key = await db.collection('mcpApiKeys').doc(tokenHash(token, config)).get();
    const data = key.exists ? key.data() : null;
    if (!data || data.status !== 'active' || data.resource !== config.resource || !data.expiresAt?.toMillis || data.expiresAt.toMillis() <= Date.now() || !validScopes(data.scopes)) throw new Error('INVALID_TOKEN');
    const actor = await resolveFirebaseActor(db, firebaseAuth, data.uid, data.scopes);
    if (actor.unitId !== data.unitId) throw new Error('FORBIDDEN');
    return { ...actor, keyId: data.keyId };
  };
}

// Administrative provisioning only. Never exposed as an AI tool.
export async function issuePat(config, db, firebaseAuth, { uid, label, scopes, days = 90 }) {
  if (!validScopes(scopes) || !Number.isInteger(days) || days < 1 || days > 90) throw new Error('INVALID_KEY_OPTIONS');
  const actor = await resolveFirebaseActor(db, firebaseAuth, uid, scopes);
  const keyId = randomBytes(8).toString('hex');
  const token = `ata_pat_v1_${keyId}_${randomBytes(32).toString('base64url')}`;
  const hash = tokenHash(token, config);
  const expiresAt = Timestamp.fromMillis(Date.now() + days * 86400000);
  await db.runTransaction(async tx => {
    const ownerRef = db.collection('mcpKeyOwners').doc(uid);
    const owner = await tx.get(ownerRef);
    const active = [];
    for (const previousHash of owner.data()?.activeHashes || []) {
      const key = await tx.get(db.collection('mcpApiKeys').doc(previousHash));
      if (key.exists && key.data().status === 'active' && key.data().expiresAt.toMillis() > Date.now()) active.push(previousHash);
    }
    if (active.length >= 3) throw new Error('MAX_ACTIVE_KEYS');
    tx.create(db.collection('mcpApiKeys').doc(hash), { keyId, uid, unitId: actor.unitId, resource: config.resource, label: String(label || 'MCP').slice(0, 80), scopes: [...new Set(scopes)], status: 'active', createdAt: FieldValue.serverTimestamp(), expiresAt });
    tx.set(ownerRef, { activeHashes: [...active, hash], updatedAt: FieldValue.serverTimestamp() });
    tx.create(db.collection('mcpAudit').doc(), { uid, unitId: actor.unitId, action: 'key_created', keyId, at: FieldValue.serverTimestamp() });
  });
  return { token, keyId, uid, unitId: actor.unitId, resource: config.resource, scopes, expiresAt: expiresAt.toDate().toISOString() };
}
