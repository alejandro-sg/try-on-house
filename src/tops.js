/* Built-in tops (counters, island, vanities, shelves, machines) as places to put things, taken from the house's own triangles,
 * and the 3D checks that go with them. Units are model feet. A "top" is
 *   {id, name, z, level, rooms, o, n, u, a0..b1, solid(x, y), clear(x, y)}
 * n points from its back to the person using it, u to that person's right; "a" is measured along u, "b" along n. Tops of furniture have the same shape. */
import * as THREE from 'three';
import { FT } from './lit.js';
import { inPoly } from './house.js';
import * as kit from 'house-kit';

const RAD = Math.PI / 180, G = 1 / 12, r1 = (v) => Math.round(v * 10) / 10;

/* ---------- invented pieces: small things that belong on a top ---------- */
const ROLES = /^(sink|faucet|toilet|tub|shower|showerhead|showerdoor|mirror|towelbar|tpholder|vanity|basecab|wallcab|tallcab|counter|island|hood|cooktop|oven|microwave|fridge|dishwasher|washer|dryer|shelf|rod|can|lightbar|sconce|coachlight|door|frontdoor|garagedoor|window|blind|stairrail|fence|gate|post|gutter)$/;
/** a spec made safe by the kit, with an empty gap under it taken out. Returns {spec, lift}: lift is the feet it was moved down.
 * onTop: it is meant for, or found standing in, a counter, so a small floor piece becomes a table-top one */
export function pieceSpec(json, onTop = false) {
  const raw = typeof json === 'string' ? JSON.parse(json) : json, top = !!raw && raw.place === 'surface', hole = !!raw && raw.place === 'opening';
  const spec = kit.cleanSpec(top || hole ? { ...raw, place: 'floor' } : raw); if (raw && ROLES.test(raw.role)) spec.role = raw.role; // what built-in kind it stands in for
  if (hole) { spec.place = 'opening'; return { spec, lift: 0 }; }
  const d = spec.place === 'floor' && !spec.flat ? kit.specDef('?', spec) : null;
  if (!d) return { spec, lift: 0 };
  const lo = d.lo[2], small = d.hi[0] - d.lo[0] < 3.2 && d.hi[1] - d.lo[1] < 2.6 && d.hi[2] - lo < 3.2, high = small && lo > 1.2 && lo < 5; // a counter's height was drawn into it
  if (top || high || (onTop && small)) spec.place = 'surface';
  if (!(high || ((top || (onTop && small)) && Math.abs(lo) > 0.02))) return { spec, lift: 0 };
  const m = lo * FT;
  for (const p of spec.parts) { const q = p.p || [0, 0, 0]; p.p = [q[0], Math.round((q[1] - m) * 1e4) / 1e4, q[2]]; }
  if (spec.light) spec.light.y -= m;
  spec.size = [spec.size[0], Math.max(0.005, Math.round((d.hi[2] - lo) * FT * 1000) / 1000), spec.size[2]];
  return { spec: JSON.parse(JSON.stringify(spec)), lift: lo }; // a fresh object: the kit keeps the shapes it built for the old one
}
export function pieceDef(id, spec) {
  if (spec.place !== 'surface' && spec.place !== 'opening') return kit.specDef(id, spec);
  return { ...kit.specDef(id, { ...spec, place: 'floor' }), attach: spec.place, spec };
}

/* ---------- where a table or cabinet really carries things ---------- */
/** from the built geometry of a carrier: the height of its top and a map of it, so a round table has no corners and a cart's handle is no shelf */
export function carrierTop(pr) {
  const def = pr.def, [kx, ky, kz] = pr.k || [1, 1, 1], w = def.hi[0] - def.lo[0], d = def.hi[1] - def.lo[1], nx = Math.max(4, Math.min(96, Math.round(w / G))), ny = Math.max(4, Math.min(96, Math.round(d / G))), h = new Float32Array(nx * ny).fill(-1e3);
  for (const prim of pr.prims) {
    if (prim.spin || prim.k === 'glow') continue;
    const P = prim.geo.attributes.position, I = prim.geo.index, n = I ? I.count : P.count, pt = (i) => { const k = I ? I.getX(i) : i; return [(P.getX(k) * pr.h + pr.c.x) * kx / FT, -(P.getZ(k) * pr.h + pr.c.z) * ky / FT, (P.getY(k) * pr.h + pr.c.y) * kz / FT]; };
    for (let i = 0; i < n; i += 3) {
      const t = [pt(i), pt(i + 1), pt(i + 2)], z = Math.max(t[0][2], t[1][2], t[2][2]); if (z - Math.min(t[0][2], t[1][2], t[2][2]) > 0.06) continue;
      fill(t, def.lo[0], def.lo[1], w / nx, d / ny, nx, ny, (k) => { if (z > h[k]) h[k] = z; });
    }
  }
  const area = new Map(); for (const v of h) if (v > -1e3) { const k = Math.round(v * 12); area.set(k, (area.get(k) || 0) + 1); }
  let best = null; for (const k of [...area.keys()].sort((a, b) => b - a)) { const n = (area.get(k) || 0) + (area.get(k - 1) || 0); if (n > nx * ny * 0.22) { best = k; break; } }
  if (best === null || best / 12 < def.lo[2] + (def.hi[2] - def.lo[2]) * 0.45) return null; // nothing flat up there (a tufted seat, a boulder): its box will do
  let z = -1e3; const m = new Uint8Array(nx * ny); for (let i = 0; i < h.length; i++) if (h[i] > (best - 1.6) / 12 && h[i] < (best + 0.6) / 12) { m[i] = 1; z = Math.max(z, h[i]); }
  return { z: Math.abs(z - def.hi[2]) < 0.06 ? def.hi[2] : z, m, nx, ny };
}
/** every grid cell whose middle lies in a triangle (seen from above) */
function fill(t, x0, y0, gx, gy, nx, ny, put) {
  const [a, b, c] = t, den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-7) return;
  const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - x0) / gx)), i1 = Math.min(nx - 1, Math.floor((Math.max(a[0], b[0], c[0]) - x0) / gx)), j0 = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - y0) / gy)), j1 = Math.min(ny - 1, Math.floor((Math.max(a[1], b[1], c[1]) - y0) / gy));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = x0 + (i + 0.5) * gx, y = y0 + (j + 0.5) * gy, u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den;
    if (u > -1e-4 && v > -1e-4 && u + v < 1.0001) put(j * nx + i);
  }
}
export const topOf = (def) => def.topZ ?? def.hi[2];

export function createTops(house) {
  const M = house.manifest, floorZ = (l) => (l === 2 ? M.f2z : 0);
  const tris = (test, use) => { for (const p of house.parts) if (!house.solid.missing(p) && test(p)) { const P = p.pos, I = p.idx, v = (k) => [P[k * 3] / FT, -P[k * 3 + 2] / FT, P[k * 3 + 1] / FT]; for (let i = 0; i < I.length; i += 3) use([v(I[i]), v(I[i + 1]), v(I[i + 2])], p); } };
  /** triangles that touch, as groups: [{list, box:[x0, y0, z0, x1, y1, z1]}] */
  function groups(list, gap) {
    const B = list.map((t) => [0, 1, 2].map((c) => Math.min(t[0][c], t[1][c], t[2][c])).concat([0, 1, 2].map((c) => Math.max(t[0][c], t[1][c], t[2][c])))), up = B.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    const order = B.map((_, i) => i).sort((i, j) => B[i][0] - B[j][0]);
    order.forEach((i, n) => { for (let m = n + 1; m < order.length; m++) { const j = order[m]; if (B[j][0] > B[i][3] + gap) break; if (B[j][1] < B[i][4] + gap && B[j][4] > B[i][1] - gap && B[j][2] < B[i][5] + gap && B[j][5] > B[i][2] - gap) up[root(i)] = root(j); } });
    const out = new Map(); list.forEach((t, i) => { const r = root(i), g = out.get(r) || { list: [], box: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] }; g.list.push(t); for (let c = 0; c < 3; c++) { g.box[c] = Math.min(g.box[c], B[i][c]); g.box[c + 3] = Math.max(g.box[c + 3], B[i][c + 3]); } out.set(r, g); });
    return [...out.values()];
  }

  /* ---------- fixed things people name ---------- */
  function fixedThings() {
    const out = [], of = (test, gap = 0.12) => { const l = []; tris(test, (t) => l.push(t)); return groups(l, gap); }, add = (kind, name, b, more) => out.push({ kind, name, box: [b[0], b[1], b[3], b[4]], z: [b[2], b[5]], level: b[2] > M.f2z - 0.6 ? 2 : 1, ...more });
    for (const p of house.builtList) { const k = p.kind === 'basecab' && /:sink(-\d+)?$/.test(p.id) || p.kind === 'vanity' ? 'sink' : p.kind; if (/^(fridge|dishwasher|cooktop|oven|sink)$/.test(k) && !house.goneSet.has(house.builtList.indexOf(p) + 1)) { const b = p.box.slice(); if (k === 'sink' && p.kind !== 'sink') { const m = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2]; b[0] = Math.max(b[0], m[0] - 0.8); b[3] = Math.min(b[3], m[0] + 0.8); b[1] = Math.max(b[1], m[1] - 0.8); b[4] = Math.min(b[4], m[1] + 0.8); } add(k, k, b); } }
    for (const o of M.openings) if (o.kind === 'window') out.push({ kind: 'window', name: 'window', box: o.rect.slice(), z: [o.sill, o.head], level: o.level });
    return out;
  }

  /* ---------- the tops ---------- */
  const ray = new THREE.Ray(), upv = new THREE.Vector3(0, 1, 0);
  function clearAt(x, y, z) { ray.origin.set(x * FT, (z + 0.012) * FT, -y * FT); ray.direction.copy(upv); const h = house.solid.first(ray); return h ? h.distance / FT : 20; }
  let list = null, fixed = null; const kept = new Map(); let extra = []; // what a counter offers depends on which built-in pieces are gone and what took their place: the last few states are kept
  const NOT = /^(toilet|tub|shower|showerhead|showerdoor|mirror|towelbar|tpholder|rod|can|lightbar|sconce|coachlight|door|frontdoor|garagedoor|window|blind|stairrail|fence|gate|post|gutter|outlet|vent)$/;
  const ready = () => { const key = [...house.goneSet].filter((n) => !NOT.test(house.builtList[n - 1].kind)).sort().join() + '|' + JSON.stringify(extra); if (kept.key === key && list) return; const old = kept.get(key); kept.key = key; if (old) { [list, fixed] = old; return; } build(); kept.set(key, [list, fixed]); if (kept.size > 10) kept.delete([...kept.keys()][1]); };
  function build() {
    fixed = [...fixedThings(), ...extra];
    const flat = [];
    tris((p) => /^(counter:|cab:|trim$|appliances$|fixed:plastic_white$)/.test(p.sid || '') && p.side !== 'out', (t, p) => {
      const z = Math.max(t[0][2], t[1][2], t[2][2]); if (z - Math.min(t[0][2], t[1][2], t[2][2]) > 0.02 || (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0]) < 1e-3) return;
      const l = z > M.f2z ? 2 : 1, h = z - floorZ(l), own = p.built && house.builtList[p.built - 1].kind; if (h > 1.2 && h < 7.95 && (p.sid !== 'appliances' || (own === 'fridge' ? h > 5 : own === 'washer' || own === 'dryer')) && !(p.sid.startsWith('cab:') && h < 5)) { t.sid = own === 'washer' || own === 'dryer' ? 'fixed:plastic_white' : p.sid; flat.push(t); }
    });
    const made = [];
    for (const g of groups(flat, 0.03)) {
      const [x0, y0, , x1, y1, z] = g.box, w = x1 - x0, d = y1 - y0; if (Math.min(w, d) < 0.5 || w * d < 0.7) continue;
      const nx = Math.ceil(w / G), ny = Math.ceil(d / G), m = new Uint8Array(nx * ny); for (const t of g.list) fill(t, x0, y0, G, G, nx, ny, (k) => { m[k] = 1; });
      const free = new Float32Array(nx * ny); let n = 0; // height above every cell; a cooktop, a tap or the next shelf leaves less
      for (let j = 0; j < ny; j += 2) for (let i = 0; i < nx; i += 2) { const c = clearAt(x0 + (i + 1) * G, y0 + (j + 1) * G, z); for (const k of [j * nx + i, j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1]) if (k < free.length && m[k]) { free[k] = c; if (c > 0.5) n++; } }
      if (n * G * G < 0.6) continue;
      let room6 = false; for (let j = 0; j + 5 < ny && !room6; j++) for (let i = 0; i + 5 < nx; i++) { let ok = true; for (let k = 0; k < 36 && ok; k++) ok = free[(j + (k / 6 | 0)) * nx + i + k % 6] > 0.5; if (ok) { room6 = true; break; } }
      if (!room6) continue; // a splash or a rail, not a place to put things
      const cell = (x, y) => { const i = Math.floor((x - x0) / G), j = Math.floor((y - y0) / G); return i < 0 || j < 0 || i >= nx || j >= ny || !m[j * nx + i] ? 0 : free[j * nx + i]; };
      const level = z > M.f2z ? 2 : 1, sid = g.list[0].sid, room = house.roomAt([(x0 + x1) / 2, (y0 + y1) / 2, z]).def; if (!room) continue;
      made.push({ box: [x0, y0, x1, y1], z, level, sid, room, rooms: [...new Set([room.slug, ...(sid.startsWith('counter:') || sid.startsWith('cab:') ? M.surfaces[sid].rooms : [])])], clear: cell, solid: (x, y) => cell(x, y) > 0.35 });
    }
    const count = {}; made.sort((a, b) => a.z - b.z || a.box[0] - b.box[0]);
    for (const t of made) {
      const [x0, y0, x1, y1] = t.box, h = t.z - floorZ(t.level), touch = { s: 0, n: 0, w: 0, e: 0 }; // which sides stand against a wall
      for (const w of M.walls) { if (w.level !== t.level || !w.normal) continue; const [ax, bx] = [w.a[0], w.b[0]].sort((p, q) => p - q), [ay, by] = [w.a[1], w.b[1]].sort((p, q) => p - q), ox = Math.min(bx, x1) - Math.max(ax, x0), oy = Math.min(by, y1) - Math.max(ay, y0);
        if (w.normal[1] > 0.9 && Math.abs(ay - y0) < 0.3) touch.s += Math.max(0, ox); if (w.normal[1] < -0.9 && Math.abs(ay - y1) < 0.3) touch.n += Math.max(0, ox); if (w.normal[0] > 0.9 && Math.abs(ax - x0) < 0.3) touch.w += Math.max(0, oy); if (w.normal[0] < -0.9 && Math.abs(ax - x1) < 0.3) touch.e += Math.max(0, oy); }
      const back = Object.entries(touch).sort((a, b) => b[1] - a[1])[0]; t.wall = back[1] > 0.4; t.n = t.wall ? { s: [0, 1], n: [0, -1], w: [1, 0], e: [-1, 0] }[back[0]] : x1 - x0 >= y1 - y0 ? [0, 1] : [1, 0];
      frame(t);
      const open = /^(counter:|fixed:plastic)/.test(t.sid), near = t.fixed = fixed.filter((f) => f.level === t.level && (open || f.kind === 'window')).map((f) => ({ ...f, ...span(t, f.box), above: f.kind === 'window' })).filter((f) => (f.above ? t.wall && f.b0 < t.b0 + 0.4 && f.b1 > t.b0 - 1 && f.z[0] > t.z - 0.3 && f.a1 > t.a0 + 0.2 && f.a0 < t.a1 - 0.2 : f.b1 > t.b0 - 0.3 && f.b0 < t.b1 + 0.3 && f.z[1] > t.z - 0.4 && f.a0 < t.a1 + 4.5 && f.a1 > t.a0 - 4.5));
      const R = t.room, lab = R.label.toLowerCase(), has = (k) => near.some((f) => f.kind === k && (f.above || (f.a0 < t.a1 && f.a1 > t.a0))), beside = (k) => near.find((f) => f.kind === k && Math.min(Math.abs(f.a0 - t.a1), Math.abs(f.a1 - t.a0)) < 0.4); let key;
      if (t.sid.startsWith('counter:')) { if (/^(bath|powder)$/.test(R.type)) { key = 'vanity'; t.name = `vanity counter in the ${lab}`; } else if (!t.wall) { key = 'island'; t.name = 'kitchen island'; } else if (has('cooktop')) { key = 'range'; t.name = 'kitchen counter with the cooktop'; } else { key = 'side'; t.name = `counter${beside('fridge') ? ' beside the fridge' : ''}${has('window') ? ', under the windows' : ''}`; } }
      else if (t.sid.startsWith('cab:')) { key = 'cabinets'; t.name = 'top of the wall cabinets'; }
      else if (t.sid === 'fixed:plastic_white') { key = 'machine'; t.name = 'top of the laundry machine'; }
      else if (t.sid === 'appliances') { key = 'fridge'; t.name = 'top of the fridge'; }
      else { key = 'shelf'; t.name = `built-in shelf in the ${lab}, ${r1(h)} ft up`; }
      const k = `${R.slug}${R.level === 2 && M.rooms.some((q) => q.slug === R.slug && q.level === 1) ? '2' : ''}:${key}`; count[k] = (count[k] || 0) + 1; t.id = `top:${k}${count[k] > 1 ? count[k] : ''}`; t.key = key;
    }
    const wash = made.filter((t) => t.key === 'machine'); if (wash.length === 2) { wash.sort((a, b) => span(a, a.box).a0 - span(a, b.box).a0); wash.forEach((t, i) => { t.name = `top of the ${i ? 'right' : 'left'} laundry machine`; }); }
    list = made;
  }
  function frame(t) { t.u = [-t.n[1], t.n[0]]; t.o = [0, 0]; Object.assign(t, span(t, t.box)); }
  /** a box [x0, y0, x1, y1] or a list of corners in a top's own directions: {a0, a1, b0, b1} */
  function span(t, box) {
    const cs = Array.isArray(box[0]) ? box : [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]], A = cs.map((c) => (c[0] - t.o[0]) * t.u[0] + (c[1] - t.o[1]) * t.u[1]), B = cs.map((c) => (c[0] - t.o[0]) * t.n[0] + (c[1] - t.o[1]) * t.n[1]);
    return { a0: Math.min(...A), a1: Math.max(...A), b0: Math.min(...B), b1: Math.max(...B) };
  }
  /** the top of a piece of furniture in the same shape */
  function ofItem(id, p, def) {
    const s = p.s || 1, c = Math.cos(p.rz * RAD), sn = Math.sin(p.rz * RAD), map = def.topMap, w = def.hi[0] - def.lo[0], d = def.hi[1] - def.lo[1];
    const t = { id, item: true, name: def.label, z: p.at[2] + topOf(def) * s, level: p.level, rooms: [], wall: false, n: [sn, -c], u: [c, sn], o: [p.at[0], p.at[1]], a0: def.lo[0] * s, a1: def.hi[0] * s, b0: -def.hi[1] * s, b1: -def.lo[1] * s, fixed: [], clear: () => def.clear || 20 };
    t.solid = (x, y) => { const dx = x - p.at[0], dy = y - p.at[1], lx = (dx * c + dy * sn) / s, ly = (-dx * sn + dy * c) / s, i = Math.floor((lx - def.lo[0]) / w * (map ? map.nx : 1)), j = Math.floor((ly - def.lo[1]) / d * (map ? map.ny : 1)); return i >= 0 && j >= 0 && i < (map ? map.nx : 1) && j < (map ? map.ny : 1) && (!map || !!map.m[j * map.nx + i]); };
    return t;
  }

  /* ---------- does a thing run into the building ---------- */
  const box = new THREE.Box3(), mat = new THREE.Matrix4(), q4 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0), tb = new THREE.Box3(), obb = new THREE.Box3();
  const WORDS = [[/^wall:|^baseboard|^crown/, 'a wall'], [/^cab:/, 'the cabinets'], [/^counter:|^backsplash/, 'the counter'], [/^appliances/, 'an appliance'], [/^faucet/, 'the tap'], [/^fixed:mirror/, 'the mirror'], [/^fixed:glass/, 'a window'], [/^fixed:(white_ceramic|steel)/, 'a sink or other fixture'], [/^trim/, 'a frame, shelf or moulding'], [/^ceiling/, 'the ceiling'], [/^floor/, 'the floor'], [/^doors/, 'a door']];
  /** what of the building a placed thing cuts into: '' when nothing */
  function houseHit(p, def) {
    const s = (p.s || 1) * FT, e = 0.045 * FT, wall = def.attach === 'wall', lo = def.lo, hi = def.hi;
    box.min.set(lo[0] * s + e, (def.attach === 'surface' ? Math.max(0, lo[2]) : lo[2]) * s + (wall ? e : 0.05 * FT), -hi[1] * s + (wall ? 0.13 * FT : e)); box.max.set(hi[0] * s - e, hi[2] * s - e, -lo[1] * s - e);
    for (const k of ['x', 'y', 'z']) if (box.min[k] > box.max[k]) box.min[k] = box.max[k] = (box.min[k] + box.max[k]) / 2;
    pos.set(p.at[0] * FT, p.at[2] * FT, -p.at[1] * FT); mat.compose(pos, q4.setFromAxisAngle(yAxis, p.rz * RAD), one);
    if (def.recess || house.solid.inHole([0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(mat)))) return ''; // a built-in piece has its own checks (recess.js); what stands in a niche does not touch the wall that was there
    let part = null; const inv = mat.clone().invert(); obb.copy(box).applyMatrix4(mat);
    house.solid.bvh.shapecast({ intersectsBounds: (b) => obb.intersectsBox(b) && (tb.copy(b).applyMatrix4(inv), tb.intersectsBox(box)), intersectsTriangle: (t, i) => { if (house.solid.missing(house.solid.partOf(i))) return false; const a = t.a.clone().applyMatrix4(inv), b = t.b.clone().applyMatrix4(inv), c = t.c.clone().applyMatrix4(inv); if (!box.intersectsTriangle(new THREE.Triangle(a, b, c))) return false; part = house.solid.partOf(i); return true; } });
    if (!part) return '';
    const f = part.sid === 'appliances' && tops.fixed.find((k) => k.level === p.level && k.kind !== 'window' && p.at[0] > k.box[0] - 2 && p.at[0] < k.box[2] + 2 && p.at[1] > k.box[1] - 2 && p.at[1] < k.box[3] + 2);
    return f ? `the ${f.name}` : (WORDS.find(([re]) => re.test(part.sid || '')) || [0, 'something built-in'])[1];
  }
  const tops = {
    get list() { ready(); return list; }, get fixed() { ready(); return fixed; },
    /** fridges, sinks and cooktops that took the place of built ones: [{kind, name, box, z, level}] */
    follow(more) { extra = more; }, ofItem, span, houseHit, inLot: (x, y, near = 0) => inPoly(x, y, M.yard) || (near > 0 && [[near, 0], [-near, 0], [0, near], [0, -near]].some(([a, b]) => inPoly(x + a, y + b, M.yard))),
    /** the built-in top that carries a point at this height, or null */
    at(x, y, z, level, tol = 0.12) { return tops.list.find((t) => t.level === level && Math.abs(t.z - z) < tol && [[0, 0], [G, 0], [-G, 0], [0, G], [0, -G]].some(([i, j]) => t.solid(x + i, y + j))) || null; },
    under(x, y, level) { return tops.list.filter((t) => t.level === level && t.solid(x, y)); },
  };
  return tops;
}
