// Bundles src/ and copies public/ into dist/, a folder of plain static files.
//   node scripts/build.mjs            one build
//   node scripts/build.mjs --watch    rebuild when src/ changes
import * as esbuild from 'esbuild';
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), watch = process.argv.includes('--watch');
rmSync(`${root}dist`, { recursive: true, force: true });
cpSync(`${root}public`, `${root}dist`, { recursive: true });

const options = {
  absWorkingDir: root,
  entryPoints: ['src/main.js'],
  alias: { 'house-kit': './src/kit/index.js' },
  bundle: true, splitting: true, format: 'esm', target: 'es2020',
  minify: !watch, sourcemap: watch, legalComments: 'linked',
  entryNames: 'app', chunkNames: 'chunk-[hash]', outdir: 'dist', logLevel: 'info',
};
if (watch) await (await esbuild.context(options)).watch();
else await esbuild.build(options);
