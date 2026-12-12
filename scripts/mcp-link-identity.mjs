import { parseArgs } from 'node:util';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { identityKey } from '../server/mcp/policy.js';

const { values } = parseArgs({ options: { issuer: { type: 'string' }, subject: { type: 'string' }, uid: { type: 'string' }, disable: { type: 'boolean', default: false } } });
const issuer = new URL(values.issuer);
if (issuer.protocol !== 'https:' || !values.subject || !process.env.GOOGLE_CLOUD_PROJECT || (!values.disable && !values.uid)) throw new Error('Use --issuer https://... --subject <OAuth sub> --uid <Firebase uid> [--disable], with GOOGLE_CLOUD_PROJECT');
if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Emulators are not supported');
const app = initializeApp({ credential: applicationDefault(), projectId: process.env.GOOGLE_CLOUD_PROJECT });
const db = getFirestore(app);
const target = db.collection('mcpIdentities').doc(identityKey(issuer.href, values.subject));
if (values.disable) {
  await target.update({ enabled: false, updatedAt: FieldValue.serverTimestamp() });
} else {
  const user = await getAuth(app).getUser(values.uid);
  if (user.disabled || !user.emailVerified) throw new Error('Firebase account must be enabled with verified email');
  const [profile, allowed] = await Promise.all([db.collection('users').doc(values.uid).get(), db.collection('allowedUsers').doc(user.email.toLowerCase()).get()]);
  if (!profile.exists || !allowed.exists || profile.data().role !== allowed.data().role || profile.data().unitId !== allowed.data().unitId) throw new Error('Firebase profile and allowlist must match');
  await db.runTransaction(async tx => {
    const existing = await tx.get(target);
    if (existing.exists && existing.data().uid !== values.uid) throw new Error('Identity already linked to a different user');
    tx.set(target, { uid: values.uid, enabled: true, updatedAt: FieldValue.serverTimestamp() });
  });
}
console.info('MCP identity configuration updated.');
