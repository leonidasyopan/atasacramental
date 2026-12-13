import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { loadConfig, createAuthenticator } from './auth.js';
import { createApp } from './server.js';
import { EditService } from './service.js';
import { createPatAuthenticator } from './pat.js';
import { createKeyManagementRouter } from './keyManagement.js';

const config = loadConfig(process.env);
if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Emulators are not allowed in this entrypoint');
const firebase = initializeApp({ credential: applicationDefault(), projectId: config.projectId });
const db = getFirestore(firebase);
const oauth = config.mode !== 'pat' ? createAuthenticator(config, db, getAuth(firebase)) : null;
const pat = config.mode !== 'oauth' ? createPatAuthenticator(config, db, getAuth(firebase)) : null;
const authenticate = token => config.mode === 'pat' || (config.mode === 'hybrid' && token.startsWith('ata_pat_v1_')) ? pat(token) : oauth(token);
const app = createApp({ config, service: new EditService(db), authenticate, keyManagement: createKeyManagementRouter({ config, db, firebaseAuth: getAuth(firebase) }) });
const listener = app.listen(config.port, config.host, () => console.info('Ata MCP ready'));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => listener.close(() => process.exit(0)));
