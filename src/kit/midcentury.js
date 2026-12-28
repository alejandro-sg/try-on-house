/* Mid-century modern pieces built from parts (metres, y up, front = +z). Generic designs of the period, not copies of a maker's product. */
export const B = (w, h, d, x, y, z, c, m = 'matte', o) => ({ s: 'box', d: [w, h, d], p: [x, y, z], c, m, ...o });
export const C = (r1, r2, h, x, y, z, c, m = 'matte', o) => ({ s: 'cyl', d: [r1, r2, h], p: [x, y, z], c, m, ...o });
export const S = (a, b, d, x, y, z, c, m = 'matte', o) => ({ s: 'sph', d: [a, b, d], p: [x, y, z], c, m, ...o });
export const U = (pts, r, c, m = 'metal', o) => ({ s: 'tube', d: [r], pts, c, m, ...o });
export const F = (pts, t, x, y, z, c, m, o) => ({ s: 'flat', pts, d: [t], p: [x, y, z], c, m, ...o });
export const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
export const WALNUT = '#66472f', BRASS = '#b48a45', INK = '#1c1c1e';
/* tapered legs that lean outwards, with a brass tip */
export const legs = (x, z, h, tilt = 9, c = 'wood') => [[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([sx, sz]) => {
  const k = Math.tan(tilt * Math.PI / 180), r = [-sz * tilt, 0, sx * tilt];
  return [C(0.021, 0.012, h, sx * (x + k * h / 2), h / 2, sz * (z + k * h / 2), c, 'wood', { r }), C(0.0128, 0.0115, 0.035, sx * (x + k * (h - 0.018)), 0.018, sz * (z + k * (h - 0.018)), 'metal', 'metal', { r })];
});
export const oval = (a, b, e = 0.8, n = 20) => Array.from({ length: n }, (_, i) => { const t = i / n * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); return [a * Math.sign(c) * Math.abs(c) ** e, b * Math.sign(s) * Math.abs(s) ** e]; });
/* a cabinet: walnut case standing on splayed legs, with fronts given as [x0, x1, y0, y1] fractions */
export const cabinet = (w, h, d, leg, fronts, knob = true) => { const H = h - leg, y = leg + H / 2; return [
  B(w, 0.022, d, 0, h - 0.011, 0, 'wood', 'wood', { b: 0.004 }), B(w, 0.022, d, 0, leg + 0.011, 0, 'wood', 'wood', { b: 0.004 }), B(0.022, H, d, -w / 2 + 0.011, y, 0, 'wood', 'wood', { b: 0.004 }), B(0.022, H, d, w / 2 - 0.011, y, 0, 'wood', 'wood', { b: 0.004 }),
  B(w - 0.03, H - 0.03, d - 0.05, 0, y, -0.02, 'inside', 'wood', { b: 0 }),
  ...fronts.flatMap(([a, b, e, f]) => { const W = w - 0.05, G = H - 0.05, x0 = -W / 2 + a * W + 0.003, x1 = -W / 2 + b * W - 0.003, y0 = leg + 0.025 + e * G + 0.003, y1 = leg + 0.025 + f * G - 0.003, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; return [B(x1 - x0, y1 - y0, 0.018, cx, cy, d / 2 - 0.016, 'front', 'wood', { b: 0.002 }), ...(knob ? [C(0.012, 0.009, 0.022, cx, y1 - Math.min(0.05, (y1 - y0) / 2), d / 2 + 0.004, 'metal', 'metal', { r: [90, 0, 0] })] : [])]; }),
  ...legs(w / 2 - 0.16, d / 2 - 0.1, leg)]; };
export const grid = (cols, rows) => range(cols, (i) => range(rows, (j) => [[i / cols, (i + 1) / cols, j / rows, (j + 1) / rows]]));
export const wood = { wood: WALNUT, front: '#75533a', inside: '#3a261a', metal: BRASS };
/* slim cushions with buttons */
const buttons = (w, y, z, nx, ny, dx, dy, tilt = -12) => range(nx, (i) => range(ny, (j) => [S(0.013, 0.013, 0.006, (i - (nx - 1) / 2) * dx, y + (j - (ny - 1) / 2) * dy, z - (j - (ny - 1) / 2) * dy * Math.tan(-tilt * Math.PI / 180), 'fabric', 'fabric')]));

const LIST = [
  { id: 'mcm_sofa', name: 'Low walnut-frame sofa, button back', cat: 'Seating', size: [2.16, 0.8, 0.86], colours: { fabric: '#c08a2e', wood: WALNUT, metal: BRASS }, parts: [
    B(2.1, 0.045, 0.74, 0, 0.245, 0, 'wood', 'wood', { b: 0.012 }), ...legs(0.86, 0.25, 0.225),
    ...range(3, (i) => [B(0.655, 0.14, 0.7, (i - 1) * 0.662, 0.338, 0.04, 'fabric', 'fabric', { b: 0.045 }), B(0.655, 0.42, 0.13, (i - 1) * 0.662, 0.59, -0.285, 'fabric', 'fabric', { b: 0.045, r: [-12, 0, 0] }), ...buttons(0, 0.6, -0.217, 2, 2, 0.3, 0.17).map((p) => ({ ...p, p: [p.p[0] + (i - 1) * 0.662, p.p[1], p.p[2]] }))]),
    ...[-1, 1].flatMap((s) => [B(0.05, 0.035, 0.72, s * 1.05, 0.545, 0, 'wood', 'wood', { b: 0.012 }), C(0.016, 0.019, 0.29, s * 1.05, 0.39, 0.28, 'wood', 'wood'), C(0.016, 0.019, 0.29, s * 1.05, 0.39, -0.28, 'wood', 'wood')])] },
  { id: 'mcm_lounge', name: 'Bent-ply lounge chair, black leather', cat: 'Seating', size: [0.84, 0.86, 0.84], colours: { fabric: '#232020', wood: '#63432c', metal: '#8f9092' }, parts: [
    ...range(5, (i) => [B(0.31, 0.022, 0.05, 0.15 * Math.sin(i * 1.2566), 0.03, 0.15 * Math.cos(i * 1.2566), 'metal', 'metal', { r: [0, i * 72 - 90, 0], b: 0.008 })]), C(0.03, 0.035, 0.24, 0, 0.15, 0, INK, 'metal'),
    B(0.68, 0.03, 0.62, 0, 0.29, 0.03, 'wood', 'wood', { b: 0.014, r: [-9, 0, 0] }), B(0.62, 0.13, 0.58, 0, 0.365, 0.04, 'fabric', 'leather', { b: 0.055, r: [-9, 0, 0] }),
    B(0.68, 0.33, 0.026, 0, 0.5, -0.3, 'wood', 'wood', { b: 0.012, r: [-22, 0, 0] }), B(0.6, 0.3, 0.11, 0, 0.515, -0.24, 'fabric', 'leather', { b: 0.05, r: [-22, 0, 0] }),
    B(0.68, 0.24, 0.026, 0, 0.755, -0.415, 'wood', 'wood', { b: 0.012, r: [-26, 0, 0] }), B(0.6, 0.22, 0.11, 0, 0.77, -0.355, 'fabric', 'leather', { b: 0.05, r: [-26, 0, 0] }),
    ...[-1, 1].flatMap((s) => [B(0.09, 0.055, 0.42, s * 0.36, 0.52, -0.02, 'fabric', 'leather', { b: 0.026, r: [-6, 0, 0] }), B(0.018, 0.2, 0.2, s * 0.35, 0.41, -0.08, 'wood', 'wood', { b: 0.006 })])] },
  { id: 'mcm_ottoman', name: 'Bent-ply ottoman, black leather', cat: 'Seating', size: [0.64, 0.42, 0.54], colours: { fabric: '#232020', wood: '#63432c', metal: '#8f9092' }, parts: [
    ...range(4, (i) => B(0.27, 0.02, 0.045, 0.13 * Math.sin(i * 1.5708), 0.03, 0.13 * Math.cos(i * 1.5708), 'metal', 'metal', { r: [0, i * 90 - 90, 0], b: 0.008 })), C(0.028, 0.032, 0.22, 0, 0.14, 0, INK, 'metal'), B(0.64, 0.028, 0.52, 0, 0.27, 0, 'wood', 'wood', { b: 0.013 }), B(0.6, 0.13, 0.5, 0, 0.345, 0, 'fabric', 'leather', { b: 0.055 })] },
  { id: 'mcm_dchair', name: 'Walnut dining chair, curved back', cat: 'Seating', size: [0.52, 0.77, 0.5], colours: { fabric: '#3f6a66', wood: WALNUT }, parts: [
    B(0.46, 0.04, 0.42, 0, 0.42, 0.02, 'wood', 'wood', { b: 0.015 }), B(0.44, 0.055, 0.4, 0, 0.46, 0.02, 'fabric', 'fabric', { b: 0.024 }),
    ...[-1, 1].flatMap((s) => [C(0.019, 0.012, 0.42, s * 0.205, 0.21, 0.19, 'wood', 'wood', { r: [-4, 0, s * 4] }), U([[s * 0.225, 0.0, -0.225], [s * 0.21, 0.42, -0.18], [s * 0.225, 0.7, -0.235]], 0.0155, 'wood', 'wood')]),
    ...range(9, (i) => { const t = (i - 4) / 4; return B(0.064, 0.13, 0.02, t * 0.225, 0.695, -0.245 + 0.05 * (t * t - 0.4) * 1.2 - 0.0, 'wood', 'wood', { b: 0.008, r: [-8, -t * 26, 0] }); })] },
  { id: 'mcm_dining', name: 'Oval walnut dining table, 6 ft', cat: 'Tables', surface: true, size: [1.86, 0.745, 0.98], colours: { wood: WALNUT, metal: BRASS }, parts: [
    F(oval(0.92, 0.48, 0.75), 0.028, 0, 0.73, 0, 'wood', 'wood', { r: [90, 0, 0] }), B(1.2, 0.06, 0.5, 0, 0.685, 0, 'wood', 'wood', { b: 0.008 }), ...legs(0.55, 0.22, 0.71, 7)] },
  { id: 'mcm_coffee', name: 'Surfboard coffee table, walnut', cat: 'Tables', surface: true, size: [1.42, 0.4, 0.58], colours: { wood: WALNUT, metal: BRASS }, parts: [
    F(oval(0.7, 0.28, 0.95), 0.026, 0, 0.385, 0, 'wood', 'wood', { r: [90, 0, 0] }), ...legs(0.38, 0.1, 0.372, 11), B(0.72, 0.014, 0.24, 0, 0.17, 0, 'wood', 'wood', { b: 0.005 })] },
  { id: 'mcm_side', name: 'Round side table on splayed legs', cat: 'Tables', surface: true, size: [0.5, 0.53, 0.5], colours: { wood: WALNUT, metal: BRASS }, parts: [
    C(0.24, 0.225, 0.026, 0, 0.517, 0, 'wood', 'wood', { d: [0.24, 0.225, 0.026, 48] }), ...range(3, (i) => { const a = i * 2.0944 + 0.5, s = Math.sin(a), c = Math.cos(a); return [U([[s * 0.11, 0.505, c * 0.11], [s * 0.22, 0.004, c * 0.22]], 0.0135, 'wood', 'wood'), C(0.0145, 0.013, 0.03, s * 0.217, 0.015, c * 0.217, 'metal', 'metal')]; })] },
  { id: 'mcm_credenza', name: 'Walnut credenza, 6 ft', cat: 'Storage', surface: true, size: [1.84, 0.72, 0.46], colours: wood, parts: cabinet(1.82, 0.72, 0.45, 0.2, [[0, 0.32, 0, 1], [0.32, 0.68, 0, 0.34], [0.32, 0.68, 0.34, 0.67], [0.32, 0.68, 0.67, 1], [0.68, 1, 0, 1]]) },
  { id: 'mcm_dresser', name: 'Walnut dresser, six drawers', cat: 'Storage', surface: true, size: [1.5, 0.82, 0.48], colours: wood, parts: cabinet(1.5, 0.82, 0.47, 0.18, grid(2, 3)) },
  { id: 'mcm_night', name: 'Walnut nightstand on splayed legs', cat: 'Storage', surface: true, size: [0.52, 0.56, 0.42], colours: wood, parts: cabinet(0.5, 0.56, 0.4, 0.26, [[0, 1, 0, 0.5], [0, 1, 0.5, 1]]) },
  { id: 'mcm_shelf', name: 'Walnut wall shelves with brass rails', cat: 'Storage', place: 'wall', y: 1.45, size: [1.2, 1.35, 0.26], colours: { wood: WALNUT, metal: BRASS, a: '#2f5a5c', b: '#c66b3d', e: '#e4d8c2' }, parts: [
    ...[-0.5, 0.5].map((x) => B(0.014, 1.35, 0.012, x, 0, 0.007, 'metal', 'metal', { b: 0 })), ...[-0.5, -0.06, 0.38].map((y) => B(1.2, 0.022, 0.24, 0, y, 0.133, 'wood', 'wood', { b: 0.004 })),
    ...range(11, (i) => { const h = 0.19 + ((i * 7) % 5) * 0.016; return B(0.026, h, 0.15, -0.5 + i * 0.03, -0.049 + h / 2, 0.12, ['a', 'e', 'b', '#3a3a3c', 'e'][i % 5], 'matte', { b: 0.001 }); }),
    ...range(7, (i) => { const h = 0.21 + ((i * 3) % 4) * 0.015; return B(0.032, h, 0.16, 0.22 + i * 0.036, -0.489 + h / 2, 0.12, ['e', 'b', 'a', 'e'][i % 4], 'matte', { b: 0.001 }); }),
    { s: 'lathe', pts: [[0, 0], [0.055, 0], [0.075, 0.07], [0.05, 0.16], [0.018, 0.21], [0.022, 0.24]], p: [0.3, -0.049, 0.13], c: 'b', m: 'gloss' }, { s: 'lathe', pts: [[0, 0], [0.08, 0], [0.095, 0.05], [0.09, 0.055]], p: [-0.28, -0.489, 0.13], c: 'a', m: 'gloss' }, { s: 'lathe', pts: [[0, 0], [0.06, 0], [0.07, 0.1], [0.062, 0.1]], p: [-0.3, 0.391, 0.13], c: 'e', m: 'stone' }, { s: 'blades', n: 16, len: 0.24, w: 0.03, spread: 0.5, bend: 0.6, seed: 4, p: [-0.3, 0.48, 0.13], c: '#4f7a48', m: 'leaf' }] },
  { id: 'mcm_bed', name: 'Queen platform bed, walnut', cat: 'Beds', size: [1.68, 1.0, 2.2], colours: { wood: WALNUT, cover: '#d9c9ab', throw: '#b9642f', metal: BRASS }, parts: [
    B(1.66, 0.09, 2.1, 0, 0.27, 0.03, 'wood', 'wood', { b: 0.012 }), ...legs(0.62, 0.78, 0.225), B(1.68, 0.6, 0.04, 0, 0.69, -1.05, 'wood', 'wood', { b: 0.012, r: [-7, 0, 0] }), ...range(2, (i) => B(0.012, 0.56, 0.008, i ? 0.28 : -0.28, 0.69, -1.026, '#3a261a', 'wood', { b: 0, r: [-7, 0, 0] })),
    B(1.54, 0.24, 2.02, 0, 0.435, 0.03, '#f4f1ea', 'fabric', { b: 0.08 }), B(1.6, 0.11, 1.4, 0, 0.525, 0.35, 'cover', 'fabric', { b: 0.05 }), B(1.62, 0.07, 0.46, 0, 0.56, 0.72, 'throw', 'woven', { b: 0.032 }),
    ...[-1, 1].flatMap((s) => [{ s: 'cush', d: [0.68, 0.19, 0.44], p: [s * 0.38, 0.66, -0.74], r: [26, 0, 0], c: '#f7f5ef', m: 'fabric' }]), { s: 'cush', d: [0.6, 0.15, 0.32], p: [0, 0.7, -0.5], r: [48, 0, 0], c: 'throw', m: 'fabric' }] },
  { id: 'mcm_desk', name: 'Walnut writing desk, two drawers', cat: 'Desks and music', surface: true, size: [1.34, 0.76, 0.64], colours: wood, parts: [
    B(1.32, 0.026, 0.62, 0, 0.747, 0, 'wood', 'wood', { b: 0.005 }), B(1.2, 0.11, 0.54, 0, 0.68, -0.01, 'wood', 'wood', { b: 0.005 }), ...[-1, 1].flatMap((s) => [B(0.56, 0.085, 0.014, s * 0.295, 0.68, 0.262, 'front', 'wood', { b: 0.002 }), C(0.012, 0.009, 0.022, s * 0.295, 0.68, 0.278, 'metal', 'metal', { r: [90, 0, 0] })]), ...legs(0.5, 0.18, 0.63, 7)] },
  { id: 'mcm_sputnik', name: 'Starburst chandelier, brass, 12 globes', cat: 'Lamps', place: 'ceiling', size: [0.8, 0.95, 0.8], light: { y: -0.6, i: 1.6 }, colours: { metal: BRASS }, parts: [
    C(0.06, 0.06, 0.025, 0, -0.0125, 0, 'metal', 'metal'), C(0.006, 0.006, 0.56, 0, -0.3, 0, 'metal', 'metal'), S(0.055, 0.055, 0.055, 0, -0.58, 0, 'metal', 'metal'),
    ...range(12, (i) => { const y = 1 - (i + 0.5) / 6, r = Math.sqrt(1 - y * y), t = i * 2.39996, d = [r * Math.cos(t), y * 0.85, r * Math.sin(t)]; return [U([[0, -0.58, 0], d.map((v, k) => v * 0.17 + (k === 1 ? -0.58 : 0)), d.map((v, k) => v * 0.34 + (k === 1 ? -0.58 : 0))], 0.0045, 'metal'), S(0.036, 0.036, 0.036, d[0] * 0.365, -0.58 + d[1] * 0.365, d[2] * 0.365, '#fff0d4', 'glow', { k: 1.7 })]; })] },
  { id: 'mcm_clock', name: 'Starburst wall clock', cat: 'Decor', place: 'wall', y: 1.6, size: [0.72, 0.72, 0.05], colours: { wood: WALNUT, metal: BRASS, face: '#efe8d8' }, parts: [
    ...range(16, (i) => { const a = i * 22.5, R = i % 2 ? 0.285 : 0.35, L = R - 0.1, t = a * Math.PI / 180; return [B(i % 2 ? 0.006 : 0.012, L, 0.01, Math.sin(t) * (0.1 + L / 2), Math.cos(t) * (0.1 + L / 2), 0.018, i % 2 ? 'metal' : 'wood', i % 2 ? 'metal' : 'wood', { b: 0, r: [0, 0, -a] })]; }),
    C(0.115, 0.115, 0.03, 0, 0, 0.018, 'wood', 'wood', { r: [90, 0, 0], d: [0.115, 0.115, 0.03, 40] }), C(0.098, 0.098, 0.006, 0, 0, 0.035, 'face', 'matte', { r: [90, 0, 0], d: [0.098, 0.098, 0.006, 40] }),
    B(0.008, 0.052, 0.003, -0.019, 0.018, 0.0405, INK, 'metal', { b: 0, r: [0, 0, 50] }), B(0.006, 0.078, 0.003, 0.03, 0.02, 0.0415, INK, 'metal', { b: 0, r: [0, 0, -58] }), C(0.008, 0.008, 0.008, 0, 0, 0.041, 'metal', 'metal', { r: [90, 0, 0] })] },
  { id: 'mcm_rug', name: 'Abstract shapes wool rug, 8 x 10', cat: 'Rugs', flat: true, size: [3.05, 0.014, 2.44], colours: { a: '#e6dac3', b: '#c0703a', e: '#3f6a66' }, parts: [B(3.05, 0.01, 2.44, 0, 0.005, 0, 'a', 'woven', { b: 0 }), { s: 'plane', d: [3.05, 2.44], p: [0, 0.0125, 0], r: [-90, 0, 0], c: '#ffffff', m: 'woven', pat: 'shapes', cols: ['a', 'b', 'e'], seed: 11 }] },
  { id: 'mcm_planter', name: 'White planter on walnut stand', cat: 'Indoor plants', size: [0.6, 1.15, 0.6], colours: { pot: '#efece4', wood: WALNUT, leaf: '#4a7146' }, parts: [
    { s: 'lathe', pts: [[0, 0.17], [0.15, 0.17], [0.175, 0.24], [0.175, 0.46], [0.16, 0.46], [0.155, 0.43], [0, 0.43]], c: 'pot', m: 'stone' }, C(0.155, 0.155, 0.01, 0, 0.436, 0, '#2c2118'),
    ...range(4, (i) => { const a = i * 1.5708 + 0.785; return C(0.013, 0.01, 0.34, Math.sin(a) * 0.192, 0.17, Math.cos(a) * 0.192, 'wood', 'wood'); }), B(0.38, 0.022, 0.022, 0, 0.155, 0, 'wood', 'wood', { r: [0, 45, 0] }), B(0.38, 0.022, 0.022, 0, 0.155, 0, 'wood', 'wood', { r: [0, -45, 0] }),
    { s: 'blades', n: 22, len: 0.72, w: 0.055, spread: 0.22, bend: 0.12, seed: 9, p: [0, 0.43, 0], c: 'leaf', m: 'leaf' }] },
];
export const MIDCENTURY = Object.fromEntries(LIST.map(({ id, ...spec }) => ['kit:' + id, { place: 'floor', where: 'in', note: 'mid-century modern', ...spec }]));
