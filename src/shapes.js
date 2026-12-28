/* The shapes of catalogue pieces: one file each, made by scripts/pack-shapes.mjs, unpacked with meshopt. */
import { get } from './net.js';

/** the buffers of a piece in file order; `geo` is its entry in app.json */
export const streams = (geo) => geo.prims.flatMap((m) => [
  { at: m.p, count: m.nv, size: 8 }, { at: m.n, count: m.nv, size: 4 }, ...(m.uv === undefined ? [] : [{ at: m.uv, count: m.nv, size: 8 }]),
  { at: m.i, count: m.ni, size: m.nv > 65535 ? 4 : 2, index: true },
]);

async function gunzip(bytes) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes; // the host has already unzipped it
  if (typeof DecompressionStream === 'function') return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return (await import('fflate')).gunzipSync(bytes);
}

const files = new Map();
/** the packed file of a piece; asking early only fetches it early */
export function fetchShape(base, id, onBytes) {
  if (!files.has(id)) files.set(id, get(`${base}shapes/${id}.shape`, onBytes).catch((e) => { files.delete(id); throw e; }));
  return files.get(id);
}
/** one buffer with everything in it, laid out as `geo` says */
export async function loadShape(base, id, geo) {
  const [file, { MeshoptDecoder: dec }] = await Promise.all([fetchShape(base, id), import('meshoptimizer/decoder')]);
  const bytes = await gunzip(new Uint8Array(file)); await dec.ready; files.delete(id);
  const list = streams(geo), lengths = new Uint32Array(bytes.slice(0, list.length * 4).buffer), out = new Uint8Array(Math.max(...list.map((s) => s.at + s.count * s.size)));
  let from = list.length * 4;
  list.forEach((s, i) => { const part = bytes.subarray(from, from += lengths[i]), to = out.subarray(s.at, s.at + s.count * s.size); if (s.index) dec.decodeIndexBuffer(to, s.count, s.size, part); else dec.decodeVertexBuffer(to, s.count, s.size, part); });
  return out.buffer;
}
