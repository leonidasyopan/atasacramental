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
    return { ...actor, scopes: actor.scopes.filter(scope => grantableScopes(actor.role).includes(scope)), keyId: data.keyId };
  };
}

export function grantableScopes(role) {
  if (role === 'music') return ['ata:read'];
  if (['user', 'counter', 'admin', 'superadmin'].includes(role)) return ['ata:read', 'ata:write', ...(['admin', 'superadmin'].includes(role) ? ['ata:delete'] : [])];
  throw new Error('FORBIDDEN');
}

// Shared by trusted CLI and authenticated self-service. Never exposed as an AI tool.
export async function issuePat(config, db, firebaseAuth, { uid, label, scopes, days = 90 }) {
  if (!validScopes(scopes) || !Number.isInteger(days) || days < 1 || days > 90) throw new Error('INVALID_KEY_OPTIONS');
  const actor = await resolveFirebaseActor(db, firebaseAuth, uid, scopes);
  if (scopes.some(scope => !grantableScopes(actor.role).includes(scope))) throw new Error('FORBIDDEN');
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

export async function listUserKeys(db, uid, allowedScopes = scopesSupported) {
  const owner = await db.collection('mcpKeyOwners').doc(uid).get();
  const snapshots = await Promise.all((owner.data()?.activeHashes || []).map(hash => db.collection('mcpApiKeys').doc(hash).get()));
  return snapshots.filter(s => s.exists && s.data().uid === uid).map(s => {
    const data = s.data();
    const expired = data.expiresAt.toMillis() <= Date.now();
    return { keyId: data.keyId, label: data.label, unitId: data.unitId, scopes: data.scopes.filter(scope => allowedScopes.includes(scope)), status: data.status === 'active' && expired ? 'expired' : data.status, expiresAt: data.expiresAt.toDate().toISOString() };
  });
}

export async function revokeUserKey(db, uid, keyId) {
  return db.runTransaction(async tx => {
    const owner = await tx.get(db.collection('mcpKeyOwners').doc(uid));
    let target = null;
    for (const hash of owner.data()?.activeHashes || []) {
      const snap = await tx.get(db.collection('mcpApiKeys').doc(hash));
      if (snap.exists && snap.data().uid === uid && snap.data().keyId === keyId) target = snap;
    }
    if (!target) throw new Error('KEY_NOT_FOUND');
    if (target.data().status !== 'revoked') {
      tx.set(target.ref, { ...target.data(), status: 'revoked', revokedAt: FieldValue.serverTimestamp() });
      tx.create(db.collection('mcpAudit').doc(), { uid, unitId: target.data().unitId, action: 'key_revoked', keyId, at: FieldValue.serverTimestamp() });
    }
  });
}
