// Packs furniture shapes for the page: one small file per piece in public/data/shapes/, compressed with meshopt and gzip.
//   node scripts/pack-shapes.mjs items_seating.json ...     files of { piece id: base64 of its buffers }, laid out as `geo` in app.json says
// Also notes the size of every shape and picture in app.json, for the progress bar.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder as enc } from 'meshoptimizer/encoder';
import { streams } from '../src/shapes.js';

const data = fileURLToPath(new URL('../public/data/', import.meta.url)), app = JSON.parse(readFileSync(`${data}app.json`));
await enc.ready;
mkdirSync(`${data}shapes`, { recursive: true });
for (const file of process.argv.slice(2)) for (const [id, text] of Object.entries(JSON.parse(readFileSync(file)))) {
  const raw = Buffer.from(text, 'base64'), parts = streams(app.items[id].geo).map(({ at, count, size, index }) => {
    const bytes = new Uint8Array(raw.subarray(at, at + count * size));
    return index ? enc.encodeIndexBuffer(bytes, count, size) : enc.encodeVertexBuffer(bytes, count, size);
  });
  writeFileSync(`${data}shapes/${id}.shape`, gzipSync(Buffer.concat([Buffer.from(Uint32Array.from(parts, (p) => p.length).buffer), ...parts]), { level: 9 }));
}
app.sizes = {};
for (const dir of ['shapes', 'tex']) for (const f of readdirSync(data + dir).sort()) app.sizes[`${dir}/${f}`] = statSync(`${data}${dir}/${f}`).size;
delete app.packs;
for (const item of Object.values(app.items)) delete item.pack;
for (const f of Object.values(app.finishes)) delete f.pack;
writeFileSync(`${data}app.json`, JSON.stringify(app));
