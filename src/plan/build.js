/* From a plan (plan.js) to a house: walls with their openings, floors, ceilings, roof and yard as plain triangles, and the
 * built-in things (doors, windows, cabinets, bathroom and kitchen fixtures, lights) made of the kit's own pieces.
 * Gives what loadHouse() draws: {manifest, meshes, collide, collidePart}. Feet, x to the right on the plan, y up on it, z up. */
import * as THREE from 'three';
import * as kit from 'house-kit';
import { FT } from '../lit.js';
import { union, minus, tidyRing, area, inside, bounds, centreOf, edgeDistance, toSegment, FLOORS, PC } from './plan.js';

const RAD = Math.PI / 180, HW = 0.2, OUT = 0.3, STEP = 1.6, lin = (hex) => new THREE.Color(hex).toArray(), r3 = (v) => Math.round(v * 1000) / 1000;
export const GRADE = -0.5;
const DEEP = { living: 'living', family: 'living', dining: 'dining', kitchen: 'kitchen', bedroom: 'bedroom', primary: 'bedroom', office: 'office', entry: 'entry' };

/** an outline moved sideways: inward for d > 0 (counterclockwise outlines) */
export function offset(p, d) {
  const n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], u = unit(a, b), v = unit(b, c), cr = u[0] * v[1] - u[1] * v[0], dot = u[0] * v[0] + u[1] * v[1];
    if (Math.abs(cr) < 0.02) { out.push([b[0] - u[1] * d, b[1] + u[0] * d]); continue; }
    const k = Math.max(-4, Math.min(4, (1 - dot) / cr)); out.push([b[0] - u[1] * d - u[0] * d * -k * -1, b[1] + u[0] * d - u[1] * d * -k * -1]);
  }
  return out;
}
const unit = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
const boxOf = ([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export function buildHouse(plan, finishes) {
  const meshes = new Map(), mats = new Map(), surfaces = Object.create(null), col = [], colP = [], parts = [], openings = [], lights = [], used = new Set(), H = plan.ceiling, two = plan.rooms.some((r) => r.level === 2);
  const f2z = two ? H + 1.1 : 60, zOf = (l) => (l === 2 ? f2z : 0), look = plan.look || {}, byId = new Map(plan.rooms.map((r) => [r.id, r]));

  /* ---------- what things are made of ---------- */
  function fin(f, o) {
    const name = `${f}/${o}`; if (!mats.has(name)) { const q = finishes[f].options.find((k) => k.id === o) || finishes[f].options[0], m = q.maps || {}; mats.set(name, { name, kind: 'std', color: lin(q.color), tint: m.col ? lin(q.color) : undefined, avg: lin(q.swatch || q.color), rough: q.rough, metal: q.metal || 0, maps: { ...m }, repeat: q.repeat ? [1 / q.repeat[0], 1 / q.repeat[1]] : [1, 1], sel: { f, o } }); if (finishes[f].pack && Object.values(m).length) used.add(f); }
    return name;
  }
  function plain(hex, rough = 0.6, metal = 0, kind = 'std') { const name = `${kind}${hex}${rough}${metal}`; if (!mats.has(name)) mats.set(name, kind === 'emit' ? { name, kind, emit: lin(hex), strength: 4, avg: lin(hex) } : { name, kind, color: lin(hex), avg: lin(hex), rough, metal, maps: {} }); return name; }
  const glass = () => { if (!mats.has('glass')) mats.set('glass', { name: 'glass', kind: 'glass', color: [0.9, 0.95, 0.93], avg: [0, 0, 0], rough: 0.02, metal: 0, maps: {} }); return 'glass'; };
  /** a finish by hex where one is given, else a sample */
  const colourOr = (hex, f, o, bump, repeat = [0.25, 0.25]) => (hex ? (() => { const n = `paint${hex}${bump || ''}`; if (!mats.has(n)) mats.set(n, { name: n, kind: 'std', color: lin(hex), avg: lin(hex), rough: 0.7, metal: 0, maps: bump ? { nrm: bump } : {}, repeat }); return n; })() : fin(f, o));
  function surface(sid, label, recolour, room, mat) { const s = surfaces[sid] ||= { label, recolour, rooms: [], materials: [], sqft: 0 }; if (room && !s.rooms.includes(room)) s.rooms.push(room); if (mat && !s.materials.includes(mat)) { s.materials.push(mat); if (!s.built && mats.get(mat).sel) s.built = mats.get(mat).sel; } return s; }

  /* ---------- triangles ---------- */
  function bucket(q) { const k = [q.sid, q.room, q.level, q.side, q.mat, q.built || 0].join('|'); let m = meshes.get(k); if (!m) { m = { sid: q.sid, room: q.room, level: q.level, side: q.side, mat: q.mat, built: q.built || 0, P: [], N: [], I: [] }; meshes.set(k, m); surface(q.sid, q.label || q.sid, q.recolour !== false && !q.sid.startsWith('fixed:'), q.room, q.mat); } return m; }
  /** a flat four-sided piece from a corner and two edges, cut into cells so that light can vary over it. Normal = u x v */
  function quad(q, o, u, v, { step = STEP, solid = false, built = 0 } = {}) {
    const m = bucket(q), lu = Math.hypot(...u), lv = Math.hypot(...v); if (lu < 0.005 || lv < 0.005) return; const nu = Math.max(1, Math.ceil(lu / step)), nv = Math.max(1, Math.ceil(lv / step)), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].map((c) => c / lu / lv), at = m.P.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const s = i / nu, t = j / nv; put(m, [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t], n); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = at + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; m.I.push(a, b, d, a, d, c); }
    surfaces[q.sid].sqft += lu * lv; if (solid) collideQuad(o, u, v, built);
  }
  /** a wall between two heights with holes in it, on one grid of corners, so that the light runs on without seams */
  function wallFace(q, o, u, L, z0, z1, holes, step = STEP) { // o: the end seen on the left from the room, u: the way to the other end; holes in feet from o
    const m = bucket(q), n = [u[1], -u[0], 0], cuts = (a, b, at, step) => { const k = [...new Set([a, b, ...at.filter((v) => v > a + 0.01 && v < b - 0.01).map((v) => Math.round(v * 1e4) / 1e4)])].sort((x, y) => x - y), out = [a]; for (let i = 1; i < k.length; i++) { const c = Math.max(1, Math.ceil((k[i] - k[i - 1]) / step - 0.2)); for (let j = 1; j <= c; j++) out.push(k[i - 1] + (k[i] - k[i - 1]) * j / c); } return out; };
    const S = cuts(0, L, holes.flatMap((h) => [h.a, h.b]), step), Z = cuts(z0, z1, holes.flatMap((h) => [h.z0, h.z1]), step), at = m.P.length / 3, w = S.length;
    for (const z of Z) for (const t of S) put(m, [o[0] + u[0] * t, o[1] + u[1] * t, z], n);
    for (let j = 0; j < Z.length - 1; j++) for (let i = 0; i < w - 1; i++) { const x = (S[i] + S[i + 1]) / 2, z = (Z[j] + Z[j + 1]) / 2; if (holes.some((h) => x > h.a && x < h.b && z > h.z0 && z < h.z1)) continue; const a = at + j * w + i, b = a + 1, c = a + w, d = c + 1; if ((i + j) & 1) m.I.push(a, b, c, b, d, c); else m.I.push(a, b, d, a, d, c); surfaces[q.sid].sqft += (S[i + 1] - S[i]) * (Z[j + 1] - Z[j]); }
    for (const [s0, s1, h0, h1] of around(L, z0, z1, holes)) collideQuad([o[0] + u[0] * s0, o[1] + u[1] * s0, h0], [u[0] * (s1 - s0), u[1] * (s1 - s0), 0], [0, 0, h1 - h0]);
  }
  const put = (m, p, n) => { m.P.push(p[0] * FT, p[2] * FT, -p[1] * FT); m.N.push(n[0], n[2], -n[1]); };
  function collideQuad(o, u, v, built = 0) { const c = [o, add(o, u), add(add(o, u), v), add(o, v)].map((p) => [p[0] * FT, p[2] * FT, -p[1] * FT]); for (const t of [[0, 1, 2], [0, 2, 3]]) { for (const i of t) col.push(...c[i]); colP.push(built); } }
  const add = (a, b) => a.map((v, i) => v + b[i]);
  function box(q, [x0, y0, z0], [x1, y1, z1], opt = {}) {
    const dx = [x1 - x0, 0, 0], dy = [0, y1 - y0, 0], dz = [0, 0, z1 - z0], neg = (v) => v.map((c) => -c);
    quad(q, [x0, y0, z1], dx, dy, opt); quad(q, [x0, y1, z0], dx, neg(dy), opt); quad(q, [x0, y0, z0], dx, dz, opt); quad(q, [x1, y1, z0], neg(dx), dz, opt); quad(q, [x1, y0, z0], dy, dz, opt); quad(q, [x0, y1, z0], neg(dy), dz, opt);
  }
  /** a flat area with holes at one height, cut into cells */
  function flat(q, polys, z, up, { step = 2, solid = false } = {}) {
    const m = bucket(q);
    for (const poly of polys) {
      const b = bounds(poly[0]), nx = Math.max(1, Math.ceil((b[2] - b[0]) / step)), ny = Math.max(1, Math.ceil((b[3] - b[1]) / step)), sx = (b[2] - b[0]) / nx, sy = (b[3] - b[1]) / ny;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const cell = [b[0] + i * sx, b[1] + j * sy, b[0] + (i + 1) * sx, b[1] + (j + 1) * sy], c = boxOf(cell); let list;
        const whole = poly.every((g, k) => c.every((p) => inside(p[0], p[1], g) === (k === 0)) && !g.some((p) => p[0] > cell[0] && p[0] < cell[2] && p[1] > cell[1] && p[1] < cell[3])) && !poly.some((g) => crosses(g, cell));
        if (whole) list = [[c]]; else { try { list = PC.intersection(poly, [c]); } catch (e) { list = []; } }
        for (const g of list) { const rings = g.map((k) => { const s = k.slice(); if (s.length > 1 && s[0][0] === s[s.length - 1][0] && s[0][1] === s[s.length - 1][1]) s.pop(); return s; }), V = rings.map((k) => k.map((p) => new THREE.Vector2(p[0], p[1]))); if (V[0].length < 3) continue; if (THREE.ShapeUtils.isClockWise(V[0])) V[0].reverse(); for (const h of V.slice(1)) if (!THREE.ShapeUtils.isClockWise(h)) h.reverse(); const at = m.P.length / 3, flatV = V.flat(), tri = THREE.ShapeUtils.triangulateShape(V[0], V.slice(1)); for (const p of flatV) put(m, [p.x, p.y, z], [0, 0, up ? 1 : -1]); for (const t of tri) { const [d, e, f] = t.map((k) => k + at); if (up) m.I.push(d, e, f); else m.I.push(d, f, e); if (solid) { for (const k of t) col.push(flatV[k].x * FT, z * FT, -flatV[k].y * FT); colP.push(0); } } }
      }
      surfaces[q.sid].sqft += Math.abs(area(poly[0])) - poly.slice(1).reduce((s, h) => s + Math.abs(area(h)), 0);
    }
  }
  const crosses = (g, [x0, y0, x1, y1]) => { for (let i = 0, j = g.length - 1; i < g.length; j = i++) { const a = g[j], b = g[i]; if (Math.max(a[0], b[0]) <= x0 || Math.min(a[0], b[0]) >= x1 || Math.max(a[1], b[1]) <= y0 || Math.min(a[1], b[1]) >= y1) continue; return true; } return false; };

  /* ---------- openings ---------- */
  for (const [i, o] of plan.openings.entries()) {
    const n = [-o.u[1], o.u[0]], z0 = zOf(o.level), out = o.rooms.includes('outside'), t0 = o.rooms[0] === 'outside' ? OUT : HW, t1 = o.rooms[1] === 'outside' ? OUT : HW, half = o.w / 2, floor = o.kind === 'garage' ? -0.35 : 0;
    const c = [[-half, t0], [half, t0], [half, -t1], [-half, -t1]].map(([a, b]) => [o.at[0] + o.u[0] * a + n[0] * b, o.at[1] + o.u[1] * a + n[1] * b]), b = bounds(c), kind = { door: 'door', front: 'door', slider: 'door', opening: 'opening', garage: 'garage', window: 'window' }[o.kind];
    openings.push({ id: `${o.kind}${i + 1}`, level: o.level, rect: b.map(r3), sill: r3(z0 + (o.sill || 0) + floor), head: r3(z0 + (o.sill || 0) + o.h), kind, style: o.kind, rooms: o.rooms, o, n, t0, t1, out });
  }

  /* ---------- rooms ---------- */
  const rooms = [], walls = [], exterior = [], trimMat = colourOr(look.trim, 'paint', 'gallery_white'), wallBump = 'wall_nrm.webp';
  const groups = lampGroups(plan), foot = [null, footprint(1), footprint(2)];
  function footprint(level) { const L = plan.rooms.filter((r) => r.level === level).map((r) => r.poly); return L.length ? union(L).map((m) => m.map((g, k) => (k ? tidyRing(g).reverse() : tidyRing(g)))) : []; }
  /** pieces of a wall face around its openings: [t0, t1, z0, z1] */
  function around(len, z0, z1, holes) { const out = [], h = holes.slice().sort((a, b) => a.a - b.a); let t = 0; for (const k of h) { if (k.a > t + 0.01) out.push([t, k.a, z0, z1]); if (k.z0 > z0 + 0.01) out.push([Math.max(t, k.a), k.b, z0, k.z0]); if (k.z1 < z1 - 0.01) out.push([Math.max(t, k.a), k.b, k.z1, z1]); t = Math.max(t, k.b); } if (t < len - 0.01) out.push([t, len, z0, z1]); return out; }
  function holesOn(level, a, b, room) { const u = unit(a, b), L = Math.hypot(b[0] - a[0], b[1] - a[1]), out = []; for (const q of openings) { if (q.level !== level || !q.rooms.includes(room)) continue; const o = q.o; if (Math.abs(o.u[0] * u[1] - o.u[1] * u[0]) > 0.02) continue; const dx = o.at[0] - a[0], dy = o.at[1] - a[1], t = dx * u[0] + dy * u[1], d = dx * u[1] - dy * u[0]; if (Math.abs(d) > 0.6 || t < 0 || t > L) continue; out.push({ q, a: Math.max(0, t - o.w / 2), b: Math.min(L, t + o.w / 2), z0: q.sill, z1: q.head }); } return out; }
  for (const r of plan.rooms) {
    const g = r.type === 'garage', stairUp = r.type === 'stairs' && r.level === 2, z = zOf(r.level) + (g ? -0.35 : 0), top = zOf(r.level) + H, inner = offset(r.poly, HW), lv = r.level === 2 || !two ? 2 : 1, fl = r.level === 2 ? 'f2' : 'f1', stairDown = r.type === 'stairs' && r.level === 1 && two;
    const def = { slug: r.id, label: r.name, type: r.type, use: DEEP[r.type] || 'other', level: r.level, poly: inner.map((p) => p.map(r3)), holes: [], floorZ: z, ceiling: { z: top }, centre: centreOf(inner), lampGroup: groups.of[r.id], area: Math.round(area(inner) * 10) / 10 }; rooms.push(def);
    const lo = r.name[0] + r.name.slice(1).toLowerCase();
    // floors run under the walls, so doorways have one too
    if (!stairUp) { const [f, o] = FLOORS[r.floor] || FLOORS.wood; flat({ sid: `floor:${r.id}`, label: `${lo}: floor`, room: r.id, level: fl, side: 'in', mat: fin(f, o) }, [[r.poly]], z, true, { solid: true }); }
    if (!stairDown) flat({ sid: `ceiling:${r.id}`, label: `${lo}: ceiling`, room: r.id, level: lv === 2 ? 'ceil2' : 'ceil1', side: 'in', mat: fin('paint', 'gallery_white') }, [[inner]], top, false);
    const wm = g ? fin('paint', 'mist_gray') : colourOr(r.wall || look.walls, 'paint', 'warm_white', wallBump), wet = null; void wet;
    for (let i = 0; i < inner.length; i++) {
      const a = inner[i], b = inner[(i + 1) % inner.length], u = unit(a, b), n = [-u[1], u[0]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.1) continue;
      const side = Math.abs(n[0]) > Math.abs(n[1]) ? (n[0] > 0 ? 'w' : 'e') : n[1] > 0 ? 's' : 'n', sid = `wall:${r.id}:${side}`, hs = holesOn(r.level, r.poly[i], r.poly[(i + 1) % r.poly.length], r.id).map((h) => { const s = (r.poly[i][0] - a[0]) * u[0] + (r.poly[i][1] - a[1]) * u[1]; return { ...h, a: Math.max(0, h.a + s), b: Math.min(L, h.b + s) }; });
      walls.push({ room: r.id, level: r.level, sid, a: a.map(r3), b: b.map(r3), normal: n.map((v) => r3(v)), z: [z, top], openings: hs.map((h) => h.q.id) });
      const q = { sid, label: `${lo}: ${{ n: 'north', s: 'south', e: 'east', w: 'west' }[side]} wall`, room: r.id, level: fl, side: 'in', mat: wm }, zb = stairDown ? z : z;
      wallFace(q, b, [-u[0], -u[1]], L, zb, stairDown ? f2z : top, hs.map((h) => ({ ...h, a: L - h.b, b: L - h.a })));
      if (!g && r.type !== 'stairs') { // baseboard
        const t = { sid: 'trim', label: 'Trim and baseboards', room: r.id, level: fl, side: 'in', mat: trimMat }, bh = 0.42, bd = 0.05; let s = 0;
        const run = (s0, s1) => { if (s1 - s0 < 0.1) return; const p0 = [a[0] + u[0] * s1 + n[0] * bd, a[1] + u[1] * s1 + n[1] * bd]; quad(t, [...p0, z], [-u[0] * (s1 - s0), -u[1] * (s1 - s0), 0], [0, 0, bh], { step: 4 }); quad(t, [...p0, z + bh], [-u[0] * (s1 - s0), -u[1] * (s1 - s0), 0], [-n[0] * bd, -n[1] * bd, 0], { step: 4 }); };
        for (const h of hs.filter((k) => k.z0 < z + 0.4).sort((x, y) => x.a - y.a)) { run(s, h.a - 0.02); s = h.b + 0.02; } run(s, L);
      }
    }
  }
  /* the four sides inside every opening */
  for (const q of openings) {
    const o = q.o, room = q.rooms.find((id) => id !== 'outside'), t = { sid: 'trim', label: 'Trim and baseboards', room, level: o.level === 2 ? 'f2' : 'f1', side: 'in', mat: trimMat }, D = q.t0 + q.t1, P = (s, d) => [o.at[0] + o.u[0] * s + q.n[0] * d, o.at[1] + o.u[1] * s + q.n[1] * d], h = q.head - q.sill, nn = [q.n[0] * D, q.n[1] * D, 0], uu = [o.u[0] * o.w, o.u[1] * o.w, 0], opt = { step: 3, solid: true };
    quad(t, [...P(-o.w / 2, -q.t1), q.sill], [0, 0, h].map((v) => v), nn.map((v) => v), opt); quad(t, [...P(o.w / 2, -q.t1), q.sill], nn, [0, 0, h], opt); quad(t, [...P(-o.w / 2, q.t0), q.head], uu, nn.map((v) => -v), opt); if (o.kind === 'window') quad(t, [...P(-o.w / 2, -q.t1), q.sill], uu, nn, opt);
  }

  /* ---------- outside ---------- */
  const cover = { siding: () => colourOr(look.siding, 'siding', 'coastal_blue', 'siding_nrm.webp', [1 / 12, 1 / 0.583]), brick: () => fin('brick', 'warm_red_brick'), white_brick: () => fin('brick', 'painted_white_brick'), stone: () => fin('brick', 'natural_limestone'), gray_brick: () => fin('brick', 'charcoal_brick') }, outside = cover[look.outside] ? look.outside : 'siding';
  const sideMat = cover[outside]();
  const xSid = outside === 'siding' ? 'siding' : 'brick', XW = { sid: xSid, label: outside === 'siding' ? 'Siding' : 'Brick and stone', room: 'outside', side: 'out', mat: sideMat }, xtrim = colourOr(look.trim, 'exterior_paint', 'warm_cream'), XT = { sid: 'xtrim', label: 'Outside trim', room: 'outside', side: 'out', mat: xtrim };
  const wallTop = (l) => zOf(l) + H + 0.35;
  for (const level of [1, 2]) for (const m of foot[level]) for (const g of m) {
    const ring = offset(g, -OUT), lv = level === 2 ? 'f2' : 'f1';
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], u = unit(a, b), n = [u[1], -u[0]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), z0 = level === 2 ? f2z - 0.75 : 0.05, z1 = level === 1 && two ? f2z - 0.7 : wallTop(level), s = (g[i][0] - a[0]) * u[0] + (g[i][1] - a[1]) * u[1], hs = holesOn(level, g[i], g[(i + 1) % g.length], 'outside').map((h) => ({ ...h, a: h.a + s, b: h.b + s }));
      exterior.push({ level, openings: hs.map((h) => h.q.id), a: a.map(r3), b: b.map(r3), normal: n.map(r3), z: [level === 2 ? f2z : GRADE, z1] });
      wallFace({ ...XW, level: lv }, a, u, L, z0, z1, hs, 2.5);
      if (level === 1) { const low = hs.filter((h) => h.q.o.kind === 'garage'); for (const [s0, s1, h0, h1] of around(L, GRADE - 0.2, z0, low.map((h) => ({ ...h, z0: GRADE - 0.2, z1: z0 })))) quad({ sid: 'fixed:foundation', room: 'outside', level: lv, side: 'out', mat: fin('paving', 'concrete') }, [a[0] + u[0] * s0 + n[0] * 0.04, a[1] + u[1] * s0 + n[1] * 0.04, h0], [u[0] * (s1 - s0), u[1] * (s1 - s0), 0], [0, 0, h1 - h0], { step: 3, solid: true }); }
      for (const h of hs) { // casing around doors and windows
        const w = 0.32, d = 0.09, P = (t, k = d) => [a[0] + u[0] * t + n[0] * k, a[1] + u[1] * t + n[1] * k], z = h.z0, zt = h.z1, qx = { ...XT, level: lv }, bar = (t0, t1, y0, y1) => { quad(qx, [...P(t0), y0], [u[0] * (t1 - t0), u[1] * (t1 - t0), 0], [0, 0, y1 - y0], { step: 5 }); quad(qx, [...P(t0), y1], [u[0] * (t1 - t0), u[1] * (t1 - t0), 0], [-n[0] * d, -n[1] * d, 0], { step: 5 }); quad(qx, [...P(t0, 0), y0], [n[0] * d, n[1] * d, 0], [0, 0, y1 - y0], { step: 5 }); quad(qx, [...P(t1), y0], [-n[0] * d, -n[1] * d, 0], [0, 0, y1 - y0], { step: 5 }); };
        bar(h.a - w, h.a, z, zt); bar(h.b, h.b + w, z, zt); bar(h.a - w, h.b + w, zt, zt + 0.42); if (h.q.o.kind === 'window') bar(h.a - w, h.b + w, z - 0.2, z);
      }
    }
  }
  /* roof */
  const RF = { sid: 'roof', label: 'Roof', room: 'outside', level: 'roof', side: 'out', mat: fin('roof', look.roof || 'weathered_wood_shingle') }, RT = { ...XT, level: 'roof' }, RW = { ...XW, level: 'roof' };
  function tri(q, a, b, c) { const m = bucket(q), u = c.map((_, i) => b[i] - a[i]), v = c.map((_, i) => c[i] - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; if (l < 1e-4) return; const at = m.P.length / 3; for (const p of [a, b, c]) put(m, p, n.map((k) => k / l)); m.I.push(at, at + 1, at + 2); }
  function sheet(q, pts) { // a flat polygon in space, counterclockwise from outside, in cells along its first side
    const [a, b, c, d] = pts; if (!d) return tri(q, a, b, c); const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 6)), mix = (p, r, t) => p.map((v, i) => v + (r[i] - v) * t);
    for (let i = 0; i < n; i++) { const a0 = mix(a, b, i / n), b0 = mix(a, b, (i + 1) / n), c0 = mix(d, c, (i + 1) / n), d0 = mix(d, c, i / n); for (let j = 0; j < 3; j++) { const p0 = mix(a0, d0, j / 3), p1 = mix(b0, c0, j / 3), p2 = mix(b0, c0, (j + 1) / 3), p3 = mix(a0, d0, (j + 1) / 3); tri(q, p0, p1, p2); tri(q, p0, p2, p3); } }
  }
  function flatRoof(m, z) { const rim = m.map((g) => offset(g, -OUT - 0.9)); flat(RF, [rim], z + 0.45, true, { step: 5 }); flat(RT, [rim], z, false, { step: 5 }); for (const g of rim) for (let i = 0; i < g.length; i++) { const a = g[i], b = g[(i + 1) % g.length]; quad(RT, [a[0], a[1], z], [b[0] - a[0], b[1] - a[1], 0], [0, 0, 0.45], { step: 6 }); } }
  function pitched(m, z, hipped = plan.roof.type === 'hip') {
    const base = m[0], slope = plan.roof.pitch / 12, front = { s: 1, n: 1, e: 0, w: 0 }[plan.front];
    for (const R of rects(m, front)) {
      const [x0, y0, x1, y1] = R.box, alongX = R.alongX, T = 0.35, ov = 1.35; // work in (s along the ridge, t across)
      const S0 = alongX ? x0 : y0, S1 = alongX ? x1 : y1, T0 = alongX ? y0 : x0, T1 = alongX ? y1 : x1, P = (s, t, h) => (alongX ? [s, t, h] : [t, s, h]), flip = !alongX, face = (q, p) => sheet(q, flip ? [p[0], p[p.length - 1], ...p.slice(1, -1).reverse()] : p);
      const open = (s, t) => { const [x, y] = P(s, t, 0); return !inside(x, y, base); }, o0 = open(S0 - 0.6, (T0 + T1) / 2) ? ov : R.in0 ? 0 : 0, o1 = open(S1 + 0.6, (T0 + T1) / 2) ? ov : 0, e0 = open((S0 + S1) / 2, T0 - 0.6) || !R.main ? ov : 0, e1 = open((S0 + S1) / 2, T1 + 0.6) || !R.main ? ov : 0;
      const oa = share(open, S0, S1, T0 - 0.6) ? e0 || ov : 0, ob = share(open, S0, S1, T1 + 0.6) ? e1 || ov : 0, mid = (T0 + T1) / 2, half = (T1 - T0) / 2, ridge = z + half * slope, zA = z - oa * slope, zB = z - ob * slope, a0 = S0 - (o0 || 0.9), a1 = S1 + (o1 || 0.9), hip = hipped, h0 = hip && o0 ? half + o0 : 0, h1 = hip && o1 ? half + o1 : 0, lim = Math.max(0, a1 - a0 - h0 - h1), k = h0 + h1 > a1 - a0 ? (a1 - a0) / (h0 + h1) : 1, r0 = a0 + h0 * k, r1 = lim > 0 ? a1 - h1 * k : r0 + 0.01, tA = T0 - oa, tB = T1 + ob, up = (p) => [p[0], p[1], p[2] + T];
      const zs0 = h0 ? z - o0 * slope : 0, zs1 = h1 ? z - o1 * slope : 0, A0 = P(a0, tA, h0 ? Math.min(zA, zs0) : zA), A1 = P(a1, tA, h1 ? Math.min(zA, zs1) : zA), B0 = P(a0, tB, h0 ? Math.min(zB, zs0) : zB), B1 = P(a1, tB, h1 ? Math.min(zB, zs1) : zB), R0 = P(r0, mid, ridge), R1 = P(r1, mid, ridge);
      face(RF, [up(A0), up(A1), up(R1), up(R0)]); face(RF, [up(B1), up(B0), up(R0), up(R1)]); if (h0) face(RF, [up(B0), up(A0), up(R0)]); if (h1) face(RF, [up(A1), up(B1), up(R1)]);
      face(RT, [A1, A0, R0, R1]); face(RT, [B0, B1, R1, R0]); if (h0) face(RT, [A0, B0, R0]); if (h1) face(RT, [B1, A1, R1]);
      const edge = (p, q) => face(RT, [p, q, up(q), up(p)]); edge(A0, A1); edge(B1, B0); if (h0) edge(B0, A0); else { edge(R0, A0); edge(B0, R0); } if (h1) edge(A1, B1); else { edge(A1, R1); edge(R1, B1); }
      if (!h0) face(RW, [P(S0 - OUT, T1 + OUT, z - 0.05), P(S0 - OUT, T0 - OUT, z - 0.05), P(S0 - OUT, mid, ridge + OUT * slope * 0)]); if (!h1) face(RW, [P(S1 + OUT, T0 - OUT, z - 0.05), P(S1 + OUT, T1 + OUT, z - 0.05), P(S1 + OUT, mid, ridge)]);
    }
  }
  const share = (open, a, b, t) => { let n = 0; for (let i = 1; i < 10; i++) if (open(a + (b - a) * i / 10, t)) n++; return n >= 4; };
  /** a floor plan as a few overlapping boxes, each of which gets its own ridge */
  function rects(m, frontY) {
    const g = m[0], hs = m.slice(1), xs = [...new Set(g.concat(...hs).map((p) => p[0]))].sort((a, b) => a - b), ys = [...new Set(g.concat(...hs).map((p) => p[1]))].sort((a, b) => a - b), nx = xs.length - 1, ny = ys.length - 1, full = [], free = [], out = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2; full[i * ny + j] = free[i * ny + j] = inside(x, y, g) && !hs.some((h) => inside(x, y, h)); }
    for (let guard = 0; guard < 24; guard++) {
      let best = null; for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) { let jm = ny; for (let i1 = i0; i1 < nx && jm > j0; i1++) { let j1 = j0; while (j1 < jm && free[i1 * ny + j1]) j1++; jm = j1; if (jm > j0) { const w = xs[i1 + 1] - xs[i0], d = ys[jm] - ys[j0], s = w * d * Math.min(1, Math.min(w, d) / 8 + 0.3); if (!best || s > best.s) best = { s, i0, j0, i1, j1: jm }; } } } if (!best) break;
      for (let i = best.i0; i <= best.i1; i++) for (let j = best.j0; j < best.j1; j++) free[i * ny + j] = false;
      const bx = [xs[best.i0], ys[best.j0], xs[best.i1 + 1], ys[best.j1]], w = bx[2] - bx[0], d = bx[3] - bx[1], main = !out.length; let alongX = w >= d;
      if (!main) { const out4 = [[(bx[0] + bx[2]) / 2, bx[1] - 0.6], [(bx[0] + bx[2]) / 2, bx[3] + 0.6], [bx[0] - 0.6, (bx[1] + bx[3]) / 2], [bx[2] + 0.6, (bx[1] + bx[3]) / 2]].map((p) => !inside(...p, g)), face = frontY ? out4[plan.front === 's' ? 0 : 1] : out4[plan.front === 'w' ? 2 : 3]; if (Math.max(w, d) / Math.min(w, d) < 1.6) alongX = face ? !frontY : !(out4[0] || out4[1]) || (out4[2] || out4[3]) && w >= d;
        const M = out[0].box, half = (alongX ? d : w) / 2 + 1; if (alongX) { if (!out4[2] && bx[0] >= M[2] - 0.1) bx[0] -= Math.min(half, (M[2] - M[0]) / 2); if (!out4[3] && bx[2] <= M[0] + 0.1) bx[2] += Math.min(half, (M[2] - M[0]) / 2); } else { if (!out4[0] && bx[1] >= M[3] - 0.1) bx[1] -= Math.min(half, (M[3] - M[1]) / 2); if (!out4[1] && bx[3] <= M[1] + 0.1) bx[3] += Math.min(half, (M[3] - M[1]) / 2); } }
      out.push({ box: bx, alongX, main });
    }
    return out;
  }
  const square = (m) => m.every((g) => g.every((p, i) => { const q = g[(i + 1) % g.length]; return Math.abs(p[0] - q[0]) < 0.3 || Math.abs(p[1] - q[1]) < 0.3; }));
  /** an outline with angled walls that still fills most of its box (a cut corner, a bay, a slanted side) gets a hip roof over the box; anything looser stays flat */
  const boxed = (m) => { const xs = m[0].map((p) => p[0]), ys = m[0].map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), holes = m.slice(1).reduce((t, g) => t + Math.abs(area(g)), 0); return (Math.abs(area(m[0])) - holes) / ((x1 - x0) * (y1 - y0) || 1) >= 0.74 ? [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] : null; };
  const cap = (m, level) => { const z = wallTop(level), box = plan.roof.type !== 'flat' && !square(m) && boxed(m); return plan.roof.type === 'flat' || (!square(m) && !box) ? flatRoof(m, z) : box ? pitched(box, z, true) : pitched(m, z); };
  if (two) { for (const m of foot[2]) cap(m, 2); let low; try { low = foot[1].flatMap((m) => PC.difference(m, ...foot[2].map((k) => [k[0]]))).map((m) => m.map((g) => tidyRing(g.slice(0, -1)))); } catch (e) { low = []; } for (const m of low) if (m[0].length > 2 && area(m[0]) > 8) flatRoof([m[0]], f2z - 0.65); } else for (const m of foot[1]) cap(m, 1);
  /* stairs: one straight flight along the longer side of the stair room */
  const stairs = []; for (const r of rooms.filter((q) => q.type === 'stairs' && q.level === 1 && two)) {
    const b = bounds(r.poly), ax = b[2] - b[0] >= b[3] - b[1], len = ax ? b[2] - b[0] : b[3] - b[1], wide = Math.min(4, ax ? b[3] - b[1] : b[2] - b[0]), n = Math.ceil(f2z / 0.62), run = Math.min(0.92, (len - 2.2) / n), up = openings.find((o) => o.level === 1 && o.rooms.includes(r.slug)), s0 = up ? (ax ? (up.rect[0] + up.rect[2]) / 2 - b[0] < len / 2 : (up.rect[1] + up.rect[3]) / 2 - b[1] < len / 2) : true, F = { sid: 'floor:stairs', label: 'Stairs', room: r.slug, level: 'f1', side: 'in', mat: fin('wood_floor', 'natural_white_oak') };
    for (let i = 0; i < n; i++) { const p = 2.1 + i * run, a = s0 ? p : len - p - run, z = f2z / n * (i + 1), c0 = ax ? [b[0] + a, b[1], 0] : [b[0], b[1] + a, 0], c1 = ax ? [b[0] + a + run, b[1] + wide, z] : [b[0] + wide, b[1] + a + run, z]; box(F, c0, c1, { step: 3, solid: true }); }
    const e = 2.1 + n * run; if (len - e > 0.3) { const a = s0 ? e : 0; box(F, ax ? [b[0] + a, b[1], f2z - 0.3] : [b[0], b[1] + a, f2z - 0.3], ax ? [b[0] + a + len - e, b[1] + wide, f2z] : [b[0] + wide, b[1] + a + len - e, f2z], { step: 3, solid: true }); }
    stairs.push(r.slug);
  }

  /* ---------- the yard ---------- */
  const fb = bounds(foot[1].flatMap((m) => m[0])), F = { s: [0, -1], n: [0, 1], e: [1, 0], w: [-1, 0] }[plan.front], pad = { front: 28, back: 36, side: 14 }, yb = [fb[0] - (F[0] < 0 ? pad.front : F[0] > 0 ? pad.back : pad.side), fb[1] - (F[1] < 0 ? pad.front : F[1] > 0 ? pad.back : pad.side), fb[2] + (F[0] > 0 ? pad.front : F[0] < 0 ? pad.back : pad.side), fb[3] + (F[1] > 0 ? pad.front : F[1] < 0 ? pad.back : pad.side)], yard = boxOf(yb);
  const edgeAt = (p) => (F[0] ? [F[0] > 0 ? yb[2] : yb[0], p[1]] : [p[0], F[1] > 0 ? yb[3] : yb[1]]), strip = (a, b, w) => { const x = [a, b], q = bounds(x); return boxOf(Math.abs(b[0] - a[0]) < Math.abs(b[1] - a[1]) ? [q[0] - w / 2, q[1], q[2] + w / 2, q[3]] : [q[0], q[1] - w / 2, q[2], q[3] + w / 2]); };
  const doorOut = (o) => { const s = o.rooms[0] === 'outside' ? 1 : -1; return [o.n[0] * s, o.n[1] * s]; }, faces = (o, d) => { const n = doorOut(o); return n[0] * d[0] + n[1] * d[1] > 0.7; };
  const garage = openings.find((o) => o.kind === 'garage'), front = openings.find((o) => o.style === 'front'), back = openings.filter((o) => o.out && o.level === 1 && o !== front && (o.style === 'slider' || o.style === 'door')).sort((a, b) => (b.style === 'slider') - (a.style === 'slider') || faces(b, F.map((v) => -v)) - faces(a, F.map((v) => -v)))[0];
  const solidFoot = foot[1].map((m) => offset(m[0], -OUT)), clearOf = (p, polys) => { try { return minus(p, polys); } catch (e) { return [[p]]; } }, first = (p, polys) => { const l = clearOf(p, polys).map((g) => tidyRing(g[0])).filter((g) => g.length > 2).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a))); return l[0] || p; };
  let drive = null; if (garage) { const n = doorOut(garage), c = garage.o.at, w = garage.o.w + 2; if (faces(garage, F)) drive = strip([c[0] + n[0] * OUT, c[1] + n[1] * OUT], edgeAt(c), w); else { const p = [c[0] + n[0] * 12, c[1] + n[1] * 12], q = strip(p, edgeAt(p), 14), a = strip([c[0] + n[0] * OUT, c[1] + n[1] * OUT], [c[0] + n[0] * 19, c[1] + n[1] * 19], w), u = union([a, q]); drive = u.length === 1 ? tidyRing(u[0][0]) : a; } drive = first(drive, solidFoot); }
  const porchAt = front || back, pn = porchAt ? doorOut(porchAt) : F, pc = porchAt ? porchAt.o.at : [(fb[0] + fb[2]) / 2, fb[1]], pu = [-pn[1], pn[0]], pads = (w, d, s0 = OUT, shift = 0) => { const P = (s, k) => [pc[0] + pn[0] * k + pu[0] * (s + shift), pc[1] + pn[1] * k + pu[1] * (s + shift)]; return boxOf(bounds([P(-w / 2, s0), P(w / 2, s0 + d)])); };
  const porch = first(pads(8, 5), solidFoot); let walk = null; { const s = [pc[0] + pn[0] * (OUT + 5), pc[1] + pn[1] * (OUT + 5)]; walk = first(strip(s, edgeAt(s), 4), [...solidFoot, porch, ...(drive ? [drive] : [])]); }
  let patio; { const o = back || porchAt, n = o ? doorOut(o) : F.map((v) => -v), c = o ? o.o.at : [(fb[0] + fb[2]) / 2, fb[3]], u = [-n[1], n[0]], P = (s, k) => [c[0] + u[0] * s + n[0] * k, c[1] + u[1] * s + n[1] * k]; patio = o === front || !o ? boxOf([fb[0] + 2, F[1] < 0 ? fb[3] + OUT : fb[1] - OUT - 10, fb[0] + 16, F[1] < 0 ? fb[3] + OUT + 10 : fb[1] - OUT]) : boxOf(bounds([P(-8, OUT), P(8, OUT + 12)])); patio = first(patio, [...solidFoot, porch]); }
  // planting beds along the front, clear of door, drive and porch
  const beds = []; for (const m of foot[1]) { const g = offset(m[0], -OUT); for (let i = 0; i < g.length; i++) { const a = g[i], b = g[(i + 1) % g.length], u = unit(a, b), n = [u[1], -u[0]]; if (n[0] * F[0] + n[1] * F[1] < 0.9 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 5) continue; const p = [a, b, [b[0] + n[0] * 3.2, b[1] + n[1] * 3.2], [a[0] + n[0] * 3.2, a[1] + n[1] * 3.2]]; for (const k of clearOf(p, [porch, walk, ...(drive ? [drive] : [])].map((q) => offset(tidyRing(q.slice()), -0.4)))) if (Math.abs(area(k[0])) > 8 && minSide(k[0]) > 1.5) beds.push({ id: `bed${beds.length + 1}`, poly: tidyRing(k[0]) }); } }
  function minSide(p) { const b = bounds(p); return Math.min(b[2] - b[0], b[3] - b[1]); }
  const Y = (sid, label, mat, extra) => ({ sid, label, room: 'outside', level: 'site', side: 'out', mat, ...extra });
  const hard = [...solidFoot, porch, patio, walk, ...(drive ? [drive] : []), ...beds.map((b) => b.poly)]; let grass; try { grass = PC.difference([yard], ...hard.map((p) => [p])).map((m) => m.map((g) => g.slice(0, -1))); } catch (e) { grass = [[yard]]; }
  flat(Y('lawn', 'Lawn', fin('lawn', 'lawn')), grass, GRADE, true, { step: 4 }); flat(Y('porch', 'Porch', fin('paving', 'concrete')), [[porch]], -0.12, true); flat(Y('patio', 'Patio', fin('paving', 'concrete')), [[patio]], -0.25, true); flat(Y('walk', 'Front walk', fin('paving', 'concrete')), [[walk]], GRADE + 0.06, true); if (drive) flat(Y('drive', 'Driveway', fin('paving', 'concrete')), [[drive]], GRADE + 0.05, true, { step: 4 }); for (const b of beds) flat(Y('beds', 'Bed mulch', fin('mulch', 'brown')), [[b.poly]], GRADE + 0.12, true);
  const rim = (sid, label, mat, p, z) => { for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; quad(Y(sid, label, mat), [a[0], a[1], GRADE - 0.1], [b[0] - a[0], b[1] - a[1], 0], [0, 0, z - GRADE + 0.1], { step: 5 }); } }; rim('porch', 'Porch', fin('paving', 'concrete'), porch, -0.12); rim('patio', 'Patio', fin('paving', 'concrete'), patio, -0.25);
  for (const [p, z] of [[porch, -0.12], [patio, -0.25]]) { const b = bounds(p); collideQuad([b[0], b[1], z], [b[2] - b[0], 0, 0], [0, b[3] - b[1], 0]); }
  { // past the lot: a sidewalk, the street, and grass to the trees
    const far = 190, c = [(yb[0] + yb[2]) / 2, (yb[1] + yb[3]) / 2], big = boxOf([c[0] - far, c[1] - far, c[0] + far, c[1] + far]), e = (d0, d1) => boxOf(bounds(F[0] ? [[(F[0] > 0 ? yb[2] : yb[0]) + F[0] * d0, c[1] - far], [(F[0] > 0 ? yb[2] : yb[0]) + F[0] * d1, c[1] + far]] : [[c[0] - far, (F[1] > 0 ? yb[3] : yb[1]) + F[1] * d0], [c[0] + far, (F[1] > 0 ? yb[3] : yb[1]) + F[1] * d1]])), side = e(0.5, 5), street = e(9, 33); let rest; try { rest = PC.difference([big], [yard], [side], [street]).map((m) => m.map((g) => g.slice(0, -1))); } catch (x) { rest = []; }
    const G = { recolour: false }; flat(Y('fixed:grass', 'Grass', fin('lawn', 'lawn'), G), rest, GRADE - 0.03, true, { step: 40 }); flat(Y('fixed:sidewalk', 'Sidewalk', fin('paving', 'concrete'), G), [[side]], GRADE, true, { step: 40 }); if (!mats.has('street')) mats.set('street', { name: 'street', kind: 'std', color: [0.09, 0.09, 0.09], tint: [0.75, 0.75, 0.78], avg: [0.1, 0.1, 0.1], rough: 0.95, metal: 0, maps: { col: 'asphalt_col.webp', nrm: 'asphalt_nrm.webp' }, repeat: [0.1, 0.1] }); flat(Y('fixed:street', 'Street', 'street', G), [[street]], GRADE - 0.12, true, { step: 40 });
  }

  /* ---------- built-in things, from the kit ---------- */
  const names = new Set();
  /** put one kit piece into the house as a built-in part. o: {room, level, at, rz, name, id, w, h (stretched to), sx, open, side} */
  function part(item, kind, o) {
    const spec = kit.KIT_ITEMS[item]; if (!spec) return null; let id = `b:${o.room}:${o.id || kind}`, n = 1; while (names.has(id)) id = `b:${o.room}:${o.id || kind}-${++n}`; names.add(id);
    const num = parts.length + 1, th = (o.rz || 0) * RAD, cos = Math.cos(th), sin = Math.sin(th), kx = o.w ? o.w * FT / spec.size[0] : o.sx || 1, ky = o.h ? o.h * FT / spec.size[1] : 1, kz = o.sz || 1, lv = o.side === 'out' ? (o.level === 2 ? 'f2' : 'f1') : kind === 'can' ? (o.level === 2 || !two ? 'ceil2' : 'ceil1') : o.level === 2 ? 'f2' : 'f1', b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], sids = new Set(), colours = {};
    const hinge = o.open ? -spec.size[0] / 2 + 0.05 : 0, ha = (o.open || 0) * RAD;
    for (const e of kit.buildSpec(spec)) {
      const w = wear(kind, e, o, spec), g = e.geo.attributes, m = bucket({ sid: w.sid, label: w.label, recolour: w.recolour, room: o.room, level: lv, side: o.side || 'in', mat: w.mat, built: num }), at = m.P.length / 3, leaf = o.open && !/^frame$/.test(e.slot), I = e.geo.index.array; sids.add(w.sid); if (w.slot && !(w.slot in colours)) colours[w.slot] = w.sid;
      for (let i = 0; i < g.position.count; i++) {
        let x = g.position.getX(i), y = g.position.getY(i) * ky, z = g.position.getZ(i) * kz, nx = g.normal.getX(i) / kx, ny = g.normal.getY(i) / ky, nz = g.normal.getZ(i) / kz;
        if (leaf) { const dx = x - hinge, c = Math.cos(ha), s = Math.sin(ha), x2 = hinge + dx * c + z * s, z2 = -dx * s + z * c; x = x2; z = z2; const n2 = nx * c + nz * s; nz = -nx * s + nz * c; nx = n2; }
        x *= kx; const l = Math.hypot(nx, ny, nz) || 1, X = (x * cos + z * sin) / FT + o.at[0], Y2 = -(-x * sin + z * cos) / FT + o.at[1], Z = y / FT + o.at[2], q = [X, Y2, Z]; for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], q[k]); b[k + 3] = Math.max(b[k + 3], q[k]); }
        m.P.push(X * FT, Z * FT, -Y2 * FT); m.N.push((nx * cos + nz * sin) / l, ny / l, (-nx * sin + nz * cos) / l);
      }
      for (let i = 0; i < I.length; i++) m.I.push(I[i] + at);
    }
    const rec = { id, kind, name: o.name || spec.name, room: o.room, level: o.side === 'out' ? 0 : o.level, at: o.at.map(r3), rz: o.rz || 0, size: [r3(b[3] - b[0]), r3(b[4] - b[1]), r3(b[5] - b[2])], box: b.map(r3), attach: spec.place, sids: [...sids], colours, ...(o.side ? { side: o.side } : {}), ...(o.opening ? { opening: o.opening } : {}), ...(o.on ? { on: o.on } : {}), ...(o.with ? { with: o.with } : {}), ...(spec.surface ? { surface: true } : {}), ...(o.open ? { swing: { hinge: 'left', to: o.open > 0 ? 'back' : 'front', open: Math.abs(o.open) } } : {}) }; parts.push(rec);
    if (!/^(door|frontdoor|can|lightbar|mirror|towelbar|tpholder|wallcab|hood|coachlight|window|rod|faucet|showerhead)$/.test(kind)) solidBox(b, num);
    if (kind === 'window' || kind === 'slider') solidBox(b, num);
    return rec;
  }
  function solidBox([x0, y0, z0, x1, y1, z1], n) { const X = [x1 - x0, 0, 0], Y1 = [0, y1 - y0, 0], Z = [0, 0, z1 - z0]; collideQuad([x0, y0, z0], X, Z, n); collideQuad([x0, y1, z0], X, Z, n); collideQuad([x0, y0, z0], Y1, Z, n); collideQuad([x1, y0, z0], Y1, Z, n); collideQuad([x0, y0, z1], X, Y1, n); }
  const roomLabel = (id) => (byId.get(id) ? byId.get(id).name : 'Outside');
  /** which surface and material a colour of a kit piece becomes, so that finishes work on built-in things too */
  function wear(kind, e, o, spec) {
    const own = (label = 'Fixtures') => { const h = e.color || '#cccccc'; return { sid: `fixed:${e.slot[0] === '#' ? 'part' : e.slot}`, label, recolour: false, mat: plain(h, e.rough, e.metal), slot: e.slot[0] === '#' ? null : e.slot }; };
    if (e.mat === 'glass') return { sid: 'fixed:glass', label: 'Glass', recolour: false, mat: glass() };
    if (e.mat === 'glow') return { sid: 'fixed:light', label: 'Light', recolour: false, mat: plain('#fff4e2', 0.5, 0, 'emit') };
    if (e.mat === 'mirror') return { sid: 'fixed:mirror', label: 'Mirror', recolour: false, mat: plain('#dfe3e4', 0.06, 1) };
    const s = e.slot, metal = { sid: 'hardware', label: 'Hardware', mat: fin('hardware', 'brushed_nickel'), slot: s }, cab = { sid: `cab:${o.room}`, label: `${roomLabel(o.room)}: cabinets`, mat: colourOr(look.cabinets, 'cabinet', /bath/.test(byId.get(o.room)?.type) ? 'dusty_blue' : 'natural_oak'), slot: s };
    if (kind === 'door') return s === 'door' ? { sid: 'doors', label: 'Inside doors', mat: fin('paint', 'gallery_white'), slot: s } : s === 'frame' ? { sid: 'trim', label: 'Trim and baseboards', mat: trimMat, slot: s } : s === 'metal' ? metal : own();
    if (kind === 'frontdoor') return s === 'door' ? { sid: 'frontdoor', label: 'Front door', mat: colourOr(look.frontdoor, 'accent', 'sunflower_yellow'), slot: s } : s === 'frame' ? { ...XT, slot: s } : s === 'metal' ? metal : own();
    if (kind === 'garagedoor') return s === 'door' ? { sid: 'garagedoor', label: 'Garage door', mat: colourOr(look.garagedoor, 'garage', 'warm_cream'), slot: s } : own();
    if (kind === 'window' || kind === 'slider') return s === 'frame' || s === 'sash' || s === 'door' ? { sid: 'winframes', label: 'Window frames', mat: colourOr(look.trim, 'exterior_paint', 'linen_white'), slot: s } : own();
    if (/^(basecab|wallcab|tallcab|vanity|island)$/.test(kind)) { if (s === 'top') return { sid: `counter:${o.room}`, label: `${roomLabel(o.room)}: counter`, mat: fin('counter', o.room.startsWith('bath') ? 'white_quartz' : 'warm_vein_marble_look'), slot: s }; if (s === 'body' || s === 'front' || s === 'legs') return kind === 'island' ? { ...cab, sid: 'cab:island', label: 'Island cabinets', mat: colourOr(look.cabinets, 'cabinet', 'eucalyptus') } : cab; if (s === 'metal') return metal; if (s === 'faucet') return { sid: `faucet:${o.room}`, label: `${roomLabel(o.room)}: faucet`, mat: fin('hardware', 'brushed_nickel'), slot: s }; }
    if (/^(fridge|cooktop|hood|dishwasher|washer|dryer|oven|microwave)$/.test(kind)) return { ...own('Appliances'), sid: 'appliances', label: 'Appliances', recolour: false };
    if (s === 'metal' && /^(towelbar|tpholder|lightbar|shower|tub|showerhead|toilet|rod)$/.test(kind)) return metal;
    return own();
  }
  /* doors and windows */
  for (const q of openings) {
    const o = q.o, n = q.out ? doorOut(q) : null, mid = q.out ? (OUT - HW) / 2 : 0, at = n ? [o.at[0] + n[0] * mid, o.at[1] + n[1] * mid, q.sill] : [o.at[0], o.at[1], q.sill], rzOf = (v) => (Math.round(Math.atan2(v[0], -v[1]) / RAD) + 360) % 360, room = q.rooms.find((id) => id !== 'outside'), name = roomLabel(room), h = q.head - q.sill;
    if (o.kind === 'window') part(o.w > 4.6 ? 'kit:window_casement' : 'kit:window_double', 'window', { room, level: o.level, at, rz: rzOf(n), w: o.w, h, name: `${name} window`, opening: q.id });
    else if (o.kind === 'slider') part('kit:door_pair_glass', 'window', { room, level: o.level, at, rz: rzOf(n), w: o.w, h, name: `${name} glass doors`, id: 'glass-doors', opening: q.id });
    else if (o.kind === 'garage') part('kit:garage_windows', 'garagedoor', { room, level: 1, at, rz: rzOf(n), w: o.w, h, name: 'Garage door', opening: q.id });
    else if (o.kind === 'front') part('kit:frontdoor_craftsman', 'frontdoor', { room, level: 1, at, rz: rzOf(n), w: o.w, h, name: 'Front door', opening: q.id });
    else if (o.kind === 'door') { // it swings into the room it belongs to
      const small = q.rooms.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => rank(a) - rank(b))[0], into = q.rooms[0] === small.id ? q.n : q.n.map((v) => -v); part(q.out ? 'kit:door_glass' : 'kit:door_shaker', 'door', { room: small.id, level: o.level, at, rz: rzOf(into), w: o.w, h, name: `${roomLabel(small.id)} door`, opening: q.id, open: q.out ? 0 : -82 });
    }
  }
  function rank(r) { return { bedroom: 0, primary: 0, office: 1, laundry: 2, bath: 0, powder: 1, closet: 6, pantry: 5, hall: 9, garage: 8 }[r.type] ?? 7; }

  /* kitchens, baths, laundry, closets */
  const taken = new Map(rooms.map((r) => [r.slug + r.level, []])), hit = (a, b, g = 0.02) => a[0] < b[2] - g && b[0] < a[2] - g && a[1] < b[3] - g && b[1] < a[3] - g;
  for (const r of rooms) for (const q of openings) { if (q.level !== r.level || !q.rooms.includes(r.slug) || q.kind === 'window') continue; const o = q.o, s = q.rooms[0] === r.slug ? 1 : -1, d = q.kind === 'opening' ? 2 : 2.6, P = (a, k) => [o.at[0] + o.u[0] * a + q.n[0] * k * s, o.at[1] + o.u[1] * a + q.n[1] * k * s]; taken.get(r.slug + r.level).push(bounds([P(-o.w / 2 - 0.15, 0), P(o.w / 2 + 0.15, d)])); }
  /** straight walls of a room with the stretches where something `deep` and `tall` can stand: {a, u, n, rz, free: [[t0, t1], ...]} */
  function stretches(r, deep, tall) {
    const T = taken.get(r.slug + r.level), out = [];
    for (const w of walls) { if (w.room !== r.slug || w.level !== r.level || Math.max(Math.abs(w.normal[0]), Math.abs(w.normal[1])) < 0.999) continue; const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), u = unit(w.a, w.b), n = w.normal, ok = []; for (let t = 0; t <= L - 0.24; t += 0.25) { const c = [[t + 0.01, 0.02], [t + 0.24, deep]].map(([s, d]) => [w.a[0] + u[0] * s + n[0] * d, w.a[1] + u[1] * s + n[1] * d]), b = bounds(c); ok.push(c.every((p) => inside(p[0], p[1], r.poly)) && !T.some((k) => hit(k, b, 0.001)) && !w.openings.some((id) => { const q = openings.find((k) => k.id === id), p = q.o.at, s = (p[0] - w.a[0]) * u[0] + (p[1] - w.a[1]) * u[1]; return q.sill - r.floorZ < tall && t + 0.24 > s - q.o.w / 2 - 0.1 && t < s + q.o.w / 2 + 0.1; })); }
      const free = []; let s = -1; ok.forEach((v, i) => { if (v && s < 0) s = i; if ((!v || i === ok.length - 1) && s >= 0) { free.push([s * 0.25, (v ? i + 1 : i) * 0.25]); s = -1; } }); if (free.length) { free[free.length - 1][1] = Math.min(free[free.length - 1][1], L); out.push({ w, a: w.a, u, n, L, rz: (Math.round(Math.atan2(n[0], -n[1]) / RAD) + 360) % 360, free }); } }
    return out;
  }
  const spotOn = (s, t, z, d = 0) => [s.a[0] + s.u[0] * t + s.n[0] * d, s.a[1] + s.u[1] * t + s.n[1] * d, z];
  function claim(r, s, t0, t1, deep) { taken.get(r.slug + r.level).push(bounds([spotOn(s, t0, 0), spotOn(s, t1, 0, deep)])); }
  /** one piece on the best free stretch, or by a point; returns the piece and where along the wall it stands */
  function stand(r, item, kind, w, deep, { near, tall = 3.4, high, ...o } = {}) {
    let best = null; for (const s of stretches(r, deep, tall)) for (const [a, b] of s.free) { if (b - a < w - 0.01) continue; const t = near ? Math.min(b - w / 2, Math.max(a + w / 2, (near[0] - s.a[0]) * s.u[0] + (near[1] - s.a[1]) * s.u[1])) : a < 0.3 ? a + w / 2 : s.L - b < 0.3 ? b - w / 2 : (a + b) / 2, p = spotOn(s, t, 0, deep / 2), cost = near ? Math.hypot(p[0] - near[0], p[1] - near[1]) : (b - a - w) * 0.5 + (o.far ? -Math.hypot(p[0] - o.far[0], p[1] - o.far[1]) : 0); if (!best || cost < best.cost) best = { cost, s, t }; }
    if (!best) return null; const { s, t } = best, spec = kit.KIT_ITEMS[item], d = spec.size[2] / FT / 2 + 0.03; claim(r, s, t - w / 2, t + w / 2, deep);
    return { s, t, p: part(item, kind, { room: r.slug, level: r.level, rz: s.rz, at: spec.place === 'wall' ? spotOn(s, t, r.floorZ + (high || spec.y / FT)) : spotOn(s, t, r.floorZ, d), sx: w / (spec.size[0] / FT), ...o }) };
  }
  const onWall = (r, s, t, item, kind, o = {}) => { const spec = kit.KIT_ITEMS[item]; return part(item, kind, { room: r.slug, level: r.level, rz: s.rz, at: spotOn(s, t, r.floorZ + (o.high || spec.y / FT)), ...o }); };
  const windowAt = (s, t0, t1, z) => s.w.openings.some((id) => { const q = openings.find((k) => k.id === id), c = (q.o.at[0] - s.a[0]) * s.u[0] + (q.o.at[1] - s.a[1]) * s.u[1]; return t1 > c - q.o.w / 2 - 0.35 && t0 < c + q.o.w / 2 + 0.35 && q.head > z; });
  function kitchen(r) {
    const deep = 2.12, white = false; void white; const list = stretches(r, deep, 3.2).flatMap((s) => s.free.map(([a, b]) => ({ s, a, b, len: b - a }))).filter((k) => k.len >= 1.4).sort((a, b) => b.len - a.len); if (!list.length) return;
    const need = list[0].len < 9 ? ['range', 'base', 'sink'] : ['fridge', 'base', 'range', 'base', 'sink', 'dish', 'base'], W = { fridge: 3, range: 2.5, base: 1.5, sink: 2.75, dish: 2 }, laid = []; let left = need.slice(); const cabs = [];
    const place = (k, s, t0, w) => { const z = r.floorZ, t = t0 + w / 2, at = spotOn(s, t, z, deep / 2 - 0.02), base = { room: r.slug, level: r.level, rz: s.rz, at }; claim(r, s, t0, t0 + w, deep); laid.push({ k, s, t0, t1: t0 + w });
      if (k === 'fridge') part('kit:fridge_french_36', 'fridge', { ...base, at: spotOn(s, t, z, 1.33), sx: (w - 0.06) / 2.99, name: 'Fridge' }); else if (k === 'range') { const c = part('kit:range_30', 'cooktop', { ...base, at: spotOn(s, t, z, 1.18), sx: (w - 0.02) / 2.5, name: 'Range', id: 'range' }); if (!windowAt(s, t0, t0 + w, z + 5)) onWall(r, s, t, 'kit:hood_chimney_30', 'hood', { name: 'Range hood', with: c ? [] : [] }); } else if (k === 'sink') part('kit:sinkbase_white_30', 'basecab', { ...base, sx: w / 2.5, name: 'Sink cabinet', id: 'sink' }); else if (k === 'dish') { part('kit:dishwasher_steel', 'dishwasher', { ...base, sx: (w - 0.02) / 1.97, name: 'Dishwasher' }); topOver(r, s, t0, w); }
      else part(w > 2.6 ? 'kit:base_white_36' : w > 1.9 ? 'kit:base_white_24' : 'kit:base_white_18', 'basecab', { ...base, sx: w / (w > 2.6 ? 3 : w > 1.9 ? 2 : 1.5), name: 'Base cabinet', id: 'cabinet' }); };
    function topOver(r2, s, t0, w) { part('kit:counter_quartz_72', 'counter', { room: r2.slug, level: r2.level, rz: s.rz, at: spotOn(s, t0 + w / 2, r2.floorZ + 2.87, deep / 2 - 0.02), sx: w / 6, sy: 1, name: 'Counter', id: 'counter' }); }
    for (const run of list) { // later runs start clear of the corner that an earlier one fills
      if (!left.length) break; const now = stretches(r, deep, 3.2).find((s) => s.w === run.s.w); if (!now) continue; const f = now.free.map(([a, b]) => ({ a, b })).sort((x, y) => y.b - y.a - x.b + x.a)[0]; let t = f.a, end = f.b; const pieces = []; let sum = 0;
      while (left.length && sum + W[left[0]] <= end - t + 0.01) { sum += W[left[0]]; pieces.push(left.shift()); } if (!pieces.length) continue; let spare = end - t - sum; const nb = pieces.filter((k) => k === 'base').length;
      if (nb) { const g = Math.min(1.5, spare / nb); spare -= g * nb; for (const k of pieces) { const w = W[k] + (k === 'base' ? g : 0); place(k, now, t, w); t += w; } } else for (const k of pieces) { place(k, now, t, W[k]); t += W[k]; }
      while (spare >= 1.2) { const w = Math.min(3, spare < 4.2 && spare > 3 ? spare / 2 : spare); place('base', now, t, w); t += w; spare -= w; }
    }
    if (!laid.some((q) => q.k === 'fridge')) stand(r, 'kit:fridge_french_36', 'fridge', 3.05, 2.7, { near: laid[0] && spotOn(laid[0].s, laid[0].t0, 0), tall: 6, name: 'Fridge' });
    // uppers and backsplash
    for (const q of laid) { const { s, t0, t1 } = q, z = r.floorZ; if (q.k === 'fridge') continue; if (!windowAt(s, t0, t1, z + 3.2)) { const n = s.n, o = spotOn(s, t1, z + 2.99, 0.03); quad({ sid: 'backsplash', label: 'Kitchen backsplash', room: r.slug, level: r.level === 2 ? 'f2' : 'f1', side: 'in', mat: fin('backsplash', 'white_zellige') }, o, [-s.u[0] * (t1 - t0), -s.u[1] * (t1 - t0), 0], [0, 0, q.k === 'range' ? 2.6 : 1.5]); void n; } if (q.k !== 'range' && !windowAt(s, t0, t1, z + 4)) { const w = t1 - t0; onWall(r, s, (t0 + t1) / 2, w > 2.1 ? 'kit:wallcab_white_30' : 'kit:wallcab_white_18', 'wallcab', { sx: w / (w > 2.1 ? 2.5 : 1.5), name: 'Wall cabinet', id: 'upper' }); } } void cabs;
    // an island where there is floor for it
    const T = taken.get(r.slug + r.level), b = bounds(r.poly); let best = null; for (const [w, item] of [[8, 'kit:island_oak_8'], [6, 'kit:island_sage_6'], [5, 'kit:island_white_5']]) { if (best) break; for (const turn of [0, 90]) { const hw = turn ? 1.63 : w / 2, hd = turn ? w / 2 : 1.63; for (let x = b[0] + hw + 3; x <= b[2] - hw - 3; x += 0.25) for (let y = b[1] + hd + 3; y <= b[3] - hd - 3; y += 0.25) { const c = [x - hw - 3.1, y - hd - 3.1, x + hw + 3.1, y + hd + 3.1], body = [x - hw, y - hd, x + hw, y + hd]; if (!boxOf(body).every((p) => inside(...p, r.poly)) || T.some((k) => hit(k, body)) || laid.some((q) => hit(bounds([spotOn(q.s, q.t0, 0), spotOn(q.s, q.t1, 0, deep)]), c))) continue; const m = -Math.abs(x - (b[0] + b[2]) / 2) - Math.abs(y - (b[1] + b[3]) / 2); if (!best || m > best.m) best = { m, x, y, turn, item }; } } }
    if (best) { const main = laid.find((q) => q.k === 'range') || laid[0], rz = best.turn ? (main && main.s.n[0] > 0 ? 270 : 90) : main && main.s.n[1] < 0 ? 180 : 0; T.push([best.x - 1.7, best.y - 1.7, best.x + 1.7, best.y + 1.7]); part(best.item, 'island', { room: r.slug, level: r.level, at: [best.x, best.y, r.floorZ], rz, name: 'Island' }); }
  }
  function vanity(r, near, w0) { for (const [w, item, d] of [[5, 'kit:vanity_white_60', 1.75], [4, 'kit:vanity_walnut_48', 1.75], [3, 'kit:vanity_white_36', 1.75], [2, 'kit:vanity_white_24', 1.5], [1.67, 'kit:sink_wall', 1.35]]) { if (w > (w0 || 5)) continue; const q = item === 'kit:sink_wall' ? stand(r, item, 'sink', w, d + 0.2, { near, name: 'Sink' }) : stand(r, item, 'vanity', w, d + 0.1, { near, name: 'Vanity' }); if (!q) continue; if (!windowAt(q.s, q.t - 1.2, q.t + 1.2, r.floorZ + 4)) { onWall(r, q.s, q.t, 'kit:mirror_bath_arch', 'mirror', { name: 'Mirror', sx: w > 3.5 ? 1.5 : 1 }); if (H >= 8) onWall(r, q.s, q.t, 'kit:lightbar_globes', 'lightbar', { name: 'Vanity light', high: 7.1 }); } lights.push({ at: spotOn(q.s, q.t, r.floorZ + 7, 0.6), room: r.slug, level: r.level, w: 0.8 }); return q; } return null; }
  const toilet = (r, near) => stand(r, 'kit:toilet_skirted', 'toilet', 2.3, 2.5, { near, name: 'Toilet', sx: 1 }), tub = (r, near) => stand(r, 'kit:tub_alcove_60', 'tub', 5, 2.7, { near, name: 'Tub' }) , shower = (r, near) => stand(r, 'kit:shower_walkin_60', 'shower', 5, 2.75, { near, name: 'Shower', tall: 7 }) || stand(r, 'kit:shower_corner_36', 'shower', 3.02, 3.15, { near, name: 'Shower', tall: 7 });
  const own = (r) => plan.fixtures.filter((f) => f.level === r.level && inside(...f.at, byId.get(r.slug).poly));
  for (const r of rooms) {
    const list = own(r), z = r.floorZ;
    for (const f of list) { const k = f.kind, n = f.at; if (k === 'toilet') toilet(r, n); else if (k === 'tub') tub(r, n) || shower(r, n); else if (k === 'shower') shower(r, n) || tub(r, n); else if ((k === 'vanity' || k === 'sink') && r.type !== 'kitchen') { if (r.type === 'laundry') stand(r, 'kit:sink_utility', 'sink', 2, 1.9, { near: n, name: 'Utility sink' }); else vanity(r, n, k === 'sink' ? 3 : 5); } else if (k === 'washer') stand(r, 'kit:washer', 'washer', 2.35, 2.6, { near: n, name: 'Washer' }); else if (k === 'dryer') stand(r, 'kit:dryer', 'dryer', 2.35, 2.6, { near: n, name: 'Dryer' }); else if (r.type !== 'kitchen' && k === 'fridge') stand(r, 'kit:fridge_french_36', 'fridge', 3, 2.7, { near: n, name: 'Fridge', tall: 6 }); }
    const has = (re) => list.some((f) => re.test(f.kind));
    if (r.type === 'kitchen') kitchen(r);
    if (r.type === 'bath' && !list.length) { (r.area > 75 ? [shower, tub] : [tub]).forEach((fn) => fn(r)); vanity(r, null, r.area > 75 ? 5 : 3); toilet(r); }
    if (r.type === 'powder' && !list.length) { toilet(r); vanity(r, null, 2); }
    if (r.type === 'laundry' && !has(/washer|dryer/)) { const q = stand(r, 'kit:washer', 'washer', 2.35, 2.6, { name: 'Washer' }); stand(r, 'kit:dryer', 'dryer', 2.35, 2.6, { name: 'Dryer', near: q ? q.p.at : undefined }); }
    if (r.type === 'closet' || r.type === 'pantry') { const S = stretches(r, 1.2, 6).map((s) => ({ s, f: s.free.slice().sort((a, b) => b[1] - b[0] - a[1] + a[0])[0] })).filter((q) => q.f[1] - q.f[0] > 2).sort((a, b) => b.f[1] - b.f[0] - a.f[1] + a.f[0])[0]; if (S) { const L = S.f[1] - S.f[0], n = Math.max(1, Math.round(L / 4)); for (let i = 0; i < n; i++) onWall(r, S.s, S.f[0] + L / n * (i + 0.5), 'kit:shelf_closet', 'rod', { sx: (L / n - 0.05) / 4, name: 'Shelf and rod', id: 'shelf' }); claim(r, S.s, S.f[0], S.f[1], 1.1); } }
    // ceiling lights, spread over the room
    if (r.type === 'stairs' && r.level === 1 && two) continue; const b = bounds(r.poly), nx = Math.max(1, Math.round((b[2] - b[0]) / 10.5)), ny = Math.max(1, Math.round((b[3] - b[1]) / 10.5)); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { let p = [b[0] + (b[2] - b[0]) * (i + 0.5) / nx, b[1] + (b[3] - b[1]) * (j + 0.5) / ny]; if (!inside(...p, r.poly) || edgeDistance(...p, r.poly) < 1) { if (nx * ny > 1) continue; p = r.centre; } const c = [...p, z < 0 ? H : zOf(r.level) + H]; part('kit:light_disc', 'can', { room: r.slug, level: r.level, at: c, name: 'Ceiling light', id: 'light' }); lights.push({ at: [c[0], c[1], c[2] - 0.3], room: r.slug, level: r.level, w: 1 }); }
  }
  /* a fence around the back */
  { const D = F.map((v) => -v), k = 0.35, q = Y('fence:wood', 'Wood fence', fin('fence', 'fresh_cedar')), at = (p) => p[0] * F[0] + p[1] * F[1], lim = at([(fb[0] + fb[2]) / 2, (fb[1] + fb[3]) / 2]), fenceLine = (a, b, id) => { const u = unit(a, b), L = Math.hypot(b[0] - a[0], b[1] - a[1]), num = parts.length + 1, x = Math.abs(u[0]) > 0.5, b0 = bounds([a, b]), B = [b0[0] - (x ? 0 : 0.06), b0[1] - (x ? 0.06 : 0), GRADE, b0[2] + (x ? 0 : 0.06), b0[3] + (x ? 0.06 : 0), GRADE + 6]; box({ ...q, built: num }, B.slice(0, 3), B.slice(3), { step: 8, solid: true, built: num }); for (let t = 0; t <= L; t += 8) { const p = [a[0] + u[0] * t, a[1] + u[1] * t]; box({ ...q, built: num }, [p[0] - 0.17, p[1] - 0.17, GRADE], [p[0] + 0.17, p[1] + 0.17, GRADE + 6.25], { step: 8 }); } const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, GRADE]; parts.push({ id: `b:yard:${id}`, kind: 'fence', name: 'Fence', room: 'outside', level: 0, side: 'out', at: m.map(r3), rz: x ? 0 : 90, size: [r3(L), 0.4, 6.25], box: B.map(r3), attach: 'floor', sids: ['fence:wood'], colours: { wood: 'fence:wood' } }); };
    const c = [yb[0] + k, yb[1] + k, yb[2] - k, yb[3] - k]; if (F[1]) { const y = F[1] < 0 ? c[3] : c[1], m = Math.max(yb[1], Math.min(yb[3], lim * F[1])); fenceLine([c[0], y], [c[2], y], 'back-fence'); fenceLine([c[0], m], [c[0], y], 'left-fence'); fenceLine([c[2], m], [c[2], y], 'right-fence'); } else { const x = F[0] < 0 ? c[2] : c[0], m = Math.max(yb[0], Math.min(yb[2], lim * F[0])); fenceLine([x, c[1]], [x, c[3]], 'back-fence'); fenceLine([m, c[1]], [x, c[1]], 'left-fence'); fenceLine([m, c[3]], [x, c[3]], 'right-fence'); } void D; }

  /* ---------- places to stand ---------- */
  const mid = [(fb[0] + fb[2]) / 2, (fb[1] + fb[3]) / 2], size = Math.max(fb[2] - fb[0], fb[3] - fb[1]), spots = [], outAt = (d, s) => { const base = [F[0] ? (F[0] > 0 ? fb[2] : fb[0]) : mid[0], F[1] ? (F[1] > 0 ? fb[3] : fb[1]) : mid[1]], u = [-F[1], F[0]]; return [base[0] + F[0] * d + u[0] * s, base[1] + F[1] * d + u[1] * s]; };
  const eyeOut = GRADE + 5.6; { const e = outAt(Math.min(40, 14 + size * 0.42), size * -0.16 * (F[1] || F[0] || 1)); spots.push({ name: 'Front', level: 0, eye: [...e.map(r3), eyeOut + 1], look: [r3(mid[0]), r3(mid[1]), 5.2] }); }
  { const p = centreOf(patio), n = [p[0] - mid[0], p[1] - mid[1]], l = Math.hypot(...n) || 1, d = [n[0] / l, n[1] / l]; spots.push({ name: 'Back yard', level: 0, eye: [...outAt(-(F[1] ? fb[3] - fb[1] : fb[2] - fb[0]) - 28, size * 0.2).map(r3), eyeOut], look: [r3(mid[0]), r3(mid[1]), 5] }, { name: 'Patio', level: 0, eye: [r3(p[0] + d[0] * 9), r3(p[1] + d[1] * 9), eyeOut], look: [r3(p[0] - d[0] * 4), r3(p[1] - d[1] * 4), 3.4] }, { name: 'Front door', level: 0, eye: [r3(pc[0] + pn[0] * 13 + pu[0] * 3), r3(pc[1] + pn[1] * 13 + pu[1] * 3), eyeOut], look: [r3(pc[0]), r3(pc[1]), 4.4] }); }
  for (const r of rooms) { const z = r.floorZ + 5.4, T = parts.filter((p) => p.room === r.slug && p.level === r.level && p.kind !== 'can' && p.box[2] < z && p.box[5] > r.floorZ + 1), wins = openings.filter((o) => o.level === r.level && o.rooms.includes(r.slug) && (o.kind === 'window' || o.style === 'slider')); let best = null; const c = r.centre, b = bounds(r.poly);
    const mx = Math.min(1.6, (b[2] - b[0]) / 2 - 0.01), my = Math.min(1.6, (b[3] - b[1]) / 2 - 0.01), clear = Math.min(1.3, mx - 0.1, my - 0.1); for (let x = b[0] + mx; x <= b[2] - mx + 0.01; x += 0.5) for (let y = b[1] + my; y <= b[3] - my + 0.01; y += 0.5) { if (!inside(x, y, r.poly) || edgeDistance(x, y, r.poly) < clear || T.some((p) => x > p.box[0] - 1 && x < p.box[3] + 1 && y > p.box[1] - 1 && y < p.box[4] + 1)) continue; const v = [c[0] - x, c[1] - y], l = Math.hypot(...v); let s = l; for (const w of wins) { const d = [w.o.at[0] - x, w.o.at[1] - y], m = Math.hypot(...d) || 1; if ((d[0] * v[0] + d[1] * v[1]) / m / (l || 1) > 0.6) s += 0.8; } if (!best || s > best.s) best = { s, eye: [x, y] }; }
    const e = best ? best.eye : [c[0], c[1]]; let t = best ? [e[0] + (c[0] - e[0]) * 1.6, e[1] + (c[1] - e[1]) * 1.6] : [c[0] + 3, c[1]]; { const l = Math.hypot(t[0] - e[0], t[1] - e[1]); if (l < 0.5) t = b[2] - b[0] > b[3] - b[1] ? [e[0] + 8, e[1] + 1] : [e[0] + 1, e[1] + 8]; else if (l < 8) t = [e[0] + (t[0] - e[0]) * 8 / l, e[1] + (t[1] - e[1]) * 8 / l]; } spots.push({ name: r.label, level: r.level, eye: [r3(e[0]), r3(e[1]), z], look: [r3(t[0]), r3(t[1]), r.floorZ + 4] }); }

  /* ---------- hand over ---------- */
  const gl = { ...groups.list, porch: { rooms: ['porch'], lamps: 0 }, patio: { rooms: ['patio'], lamps: 0 } };
  for (const l of lights) gl[groups.of[l.room]].lamps++;
  const manifest = { version: 3, name: plan.name, materials: [...mats.values()], layers: ['sky', 'lamps', 'bounceAM', 'bounceNoon', 'bouncePM'], pages: {}, surfaces, rooms, walls, exteriorWalls: exterior, openings: openings.map(({ o, n, t0, t1, out, ...q }) => q), floors: { 1: { z: 0, ceiling: H }, ...(two ? { 2: { z: f2z, ceiling: f2z + H } } : {}) }, two, stairs: null, footprint: { f1: foot[1].slice().sort((a, b) => area(b[0]) - area(a[0]))[0][0], feet: foot[1].map((m) => m[0]), f2: two ? foot[2][0][0] : null }, f2z, grade: GRADE, gradeProfile: [[-500, GRADE], [500, GRADE]], yard, beds, drive: drive || [], walk, patio: { poly: patio, z: -0.25 }, porch: { poly: porch, z: -0.12 }, spots, parts, lampGroups: gl, groupLabels: { ...groups.labels, porch: 'Porch', patio: 'Patio', yard: 'Yard and outside' }, lights,
    front: plan.front, facing: plan.facing, example: !!plan.example, future: plan.stage === 'future', box: fb.map(r3), middle: mid.map(r3), size: r3(size), used: [...used], built: { front, garage } && { front: front ? { at: front.o.at, n: pn } : null, garage: garage ? { at: garage.o.at, n: doorOut(garage), w: garage.o.w } : null },
    lighting: { sunIntensity: 4, sunColor: [1, 0.94, 0.84], lampColor: [1, 0.94, 0.86], bakeSun: 4, k: { sky: 1.02, bounce: 1.2, bounceOut: 1, lamps: 1.05, sun: 1.06 }, exposure: { interiorDay: 6, interiorNight: 2.5, exterior: 1.2 }, bounceSuns: { bounceAM: { az: 100, el: 30 }, bounceNoon: { az: 180, el: 55 }, bouncePM: { az: 250, el: 30 } }, location: { lat: plan.lat, lon: -90 }, frontAzimuth: (plan.facing + { s: -90, e: 0, n: 90, w: 180 }[plan.front] + 360) % 360 } };
  for (const s of Object.values(surfaces)) s.sqft = Math.round(s.sqft * 10) / 10;
  return { manifest, meshes: [...meshes.values()].filter((m) => m.I.length).map(({ P, N, I, ...m }) => ({ ...m, pos: Float32Array.from(P), nrm: Float32Array.from(N), idx: Uint32Array.from(I) })), collide: Float32Array.from(col), collidePart: Uint16Array.from(colP) };
}
/** rooms that open into each other share their lights */
function lampGroups(plan) {
  const of = {}, list = {}, labels = {}, key = (r) => r.id, up = new Map(plan.rooms.map((r) => [key(r), key(r)])), root = (k) => { while (up.get(k) !== k) k = up.get(k); return k; };
  for (const o of plan.openings) if (o.kind === 'opening' && !o.rooms.includes('outside')) { const [a, b] = o.rooms.map(root); if (a !== b) up.set(b, a); }
  const sets = new Map(); for (const r of plan.rooms) { const k = root(key(r)); (sets.get(k) || sets.set(k, []).get(k)).push(r); }
  const order = ['living', 'family', 'kitchen', 'dining', 'primary', 'bedroom'], rank = (r) => { const i = order.indexOf(r.type); return i < 0 ? 9 : i; };
  for (const L of sets.values()) { const m = L.slice().sort((a, b) => rank(a) - rank(b)), id = m[0].id; list[id] = { rooms: L.map((r) => r.id), lamps: 0 }; labels[id] = m.length === 1 ? m[0].name : m.slice(0, 3).map((r, i) => (i ? r.name.toLowerCase() : r.name)).join(', '); for (const r of L) of[r.id] = id; }
  return { of, list, labels };
}
