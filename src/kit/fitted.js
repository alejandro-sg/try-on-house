/* Cabinets, niches and benches built into a wall. The top may be flat, sloped or stepped, e.g. under a rising stair.
   spec.fitted = { w, d, z0, top: [[x, z], ...], style, bays, ... } in metres; x runs 0..w from the left as seen from the room,
   z0 and the z of `top` are heights above the FLOOR (as in the wall's `cut`). Two points with the same x make a step.
   Parts come back CENTRED on x (-w/2 .. w/2), y = height above the floor, front = +z, wall face at z 0, body down to z = -d.
     fitted(spec)       -> ordinary parts (box, cyl, drape)
     fittedSpec(spec)   -> the whole kit spec (size, colours, parts), ready for buildSpec and specDef
     cleanFitted(input) -> safe numbers from untrusted input; never throws
     fittedOutline(f)   -> the opening as [[x, y], ...], x 0..w, counterclockwise: exactly the hole the lining fills */
import { ShapeUtils, Vector2 } from 'three';
import { B, C, range, WALNUT, BRASS } from './midcentury.js';

const LINING = 0.015, GAP = 0.003, PROUD = 0.018, DARK = '#1d1714', IN = 0.0254, FT = 0.3048;
/** colour presets; `wall` is meant to be given the room's own wall colour (fitted.wall = '#rrggbb') */
export const FINISHES = {
  walnut: { front: '#75533a', frame: WALNUT, inside: '#a07a55', metal: BRASS },
  wall: { front: '#e8e2d6', frame: '#e8e2d6', inside: '#d8d0c1', metal: BRASS },
  white: { front: '#efeeea', frame: '#efeeea', inside: '#e4e1d9', metal: BRASS },
  sage: { front: '#8f9d85', frame: '#8f9d85', inside: '#c9b592', metal: BRASS },
  oak: { front: '#b98f5f', frame: '#a97f50', inside: '#cbab80', metal: '#232325' },
};
export const FITTED_FINISH_NAMES = { walnut: 'Walnut', wall: 'Painted to match the wall', white: 'White', sage: 'Sage green', oak: 'Oak' };
export const FITTED_KINDS = ['drawers', 'doors', 'shoes', 'open', 'mixed', 'niche'];
const BAY_KINDS = ['drawers', 'doors', 'tilt', 'shoes', 'open', 'display', 'bench'], PULLS = ['bar', 'edge', 'finger', 'knob', 'none'];
const PULL_OF = { walnut: 'bar', wall: 'finger', white: 'knob', sage: 'bar', oak: 'finger' };
const HEX = /^#[0-9a-f]{6}$/i;

/* ---------- input ---------- */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, lo, hi, dflt) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : dflt);
const one = (v, list, dflt) => (list.includes(v) ? v : dflt);
export function cleanFitted(input) {
  const f = input && typeof input === 'object' ? input : {}, raw = Array.isArray(f.top) ? f.top : [];
  let pts = raw.slice(0, 40).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]]);
  const w = r5(num(f.w, 0.3, 3.7, clamp(pts.length ? Math.max(...pts.map((p) => p[0])) : 0.9, 0.3, 3.7))), d = r5(num(f.d, 0.07, 1.1, 0.35)), z0 = r5(num(f.z0, 0, 2.6, 0));
  if (!pts.length) pts = [[0, z0 + num(f.h, 0.15, 2.8, 1.2)]];
  if (pts.some((p, i) => i && p[0] < pts[i - 1][0])) pts = pts.map((p, i) => [p, i]).sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1]).map((q) => q[0]);
  const style = one(f.style, FITTED_KINDS, 'doors'), finish = Object.hasOwn(FINISHES, String(f.finish)) ? f.finish : 'walnut', out = { w, d, z0, top: cleanTop(pts, w, z0), style, finish };
  if (typeof f.bays === 'number' && f.bays >= 1) out.bays = Math.round(clamp(f.bays, 1, 24));
  else if (Array.isArray(f.bays)) { const b = f.bays.slice(0, 24).map((q) => (typeof q === 'number' ? { w: q } : q && typeof q === 'object' ? { w: q.w, kind: one(q.kind, BAY_KINDS) } : {})).map((q) => ({ w: num(q.w, 0.02, 3.7, 0.45), ...(q.kind ? { kind: q.kind } : {}) })); if (b.length) out.bays = b; }
  out.pull = one(f.pull, PULLS, PULL_OF[finish]);
  out.door = one(f.door, ['flat', 'shaker', 'mirror'], ['white', 'sage'].includes(finish) ? 'shaker' : 'flat');
  if (f.shelves !== undefined) out.shelves = Math.round(num(f.shelves, 0, 8, 0));
  if (f.light) out.light = true;
  if (f.gloss) out.gloss = true;
  if (f.cushion === false) out.cushion = false;
  if (['tilt', 'open', 'both'].includes(f.shoes)) out.shoes = f.shoes;
  out.lap = num(f.lap, 0.004, 0.04, 0.018);
  for (const k of ['front', 'frame', 'inside', 'metal', 'seat', 'wall']) if (typeof f[k] === 'string' && HEX.test(f[k])) out[k] = f[k].toLowerCase();
  return out;
}
/* the upper edge from x 0 to w: at least 15 cm high at its tallest, no tiny runs or steps; repeated until nothing changes */
function cleanTop(pts, w, z0) { let p = topOnce(pts, w, z0); for (let i = 0, k = ''; i < 40 && k !== (k = JSON.stringify(p)); i++) p = topOnce(p, w, z0); return p; }
function topOnce(pts, w, z0) {
  const at = (x, right) => valueAt(pts, x, right), lo = z0 + 0.05, hi = z0 + 2.8;
  let p = [[0, at(0, true)], ...pts.filter((q) => q[0] > 1e-6 && q[0] < w - 1e-6), [w, at(w, false)]].map(([x, y]) => [x, clamp(y, lo, hi)]);
  for (let i = 1; i < p.length - 1;) { // points closer than 8 cm along x: a step (same x) stays, anything else is joined
    const [a, b] = [p[i - 1], p[i]], dx = b[0] - a[0], after = i + 1 < p.length ? p[i + 1][0] - b[0] : 1;
    if (dx > 1e-6 && dx < 0.08) { if (i - 1 === 0 || p[i - 2] && a[0] - p[i - 2][0] < 1e-6) p.splice(i, 1); else p.splice(i - 1, 1); i = Math.max(1, i - 1); continue; }
    if (after > 1e-6 && after < 0.08 && i + 1 === p.length - 1) { p.splice(i, 1); i = Math.max(1, i - 1); continue; }
    if (dx <= 1e-6 && Math.abs(b[1] - a[1]) < 0.03) { p.splice(i, 1); continue; }
    if (dx <= 1e-6 && after <= 1e-6) { p.splice(i, 1); continue; }
    i++;
  }
  p = p.filter((q, i) => { if (!i || i === p.length - 1) return true; const [a, c] = [p[i - 1], p[i + 1]]; return Math.abs((q[0] - a[0]) * (c[1] - a[1]) - (q[1] - a[1]) * (c[0] - a[0])) > 1e-5; });
  const max = Math.max(...p.map((q) => q[1])); if (max < z0 + 0.15) return [[0, z0 + 0.15], [w, z0 + 0.15]];
  return p.map((q) => [r5(q[0]), r5(q[1])]);
}

/* ---------- the top as a curve: points with rising x, equal x = a step ---------- */
const r5 = (v) => Math.round(v * 1e5) / 1e5;
function valueAt(c, x, right) { // at a step: the value just right or just left of it
  if (x <= c[0][0]) { if (!right || c.length < 2) return c[0][1]; let i = 0; while (i + 1 < c.length && c[i + 1][0] <= x) i++; return c[i][1]; }
  for (let i = 1; i < c.length; i++) { const [a, b] = [c[i - 1], c[i]]; if (right ? x < b[0] : x <= b[0]) return b[0] - a[0] < 1e-9 ? (right ? b[1] : a[1]) : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
  return c.at(-1)[1];
}
/** the curve moved `by` into the opening (negative: outwards), with mitred corners, from x = by to w - by */
function inset(top, w, by) {
  const L = [{ n: [-1, 0, -by], end: 1 }]; // lines a*x + b*y = c, normal (a, b) pointing out of the opening
  for (let i = 1; i < top.length; i++) { const dx = top[i][0] - top[i - 1][0], dy = top[i][1] - top[i - 1][1], l = Math.hypot(dx, dy); if (l < 1e-9) continue; const a = -dy / l, b = dx / l; L.push({ n: [a, b, a * top[i][0] + b * top[i][1] - by], dx, dy }); }
  L.push({ n: [1, 0, w - by], end: 1 });
  for (;;) { // an edge that the move has eaten up turns round: leave it out and join its neighbours
    const out = []; for (let i = 1; i < L.length; i++) { const [a, b, c] = L[i - 1].n, [d, e, f] = L[i].n, q = a * e - b * d; out.push(Math.abs(q) < 1e-9 ? null : [(c * e - b * f) / q, (a * f - c * d) / q]); }
    let k = L.findIndex((l, i) => !l.end && L.length > 3 && (!out[i - 1] || !out[i] || (out[i][0] - out[i - 1][0]) * l.dx + (out[i][1] - out[i - 1][1]) * l.dy < 0)); if (k > 0) { L.splice(k, 1); continue; }
    const c = out.filter(Boolean); if (by < 0) { const hi = Math.max(...top.map((p) => p[1])) - 2.4 * by; c.forEach((q) => { q[1] = Math.min(q[1], hi); }); c[0][1] = Math.min(c[0][1], top[0][1] - 2.4 * by); c.at(-1)[1] = Math.min(c.at(-1)[1], top.at(-1)[1] - 2.4 * by); } // no long spikes past a steep end
    return c;
  }
}
const cut = (c, a, b) => [[a, valueAt(c, a, true)], ...c.filter((q) => q[0] > a + 1e-6 && q[0] < b - 1e-6), [b, valueAt(c, b, false)]];
const lowest = (c, a, b) => Math.min(...cut(c, a, b).map((q) => q[1])), highest = (c, a, b) => Math.max(...cut(c, a, b).map((q) => q[1]));
/** the widest stretch of x in which the curve stays at least `y` high */
function stretch(c, y) {
  const runs = []; let from = null;
  const end = (x) => { if (from !== null && x > from) runs.push([from, x]); from = null; };
  if (c[0][1] >= y) from = c[0][0];
  for (let i = 1; i < c.length; i++) { const [a, b] = [c[i - 1], c[i]], x = Math.abs(b[1] - a[1]) < 1e-12 ? b[0] : a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]); if (a[1] >= y && b[1] < y) end(x); else if (a[1] < y && b[1] >= y) from = x; }
  end(c.at(-1)[0]); return runs.sort((p, q) => q[1] - q[0] - p[1] + p[0])[0] || null;
}
/** the polygon under a curve between a and b, from y0 up, at most y1 high; counterclockwise */
function under(c, a, b, y0, y1 = Infinity) {
  const src = cut(c, a, b), t = [];
  src.forEach((q, i) => { const p = src[i - 1]; if (p && (p[1] - y1) * (q[1] - y1) < 0 && q[0] > p[0]) t.push([p[0] + (y1 - p[1]) / (q[1] - p[1]) * (q[0] - p[0]), y1]); t.push([q[0], clamp(q[1], y0 + 0.004, y1)]); });
  return tidy([[a, y0], [b, y0], ...t.reverse()]);
}
function tidy(p) { // no doubled points, no points on a straight line
  let q = p.map((v) => [r5(v[0]), r5(v[1])]);
  for (let again = true; again && q.length > 3;) { again = false; q = q.filter((v, i) => { const a = q.at(i - 1), b = q[(i + 1) % q.length], drop = !again && Math.abs((v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0])) < 2e-8; if (drop) again = true; return !drop; }); }
  return q;
}
/** a counterclockwise polygon shrunk by `by` (holes: negative) */
const shrink = (p, by) => p.map((v, i) => {
  const a = p.at(i - 1), b = p[(i + 1) % p.length], n = (s, e) => { const l = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1; return [-(e[1] - s[1]) / l, (e[0] - s[0]) / l]; }, m = n(a, v), k = n(v, b), q = 1 + m[0] * k[0] + m[1] * k[1];
  const s = Math.min(4, 1 / Math.max(0.1, q)) * by; return [v[0] + (m[0] + k[0]) * s, v[1] + (m[1] + k[1]) * s];
});

const convex = (p) => p.every((v, i) => { const a = p.at(i - 1), b = p[(i + 1) % p.length]; return (v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0]) > 0; });
/* a point at least `by` inside every side of a convex polygon */
const insideOf = (p, v, by) => p.every((a, i) => { const b = p[(i + 1) % p.length]; return ((b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]) > by; });

/* ---------- solids, as triangle lists ---------- */
const V = (p, z) => [r5(p[0]), r5(p[1]), r5(z)];
/* the corners are nudged by a few micrometres for the triangulation only: steps in one line would give it doubled edges */
const cap = (outer, holes, z, back) => { const all = [outer, ...holes].flat(), v = (l) => l.map((q, i) => new Vector2(q[0] + 3e-6 * Math.sin(i * 7.3 + 1), q[1] + 3e-6 * Math.sin(i * 4.1 + 2))); const o = v(outer), h = holes.map(v), near = [o, ...h].flat(); return ShapeUtils.triangulateShape(o, h).map((t) => { const [a, b, c] = t.map((i) => near[i]), ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0; return (ccw !== !!back ? t : [t[0], t[2], t[1]]).map((i) => V(all[i], z)); }); };
/* the band between two outlines with the same number of points; `lo` at z0 (behind), `hi` at z1; faces outwards for a counterclockwise outline */
const band = (lo, z0, hi, z1, inwards) => lo.flatMap((p, i) => { const j = (i + 1) % lo.length, a = V(p, z0), b = V(lo[j], z0), c = V(hi[j], z1), d = V(hi[i], z1); return inwards ? [[a, c, b], [a, d, c]] : [[a, b, c], [a, c, d]]; });
/** a plate with thickness, any outline, holes allowed, front edges eased (sharp: not those of the holes) */
function plate(outer, z0, z1, c, m, { holes = [], ease = 0.0015, back = false, sharp = false } = {}) {
  const e = ease, tris = [], fo = e ? shrink(outer, e) : outer, fh = holes.map((h) => (e && !sharp ? shrink(h, -e) : h));
  tris.push(...band(outer, z0, outer, z1 - e)); if (e) tris.push(...band(outer, z1 - e, fo, z1));
  holes.forEach((h, i) => { tris.push(...band(h, z0, h, z1 - (sharp ? 0 : e), true)); if (e && !sharp) tris.push(...band(h, z1 - e, fh[i], z1, true)); });
  tris.push(...cap(fo, fh, z1)); if (back) tris.push(...cap(outer, holes, z0, true));
  return { s: 'drape', tris, c, m };
}
/** the lining: one closed shell, so there is no seam to see through */
function shell(outer, inner, d, c, m) {
  const zi = -d + LINING; return { s: 'drape', lining: 1, c, m, tris: [...cap(outer, [], -d, true), ...band(outer, -d, outer, 0), ...cap(outer, [inner], 0), ...band(inner, zi, inner, 0, true), ...cap(inner, [], zi)] };
}
/* a plain low shoe, toe to +z, sole at y 0: 76 triangles */
const SOLE = [[0, 0.004], [0.027, 0.012], [0.033, 0.05], [0.029, 0.12], [0.041, 0.19], [0.034, 0.24], [0, 0.268], [-0.03, 0.245], [-0.036, 0.19], [-0.026, 0.12], [-0.032, 0.05], [-0.027, 0.012]];
function shoe(x, y, z, tilt, side, c) {
  const n = SOLE.length, ring = (k, yy, shift = 0) => SOLE.map(([a, b]) => [side * a * k, yy(b), 0.13 + (b - 0.13) * k + shift]);
  const R = [ring(0.93, () => 0), ring(1, () => 0.02), ring(0.96, (b) => 0.045 - 0.012 * (b > 0.2)), SOLE.map(([a, b]) => [side * a * 0.62, b < 0.13 ? 0.085 - b * 0.1 : 0.072 - (b - 0.13) * 0.06, 0.016 + b * 0.55])];
  const tris = [], add = (a, b, q) => tris.push(side > 0 ? [a, b, q] : [a, q, b]);
  for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) { const k = (i + 1) % n; add(R[j][i], R[j + 1][i], R[j][k]); add(R[j][k], R[j + 1][i], R[j + 1][k]); }
  const lid = []; for (let i = 1; i + 1 < n; i++) lid.push(side > 0 ? [R[3][0], R[3][i + 1], R[3][i]] : [R[3][0], R[3][i], R[3][i + 1]]);
  const at = { p: [x, y, z], r: [tilt, 0, 0] }, r3 = (l) => l.map((t) => t.map((q) => q.map(r5)));
  return [{ s: 'drape', smooth: 1, tris: r3(tris), c, m: 'leather', ...at }, { s: 'drape', tris: r3(lid), c: DARK, m: 'matte', ...at }];
}
const SHOES = ['#2a2726', '#6a4630', '#cfc8b8', '#5b3a2c', '#39424c', '#8d7350'];

/* ---------- layout ---------- */
function layout(f) {
  const { w, z0, top, style } = f, niche = style === 'niche', floor = z0 < 0.02, maxH = Math.max(...top.map((p) => p[1])) - z0;
  const fw = niche ? 0.0165 : 0.022, kick = floor && !niche ? Math.min(0.08, maxH * 0.15) : 0, yb = z0 + kick + fw;
  const Cf = inset(top, w, fw), Cg = inset(top, w, fw + GAP), Cl = inset(top, w, LINING), Cb = inset(top, w, LINING - 0.004), Cd = inset(top, w, LINING - 0.0025);
  const run = stretch(Cf, yb + Math.min(0.07, 0.6 * (highest(Cf, fw, w - fw) - yb))) || [fw, w - fw], [X0, X1] = run;
  /* bays: whole ones between the steps and bends of the top */
  const jumps = [], bends = []; for (let i = 1; i < Cf.length; i++) { const p = Cf[i - 1], q = Cf[i]; if (q[0] - p[0] < 1e-6 && q[0] > X0 + 0.02 && q[0] < X1 - 0.02) jumps.push([q[0], q[1] < p[1] ? 1 : -1]); }
  for (let i = 1; i < Cf.length - 1; i++) { const [a, b, c] = [Cf[i - 1], Cf[i], Cf[i + 1]]; if (b[0] - a[0] > 1e-6 && c[0] - b[0] > 1e-6 && Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0])) > 0.12 && b[0] > X0 + 0.02 && b[0] < X1 - 0.02) bends.push(b[0]); }
  const stiles = new Map(jumps); // x of a step -> which side its frame member lies on
  let xs, kinds = [];
  if (niche) xs = [X0, X1];
  else if (Array.isArray(f.bays)) { const sum = f.bays.reduce((s, b) => s + b.w, 0); let x = X0; xs = [X0, ...f.bays.map((b) => (x += b.w / sum * (X1 - X0)))]; kinds = f.bays.map((b) => b.kind); }
  else if (f.bays) xs = Array.from({ length: f.bays + 1 }, (_, i) => X0 + (X1 - X0) * i / f.bays);
  else {
    let marks = [...jumps.map((j) => j[0]), ...bends].sort((a, b) => a - b).filter((x, i, l) => (x - X0 > 0.2 && X1 - x > 0.2) && (!i || x - l[i - 1] > 0.2)); marks = [X0, ...marks, X1];
    xs = [X0]; for (let i = 1; i < marks.length; i++) { const a = marks[i - 1], L = marks[i] - a, n = Math.max(1, Math.round(L / 0.45)); for (let k = 1; k <= n; k++) xs.push(a + L * k / n); }
  }
  let bays = xs.slice(1).map((x, i) => ({ a: xs[i], b: x, kind: kinds[i] }));
  for (const b of bays) for (const [x] of jumps) { if (Math.abs(b.a - x) < 0.06) b.a = x; if (Math.abs(b.b - x) < 0.06) b.b = x; }
  const high = (b) => highest(Cf, b.a, b.b) - yb, small = (b) => b.b - b.a < 0.15 || (high(b) < 0.2032 && highest(Cf, X0, X1) - yb >= 0.2032);
  for (let i; bays.length > 1 && (i = bays.findIndex(small)) >= 0;) { const l = bays[i - 1], r = bays[i + 1], to = !l ? r : !r ? l : high(l) >= high(r) ? l : r; to.a = Math.min(to.a, bays[i].a); to.b = Math.max(to.b, bays[i].b); bays.splice(i, 1); }
  /* what goes in each bay */
  const n = bays.length, H = bays.map(high), flat = Math.max(...H) - Math.min(...H) < 0.25, order = H.map((_, i) => i).sort((a, b) => H[b] - H[a] || a - b);
  bays.forEach((b, i) => {
    if (b.kind) return;
    if (niche) b.kind = 'niche'; else if (style !== 'mixed' && style !== 'shoes') b.kind = style;
    else if (style === 'shoes') b.kind = f.d >= 0.29 && H[i] > 0.35 && (f.shoes === 'open' || (f.shoes !== 'tilt' && n >= 3 && order[1] === i)) ? 'shoes' : 'tilt';
    else if (flat) b.kind = n < 2 ? 'display' : n === 2 ? ['doors', 'display'][i] : i === 0 || i === n - 1 ? 'doors' : H[i] > 0.9 ? 'display' : 'drawers';
    else b.kind = H[i] > 1.3 ? 'doors' : H[i] > 0.88 || H[i] < 0.3 ? 'drawers' : 'open';
  });
  const OPEN = ['shoes', 'open', 'display', 'bench', 'niche'];
  /* rows line up from bay to bay */
  const rows = (pitch, upTo) => { const h = Math.min(Math.max(...H), upTo), k = Math.max(1, Math.round(h / pitch)); return range(k + 1, (i) => [yb + h * i / k]); };
  const DR = rows(0.3, 1.2), TI = rows(0.38, 1.55), SH = rows(0.33, 9);
  const cells = [];
  bays.forEach((b, i) => {
    b.open = OPEN.includes(b.kind); const lo = lowest(Cf, b.a, b.b), hi = highest(Cf, b.a, b.b), add = (y0, y1, o) => cells.push({ bay: i, y0, y1, ...o });
    const stack = (R, kind, limit = 0.07) => { let y = R[0]; for (let k = 1; k < R.length; k++) if (lo - R[k] >= limit) { add(y, R[k], { kind }); y = R[k]; } if (hi - y > 0.9 && y > yb + 0.5) add(y, null, { kind: 'doors' }); else add(y, null, { kind: y > 1.25 ? 'doors' : kind }); };
    if (b.kind === 'drawers') stack(DR, 'drawers'); else if (b.kind === 'tilt') stack(TI, 'tilt');
    else if (b.kind === 'doors') { const s = yb + 2.0; if (lo - s > 0.25) { add(yb, s, { kind: 'doors' }); add(s, null, { kind: 'doors' }); } else add(yb, null, { kind: 'doors' }); }
    else if (b.kind === 'display') { const y = [...DR].reverse().find((v) => v > yb + 0.25 && v < yb + 0.8 && lo - v > 0.3); if (y) { let q = yb; for (const v of DR) if (v > yb + 0.01 && v <= y) { add(q, v, { kind: 'drawers' }); q = v; } add(y, null, { kind: 'open' }); } else add(yb, null, { kind: 'open' }); }
    else if (b.kind === 'bench') { const seat = Math.max(yb + 0.2, 0.43); if (lo - seat > 0.35) { add(yb, seat, { kind: 'cubby' }); add(seat, null, { kind: 'seat' }); } else add(yb, null, { kind: 'cubby' }); }
    else add(yb, null, { kind: b.kind });
  });
  /* where bays meet: a frame member beside anything open, else only a gap */
  const walls = bays.slice(1).map((b, i) => { const l = bays[i], stile = l.open || b.open, side = stiles.get(b.a); return { x: side ? b.a + side * (stile ? fw / 2 : -GAP / 2) : b.a, stile }; });
  const edge = (i, right) => { if (right ? i === bays.length - 1 : i === 0) return { x: right ? X1 : X0, in: 0, end: true }; const q = walls[right ? i : i - 1]; return { x: q.x, in: q.stile ? fw / 2 : -GAP / 2, stile: q.stile }; };
  return { fw, kick, yb, floor, niche, Cf, Cg, Cl, Cb, Cd, X0, X1, bays, cells, walls, edge, SH };
}

/* ---------- building ---------- */
/** the opening, 0..w, counterclockwise */
export function fittedOutline(input) { const f = cleanFitted(input?.fitted || input); return tidy([[0, f.z0], [f.w, f.z0], ...f.top.slice().reverse()]); }
export function fitted(spec) {
  const f = cleanFitted(spec?.fitted || spec), { w, d, z0, lap } = f, L = layout(f), { fw, kick, yb, floor, Cf, Cg, Cl, Cb, Cd, X0, X1, bays, cells, walls, edge } = L;
  const P = [], wood = f.gloss ? 'gloss' : 'wood', paint = f.gloss ? 'gloss' : f.finish === 'walnut' || f.finish === 'oak' ? 'wood' : 'plastic', zb = -d + LINING;
  /* lining */
  const yl = z0 + (kick ? 0.008 : LINING), ir = stretch(Cl, yl + 0.02) || [LINING, w - LINING];
  P.push(shell(tidy([[0, z0], [w, z0], ...f.top.slice().reverse()]), under(Cl, ir[0], ir[1], yl), d, 'inside', wood));
  /* face frame: laps over the cut edge, solid where the end is too low to use */
  const out = inset(f.top, w, -lap).reverse(), hole = under(Cf, X0, X1, yb);
  const rim = kick ? [[-lap, z0], [fw, z0], [fw, z0 + kick], [w - fw, z0 + kick], [w - fw, z0], [w + lap, z0], ...out] : [[-lap, floor ? z0 : z0 - lap], [w + lap, floor ? z0 : z0 - lap], ...out];
  P.push(plate(tidy(rim), -0.004, PROUD, 'frame', paint, { holes: [hole], back: true }));
  if (kick) { const zk = -Math.min(0.045, d * 0.4); const [ka, kb] = stretch(Cb, z0 + kick + 0.016) || [X0, X1]; P.push(B(kb - ka, kick + 0.01, 0.012, (ka + kb) / 2, z0 + 0.004 + (kick + 0.01) / 2, zk - 0.006, DARK, 'matte', { b: 0 })); }
  /* frame members and partitions inside */
  walls.forEach((q) => { if (!q.stile) return; const a = q.x - fw / 2, b = q.x + fw / 2; P.push(plate(under(Cf, a, b, yb), -0.004, PROUD, 'frame', paint, { ease: 0 }), plate(under(Cb, q.x - 0.009, q.x + 0.009, yb - 0.01), zb - 0.004, -0.003, 'inside', wood, { ease: 0 })); });
  const inner = (i) => { const l = edge(i, false), r = edge(i, true); return [l.end ? Math.max(l.x - fw + LINING, ir[0]) : l.x + 0.009, r.end ? Math.min(r.x + fw - LINING, ir[1]) : r.x - 0.009]; };
  const board = (a, b, y, t, z1, c, m = wood, o = { b: 0 }) => B(b - a, t, z1 - zb + 0.004, (a + b) / 2, y, (z1 + zb - 0.004) / 2, c, m, o);
  const rail = (i, y) => { const l = edge(i, false), r = edge(i, true), a = l.x + l.in, b = r.x - r.in; P.push(plate([[a, y - fw / 2], [b, y - fw / 2], [b, y + fw / 2], [a, y + fw / 2]], -0.004, PROUD, 'frame', paint, { ease: 0 }), board(...inner(i).map((x, k) => x + (k ? 0.003 : -0.003)), y, 0.016, 0.004, 'inside')); };
  const SHUT = ['drawers', 'doors', 'tilt'], doors = [];
  let pairs = 0;
  cells.forEach((q, ci) => {
    const b = bays[q.bay], next = cells[ci + 1]?.bay === q.bay && cells[ci + 1], prev = cells[ci - 1]?.bay === q.bay && cells[ci - 1], shut = SHUT.includes(q.kind);
    if (next && !(shut && SHUT.includes(next.kind))) { rail(q.bay, q.y1); q.r1 = 1; } if (prev && !(shut && SHUT.includes(prev.kind))) q.r0 = 1;
    const [ia, ib] = inner(q.bay), W = ib - ia, y0 = q.r0 ? q.y0 + 0.008 : q.y0 - 0.004;
    if (shut) {
      const l = edge(q.bay, false), r = edge(q.bay, true), a = l.x + l.in + GAP, e = r.x - r.in - GAP, bottom = q.r0 ? q.y0 + fw / 2 + GAP : prev ? q.y0 + GAP / 2 : yb + GAP, upper = q.r1 ? q.y1 - fw / 2 - GAP : q.y1 !== null ? q.y1 - GAP / 2 : Infinity;
      const cols = Math.ceil((e - a) / (q.kind === 'doors' ? 0.64 : 0.96) - 1e-6), cw = (e - a - (cols - 1) * GAP) / cols;
      for (let k = 0; k < cols; k++) doors.push({ kind: q.kind, bay: q.bay, col: k, cols, a: a + k * (cw + GAP), b: a + k * (cw + GAP) + cw, y0: bottom, y1: upper });
      P.push(plate(under(Cd, l.end && X0 < fw + 0.001 ? ia - 0.004 : l.x - 0.001, r.end && X1 > w - fw - 0.001 ? ib + 0.004 : r.x + 0.001, q.r0 ? q.y0 : prev ? q.y0 : yb - 0.012, q.y1 ?? Infinity), -0.016, -0.012, DARK, 'matte', { ease: 0 }));
      return;
    }
    if (!prev && !L.niche) P.push(board(ia - 0.003, ib + 0.003, yb - 0.0115, 0.015, 0.002, 'inside')); // the floor of an open bay
    const topAt = (a, e) => (q.y1 !== null ? q.y1 - 0.008 : lowest(Cl, a, e)), zf = -0.014;
    const shelf = (y, c = 'inside', t = 0.018) => { // as wide as the slope allows; a third of the bay at least
      let a = ia, e = ib; if (q.y1 === null && lowest(Cl, ia, ib) < y + 0.11) { const s = stretch(cut(Cl, ia, ib), y + t); if (!s) return null; [a, e] = s; if (e - a < W * 0.55 || highest(Cl, ia, ib) - y < 0.2) return null; if (a > ia + 1e-6) a -= 0.004; if (e < ib - 1e-6) e += 0.004; }
      P.push(board(a === ia ? a - 0.003 : a, e === ib ? e + 0.003 : e, y, t, zf, c)); return [a, e];
    };
    const base = q.r0 ? q.y0 : yb, H = highest(Cl, ia, ib) - base;
    if (q.kind === 'open' || q.kind === 'niche') { // shelves
      if (f.shelves !== undefined) for (let k = 1; k <= f.shelves; k++) shelf(base + H * k / (f.shelves + 1)); else if (q.kind === 'open') for (const y of L.SH) if (y > base + 0.18 && highest(Cl, ia, ib) - y > 0.18) shelf(y);
    }
    if (q.kind === 'cubby') { const n = Math.max(1, Math.round(W / 0.38)); for (let k = 1; k < n; k++) { const x = ia + W * k / n; P.push(plate(under(q.y1 === null ? Cb : [[0, q.y1 - 0.004], [w, q.y1 - 0.004]], x - 0.009, x + 0.009, y0 - 0.004), zb - 0.004, -0.004, 'frame', paint, { ease: 0 })); } }
    if (q.kind === 'seat') {
      if (f.cushion !== false) P.push(B(W - 0.02, 0.055, d - LINING - 0.02, (ia + ib) / 2, q.y0 + 0.008 + 0.0275, (zb + 0.004) / 2 - 0.004, 'seat', 'fabric', { b: 0.014 }));
      const n = Math.max(2, Math.round(W / 0.22)), y = Math.min(1.55, topAt(ia, ib) - 0.12);
      if (y > q.y0 + 0.6) { P.push(B(W - 0.04, 0.075, 0.016, (ia + ib) / 2, y, zb + 0.008, 'frame', paint, { b: 0.002 }), ...range(n, (k) => [C(0.013, 0.009, 0.07, ia + W * (k + 0.5) / n, y, zb + 0.049, 'metal', 'metal', { d: [0.013, 0.009, 0.07, 10], r: [84, 0, 0] })])); }
    }
    if (q.kind === 'shoes') { // slanted shelves with a lip, in front of a false back when the recess is deep
      const deep = Math.min(d - LINING - 0.02, 0.33), T = Math.asin(clamp((0.07) / deep, 0, 0.45)), tilt = T * 180 / Math.PI, ch = Math.cos(T), z1 = -0.03, len = deep / ch, zm = z1 - deep / 2;
      if (d - LINING > deep + 0.08) P.push(plate(under(Cb, ia - 0.002, ib + 0.002, y0 - 0.004), z1 - deep - 0.012, z1 - deep, 'inside', wood, { ease: 0 }));
      const n = Math.max(1, Math.floor((H - 0.1) / 0.21)), step = (H - 0.06) / n;
      for (let k = 0; k < n; k++) {
        const y = base + 0.05 + k * step, back = y + 0.035 + 0.012; let a = ia, e = ib;
        if (lowest(Cl, ia, ib) < back + 0.13) { const s = stretch(cut(Cl, ia, ib), back + 0.12); if (!s || s[1] - s[0] < 0.24) break; [a, e] = s; }
        const full = stretch(cut(Cl, ia, ib), back + 0.004) || [ia, ib], x0 = full[0] - 0.003, x1 = full[1] + 0.003;
        P.push(B(x1 - x0, 0.012, len, (x0 + x1) / 2, y, zm, 'frame', paint, { b: 0, r: [tilt, 0, 0] }), B(x1 - x0 - 0.008, 0.022, 0.008, (x0 + x1) / 2, y - 0.035 + 0.014, z1 + 0.003, 'metal', 'metal', { b: 0 }));
        const fit = Math.floor((e - a - 0.02) / 0.215); if (deep < 0.254 || pairs >= 5 || k % 4 === 2) continue;
        const of = Math.min(fit, 2);
        for (let j = 0; j < of; j++) { if (of > 1 && k % 3 && j === k % 2) continue; if (pairs++ >= 5) break; const x = a + (e - a) * (j + 0.5) / of, c = SHOES[(pairs * 5) % SHOES.length], zs = -0.275, yy = 0.0065; for (const s of [-1, 1]) P.push(...shoe(x + s * 0.05, y - Math.sin(T) * (z1 + zs * ch - zm) / ch + yy * ch, z1 + zs * ch, tilt, s, c)); }
      }
    }
    if (f.light && ['open', 'niche', 'seat'].includes(q.kind)) { // a strip under the longest straight piece of the top
      const c = q.y1 === null ? cut(Cl, ia, ib) : [[ia, q.y1 - 0.008], [ib, q.y1 - 0.008]]; let best = null; for (let i = 1; i < c.length; i++) { const l = Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); if (c[i][0] > c[i - 1][0] + 0.05 && (!best || l > best[0])) best = [l, c[i - 1], c[i]]; }
      if (best) { const [l, a, e] = best, t = Math.atan2(e[1] - a[1], e[0] - a[0]), off = 0.0045; P.push(B(Math.max(0.05, l - 0.05), 0.011, 0.014, (a[0] + e[0]) / 2 + Math.sin(t) * off, (a[1] + e[1]) / 2 - Math.cos(t) * off, -Math.min(0.04, d * 0.4), 'light', 'glow', { b: 0, r: [0, 0, t * 180 / Math.PI] })); }
    }
  });
  /* fronts */
  const dbl = (q) => doors.filter((o) => o.kind === 'doors' && Math.abs(o.y0 - q.y0) < 0.01), zq = [-0.006, 0.0135];
  for (const q of doors) {
    const poly = under(Cg, q.a, q.b, q.y0, q.y1), W = q.b - q.a, topL = Math.min(q.y1, lowest(Cg, q.a, q.a + 0.05)), topR = Math.min(q.y1, lowest(Cg, q.b - 0.05, q.b)), mid = (q.a + q.b) / 2;
    let hand = 0; if (q.kind === 'doors') { const row = dbl(q), i = row.indexOf(q); let s = i; while (s > 0 && row[s - 1].b + 2 * GAP > row[s].a) s--; let e = i; while (e + 1 < row.length && row[e].b + 2 * GAP > row[e + 1].a) e++; const n = e - s + 1, k = i - s; hand = n % 2 && k === n - 1 ? (n === 1 ? (topL >= topR ? 1 : -1) : -1) : k % 2 ? -1 : 1; }
    const upper = q.y0 > 1.25, side = hand > 0 ? topR : topL, tall = Math.min(q.y1, lowest(Cg, mid - Math.min(0.09, W * 0.3), mid + Math.min(0.09, W * 0.3)));
    const small = Math.min(topL, topR) - q.y0 < 0.17 || W < 0.2;
    let shape = poly;
    if (f.pull === 'finger') shape = notch(poly, q, hand, upper, side, mid);
    const h = f.door === 'shaker' && convex(poly) && shrink(poly, 0.05), panel = h && h.every((v) => insideOf(poly, v, 0.045)) && h;
    const mirror = f.door === 'mirror' && q.kind === 'doors';
    if (mirror) P.push({ ...plate(shape, zq[0], zq[1] - 0.004, 'metal', 'metal', { ease: 0 }), door: q.kind }, plate(shrink(poly, 0.004), zq[1] - 0.006, zq[1], '#dfe5e6', 'mirror', { ease: 0.0025 }));
    else if (f.door === 'shaker' && !small && panel && f.pull !== 'finger') { P.push({ ...plate(poly, zq[0], zq[1], 'front', paint, { holes: [panel], sharp: true }), door: q.kind }, plate(shrink(poly, 0.046), zq[0], zq[1] - 0.008, 'front', paint, { ease: 0 })); }
    else P.push({ ...plate(shape, zq[0], zq[1], 'front', paint), door: q.kind });
    P.push(...pull(f.pull, q, { hand, upper, side, mid, tall, W, z: zq[1] }));
  }
  return P.map((p) => shiftX(p, -w / 2));
}
const shiftX = (p, x) => (p.s === 'drape' && !p.p ? { ...p, tris: p.tris.map((t) => t.map((v) => [r5(v[0] + x), v[1], v[2]])) } : { ...p, p: [r5(p.p[0] + x), r5(p.p[1]), r5(p.p[2])] });
/* the height of a hand on a door: about 1 m, or near the top of a low one, or near the bottom of one overhead */
const handY = (q, upper, side, half) => (upper ? q.y0 + half + 0.04 : clamp(1.0, q.y0 + half + 0.02, Math.max(q.y0 + half + 0.01, side - half - 0.045)));
function pull(kind, q, { hand, upper, side, mid, tall, W, z }) {
  if (kind === 'none' || kind === 'finger') return [];
  tall = Math.max(tall, q.y0 + 0.05); const h = Math.max(0.05, Math.min(q.y1, side) - q.y0), N = { b: 0 };
  if (q.kind === 'doors') {
    const len = Math.min(0.16, h * 0.5), x = hand > 0 ? q.b - 0.03 : q.a + 0.03, y = handY(q, upper, side, len / 2);
    if (kind === 'knob') return [C(0.014, 0.009, 0.026, x, handY(q, upper, side, 0.02), z + 0.012, 'metal', 'metal', { d: [0.014, 0.009, 0.026, 8], r: [90, 0, 0] })];
    if (kind === 'edge') return [B(0.012, len * 0.8, 0.016, hand > 0 ? q.b - 0.0055 : q.a + 0.0055, y, z + 0.005, 'metal', 'metal', { b: 0.002 })];
    return [B(0.01, len, 0.01, x, y, z + 0.028, 'metal', 'metal', N), ...[-1, 1].map((s) => B(0.007, 0.007, 0.028, x, y + s * len * 0.36, z + 0.0115, 'metal', 'metal', N))];
  }
  const H = tall - q.y0, y = Math.max(q.y0 + Math.min(0.05, H / 2), Math.min(H > 0.17 ? tall - 0.05 : q.y0 + H / 2, 1.3)), len = Math.min(0.2, W * 0.5);
  if (kind === 'knob') return (W > 0.6 ? [-W / 4, W / 4] : [0]).map((x) => C(0.014, 0.009, 0.026, mid + x, W > 0.6 ? Math.min(y, q.y0 + H / 2) : y, z + 0.012, 'metal', 'metal', { d: [0.014, 0.009, 0.026, 8], r: [90, 0, 0] }));
  if (kind === 'edge' && q.y1 !== Infinity) return [B(len, 0.012, 0.016, mid, q.y1 - 0.0055, z + 0.005, 'metal', 'metal', { b: 0.002 })];
  return [B(len, 0.01, 0.01, mid, y, z + 0.028, 'metal', 'metal', N), ...[-1, 1].map((s) => B(0.007, 0.007, 0.028, mid + s * len * 0.38, y, z + 0.0115, 'metal', 'metal', N))];
}
/* a finger pull: a shallow scoop out of the edge a hand reaches for */
function notch(poly, q, hand, upper, side, mid) {
  const scoop = [[-0.5, 0], [-0.42, 0.55], [-0.27, 1], [0.27, 1], [0.42, 0.55], [0.5, 0]], n = poly.length, door = q.kind === 'doors';
  let best = null; // the edge, and the point on it
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], up = Math.abs(a[0] - b[0]) < 1e-6; let at = null;
    if (door) { if (up && Math.abs(a[0] - (hand > 0 ? q.b : q.a)) < 1e-4) at = [a[0], handY(q, upper, side, 0.055)]; } else if (b[0] < a[0] - 1e-6 && a[0] >= mid - 1e-6 && b[0] <= mid + 1e-6) at = [mid, a[1] + (b[1] - a[1]) * (mid - a[0]) / (b[0] - a[0])];
    if (at && !best) best = [i, a, b, at];
  }
  if (!best) return poly;
  const [i, a, b, at] = best, l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], v = [-u[1], u[0]], s = Math.hypot(at[0] - a[0], at[1] - a[1]), wide = Math.min(0.11, 1.8 * Math.min(s, l - s) - 0.01), deep = 0.024;
  if (wide < 0.05) return poly;
  return [...poly.slice(0, i + 1), ...scoop.map(([x, y]) => [a[0] + u[0] * (s + x * wide) + v[0] * y * deep, a[1] + u[1] * (s + x * wide) + v[1] * y * deep]), ...poly.slice(i + 1)];
}

/** colours of a fitted piece: preset, then the room's wall colour, then single slots, then spec.colours */
export function fittedColours(spec) {
  const f = cleanFitted(spec?.fitted || spec), c = { ...FINISHES[f.finish] };
  if (f.finish === 'wall' && f.wall) c.front = c.frame = f.wall;
  c.seat = '#b9683f'; c.light = '#fff0d2';
  for (const k of ['front', 'frame', 'inside', 'metal', 'seat']) if (f[k]) c[k] = f[k];
  for (const k of Object.keys(c)) { const v = spec?.colours?.[k]; if (typeof v === 'string' && HEX.test(v)) c[k] = v.toLowerCase(); }
  return c;
}
/** the whole kit spec. Same input, same object content: safe to call again on its own result. */
export function fittedSpec(spec) {
  const s = spec?.fitted ? spec : { fitted: spec }, f = cleanFitted(s.fitted), parts = fitted({ fitted: f }), used = new Set(parts.map((p) => p.c)), all = fittedColours(s), colours = {};
  for (const k of Object.keys(all)) if (used.has(k)) colours[k] = all[k];
  const y1 = Math.max(...f.top.map((p) => p[1]));
  return { cat: 'Cabinets', role: 'fitted', styles: [], ...s, name: s.name || 'Built-in cabinet', place: s.place || 'recess', size: [r5(f.w), r5(y1 - f.z0), f.d], colours, ...(f.light ? { light: { y: r5(y1 - 0.15), i: 0.4 } } : {}), fitted: f, parts };
}

/* ---------- ready-made pieces ---------- */
const W7 = 7 * FT, HI = 6.4 * FT, LO = 2 * FT, STAIR = [[0, HI], [W7, LO]];
const STEPS = range(7, (i) => { const h = HI - (HI - LO) * i / 6; return [[W7 * i / 7, h], [W7 * (i + 1) / 7, h]]; });
const flat = (w, z) => [[0, z], [w, z]];
const LIST = [
  ['stair_shoes_walnut', 'Under-stair shoe cabinet, walnut', { w: W7, d: 0.4, top: STAIR, style: 'shoes', finish: 'walnut' }, ['midcentury', 'modern']],
  ['stair_shoes_wall', 'Under-stair shoe cabinet, painted to match the wall', { w: W7, d: 0.4, top: STAIR, style: 'shoes', shoes: 'tilt', finish: 'wall' }, ['modern', 'scandinavian']],
  ['stair_drawers_walnut', 'Under-stair drawers, walnut', { w: W7, d: 0.75, top: STAIR, style: 'drawers', finish: 'walnut' }, ['midcentury']],
  ['stair_doors_sage', 'Under-stair doors, sage', { w: W7, d: 0.6, top: STAIR, style: 'doors', finish: 'sage' }, ['farmhouse', 'scandinavian']],
  ['stair_mixed_oak', 'Under-stair doors, drawers and cubby, oak', { w: W7, d: 0.6, top: STAIR, style: 'mixed', finish: 'oak' }, ['midcentury', 'scandinavian', 'modern']],
  ['stair_steps_walnut', 'Stepped under-stair drawers, walnut', { w: W7, d: 0.6, top: STEPS, style: 'drawers', finish: 'walnut' }, ['midcentury', 'modern']],
  ['bookcase_walnut', 'Recessed bookcase, walnut, 4 ft', { w: 1.22, d: 0.28, top: flat(1.22, 2.13), style: 'open', finish: 'walnut' }, ['midcentury']],
  ['bookcase_white', 'Recessed bookcase with drawers below, white, 5 ft', { w: 1.52, d: 0.33, top: flat(1.52, 2.2), style: 'mixed', bays: [{ w: 1, kind: 'display' }, { w: 1, kind: 'display' }, { w: 1, kind: 'display' }], finish: 'white' }, ['farmhouse', 'scandinavian']],
  ['niche_shower', 'Shower niche with a shelf', { w: 0.36, d: 0.09, z0: 1.05, top: flat(0.36, 1.65), style: 'niche', finish: 'white', shelves: 1, gloss: true }, ['modern', 'farmhouse', 'scandinavian', 'midcentury']],
  ['medicine_mirror', 'Recessed medicine cabinet, mirror door', { w: 0.41, d: 0.1, z0: 1.2, top: flat(0.41, 1.86), style: 'doors', bays: 1, door: 'mirror', pull: 'none', finish: 'white', frame: WALNUT }, ['midcentury', 'modern']],
  ['niche_hall_light', 'Hall niche with a light, walnut lined', { w: 0.6, d: 0.14, z0: 0.95, top: flat(0.6, 1.95), style: 'niche', finish: 'walnut', light: true }, ['midcentury', 'modern']],
  ['niche_media', 'Recessed media niche, 6 ft', { w: 1.83, d: 0.16, z0: 0.65, top: flat(1.83, 1.75), style: 'niche', finish: 'walnut', inside: '#3a2c22', light: true }, ['midcentury', 'modern', 'industrial']],
  ['bench_walnut', 'Built-in bench with cubbies, 5 ft', { w: 1.52, d: 0.45, top: flat(1.52, 2.05), style: 'mixed', bays: [{ w: 1, kind: 'bench' }], finish: 'walnut' }, ['midcentury', 'scandinavian']],
  ['bench_tall_sage', 'Mudroom bench with tall cabinets, sage, 7 ft', { w: W7, d: 0.45, top: flat(W7, 2.13), style: 'mixed', bays: [{ w: 0.45, kind: 'doors' }, { w: 1.2, kind: 'bench' }, { w: 0.45, kind: 'doors' }], finish: 'sage', seat: '#c9b592' }, ['farmhouse', 'scandinavian']],
];
/** id -> spec with parts */
export const FITTED = Object.fromEntries(LIST.map(([id, name, f, styles]) => ['kit:fit_' + id, fittedSpec({ id: 'fit_' + id, name, styles, cat: id.includes('shower') || id.startsWith('medicine') ? 'Bath' : 'Cabinets', fitted: f })]));
/** { style: { role: [ids] } }, the same form as BUILTIN_STYLES */
export const FITTED_STYLES = LIST.reduce((o, [id, , , styles]) => { for (const s of styles) ((o[s] ||= {}).fitted ||= []).push('kit:fit_' + id); return o; }, {});
