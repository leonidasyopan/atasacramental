import { build } from 'esbuild';

await build({ entryPoints: ['server/mcp/index.js'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: 'dist-mcp/index.js', target: 'node24' });
