import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { zipSync, strToU8 } from 'fflate';

export async function buildMcpClient() {
  await mkdir('public/mcp', { recursive: true });
  const result = await build({ entryPoints: ['server/mcp/bridge.mjs'], bundle: true, platform: 'node', format: 'esm', target: 'node22', minify: true, write: false, banner: { js: "import {createRequire as mcpCreateRequire} from 'node:module'; const require = mcpCreateRequire(import.meta.url);" } });
  const client = result.outputFiles[0].contents;
  const manifest = await readFile('mcp-extension/manifest.json', 'utf8');
  await writeFile('public/mcp/ata-sacramental-client.mjs', client);
  await writeFile('public/mcp/ata-sacramental.mcpb', zipSync({ 'manifest.json': strToU8(manifest), 'server/index.mjs': client }));
}

await buildMcpClient();
