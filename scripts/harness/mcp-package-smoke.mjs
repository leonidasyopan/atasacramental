// Verify the production-only installation without Docker, OAuth or database writes.
import { mkdtemp, mkdir, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const directory = await mkdtemp(join(tmpdir(), 'ata-mcp-package-'));
let child;
let output = '';
try {
  await mkdir(join(directory, 'server/mcp'), { recursive: true });
  await mkdir(join(directory, 'dist-mcp'));
  for (const name of ['package.json', 'package-lock.json', 'server/mcp/package.json', 'dist-mcp/index.js']) await copyFile(name, join(directory, name));
  execFileSync('npm', ['ci', '--omit=dev', '--workspace=@atasacramental/mcp', '--include-workspace-root=false', '--no-audit'], { cwd: directory, stdio: 'pipe' });
  execFileSync('npm', ['audit', '--omit=dev', '--workspace=@atasacramental/mcp'], { cwd: directory, stdio: 'inherit' });
  const reservation = createServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const env = { ...process.env, GOOGLE_CLOUD_PROJECT: 'demo-ata', MCP_BIND_HOST: '127.0.0.1', PORT: String(port), MCP_RESOURCE_URL: 'https://ata.example/mcp', MCP_OAUTH_ISSUER: 'https://login.example/', MCP_OAUTH_JWKS_URL: 'https://login.example/jwks', MCP_PREVIEW_SECRET: randomBytes(32).toString('hex') };
  delete env.FIRESTORE_EMULATOR_HOST;
  delete env.FIREBASE_AUTH_EMULATOR_HOST;
  child = spawn(process.execPath, ['dist-mcp/index.js'], { cwd: directory, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  const url = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`Production process exited: ${output}`);
    try { ready = (await fetch(`${url}/healthz`)).ok; } catch { /* process still starting */ }
    if (ready) break;
    await delay(100);
  }
  if (!ready) throw new Error(`Production process did not start: ${output}`);
  const metadata = await (await fetch(`${url}/.well-known/oauth-protected-resource/mcp`)).json();
  if (metadata.resource !== env.MCP_RESOURCE_URL) throw new Error('Invalid production OAuth metadata');
  if ((await fetch(`${url}/mcp`, { method: 'POST' })).status !== 401) throw new Error('Production endpoint allowed unauthenticated access');
  console.info('MCP production package smoke passed (health, OAuth discovery, unauthenticated denial; no database writes).');
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
  }
  // Only remove the exact private directory allocated by mkdtemp above.
  if (dirname(resolve(directory)) !== resolve(tmpdir())) throw new Error('Unexpected temporary directory');
  await rm(directory, { recursive: true, force: true });
}
