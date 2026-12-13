import { execFileSync } from 'node:child_process';
import { initializeApp } from 'firebase-admin/app';
import { Firestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { OAuth2Client } from 'google-auth-library';

export function adminContext(account = 'yopanssudo@gmail.com', projectId = 'sacramentalmeeting') {
  // SDK error objects can embed Authorization headers. Never dump them in a CLI.
  const fail = error => {
    const code = typeof error?.code === 'number' || /^[a-z0-9_/-]{1,80}$/i.test(String(error?.code)) ? error.code : 'unknown';
    console.error(`Administrative command failed (${code}); credentials and request details suppressed.`);
    process.exit(1);
  };
  process.on('uncaughtException', fail);
  process.on('unhandledRejection', fail);
  process.env.GOOGLE_CLOUD_QUOTA_PROJECT = projectId;
  const run = args => execFileSync('gcloud', [...args, `--account=${account}`, '--quiet'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const app = initializeApp({ projectId, credential: { getAccessToken: async () => ({ access_token: run(['auth', 'print-access-token']), expires_in: 3600 }) } });
  const authClient = new OAuth2Client();
  authClient.setCredentials({ access_token: run(['auth', 'print-access-token']), expiry_date: Date.now() + 3500000 });
  return { db: new Firestore({ projectId, authClient }), firebaseAuth: getAuth(app),
    secret: name => run(['secrets', 'versions', 'access', '1', `--secret=${name}`, `--project=${projectId}`]),
  };
}
