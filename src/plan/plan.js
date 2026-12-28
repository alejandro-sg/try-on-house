/* A house as a plan: rooms as outlines in feet (x to the right, y up, as on a drawing), doors and windows as points on walls.
 * Everything that builds or edits a house works on this small JSON. cleanPlan() takes in anything (an answer from the AI, a
 * file, the editor) and gives back a plan that can be built, with plain words about what it had to change. */
import PC from 'polygon-clipping';

export const ROOM_TYPES = { __proto__: null, living: 'Living room', family: 'Family room', dining: 'Dining room', kitchen: 'Kitchen', bedroom: 'Bedroom', primary: 'Primary bedroom', bath: 'Bathroom', powder: 'Half bath', office: 'Office', entry: 'Entry', hall: 'Hall', closet: 'Closet', pantry: 'Pantry', laundry: 'Laundry', mudroom: 'Mudroom', garage: 'Garage', stairs: 'Stairs', other: 'Room' };
/** kind -> [name, width, height, sill] in feet */
export const OPENINGS = { __proto__: null, door: ['Door', 2.7, 6.8, 0], opening: ['Open doorway', 5, 8, 0], front: ['Front door', 3, 6.8, 0], slider: ['Glass doors', 6, 6.8, 0], garage: ['Garage door', 16, 7, 0], window: ['Window', 3, 4.5, 2.8] };
export const FIXTURES = ['sink', 'toilet', 'vanity', 'tub', 'shower', 'fridge', 'range', 'dishwasher', 'island', 'washer', 'dryer'];
export const FLOORS = { __proto__: null, wood: ['wood_floor', 'natural_white_oak'], darkwood: ['wood_floor', 'espresso'], graywood: ['wood_floor', 'gray_wash'], honeywood: ['wood_floor', 'honey_oak'], tile: ['tile_floor', 'marble_look_24x24'], stone: ['tile_floor', 'limestone'], terracotta: ['tile_floor', 'terracotta'], carpet: ['carpet', 'oatmeal'], concrete: ['paving', 'concrete'] };
const FLOOR_OF = { kitchen: 'wood', bath: 'tile', powder: 'tile', laundry: 'tile', mudroom: 'tile', garage: 'concrete', bedroom: 'carpet', primary: 'carpet', closet: 'carpet', stairs: 'wood' };

const num = (v, d) => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) ? n : d; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), r2 = (v) => Math.round(v * 100) / 100, r4 = (v) => Math.round(v * 4) / 4;
export const area = (p) => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s / 2; };
export const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
export const bounds = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e9, 1e9, -1e9, -1e9]);
const ring = (p) => { const q = p.slice(); if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop(); return q; };
/** counterclockwise, without repeated points or points in the middle of a straight side */
export function tidyRing(p) {
  let q = p.filter((a, i) => { const b = p[(i + p.length - 1) % p.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.05; });
  for (let again = true; again && q.length > 3;) { again = false; for (let i = 0; i < q.length; i++) { const a = q[(i + q.length - 1) % q.length], b = q[i], c = q[(i + 1) % q.length], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]]; if (Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.02 * Math.hypot(...u) * Math.hypot(...v)) { q = q.filter((_, k) => k !== i); again = true; break; } } }
  return area(q) < 0 ? q.reverse() : q;
}
/** union of outlines: [[ring, hole, ...], ...] */
export const union = (polys) => (polys.length ? PC.union(...polys.map((p) => [p])).map((m) => m.map(ring)) : []);
export const minus = (a, bs) => (bs.length ? PC.difference([a], ...bs.map((b) => [b])) : [[a]]).map((m) => m.map(ring));
export { PC };

/** the middle of a room, or a point surely inside it when it is bent */
export function centreOf(p) {
  let a = 0, x = 0, y = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const c = p[j][0] * p[i][1] - p[i][0] * p[j][1]; a += c; x += (p[j][0] + p[i][0]) * c; y += (p[j][1] + p[i][1]) * c; }
  x /= 3 * a; y /= 3 * a; if (inside(x, y, p) && edgeDistance(x, y, p) > 1) return [r2(x), r2(y)];
  const b = bounds(p); let best = [x, y], d = -1; for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) { const q = [b[0] + (b[2] - b[0]) * i / 16, b[1] + (b[3] - b[1]) * j / 16]; if (!inside(...q, p)) continue; const e = edgeDistance(...q, p); if (e > d) { d = e; best = q; } }
  return best.map(r2);
}
export function edgeDistance(x, y, p) { let d = 1e9; for (let i = 0, j = p.length - 1; i < p.length; j = i++) d = Math.min(d, toSegment(x, y, p[j], p[i]).d); return d; }
export function toSegment(x, y, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / L, 0, L); return { t, L, d: Math.hypot(x - a[0] - dx / L * t, y - a[1] - dy / L * t), u: [dx / L, dy / L] }; }

/** coordinates that are nearly the same become the same, so that rooms share their walls */
function snapper(values, tol) {
  const s = [...new Set(values)].sort((a, b) => a - b), map = new Map(); let g = [];
  const flush = () => { if (!g.length) return; const w = new Map(); for (const v of values) if (v >= g[0] && v <= g[g.length - 1]) w.set(v, (w.get(v) || 0) + 1); let sum = 0, n = 0; for (const [v, k] of w) { sum += v * k; n += k; } const m = r4(sum / n); for (const v of g) map.set(v, m); g = []; };
  for (const v of s) { if (g.length && v - g[0] > tol) flush(); g.push(v); } flush();
  return (v) => map.get(v) ?? v;
}

export function cleanPlan(raw) {
  const told = [], src = raw && typeof raw === 'object' ? raw : {}, list = Array.isArray(src.rooms) ? src.rooms : [], rooms = [], used = new Set();
  let polys = [];
  for (const r of list.slice(0, 80)) {
    if (!r || typeof r !== 'object') continue;
    let p = Array.isArray(r.poly) && r.poly.length >= 3 ? r.poly : null;
    if (!p) { const x = num(r.x), y = num(r.y), w = num(r.w ?? r.width), d = num(r.d ?? r.depth); if ([x, y, w, d].every(Number.isFinite) && w > 0 && d > 0) p = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]; }
    if (!p) continue;
    p = p.slice(0, 40).map((q) => (Array.isArray(q) ? [num(q[0]), num(q[1])] : [num(q && q.x), num(q && q.y)])); if (!p.every((q) => q.every((v) => Number.isFinite(v) && Math.abs(v) < 2000))) continue;
    const type = r.type in ROOM_TYPES ? r.type : guessType(r.name);
    polys.push({ r, p, type, level: num(r.level, 1) === 2 ? 2 : 1 });
  }
  if (!polys.length) return { plan: null, told: ['No rooms were found.'] };
  let all = polys.flatMap((q) => q.p), b = bounds(all); const span = Math.max(b[2] - b[0], b[3] - b[1]);
  if (span > 260) { const k = 260 / span; polys.forEach((q) => { q.p = q.p.map((v) => [v[0] * k, v[1] * k]); }); told.push('The house was made smaller: it was over 260 ft long.'); all = polys.flatMap((q) => q.p); b = bounds(all); }
  const k0 = span > 260 ? 260 / span : 1, ox = b[0], oy = b[1], sx = snapper(all.map((q) => q[0] - ox), 0.8), sy = snapper(all.map((q) => q[1] - oy), 0.8);
  for (const q of polys) q.p = tidyRing(q.p.map((v) => [sx(v[0] - ox), sy(v[1] - oy)]));
  // no two rooms on the same floor: the smaller one keeps its space
  polys = polys.filter((q) => q.p.length > 2 && area(q.p) > 6).sort((x, y) => area(x.p) - area(y.p)); let cut = 0;
  const kept = [];
  for (const q of polys) { const others = kept.filter((o) => o.level === q.level).map((o) => o.p); let m; try { m = minus(q.p, others); } catch (e) { m = [[q.p]]; } const best = m.map((o) => tidyRing(o[0])).filter((o) => o.length > 2 && minWidth(o) > 1).sort((x, y) => area(y) - area(x))[0]; if (!best || area(best) < 6) { cut++; continue; } if (area(q.p) - area(best) > 4) cut++; q.p = best; kept.push(q); }
  if (cut) told.push(`${cut} ${cut === 1 ? 'room overlapped another and was' : 'rooms overlapped others and were'} trimmed.`);
  // spaces closed in on all sides are rooms too
  for (const level of [1, 2]) { const L = kept.filter((q) => q.level === level).map((q) => q.p); if (!L.length) continue; for (const m of union(L)) for (const h of m.slice(1)) { const p = tidyRing(h); if (p.length > 2 && area(p) > 12) kept.push({ r: { name: 'Unnamed space' }, p, type: 'other', level }); } }
  // the pieces of a floor that stand apart are fine; an upper floor hangs over the lower one
  const order = new Map(list.map((r, i) => [r, i]));
  kept.sort((x, y) => (order.get(x.r) ?? 99) - (order.get(y.r) ?? 99)); let n = 0;
  for (const q of kept) {
    const stem = { bedroom: 'bed', primary: 'primary', other: 'room' }[q.type] || q.type; let id = typeof q.r.id === 'string' && /^[a-z][a-z0-9]{0,14}$/.test(q.r.id) ? q.r.id : stem;
    if (id === 'outside' || id === 'yard' || id === 'all' || id === 'here' || (id === 'stairs' && q.type !== 'stairs')) id = stem; let base = id.replace(/\d+$/, ''), i = 1; while (used.has(id)) id = base + ++i; used.add(id); n++;
    const name = String(q.r.name || ROOM_TYPES[q.type]).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 30) || 'Room';
    rooms.push({ id, name, type: q.type, level: q.level, poly: q.p, floor: q.r.floor in FLOORS ? q.r.floor : FLOOR_OF[q.type] || 'wood', ...(/^#[0-9a-f]{6}$/i.test(q.r.wall) ? { wall: q.r.wall } : {}) });
  }
  { const seen = new Map(); for (const r of rooms) { const c = (seen.get(r.name) || 0) + 1; seen.set(r.name, c); if (c > 1) r.name = `${r.name} ${c}`.slice(0, 34); } }
  if (!rooms.some((r) => r.level === 1)) rooms.forEach((r) => { r.level = 1; });
  const plan = { v: 1, name: String(src.name || 'My house').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 40) || 'My house', ceiling: clamp(num(src.ceiling, 9), 7, 14), front: ['s', 'n', 'e', 'w'].includes(src.front) ? src.front : 's', facing: ((num(src.facing, 180) % 360) + 360) % 360, lat: clamp(num(src.lat, 39), -60, 65),
    roof: { type: ['gable', 'hip', 'flat'].includes(src.roof && src.roof.type) ? src.roof.type : 'gable', pitch: clamp(num(src.roof && src.roof.pitch, 5), 1, 14) }, rooms, openings: [], fixtures: [], look: tidyLook(src.look), ...(src.stage === 'future' ? { stage: 'future' } : {}) }; // stage: 'future' is a house that is still being planned
  // doors and windows, each put on the nearest wall
  let lost = 0; const ops = Array.isArray(src.openings) ? src.openings.slice(0, 160) : [];
  for (const o of ops) {
    if (!o || !(o.kind in OPENINGS)) continue; const def = OPENINGS[o.kind], at = Array.isArray(o.at) ? o.at.map((v) => num(v)) : [num(o.x), num(o.y)]; if (!at.every(Number.isFinite)) continue;
    const q = seat(plan, { kind: o.kind, level: num(o.level, 1) === 2 ? 2 : 1, at: [at[0] * k0 - ox, at[1] * k0 - oy], w: clamp(num(o.w, def[1]), 1.2, 24), h: clamp(num(o.h, def[2]), 1, 12), sill: o.kind === 'window' ? clamp(num(o.sill, def[3]), 0, 9) : 0 }); if (q) plan.openings.push(q); else lost++;
  }
  if (lost) told.push(`${lost} ${lost === 1 ? 'door or window was' : 'doors and windows were'} left out: no wall was near enough, or it did not fit.`);
  for (const f of (Array.isArray(src.fixtures) ? src.fixtures : []).slice(0, 80)) { if (!f || !FIXTURES.includes(f.kind)) continue; const at = Array.isArray(f.at) ? f.at.map((v) => num(v)) : [num(f.x), num(f.y)]; if (!at.every(Number.isFinite)) continue; const p = [r2(at[0] * k0 - ox), r2(at[1] * k0 - oy)], level = num(f.level, 1) === 2 ? 2 : 1; if (rooms.some((r) => r.level === level && (inside(...p, r.poly) || edgeDistance(...p, r.poly) < 1.5))) plan.fixtures.push({ kind: f.kind, level, at: p }); }
  told.push(...complete(plan));
  return { plan, told };
}
function tidyLook(l) { const out = {}; for (const [k, v] of Object.entries(l && typeof l === 'object' ? l : {})) if (/^(siding|trim|frontdoor|garagedoor|cabinets|walls)$/.test(k) && /^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toLowerCase(); else if (k === 'roof' && ['charcoal_shingle', 'weathered_wood_shingle', 'light_gray_shingle', 'black_metal'].includes(v)) out.roof = v; else if (k === 'outside' && ['siding', 'brick', 'white_brick', 'stone', 'gray_brick'].includes(v)) out.outside = v; return out; }
function minWidth(p) { const b = bounds(p); return Math.min(b[2] - b[0], b[3] - b[1]); }
export function guessType(name) {
  const t = String(name || '').toLowerCase();
  for (const [re, k] of [[/garage|carport/, 'garage'], [/stair/, 'stairs'], [/half|powder|wc|toilet/, 'powder'], [/bath|ensuite|en suite|shower/, 'bath'], [/clos|wardrobe|\bwic\b|linen/, 'closet'], [/master bed|primary|main bed|master/, 'primary'], [/bed|guest|nursery|kid/, 'bedroom'], [/pantry/, 'pantry'], [/kitchen|kitch/, 'kitchen'], [/dining|breakfast|nook/, 'dining'], [/family|great|den|loft|bonus|media|game/, 'family'], [/living|lounge|sitting/, 'living'], [/office|study|library/, 'office'], [/laundry|utility/, 'laundry'], [/mud/, 'mudroom'], [/entry|foyer|porch|vestibule/, 'entry'], [/hall|corridor|landing|passage/, 'hall']]) if (re.test(t)) return k;
  return 'other';
}

/** the rooms on both sides of a point on a wall, looking along `u`: [left, right], null = outdoors */
export function sidesOf(plan, level, x, y, u, d = 0.6) { const at = (s) => plan.rooms.find((r) => r.level === level && inside(x - u[1] * d * s, y + u[0] * d * s, r.poly)) || null; return [at(1), at(-1)]; }
/** the stretches of a wall line that two sides share: how far an opening at t may reach */
function reach(plan, level, a, u, L, t, rooms) {
  const ok = (s) => { const x = a[0] + u[0] * s, y = a[1] + u[1] * s, q = sidesOf(plan, level, x, y, u); return q[0] === rooms[0] && q[1] === rooms[1]; };
  let lo = t, hi = t; while (lo - 0.25 >= 0 && ok(lo - 0.25)) lo -= 0.25; while (hi + 0.25 <= L && ok(hi + 0.25)) hi += 0.25; return [lo, hi];
}
/** put a door or window on the wall nearest to where it is; null when there is none, or no space */
export function seat(plan, o, far = 3) {
  let best = null;
  for (const r of plan.rooms) { if (r.level !== o.level) continue; for (let i = 0, j = r.poly.length - 1; i < r.poly.length; j = i++) { const q = toSegment(o.at[0], o.at[1], r.poly[j], r.poly[i]); if (q.d > far || q.L < 1.6) continue; const t = clamp(q.t, 0.8, q.L - 0.8), a = r.poly[j], s = sidesOf(plan, o.level, a[0] + q.u[0] * t, a[1] + q.u[1] * t, q.u), outer = !s[0] || !s[1], want = /^(window|front|slider|garage)$/.test(o.kind) ? (outer ? 0 : 2) : 0, cost = q.d + want + (o.kind === 'garage' && !s.some((k) => k && k.type === 'garage') ? 3 : 0); if (!best || cost < best.cost - 0.01) best = { cost, a, u: q.u, L: q.L, t, s, outer }; } }
  if (!best || best.cost > far) return null; const kind = !best.outer && /^(window|front|garage)$/.test(o.kind) ? (o.kind === 'window' ? null : 'door') : o.kind; if (!kind) return null;
  const [lo, hi] = reach(plan, o.level, best.a, best.u, best.L, best.t, best.s), room = hi - lo - 0.8, w = Math.min(o.w, room); if (w < 1.2 || (kind === 'garage' && w < 6)) return null;
  const top = plan.ceiling - 0.3, sill = Math.min(o.sill || 0, top - 1.2), h = Math.min(o.h, top - sill), q0 = { kind, level: o.level, w: r2(w), h: r2(h), sill: r2(sill) };
  const clear = (t) => { const x = best.a[0] + best.u[0] * t, y = best.a[1] + best.u[1] * t; return !plan.openings.some((k) => k !== o && k.level === o.level && Math.abs((k.at[0] - x) * best.u[1] - (k.at[1] - y) * best.u[0]) < 0.5 && Math.hypot(k.at[0] - x, k.at[1] - y) < (k.w + w) / 2 + 0.3); };
  const t0 = clamp(best.t, lo + 0.4 + w / 2, hi - 0.4 - w / 2); for (let d = 0; d < 8; d += 0.5) for (const t of d ? [t0 + d, t0 - d] : [t0]) if (t >= lo + 0.39 + w / 2 && t <= hi - 0.39 - w / 2 && clear(t)) return { ...q0, at: [r2(best.a[0] + best.u[0] * t), r2(best.a[1] + best.u[1] * t)], u: best.u.map((v) => Math.round(v * 1e5) / 1e5), rooms: best.s.map((r) => (r ? r.id : 'outside')) };
  return null;
}
export const reseat = (plan) => { const old = plan.openings; plan.openings = []; for (const o of old) { const q = seat(plan, o); if (q) plan.openings.push(q); } };

/** what every house needs to be walked through: a way into each room, a front door, light in the living rooms */
function complete(plan) {
  const told = [], by = new Map(plan.rooms.map((r) => [r.id, r])), way = (o) => o.kind !== 'window' && o.kind !== 'garage';
  const walls = []; for (const r of plan.rooms) for (let i = 0, j = r.poly.length - 1; i < r.poly.length; j = i++) { const a = r.poly[j], b = r.poly[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 1.7; t <= L - 1.7; t += 1) { const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], x = a[0] + u[0] * t, y = a[1] + u[1] * t, s = sidesOf(plan, r.level, x, y, u); walls.push({ r, x, y, u, t, L, other: s[1] }); } }
  const add = (kind, w, level = w.r.level) => { const d = OPENINGS[kind], o = seat(plan, { kind, level, at: [w.x, w.y], w: d[1], h: d[2], sill: d[3] }, 1); if (o) plan.openings.push(o); return o; };
  const frontDir = { s: [0, -1], n: [0, 1], e: [1, 0], w: [-1, 0] }[plan.front];
  if (!plan.openings.some((o) => o.kind === 'front')) {
    const door = plan.openings.find((o) => o.kind === 'door' && o.rooms.includes('outside') && o.level === 1 && !o.rooms.some((id) => by.get(id) && by.get(id).type === 'garage') && Math.abs(o.u[0] * frontDir[1] - o.u[1] * frontDir[0]) > 0.7 && sidesOf(plan, 1, o.at[0] + frontDir[0], o.at[1] + frontDir[1], [frontDir[1], -frontDir[0]], 0.01).every((q) => !q));
    if (door) door.kind = 'front';
    else { const rank = { entry: 0, living: 3, family: 4, hall: 5, dining: 6, kitchen: 7, other: 8 }, list = walls.filter((w) => w.r.level === 1 && !w.other && w.r.type in rank && -(w.u[1] * -frontDir[0] + w.u[0] * frontDir[1]) > 0.7).sort((a, b) => rank[a.r.type] - rank[b.r.type] || Math.abs(a.t - a.L / 2) - Math.abs(b.t - b.L / 2)); for (const w of list) if (add('front', w)) { told.push('A front door was added.'); break; } }
  }
  for (const g of plan.rooms.filter((r) => r.type === 'garage')) if (!plan.openings.some((o) => o.kind === 'garage' && o.rooms.includes(g.id))) { const list = walls.filter((w) => w.r === g && !w.other).sort((a, b) => dirDot(b.u, frontDir) - dirDot(a.u, frontDir) || Math.abs(a.t - a.L / 2) - Math.abs(b.t - b.L / 2)); for (const w of list) if (w.L > 9) { const o = seat(plan, { kind: 'garage', level: 1, at: [w.x, w.y], w: w.L > 18 ? 16 : 9, h: 7, sill: 0 }, 1); if (o && o.kind === 'garage') { plan.openings.push(o); break; } } }
  // every room can be reached
  const PASS = { hall: 0, entry: 1, living: 2, family: 2, dining: 3, kitchen: 3, mudroom: 3, other: 4, stairs: 5, laundry: 5, office: 6, primary: 6, bedroom: 7, garage: 8, bath: 9, closet: 9, pantry: 9, powder: 9 }; let added = 0;
  for (const level of [1, 2]) {
    const L = plan.rooms.filter((r) => r.level === level); if (!L.length) continue; const root = (level === 1 && plan.openings.filter((o) => o.kind === 'front').flatMap((o) => o.rooms).map((id) => by.get(id)).find(Boolean)) || L.find((r) => r.type === 'stairs') || L.slice().sort((a, b) => PASS[a.type] - PASS[b.type])[0], seen = new Set([root.id]);
    const spread = () => { for (let more = true; more;) { more = false; for (const o of plan.openings) if (way(o) && o.level === level) { const [a, b] = o.rooms; if (seen.has(a) !== seen.has(b) && a !== 'outside' && b !== 'outside') { seen.add(a); seen.add(b); more = true; } } } }; spread();
    for (let i = 0; i < L.length; i++) {
      const list = walls.filter((w) => w.r.level === level && !seen.has(w.r.id) && w.other && seen.has(w.other.id)).sort((a, b) => PASS[a.other.type] - PASS[b.other.type] || Math.min(a.t, a.L - a.t) - Math.min(b.t, b.L - b.t)); let done = false;
      for (const w of list) { const open = new Set(['living', 'family', 'dining', 'kitchen', 'entry', 'hall']), kind = open.has(w.r.type) && open.has(w.other.type) || w.r.type === 'stairs' ? 'opening' : 'door'; if (add(kind, w)) { added++; done = true; spread(); break; } } if (!done) break;
    }
    // stairs are open to the hall on both floors
  }
  if (added) told.push(`${added} ${added === 1 ? 'doorway was' : 'doorways were'} added so that every room can be reached.`);
  const lit = new Set(['living', 'family', 'dining', 'kitchen', 'bedroom', 'primary', 'office']); let win = 0;
  for (const r of plan.rooms) { if (!lit.has(r.type) || plan.openings.some((o) => o.rooms.includes(r.id) && (o.kind === 'window' || o.kind === 'slider'))) continue; const list = walls.filter((w) => w.r === r && !w.other).sort((a, b) => b.L - a.L || Math.abs(a.t - a.L / 2) - Math.abs(b.t - b.L / 2)); for (const w of list) if (add('window', w)) { win++; break; } }
  if (win) told.push(`${win} ${win === 1 ? 'window was' : 'windows were'} added to rooms that had none.`);
  return told;
}
const dirDot = (u, f) => u[1] * f[0] - u[0] * f[1]; // how well a wall of a counterclockwise room looks toward f

/** the house everyone starts with: a plain one-story ranch, made up for this tool */
const R = (id, name, type, x0, y0, x1, y1, extra) => ({ id, name, type, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], ...extra });
export const EXAMPLE = {
  name: 'Sample house', ceiling: 9, front: 's', facing: 180, lat: 39, roof: { type: 'gable', pitch: 5 },
  rooms: [
    R('bed2', 'Bedroom 2', 'bedroom', 0, 0, 12, 12), R('bed3', 'Bedroom 3', 'bedroom', 12, 0, 23, 12), R('entry', 'Entry', 'entry', 23, 0, 29, 12, { floor: 'wood' }), R('living', 'Living room', 'living', 29, 0, 46, 15.5), R('office', 'Office', 'office', 46, 0, 56, 11),
    R('closet', 'Walk-in closet', 'closet', 0, 12, 8, 15.5), R('hall', 'Hall', 'hall', 8, 12, 29, 15.5), R('mudroom', 'Mudroom', 'mudroom', 46, 11, 56, 15.5), R('primary', 'Primary bedroom', 'primary', 0, 15.5, 15, 30), R('bath2', 'Hall bath', 'bath', 15, 15.5, 26, 21), R('bath', 'Primary bath', 'bath', 15, 21, 26, 30),
    R('dining', 'Dining room', 'dining', 26, 15.5, 37, 30), R('kitchen', 'Kitchen', 'kitchen', 37, 15.5, 50, 30), R('laundry', 'Laundry', 'laundry', 50, 15.5, 56, 30), R('garage', 'Garage', 'garage', 56, -4, 78, 20)],
  openings: [
    { kind: 'front', at: [26, 0] }, { kind: 'opening', at: [26, 12], w: 5 }, { kind: 'opening', at: [29, 5.5], w: 7 }, { kind: 'opening', at: [31.8, 15.5], w: 4.5 }, { kind: 'opening', at: [41.2, 15.5], w: 7 }, { kind: 'opening', at: [37, 24], w: 9 }, { kind: 'opening', at: [27.5, 15.5], w: 2 },
    { kind: 'door', at: [10.2, 12] }, { kind: 'door', at: [14, 12] }, { kind: 'door', at: [10.5, 15.5] }, { kind: 'door', at: [4, 15.5] }, { kind: 'door', at: [22.5, 15.5] }, { kind: 'door', at: [15, 23] }, { kind: 'door', at: [46, 13.2] }, { kind: 'door', at: [51.5, 11] }, { kind: 'door', at: [53, 15.5] }, { kind: 'door', at: [56, 13.2] }, { kind: 'door', at: [50, 18] },
    { kind: 'garage', at: [67, -4], w: 16 }, { kind: 'slider', at: [31.5, 30], w: 6 }, { kind: 'window', at: [44, 30], w: 4, h: 3.2, sill: 3.8 },
    { kind: 'window', at: [6, 0], w: 5 }, { kind: 'window', at: [17.5, 0], w: 5 }, { kind: 'window', at: [37.5, 0], w: 8, h: 5, sill: 2 }, { kind: 'window', at: [51, 0], w: 5 }, { kind: 'window', at: [0, 6], w: 3 }, { kind: 'window', at: [0, 23], w: 3 }, { kind: 'window', at: [7.5, 30], w: 6 }, { kind: 'window', at: [20.5, 30], w: 3, h: 2, sill: 5.2 }, { kind: 'window', at: [53, 30], w: 2.5, h: 3, sill: 4 }, { kind: 'window', at: [78, 8], w: 3 }],
  fixtures: [],
};
