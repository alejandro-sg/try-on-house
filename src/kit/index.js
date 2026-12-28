/* Invented pieces ("kit"): small JSON lists of parts turned into geometry.
   A spec is metres, y up, front = +z. Origin: floor = centre of the base, wall = centre of the back, ceiling = top. */
import * as T from 'three';
import { KIT_ITEMS as LOOSE } from './pieces.js';
import { BUILTIN, BUILTIN_STYLES as BUILT_STYLES } from './builtin.js';
import { FITTED, FITTED_STYLES, fittedSpec, cleanFitted } from './fitted.js';
export { FINISHES as FITTED_FINISHES, FITTED_FINISH_NAMES, FITTED_KINDS } from './fitted.js';
export const BUILTIN_STYLES = Object.fromEntries([...new Set([...Object.keys(BUILT_STYLES), ...Object.keys(FITTED_STYLES)])].map((k) => [k, { ...BUILT_STYLES[k], ...FITTED_STYLES[k] }]));
export const KIT_ITEMS = { ...LOOSE, ...BUILTIN, ...FITTED }; // loose things, and pieces that take the place of what is built in

const FT = 0.3048, RAD = Math.PI / 180;
/** name -> [roughness, metalness] */
export const MATERIALS = {
  matte: [0.85, 0], wood: [0.55, 0], fabric: [1, 0], metal: [0.34, 1], gloss: [0.14, 0], leather: [0.42, 0],
  plastic: [0.45, 0], leaf: [0.62, 0], glass: [0.03, 0], glow: [0.5, 0], stone: [0.82, 0], mirror: [0.03, 1], woven: [0.95, 0],
};
const SHAPES = ['box', 'cyl', 'sph', 'peb', 'tor', 'cush', 'tube', 'lathe', 'flat', 'leaves', 'blades', 'sheet', 'plane'];
const PATTERNS = ['border', 'lattice', 'stripe', 'persian', 'shapes', 'hills', 'arcs', 'lines'];
const CATS = ['Seating', 'Tables', 'Beds', 'Storage', 'Desks and music', 'Rugs', 'Lamps', 'Wall art and mirrors', 'Window coverings', 'Decor', 'Indoor plants', 'Trees', 'Shrubs and flowers', 'Planters and beds', 'Patio', 'Yard features', 'Outdoor lights', 'Structures', 'Holiday', 'Bath', 'Kitchen', 'Cabinets', 'Doors and windows', 'Built-in lights', 'Laundry', 'Fences and rails'];
const SLOT_LABELS = { main: 'Main', main2: 'Second shade', main3: 'Third shade', accent: 'Accent', legs: 'Legs', frame: 'Frame', wood: 'Wood', felt: 'Felt backing', back: 'Backing', metal: 'Metal', base: 'Metal', shade: 'Shade', front: 'Fronts', inside: 'Inside', seat: 'Seat', leaf: 'Leaves', pot: 'Pot', edge: 'Edging', border: 'Border', joint: 'Joints', dark: 'Dark stones', b: 'Second color', c: 'Third color', e: 'Accent color', a: 'Background', cover: 'Bedcover', throw: 'Throw', post: 'Posts' };
const FALLBACK = '#b9b3a8';

/* ---------- validation of untrusted specs ---------- */
const fail = (m) => { throw new Error(m); };
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i, SLOT = /^[a-z][a-z0-9_]{0,19}$/i;
const num = (v, lo, hi, dflt) => { if (v === undefined && dflt !== undefined) return dflt; if (typeof v !== 'number' || !Number.isFinite(v)) fail('A measurement is not a number.'); return Math.min(hi, Math.max(lo, v)); };
const hex = (v) => (typeof v === 'string' && HEX.test(v) ? (v.length === 4 ? '#' + [...v.slice(1)].map((c) => c + c).join('') : v).toLowerCase() : fail('Colors must be written like #a0522d.'));
const vec = (v, n, lo, hi, dflt) => { if (v === undefined && dflt) return dflt.slice(); if (!Array.isArray(v) || v.length < n) fail('A position or size is missing numbers.'); return Array.from({ length: n }, (_, i) => num(v[i], lo, hi)); };
const points = (v, n, min, max) => { if (!Array.isArray(v) || v.length < min || v.length > max) fail(`A shape needs ${min} to ${max} points.`); return v.map((q) => vec(q, n, -12, 12)); };
const SIZE = (v) => num(v, 0.005, 12);

export function cleanSpec(json) {
  let s = json;
  if (typeof s === 'string') { if (s.length > 60000) fail('That piece is too long.'); try { s = JSON.parse(s); } catch { fail('That is not a readable piece.'); } }
  if (!s || typeof s !== 'object' || Array.isArray(s)) fail('That is not a piece.');
  const name = typeof s.name === 'string' ? s.name.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 60) : '';
  if (!name) fail('The piece needs a name.');
  if (s.fitted) return fittedPiece(s, name);
  const place = ['floor', 'wall', 'ceiling'].includes(s.place ?? 'floor') ? s.place ?? 'floor' : fail('A piece goes on the floor, a wall or the ceiling.');
  if (!Array.isArray(s.parts) || !s.parts.length) fail('The piece has no parts.');
  if (s.parts.length > 80) fail('A piece can have at most 80 parts.');
  const colours = {};
  for (const [k, v] of Object.entries(s.colours && typeof s.colours === 'object' ? s.colours : {}).slice(0, 12)) if (SLOT.test(k) && !(k in Object.prototype)) colours[k] = hex(v);
  const colour = (c) => (typeof c === 'string' && c[0] === '#' ? hex(c) : typeof c === 'string' && Object.hasOwn(colours, c) ? c : fail('A part uses a color that is not listed.'));
  let nLeaves = 0, nBlades = 0, tris = 0;
  const parts = s.parts.map((p) => {
    if (!p || typeof p !== 'object') fail('A part is empty.');
    if (!SHAPES.includes(p.s)) fail(`Unknown shape. Use one of: ${SHAPES.join(', ')}.`);
    const m = p.m ?? 'matte'; if (!Object.hasOwn(MATERIALS, m)) fail(`Unknown material. Use one of: ${Object.keys(MATERIALS).join(', ')}.`);
    const o = { s: p.s, m, c: colour(p.c ?? FALLBACK) };
    if (p.p !== undefined) o.p = vec(p.p, 3, -12, 12);
    if (p.r !== undefined) o.r = vec(p.r, 3, -3600, 3600);
    if (p.k !== undefined) o.k = num(p.k, 0, 4);
    if (p.pat !== undefined) { if (p.s !== 'plane' || !PATTERNS.includes(p.pat)) fail('Patterns go on a plane and must be a known pattern.'); o.pat = p.pat; o.cols = [0, 1, 2].map((i) => colour(p.cols?.[i] ?? p.cols?.[0] ?? FALLBACK)); o.seed = Math.round(num(p.seed, 0, 9999, 1)); }
    switch (p.s) {
      case 'box': o.d = vec(p.d, 3, 0.005, 12); if (p.b !== undefined) o.b = num(p.b, 0, 1); tris += o.b > 0.015 || o.b === undefined ? 600 : 44; break;
      case 'cyl': o.d = [num(p.d?.[0], 0, 6), num(p.d?.[1], 0, 6), SIZE(p.d?.[2])]; if (p.d[3] !== undefined) o.d.push(Math.round(num(p.d[3], 3, 48))); tris += 4 * (o.d[3] || 32); break;
      case 'sph': o.d = vec(p.d, 3, 0.005, 6); tris += 720; break;
      case 'peb': o.d = vec(p.d, 3, 0.005, 6); tris += 20; break;
      case 'cush': o.d = vec(p.d, 3, 0.005, 12); tris += 520; break;
      case 'tor': o.d = [SIZE(p.d?.[0]), num(p.d?.[1], 0.002, 2), num(p.d?.[2], 1, 360, 360)]; tris += 720; break;
      case 'plane': o.d = vec(p.d, 2, 0.005, 12); tris += 2; break;
      case 'tube': o.d = [num(p.d?.[0], 0.002, 1)]; o.pts = points(p.pts, 3, 2, 32); if (p.seg !== undefined) o.seg = Math.round(num(p.seg, 4, 60)); tris += 2 * (o.seg || Math.min(60, o.pts.length * 6)) * (o.d[0] > 0.012 ? 8 : 5); break;
      case 'lathe': o.pts = points(p.pts, 2, 2, 32).map(([r, y]) => [Math.max(0, r), y]); tris += 48 * (o.pts.length - 1); break;
      case 'flat': o.d = [num(p.d?.[0], 0.005, 2)]; o.pts = points(p.pts, 2, 3, 64); if (p.sharp) o.sharp = 1; tris += o.pts.length * (o.sharp ? 16 : 100); break;
      case 'sheet': o.pts = points(p.pts, 3, 3, 4); o.pull = num(p.pull, 0, 0.5, 0.07); o.sag = num(p.sag, -1, 1, 0.06); tris += 400; break;
      case 'leaves': { o.n = Math.round(num(p.n, 1, 600, 200)); o.n = Math.min(o.n, 2400 - nLeaves); if (o.n < 1) fail('Too many leaves.'); nLeaves += o.n; o.spread3 = vec(p.spread3 ?? p.radius, 3, 0.005, 6, [0.3, 0.3, 0.3]); o.size = num(p.size, 0.005, 0.6, 0.06); o.long = num(p.long, 0.5, 4, 1.7); o.shell = num(p.shell, 0, 1, 0.55); o.seed = Math.round(num(p.seed, 0, 9999, 1)); tris += o.n * 2; break; }
      default: { o.n = Math.round(num(p.n, 1, 60, 14)); o.n = Math.min(o.n, 240 - nBlades); if (o.n < 1) fail('Too many blades.'); nBlades += o.n; o.len = num(p.len, 0.02, 4, 0.7); o.w = num(p.w, 0.002, 0.5, 0.05); o.spread = num(p.spread, 0, 2, 0.5); o.bend = num(p.bend, 0, 1.5, 0.5); o.base = num(p.base, 0, 2, 0.04); o.seed = Math.round(num(p.seed, 0, 9999, 1)); tris += o.n * 12; }
    }
    /* leaves: "r" is the cluster radius (not a rotation) */
    if (p.s === 'leaves') { o.spread3 = vec(p.r ?? p.spread3, 3, 0.005, 6, [0.3, 0.3, 0.3]); delete o.r; }
    return o;
  });
  if (tris > 60000) fail('That piece is too detailed. Use fewer or simpler parts.');
  const out = { name, place, size: vec(s.size, 3, 0.005, 12, [0.5, 0.5, 0.5]), colours, parts };
  if (s.flat) out.flat = true;
  if (s.surface) out.surface = true;
  if (s.light && typeof s.light === 'object') out.light = { y: num(s.light.y, -12, 12, 0), i: num(s.light.i, 0, 3, 1) };
  if (s.y !== undefined) out.y = num(s.y, 0, 4);
  if (CATS.includes(s.cat)) out.cat = s.cat;
  return out;
}

/** a piece built into a wall is kept as its measures only; its parts are made here. `fit`: how it was asked for {follow, cap (feet), through} */
function fittedPiece(s, name) {
  const colours = {}, q = s.fit && typeof s.fit === 'object' ? s.fit : {}, fit = { follow: ['stairs', 'steps', 'flat'].includes(q.follow) ? q.follow : 'flat', ...(q.cap !== undefined ? { cap: num(q.cap, 0.5, 12) } : {}), ...(q.through ? { through: true } : {}) };
  for (const [k, v] of Object.entries(s.colours && typeof s.colours === 'object' ? s.colours : {})) if (['front', 'frame', 'inside', 'metal', 'seat', 'light'].includes(k)) colours[k] = hex(v);
  return fittedSpec({ name, fitted: cleanFitted(s.fitted), colours, fit });
}
/** what of a spec is written into a design */
export const slim = (spec) => (spec.fitted ? { name: spec.name, place: 'recess', fitted: spec.fitted, colours: spec.colours, fit: spec.fit } : spec);

/* ---------- shapes ---------- */
function rng(seed) { let s = (seed | 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
function raw(pos, nor, idx, uv) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor || new Float32Array(pos.length), 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv || new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); return g;
}
/** a box with cut edges: 44 triangles; the shared-face normals shade as a soft bevel */
function chamferBox(w, h, d, r) {
  const half = [w / 2, h / 2, d / 2], P = [], N = [], I = [], id = {};
  for (let a = 0; a < 3; a++) for (const sa of [-1, 1]) for (const sb of [-1, 1]) for (const sc of [-1, 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3, p = [0, 0, 0], n = [0, 0, 0];
    p[a] = sa * half[a]; p[b] = sb * (half[b] - r); p[c] = sc * (half[c] - r); n[a] = sa;
    const s = [0, 0, 0]; s[a] = sa; s[b] = sb; s[c] = sc; id[a + ':' + s.join()] = P.length / 3; P.push(...p); N.push(...n);
  }
  const va = new T.Vector3(), vb = new T.Vector3(), vc = new T.Vector3();
  const tri = (i, j, k) => { va.fromArray(P, i * 3); vb.fromArray(P, j * 3).sub(va); vc.fromArray(P, k * 3).sub(va); const out = vb.cross(vc).dot(va) > 0; I.push(i, out ? j : k, out ? k : j); };
  const quad = (a, b, c, e) => { tri(a, b, c); tri(a, c, e); };
  const at = (a, s) => id[a + ':' + s.join()];
  for (let a = 0; a < 3; a++) for (const sa of [-1, 1]) { const b = (a + 1) % 3, c = (a + 2) % 3, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const s = [0, 0, 0]; s[a] = sa; s[b] = x; s[c] = y; return at(a, s); }); quad(...q); }
  for (let c = 0; c < 3; c++) for (const sa of [-1, 1]) for (const sb of [-1, 1]) { const a = (c + 1) % 3, b = (c + 2) % 3, s0 = [0, 0, 0], s1 = [0, 0, 0]; s0[a] = s1[a] = sa; s0[b] = s1[b] = sb; s0[c] = -1; s1[c] = 1; quad(at(a, s0), at(a, s1), at(b, s1), at(b, s0)); }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(at(0, [x, y, z]), at(1, [x, y, z]), at(2, [x, y, z]));
  return raw(P, N, I);
}
function box(w, h, d, r) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  if (!(r >= 0.0015)) return new T.BoxGeometry(w, h, d);
  if (r <= 0.015) return chamferBox(w, h, d, r);
  const n = r > 0.06 ? 3 : 2, g = new T.BoxGeometry(1, 1, 1, n * 2 + 1, n * 2 + 1, n * 2 + 1);
  const P = g.attributes.position, N = g.attributes.normal, half = [w / 2 - r, h / 2 - r, d / 2 - r], v = new T.Vector3();
  const step = 1 / (2 * n + 1);
  const map = (t, k) => { const i = Math.round((t + 0.5) / step); return i <= n ? [-half[k], -(1 - i / n)] : [half[k], (i - n - 1) / n]; };
  for (let i = 0; i < P.count; i++) {
    const a = map(P.getX(i), 0), b = map(P.getY(i), 1), c = map(P.getZ(i), 2);
    v.set(Math.tan(a[1] * Math.PI / 4), Math.tan(b[1] * Math.PI / 4), Math.tan(c[1] * Math.PI / 4)).normalize();
    P.setXYZ(i, a[0] + v.x * r, b[0] + v.y * r, c[0] + v.z * r); N.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
/* a rounded stone: an icosahedron (12 or 42 corners), squashed, with a lumpy outline and smooth normals */
const ICO = [0, 1].map((detail) => {
  const g = new T.IcosahedronGeometry(1, detail), p = g.attributes.position, V = [], I = [], seen = new Map();
  for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); if (!seen.has(k)) { seen.set(k, V.length); V.push([p.getX(i), p.getY(i), p.getZ(i)]); } I.push(seen.get(k)); }
  return { V, I };
});
function stone([a, b, c], fine, seed) {
  const { V, I } = ICO[fine ? 1 : 0], R = rng(seed * 2654435761 + 7), P = [], N = [], n = new T.Vector3();
  for (const [x, y, z] of V) { const k = 0.84 + 0.32 * R(); P.push(x * a * k, y * b * k, z * c * k); n.set(x / a, y / b, z / c).normalize(); N.push(n.x, n.y, n.z); }
  return raw(P, N, I.slice());
}
function cushion(w, h, d) {
  const g = new T.SphereGeometry(1, 20, 14), P = g.attributes.position, f = (x, e) => Math.sign(x) * Math.abs(x) ** e;
  for (let i = 0; i < P.count; i++) {
    const x = f(P.getX(i), 0.45), y = P.getY(i), z = f(P.getZ(i), 0.45), pinch = 1 - 0.35 * (Math.abs(x) * Math.abs(z)) ** 3;
    P.setXYZ(i, x * w / 2, f(y, 0.8) * h / 2 * pinch, z * d / 2);
  }
  g.computeVertexNormals(); return g;
}
function leaves({ n = 300, spread3, size = 0.06, seed = 1, long = 1.7, shell = 0.55, r }) {
  const rad3 = spread3 || r || [0.3, 0.3, 0.3], R = rng(seed * 7919), P = [], N = [], I = [];
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), o = new T.Vector3();
  for (let i = 0; i < n; i++) {
    const z = R() * 2 - 1, t = R() * 6.283, q = Math.sqrt(1 - z * z), k = shell + (1 - shell) * R() ** 0.5;
    o.set(q * Math.cos(t), z, q * Math.sin(t)); a.copy(o).add(c.set(R() - 0.5, R() * 0.6, R() - 0.5)).normalize();
    b.set(R() - 0.5, R() - 0.5, R() - 0.5).cross(a).normalize(); c.crossVectors(a, b).lerp(o, 0.5).normalize();
    const s = size * (0.7 + 0.6 * R()), x = o.x * rad3[0] * k, y = o.y * rad3[1] * k, w = o.z * rad3[2] * k, j = P.length / 3, h = long * 0.5;
    P.push(x, y, w, x + a.x * s * h + b.x * s * 0.5, y + a.y * s * h + b.y * s * 0.5, w + a.z * s * h + b.z * s * 0.5,
      x + a.x * s * long, y + a.y * s * long, w + a.z * s * long, x + a.x * s * h - b.x * s * 0.5, y + a.y * s * h - b.y * s * 0.5, w + a.z * s * h - b.z * s * 0.5);
    for (let m = 0; m < 4; m++) N.push(c.x, c.y, c.z);
    I.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  return raw(P, N, I);
}
function blades({ n = 14, len = 0.7, w = 0.05, spread = 0.5, bend = 0.5, seed = 1, base = 0.04 }) {
  const R = rng(seed * 104729), P = [], N = [], I = [];
  for (let i = 0; i < n; i++) {
    const t = i / n * 6.283 + R() * 0.7, l = len * (0.65 + 0.45 * R()), sp = spread * (0.35 + 0.75 * R()), dx = Math.cos(t), dz = Math.sin(t), S = 6, j = P.length / 3;
    for (let k = 0; k <= S; k++) {
      const u = k / S, out = base + sp * l * (u * (1 - bend) + bend * u * u * 1.4), y = l * (u - bend * sp * 0.75 * u * u * u), ww = w * (u < 0.35 ? 0.75 + u * 0.7 : 1 - ((u - 0.35) / 0.65) ** 1.7) * 0.5;
      for (const sgn of [-1, 1]) { P.push(dx * out - dz * ww * sgn, y, dz * out + dx * ww * sgn); N.push(-dx * 0.45 - dz * sgn * 0.3, 0.8, -dz * 0.45 + dx * sgn * 0.3); }
      if (k < S) { const q = j + k * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
  }
  return raw(P, N, I);
}
function sheet(p) { // cloth between 3 or 4 corners, edges pulled in a little, facing up
  const q = p.pts.map((v) => new T.Vector3(...v)), m = q.length === 3 ? [q[0], q[1], q[2], q[2]] : q, mid = m.reduce((a, v) => a.add(v), new T.Vector3()).multiplyScalar(1 / m.length), n = 14, P = [], I = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const u = i / n, v = j / n, a = m[0].clone().lerp(m[1], u), b = m[3].clone().lerp(m[2], u), c = a.lerp(b, v), e = (p.pull ?? 0.07) * 4 * (u * (1 - u) * (2 * v - 1) ** 2 + v * (1 - v) * (2 * u - 1) ** 2);
    c.lerp(mid, e); c.y -= (p.sag ?? 0.06) * 16 * u * (1 - u) * v * (1 - v); P.push(c.x, c.y, c.z);
    if (i < n && j < n) { const k = j * (n + 1) + i; I.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2); }
  }
  const g = raw(P, null, I); g.computeVertexNormals();
  if (g.attributes.normal.getY((n + 1) * 7 + 7) < 0) { for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]]; g.setIndex(I); g.computeVertexNormals(); }
  return g;
}
/* trusted pieces only: a flat area that follows uneven ground; tris = [[x,y,z] x 3, ...] */
function drape(p) { const P = p.tris.flat(2), I = Array.from({ length: P.length / 3 }, (_, i) => i), g = raw(P, null, I); g.computeVertexNormals(); if (p.smooth) round(g); return g; }
/* one normal for the corners that share a place */
function round(g) { const P = g.attributes.position, N = g.attributes.normal, m = new Map(); for (let i = 0; i < P.count; i++) { const k = `${P.getX(i)},${P.getY(i)},${P.getZ(i)}`, v = m.get(k) || m.set(k, new T.Vector3()).get(k); v.x += N.getX(i); v.y += N.getY(i); v.z += N.getZ(i); } for (const v of m.values()) v.normalize(); for (let i = 0; i < P.count; i++) { const v = m.get(`${P.getX(i)},${P.getY(i)},${P.getZ(i)}`); N.setXYZ(i, v.x, v.y, v.z); } }
function geometry(p, i) {
  const d = p.d || [0.3, 0.3, 0.3];
  switch (p.s) {
    case 'cyl': return new T.CylinderGeometry(d[0], d[1], d[2], d[3] || (Math.max(d[0], d[1]) > 0.06 ? 28 : 10));
    case 'sph': { const g = new T.SphereGeometry(1, 20, 14); g.scale(d[0], d[1], d[2]); return g; }
    case 'peb': return stone(d, p.fine, i + 1);
    case 'tor': return new T.TorusGeometry(d[0], d[1], 8, 32, (d[2] || 360) * RAD);
    case 'cush': return cushion(...d);
    case 'tube': { const c = new T.CatmullRomCurve3(p.pts.map((q) => new T.Vector3(...q))); return new T.TubeGeometry(c, p.seg || Math.min(48, p.pts.length * 6), d[0], d[0] > 0.012 ? 8 : 5, false); }
    case 'lathe': return new T.LatheGeometry(p.pts.map((q) => new T.Vector2(q[0], q[1])), 24);
    case 'flat': {
      const sh = new T.Shape(), pts = p.pts.map((q) => new T.Vector2(q[0], q[1]));
      sh.setFromPoints(p.sharp ? pts : new T.SplineCurve([...pts, pts[0]]).getPoints(pts.length * 7));
      const bev = Math.min(0.006, d[0] / 4);
      return new T.ExtrudeGeometry(sh, { depth: d[0], bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 1 }).translate(0, 0, -d[0] / 2);
    }
    case 'leaves': return leaves(p);
    case 'blades': return blades(p);
    case 'sheet': return sheet(p);
    case 'drape': return drape(p);
    case 'plane': return new T.PlaneGeometry(d[0], d[1]);
    default: return box(d[0], d[1], d[2] ?? d[0], p.b ?? 0.006);
  }
}

/* Patterns for art and rugs, drawn once on a small canvas (browser only). */
export function pattern(kind, cols, seed = 1) {
  const c = document.createElement('canvas'), W = c.width = 512, H = c.height = 512, x = c.getContext('2d'), R = rng(seed * 31 + 5), [a, b, e] = cols;
  x.fillStyle = a; x.fillRect(0, 0, W, H);
  if (kind === 'border') { x.strokeStyle = b; x.lineWidth = 22; x.strokeRect(34, 34, W - 68, H - 68); x.strokeStyle = e || b; x.lineWidth = 5; x.strokeRect(66, 66, W - 132, H - 132); }
  if (kind === 'lattice') { x.strokeStyle = b; x.lineWidth = 7; for (let i = -8; i < 17; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64 + 512, 512); x.moveTo(i * 64, 0); x.lineTo(i * 64 - 512, 512); x.stroke(); } }
  if (kind === 'stripe') { x.fillStyle = b; for (let i = 0; i < 8; i++) x.fillRect(i * 64, 0, 32, H); if (e) { x.fillStyle = e; for (let i = 0; i < 8; i++) x.fillRect(i * 64 + 44, 0, 6, H); } }
  if (kind === 'persian') {
    x.strokeStyle = b; x.lineWidth = 42; x.strokeRect(30, 30, W - 60, H - 60); x.strokeStyle = e; x.lineWidth = 6; x.strokeRect(60, 60, W - 120, H - 120); x.strokeRect(12, 12, W - 24, H - 24);
    x.save(); x.translate(256, 256); for (let k = 6; k > 0; k--) { x.fillStyle = [b, e, a][k % 3]; x.beginPath(); for (let i = 0; i < 16; i++) { const q = i / 16 * 6.283, r = k * 26 * (i % 2 ? 0.75 : 1); x.lineTo(Math.cos(q) * r, Math.sin(q) * r); } x.fill(); } x.restore();
  }
  if (kind === 'shapes') { for (let i = 0; i < 5; i++) { x.fillStyle = [b, e, b][i % 3]; x.beginPath(); x.ellipse(90 + R() * 330, 90 + R() * 330, 50 + R() * 110, 50 + R() * 90, R() * 3, 0, 7); x.fill(); } }
  if (kind === 'hills') { x.fillStyle = e; x.beginPath(); x.arc(340, 165, 62, 0, 7); x.fill(); for (let k = 0; k < 4; k++) { x.globalAlpha = 0.35 + k * 0.2; x.fillStyle = b; x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= 32; i++) x.lineTo(i * 16, 250 + k * 62 + Math.sin(i * 0.22 + k * 2 + seed) * 34 + Math.sin(i * 0.5 + k) * 12); x.lineTo(W, H); x.fill(); } x.globalAlpha = 1; }
  if (kind === 'arcs') { const q = [b, e, '#d9a25f', '#8d3f2b', b]; [[W * 0.5, H * 0.6, 1], [W * 0.5, H * 0.6, 0]].forEach(([cx, cy, up]) => { for (let k = 0; k < 5; k++) { x.strokeStyle = up ? q[k] : q[(k + 1) % 5]; x.lineWidth = 30; x.globalAlpha = up ? 1 : 0.38; x.beginPath(); x.ellipse(cx, cy, W * 0.42 - k * 40, (W * 0.42 - k * 40) * (up ? 1 : 0.55), 0, up ? Math.PI : 0, up ? 0 : Math.PI); x.stroke(); } }); x.globalAlpha = 1; }
  if (kind === 'lines') { x.fillStyle = b; for (let k = 0; k < 19; k++) { const q = 26 + 330 * Math.abs(Math.sin(k * 0.55) * Math.cos(k * 0.21 + 0.4)) * (0.65 + R() * 0.35); x.fillRect(58 + k * 21, 256 - q / 2, 11, q); } }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}

/* ---------- build ---------- */
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function shade(spec, x, y, z, ny, nz) { // cheap ambient occlusion
  const down = ny < -0.3 ? 0.3 : 0;
  if (spec.place === 'wall') return 1 - down - (z < 0.02 && nz < 0.5 ? 0.2 : 0);
  if (spec.place === 'recess') return 1 - down * 0.7 - 0.38 * smooth(0, Math.min(0.5, spec.fitted.d), -z);
  if (spec.place === 'ceiling') return 1 - 0.25 * smooth(-0.12, 0, y);
  if (spec.flat) return 1 - down * 0.5;
  return (0.6 + 0.4 * smooth(0, 0.4, y)) - down;
}
function merge(list, spec) {
  let nv = 0, ni = 0; for (const [g] of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), A = new Float32Array(nv), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, i = 0;
  for (const [g, mul, keepUv] of list) {
    const n = g.attributes.position.count; P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3);
    if (keepUv) U.set(g.attributes.uv.array, v * 2);
    if (g.index) for (let k = 0; k < g.index.count; k++) I[i++] = g.index.array[k] + v; else for (let k = 0; k < n; k++) I[i++] = k + v;
    for (let k = v; k < v + n; k++) {
      A[k] = Math.min(1, Math.max(0, shade(spec, P[k * 3], P[k * 3 + 1], P[k * 3 + 2], N[k * 3 + 1], N[k * 3 + 2]) * mul));
      if (keepUv) continue; // box projection in feet, matching the house textures
      const x = Math.abs(N[k * 3]), y = Math.abs(N[k * 3 + 1]), z = Math.abs(N[k * 3 + 2]), a = k * 3, f = 1 / FT;
      if (y >= x && y >= z) { U[k * 2] = P[a] * f; U[k * 2 + 1] = P[a + 2] * f; } else if (x > z) { U[k * 2] = P[a + 2] * f; U[k * 2 + 1] = P[a + 1] * f; } else { U[k * 2] = P[a] * f; U[k * 2 + 1] = P[a + 1] * f; }
    }
    v += n; g.dispose();
  }
  const o = new T.BufferGeometry();
  o.setAttribute('position', new T.BufferAttribute(P, 3)); o.setAttribute('normal', new T.BufferAttribute(N, 3)); o.setAttribute('uv', new T.BufferAttribute(U, 2)); o.setAttribute('aAO', new T.BufferAttribute(A, 1));
  o.setIndex(new T.BufferAttribute(I, 1)); o.computeBoundingBox(); o.computeBoundingSphere(); return o;
}
const keys = new WeakMap(), cache = new Map();
/** [{geo, slot, mat, color, rough, metal, pat?, cols?, seed?, k?}] — one per colour slot + material. Shared: do not dispose per placement. */
export function buildSpec(spec) {
  let key = keys.get(spec); if (!key) keys.set(spec, (key = JSON.stringify(spec)));
  if (cache.has(key)) return cache.get(key);
  const groups = new Map(), M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), one = new T.Vector3(1, 1, 1);
  const col = (c) => (typeof c === 'string' && c[0] === '#' ? c : spec.colours?.[c] || FALLBACK);
  spec.parts.forEach((p, i) => {
    let g; try { g = geometry(p, i); } catch { return; }
    const slot = typeof p.c === 'string' ? p.c : FALLBACK, mat = Object.hasOwn(MATERIALS, p.m) ? p.m : 'matte';
    E.set(...(p.s === 'leaves' ? [0, 0, 0] : (p.r || [0, 0, 0]).map((x) => x * RAD)), 'YXZ'); M.compose(new T.Vector3(...(p.p || [0, 0, 0])), Q.setFromEuler(E), one); g.applyMatrix4(M);
    const k = slot + '|' + mat + '|' + (p.pat ? i : '') + '|' + (p.k || '');
    if (!groups.has(k)) groups.set(k, { slot, mat, color: col(slot), rough: MATERIALS[mat][0], metal: MATERIALS[mat][1], ...(p.k ? { k: p.k } : {}), ...(p.pat ? { pat: p.pat, cols: (p.cols || []).slice(), seed: p.seed || 1 } : {}), list: [] });
    // a little tone difference from stone to stone
    const tone = mat === 'stone' && (p.s === 'peb' || p.s === 'cyl' || (p.s === 'box' && spec.flat)) ? 0.72 + 0.28 * (((i * 0.6180339) % 1)) : 1;
    groups.get(k).list.push([g, (p.ao ?? 1) * tone, !!p.pat]);
  });
  const out = [...groups.values()].map(({ list, ...q }) => ({ ...q, geo: merge(list, spec) }));
  cache.set(key, out);
  if (cache.size > 160) { const first = cache.keys().next().value; for (const e of cache.get(first)) e.geo.dispose(); cache.delete(first); }
  return out;
}

/** the bottom of a niche carries things: its height, and the room over it, in feet */
const shelfOf = (f) => ({ topZ: (f.z0 + 0.015) / FT, clear: (Math.min(...f.top.map((p) => p[1])) - f.z0 - 0.03) / FT });
/** a catalogue entry in the app's format (feet; item axes x right, y back, z up) */
export function specDef(id, spec) {
  const built = buildSpec(spec), bb = new T.Box3(); let tris = 0;
  for (const e of built) { bb.union(e.geo.boundingBox); tris += e.geo.index.count / 3; }
  if (bb.isEmpty()) bb.set(new T.Vector3(-0.1, 0, -0.1), new T.Vector3(0.1, 0.2, 0.1));
  const r = (v) => Math.round(v / FT * 1000) / 1000;
  const lo = [r(bb.min.x), r(-bb.max.z), r(bb.min.y)], hi = [r(bb.max.x), r(-bb.min.z), r(bb.max.y)];
  const tints = {}; for (const p of spec.parts) for (const s of p.pat ? [p.c, ...(p.cols || [])] : [p.c]) if (typeof s === 'string' && s[0] !== '#') tints[s] = SLOT_LABELS[s] || s[0].toUpperCase() + s.slice(1);
  const strip = spec.fitted && (spec.parts || []).find((q) => q.c === 'light'), lamp = spec.light?.i && (strip || !spec.fitted) ? [{ at: strip ? [r(strip.p[0]), r(spec.size[2] * 0.4), r(strip.p[1] - 0.12)] : [0, spec.place === 'wall' ? r(-(spec.size[2] + 0.02)) : 0, r(spec.light.y)], lm: Math.round(Math.min(1500, spec.light.i * 800)), k: 2700, r: spec.light.i < 0.5 ? 6 : 14, spot: null }] : null;
  return {
    label: spec.name, cat: spec.cat || (spec.place === 'ceiling' ? 'Lamps' : spec.place === 'wall' ? 'Wall art and mirrors' : 'Decor'), tints,
    attach: spec.place === 'recess' ? 'wall' : spec.place, ...(spec.fitted ? { recess: true, topMap: null, ...shelfOf(spec.fitted) } : {}), where: spec.where || 'both', lamp, surface: !!spec.surface || !!spec.fitted && spec.fitted.style === 'niche' && !spec.fitted.shelves, flat: !!spec.flat,
    wall_z: spec.place === 'wall' ? Math.round((spec.y ?? 1.5) / FT * 100) / 100 : null,
    note: spec.note || '', pick: spec.pick !== false, lo, hi, ...(spec.flat ? { aoTried: true } : {}), // flat pieces get no contact blob
    tris: Math.round(tris), ao: [lo[0] - 1, lo[1] - 1, hi[0] + 1, hi[1] + 1], src: 'kit', spec, ...(spec.role ? { role: spec.role } : {}),
  };
}
