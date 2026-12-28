// The light of a house: the Rust ray tracer and its stand-in agree, and nothing is left dark.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { outputFiles } = await esbuild.build({
  stdin: { resolveDir: root, contents: `export { cleanPlan } from './src/plan/plan.js'; export { buildHouse } from './src/plan/build.js'; export { bakeHouse } from './src/plan/bake.js'; export { createTracer } from './src/plan/trace.js';` },
  alias: { 'house-kit': `${root}src/kit/index.js` }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'error',
});
const { cleanPlan, buildHouse, bakeHouse, createTracer } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const wasm = readFileSync(`${root}public/data/trace.wasm`), { finishes } = JSON.parse(readFileSync(`${root}public/data/app.json`));
const plan = cleanPlan(JSON.parse(readFileSync(`${root}test/plans/two.json`))).plan;

test('rays: a wall, its back, too far, past it, through a seam, and an empty house', async () => {
  const square = [Float32Array.of(0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0), Uint32Array.of(0, 1, 2, 0, 2, 3)];
  for (const bytes of [wasm, null]) {
    const t = await createTracer(...square, bytes);
    assert.equal(t.first([1.5, 0.5, 3], [0, 0, -1]), 0); assert.equal(t.distance, 3);
    assert.equal(t.first([0.5, 1.5, -3], [0, 0, 1]), 1);
    assert.equal(t.first([1.5, 0.5, 3], [0, 0, -1], 2.9), -1);
    assert.equal(t.first([2.5, 0.5, 3], [0, 0, -1]), -1);
    assert.notEqual(t.first([1, 1, 3], [0, 0, -1]), -1);
  }
  assert.equal((await createTracer(new Float32Array(0), new Uint32Array(0), wasm)).first([0, 0, 0], [0, 0, 1]), -1);
});

test('a two-storey house is lit the same by both', async () => {
  const lit = async (bytes) => { const h = buildHouse(plan, finishes); const p = await bakeHouse(h, { rays: 8, around: 12, wasm: bytes }); return [...h.meshes.filter((m) => m.vl).map((m) => m.vl), p.probes || p]; };
  const [a, b] = [await lit(wasm), await lit(null)];
  let sum = 0, off = 0, n = 0;
  a.forEach((x, k) => x.forEach((v, i) => { sum += v; off += Math.abs(v - b[k][i]); n++; }));
  assert.ok(n > 10000 && sum / n > 5, `mean ${sum / n} of ${n}`);
  assert.ok(off / n < 1.5, `they differ by ${off / n} of 255 on average`);
});
