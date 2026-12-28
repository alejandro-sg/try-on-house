// Works out the light of the sample house ahead of time: public/data/light.json.
// Run it (npm run bake-light) after changing EXAMPLE in src/plan/plan.js, the walls it builds, or the default finishes.
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await esbuild.build({
  stdin: { resolveDir: root, contents: `export { cleanPlan, EXAMPLE } from './src/plan/plan.js'; export { buildHouse } from './src/plan/build.js'; export { bakeHouse, packLight } from './src/plan/bake.js';` },
  alias: { 'house-kit': `${root}src/kit/index.js` }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'warning',
});
const { cleanPlan, EXAMPLE, buildHouse, bakeHouse, packLight } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const app = JSON.parse(readFileSync(`${root}public/data/app.json`));
const house = buildHouse({ ...cleanPlan(EXAMPLE).plan, example: true }, app.finishes);
const light = packLight(house, await bakeHouse(house, { wasm: readFileSync(`${root}public/data/trace.wasm`), rays: Number(process.env.RAYS) || 128, around: 160, bounces: 4 }));
writeFileSync(`${root}public/data/light.json`, JSON.stringify(Buffer.from(light).toString('base64')));
console.log(`light.json: ${light.length} bytes`);
