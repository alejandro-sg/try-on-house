/* Finds good spots for furniture, the way a person would: backs to walls, coffee table in front of the sofa, chairs around the table.
 * Works on a checked copy (W) and judges every spot with the same warnings the AI gets. Units are model feet; "turn" 0 faces -y.
 *   spot(W, piece, {spot, of, side, room, near})  best placement, or throws with the reason
 *   furnish(W, {room, style, variant})            restyles what is there and adds what the room lacks */
import { inPoly } from './house.js';
import { STYLES, USE, inStyle, roleOf, baseItem } from './styles.js';

const RAD = Math.PI / 180, fail = (m) => { throw new Error(m); }, norm = (a) => ((a % 360) + 360) % 360;
export const SPOTS = ['auto', 'wall', 'corner', 'center', 'beside', 'front', 'facing', 'around', 'under', 'above', 'on'];
const KEEP = {}; // floor that must stay free, by room
const BACKED = new Set(['sofa', 'bed', 'dresser', 'media', 'console', 'bookcase', 'desk', 'night', 'bench', 'gear', 'mirrorfloor', 'buffet', 'barcart', 'wardrobe', 'cabinet']);
const COMPANY = { sofa: ['coffee', 'ottoman', 'side', 'floorlamp', 'plant'], chair: ['ottoman', 'side', 'coffee', 'desk', 'dining'], desk: ['deskchair', 'dchair', 'chair', 'stool'], bed: ['night', 'bench', 'floorlamp', 'plant'], dining: ['dchair'] }; // what belongs right next to a piece and is not in its way
const ROOM_IN_FRONT = { sofa: 3, bed: 2.5, dresser: 2.6, buffet: 2.4, wardrobe: 2.6, cabinet: 2.3, barcart: 1.5, media: 2.5, console: 2.6, bookcase: 2.3, desk: 3, chair: 1.2 };

export function createArranger({ roomsAt, M, engine, items, catalog, defOf, centreOf, originFor, warnings, placeAt, putItem, newId, carry, roomId, viewerPlace, polyOverlap, reaches, toSize, settler, outerWalls }) {
  const FT = 0.3048;
  const dims = (def, s = 1) => [(def.hi[0] - def.lo[0]) * s, (def.hi[1] - def.lo[1]) * s, (def.hi[2] - def.lo[2]) * s];
  const front = (t) => [Math.sin(t * RAD), -Math.cos(t * RAD)], right = (t) => [Math.cos(t * RAD), Math.sin(t * RAD)];
  const zOf = (room, x) => (room ? room.floorZ ?? (room.level === 2 ? M.f2z : 0) : engine.gradeAt(x));
  const box = (poly) => [Math.min(...poly.map((p) => p[0])), Math.min(...poly.map((p) => p[1])), Math.max(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[1]))];
  const segs = (room) => M.walls.filter((w) => w.room === room.slug && w.level === room.level && w.normal).map((w) => { const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1; return { ...w, len, u: [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len] }; }).filter((w) => w.len > 1);
  const loose = (W) => (items.built.size ? [...W.items].filter(([id, p]) => !items.built.still(id, p)) : [...W.items]); // a built-in piece in its place belongs to the house
  const inRoom = (W, room) => loose(W).map(([id, p]) => ({ id, p, def: defOf(p.item) })).filter((o) => o.def && (room ? o.p.level === room.level && items.roomOf(o.p, o.def).def === room : !o.p.level)).map((o) => ({ ...o, role: roleOf(o.p.item, o.def) }));
  const roomOfThing = (o) => (o.p.level ? items.roomOf(o.p, o.def).def : null);

  function pose(piece, room, x, y, turn) {
    const s = piece.s || 1, [ox, oy] = originFor(x, y, turn, s, piece.def);
    return { item: piece.item, level: room ? room.level : 0, at: [Math.round(ox * 100) / 100, Math.round(oy * 100) / 100, zOf(room, x)], rz: Math.round(norm(turn) * 10) / 10, s, tint: piece.tint || {} }; // rounded as it will be stored, so a spot judged free is still free then
  }
  /** cost of a pose, or Infinity when it does not fit */
  function cost(W, piece, room, x, y, turn) {
    const p = pose(piece, room, x, y, turn), poly = room ? room.poly : M.yard; if (!room && M.footprint.feet.some((f) => inPoly(x, y, f)) && !inPoly(x, y, M.patio.poly) && !inPoly(x, y, M.porch.poly)) return Infinity;
    const cs = items.corners(p, piece.def, -0.12);
    const inside = (c) => (room ? reaches(room, [x, y], c) : inPoly(c[0], c[1], poly));
    if (!inPoly(x, y, poly) || !cs.every(inside) || (room && (room.holes || []).some((h) => polyOverlap(cs, h)))) return Infinity;
    if (room && [[x, y], ...cs].some((c) => engine.floorAt(c[0] * FT, -c[1] * FT, p.at[2] * FT + 0.33) / FT < p.at[2] - 0.4)) return Infinity; // over the stairs
    if (piece.def.flat) return 0;
    if (room && cs.some((c) => (KEEP[room.slug] || []).some((k) => c[0] > k[0] && c[0] < k[2] && c[1] > k[1] && c[1] < k[3]))) return Infinity;
    if (warnings(W, piece.id || '?', p, piece.def, null).length) return Infinity;
    let c = 0;
    const you = viewerPlace(); if (room && you.mode === 'walk' && you.level === p.level && Math.hypot(you.at[0] - x, you.at[1] - y) < 2.8) c += 6; // not in the viewer's face
    if (piece.role === 'dining' && room) { // the chairs need floor all around, or one of them ends up in the wall
      const [w, d] = dims(piece.def, p.s), r = right(turn), f = front(turn);
      for (const [a, b] of [[w / 2 + 2.1, 0], [-w / 2 - 2.1, 0], [0, d / 2 + 2.1], [0, -d / 2 - 2.1]]) { const pt = [x + r[0] * a + f[0] * b, y + r[1] * a + f[1] * b]; if (!inside(pt) || engine.floorAt(pt[0] * FT, -pt[1] * FT, p.at[2] * FT + 0.33) / FT > p.at[2] + 0.5) c += 4; }
    }
    const need = ROOM_IN_FRONT[piece.role];
    if (need) { // room to sit down, open a drawer or walk past
      const f = front(turn), [w, d] = dims(piece.def, p.s), r = right(turn), q = (a, b) => [x + r[0] * a + f[0] * b, y + r[1] * a + f[1] * b], zone = [q(-w / 2 + 0.3, d / 2 + 0.05), q(w / 2 - 0.3, d / 2 + 0.05), q(w / 2 - 0.3, d / 2 + need), q(-w / 2 + 0.3, d / 2 + need)];
      if (!zone.every(inside)) c += 5;
      for (const [id, o] of loose(W)) { if (id === piece.id || id === piece.ignore) continue; const od = defOf(o.item); if (!od || od.attach !== 'floor' || od.flat || o.level !== p.level || Math.hypot(o.at[0] - x, o.at[1] - y) > 16) continue; if (polyOverlap(zone, items.corners(o, od, -0.05))) c += 3; }
    }
    return c;
  }
  function best(W, piece, room, list) { // list of {x, y, turn, extra}
    let top = null, tried = 0;
    const sorted = list.sort((a, b) => a.extra - b.extra);
    for (const q of sorted) {
      if (top && q.extra >= top.c) break; // nothing further down can win
      if (tried++ > 900) break;
      const c = cost(W, piece, room, q.x, q.y, q.turn) + q.extra;
      if (c < Infinity && (!top || c < top.c)) top = { c, ...q };
    }
    return top && { ...pose(piece, room, top.x, top.y, top.turn), cost: top.c };
  }
  const gap = (o) => (o.near ? (x, y) => Math.hypot(x - o.near[0], y - o.near[1]) * (o.pull ?? 0.25) : () => 0);

  function alongWalls(piece, room, o) {
    const [w, d, h] = dims(piece.def, piece.s), out = [], pull = gap(o), z0 = zOf(room, 0), hall = segs(room), longest = Math.max(...hall.map((q) => q.len));
    for (const q of hall) {
      if (o.wall && q.sid !== o.wall) continue;
      if (q.len < w + 0.2) continue;
      const turn = Math.atan2(q.normal[0], -q.normal[1]) / RAD, steps = [q.len / 2];
      for (let s = w / 2 + 0.12; s <= q.len - w / 2 - 0.1; s += 0.5) steps.push(s); steps.push(q.len - w / 2 - 0.12);
      const wins = (q.openings || []).map((id) => M.openings.find((k) => k.id === id)).filter((k) => k && k.kind === 'window').map((k) => { const t = [[k.rect[0], k.rect[1]], [k.rect[2], k.rect[3]]].map(([x, y]) => (x - q.a[0]) * q.u[0] + (y - q.a[1]) * q.u[1]); return { a: Math.min(...t), b: Math.max(...t), sill: k.sill - z0 }; });
      for (const s of steps) {
        const x = q.a[0] + q.u[0] * s + q.normal[0] * (d / 2 + 0.06), y = q.a[1] + q.u[1] * s + q.normal[1] * (d / 2 + 0.06), edge = Math.min(s - w / 2, q.len - s - w / 2);
        let e = o.corner || piece.role === 'plant' || piece.role === 'floorlamp' ? edge * 1.2 : Math.abs(s - q.len / 2) * 0.12 + (piece.role === 'bed' || piece.role === 'sofa' ? (longest - q.len) * 0.12 : 0);
        if (o.corner && edge > 1) continue;
        if (piece.role === 'bed' && edge < 2.1) e += (2.1 - edge) * 1.5; // a nightstand on each side
        for (const k of wins) if (s + w / 2 > k.a && s - w / 2 < k.b && h > k.sill + 0.2) e += piece.role === 'bed' ? 1.6 : piece.role === 'desk' ? 0 : h > k.sill + 1.2 ? 6 : 1.2;
        if (o.look) { const f = front(turn), dx = o.look[0] - x, dy = o.look[1] - y, L = Math.hypot(dx, dy) || 1; e += (1 - (f[0] * dx + f[1] * dy) / L) * 5 + Math.max(0, 6 - L) * 1.2; }
        out.push({ x, y, turn, extra: e + pull(x, y) });
        if (piece.role === 'chair' && edge < 1) { // a chair in a corner looks into the room, not along the wall
          const inward = s < q.len / 2 ? 1 : -1, f = front(turn + 35), dir = (f[0] * q.u[0] + f[1] * q.u[1]) * inward > 0 ? 35 : -35;
          for (const k of [0.6, 0.9]) out.push({ x: x + q.normal[0] * k + q.u[0] * inward * k, y: y + q.normal[1] * k + q.u[1] * inward * k, turn: turn + dir, extra: e + pull(x, y) - 1 + k });
        }
      }
    }
    return out;
  }
  function openFloor(W, piece, room, o) {
    const poly = room ? room.poly : M.yard, [x0, y0, x1, y1] = box(poly), [w, d] = dims(piece.def, piece.s), out = [], long = x1 - x0 >= y1 - y0, first = (w >= d) === long ? 0 : 90;
    const you = viewerPlace(), pb = box(M.patio.poly), mid = o.near || (room ? [(x0 + x1) / 2, (y0 + y1) / 2] : you.room === 'yard' && inPoly(you.at[0], you.at[1], M.yard) ? you.at : [(pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2]), step = room ? 0.5 : 1; // asked from indoors, yard pieces start at the patio
    for (let x = x0 + 0.5; x < x1; x += step) for (let y = y0 + 0.5; y < y1; y += step) {
      const far = Math.hypot(x - mid[0], y - mid[1]); if (!room && far > 26) continue;
      if (o.turn !== undefined) out.push({ x, y, turn: o.turn, extra: far * 0.4 }); else { out.push({ x, y, turn: first, extra: far * 0.4 }, { x, y, turn: first + 90, extra: far * 0.4 + 0.6 }); }
    }
    return out;
  }
  function relative(piece, X, how, o) {
    const [xw, xd] = dims(X.def, X.p.s), [w, d] = dims(piece.def, piece.s), t = X.p.rz, f = front(t), r = right(t), c = centreOf(X.p, X.def), out = [];
    const at = (a, b, turn, extra) => out.push({ x: c[0] + r[0] * a + f[0] * b, y: c[1] + r[1] * a + f[1] * b, turn, extra });
    if (how === 'beside') { // backs in line; "left" is as you face the piece
      const chair = piece.role === 'chair';
      for (const sd of o.side === 'left' ? [-1] : o.side === 'right' ? [1] : [1, -1]) for (const g of chair ? [1, 1.6, 2.4] : [0.15, 0.4, 0.8, 1.3]) for (const b of piece.role === 'night' ? [-(xd - d) / 2] : [-(xd - d) / 2, 0, (xd - d) / 2, xd / 2 + 1]) at(sd * (xw / 2 + g + w / 2), b, chair ? t - sd * -25 : t, g + Math.abs(b + (xd - d) / 2) * (chair ? 0.1 : 0.5));
    } else if (how === 'front') {
      const base = piece.role === 'deskchair' || piece.role === 'dchair' || piece.role === 'stool' ? 0.12 : piece.role === 'ottoman' ? 0.5 : 1.3, turned = base === 0.12 ? t + 180 : t;
      for (const g of [base, base + 0.3, base + 0.7, base + 1.2, Math.max(0.7, base - 0.4)]) for (const a of [0, 0.5, -0.5, 1, -1, 2, -2, 3, -3]) at(a, xd / 2 + g + d / 2, turned, Math.abs(g - base) + Math.abs(a) * 0.5);
    } else if (how === 'facing') {
      for (let g = 3; g < 12; g += 0.5) for (const a of [0, 1.5, -1.5, 3, -3, 4.5, -4.5]) { const toe = Math.atan2(a, g) / RAD; at(a, xd / 2 + g + d / 2, t + 180 + (piece.role === 'chair' ? toe * 0.8 : 0), Math.abs(g - (piece.role === 'chair' ? 4.5 : 7)) * 0.5 + (piece.role === 'chair' ? Math.abs(Math.abs(a) - 3) * 0.3 : Math.abs(a) * 0.5)); }
    } else if (how === 'under') {
      const b = X.role === 'bed' ? 1.4 : X.role === 'sofa' || X.role === 'chair' ? xd / 2 + d / 2 - 1.2 : 0, turn = (w >= d) === (X.role === 'bed' ? true : xw >= xd - 0.5) ? t : t + 90;
      for (const db of [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2]) for (const a of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2]) at(a, b + db, turn, Math.abs(db) + Math.abs(a));
    }
    return out;
  }
  /** seats around a table, facing it: [{x, y, turn}] */
  function seats(X, def, n) {
    const [tw, td] = dims(X.def, X.p.s), [cw, cd] = dims(def), t = X.p.rz, c = centreOf(X.p, X.def), r = right(t), f = front(t), out = [], g = 0.1;
    const at = (a, b, turn) => out.push({ x: c[0] + r[0] * a + f[0] * b, y: c[1] + r[1] * a + f[1] * b, turn: norm(turn) });
    if (Math.abs(tw - td) < 0.7) { const R = tw / 2 + g + cd / 2; for (let i = 0; i < n; i++) { const k = i / n * 2 * Math.PI + (n > 4 ? Math.PI / n : 0); at(Math.sin(k) * R, Math.cos(k) * R, t + 180 + k / RAD); } return out; }
    const long = tw >= td, L = long ? tw : td, S = long ? td : tw, ends = n > 4 || n % 2 ? Math.min(2, n - 2 * Math.min(Math.floor((L - 0.6) / (cw + 0.2)), Math.floor((n - 1) / 2))) : 0, side = [Math.ceil((n - ends) / 2), Math.floor((n - ends) / 2)];
    for (const k of [0, 1]) for (let i = 0; i < side[k]; i++) { const a = (i - (side[k] - 1) / 2) * Math.min((L - 0.4) / side[k], cw + 0.7), b = (S / 2 + g + cd / 2) * (k ? -1 : 1); if (long) at(a, b, t + (k ? 0 : 180)); else at(b, a, t + (k ? 90 : 270)); }
    for (let i = 0; i < ends; i++) { const a = (L / 2 + g + cd / 2) * (i ? -1 : 1); if (long) at(a, 0, t + (i ? 90 : 270)); else at(0, a, t + (i ? 0 : 180)); }
    return out;
  }
  function onWall(W, piece, room, o) {
    const [w, , h] = dims(piece.def, piece.s), z0 = zOf(room, 0), out = [], things = inRoom(W, room), base = { item: piece.item, level: room.level, at: [0, 0, 0], rz: 0, s: piece.s || 1, tint: piece.tint || {} };
    for (const q of segs(room)) {
      if (o.wall && q.sid !== o.wall) continue; if (q.len < w + 0.2) continue;
      for (let s = w / 2 + 0.15; s <= q.len - w / 2 - 0.1; s += 0.5) {
        const x = q.a[0] + q.u[0] * s, y = q.a[1] + q.u[1] * s; let e = Math.abs(s - q.len / 2) * 0.12, height = o.height ?? piece.def.wall_z ?? 4.8, below = 0, clash = false;
        for (const t of things) {
          if (t.id === piece.id) continue;
          if (t.def.attach === 'wall') { const d = Math.hypot(t.p.at[0] - x, t.p.at[1] - y), tw = dims(t.def, t.p.s)[0]; if (d < (tw + w) / 2 + 0.3) clash = true; continue; }
          if (t.def.attach !== 'floor' || t.def.flat) continue;
          const cs = items.corners(t.p, t.def, 0), near = Math.min(...cs.map((c) => (c[0] - q.a[0]) * q.normal[0] + (c[1] - q.a[1]) * q.normal[1])), al = cs.map((c) => (c[0] - q.a[0]) * q.u[0] + (c[1] - q.a[1]) * q.u[1]);
          if (near < 0.9 && Math.max(...al) > s - w / 2 && Math.min(...al) < s + w / 2) { below = Math.max(below, t.p.at[2] + t.def.hi[2] * (t.p.s || 1) - z0); if (!o.of) e += Math.abs((Math.max(...al) + Math.min(...al)) / 2 - s) * 0.5 - 2.5; }
        }
        if (clash) continue;
        if (o.of) { const c = centreOf(o.of.p, o.of.def), dn = (c[0] - q.a[0]) * q.normal[0] + (c[1] - q.a[1]) * q.normal[1], al = (c[0] - q.a[0]) * q.u[0] + (c[1] - q.a[1]) * q.u[1]; e = Math.abs(al - s) * 2 + Math.abs(dn) * 2; }
        height = Math.max(height, below ? below + 0.45 + h / 2 : 0); if (z0 + height + h / 2 > q.z[1] - 0.2) continue;
        out.push({ q, x, y, height, e: e + gap(o)(x, y) });
      }
    }
    out.sort((a, b) => a.e - b.e);
    for (const c of out.slice(0, 80)) { try { const p = placeAt(W, { wall: c.q.sid, x: c.x, y: c.y, height: c.height }, piece.def, base, piece.id || null, null); if (!warnings(W, piece.id || '?', p, piece.def, null).length) return p; } catch (e) { /* a window or an arch: next */ } }
    fail(`No clear stretch of wall for the ${piece.def.label.toLowerCase()} in the ${room.label.toLowerCase()}.`);
  }
  /** on the outside of the house: at the wall nearest the point given, or beside a door near the viewer; never on a door or window */
  function outside(W, piece, o) {
    const [w] = dims(piece.def, piece.s), base = { item: piece.item, level: 0, at: [0, 0, 0], rz: 0, s: piece.s || 1, tint: piece.tint || {} }, you = viewerPlace(), out = [], near = o.at || (o.of && o.of.p.at);
    const others = [...W.items].filter(([id, p]) => id !== piece.id && !p.level && (defOf(p.item) || {}).attach === 'wall').map(([, p]) => p.at), to = { room: 'yard', height: o.height, level: o.level }, upper = +o.level === 2 || o.height > 9.5;
    for (const q of outerWalls) {
      if (q.level !== (upper ? 2 : 1)) continue; const len = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]), u = [(q.b[0] - q.a[0]) / len, (q.b[1] - q.a[1]) / len];
      const spans = (win) => q.openings.map((id) => M.openings.find((k) => k.id === id)).filter((k) => (k.kind === 'window') === win).map((k) => [[k.rect[0], k.rect[1]], [k.rect[2], k.rect[3]]].map(([x, y]) => (x - q.a[0]) * u[0] + (y - q.a[1]) * u[1]).sort((a, b) => a - b)), doors = spans(false), windows = spans(true);
      for (let s = w / 2 + 0.2; s <= len - w / 2 - 0.2; s += 0.25) {
        const x = q.a[0] + u[0] * s, y = q.a[1] + u[1] * s, by = Math.min(20, ...doors.map(([a, b]) => Math.max(a - s, s - b))), far = near ? Math.hypot(x - near[0], y - near[1]) : Math.abs(by - w / 2 - 0.6) * 2 + Math.hypot(x - you.at[0], y - you.at[1]) * 0.1;
        if (o.at && far > 4) continue; if (!o.at && (s < w / 2 + 0.3 || s > len - w / 2 - 0.3 || windows.some(([a, b]) => s > a - w / 2 - 0.45 && s < b + w / 2 + 0.45))) continue; if (others.some((p) => Math.hypot(p[0] - x, p[1] - y) < w + 0.6)) continue;
        out.push({ x, y, e: far });
      }
    }
    if (o.at && !others.some((p) => Math.hypot(p[0] - o.at[0], p[1] - o.at[1]) < w + 0.6)) out.push({ x: o.at[0], y: o.at[1], e: -1 });
    out.sort((a, b) => a.e - b.e); let why = null;
    for (const c of out.slice(0, 120)) { try { const p = placeAt(W, { ...to, x: c.x, y: c.y }, piece.def, base, piece.id || null, null); if (!warnings(W, piece.id || '?', p, piece.def, null).length) return p; } catch (e) { why = why || e; } }
    throw why || new Error(`No clear stretch of outside wall for the ${piece.def.label.toLowerCase()}${o.at ? ' at that point; something built in or another light is in the way' : ''}.`);
  }
  /** where a person needs floor and has too little: in front of a sofa, dresser or desk, beside a bed. '' when fine */
  function crowd(W, o) {
    const role = roleOf(o.p.item, o.def), need = role === 'chair' ? 0 : ROOM_IN_FRONT[role], room = o.p.level && o.def.attach === 'floor' ? roomOfThing(o) : null; if (!need || !room) return '';
    const [w, d] = dims(o.def, o.p.s), c = centreOf(o.p, o.def), f = front(o.p.rz), r = right(o.p.rz), pals = COMPANY[role] || [], z = zOf(room, 0);
    const others = loose(W).filter(([id, q]) => id !== o.id && q.level === o.p.level && Math.hypot(q.at[0] - c[0], q.at[1] - c[1]) < 16).map(([id, q]) => thing(id, q)).filter((q) => q.def && q.def.attach === 'floor' && !q.def.flat && q.role !== 'rug' && q.role !== 'runner' && dims(q.def, q.p.s)[2] >= 0.25 && !pals.includes(q.role)).map((q) => items.corners(q.p, q.def, -0.05)); // a rug is floor, not furniture
    const clear = (dir, across, half, from) => { // feet of free floor outward from an edge, up to 4
      for (let g = 0.25; g <= 4; g += 0.25) {
        const q = (a, b) => [c[0] + across[0] * a + dir[0] * b, c[1] + across[1] * a + dir[1] * b], h = Math.max(0.2, half - 0.3), zone = [q(-h, from + g - 0.25), q(h, from + g - 0.25), q(h, from + g), q(-h, from + g)];
        if (!zone.every((pt) => reaches(room, c, pt)) || others.some((k) => polyOverlap(zone, k)) || zone.some((pt) => engine.floorAt(pt[0] * FT, -pt[1] * FT, z * FT + 0.33) / FT > z + 0.5)) return g - 0.25;
      }
      return 4;
    };
    if (role === 'bed') { const side = Math.max(clear(r, f, d / 2, w / 2), clear([-r[0], -r[1]], f, d / 2, w / 2)); if (side < 1.75) return `has no side with 2 ft of floor to get in (${Math.round(side * 10) / 10} ft at best)`; }
    const a = clear(f, r, w / 2, d / 2);
    return a < need * 0.7 ? `has only ${Math.round(a * 10) / 10} ft of free floor in front; ${need} ft is comfortable` : '';
  }
  const thing = (id, p) => { const def = defOf(p.item); return { id, p, def, role: def ? roleOf(p.item, def) : '' }; };
  const firstOf = (list, ...roles) => { for (const r of roles) { const o = list.find((q) => q.role === r); if (o) return o; } return null; };

  /** what a person would try first for this kind of piece, in order */
  function habits(W, piece, room) {
    const here = inRoom(W, room).filter((o) => o.id !== piece.id), sofa = firstOf(here, 'sofa'), bed = firstOf(here, 'bed'), tv = firstOf(here, 'tv'), table = firstOf(here, 'dining'), desk = firstOf(here, 'desk'), big = sofa || bed || table;
    const R = piece.role, on = (spot, of, x) => (of ? [{ spot, of, ...x }] : []);
    if (!room) return [{ spot: 'center' }];
    if (R === 'coffee' || R === 'ottoman') return [...on('front', R === 'ottoman' ? firstOf(here, 'chair') || sofa : sofa), { spot: 'center' }, { spot: 'wall' }];
    if (R === 'side') return [...on('beside', sofa), ...on('beside', firstOf(here, 'chair')), { spot: 'corner' }, { spot: 'wall' }];
    if (R === 'night') { const n = here.filter((o) => o.role === 'night').length; return [...(n < 2 ? on('beside', bed) : []), ...(bed ? [] : [{ spot: 'wall' }])]; }
    if (R === 'chair') return [...on('facing', sofa), ...on('beside', sofa), { spot: 'corner' }, { spot: 'wall' }, { spot: 'center' }];
    if (R === 'dchair') return [...on('around', table), ...on('front', desk), { spot: 'wall' }];
    if (R === 'deskchair') return [...on('front', desk), { spot: 'center' }];
    if (R === 'dining') return [{ spot: 'center' }];
    if (R === 'rug') return [...on('under', big), { spot: 'center' }];
    if (R === 'runner') return [{ spot: 'center' }];
    if (R === 'floorlamp') return [...on('beside', sofa), { spot: 'corner', near: big && centreOf(big.p, big.def) }, { spot: 'wall' }];
    if (R === 'plant') return [{ spot: 'corner' }, { spot: 'wall' }, { spot: 'center' }];
    if (R === 'sofa') return [...on('facing', tv), ...(tv ? [{ spot: 'wall', look: [tv.p.at[0], tv.p.at[1]] }] : []), { spot: 'wall' }, { spot: 'center' }];
    if (R === 'media') return [...(tv ? [{ spot: 'wall', near: [tv.p.at[0], tv.p.at[1]], pull: 2 }] : []), ...on('wall', sofa, { look: sofa && centreOf(sofa.p, sofa.def) }), { spot: 'wall' }];
    if (R === 'dresser' && bed) return [{ spot: 'wall', look: centreOf(bed.p, bed.def) }, { spot: 'wall' }];
    if (R === 'tablelamp' || R === 'decor') { const carriers = here.filter((o) => o.def.surface && !here.some((q) => q.def.attach === 'surface' && q.role === R && inPoly(q.p.at[0], q.p.at[1], items.corners(o.p, o.def, 0)))); const order = R === 'tablelamp' ? ['night', 'side', 'console', 'desk', 'media', 'buffet', 'dresser'] : ['coffee', 'media', 'buffet', 'console', 'dining', 'dresser', 'bookcase']; return carriers.sort((a, b) => (order.indexOf(a.role) + 99) % 99 - (order.indexOf(b.role) + 99) % 99).map((of) => ({ spot: 'on', of })); }
    if (['art', 'mirror', 'clock', 'wallshelf', 'wallpanel', 'sconce', 'tv'].includes(R)) { const back = R === 'art' ? sofa || bed : R === 'mirror' ? firstOf(here, 'console', 'buffet', 'dresser') : null; return [...on('above', back), { spot: 'wall' }]; }
    if (piece.def.attach === 'ceiling') return [...on('above', table), { spot: 'center' }];
    if (piece.def.attach === 'surface') return [{ spot: 'wall' }];
    if (BACKED.has(R)) return [{ spot: 'wall' }];
    return [{ spot: 'wall' }, { spot: 'center' }];
  }
  function one(W, piece, room, o) {
    const def = piece.def, X = o.of;
    if (X && roomOfThing(X) !== undefined) room = roomOfThing(X);
    if (o.top) return settler.seek(W, piece, { ...o.top, turn: o.turn }); // a counter or another built-in top, by id or in plain words
    if (o.spot === 'on' || (def.attach === 'surface' && X)) {
      if (!X) fail('Say what it goes on with "of": a table, shelf, desk or cabinet, or a built-in top from "tops" in look.');
      if (def.attach !== 'surface' && (def.attach !== 'floor' || piece.id === X.id || dims(def, piece.s)[0] > dims(X.def, X.p.s)[0])) fail(`${def.label} does not go on top of the ${X.def.label.toLowerCase()}. Use "spot":"beside", "front" or "above".`);
      const [w] = dims(X.def, X.p.s), shift = Math.min(w, 3) * 0.28 * (o.side === 'left' ? -1 : o.side === 'right' ? 1 : piece.role === 'tablelamp' && w > 2.5 ? -1.2 : 0);
      return settler.seek(W, piece, { on: X.id, shift, turn: o.turn }); // near that point, clear of what stands there
    }
    if (def.attach === 'surface') { // no table named: a free counter of this room will do
      if (room) try { return settler.seek(W, piece, { on: 'counter', room, turn: o.turn }); } catch (e) { /* none here */ }
      fail(`${def.label} needs something to stand on: use "spot":"on" with "of".`);
    }
    if (def.attach === 'ceiling') { const c = X ? centreOf(X.p, X.def) : o.near || (room ? [(box(room.poly)[0] + box(room.poly)[2]) / 2, (box(room.poly)[1] + box(room.poly)[3]) / 2] : fail('Ceiling things need a room.')); return placeAt(W, { x: c[0], y: c[1], ...(room ? { room: roomId(room) } : {}) }, def, { item: piece.item, level: room ? room.level : 0, at: [c[0], c[1], 0], rz: 0, s: piece.s || 1, tint: piece.tint || {} }, piece.id || null, null); }
    if (def.attach === 'wall') { if (!room && def.where === 'in') fail(`${def.label} hangs on a wall: give a room.`); if (!room) return outside(W, piece, { ...o, of: X }); return onWall(W, piece, room, { ...o, of: o.spot === 'above' ? X : null }); }
    if (['beside', 'front', 'facing', 'under'].includes(o.spot) && !X) fail(`"spot":"${o.spot}" needs "of": the id of the thing it goes ${o.spot === 'beside' ? 'beside' : o.spot === 'under' ? 'under' : 'in front of'}.`);
    if (!room && (o.spot === 'wall' || o.spot === 'corner')) o = { ...o, spot: 'center' };
    let list, got = null;
    if (o.spot === 'around') { const others = inRoom(W, room).filter((q) => q.role === piece.role && q.id !== piece.id); list = [4, 6, 8, 2].flatMap((n, i) => seats(X, def, n).map((q) => ({ ...q, extra: i }))).filter((q) => !others.some((k) => { const c = centreOf(k.p, k.def); return Math.hypot(c[0] - q.x, c[1] - q.y) < 1.2; })); }
    else if (o.spot === 'wall' || o.spot === 'corner') list = alongWalls(piece, room, { ...o, corner: o.spot === 'corner' });
    else if (o.spot === 'center') list = openFloor(W, piece, room, o);
    else list = relative(piece, X, o.spot, o);
    got = best(W, X ? { ...piece, ignore: X.id } : piece, room, list);
    if (!got && piece.role === 'rug') for (const s of [0.85, 0.7, 0.6]) { const q = { ...piece, s }; got = best(W, q, room, o.spot === 'under' ? relative(q, X, 'under', o) : openFloor(W, q, room, o)); if (got) break; } // rugs come in sizes
    if (!got) fail(`There is no free spot ${{ wall: 'against a wall', corner: 'in a corner', center: 'in the open floor', beside: 'beside', front: 'in front of', facing: 'facing', around: 'around', under: 'under' }[o.spot]}${X ? ` the ${X.def.label.toLowerCase()}` : ''} for the ${def.label.toLowerCase()} (${dims(def, piece.s).slice(0, 2).map((v) => Math.round(v * 10) / 10).join(' x ')} ft)${room ? ` in the ${room.label.toLowerCase()}` : ''}. Try a smaller piece, another spot, or move something first.`);
    return got;
  }
  /** best placement for a piece {item, def, id?, s?, tint?} */
  function spot(W, piece, o = {}) {
    piece = { ...piece, role: piece.role || roleOf(piece.item, piece.def) };
    const room = o.room === undefined ? viewerPlace().def : o.room;
    if (o.spot && o.spot !== 'auto') return one(W, piece, room, o);
    let last = null;
    const tries = o.of ? (piece.role === 'rug' ? ['under'] : piece.def.attach === 'wall' ? ['above'] : piece.def.attach === 'surface' ? ['on'] : piece.def.attach === 'ceiling' ? ['above'] : piece.role === 'dchair' && o.of.role === 'dining' ? ['around'] : ['coffee', 'deskchair', 'ottoman'].includes(piece.role) ? ['front', 'beside'] : ['beside', 'front', 'facing']).map((s) => ({ spot: s, of: o.of })) : habits(W, piece, room);
    for (const h of tries) { try { return one(W, piece, room, { ...o, ...h }); } catch (e) { last = last || e; } }
    throw last || new Error(`No good spot for the ${piece.def.label.toLowerCase()}.`);
  }

  /* ---------- a whole room in one style ---------- */
  const NARROWER = { sofa: [5.8, 4.9], media: [4.6, 3.6], console: [4.2, 3.2], dresser: [4, 3.2], buffet: [4, 3.2] }; // feet wide, tried when the full size has no place
  const EXTRA = new Set(['chair', 'side', 'floorlamp', 'plant', 'buffet', 'media', 'console', 'dresser']); // left out of a room that would get crowded
  const PLANS = {
    living: ['sofa', 'rug', 'coffee', 'chair', 'side', 'floorlamp', 'media', 'art', 'plant'], bedroom: ['bed', 'night', 'night', 'tablelamp', 'tablelamp', 'rug', 'dresser', 'art', 'chair', 'plant'], dining: ['dining', 'dchair', 'buffet', 'art', 'plant'],
    office: ['desk', 'deskchair', 'rug', 'wallshelf', 'chair', 'floorlamp', 'art', 'plant'], music: ['chair', 'floorlamp', 'clock', 'plant'], entry: ['chandelier', 'console', 'mirror', 'plant'], kitchen: ['clock'], other: ['art', 'plant'],
  };
  function furnish(W, { room, style, variant = 0, keep = new Set() }) {
    const S = STYLES[style] || fail(`Unknown style "${style}". Styles: ${Object.keys(STYLES).join(', ')}.`);
    if (!room) fail('Styles work on rooms. Go into a room first.');
    const use = USE[room.slug] || 'other', done = { swapped: 0, added: 0, skipped: [], spared: [] }, lines = [];
    const pick = (role, n = variant) => { const l = (S.sets[role] || []).filter((id) => catalog[id]); return l.length ? l[n % l.length] : null; };
    const put = (id, item, p, verb) => { delete p.cost; const old = W.items.get(id), oldDef = old && defOf(old.item); lines.push(putItem(W, id, p, defOf(item), verb)); if (old) carry(W, id, old, oldDef); done[old ? 'swapped' : 'added']++; };
    for (const [k, role] of PLANS[use].entries()) {
      const near = (o) => { const t = role === 'dchair' && inRoom(W, room).find((q) => q.role === 'dining'); return t ? Math.hypot(...[0, 1].map((i) => centreOf(o.p, o.def)[i] - centreOf(t.p, t.def)[i])) < 5.5 : false; };
      const nth = PLANS[use].slice(0, k).filter((r) => r === role).length, here = inRoom(W, room), desk = role === 'deskchair' && here.find((o) => o.role === 'desk'), all = here.filter((o) => o.role === role || (desk && o.role === 'dchair' && Math.hypot(o.p.at[0] - desk.p.at[0], o.p.at[1] - desk.p.at[1]) < 4.5)), cur = all[nth], item = pick(role); // a dining chair pulled up to the desk is the desk chair
      if (role === 'dchair') for (const [id, p] of loose(W)) { const o = thing(id, p); if (o.def && o.role === 'dchair' && p.level === room.level && !all.some((q) => q.id === id) && near(o)) all.push(o); } // a chair pulled out into the next room still belongs to the table
      if (!item || (cur && keep.has(cur.id)) || (role === 'dchair' && all.some((o) => keep.has(o.id)))) continue; // what the user wants kept stays as it is
      if (role === 'media' && here.some((o) => o.role === 'gear' && /media_stand/.test(o.p.item))) continue; // their record player already stands there
      if (role === 'coffee' && !here.some((o) => o.role === 'sofa')) continue;
      const def = defOf(item);
      if (role === 'dchair') { // the whole set at once
        const table = here.find((o) => o.role === 'dining'); if (!table) continue;
        const n = Math.max(all.length, 4), at = seats(table, def, n);
        for (const o of all) { W.items.delete(o.id); W.touched.add('item:' + o.id); }
        at.forEach((q, i) => { if (all[i] || cost(W, { item, def, role }, room, q.x, q.y, q.turn) < Infinity) put(all[i] ? all[i].id : newId(W, item), item, pose({ item, def }, room, q.x, q.y, q.turn), all[i] ? 'swapped' : 'added'); });
        done.swapped += Math.min(all.length, n); done.added -= Math.min(all.length, n);
        continue;
      }
      if (cur && inStyle(cur.p.item, style) && (variant === 0 || baseItem(cur.p.item) === item)) continue;
      if (!cur && all.length === 0 && role === 'plant' && here.some((o) => o.role === 'plant')) continue;
      let piece = { item, def, role, id: cur && cur.id };
      if (role === 'dining' && cur) { const was = Math.max(...dims(cur.def, cur.p.s || 1).slice(0, 2)), k = was / Math.max(...dims(def).slice(0, 2)); if (k < 0.92) try { const [w, d] = dims(def), t = toSize(item, 1, { width: w * k, depth: d * k }); piece = { ...piece, ...t, def: defOf(t.item) }; } catch (e) { /* its own size then */ } } // no bigger than the table that stood there: the chairs need the floor around it
      const aside = here.filter((o) => !keep.has(o.id) && (role === 'dining' && o.role === 'dchair') || (role === 'sofa' && ['coffee', 'side', 'ottoman'].includes(o.role)));
      for (const o of aside) W.items.delete(o.id); // chairs and small tables make way, and are set again around the new piece
      try {
        let p = null;
        if (cur && ['sofa', 'dining', 'chandelier', 'bed', 'dresser', 'desk'].includes(role)) { // same place when it fits there
          if (def.attach === 'ceiling') p = { ...cur.p, item, tint: {}, s: 1 };
          else { const c = centreOf(cur.p, cur.def); if (cost(W, piece, room, c[0], c[1], cur.p.rz) < Infinity) p = pose(piece, room, c[0], c[1], cur.p.rz); }
        }
        if (!p) try { p = spot(W, piece, { room }); } catch (e) {
          for (const width of NARROWER[role] || []) { const t = toSize(item, 1, { width }); try { p = spot(W, { ...piece, ...t, def: defOf(t.item) }, { room }); break; } catch (_) { /* narrower still */ } }
          if (!p) throw e;
        }
        if (!cur && EXTRA.has(role)) { // an extra piece only where the room stays open around it
          const try1 = { ...W, items: Object.assign(new Map(W.items), { out: W.items.out }) }, was = api.judge.study(W, room); try1.items.set('?', p); if (warnings(try1, '?', p, def, null).some((m) => /free floor in front/.test(m)) || !api.judge.airy(was, api.judge.study(try1, room))) { done.spared.push(def.label); continue; }
        }
        if (!cur && role === 'rug') { // the first rug of the style that is big enough here
          const small = (q) => { const t = { ...W, items: Object.assign(new Map(W.items), { out: W.items.out }) }; t.items.set('?', q); return api.judge.study(t, room).notes.some((n) => n.k === 'rug:?'); };
          if (small(p)) for (const id of S.sets.rug.filter((q) => catalog[q] && q !== item)) try { const q = spot(W, { item: id, def: defOf(id), role }, { room }); if (!small(q)) { p = q; break; } } catch (e) { /* too big for the room */ }
        }
        if (!cur && role === 'art') { // big enough for what it hangs over, and never up by the ceiling
          const notes = (q) => { const t = { ...W, items: Object.assign(new Map(W.items), { out: W.items.out }) }; t.items.set('?', q); return api.judge.study(t, room).notes.filter((n) => n.k.startsWith('art')); };
          let n = notes(p); if (n.some((q) => q.k.startsWith('art:'))) for (const s of [1.7, 1.4]) try { const q = spot(W, { ...piece, s }, { room }), m = notes(q); if (!m.length) { p = q; n = m; break; } } catch (e) { /* no room for it that big */ }
          if (n.some((q) => q.k === 'arth:?')) throw new Error('only high up');
        }
        put(cur ? cur.id : newId(W, item), p.item, p, cur ? 'swapped' : 'added');
      } catch (e) { done.skipped.push(def.label); } // what is there stays
      for (const o of aside) W.items.set(o.id, o.p);
    }
    // a small table that stayed (already in style) while the sofa beside it changed must not end up inside the new one
    for (const o of inRoom(W, room)) {
      if (!['coffee', 'side', 'ottoman'].includes(o.role) || keep.has(o.id) || !warnings(W, o.id, o.p, o.def, null).some((m) => m.startsWith('overlaps'))) continue;
      try { const p = spot(W, { item: o.p.item, def: o.def, id: o.id, s: o.p.s || 1, tint: o.p.tint || {}, role: o.role }, { room }); delete p.cost; lines.push(putItem(W, o.id, p, o.def, 'moved')); carry(W, o.id, o.p, o.def); } catch (e) { /* stays */ }
    }
    return { ...done, lines };
  }
  const api = { judge: null, spot, furnish, thing, crowd, narrower: (item, def) => (NARROWER[roleOf(item, def)] || []).filter((w) => w < dims(def)[0] - 0.3) };
  return api;
}
