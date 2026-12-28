/* Pieces the library has no good equal of (metres, y up, front = +z). */
import { MIDCENTURY } from './midcentury.js';
import { FURNITURE } from './furniture.js';

const B = (w, h, d, x, y, z, c, m = 'matte', o) => ({ s: 'box', d: [w, h, d], p: [x, y, z], c, m, ...o });
const C = (r1, r2, h, x, y, z, c, m = 'matte', o) => ({ s: 'cyl', d: [r1, r2, h], p: [x, y, z], c, m, ...o });
const S = (a, b, d, x, y, z, c, m = 'matte', o) => ({ s: 'sph', d: [a, b, d], p: [x, y, z], c, m, ...o });
const K = (w, h, d, x, y, z, c, o) => ({ s: 'cush', d: [w, h, d], p: [x, y, z], c, m: 'fabric', ...o });
const U = (pts, r, c, m = 'metal', o) => ({ s: 'tube', d: [r], pts, c, m, ...o });
const L = (pts, c, m = 'matte', o) => ({ s: 'lathe', pts, c, m, ...o });
const O = (r, t, x, y, z, c, m = 'metal', o) => ({ s: 'tor', d: [r, t], p: [x, y, z], c, m, ...o });
const four = (w, d, f) => [[-w, -d], [w, -d], [-w, d], [w, d]].map(([x, z]) => f(x, z)).flat();
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
const INK = '#1b1c1e', STEEL = '#9a9b9c', BRASS = '#b08a4a';

const sofa = (w, seats) => [
  B(w, 0.2, 0.9, 0, 0.23, 0, 'main', 'fabric', { b: 0.05 }), B(w, 0.5, 0.2, 0, 0.55, -0.37, 'main', 'fabric', { b: 0.08 }),
  B(0.18, 0.46, 0.92, -w / 2 + 0.09, 0.37, 0, 'main', 'fabric', { b: 0.07 }), B(0.18, 0.46, 0.92, w / 2 - 0.09, 0.37, 0, 'main', 'fabric', { b: 0.07 }),
  ...range(seats, (i) => { const s = (w - 0.4) / seats, x = -w / 2 + 0.2 + s * (i + 0.5); return [B(s - 0.01, 0.17, 0.68, x, 0.41, 0.08, 'main', 'fabric', { b: 0.06 }), B(s - 0.03, 0.4, 0.18, x, 0.66, -0.2, 'main', 'fabric', { b: 0.08, r: [-12, 0, 0] })]; }),
  K(0.45, 0.17, 0.45, -w / 2 + 0.42, 0.66, 0.02, 'accent', { r: [62, 18, 0] }), ...four(w / 2 - 0.12, 0.36, (x, z) => C(0.022, 0.016, 0.14, x, 0.07, z, 'legs', 'wood'))];
const pot = (r, h, c = 'pot') => [L([[0, 0], [r * 0.72, 0], [r, h], [r * 0.92, h], [r * 0.88, h - 0.04], [0, h - 0.04]], c, 'stone'), C(r * 0.88, r * 0.88, 0.01, 0, h - 0.035, 0, '#2c2118')];
const bed = (w) => [
  B(w + 0.1, 0.24, 2.1, 0, 0.23, 0, 'frame', 'wood', { b: 0.02 }), B(w + 0.14, 1.12, 0.09, 0, 0.6, -1.08, 'frame', 'fabric', { b: 0.04 }), B(w, 0.26, 2, 0, 0.46, 0, '#f3f0e9', 'fabric', { b: 0.09 }),
  B(w + 0.06, 0.13, 1.42, 0, 0.57, 0.31, 'cover', 'fabric', { b: 0.06 }), B(w + 0.08, 0.1, 0.5, 0, 0.62, 0.72, 'throw', 'woven', { b: 0.045 }),
  ...[-1, 1].flatMap((s) => [K(w * 0.42, 0.2, 0.46, s * w * 0.24, 0.72, -0.72, '#f7f5ef', { r: [28, 0, 0] }), K(0.42, 0.17, 0.42, s * w * 0.2, 0.79, -0.5, 'throw', { r: [48, s * 6, 0] })]), ...four(w / 2, 0.95, (x, z) => C(0.03, 0.025, 0.12, x, 0.06, z, 'frame', 'wood'))];
const console_ = (w, h, d, doors) => [B(w, h - 0.16, d, 0, 0.16 + (h - 0.16) / 2, 0, 'wood', 'wood', { b: 0.01 }), ...range(doors, (i) => { const s = w / doors, x = -w / 2 + s * (i + 0.5); return [B(s - 0.016, h - 0.2, 0.018, x, 0.16 + (h - 0.16) / 2, d / 2 + 0.004, 'wood', 'wood', { b: 0.004 }), ...range(Math.floor((s - 0.05) / 0.03), (j) => B(0.012, h - 0.23, 0.01, -s / 2 + 0.03 + j * 0.03 + x, 0.16 + (h - 0.16) / 2, d / 2 + 0.015, 'wood', 'wood', { b: 0.003 }))]; }), ...four(w / 2 - 0.1, d / 2 - 0.07, (x, z) => C(0.018, 0.012, 0.17, x, 0.085, z, 'legs', 'metal'))];
// Large grey pavers laid in staggered courses inside a dark border, on a dark base that shows as joints
const paving = (W, D, h, seed = 3) => { const b = 0.2, out = [B(W, h - 0.012, D, 0, (h - 0.012) / 2, 0, 'joint', 'stone', { b: 0, ao: 0.55 })], n = (t) => Math.max(1, Math.round(t)), g = 0.008, put = (x0, z0, w, d, c) => out.push(B(w - g, 0.03, d - g, x0 + w / 2, h - 0.015, z0 + d / 2, c, 'stone', { b: 0.008 }));
  const nx = n(W / 0.4), nz = n((D - 2 * b) / 0.4); for (let i = 0; i < nx; i++) for (const z of [-D / 2, D / 2 - b]) put(-W / 2 + i * W / nx, z, W / nx, b, 'border'); for (let i = 0; i < nz; i++) for (const x of [-W / 2, W / 2 - b]) put(x, -D / 2 + b + i * (D - 2 * b) / nz, b, (D - 2 * b) / nz, 'border');
  const iw = W - 2 * b, id = D - 2 * b, rows = n(id / 0.5); let k = seed; for (let r = 0; r < rows; r++) { const rd = id / rows; let x = 0; while (x < iw - 0.01) { let w = [0.9, 0.6, 0.75, 0.45][(k * 7 + r * 3) % 4]; if (iw - x - w < 0.3) w = iw - x; put(-iw / 2 + x, -id / 2 + r * rd, w, rd, ['main', 'main2', 'main', 'main3'][(k * 5 + r) % 4]); x += w; k++; } } return out; };
// Hexagon stones on one honeycomb grid, kept where they fall within the path's width of a smooth line through the points. The origin is given so neighbouring sections line up.
const hexes = (line, [ox, oz], w = 1.02, from = 0, to = 1) => { const P = line.map(([x, z]) => [x, z]), at = (t) => { const n = P.length - 1, i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i, q = [P[Math.max(0, i - 1)], P[i], P[i + 1], P[Math.min(n, i + 2)]]; return [0, 1].map((a) => 0.5 * (2 * q[1][a] + (q[2][a] - q[0][a]) * f + (2 * q[0][a] - 5 * q[1][a] + 4 * q[2][a] - q[3][a]) * f * f + (3 * q[1][a] - q[0][a] - 3 * q[2][a] + q[3][a]) * f ** 3)); };
  const C_ = Array.from({ length: 401 }, (_, i) => at(i / 400)), px = 0.47, pz = px * 0.866, xs = C_.map((c) => c[0]), zs = C_.map((c) => c[1]), out = [];
  for (let r = Math.floor(Math.min(...zs) / pz) - 3; r * pz < Math.max(...zs) + 1; r++) for (let c = Math.floor(Math.min(...xs) / px) - 3; c * px < Math.max(...xs) + 1; c++) { const x = (c + (r & 1) / 2) * px, z = r * pz; let b = 9, k = 0; C_.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - z); if (d < b) { b = d; k = i; } }); if (b > w / 2 || k / 400 < from || k / 400 >= to) continue; const n = Math.abs(r * 7 + c * 13 + r * c); out.push({ s: 'cyl', d: [0.246, 0.259, 0.07, 6], p: [x - ox, 0.03, z - oz], c: ['main', 'main2', 'main', 'main3', 'main', 'dark', 'main2'][n % 7], m: 'stone' }); } return out; };
const HEX = { main: '#b5b2ab', main2: '#a09e98', main3: '#c6c2b9', dark: '#77777a' };
const GREY = { main: '#b5b2ab', main2: '#a5a39d', main3: '#c3c0b8', border: '#5b5c5c', joint: '#4a4844' };
const STUDIO = [
  { id: 'loveseat', name: 'Loveseat', cat: 'Seating', size: [1.55, 0.85, 0.92], colours: { main: '#c9bda8', accent: '#7a4a38', legs: '#3b2a1e' }, parts: sofa(1.55, 2) },
  { id: 'twin', name: 'Twin bed', cat: 'Bedroom', size: [1.1, 1.16, 2.1], colours: { frame: '#c8a475', cover: '#e8e8e4', throw: '#3f5d73' }, parts: bed(0.97) },
  { id: 'sideboard', name: 'Sideboard', cat: 'Storage', size: [1.5, 0.82, 0.44], colours: { wood: '#c39a68', legs: INK }, parts: console_(1.5, 0.82, 0.44, 3) },
  { id: 'paper', name: 'Paper lantern pendant', cat: 'Lamps', place: 'ceiling', size: [0.55, 1.1, 0.55], light: { y: -0.85, i: 1.1 }, colours: { shade: '#f6efdf' }, parts: [U([[0, 0, 0], [0, -0.6, 0]], 0.004, INK), S(0.275, 0.25, 0.275, 0, -0.85, 0, 'shade', 'glow', { k: 1.1 }), ...range(7, (i) => O(0.277 * Math.sqrt(1 - ((i - 3) / 4) ** 2), 0.002, 0, -0.85 + (i - 3) * 0.0625, 0, '#cfc4ab', 'matte', { r: [90, 0, 0] }))] },
  { id: 'linear', name: 'Linear pendant', cat: 'Lamps', place: 'ceiling', size: [1.3, 1.2, 0.08], light: { y: -1.2, i: 1.3 }, colours: { base: INK }, parts: [U([[-0.45, 0, 0], [-0.45, -1.12, 0]], 0.003, 'base'), U([[0.45, 0, 0], [0.45, -1.12, 0]], 0.003, 'base'), B(1.3, 0.05, 0.06, 0, -1.14, 0, 'base', 'metal'), B(1.26, 0.012, 0.04, 0, -1.17, 0, '#fff1d6', 'glow', { k: 2.4 })] },
  { id: 'slats', name: 'Wood slat panel', cat: 'Walls', place: 'wall', y: 1.2, size: [1.2, 2.4, 0.05], colours: { wood: '#a5764a', back: '#1f1d1b' }, parts: [B(1.2, 2.4, 0.012, 0, 0, 0.006, 'back'), ...range(24, (i) => B(0.03, 2.4, 0.03, -0.575 + i * 0.05, 0, 0.026, 'wood', 'wood', { b: 0.003 }))] },
  ...[['slat2', 'Teak acoustic slats, 4 x 4 ft', 1.2, 1.2, 1.35], ['slat6', 'Teak acoustic slat wall, 6 x 7.5 ft', 1.8, 2.25, 1.285, [-0.71, -0.89]]].map(([id, name, w, h, y, o]) => ({ id, name, cat: 'Walls', place: 'wall', y, size: [w, h, 0.03], colours: { wood: '#a86f42', felt: '#17171a' }, parts: [B(w, h, 0.009, 0, 0, 0.0045, 'felt', 'fabric', { b: 0, ao: 0.45 }), ...range(Math.round(w / 0.04), (i) => { const x = -w / 2 + 0.02 + i * 0.04; if (o && Math.abs(x - o[0]) < 0.055) { const a = o[1] - 0.075, b = o[1] + 0.075; return [B(0.027, a + h / 2, 0.012, x, (a - h / 2) / 2, 0.015, 'wood', 'wood', { b: 0 }), B(0.027, h / 2 - b, 0.012, x, (b + h / 2) / 2, 0.015, 'wood', 'wood', { b: 0 })]; } return B(0.027, h, 0.012, x, 0, 0.015, 'wood', 'wood', { b: 0.003 }); }), ...(o ? [B(0.075, 0.12, 0.006, o[0], o[1], 0.012, '#f0efea', 'plastic', { b: 0.002 }), ...[-0.022, 0.022].map((d) => B(0.034, 0.028, 0.002, o[0], o[1] + d, 0.0155, '#dcdbd5', 'plastic', { b: 0 }))] : [])] })),
  { id: 'art_sound', name: 'Acoustic art panel, sound arcs', cat: 'Walls', place: 'wall', y: 1.5, size: [0.95, 1.2, 0.055], colours: { a: '#ece2d0', b: '#2f5257', e: '#b85f3c', frame: '#8a5a36' }, parts: [B(0.95, 1.2, 0.045, 0, 0, 0.0225, 'frame', 'wood', { b: 0.002 }), { s: 'plane', d: [0.915, 1.165], p: [0, 0, 0.0465], c: '#ffffff', m: 'fabric', pat: 'arcs', cols: ['a', 'b', 'e'], seed: 3 }] },
  { id: 'shelf_vinyl', name: 'Teak shelf with records and plant', cat: 'Walls', place: 'wall', y: 1.42, size: [1, 0.36, 0.26], colours: { wood: '#a86f42', leaf: '#4d7a45', pot: '#e4ddd0' }, parts: [B(1, 0.035, 0.25, 0, 0, 0.125, 'wood', 'wood', { b: 0.003 }), ...range(9, (i) => B(0.011, 0.31, 0.24, -0.44 + i * 0.0145, 0.173, 0.125, ['#2f5257', '#d9cdb6', '#b85f3c', '#1f2224', '#c9a15a', '#ece2d0', '#5a3a48', '#33433a', '#9a9891'][i], 'matte', { b: 0 })), L([[0, 0], [0.05, 0], [0.06, 0.09], [0.054, 0.095]], 'pot', 'stone', { p: [0.36, 0.018, 0.125] }), { s: 'leaves', n: 90, r: [0.1, 0.075, 0.09], size: 0.045, p: [0.36, 0.16, 0.16], c: 'leaf', m: 'leaf' }] },
  { id: 'shelf_small', name: 'Teak shelf with small print', cat: 'Walls', place: 'wall', y: 1.86, size: [0.7, 0.3, 0.22], colours: { wood: '#a86f42', a: '#1d2226', b: '#e8e2d2', e: '#ffffff' }, parts: [B(0.7, 0.035, 0.21, 0, 0, 0.105, 'wood', 'wood', { b: 0.003 }), B(0.2, 0.26, 0.014, -0.16, 0.147, 0.045, '#8a5a36', 'wood', { r: [-7, 0, 0], b: 0 }), { s: 'plane', d: [0.18, 0.24], p: [-0.16, 0.148, 0.0535], r: [-7, 0, 0], c: '#ffffff', m: 'matte', pat: 'lines', cols: ['a', 'b', 'e'], seed: 5 }, L([[0, 0], [0.038, 0], [0.052, 0.05], [0.03, 0.11], [0.018, 0.13], [0.022, 0.145]], '#b85f3c', 'stone', { p: [0.17, 0.018, 0.1] })] },
  { id: 'pothos', name: 'Hanging pothos', cat: 'Plants', place: 'ceiling', size: [0.5, 1.3, 0.5], colours: { pot: '#e4ddcf', leaf: '#6d9a47' }, parts: [...[0, 2.1, 4.2].map((a) => U([[0, 0, 0], [Math.cos(a) * 0.13, -0.55, Math.sin(a) * 0.13]], 0.004, '#cbb999', 'fabric')), ...pot(0.14, 0.17).map((p) => ({ ...p, p: [0, (p.p?.[1] || 0) - 0.7, 0] })), { s: 'leaves', n: 150, r: [0.2, 0.1, 0.2], size: 0.06, long: 1.2, p: [0, -0.52, 0], c: 'leaf', m: 'leaf' }, ...range(5, (i) => ({ s: 'leaves', n: 26, r: [0.03, 0.3, 0.03], size: 0.055, long: 1.2, shell: 0.1, p: [Math.cos(i * 1.26) * 0.17, -0.85, Math.sin(i * 1.26) * 0.17], c: 'leaf', m: 'leaf', seed: i + 9 }))] },
  { id: 'mulchbed', name: 'Mulch bed', cat: 'Garden', flat: true, size: [2.4, 0.06, 1.1], colours: { main: '#3a281c', edge: '#8e877b' }, parts: [{ s: 'flat', d: [0.05], pts: range(14, (i) => [[Math.cos(i / 14 * 6.283) * (1.18 + 0.06 * Math.sin(i * 2.3)), Math.sin(i / 14 * 6.283) * (0.52 + 0.04 * Math.cos(i * 3.1))]]), p: [0, 0.03, 0], r: [90, 0, 0], c: 'main', m: 'stone' }] },
  { id: 'patioset', name: 'Outdoor sofa', cat: 'Outdoor', size: [1.9, 0.75, 0.82], colours: { main: '#e3ddcf', frame: '#9a6f47' }, parts: [B(1.9, 0.06, 0.8, 0, 0.28, 0, 'frame', 'wood'), B(1.9, 0.34, 0.05, 0, 0.5, -0.38, 'frame', 'wood'), ...[-0.93, 0.93].map((x) => B(0.05, 0.3, 0.8, x, 0.46, 0, 'frame', 'wood')), ...[-0.45, 0.45].flatMap((x) => [B(0.88, 0.14, 0.7, x, 0.38, 0.03, 'main', 'fabric', { b: 0.05 }), B(0.86, 0.38, 0.14, x, 0.6, -0.26, 'main', 'fabric', { b: 0.05, r: [-10, 0, 0] })]), ...four(0.88, 0.34, (x, z) => B(0.06, 0.26, 0.06, x, 0.13, z, 'frame', 'wood'))] },
  { id: 'pavers', name: 'Paver pad', cat: 'Outdoor', flat: true, size: [3, 0.05, 3], colours: { main: '#b9b2a4' }, parts: range(25, (i) => B(0.58, 0.05, 0.58, -1.2 + (i % 5) * 0.6, 0.03, -1.2 + Math.floor(i / 5) * 0.6, 'main', 'stone', { b: 0.008 })) },
  { id: 'patio17', name: 'Large paver patio', cat: 'Outdoor', flat: true, size: [5.1, 0.09, 4.4], colours: GREY, parts: paving(5.1, 4.4, 0.088) },
  { id: 'patio12', name: 'Medium paver patio', cat: 'Outdoor', flat: true, size: [3.7, 0.09, 3.7], colours: GREY, parts: paving(3.7, 3.7, 0.088, 5) },
  { id: 'padsmall', name: 'Small paver pad', cat: 'Outdoor', flat: true, size: [1.8, 0.09, 1.5], colours: GREY, parts: paving(1.8, 1.5, 0.075, 2) },
  { id: 'hexpath', name: 'Hexagon stone path, 8 ft', cat: 'Outdoor', flat: true, size: [2.85, 0.04, 1.3], colours: HEX, parts: hexes([[-1.05, 0], [0, 0], [1.05, 0]], [-0.235, 0]) },
  { id: 'gravel', name: 'Dark gravel strip', cat: 'Outdoor', flat: true, size: [4.4, 0.06, 0.4], colours: { main: '#38383a', edge: '#6d6e6e' }, parts: [B(4.4, 0.05, 0.4, 0, 0.025, 0, 'main', 'stone', { b: 0 }), B(4.4, 0.065, 0.03, 0, 0.032, 0.2, 'edge', 'metal', { b: 0 }), ...range(440, (i) => ({ s: 'peb', d: [0.031, 0.018, 0.025], p: [-2.15 + ((i * 0.6180339) % 1) * 4.3, 0.052, -0.17 + ((i * 0.7548776) % 1) * 0.33], r: [0, i * 47, 0], c: ['#4a4a4c', '#2a2a2c', '#5a5a5c'][i % 3], m: 'stone' }))] },
  { id: 'stoneband', name: 'River stone border', cat: 'Garden', flat: true, size: [3, 0.1, 0.75], colours: { main: '#cfc6b3', b: '#b3aa99', c: '#8f8a80', edge: '#4c4a46' }, parts: [B(3, 0.045, 0.75, 0, 0.022, 0, 'c', 'stone', { b: 0 }), B(3, 0.07, 0.025, 0, 0.035, 0.375, 'edge', 'metal', { b: 0 }), ...range(430, (i) => { const k = 0.7 + ((i * 0.317) % 1) * 0.75; return { s: 'peb', d: [0.056 * k, 0.03 * k, 0.044 * k], p: [-1.46 + ((i * 0.6180339) % 1) * 2.92, 0.05, -0.33 + ((i * 0.7548776) % 1) * 0.65], r: [(i * 13) % 20, i * 67, (i * 7) % 18], c: ['main', 'b', 'main', 'c', 'b'][i % 5], m: 'stone' }; })] },
  { id: 'shadesail', name: 'Tilted shade sail on posts', cat: 'Outdoor', size: [4.9, 3.25, 5], colours: { main: '#d9cdb6', post: '#2c2d2f' }, parts: (() => { const lo = 2.15, hi = 3.12, x = 2.36, z = 2.42, q = [[-x, lo, -z], [x, lo, -z], [x, hi, z], [-x, hi, z]], k = 0.93; return [...q.flatMap(([a, y, c]) => [C(0.05, 0.05, y + 0.12, a, (y + 0.12) / 2 - 0.05, c, 'post', 'metal'), C(0.1, 0.1, 0.012, a, 0.006, c, 'post', 'metal'), U([[a, y, c], [a * k, y + (2.63 - y) * (1 - k), c * k]], 0.007, STEEL)]), { s: 'sheet', pts: q.map(([a, y, c]) => [a * k, y + (2.63 - y) * (1 - k), c * k]), pull: 0.055, sag: 0.05, c: 'main', m: 'leaf' }]; })() },
  { id: 'cantilever', name: 'Cantilever umbrella, 11 ft', cat: 'Outdoor', size: [3.35, 2.75, 3.35], colours: { main: '#7d8468', frame: '#2c2d2f' }, parts: [B(0.9, 0.09, 0.9, -1.75, 0.045, 0, '#55565a', 'stone'), C(0.045, 0.045, 2.6, -1.75, 1.3, 0, 'frame', 'metal'), U([[-1.75, 1.6, 0], [-0.9, 2.45, 0], [0, 2.72, 0]], 0.03, 'frame'), { s: 'cyl', d: [0.03, 1.67, 0.42, 8], p: [0, 2.45, 0], c: 'main', m: 'woven' }] },
  { id: 'outchair', name: 'Outdoor lounge chair', cat: 'Outdoor', size: [0.76, 0.76, 0.8], colours: { main: '#e3ddcf', frame: '#9a6f47' }, parts: [B(0.72, 0.05, 0.74, 0, 0.27, 0, 'frame', 'wood'), ...[-0.35, 0.35].flatMap((x) => [B(0.06, 0.035, 0.74, x, 0.58, 0, 'frame', 'wood'), B(0.055, 0.6, 0.055, x, 0.3, 0.33, 'frame', 'wood'), B(0.055, 0.7, 0.055, x, 0.35, -0.35, 'frame', 'wood')]), B(0.62, 0.13, 0.62, 0, 0.36, 0.03, 'main', 'fabric', { b: 0.05 }), B(0.62, 0.42, 0.13, 0, 0.6, -0.26, 'main', 'fabric', { b: 0.05, r: [-11, 0, 0] })] },
  { id: 'outtable', name: 'Outdoor coffee table', cat: 'Outdoor', size: [1.1, 0.38, 0.6], colours: { main: '#9a6f47', frame: '#2c2d2f' }, parts: [...range(5, (i) => B(1.1, 0.03, 0.108, 0, 0.365, -0.24 + i * 0.12, 'main', 'wood')), ...four(0.5, 0.25, (x, z) => B(0.035, 0.35, 0.035, x, 0.175, z, 'frame', 'metal'))] },
  { id: 'porchswing', name: 'Porch rocker', cat: 'Outdoor', size: [0.68, 1.1, 0.8], colours: { main: '#efece4' }, parts: [B(0.54, 0.04, 0.5, 0, 0.42, 0.02, 'main', 'wood', { r: [6, 0, 0] }), ...range(7, (i) => B(0.035, 0.7, 0.018, -0.21 + i * 0.07, 0.78, -0.27, 'main', 'wood', { r: [-12, 0, 0] })), B(0.56, 0.08, 0.03, 0, 1.1, -0.34, 'main', 'wood', { r: [-12, 0, 0] }), ...[-1, 1].flatMap((s) => [U([[s * 0.28, 0.06, -0.42], [s * 0.28, 0.015, 0], [s * 0.28, 0.06, 0.4]], 0.018, 'main', 'wood'), B(0.04, 0.6, 0.04, s * 0.28, 0.32, 0.22, 'main', 'wood'), B(0.04, 0.45, 0.04, s * 0.28, 0.25, -0.2, 'main', 'wood'), B(0.07, 0.025, 0.56, s * 0.28, 0.63, 0, 'main', 'wood')])] },
  { id: 'stepping_paver', name: 'Stepping paver', flat: true, size: [0.75, 0.06, 0.42], colours: { main: '#b5b2ab' }, parts: [B(0.75, 0.06, 0.42, 0, 0.03, 0, 'main', 'stone', { b: 0.012 })] },
];

/* id -> [label, category, where, extra] */
const META = {
  loveseat: ['Loveseat, 5 ft', 'Seating', 'in'],
  twin: ['Twin bed, upholstered headboard', 'Beds', 'in'],
  sideboard: ['Sideboard, 5 ft', 'Storage', 'in', { surface: true }],
  paper: ['Paper lantern pendant', 'Lamps', 'in'],
  linear: ['Linear pendant, 4 ft', 'Lamps', 'in'],
  slats: ['Wood slat panel, 4 x 8 ft', 'Wall art and mirrors', 'both'],
  slat2: ['Teak acoustic slats, 4 x 4 ft', 'Wall art and mirrors', 'in'],
  slat6: ['Teak acoustic slat wall, 6 x 7.5 ft', 'Wall art and mirrors', 'in'],
  art_sound: ['Acoustic art panel, sound arcs', 'Wall art and mirrors', 'in'],
  shelf_vinyl: ['Teak shelf with records and plant', 'Storage', 'in'],
  shelf_small: ['Teak shelf with small print', 'Storage', 'in'],
  pothos: ['Hanging pothos', 'Indoor plants', 'in'],
  mulchbed: ['Mulch bed, 8 x 3.5 ft', 'Planters and beds', 'out'],
  patioset: ['Outdoor sofa, 6 ft', 'Patio', 'out'],
  pavers: ['Square paver pad, 10 x 10 ft', 'Patio', 'out'],
  patio17: ['Large paver patio, 17 x 14 ft', 'Patio', 'out'],
  patio12: ['Medium paver patio, 12 x 12 ft', 'Patio', 'out'],
  padsmall: ['Small paver pad, 6 x 5 ft', 'Patio', 'out'],
  hexpath: ['Hexagon stone path, 9 ft', 'Yard features', 'out'],
  gravel: ['Dark gravel strip with steel edge', 'Yard features', 'out'],
  stoneband: ['River stone border, 10 ft', 'Yard features', 'out'],
  shadesail: ['Tilted shade sail on posts, 16 ft', 'Structures', 'out'],
  cantilever: ['Cantilever umbrella, 11 ft', 'Patio', 'out'],
  outchair: ['Outdoor lounge chair', 'Patio', 'out'],
  outtable: ['Outdoor coffee table', 'Patio', 'out', { surface: true }],
  porchswing: ['Porch rocker', 'Patio', 'out'],
  stepping_paver: ['Stepping paver, 30 x 16 in', 'Yard features', 'out'],
};

export const KIT_ITEMS = { ...MIDCENTURY, ...FURNITURE };
for (const { id, name, cat, stack, tilt, ...rest } of STUDIO) {
  const [label, group, where, extra] = META[id];
  /* leaf clusters use "r" for their radius; the builder calls that spread3 so it is not read as a turn */
  const parts = rest.parts.map((p) => (p.s === 'leaves' ? (({ r, ...q }) => ({ ...q, spread3: r }))(p) : p));
  KIT_ITEMS['kit:' + id] = { name: label, place: 'floor', ...rest, parts, cat: group, where, ...extra };
}
