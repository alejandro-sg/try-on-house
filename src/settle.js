/* Puts things on tops: counters, islands, shelves, tables. Finds a free spot, lines several up, and says in plain words where a piece ended up.
 *   seek(W, piece, wish)      best placement for {on, near, side, x, y, room}, or throws with what is free
 *   settle(W, piece, top, o)  the same on one given top
 *   placeWords(W, id)         "on the counter beside the fridge, right of the fridge, 1.2 ft from it, under the window"
 *   heal(design)              older designs: drawn-in counter heights out, lost pieces back into the house */
import * as THREE from 'three';
import { FT } from './lit.js';
import { inPoly } from './house.js';
import { createTops, topOf, pieceSpec } from './tops.js';
import { createRecess } from './recess.js';

const RAD = Math.PI / 180, r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, fail = (m) => { throw new Error(m); };
const THINGS = [['fridge', /fridge|refrigerator|freezer/], ['cooktop', /cook ?top|stove|hob\b|burner/], ['sink', /\bsink|basin|faucet|\btap\b/], ['oven', /oven|microwave/], ['dishwasher', /dishwasher/], ['window', /window/]];
const THING_ROLES = { __proto__: null, fridge: 'fridge', sink: 'sink', cooktop: 'cooktop', oven: 'oven', dishwasher: 'dishwasher' };
const TOPS = [['island', /island/], ['range', /range|cook ?top|stove/], ['vanity', /vanity|bath/], ['shelf', /shelf|shelves/], ['machine', /washer|dryer|laundry|machine/], ['cabinets', /cabinets/], ['', /counter|worktop|bench ?top/]];

export function createSettler({ house, engine, items, state, centreOf, originFor, roomId, viewerPlace, findRoom, polyOverlap }) {
  const M = house.manifest, B = items.built, tops = createTops(house), defOf = (id) => items.ensure(id), recess = createRecess({ house, items });
  items.recess = recess; B.cutOff = (map) => recess.outlets(map);
  const floorZ = (level, x) => (level === 2 ? M.f2z : level === 1 ? 0 : engine.gradeAt(x));

  /* ---------- what carries it, what it runs into ---------- */
  const carrierUnder = (W, id, p, def, tol = 0.12) => {
    const [x, y] = centreOf(p, def), z = p.at[2];
    for (const [k, c] of W.items) { if (k === id || c.level !== p.level || B.still(k, c)) continue; const cd = defOf(c.item); if (!cd || !cd.surface || Math.hypot(c.at[0] - x, c.at[1] - y) > 9) continue; if (Math.min(Math.abs(c.at[2] + topOf(cd) * (c.s || 1) - z), Math.abs(c.at[2] + cd.hi[2] * (c.s || 1) - z)) < tol && inPoly(x, y, items.corners(c, cd, 0.05))) return tops.ofItem(k, c, cd); }
    return null;
  };
  /** the top a thing stands on, or null for the floor and for thin air */
  function standsOn(W, id, p, def) {
    if (def.attach !== 'surface' && (def.attach !== 'floor' || p.at[2] < floorZ(p.level, p.at[0]) + 1)) return null;
    const [x, y] = centreOf(p, def); return tops.at(x, y, p.at[2], p.level) || carrierUnder(W, id, p, def);
  }
  /** built-in pieces that belong together, or a thing that already stood that close to the piece as built: no news */
  function asBefore(id, p, qid, q, qd) {
    const a = B.placements.get(id), b = B.placements.get(qid); if (!a && !b) return false;
    if (a && b) return B.kin(id).includes(qid) || B.kin(qid).includes(id) || [...B.info].some(([k, m]) => m.with && B.kin(k).includes(id) && B.kin(k).includes(qid));
    const [bp, bd, op, od] = a ? [a, B.defs[id], q, qd] : [b, B.defs[qid], p, defOf(p.item)], near = a ? p : q; if (!od || Math.hypot(near.at[0] - bp.at[0], near.at[1] - bp.at[1]) > 1.5) return false;
    return bp.at[2] + bd.lo[2] < op.at[2] + od.hi[2] * (op.s || 1) && bp.at[2] + bd.hi[2] > op.at[2] + od.lo[2] * (op.s || 1) && polyOverlap(items.corners(bp, bd, 0.1), items.corners(op, od, 0));
  }
  /** ids of the placed things a piece runs into, in all three directions. `was`: corners it had before; what it stood against then is not news */
  function hits(W, id, p, def, was = null) {
    const out = [], floor = def.attach === 'floor', s = p.s || 1, z0 = p.at[2] + def.lo[2] * s, z1 = p.at[2] + def.hi[2] * s, slim = (d) => (d.attach === 'floor' ? -0.08 : -0.03);
    if (def.flat || (floor && z1 - z0 < 0.25) || def.attach === 'opening') return out;
    for (const [qid, q] of W.items) {
      if (qid === id || (qid.startsWith('b:') && qid.split('~')[0] === String(id).split('~')[0]) || B.still(qid, q)) continue; const qd = defOf(q.item); if (!qd || qd.flat || qd.attach === 'opening') continue; // in its built place it is part of the house
      const both = floor && qd.attach === 'floor', qs = q.s || 1, q0 = q.at[2] + qd.lo[2] * qs, q1 = q.at[2] + qd.hi[2] * qs, lap = both ? 0.1 : 0.05;
      if ((both || qd.attach === 'floor') && q1 - q0 < 0.25) continue;
      if (q1 <= z0 + lap || q0 >= z1 - lap || Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) > 16) continue;
      if (!both) {
        if (/Window coverings/.test(def.cat + qd.cat) && (floor || qd.attach === 'floor')) continue; // a curtain hangs behind the sofa
        if (qd.surface && def.attach !== 'wall' && Math.abs(q.at[2] + topOf(qd) * qs - p.at[2]) < 0.12) continue; // it stands on that one
        if (def.surface && qd.attach !== 'wall' && Math.abs(p.at[2] + topOf(def) * s - q.at[2]) < 0.12) continue;
      }
      const qc = items.corners(q, qd, slim(both ? def : qd));
      if (polyOverlap(items.corners(p, def, slim(def)), qc) && !(was && polyOverlap(was, qc)) && !asBefore(id, p, qid, q, qd)) out.push(qid);
    }
    return out;
  }
  /** share of a footprint that rests on a top */
  function rests(top, p, def) {
    const s = p.s || 1, c = Math.cos(p.rz * RAD), sn = Math.sin(p.rz * RAD), x0 = def.lo[0] * s + 0.03, x1 = def.hi[0] * s - 0.03, y0 = def.lo[1] * s + 0.03, y1 = def.hi[1] * s - 0.03, nx = Math.max(2, Math.ceil((x1 - x0) / 0.15)), ny = Math.max(2, Math.ceil((y1 - y0) / 0.15)); let n = 0;
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const x = x0 + (x1 - x0) * i / nx, y = y0 + (y1 - y0) * j / ny; if (top.solid(p.at[0] + x * c - y * sn, p.at[1] + x * sn + y * c)) n++; }
    return n / (nx + 1) / (ny + 1);
  }

  /* ---------- free stretches ---------- */
  /** [{a0, a1, clear}] along a top, where at least most of its depth is free */
  function runs(W, top, skip) {
    const deep = top.b1 - top.b0, need = Math.min(0.9, deep * 0.6), step = 1 / 6, on = [...W.items].filter(([k, q]) => k !== skip && k !== top.id && q.level === top.level && !B.still(k, q)).map(([, q]) => ({ q, d: defOf(q.item) })).filter(({ q, d }) => d && !d.flat && q.at[2] + d.hi[2] * (q.s || 1) > top.z + 0.05 && Math.hypot(q.at[0] - (top.box ? (top.box[0] + top.box[2]) / 2 : top.o[0]), q.at[1] - (top.box ? (top.box[1] + top.box[3]) / 2 : top.o[1])) < 16).map(({ q, d }) => ({ cs: items.corners(q, d, 0.02), z: Math.max(0, q.at[2] + d.lo[2] * (q.s || 1) - top.z) }));
    const cols = [];
    for (let a = top.a0 + step / 2; a < top.a1; a += step) {
      let best = 0, len = 0, low = 99, bc = 0;
      for (let b = top.b0 + step / 2; b <= top.b1; b += step) {
        const x = top.o[0] + top.u[0] * a + top.n[0] * b, y = top.o[1] + top.u[1] * a + top.n[1] * b; let c = top.solid(x, y) ? top.clear(x, y) : 0;
        for (const o of on) if (o.z < c && inPoly(x, y, o.cs)) c = o.z;
        if (c > 0.6) { len += step; low = Math.min(low, c); if (len > best) { best = len; bc = low; } } else { len = 0; low = 99; }
      }
      cols.push({ a, c: best >= need ? Math.min(3, bc) : 0 });
    }
    const out = []; for (const q of cols) { const l = out[out.length - 1]; if (q.c && l && Math.abs(l.a1 - (q.a - step / 2)) < 0.01 && Math.abs(l.clear - q.c) < 0.35) { l.a1 = q.a + step / 2; l.clear = Math.min(l.clear, q.c); } else if (q.c) out.push({ a0: q.a - step / 2, a1: q.a + step / 2, clear: q.c }); }
    return out.filter((r) => r.a1 - r.a0 > 0.45);
  }
  const relWord = (k, a, b) => (k.above ? 'under' : k.a0 > b - 0.05 ? 'left of' : k.a1 < a + 0.05 ? 'right of' : 'by');
  /** where a stretch a..b of a top is, by the fixed things around it */
  function byWhat(top, a, b, max = 2) {
    const mid = (a + b) / 2, side = (top.fixed || []).filter((k) => !k.above).map((k) => ({ k, gap: Math.max(k.a0 - b, a - k.a1, 0) })).filter((q) => q.gap < 4).sort((p, q) => p.gap - q.gap), win = (top.fixed || []).filter((k) => k.above && k.a1 > mid - 0.2 && k.a0 < mid + 0.2), out = [];
    for (const q of side.slice(0, 1)) out.push(`${relWord(q.k, a, b)} the ${q.k.name}, ${q.gap < 0.15 ? 'close against it' : `${r1(q.gap)} ft from it`}`);
    if (win.length) out.push('under the window');
    return out.slice(0, max);
  }
  const freeWords = (W, top, skip) => runs(W, top, skip).filter((r) => r.a1 - r.a0 > 0.7).map((r) => `${r1(r.a1 - r.a0)} ft${r.clear < 2.9 ? `, ${r1(r.clear)} ft high` : ''}${top.fixed.length ? ` (${byWhat(top, r.a0, r.a1).join(', ') || 'open'})` : ''}`);
  /** the tops of a room for look() */
  function topsIn(W, room) {
    return tops.list.filter((t) => t.level === room.level && t.rooms.includes(room.slug)).map((t) => {
      const on = [...W.items].filter(([k, p]) => { const d = defOf(p.item); return d && p.level === t.level && Math.abs(p.at[2] - t.z) < 0.12 && standsOn(W, k, p, d) === t; }).map(([k]) => k), near = t.fixed.filter((k) => k.above || (k.a0 < t.a1 + 0.5 && k.a1 > t.a0 - 0.5));
      return { id: t.id, name: t.name, z: r1(t.z), spans: t.box.map(r1), deep: r1(t.b1 - t.b0), free: freeWords(W, t), ...(near.length ? { fixed: near.map((k) => `${k.name} (${k.above ? 'above' : k.a1 < t.a0 + 0.3 ? 'at its left end' : k.a0 > t.a1 - 0.3 ? 'at its right end' : 'in it'})`) } : {}), ...(on.length ? { on } : {}) };
    });
  }

  /* ---------- finding the spot ---------- */
  const wrong = (W, id, p, def) => hits(W, id, p, def).length > 0 || !!tops.houseHit(p, def);
  function turnOn(top, turn) {
    if (turn !== undefined) return turn;
    let n = top.n; if (!top.wall && !top.item) { const v = viewerPlace(); if (v.mode === 'walk' && v.level === top.level) { const side = (v.at[0] - (top.box[0] + top.box[2]) / 2) * n[0] + (v.at[1] - (top.box[1] + top.box[3]) / 2) * n[1]; if (side < 0) n = [-n[0], -n[1]]; } } // an island is looked at from where they stand
    return Math.round((Math.atan2(n[0], -n[1]) / RAD + 360) % 360 * 10) / 10;
  }
  /** o: {side:'left'|'right'|'centre', near:{a0, a1, above}, at:[x, y], turn}. Returns {p, score} or null */
  function settle(W, piece, top, o = {}) {
    const def = piece.def, s = piece.s || 1, rz = turnOn(top, o.turn), base = { item: piece.item, level: top.level, at: [0, 0, top.z], rz, s, tint: piece.tint || {} }, z = r2(top.z + 0.002);
    const flip = !top.item && !top.wall && Math.abs(((rz - Math.atan2(top.n[0], -top.n[1]) / RAD) % 360 + 540) % 360 - 180) > 90, side = flip ? { left: 'right', right: 'left' }[o.side] || o.side : o.side; // seen from the other side of an island
    const e = tops.span({ ...top, o: [0, 0] }, items.corners({ ...base, at: [0, 0, 0], rz }, def)), w = e.a1 - e.a0, d = e.b1 - e.b0, ca = (e.a0 + e.a1) / 2, cb = (e.b0 + e.b1) / 2, deep = top.b1 - top.b0;
    const prefB = top.wall && deep > d + 0.3 ? top.b0 + Math.min(0.2, (deep - d) / 2) + d / 2 : (top.b0 + top.b1) / 2, at = o.at && [(o.at[0] - top.o[0]) * top.u[0] + (o.at[1] - top.o[1]) * top.u[1], (o.at[0] - top.o[0]) * top.n[0] + (o.at[1] - top.o[1]) * top.n[1]];
    let aim = null; if (!at && !o.near && side !== 'left' && side !== 'right') { if (side === 'centre' || top.item) aim = (top.a0 + top.a1) / 2 + (o.shift || 0); else { const r = runs(W, top, piece.id).sort((p, q) => (q.a1 - q.a0) * Math.min(3, q.clear) - (p.a1 - p.a0) * Math.min(3, p.clear))[0]; aim = r ? (r.a0 + r.a1) / 2 : (top.a0 + top.a1) / 2; } }
    const list = [], A = new Set(), B = new Set([prefB, top.b0 + d / 2 + 0.02, (top.b0 + top.b1) / 2, top.b1 - d / 2]);
    for (let a = top.a0 + w / 2 + 0.02; a <= top.a1 - w / 2 + 0.001; a += 0.125) A.add(a); A.add(top.a1 - w / 2 - 0.02); if (aim !== null) A.add(aim); if (A.size < 3) A.add((top.a0 + top.a1) / 2);
    for (let b = top.b0 + d / 2; b <= top.b1 - d / 2 + 0.12 * d; b += at ? 0.125 : 0.2) B.add(b);
    if (at) list.push({ a: at[0], b: at[1], e: 0 });
    if (o.near) for (const g of [0.12, 0.3]) A.add(o.near.a1 + g + w / 2).add(o.near.a0 - g - w / 2);
    for (const a of A) for (const b of B) {
      let k;
      if (at) k = Math.hypot(a - at[0], b - at[1]) + 0.01;
      else if (o.near && o.near.above) k = Math.abs(a - (o.near.a0 + o.near.a1) / 2);
      else if (o.near) { const right = a - w / 2 - o.near.a1, left = o.near.a0 - (a + w / 2), g = side === 'right' ? right : side === 'left' ? left : Math.max(right, left); if (g < 0.1) continue; k = g; if (o.near.b !== undefined) k += Math.abs(b - o.near.b) * 1.5; }
      else k = side === 'right' ? top.a1 - (a + w / 2) : side === 'left' ? a - w / 2 - top.a0 : Math.abs(a - aim);
      list.push({ a, b, e: k + (at || (o.near && o.near.b !== undefined) ? 0 : Math.abs(b - prefB) * 1.5) });
    }
    list.sort((p, q) => p.e - q.e);
    for (const want of [0.995, 0.86]) for (const c of list) {
      const x = top.o[0] + top.u[0] * (c.a - ca) + top.n[0] * (c.b - cb), y = top.o[1] + top.u[1] * (c.a - ca) + top.n[1] * (c.b - cb), p = { ...base, at: [r2(x), r2(y), z] };
      if (rests(top, p, def) < want || wrong(W, piece.id, p, def)) continue;
      return { p, score: c.e + (want < 0.9 ? 0.5 : 0) };
    }
    return null;
  }
  const itemHit = (W, text) => { const t = String(text || ''); if (W.items.has(t)) return t; if (W.refs && W.refs.has(t)) return W.refs.get(t); const q = t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^(the|right|left|side|next|near|beside|counter|kitchen|top|under|centre|center|middle|end)$/.test(w)); if (!q.length) return null; const h = [...W.items].filter(([k, p]) => { const d = defOf(p.item); return d && q.every((w) => `${d.label} ${k}`.toLowerCase().includes(w)); }); return h.length === 1 ? h[0][0] : null; };
  const topBy = (text) => tops.list.find((t) => t.id === text);
  /** does this wish name a built-in top or something fixed in the house (and not just a piece of furniture)? */
  const names = (text) => typeof text === 'string' && (!!topBy(text) || THINGS.some(([, re]) => re.test(text.toLowerCase())) || TOPS.some(([, re]) => re.test(text.toLowerCase())));
  /** wish: {on, near, side, x, y, turn, room (a room of the house)} in ids or plain words */
  function seek(W, piece, wish) {
    const text = [wish.on, wish.near].filter((v) => v !== undefined && v !== null).map(String).join(' ').toLowerCase(), def = piece.def, here = viewerPlace(), room = wish.room || null;
    const said = `${wish.side || ''} ${text.replace(/top:\S+/g, '')}`.toLowerCase(), side = /\bright\b/.test(said) ? 'right' : /\bleft\b/.test(said) ? 'left' : /cent(re|er)|middle/.test(said) ? 'centre' : undefined;
    const at = isFinite(wish.x) && isFinite(wish.y) && wish.x !== undefined && wish.y !== undefined ? [+wish.x, +wish.y] : null, o = { side, at, turn: wish.turn };
    let top = topBy(String(wish.on || '')), near = null;
    const byItem = (v) => (v === undefined || topBy(String(v)) ? null : itemHit(W, v)), onId = byItem(wish.on), nearId = byItem(wish.near);
    if (!top && onId && onId !== piece.id) { const c = W.items.get(onId), cd = defOf(c.item); if (cd.surface) top = tops.ofItem(onId, c, cd); else if (cd.attach === 'surface') near = onId; else if (!names(String(wish.on))) fail(`${cd.label} cannot carry things. Tables, desks, shelves, dressers, nightstands and cabinets can, and so can the built-in tops listed by look; give one of those as "on".`); }
    if (nearId && nearId !== piece.id) near = nearId;
    let list = top ? [top] : [], kind = (THINGS.find(([, re]) => re.test(text.replace(/top:\S+/g, ''))) || [])[0];
    if (near) { const q = W.items.get(near), qd = defOf(q.item), t = standsOn(W, near, q, qd); if (!top && t) list = [t]; }
    if (!list.length) {
      const key = (TOPS.find(([, re]) => re.test(text)) || [])[0], level = room ? room.level : here.level || 1;
      list = tops.list.filter((t) => t.level === level && (key ? t.key === key : key === '' ? /^(range|side|island|vanity)$/.test(t.key) : kind ? /^(range|side|island|vanity)$/.test(t.key) : true));
      const inRoom = room ? list.filter((t) => t.rooms.includes(room.slug)) : []; if (inRoom.length && !(kind && !inRoom.some((t) => t.fixed.some((k) => k.kind === kind)))) list = inRoom;
      if (kind && !(key && key !== 'range')) list = list.filter((t) => t.fixed.some((k) => k.kind === kind));
      if (!list.length) fail(`Nothing here is called "${wish.on ?? wish.near}". Built-in tops: ${tops.list.filter((t) => t.level === level).map((t) => `${t.id} (${t.name})`).join('; ')}.`);
    }
    let best = null;
    for (const t of list) {
      const mate = !near && !kind && !at && !side && !wish.shift && (W.row || []).slice().reverse().find((k) => { const q = k !== piece.id && W.items.get(k), qd = q && defOf(q.item), on = qd && standsOn(W, k, q, qd); return on && on.id === t.id; }); // sent together: next to the one before, in a row
      if (mate) { const f = tops.span(t, items.corners(W.items.get(mate), defOf(W.items.get(mate).item))), r = settle(W, piece, t, { ...o, near: { ...f, b: (f.b0 + f.b1) / 2 } }); if (r) { if (!best || r.score - 1 < best.score) best = { ...r, score: r.score - 1 }; continue; } }
      const spots = near ? [{ ...tops.span(t, items.corners(W.items.get(near), defOf(W.items.get(near).item))) }].map((q) => ({ ...q, b: (q.b0 + q.b1) / 2 })) : kind ? t.fixed.filter((k) => k.kind === kind) : [null];
      for (const k of spots.length ? spots : [null]) { const r = settle(W, piece, t, { ...o, near: k, shift: wish.shift }); if (r) { r.score += /^(range|side|island|vanity)$/.test(t.key || '') || t.item ? 0 : 6; if (!room && here.def && !t.rooms.includes(here.def.slug)) r.score += 3; if (!best || r.score < best.score) best = r; } }
    }
    if (best) return best.p;
    const size = [def.hi[0] - def.lo[0], def.hi[1] - def.lo[1], def.hi[2] - def.lo[2]].map((v) => r1(v * (piece.s || 1)));
    fail(`No free spot for the ${def.label.toLowerCase()} (${size[0]} wide, ${size[1]} deep, ${size[2]} tall)${side ? ` on the ${side}` : ''}${kind ? ` by the ${kind}` : ''}. Free now: ${list.slice(0, 4).map((t) => `${t.id}: ${freeWords(W, t, piece.id).join('; ') || 'nothing'}`).join(' | ')}. Move something, make the piece smaller, or choose another top.`);
  }

  /* ---------- the result in words ---------- */
  const roomName = (p, def) => { const r = items.roomOf(p, def); return r.def ? `the ${r.def.label.toLowerCase().replace(/^dining$/, 'dining room')}` : r.room === 'outside' ? 'the yard' : `the ${r.room}`; };
  function placeWords(W, id) {
    const p = W.items.get(id), def = p && defOf(p.item); if (!def) return '';
    if (def.attach === 'opening') return `in its opening in ${roomName(p, def)}`;
    if (!tops.inLot(...centreOf(p, def), /^(fence|gate|post)$/.test(def.role) ? 1.5 : 0)) return 'OUTSIDE the lot';
    if (def.recess) { const q = recess.shapeOf(p, def), k = (v) => r1(v); if (q) return `built into the ${recess.nice(q.r)}${recess.col(q.r, q.s.a + q.s.w / 2).kind === 'stairs' ? ' under the stairs' : ''}: ${k(q.s.w)} ft wide, ${k(Math.max(...q.s.top.map((t) => t[1])) - q.s.z0)} high${q.s.top[0][1] - q.s.top[q.s.top.length - 1][1] > 0.1 ? ` at the left, ${k(q.s.top[q.s.top.length - 1][1] - q.s.z0)} at the right` : q.s.top[q.s.top.length - 1][1] - q.s.top[0][1] > 0.1 ? ` at the right, ${k(q.s.top[0][1] - q.s.z0)} at the left` : ''}, ${k(q.s.d)} deep${q.s.z0 > 0.1 ? `, ${k(q.s.z0)} ft up` : ''}`; }
    if (def.attach === 'wall') return `on a wall of ${roomName(p, def)}, its middle ${r1(p.at[2] + (def.lo[2] + def.hi[2]) / 2 * (p.s || 1) - floorZ(p.level, p.at[0]))} ft up`;
    if (def.attach === 'ceiling') return `at the ceiling of ${roomName(p, def)}`;
    const bm = p.item.split('*')[0] === id && B.info.get(id), bo = bm && bm.on && (W.items.get(bm.on) || (!(W.items.out && W.items.out.has(bm.on)) && B.placements.get(bm.on))); if (bo && Math.abs((p.at[2] - bo.at[2]) - (B.placements.get(id).at[2] - B.placements.get(bm.on).at[2])) < 0.15 && Math.hypot(p.at[0] - bo.at[0], p.at[1] - bo.at[1]) < 6) return `on ${defOf(bo.item).label.toLowerCase()} in ${roomName(p, def)}`;
    const top = standsOn(W, id, p, def); if (!top) return p.at[2] > floorZ(p.level, p.at[0]) + 0.5 && def.attach === 'surface' ? `in the air in ${roomName(p, def)}, on nothing` : `on the ${p.level ? 'floor' : 'ground'} in ${roomName(p, def)}`;
    const e = tops.span(top, items.corners(p, def)), bits = byWhat(top, e.a0, e.a1); let mate = null;
    for (const [k, q] of W.items) { if (k === id || q.level !== p.level || Math.abs(q.at[2] - p.at[2]) > 0.12) continue; const qd = defOf(q.item); if (!qd || qd.flat || (qd.attach !== 'surface' && qd.attach !== 'floor') || standsOn(W, k, q, qd)?.id !== top.id) continue; const f = tops.span(top, items.corners(q, qd)), gap = Math.max(f.a0 - e.a1, e.a0 - f.a1); if (gap > -0.1 && gap < 2.5 && (!mate || gap < mate.gap)) mate = { gap, word: f.a0 > e.a1 - 0.1 ? 'left of' : 'right of', name: qd.label }; }
    if (mate) bits.push(`${mate.word} the ${mate.name.toLowerCase()}`);
    return `on the ${/^(side|range)$/.test(top.key || '') ? 'counter' : top.name.toLowerCase()}${bits.length ? ': ' + bits.join(', ') : ''}${top.item || !/ in the /.test(top.name) ? `, in ${roomName(p, def)}` : ''}`;
  }
  const v3 = new THREE.Vector3(), ray = new THREE.Ray();
  /** can the user see it from where they are: 'in view', 'partly hidden', 'hidden behind ...' or 'outside their view' */
  function seen(W, id) {
    const p = W.items.get(id), def = p && defOf(p.item); if (!def) return '';
    const s = p.s || 1, c = Math.cos(p.rz * RAD), sn = Math.sin(p.rz * RAD), r = engine.renderer.domElement.getBoundingClientRect(), eye = engine.camera.position, plan = engine.camera.isOrthographicCamera; let inside = 0, open = 0; const by = new Map();
    const pts = []; for (const fx of [0.12, 0.5, 0.88]) for (const fy of [0.12, 0.88]) for (const fz of [0.3, 0.92]) { const x = (def.lo[0] + (def.hi[0] - def.lo[0]) * fx) * s, y = (def.lo[1] + (def.hi[1] - def.lo[1]) * fy) * s; pts.push([p.at[0] + x * c - y * sn, p.at[1] + x * sn + y * c, p.at[2] + (def.lo[2] + (def.hi[2] - def.lo[2]) * fz) * s]); }
    for (const q of pts) {
      v3.set(q[0] * FT, q[2] * FT, -q[1] * FT); const at = engine.project(v3); if (!at || at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom) continue;
      inside++; if (plan) { open++; continue; }
      const d = v3.distanceTo(eye); ray.origin.copy(eye); ray.direction.copy(v3).sub(eye).normalize();
      const h = house.pick(ray), hd = h ? h.distance : 1e9, it = items.pick(ray, Math.min(hd, d - 0.04)), other = it && it.id !== id ? it : null;
      if (other) { const od = defOf((W.items.get(other.id) || {}).item || ''); by.set(od ? `the ${od.label.toLowerCase()}` : 'something', 1); } else if (hd < d - 0.09 && !(it && it.id === id)) by.set(/^wall|^siding/.test(h.part.sid || '') ? 'a wall' : 'part of the house', 1); else open++;
    }
    return !inside ? 'outside their view now' : inside < pts.length / 4 ? 'mostly outside their view now' : !open ? `hidden from where they stand, behind ${[...by.keys()].slice(0, 2).join(' and ')}` : open < inside * 0.4 || inside < pts.length * 0.5 ? 'partly in view' : 'in view';
  }

  /* ---------- older designs ---------- */
  /** changes `design` ({items, specs}) in place; returns one plain line for each piece that was put right */
  function heal(design, register) {
    { const at = new Map(Object.entries(design.items).filter(([, p]) => p)); at.out = new Set(Object.keys(design.items).filter((k) => !design.items[k])); follow(at); }
    const lift = new Map(), told = [], lost = [], seat = [], M0 = new Map();
    const inTop = new Set(); for (const p of Object.values(design.items)) if (p && p.level && /^my:/.test(p.item) && tops.under(p.at[0], p.at[1], p.level).some((t) => { const h = t.z - floorZ(p.level); return h < 4.5 && p.at[2] < t.z - 0.2; })) inTop.add(p.item.split('*')[0]); // stood inside a counter
    for (const [k, spec] of Object.entries(design.specs)) { if (!/^my:/.test(k)) continue; try { const r = pieceSpec(spec, inTop.has(k)); if (r.lift || r.spec.place !== (spec.place ?? 'floor')) { design.specs[k] = r.spec; lift.set(k, r.lift); } register(k, r.spec); } catch (e) { /* not readable: kept as it is, not shown */ } }
    for (const [k, p] of state.asBuilt) if (design.items[k] === undefined) M0.set(k, p);
    for (const [k, p] of Object.entries(design.items)) {
      if (!p) continue; const def = defOf(p.item); if (def && def.recess) { M0.set(k, design.items[k] = recess.seat(p, def)); continue; } M0.set(k, p); if (!def) continue;
      const base = String(p.item).split('*')[0], up = lift.get(base), b = state.base(k), out = !fits(p, def) && !(b && Math.hypot(b.at[0] - p.at[0], b.at[1] - p.at[1]) < 0.01);
      if (up !== undefined) p.at = [p.at[0], p.at[1], r2(p.at[2] + up * (def.k ? def.k[2] : 1) * (p.s || 1))];
      if (out) lost.push([k, p, def]); else if (up !== undefined) seat.push([k, p, def]);
    }
    if (!lost.length && !seat.length) return told;
    const W = { items: M0, refs: new Map() }; for (const [k] of [...lost, ...seat]) M0.delete(k);
    let mate = null;
    const done = (k, p, def, why) => { design.items[k] = p; M0.set(k, p); mate = def.attach === 'surface' ? k : mate; told.push(`${def.label}: ${why}`); };
    for (const [k, p, def] of [...seat, ...lost]) {
      const piece = { item: p.item, def, id: k, s: p.s, tint: p.tint }, isLost = lost.some((q) => q[0] === k), [x, y] = isLost ? [NaN, NaN] : centreOf(p, def); let q = null;
      const close = isLost ? [] : tops.list.filter((t) => t.level === p.level && p.at[2] > t.z - 3.4 && p.at[2] < t.z + 1.2 && x > t.box[0] - 0.8 && x < t.box[2] + 0.8 && y > t.box[1] - 0.8 && y < t.box[3] + 0.8);
      const at = { at: [x, y], turn: p.rz };
      for (const t of close) q = q || settle(W, piece, t, at);
      if (!q && !isLost) { const c = carrierUnder({ items: M0 }, k, p, def, 1.2); if (c) q = settle(W, piece, c, at); }
      if (q) { if (Math.hypot(q.p.at[0] - p.at[0], q.p.at[1] - p.at[1], q.p.at[2] - p.at[2]) > 0.05) done(k, q.p, def, `now ${wordsFor(W, k, q.p)}`); else { design.items[k] = q.p; M0.set(k, q.p); } continue; }
      if (def.attach === 'surface') {
        try { done(k, seek(W, piece, mate ? { near: mate } : { on: 'counter', room: findRoom('kitchen', 1) }), def, ''); told[told.length - 1] = `${def.label}: ${isLost ? 'was outside the lot, ' : ''}now ${wordsFor(W, k, design.items[k])}`; continue; } catch (e) { /* no free counter: next to the front of the house */ }
      }
      if (isLost) done(k, { ...p, ...home(def) }, def, 'was outside the lot, now stands on the patio'); else { M0.set(k, p); told.push(`${def.label}: has no free spot on a counter or table here; move it by hand`); }
    }
    return told;
  }
  const wordsFor = (W, k, p) => { const m = new Map(W.items); m.set(k, p); return placeWords({ items: m }, k); };
  const home = (def) => { const b = M.patio.poly, x = b.reduce((s, q) => s + q[0], 0) / b.length, y = b.reduce((s, q) => s + q[1], 0) / b.length; return { level: 0, at: [r2(x), r2(y), r2(engine.floorAt(x * FT, -y * FT, 0.5) / FT)], rz: 0 }; };
  /** inside the lot, and neither under the ground nor in the sky */
  function fits(p, def) { if (def.role && /^(fence|gate|post)$/.test(def.role)) return tops.inLot(p.at[0], p.at[1], 1.5);  const c = def.attach === 'wall' ? p.at : centreOf(p, def); return tops.inLot(c[0], c[1]) && p.at[2] > -6 && p.at[2] < M.f2z + 14; }
  /** the last word on every write: a piece never leaves the lot. Things of today's street that stay where they are pass */
  function guard(id, p) {
    const def = defOf(p.item); if (def && def.recess) return recess.seat(p, def); if (!def || fits(p, def)) return p;
    const b = state.base(id); if (b && Math.hypot(b.at[0] - p.at[0], b.at[1] - p.at[1]) < 0.6) return p;
    const old = state.item(id); if (old && fits(old, defOf(old.item) || def)) return { ...p, level: old.level, at: old.at.slice() };
    return { ...p, ...home(def) };
  }
  /** the checks see the house as a design leaves it: its moved and removed built-in pieces are gone. `lift`: ids taken up for the moment */
  function follow(map, lift) {
    if (!B.size) { house.followCuts(recess.list(map)); return; } const set = B.goneIn(map); if (lift) for (const id of lift) for (const n of B.goneIn({ out: [id], [Symbol.iterator]: () => [][Symbol.iterator]() })) set.add(n);
    house.follow(set); house.followCuts(recess.list(map)); const extra = [];
    for (const [id, p] of map) { const def = defOf(p.item), kind = def && def.role; if (!THING_ROLES[kind] || B.still(id, p)) continue; const cs = items.corners(p, def), s = p.s || 1; extra.push({ kind, name: THING_ROLES[kind], box: [Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[1]))], z: [p.at[2] + def.lo[2] * s, p.at[2] + def.hi[2] * s], level: p.level }); }
    tops.follow(extra);
  }
  return { recess, follow, tops, hits, standsOn, carrierUnder, settle, seek, names, runs, freeWords, topsIn, placeWords, seen, heal, guard, fits, itemHit, topBy };
}
