/* Measures a room the way a designer walks through it: how full the floor is, the width of the way through, and the sizes and gaps between pieces.
 * Every note is advice, never an error. Figures: NKBA planning guidelines (ways 36 in, 32 in behind a seat), Apartment Therapy, Homes & Gardens and Houzz
 * (sofa to coffee table 14 to 18 in, art two thirds of what it hangs over and centred at 57 to 60 in, rug past the table by 24 in, 60/40).
 * FULL is our own judgement: the share of floor covered at which a room of that use starts to feel crowded, well inside the published 60 %. */
import { inPoly } from './house.js';
import { USE, roleOf } from './styles.js';

const FULL = { living: 0.42, bedroom: 0.48, dining: 0.45, office: 0.45, music: 0.5, entry: 0.25, kitchen: 0.55, other: 0.4 };
const STEP = 0.25, FT = 0.3048, r1 = (v) => Math.round(v * 10) / 10, inch = (v) => Math.round(v * 12);

export function createDesign({ M, engine, house, items, defOf, centreOf, roomsAt, follow, roomId }) {
  const masks = new Map();
  /** the room as a grid: 0 floor, 1 wall or outside, 2 built in */
  function gridOf(room) {
    const key = `${roomId(room)}|${[...(house.goneSet || [])].sort().join()}`; if (masks.has(key)) return masks.get(key);
    const xs = room.poly.map((p) => p[0]), ys = room.poly.map((p) => p[1]), x0 = Math.min(...xs) - 1, y0 = Math.min(...ys) - 1, nx = Math.ceil((Math.max(...xs) + 1 - x0) / STEP), ny = Math.ceil((Math.max(...ys) + 1 - y0) / STEP), g = new Uint8Array(nx * ny), fz = room.floorZ ?? (room.level === 2 ? M.f2z : 0);
    let area = 0; const built = new Map(), high = (x, y) => { const k = `${Math.round(x * 2)},${Math.round(y * 2)}`; if (!built.has(k)) built.set(k, engine.floorAt(Math.round(x * 2) / 2 * FT, -Math.round(y * 2) / 2 * FT, fz * FT + 0.33) / FT > fz + 0.5); return built.get(k); };
    const walls = M.walls.filter((w) => w.level === room.level), shut = (x, y) => walls.some((w) => { const ux = w.b[0] - w.a[0], uy = w.b[1] - w.a[1], L = ux * ux + uy * uy || 1, t = Math.max(0, Math.min(1, ((x - w.a[0]) * ux + (y - w.a[1]) * uy) / L)); return Math.hypot(w.a[0] + ux * t - x, w.a[1] + uy * t - y) < 0.2; });
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * STEP, y = y0 + (j + 0.5) * STEP, own = inPoly(x, y, room.poly) && !(room.holes || []).some((h) => inPoly(x, y, h));
      if (own) { area++; g[j * nx + i] = high(x, y) ? 2 : 0; } else g[j * nx + i] = !shut(x, y) && roomsAt(x, y).some((r) => r.level === room.level) ? 3 : 1; // 3: open plan, the floor goes on in the next room
    }
    const out = { x0, y0, nx, ny, g, area }; if (masks.size > 40) masks.clear(); masks.set(key, out); return out;
  }
  /** feet from every cell to the nearest marked one */
  function reach(nx, ny, mark) {
    const d = new Float32Array(nx * ny).fill(99), at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? 99 : d[j * nx + i]);
    for (let k = 0; k < d.length; k++) if (mark(k)) d[k] = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) d[j * nx + i] = Math.min(d[j * nx + i], at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + 1.414, at(i + 1, j - 1) + 1.414);
    for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) d[j * nx + i] = Math.min(d[j * nx + i], at(i + 1, j) + 1, at(i, j + 1) + 1, at(i + 1, j + 1) + 1.414, at(i - 1, j + 1) + 1.414);
    for (let k = 0; k < d.length; k++) d[k] = Math.max(0, d[k] - 0.5) * STEP;
    return d;
  }
  const dims = (o) => [0, 1, 2].map((i) => (o.def.hi[i] - o.def.lo[i]) * (o.p.s || 1));
  function things(W, room) {
    const out = [];
    for (const [id, p] of W.items) { const def = defOf(p.item); if (!def || p.level !== room.level || def.attach === 'opening' || def.recess) continue; const c = def.attach === 'floor' || def.attach === 'surface' ? centreOf(p, def) : p.at; if (Math.abs(c[0] - room.centre[0]) > 40 || !(items.roomOf(p, def).def === room)) continue; out.push({ id, p, def, c, role: roleOf(p.item, def) }); }
    return out;
  }
  /** {full, limit, way, notes: [{k, t}]} for a room; k is the same as long as the matter is the same */
  function study(W, room) {
    follow(W);
    const G = gridOf(room), { nx, ny, g } = G, all = things(W, room), notes = [], note = (k, t) => notes.push({ k, t }), use = USE[room.slug] || 'other', fz = room.floorZ ?? (room.level === 2 ? M.f2z : 0);
    const m = Uint8Array.from(g), solid = [...W.items].filter(([, p]) => p.level === room.level).map(([id, p]) => ({ id, p, def: defOf(p.item) })).filter((o) => o.def && o.def.attach === 'floor' && !o.def.flat && !o.def.recess && (o.def.hi[2] - o.def.lo[2]) * (o.p.s || 1) > 0.3);
    for (const o of solid) {
      if (roleOf(o.p.item, o.def) === 'deskchair') o.rolls = true; // rolls aside: it takes floor, but does not bar the way
      const cs = items.corners(o.p, o.def, 0), bx = cs.map((c) => c[0]), by = cs.map((c) => c[1]), i0 = Math.max(0, Math.floor((Math.min(...bx) - G.x0) / STEP)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...bx) - G.x0) / STEP)), j0 = Math.max(0, Math.floor((Math.min(...by) - G.y0) / STEP)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...by) - G.y0) / STEP));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * nx + i; if ((m[k] === 0 || m[k] === 3 || m[k] === 6) && inPoly(G.x0 + (i + 0.5) * STEP, G.y0 + (j + 0.5) * STEP, cs)) m[k] = m[k] === 3 ? (o.rolls ? 3 : 5) : o.rolls ? 6 : 4; }
    }
    let taken = 0, loose = 0; for (let k = 0; k < m.length; k++) { if (m[k] === 2 || m[k] === 4) taken++; if (m[k] === 4 || m[k] === 6) { loose++; if (m[k] === 6) taken++; } }
    const full = taken / Math.max(1, G.area), limit = FULL[use] || FULL.other;
    if (full > limit && loose > G.area * 0.03) note('full', `the floor is ${Math.round(full * 100)}% covered; above about ${Math.round(limit * 100)}% this kind of room feels crowded. Take something out or swap for smaller before adding`);

    /* the way through: from door to door, or from the only door to the main piece */
    const dP = reach(nx, ny, (k) => m[k] === 2 || m[k] === 4 || m[k] === 5), dW = reach(nx, ny, (k) => m[k] === 1), cell = (x, y) => Math.floor((y - G.y0) / STEP) * nx + Math.floor((x - G.x0) / STEP), doors = [];
    for (const o of M.openings) {
      if (o.level !== room.level || o.kind === 'window' || o.kind === 'garage' || !o.rooms.includes(room.slug)) continue;
      const c = [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2], thinX = o.rect[2] - o.rect[0] < o.rect[3] - o.rect[1], p = [1.3, -1.3].map((s) => (thinX ? [c[0] + s, c[1]] : [c[0], c[1] + s])).find((q) => inPoly(q[0], q[1], room.poly)); if (p) doors.push(p);
    }
    const main = all.find((o) => ['sofa', 'bed', 'dining', 'desk'].includes(o.role)); let front = null; if (main && (main.role === 'bed' || main.role === 'desk')) { const t = main.p.rz * Math.PI / 180, d = dims(main)[1] / 2 + (main.role === 'desk' ? 2 : 1.3); front = [main.c[0] + Math.sin(t) * d, main.c[1] - Math.cos(t) * d]; if (!inPoly(front[0], front[1], room.poly)) front = null; }
    let way = null, pinch = null;
    for (const [n, from] of doors.entries()) { // the first door that leads anywhere; a closet does not
      if (way !== null) break; const goals = doors.filter((_, i) => i !== n).concat(front ? [front] : []); if (!goals.length) break;
      const spread = (blocked) => { // the widest path from the first door to everywhere, in tenths of a foot, and where it is narrowest
        const dT = blocked ? dP : reach(nx, ny, (k) => m[k] === 2), w = new Float32Array(nx * ny), got = new Float32Array(nx * ny).fill(-1), at = new Int32Array(nx * ny).fill(-1), bins = Array.from({ length: 41 }, () => []);
        for (let k = 0; k < w.length; k++) { if (m[k] === 1 || m[k] === 2 || (blocked && (m[k] === 4 || m[k] === 5))) continue; const x = G.x0 + (k % nx + 0.5) * STEP, y = G.y0 + (Math.floor(k / nx) + 0.5) * STEP, door = doors.some((q) => Math.hypot(q[0] - x, q[1] - y) < 2.2); w[k] = Math.min(4, 2 * (door ? dT[k] : Math.min(dT[k], dW[k])) + 0.25); }
        const s = near2(from, w); if (s < 0) return null; got[s] = 4; bins[40].push(s);
        for (let b = 40; b > 0; b--) while (bins[b].length) { const k = bins[b].pop(); if (Math.round(got[k] * 10) !== b) continue; const i = k % nx, j = (k - i) / nx; for (const [q, ok] of [[k - 1, i > 0], [k + 1, i < nx - 1], [k - nx, j > 0], [k + nx, j < ny - 1]]) if (ok) { const v = Math.min(got[k], w[q]); if (v > got[q] + 0.05 && Math.round(v * 10) > 0) { got[q] = v; at[q] = w[q] < got[k] ? q : at[k]; bins[Math.round(v * 10)].push(q); } } }
        return { got, at };
      };
      const near2 = (q, w) => { let best = -1, v = 0; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const k = cell(q[0] + a * STEP, q[1] + b * STEP); if ((w[k] || 0) > v + 0.01) { v = w[k]; best = k; } } return best; };
      const bare = spread(false), now = spread(true);
      if (bare) for (const q of goals) { // a closet or a narrow neck of the building itself is not the furniture's fault
        const k0 = near2(q, bare.got); if (k0 < 0 || bare.got[k0] < 2) continue;
        const k = now ? near2(q, now.got) : -1, v = k < 0 ? 0 : now.got[k]; if (way === null || v < way) { way = v; pinch = k < 0 ? q : now.at[k] < 0 ? null : [G.x0 + (now.at[k] % nx + 0.5) * STEP, G.y0 + (Math.floor(now.at[k] / nx) + 0.5) * STEP]; }
        if (v >= bare.got[k0] - 0.15 && v < 2.4) { way = Math.max(way, 2.4); } // as wide as the walls allow
      }
      if (way !== null && way < 2.4) { const by2 = pinch && solid.map((o) => [Math.min(...items.corners(o.p, o.def, 0).map((c, i, a) => { const n = a[(i + 1) % 4], ux = n[0] - c[0], uy = n[1] - c[1], t = Math.max(0, Math.min(1, ((pinch[0] - c[0]) * ux + (pinch[1] - c[1]) * uy) / (ux * ux + uy * uy || 1))); return Math.hypot(c[0] + ux * t - pinch[0], c[1] + uy * t - pinch[1]); })), o]).filter((q) => q[0] < 2).sort((a, b) => a[0] - b[0]).slice(0, 2).map((q) => `${q[1].id} (${q[1].def.label})`).join(' and '); note('way', `${way < 0.9 ? 'the way through the room is blocked' : `the way through the room narrows to about ${r1(way)} ft`}${pinch ? ` near x ${r1(pinch[0])}, y ${r1(pinch[1])}${by2 ? `, by ${by2}` : ''}` : ''}; 3 ft is comfortable, 2.5 ft the least`); }
    }

    /* sizes and gaps between pieces */
    const by = (...r) => all.filter((o) => r.includes(o.role)), box = (o, pad = 0) => items.corners(o.p, o.def, pad), name = (o) => `${o.id} (${o.def.label})`;
    const gap = (a, b) => { let d = 99; const A = box(a), B = box(b); if (inPoly(a.c[0], a.c[1], B) || inPoly(b.c[0], b.c[1], A)) return 0; const seg = (p, q, r) => { const ux = r[0] - q[0], uy = r[1] - q[1], t = Math.max(0, Math.min(1, ((p[0] - q[0]) * ux + (p[1] - q[1]) * uy) / (ux * ux + uy * uy || 1))); return Math.hypot(q[0] + ux * t - p[0], q[1] + uy * t - p[1]); }; for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) { if (inPoly(p[0], p[1], Q)) return 0; for (let i = 0; i < Q.length; i++) d = Math.min(d, seg(p, Q[i], Q[(i + 1) % Q.length])); } return d; };
    const near = (o, list) => list.map((q) => [Math.hypot(q.c[0] - o.c[0], q.c[1] - o.c[1]), q]).sort((a, b) => a[0] - b[0])[0]?.[1];
    /* how far piece b reaches past piece a on its left, right, front and back */
    const past = (a, b) => { const t = a.p.rz * Math.PI / 180, r = [Math.cos(t), Math.sin(t)], f = [Math.sin(t), -Math.cos(t)], pr = (o, u) => box(o).map((c) => c[0] * u[0] + c[1] * u[1]), one = (u) => { const A = pr(a, u), B = pr(b, u); return [Math.min(...A) - Math.min(...B), Math.max(...B) - Math.max(...A)]; }; return [...one(r), ...one(f)]; };
    const sofas = by('sofa'), rugs = by('rug');
    for (const o of by('coffee')) { const s = near(o, sofas); if (!s) continue; if (/section|corner|_l_|chaise/i.test(s.p.item + s.def.label)) continue; const v = gap(o, s), k = dims(o)[0] / dims(s)[0]; if (v > 0 && v < 0.95) note(`coffee:${o.id}`, `${name(o)} is ${inch(v)} in from the sofa; 14 to 18 in leaves room for knees`); else if (v > 2.2 && v < 7) note(`coffee:${o.id}`, `${name(o)} is ${inch(v)} in from the sofa; 14 to 18 in keeps it in reach`); if (k > 0.85 && v < 7) note(`coffeew:${o.id}`, `${name(o)} is nearly as long as the sofa; half to two thirds of it looks right`); }
    for (const o of by('chair')) { const s = near(o, sofas); if (s && gap(o, s) > 10) note(`talk:${o.id}`, `${name(o)} is ${Math.round(gap(o, s))} ft from the sofa; within 3 to 10 ft people can talk`); }
    for (const s of sofas) { const g2 = rugs.filter((q) => gap(q, s) < 2.5).sort((a, b) => dims(b)[0] * dims(b)[1] - dims(a)[0] * dims(a)[1])[0]; if (g2 && gap(g2, s) > 0.05) note(`rug:${g2.id}`, `${name(g2)} stops short of the sofa; the front legs of the seats should stand on it`); else if (g2 && Math.max(...dims(g2).slice(0, 2)) < dims(s)[0] * 0.8) note(`rug:${g2.id}`, `${name(g2)} is small for the sofa; it should be at least as long`); }
    for (const t of by('dining')) {
      const q = rugs.find((o) => gap(o, t) === 0); if (q) { const e = Math.min(...past(t, q)); if (e < 1.6) note(`rug:${q.id}`, `${name(q)} reaches ${inch(Math.max(0, e))} in past the table; 24 in keeps the chairs on it when pulled out`); }
      const c = all.filter((o) => o.def.attach === 'floor' && !o.def.flat && o.id !== t.id && !['dchair', 'stool', 'bench', 'rug', 'runner', 'chair'].includes(o.role)).map((o) => [gap(o, t), o]).sort((a, b) => a[0] - b[0])[0]; let wall = 99; for (const [x, y] of box(t)) wall = Math.min(wall, dW[cell(x, y)] ?? 99); const v = Math.min(c ? c[0] : 99, wall); if (v < 2.5) note(`table:${t.id}`, `${name(t)} has ${inch(v)} in to ${c && c[0] <= wall ? `the ${c[1].def.label.toLowerCase()}` : 'the wall'}; 32 in is needed to sit down, 36 in to pass`);
    }
    for (const b of by('bed')) { const q = rugs.find((o) => gap(o, b) === 0); if (q) { const e = past(b, q), side = Math.min(e[0], e[1]); if (side < 0.9) note(`rug:${q.id}`, `${name(q)} reaches ${inch(Math.max(0, side))} in past the sides of the bed; 18 in gives a soft step`); } }
    for (const o of by('art', 'mirror')) {
      const under = by('sofa', 'bed', 'console', 'buffet', 'media', 'dresser').filter((q) => gap({ ...o }, q) < 1.2 && Math.hypot(q.c[0] - o.c[0], q.c[1] - o.c[1]) < dims(q)[0] / 2 + 1)[0], z = o.p.at[2] + (o.def.lo[2] + o.def.hi[2]) / 2 * (o.p.s || 1) - fz, low = z - dims(o)[2] / 2;
      if (under) { const row = by('art', 'mirror').filter((q) => gap(q, under) < 1.2 && Math.hypot(q.c[0] - under.c[0], q.c[1] - under.c[1]) < dims(under)[0] / 2 + 1), w = row.reduce((n, q) => n + dims(q)[0], 0) / dims(under)[0], air = low - dims(under)[2]; if (row[0].id === o.id && o.role === 'art' && w < 0.45) note(`art:${under.id}`, `the art over ${name(under)} is ${Math.round(w * 100)}% of its width; about two thirds looks right`); else if (air > 1.4 && under.role !== 'bed') note(`arth:${o.id}`, `${name(o)} hangs ${inch(air)} in above the ${under.def.label.toLowerCase()}; 6 to 8 in ties them together`); }
      else if (o.role === 'art' && z > 5.8) note(`arth:${o.id}`, `the middle of ${name(o)} is at ${inch(z)} in; eye height is 57 to 60 in`);
    }
    for (const o of all.filter((q) => q.def.surface && q.def.attach === 'floor')) { const on = all.filter((q) => q.def.attach === 'surface' && inPoly(q.c[0], q.c[1], box(o)) && q.p.at[2] > o.p.at[2] + 0.5), a = on.reduce((n, q) => n + dims(q)[0] * dims(q)[1], 0) / (dims(o)[0] * dims(o)[1]); if (on.length > 1 && a > 0.6 || on.length > (['desk', 'dining'].includes(o.role) ? 9 : 5)) note(`top:${o.id}`, `the top of ${name(o)} is crowded (${on.length} things); leave about 40% of it empty`); }
    if (main && ['living', 'bedroom', 'office'].includes(use) && !by('floorlamp', 'tablelamp', 'sconce').some((o) => o.def.lamp)) note('light', 'all the light comes from the ceiling; one or two lamps at eye level make it softer');
    follow(W); return { full, limit, way, notes, use };
  }
  const brief = (s) => ({ floorCovered: `${Math.round(s.full * 100)}% (crowded above ${Math.round(s.limit * 100)}%)`, ...(s.way === null ? {} : { wayThrough: s.way >= 3 ? '3 ft or more' : `${r1(s.way)} ft at its narrowest` }), ...(s.notes.length ? { notes: s.notes.slice(0, 6).map((n) => n.t) } : {}) });
  /** what a change did to a room's design, in one line for the AI; '' when there is nothing to say */
  function compare(a, b) {
    const old = new Map(a.notes.map((n) => [n.k, n])), fresh = b.notes.filter((n) => !old.has(n.k) || (n.k === 'full' && b.full > a.full + 0.005) || (n.k === 'way' && b.way < a.way - 0.2)), d = Math.round(b.full * 100) - Math.round(a.full * 100);
    return [d ? `floor covered ${Math.round(a.full * 100)}% -> ${Math.round(b.full * 100)}% (crowded above ${Math.round(b.limit * 100)}%)` : '', ...fresh.slice(0, 4).map((n) => n.t)].filter(Boolean).join('; ');
  }
  /** may a piece the user did not ask for stay? Not when it fills the room up or narrows the way */
  const airy = (a, b) => !b.notes.some((n) => /^(table|coffee|talk|rug)/.test(n.k) && !a.notes.some((o) => o.t === n.t)) && !(b.full > b.limit && b.full > a.full + 0.002) && !(b.way !== null && b.way < 2.4 && b.way < (a.way ?? 9) - 0.1);
  return { study, brief, compare, airy };
}
