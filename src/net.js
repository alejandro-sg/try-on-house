/* Fetching, packs and image decoding. No blob: URLs anywhere (strict CSP). */
export async function get(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  if (!res.body || !onBytes) return res.arrayBuffer();
  const reader = res.body.getReader(), chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); n += value.length; onBytes(n);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out.buffer;
}
const bytesOf = (b64) => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64); const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; };
/** a JSON file with bytes as base64 text, or several under their names. Public pages serve pictures and JSON to every visitor, but not .bin files. */
export async function getBytes(url) { return bytesOf(JSON.parse(new TextDecoder().decode(await get(url)))); }
/** The pack `name`: pictures one by one from tex/ when `pictures` lists them, otherwise shapes from one JSON file */
export async function getPack(base, name, pictures, onBytes) {
  const got = new Map();
  if (pictures) {
    const sums = {};
    await Promise.all(pictures.map(async (n) => { const url = `${base}tex/${n}`, more = onBytes && ((k) => { sums[n] = k; onBytes(Object.values(sums).reduce((a, b) => a + b, 0)); }); got.set(n, new Uint8Array(await get(url, more).catch(() => get(url, more)))); })); // many small files: one hiccup is not a missing house
  } else for (const [n, text] of Object.entries(JSON.parse(new TextDecoder().decode(await get(`${base}${name}.json`, onBytes))))) got.set(n, bytesOf(text));
  return { names: [...got.keys()], has: (n) => got.has(n), get: (n) => got.get(n).slice().buffer, view: (n) => got.get(n) };
}
/* Textures are decoded upside down for WebGL by the browser. Some Safari versions take the option and do nothing with it,
 * so one tiny picture is decoded first to see; where the flip did not happen the picture is turned on a canvas instead. */
let flips = null;
function flipWorks() {
  if (!flips) flips = (async () => {
    try {
      const c = document.createElement('canvas'); c.width = 1; c.height = 2; const g = c.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, 1, 1); g.fillStyle = '#0000ff'; g.fillRect(0, 1, 1, 1);
      const url = c.toDataURL('image/png'), bin = atob(url.slice(url.indexOf(',') + 1)), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bm = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const d = document.createElement('canvas'); d.width = 1; d.height = 2; const k = d.getContext('2d'); k.drawImage(bm, 0, 0);
      return k.getImageData(0, 0, 1, 1).data[2] > 128; // blue on top: it was flipped
    } catch (e) { return false; }
  })();
  return flips;
}
export async function decodeImage(bytes, name = '.webp') {
  const type = name.endsWith('.png') ? 'image/png' : 'image/webp', blob = new Blob([bytes], { type });
  if (await flipWorks()) return createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const bm = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
  const g = c.getContext('2d'); g.translate(0, bm.height); g.scale(1, -1); g.drawImage(bm, 0, 0); if (bm.close) bm.close();
  return c;
}
