import { parseArgs } from 'node:util';
import { mkdir, open, realpath } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { FieldValue } from 'firebase-admin/firestore';
import { adminContext } from './lib/mcp-admin.mjs';
import { issuePat } from '../server/mcp/pat.js';

const { values } = parseArgs({ options: { action: { type: 'string' }, uid: { type: 'string' }, email: { type: 'string' }, label: { type: 'string' }, 'key-id': { type: 'string' }, scopes: { type: 'string', default: 'ata:read,ata:write' }, output: { type: 'string' }, days: { type: 'string', default: '90' }, account: { type: 'string', default: 'yopanssudo@gmail.com' } } });
if (!['check', 'issue', 'list', 'revoke'].includes(values.action) || (!values.uid && !values.email) || values.uid?.includes('/')) throw new Error('Use --action check|issue|list|revoke with --uid FIREBASE_UID or --email VERIFIED_EMAIL');
const projectId = 'sacramentalmeeting';
const resource = 'https://ata-mcp-172425824852.southamerica-east1.run.app/mcp';
const { db, firebaseAuth, secret } = adminContext(values.account, projectId);
if (!values.uid) values.uid = (await firebaseAuth.getUserByEmail(values.email)).uid;

if (values.action === 'check') {
  const user = await firebaseAuth.getUser(values.uid);
  const profile = await db.collection('users').doc(values.uid).get();
  const allowed = user.email ? await db.collection('allowedUsers').doc(user.email.toLowerCase()).get() : null;
  console.info(JSON.stringify({ uid: user.uid, emailVerified: user.emailVerified, disabled: user.disabled, role: profile.data()?.role, unitId: profile.data()?.unitId, profileExists: profile.exists, allowlistExists: allowed?.exists || false, aligned: Boolean(allowed?.exists && profile.data()?.role === allowed.data().role && profile.data()?.unitId === allowed.data().unitId) }));
} else if (values.action === 'issue') {
  const privateDir = resolve('.mcp-credentials');
  await mkdir(privateDir, { recursive: true, mode: 0o700 });
  if (await realpath(privateDir) !== privateDir) throw new Error('Credential directory cannot be a symlink');
  if (!values.output || dirname(resolve(values.output)) !== privateDir) throw new Error('Set --output .mcp-credentials/<client>.json');
  const file = await open(resolve(values.output), 'wx', 0o600);
  try {
    const key = await issuePat({ resource, pepper: secret('ata-mcp-pat-pepper') }, db, firebaseAuth, { uid: values.uid, label: values.label, scopes: values.scopes.split(','), days: Number(values.days) });
    await file.writeFile(JSON.stringify(key, null, 2));
    console.info(JSON.stringify({ keyId: key.keyId, expiresAt: key.expiresAt, file: resolve(values.output), token: '[saved privately; not printed]' }));
  } finally { await file.close(); }
} else {
  const owner = await db.collection('mcpKeyOwners').doc(values.uid).get();
  const keys = await Promise.all((owner.data()?.activeHashes || []).map(hash => db.collection('mcpApiKeys').doc(hash).get()));
  if (values.action === 'list') {
    console.info(JSON.stringify(keys.filter(k => k.exists).map(k => ({ keyId: k.data().keyId, label: k.data().label, scopes: k.data().scopes, status: k.data().status, expiresAt: k.data().expiresAt.toDate().toISOString() })), null, 2));
  } else {
    const target = keys.find(k => k.exists && k.data().keyId === values['key-id'] && k.data().uid === values.uid);
    if (!target) throw new Error('KEY_NOT_FOUND');
    await db.runTransaction(async tx => {
      const current = await tx.get(target.ref);
      if (current.data()?.uid !== values.uid) throw new Error('FORBIDDEN');
      tx.update(target.ref, { status: 'revoked', revokedAt: FieldValue.serverTimestamp() });
      tx.create(db.collection('mcpAudit').doc(), { uid: values.uid, action: 'key_revoked', keyId: values['key-id'], at: FieldValue.serverTimestamp() });
    });
    console.info('MCP key revoked.');
  }
}
