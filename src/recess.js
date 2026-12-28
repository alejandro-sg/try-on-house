/* Pieces built into a wall: where a wall may be cut and how deep, the shape that fits, and the hole itself. The rules are in house/RECESS.md; the shapes come from kit/fitted.js.
 *   fit(q)            the opening nearest to what was asked, or throws with the reason
 *   cutOf(p, def)     the `cut` of a placed piece; region(cut, level) is the same in metres for the drawing and the 3D checks
 *   trouble(p, def)   what is wrong with a placed one; note(sid, level) how deep a wall can be cut, for look
 * Units are model feet. A "run" is a wall seen from its room: t along it (as M.walls, a to b), d into it, z above the room's floor. */
import * as THREE from 'three';
import { FT } from './lit.js';
import { inPoly } from './house.js';

const RAD = Math.PI / 180, r1 = (v) => Math.round(v * 10) / 10, r3 = (v) => Math.round(v * 1000) / 1000, fail = (m) => { throw new Error(m); };
const CLEAR = 0.25, SKIN = 0.03, EDGE = 0.12; // below the soffit; left of the far face of a wall; from the end of a wall
const PIPES = /^(sink|faucet|toilet|tub|shower|showerhead|vanity|washer)$/, SMALL = /^(outlet|vent)$/;
/** width, height, bottom and depth when nothing is said */
export const USUAL = { shoes: [4, 3.5, 0, 1.2], drawers: [3, 3, 0, 1.8], doors: [3, 6.6, 0, 1.8], open: [3, 6.6, 0, 1], mixed: [4.5, 6.6, 0, 1.6], niche: [2, 2, 3.4, 0.5] };

export function createRecess({ house, items }) {
  const M = house.manifest, B = items.built, rooms = M.rooms, dot = (p, q) => p[0] * q[0] + p[1] * q[1];
  /* ---------- walls ---------- */
  const runs = [];
  for (const w of M.walls) {
    if (!w.normal || w.room === 'stairs') continue; const n = w.normal, off = dot(w.a, n), len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); if (len < 0.3) continue;
    const old = runs.find((r) => r.sid === w.sid && r.level === w.level && dot(r.n, n) > 0.999 && Math.abs(r.off - off) < 0.25 && r.ends.some((e) => Math.hypot(e[0] - w.a[0], e[1] - w.a[1]) < 0.3 || Math.hypot(e[0] - w.b[0], e[1] - w.b[1]) < 0.3)); // a wall with a small jog in it is one wall
    if (old) { old.ends.push(w.a, w.b); old.off = Math.max(old.off, off); } else runs.push({ sid: w.sid, room: rooms.find((r) => r.slug === w.room && r.level === w.level), level: w.level, n, off, u: [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len], ends: [w.a, w.b], top: w.z[1] });
  }
  for (const r of runs) {
    const T = r.ends.map((e) => dot(e, r.u)), t0 = Math.min(...T); r.len = Math.max(...T) - t0; r.o = [r.u[0] * t0 + r.n[0] * r.off, r.u[1] * t0 + r.n[1] * r.off];
    r.right = r.u[0] * -r.n[1] + r.u[1] * r.n[0] > 0 ? 1 : -1; r.z = r.room ? r.room.floorZ ?? (r.level === 2 ? M.f2z : 0) : 0; r.top -= r.z; r.cols = new Map(); // right: t grows to the right as seen from the room
  }
  const ray = new THREE.Ray(), v3 = (q, z) => new THREE.Vector3(q[0] * FT, z * FT, -q[1] * FT);
  const at = (r, t, d = 0) => [r.o[0] + r.u[0] * t - r.n[0] * d, r.o[1] + r.u[1] * t - r.n[1] * d], along = (r, q) => dot([q[0] - r.o[0], q[1] - r.o[1]], r.u), into = (r, q) => -dot([q[0] - r.o[0], q[1] - r.o[1]], r.n);
  const turnOf = (r) => Math.round((Math.atan2(r.n[0], -r.n[1]) / RAD + 360) % 360 * 10) / 10;
  /** the underside of the stairs over a point, above the floor, or null */
  function soffit(x, y) {
    const s = M.stairs; for (const f of (s && s.flights) || []) {
      const [x0, y0, x1, y1] = f.rect; if (f.steps < 5 || x < x0 || x > x1 || y < y0 - 0.1 || y > y1 + 0.1) continue;
      const k = f.up === '-x' ? (x1 - x) / (x1 - x0) : f.up === '+x' ? (x - x0) / (x1 - x0) : f.up === '+y' ? (y - y0) / (y1 - y0) : (y1 - y) / (y1 - y0);
      return f.z[0] + s.riser + k * (f.z[1] - f.z[0] - s.riser) - 1.4; // stringers and drywall
    }
    return null;
  }
  /** what lies behind a wall at t: {lim: depth that touches no other room, max: depth that ends short of the next wall, behind, ceil, kind} */
  function col(r, t) {
    const key = Math.round(t * 16); if (r.cols.has(key)) return r.cols.get(key);
    const foot = M.footprint[r.level === 2 ? 'f2' : 'f1'], R = rooms.filter((q) => q.level === r.level); let left = false, T = null, E = null, out = null, room = null;
    for (let d = 0.02; d < 9; d += 0.04) {
      const q = at(r, t, d), hit = R.find((k) => inPoly(q[0], q[1], k.poly));
      if (!left) { if (!hit) left = true; continue; }
      if (T === null) { if (hit) { T = d; room = hit; } else if (out === null && !inPoly(q[0], q[1], foot)) { out = d; break; } } else if (hit !== room) { E = d; break; }
    }
    let c; const high = r.top - 0.35;
    if (T === null) c = out !== null && out > 1.6 ? { lim: out - 0.5, max: out - 0.5, behind: null, kind: 'void', ceil: high } : { lim: 0, max: 0, behind: null, kind: 'outside', ceil: high };
    else { const q = at(r, t, T + 0.2), s = room.slug === 'stairs' ? soffit(q[0], q[1]) : null; c = { lim: T - SKIN, max: Math.max(T - SKIN, (E ?? 9) - 0.1), behind: room, kind: 'room', ceil: high }; if (room.slug === 'stairs') c = s !== null && s - r.z > 1.2 ? { ...c, lim: c.max, kind: 'stairs', T, ceil: Math.min(high, s - r.z - CLEAR) } : { ...c, max: c.lim, kind: 'steps' }; }
    if (c.lim > 1 && c.kind !== 'stairs') for (const z of [1, 3, 6]) { ray.origin.copy(v3(at(r, t, -0.1), r.z + z)); ray.direction.set(-r.n[0], 0, r.n[1]).normalize(); for (const h of house.solid.all(ray)) { const d = h.distance / FT - 0.1; if (d > 0.75 && d < c.lim) { c.lim = c.max = Math.max(0, d - 0.1); break; } } } // space that belongs to no room: up to what is drawn in it
    r.cols.set(key, c); return c;
  }
  const ceilAt = (r, t) => { const c = col(r, t); if (c.kind !== 'stairs') return c.ceil; const q = at(r, t, c.T + 0.2), s = soffit(q[0], q[1]); return s === null ? c.ceil : Math.min(r.top - 0.35, s - r.z - CLEAR); }; // exact, where col is kept in steps
  const memo = new Map(), stamp = () => [...house.goneSet].sort().join();
  /** what a cut has to keep clear of: [{t0, t1, z0, z1, d (matters from this depth on), why}] */
  function blocks(r) {
    const key = stamp(); if (r.blk && r.blk.key === key) return r.blk; const out = []; out.key = key;
    const span = (b) => { const c = [[b[0], b[1]], [b[2], b[3]], [b[0], b[3]], [b[2], b[1]]], T = c.map((q) => along(r, q)), D = c.map((q) => into(r, q)); return { t0: Math.min(...T), t1: Math.max(...T), d0: Math.min(...D), d1: Math.max(...D) }; };
    for (const o of M.openings) { if (o.level !== r.level) continue; const s = span(o.rect); if (s.d1 < 0.03 || s.d0 > 0.7 || s.t1 < 0 || s.t0 > r.len) continue; out.push({ t0: s.t0 - 0.3, t1: s.t1 + 0.3, z0: o.kind === 'window' ? o.sill - r.z - 0.4 : -1, z1: o.head - r.z + 0.4, d: 0, why: o.kind === 'opening' ? 'an open archway' : `a ${o.kind}` }); }
    B && [...B.info].forEach(([id, m]) => {
      if (!m.box || m.level !== r.level || SMALL.test(m.kind) || /^(can|door|window|frontdoor|garagedoor|stairrail|gutter|fence|gate|post)$/.test(m.kind) || house.goneSet.has(B.numOf(id))) return;
      const b = m.box, s = span([b[0], b[1], b[3], b[4]]), z = [b[2] - r.z, b[5] - r.z], c = col(r, Math.max(0, Math.min(r.len, (s.t0 + s.t1) / 2))), name = m.name.toLowerCase(), wet = PIPES.test(m.kind); if (s.t1 < 0 || s.t0 > r.len) return;
      if (s.d0 < 0.02 && s.d1 > -0.35 && !/^(shower|tub|showerdoor)$/.test(m.kind)) out.push({ t0: s.t0 - 0.05, t1: s.t1 + 0.05, z0: wet ? -1 : z[0] - 0.05, z1: z[1] + 0.05, d: 0, why: `the ${name} on this wall` });
      else if (c.kind === 'room' && s.d1 > c.lim - 0.1 && s.d0 < c.lim + 0.5) out.push({ t0: s.t0 - (wet ? 0.15 : 0), t1: s.t1 + (wet ? 0.15 : 0), z0: wet ? -1 : z[0], z1: z[1] + (wet ? 0.3 : 0), d: wet ? 0 : s.d0, why: wet ? `pipes for the ${name} on the other side` : `the ${name} on the other side` });
      else if (c.kind === 'room' && s.d0 > 0 && s.d0 < c.max) out.push({ t0: s.t0, t1: s.t1, z0: z[0], z1: z[1], d: s.d0, why: `the ${name} on the other side` });
    });
    return (r.blk = out);
  }
  const topAt = (top, x) => { for (let i = 1; i < top.length; i++) { const [a, b] = [top[i - 1], top[i]]; if (x <= b[0] + 1e-9 && b[0] - a[0] > 1e-6) return a[1] + (b[1] - a[1]) * (Math.max(a[0], x) - a[0]) / (b[0] - a[0]); } return top[top.length - 1][1]; };
  const leftOf = (r, a, w, t) => (r.right > 0 ? t - a : a + w - t);
  /** why this opening does not go here, or ''. s: {a, w, z0, d, top: from the left}. Quick: by the plan */
  function clash(r, s, through) {
    if (s.a < EDGE - 0.02 || s.a + s.w > r.len - EDGE + 0.02) return 'the wall ends there';
    for (const b of blocks(r)) if (b.d < s.d && s.a < b.t1 && s.a + s.w > b.t0) { const m = (Math.max(s.a, b.t0) + Math.min(s.a + s.w, b.t1)) / 2; if (s.z0 < b.z1 && Math.max(...[Math.max(s.a, b.t0), m, Math.min(s.a + s.w, b.t1)].map((t) => topAt(s.top, leftOf(r, s.a, s.w, t)))) > b.z0) return b.why; }
    for (let i = 0, n = Math.ceil(s.w / 0.25); i <= n; i++) { const t = s.a + s.w * i / n, c = col(r, t); if (c.kind === 'outside') return 'it is an outside wall'; if (s.d > (through ? c.max : c.lim) + 0.02) return c.kind === 'steps' ? 'the stairs are behind it' : `${r1(through ? c.max : c.lim)} ft is all there is${c.behind ? ` before the ${c.behind.label.toLowerCase()}` : ''}`; if (topAt(s.top, leftOf(r, s.a, s.w, t)) > ceilAt(r, t) + 0.03) return c.kind === 'stairs' ? 'the stairs come down lower than that' : 'the ceiling is lower than that'; }
    return '';
  }
  /** the same against the house as drawn: there has to be a wall, and nothing else in it */
  function solidClash(r, s, through) {
    const key = [r.sid, r.level, JSON.stringify(s), !!through, stamp()].join('|'); if (memo.has(key)) return memo.get(key); let bad = ''; if (memo.size > 400) memo.clear();
    const nt = Math.max(3, Math.ceil(s.w / 0.3)), F = 0.35;
    search: for (let i = 0; i <= nt; i++) {
      const t = s.a + 0.04 + (s.w - 0.08) * i / nt, top = topAt(s.top, leftOf(r, s.a, s.w, t)) - 0.04, nz = Math.max(2, Math.ceil((top - s.z0) / 0.4)), c = col(r, t);
      for (let j = 0; j <= nz; j++) {
        const z = s.z0 + 0.06 + (top - s.z0 - 0.06) * j / nz; ray.origin.copy(v3(at(r, t, -F), r.z + z)); ray.direction.set(-r.n[0], 0, r.n[1]).normalize(); let wall = false;
        for (const h of house.solid.all(ray)) {
          const d = h.distance / FT - F, p = h.part, sid = p.sid || ''; if (d > s.d) break; if (d < -0.12 || (p.built && SMALL.test(house.builtList[p.built - 1].kind)) || p.patch) continue;
          if (/^wall:/.test(sid)) { if (d < 0.3) wall = true; if (d < 0.3 || (c.kind === 'room' && through) || (c.kind === 'room' && (d < 0.75 || d > c.lim - 0.1) && d < c.lim + 0.1) || (c.kind === 'stairs' && d < c.T + 0.1)) continue; bad = 'another wall is in the way'; break search; }
          if (/^(baseboard|crown|tile|backsplash|floor)/.test(sid) || (/^trim/.test(sid) && !p.built && (d < 0.3 || through))) continue;
          bad = /^(floor:stairs|handrail)/.test(sid) || p.room === 'stairs' ? 'the stairs are in the way' : p.kind === 'glass' ? 'there is glass in the way' : 'something built-in is in the way'; break search;
        }
        if (!wall) { bad = 'there is no solid wall there'; break search; }
      }
    }
    memo.set(key, bad); return bad;
  }
  const why = (r, s, through) => clash(r, s, through) || solidClash(r, s, through);

  /* ---------- the shape ---------- */
  /** the top edge from the left: under a slope ('stairs'), stepped ('steps') or level ('flat'), at most `cap` high */
  function topFor(r, a, w, follow, cap, bays) {
    const n = 48, x = Array.from({ length: n + 1 }, (_, i) => w * i / n), up = x.map((q) => ceilAt(r, r.right > 0 ? a + q : a + w - q)), y = up.map((v) => Math.min(cap, v)), low = (i, j) => Math.min(...y.slice(i, j + 1));
    if (follow === 'steps') { const k = Array.isArray(bays) ? bays.length : bays || Math.max(2, Math.round(w / 1.15)), W = Array.isArray(bays) ? bays.map((b) => +(b.w ?? b) || 1) : Array(k).fill(1), sum = W.reduce((s, v) => s + v, 0), out = []; let q = 0; for (const v of W) { const e = q + v / sum * w, h = low(Math.max(0, Math.floor(q / w * n + 1e-6)), Math.min(n, Math.ceil(e / w * n - 1e-6))); out.push([r3(q), r3(h)], [r3(e), r3(h)]); q = e; } return out; }
    if (follow !== 'stairs') { const h = low(0, n); return [[0, r3(h)], [r3(w), r3(h)]]; }
    const all = []; x.forEach((q, i) => { if (i && (up[i] - cap) * (up[i - 1] - cap) < 0) all.push([x[i - 1] + (cap - up[i - 1]) / (up[i] - up[i - 1]) * w / n, cap]); all.push([q, y[i]]); });
    const out = [all[0]]; for (let i = 1; i < all.length - 1; i++) { const [p, q, e] = [out[out.length - 1], all[i], all[i + 1]]; if (Math.abs((q[0] - p[0]) * (e[1] - p[1]) - (q[1] - p[1]) * (e[0] - p[0])) > 1e-4) out.push(q); } out.push(all[all.length - 1]); // the bends only
    return out.map((q) => q.map(r3));
  }
  const nice = (r) => ((M.surfaces[r.sid] || {}).label || r.sid).toLowerCase();
  const runsOf = (room) => runs.filter((r) => r.room === room), runOf = (sid, level) => runs.filter((r) => r.sid === sid && (!level || r.level === level)).sort((a, b) => b.len - a.len)[0];
  /** the walls with usable space under the stairs behind them, the longest first */
  const stairRuns = () => runs.map((r) => { let n = 0; for (let t = 0.2; t < r.len; t += 0.2) if (col(r, t).kind === 'stairs' && !blocks(r).some((b) => b.d < 0.3 && b.z0 < 0.5 && t > b.t0 && t < b.t1)) n += 0.2; return { r, n }; }).filter((q) => q.n > 2).sort((a, b) => b.n - a.n).map((q) => q.r);
  /** the run a placement or a point is on */
  function runAt(q, level, turn, tol = 0.6) { let best = null, bd = tol; for (const r of runs) { if (r.level !== level || (turn !== undefined && Math.abs(((turnOf(r) - turn) % 360 + 540) % 360 - 180) > 4)) continue; const t = along(r, q), d = Math.hypot(Math.max(0, -t, t - r.len), into(r, q)); if (d < bd) { bd = d; best = r; } } return best; }
  /** q: {runs, t (middle; undefined = the best place), w, h, z0, d, style, follow, bays, through, near}; the opening nearest to it, or an error that says what is possible */
  function fit(q) {
    const u = USUAL[q.style] || USUAL.doors; let best = null, said = null; const heard = (m, k) => { if (!said || k > said.k) said = { m, k }; };
    for (const r of q.runs) {
      const under = (t) => col(r, t).kind === 'stairs', grid = []; for (let t = EDGE; t <= r.len - EDGE; t += 0.125) grid.push(t); if (r.len < 0.8) continue;
      if (grid.every((t) => col(r, t).kind === 'outside')) { heard(`The ${nice(r)} is an outside wall; it cannot be cut into. An inner wall can.`, 1); continue; }
      const z0 = Math.max(0, q.z0 ?? (q.h !== undefined && u[2] ? Math.max(0, Math.min(u[2], 6.4 - q.h)) : u[2])), void0 = q.under || (q.t !== undefined ? under(Math.max(0, Math.min(r.len, q.t))) : grid.some(under) && z0 < 1);
      const follow = q.follow || (void0 ? 'stairs' : 'flat'), cap = q.h !== undefined ? z0 + q.h : void0 ? 9 : z0 + u[1], least = Math.max(z0 + 0.5, q.w !== undefined ? 1.1 : void0 ? 1.9 : 0);
      const ok = (t) => { const c = col(r, t); return c.kind !== 'outside' && c.kind !== 'steps' && (!void0 || c.kind === 'stairs') && c.ceil >= least; };
      let w = q.w; if (w === undefined) { if (void0) { let run = 0, long = 0; for (const t of grid) { run = ok(t) && !blocks(r).some((b) => b.d < 0.3 && t > b.t0 && t < b.t1 && z0 < b.z1 && col(r, t).ceil > b.z0) ? run + 0.125 : 0; long = Math.max(long, run); } w = Math.min(follow === 'flat' ? 3 : 12, long - 0.15); } else w = u[0]; }
      if (!(w >= 1)) { if (q.w === undefined) { heard(`There is no room for it in the ${nice(r)}.`, 0); continue; } w = Math.max(1, q.w); } w = Math.min(12, w); if (w > r.len - 2 * EDGE) { if (q.w !== undefined) { heard(`The ${nice(r)} is ${r1(r.len)} ft long; ${r1(w)} ft does not fit in it.`, 2); continue; } w = r.len - 2 * EDGE; }
      const mids = []; for (let t = w / 2 + EDGE; t <= r.len - w / 2 - EDGE + 0.001; t += 0.125) mids.push(t); mids.push(r.len - w / 2 - EDGE); if (q.t !== undefined && q.t > w / 2 + EDGE && q.t < r.len - w / 2 - EDGE) mids.push(q.t);
      const level = void0 && follow === 'flat' && q.t === undefined, cost = (t) => (level ? -Math.min(cap, ceilAt(r, t - w / 2), ceilAt(r, t + w / 2)) : q.t !== undefined ? Math.abs(t - q.t) : q.near ? Math.hypot(at(r, t)[0] - q.near[0], at(r, t)[1] - q.near[1]) : Math.abs(t - r.len / 2) * 0.1) + (q.busy && q.t === undefined ? 3 * q.busy(r, t - w / 2 - 0.4, t + w / 2 + 0.4, z0, Math.min(cap, r.top)) : 0), tried = mids.map((t) => ({ t, e: cost(t) })).sort((a, b) => a.e - b.e); let n = 0, first = '';
      for (const { t, e } of tried) {
        if (best && e >= best.e) break; const a = t - w / 2, C = [0, 0.25, 0.5, 0.75, 1].map((k) => col(r, a + w * k)); if (C.some((c) => c.kind === 'outside')) { first ||= 'it is an outside wall'; continue; }
        const lim = Math.min(...C.map((c) => c.lim)), max = Math.min(...C.map((c) => c.max)), room = C.find((c) => c.kind === 'room' && c.behind), most = q.through ? max : lim;
        if (q.d !== undefined && q.d > most + 0.02) { const deep = q.through || !room ? `It can go ${r1(most)} ft deep into the ${nice(r)} there, not ${r1(q.d)}.` : `Only ${r1(lim)} ft fits inside the ${nice(r)} there. ${r1(q.d)} ft would take ${r1(q.d - lim)} ft from the ${room.behind.label.toLowerCase()} behind it${q.d > max ? `, and ${r1(max)} ft is the most` : ''}: ask the user, then send "through":true.`; heard(deep, 5); continue; }
        const d = Math.min(q.d ?? u[3], q.d === undefined && !q.through ? lim : most); if (d < 0.23) { first ||= 'the wall is too thin'; continue; }
        const top = topFor(r, a, w, follow, cap, q.bays), s = { a: r3(a), w: r3(w), z0: r3(z0), d: r3(d), top }; if (Math.max(...top.map((p) => p[1])) < z0 + 0.5) { first ||= 'it is too low there'; continue; }
        const bad = clash(r, s, q.through) || (n++ < 30 ? solidClash(r, s, q.through) : 'no place found'); if (bad) { if (!first) first = bad; continue; }
        best = { e, r, s, follow, cap: q.h !== undefined ? cap : undefined, lim, room: room && room.behind, under: C.some((c) => c.kind === 'stairs') }; break;
      }
      if (!best && first) heard(`${r1(w)} ft wide does not go into the ${nice(r)}: ${first}.${void0 ? '' : ' Try narrower, another height or another wall.'}`, 3);
    }
    if (!best) fail((said && said.m) || 'No wall here can be cut into.');
    const { r, s } = best; return { ...best, at: [...at(r, s.a + s.w / 2), r.z], rz: turnOf(r), level: r.level };
  }
  /** the opening of a placed piece on its wall */
  function shapeOf(p, def) {
    const f = def && def.spec && def.spec.fitted; if (!f) return null; const c = [p.at[0], p.at[1]], r = runAt(c, p.level, p.rz); if (!r) return null; const w = f.w / FT;
    return { r, s: { a: r3(along(r, c) - w / 2), w: r3(w), z0: r3(f.z0 / FT), d: r3(f.d / FT), top: f.top.map(([x, z]) => [r3(x / FT), r3(z / FT)]) }, through: !!(def.spec.fit && def.spec.fit.through) };
  }
  function cutOf(p, def) {
    const q = shapeOf(p, def); if (!q) return undefined; const { r, s } = q;
    return { wall: r.sid, a: s.a, b: r3(s.a + s.w), z0: s.z0, depth: s.d, top: r.right > 0 ? s.top : s.top.slice().reverse().map(([x, z]) => [r3(s.w - x), z]) };
  }
  /** a placement put flat on its wall, with its hole */
  function seat(p, def) { const q = shapeOf(p, def), o = { ...p }; delete o.cut; if (!q) return o; const c = at(q.r, Math.max(q.s.w / 2 + 0.05, Math.min(q.r.len - q.s.w / 2 - 0.05, q.s.a + q.s.w / 2))); o.at = [r3(c[0]), r3(c[1]), q.r.z]; o.rz = turnOf(q.r); o.s = 1; o.cut = cutOf(o, def); return o; }
  /** dragged by hand: along the wall under the finger; where it lands, build_in fits it anew */
  function slide(p, def, q, normal) { const f = def.spec.fitted, r = runAt(q, p.level, Math.atan2(normal[0], -normal[1]) / RAD, 0.6); if (!r) return null; const w = f.w / FT, t = Math.max(w / 2 + EDGE, Math.min(r.len - w / 2 - EDGE, along(r, q))); return r.len < w + 2 * EDGE ? null : seat({ ...p, at: [...at(r, t), r.z], rz: turnOf(r) }, def); }
  /** the point where a ray meets the plane of the wall a placed piece is in, unless something stands in front */
  function onPlane(q, p, near) {
    const r = runAt([p.at[0], p.at[1]], p.level, p.rz); if (!r) return null; const o = [q.origin.x / FT, -q.origin.z / FT], v = [q.direction.x, -q.direction.z], into = dot(v, r.n), t = (r.off - dot(o, r.n)) / into; if (into > -0.02 || t < 0 || (near !== undefined && t * FT > near + 0.12)) return null;
    const f = [o[0] + v[0] * t, o[1] + v[1] * t], z = q.origin.y / FT + q.direction.y * t - r.z, l = along(r, f); return l > -0.3 && l < r.len + 0.3 && z > -0.3 && z < r.top ? { at: f, n: r.n } : null;
  }
  const regions = new Map();
  /** a cut in metres, three's axes: {o, u, n, w, d, y0, top: [[t, y], ...]} */
  function region(cut, level) {
    const key = level + JSON.stringify(cut); if (regions.has(key)) return regions.get(key); const r = runs.find((q) => q.sid === cut.wall && q.level === level && cut.a > -0.2 && cut.b < q.len + 0.2), m = 0.012; if (regions.size > 200) regions.clear(); let g = null;
    if (r) { const o = at(r, cut.a); g = { o: [o[0] * FT, r.z * FT, -o[1] * FT], u: [r.u[0], -r.u[1]], n: [r.n[0], -r.n[1]], w: [m * FT, (cut.b - cut.a - m) * FT], d: cut.depth * FT, y0: (cut.z0 < 0.05 ? 0.006 : cut.z0 + m) * FT, top: cut.top.slice(0, 24).map(([t, z]) => [t * FT, (z - m) * FT]) }; }
    regions.set(key, g); return g;
  }
  const list = (map) => { const out = []; for (const [, p] of map) if (p && p.cut) { const g = region(p.cut, p.level); if (g) out.push(g); } return out; };
  function trouble(p, def) { const q = shapeOf(p, def); if (!q) return 'is not in a wall any more'; const m = why(q.r, q.s, q.through); return m ? `does not fit in its wall: ${m}` : ''; }
  /** how deep a wall can be cut into, in words */
  function note(sid, level) {
    const out = []; for (const r of runs.filter((q) => q.sid === sid && q.level === level && q.len > 1)) {
      const L = []; for (let t = 0.25; t < r.len; t += 0.25) { const c = col(r, t), l = L[L.length - 1], k = c.kind + (c.behind ? c.behind.slug : ''); if (l && l.k === k && Math.abs(l.lim - c.lim) < 0.12) { l.b = t; l.hi = Math.max(l.hi, c.ceil); l.lo = Math.min(l.lo, c.ceil); } else L.push({ k, a: t, b: t, lim: c.lim, c, lo: c.ceil, hi: c.ceil }); }
      const big = L.filter((l) => l.b - l.a > 0.9); for (const l of big) out.push(`${big.length > 1 ? `${r1(r.right > 0 ? l.a : r.len - l.b)} to ${r1(r.right > 0 ? l.b : r.len - l.a)} ft from the left: ` : ''}${l.c.kind === 'outside' ? 'none, outside wall' : l.c.kind === 'steps' ? 'none, stairs' : l.c.kind === 'stairs' ? `${r1(l.lim)} ft deep under the stairs, ${r1(l.lo)} to ${r1(l.hi)} ft high` : `${r1(l.lim)} ft${l.c.behind ? `, then the ${l.c.behind.label.toLowerCase()}` : ''}`}`);
    }
    return out.join('; ');
  }
  /** pictures and lists show outlets that a cut takes away as gone */
  function outlets(map) { const out = []; for (const g of list(map)) for (const [id, m] of B.info) { if (!SMALL.test(m.kind) || !m.box) continue; const b = m.box, c = [(b[0] + b[3]) / 2 * FT, (b[2] + b[5]) / 2 * FT, -(b[1] + b[4]) / 2 * FT]; if (inRegion(g, c[0], c[1], c[2], 0.05)) out.push(B.numOf(id)); } return out; }
  return { slide, onPlane, runs, runsOf, runOf, runAt, stairRuns, col, fit, along, at, seat, cutOf, region, list, trouble, note, outlets, shapeOf, nice, soffit, turnOf };
}
/** is a point (metres, three's axes) in a cut? pad: how far outside it still counts */
export function inRegion(g, x, y, z, pad = 0, front = 0.076) {
  const dx = x - g.o[0], dz = z - g.o[2], d = -(dx * g.n[0] + dz * g.n[1]); if (d < -front || d > g.d + pad) return false; const t = dx * g.u[0] + dz * g.u[1]; if (t < g.w[0] - pad || t > g.w[1] + pad) return false; const h = y - g.o[1]; if (h < g.y0 - pad || (!pad && h < 0.02)) return false; // the floor in front stays
  for (let i = 1; i < g.top.length; i++) { const [a, b] = [g.top[i - 1], g.top[i]]; if (b[0] - a[0] > 1e-6 && t >= a[0] - pad && t <= b[0] + pad) { if (h <= a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))) + pad) return true; } }
  return false;
}
