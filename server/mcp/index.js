import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { loadConfig, createAuthenticator } from './auth.js';
import { createApp } from './server.js';
import { EditService } from './service.js';

const config = loadConfig(process.env);
if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Emulators are not allowed in this entrypoint');
const firebase = initializeApp({ credential: applicationDefault(), projectId: config.projectId });
const db = getFirestore(firebase);
const app = createApp({ config, service: new EditService(db), authenticate: createAuthenticator(config, db, getAuth(firebase)) });
const listener = app.listen(config.port, config.host, () => console.info('Ata MCP ready'));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => listener.close(() => process.exit(0)));
