/* What the AI may do to the design, as plain data:
 *   look(room)  what is there: surfaces with ids and finishes, placed things, free floor, windows and doors
 *   find(words) search the library and the finishes
 *   plan(list)  checks a whole list of actions on a copy of the design; nothing is touched
 *   commit(p)   applies a checked plan as one undo step
 * Things for a counter, table or shelf go through settle.js. Other placement goes through items.locate, the same snapping a hand placement uses. Units are model feet: x east, y north, z up. */
import * as THREE from 'three';
import { FT } from './lit.js';
import { inPoly } from './house.js';
import { PATTERNS } from './surfaces.js';
import * as kit from 'house-kit';
import { createArranger, SPOTS } from './arrange.js';
import { createSettler } from './settle.js';
import { createDesign } from './design.js';
import { pieceSpec, topOf } from './tops.js';
import { KIN_KINDS, widthRule } from './built.js';
import { USUAL } from './recess.js';
import { STYLES, baseItem, inStyle, roleOf, stylesOf } from './styles.js';

const RAD = Math.PI / 180, HEX = /^#[0-9a-f]{6}$/i;
const r2 = (v) => Math.round(v * 100) / 100, r1 = (v) => Math.round(v * 10) / 10;
const clone = (v) => JSON.parse(JSON.stringify(v));
const fail = (msg) => { throw new Error(msg); };
const isNum = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(+v); // +null and +'' are 0, which is not what was meant
const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9#]+/).filter((w) => w.length > 1);
export const ACTION_NAMES = ['finish', 'colour', 'pattern', 'add', 'place', 'furnish', 'move', 'turn', 'resize', 'line', 'recolour', 'swap', 'remove', 'copy', 'build_in', 'restore', 'lamps', 'time', 'go', 'invent', 'undo'];
const MANY = ['move', 'turn', 'resize', 'build_in', 'recolour', 'swap', 'remove', 'restore']; // take "ids": the same change to several pieces
const PRESETS = ['morning', 'noon', 'golden', 'dusk', 'night'];

export function createActions({ engine, house, items, surfaces, state, light, catalog, registerSpec, current = () => null }) {
  const M = house.manifest, rooms = M.rooms, B = items.built;
  /** a copy of a map of placements, with the built-in pieces that are taken out in `out` */
  const copyItems = (m) => { const n = new Map(m); n.out = new Set(m.out || []); return n; };
  const roomId = (r) => r.slug + (r.level === 2 && rooms.some((q) => q.slug === r.slug && q.level === 1) ? '@2' : '');
  const floorZ = (level) => (level === 2 ? M.f2z : level === 1 ? 0 : M.grade);
  const bbox = (poly) => [Math.min(...poly.map((p) => p[0])), Math.min(...poly.map((p) => p[1])), Math.max(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[1]))];
  const defOf = (itemId) => items.ensure(itemId);
  /* The AI's x, y of a floor piece is the middle of its footprint, which is not always the model's own origin */
  const centreOf = (p, def) => { const s = p.s || 1, cx = (def.lo[0] + def.hi[0]) / 2 * s, cy = (def.lo[1] + def.hi[1]) / 2 * s, c = Math.cos(p.rz * RAD), sn = Math.sin(p.rz * RAD); return [p.at[0] + cx * c - cy * sn, p.at[1] + cx * sn + cy * c]; };
  const originFor = (x, y, rz, s, def) => { const cx = (def.lo[0] + def.hi[0]) / 2 * s, cy = (def.lo[1] + def.hi[1]) / 2 * s, c = Math.cos(rz * RAD), sn = Math.sin(rz * RAD); return [x - (cx * c - cy * sn), y - (cx * sn + cy * c)]; };
  const sizeOf = (def, s = 1) => [r1((def.hi[0] - def.lo[0]) * s), r1((def.hi[1] - def.lo[1]) * s), r1((def.hi[2] - def.lo[2]) * s)];

  function findRoom(name, level) {
    if (!name) return null;
    const n = String(name).toLowerCase().trim(), at2 = n.endsWith('@2'), slug = n.replace(/@2$/, '');
    const list = rooms.filter((r) => r.slug === slug || r.label.toLowerCase() === slug);
    if (!list.length) return null;
    return list.find((r) => r.level === (at2 ? 2 : level)) || (at2 ? null : list[0]);
  }
  function viewerPlace() {
    const f = engine.view.mode === 'walk' ? engine.toFeet(engine.camera.position) : engine.view.mode === 'orbit' ? engine.toFeet(engine.view.orbit.target) : [engine.view.plan.cx, engine.view.plan.cy, engine.view.plan.level === 2 ? M.f2z + 4 : 4];
    const r = engine.view.mode === 'walk' ? house.roomAt(f) : engine.view.mode === 'plan' && engine.view.plan.level === 0 ? { room: 'outside', level: 0 } : house.roomAt([f[0], f[1], engine.view.mode === 'orbit' ? (engine.view.orbit.cut === 'upper' ? M.f2z + 4 : 4) : f[2]]);
    return { at: f.map(r2), aim: engine.view.mode === 'walk' ? [f[0] - Math.sin(engine.view.yaw) * 6, f[1] + Math.cos(engine.view.yaw) * 6] : null, room: r.def ? roomId(r.def) : 'yard', def: r.def || null, level: r.level, label: r.def ? r.def.label : 'Yard', mode: engine.view.mode };
  }
  const roomsAt = (x, y) => rooms.filter((r) => inPoly(x, y, r.poly) && !(r.holes || []).some((h) => inPoly(x, y, h)));
  /** can a thing in this room reach the point: inside the room, or in the next one with no wall between (the open plan downstairs) */
  function reaches(room, from, to) {
    if (inPoly(to[0], to[1], room.poly)) return true;
    if (!rooms.some((r) => r.level === room.level && r !== room && inPoly(to[0], to[1], r.poly))) return false;
    const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return !M.walls.some((w) => w.level === room.level && side(from, to, w.a) * side(from, to, w.b) < 0 && side(w.a, w.b, from) * side(w.a, w.b, to) < 0);
  }
  const settler = createSettler({ house, engine, items, state, centreOf, originFor, roomId, viewerPlace, findRoom, polyOverlap }), { hits, recess } = settler;
  const follow = (W, lift) => settler.follow(W.items, lift), settled = () => settler.follow(state.items());
  function roomOfPlacement(p, def) { const r = items.roomOf(p, def); return r.def ? roomId(r.def) : 'yard'; }

  /* ---------- look ---------- */
  function finishOf(sid, surf) {
    const sel = surf[sid] ? (surf[sid].c || surf[sid].f ? surf[sid] : { ...(surfaces.asBuilt(sid) || {}), p: surf[sid].p }) : surfaces.asBuilt(sid);
    const o = { id: sid, finish: sel ? surfaces.name(sel) : 'as it was', hex: (sel ? surfaces.swatch(sel) : surfaces.baseColor(sid)).toLowerCase() };
    if (sel && sel.f) o.sample = `${sel.f}/${sel.o}`;
    if (sel && sel.p) o.pattern = sel.p;
    if (!surf[sid]) o.asBuilt = true;
    return o;
  }
  function wallsOf(room, surf) {
    const out = [];
    for (const w of M.walls) {
      if (w.room !== room.slug || w.level !== room.level) continue;
      const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); if (len < 1.5) continue;
      const ux = (w.b[0] - w.a[0]) / len, uy = (w.b[1] - w.a[1]) / len;
      const e = { ...(surfaces.selectable(w.sid) ? finishOf(w.sid, surf) : { id: w.sid, fixed: true }), from: w.a.map(r1), to: w.b.map(r1), length: r1(len) };
      const cutIn = recess.note(w.sid, w.level); if (cutIn) e.recess = cutIn;
      const ops = [];
      for (const id of w.openings || []) {
        const o = M.openings.find((q) => q.id === id); if (!o) continue;
        const t = [[o.rect[0], o.rect[1]], [o.rect[2], o.rect[3]], [o.rect[0], o.rect[3]], [o.rect[2], o.rect[1]]].map(([x, y]) => (x - w.a[0]) * ux + (y - w.a[1]) * uy);
        const a0 = Math.max(0, Math.min(...t)), a1 = Math.min(len, Math.max(...t)); if (a1 - a0 < 0.3) continue;
        ops.push({ kind: o.kind === 'opening' ? 'open archway' : o.kind, along: [r1(a0), r1(a1)], sill: r1(o.sill - floorZ(room.level)), head: r1(o.head - floorZ(room.level)) });
      }
      if (ops.length) e.openings = ops;
      out.push(e);
    }
    // a wall id that comes in pieces is listed by its longest piece, which is also where "along" is measured
    const best = new Map(); for (const e of out) if (!best.has(e.id) || best.get(e.id).length < e.length) best.set(e.id, e);
    return out.filter((e) => best.get(e.id) === e);
  }
  function itemLine(id, p, def, W) {
    const [w, d, h] = sizeOf(def, p.s || 1), c = def.attach === 'wall' ? [p.at[0], p.at[1]] : centreOf(p, def), o = { id, name: def.label, at: [r2(c[0]), r2(c[1]), r2(def.attach === 'wall' ? p.at[2] + (def.lo[2] + def.hi[2]) / 2 * (p.s || 1) : p.at[2])], turn: Math.round(p.rz), w, d, h, on: def.attach };
    if (W && def.attach === 'surface') { const t = settler.standsOn(W, id, p, def); if (t) o.on = t.id; }
    if ((p.s || 1) !== 1) o.size = p.s;
    const role = roleOf(p.item, def); if (role !== 'yard' && role !== 'other') o.role = role;
    if (p.level || Object.keys(p.tint || {}).length) { const c = items.colours(p, def); if (Object.keys(c).length) o.colours = c; } // what the AI needs to recolour by part, or to find "the black ones"
    if (state.asBuilt.has(id)) o.asBuilt = true; else if (B.info.has(id)) o.builtIn = 'changed';
    if (def.lamp) o.lamp = true;
    if (def.recess) { const f = def.spec.fitted; o.on = 'in the wall'; o.where = settler.placeWords(W || nowW(), id); o.style = f.style; o.follow = def.spec.fit.follow; o.finish = f.finish; o.bays = Array.isArray(f.bays) ? f.bays.length : f.bays; } else if (def.spec && String(p.item).startsWith('my:')) o.invented = true;
    return o;
  }
  /** free rectangles of floor (feet), biggest first */
  function freeFloor(poly, holes, blockers, max = 4, built = null) {
    const [x0, y0, x1, y1] = bbox(poly), c = 0.5, nx = Math.min(240, Math.ceil((x1 - x0) / c)), ny = Math.min(240, Math.ceil((y1 - y0) / c));
    const g = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * c, y = y0 + (j + 0.5) * c;
      g[j * nx + i] = inPoly(x, y, poly) && !holes.some((h) => inPoly(x, y, h)) && !blockers.some((b) => inPoly(x, y, b)) && !(built && built(x, y)) ? 1 : 0;
    }
    const out = [];
    for (let n = 0; n < max; n++) {
      const hgt = new Uint16Array(nx); let best = null;
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) hgt[i] = g[j * nx + i] ? hgt[i] + 1 : 0;
        const st = [];
        for (let i = 0; i <= nx; i++) {
          const h = i < nx ? hgt[i] : 0; let start = i;
          while (st.length && st[st.length - 1][1] > h) { const [s, hh] = st.pop(), area = hh * (i - s); if (!best || area > best.area) best = { area, i0: s, i1: i, j0: j - hh + 1, j1: j + 1 }; start = s; }
          if (!st.length || st[st.length - 1][1] < h) st.push([start, h]);
        }
      }
      if (!best || (best.i1 - best.i0) * c < 2 || (best.j1 - best.j0) * c < 2) break;
      out.push([r1(x0 + best.i0 * c), r1(y0 + best.j0 * c), r1(x0 + best.i1 * c), r1(y0 + best.j1 * c)]);
      for (let j = best.j0; j < best.j1; j++) g.fill(0, j * nx + best.i0, j * nx + best.i1);
    }
    return out;
  }
  /** the built-in pieces of a room that are where they were built, one short line per kind; ids are "b:<room>:" plus the name */
  function builtIn(map, room) {
    const by = {}, gone = [];
    for (const [id, m] of B.info) {
      if (room ? m.room !== room.slug || m.level !== room.level : m.level) continue; if (/^(outlet|vent|post|gutter)$/.test(m.kind)) continue;
      const d = B.defs[id], p = B.placements.get(id), short = id.split(':').slice(2).join(':'), full = `b:${room ? room.slug : 'yard'}:${short}` === id ? short : id;
      if (map.out && map.out.has(id)) { gone.push(full); continue; } if (map.has(id) && !B.still(id, map.get(id))) continue;
      (by[m.kind] ||= []).push(`${full} ${d.attach === 'opening' ? '' : sizeOf(d).join('x') + ' '}@${r1(p.at[0])},${r1(p.at[1])}`);
    }
    const out = Object.fromEntries(Object.entries(by).map(([k, l]) => [k, l.join('; ')])); if (gone.length) out.takenOut = gone.join(', ');
    return Object.keys(out).length ? { built: out } : {};
  }
  function look(arg, W = null) { try { return lookAt(arg, W); } finally { settled(); } }
  function lookAt(arg, W) {
    arg = arg && typeof arg === 'object' ? arg : {};
    const surf = W ? W.surf : state.design.surf, map = W ? W.items : state.items(), env = W ? W.env : state.design.env;
    follow({ items: map });
    const here = viewerPlace();
    let name = String(arg.room || '').toLowerCase().trim();
    if (!name || name === 'here') name = here.room;
    const lampsOf = (g) => { const l = env.lamps[g] || {}; return { group: g, on: light.levelOf(g) > 0, level: l.level ?? 1 }; };
    const listItems = (test) => { const out = []; for (const [id, p] of map) { const def = defOf(p.item); if (def && !B.still(id, p) && test(p, def)) out.push(itemLine(id, p, def, { items: map })); } return out; };
    if (['yard', 'outside', 'garden', 'exterior'].includes(name)) {
      const things = listItems((p) => !p.level), hard = { driveway: bbox(M.drive), 'front walk': bbox(M.walk), patio: bbox(M.patio.poly), porch: bbox(M.porch.poly) };
      const blockers = [...M.footprint.feet, M.drive, M.walk, ...[...map].filter(([, p]) => !p.level && defOf(p.item) && defOf(p.item).attach === 'floor' && defOf(p.item).hi[2] > 0.3).map(([, p]) => items.corners(p, defOf(p.item), 0.3))];
      return { room: 'yard', label: 'Yard, outside of the house', level: 0, groundZ: M.grade, bounds: bbox(M.yard).map(r1), house: bbox(M.footprint.f1).map(r1), keepClear: Object.fromEntries(Object.entries(hard).map(([k, v]) => [k, v.map(r1)])),
        beds: M.beds.filter((b) => b.poly.length < 20).map((b) => bbox(b.poly).map(r1)),
        surfaces: Object.keys(M.surfaces).filter((s) => surfaces.selectable(s) && M.surfaces[s].rooms.includes('outside') && !/^(wall|ceiling|floor|cab|counter|tile|backsplash|appliances|faucet|hardware|doors|handrail|trim$)/.test(s)).map((s) => ({ ...finishOf(s, surf), what: M.surfaces[s].label })),
        items: things, ...builtIn(map, null), free: freeFloor(M.yard, [], blockers, 5), ...(problems({ items: map }, new Set(['yard'])).length ? { problems: problems({ items: map }, new Set(['yard'])).slice(0, 8) } : {}), lamps: ['yard', 'porch', 'patio'].map(lampsOf), note: 'Ground slopes a little; z of a yard item is set for you.' };
    }
    const room = findRoom(name, arg.level || here.level);
    if (!room) return { error: `Unknown room "${arg.room}". Rooms: ${rooms.map(roomId).join(', ')}, yard.` };
    const id = roomId(room), fz = room.floorZ ?? floorZ(room.level);
    const inRoom = (p, def) => p.level === room.level && roomOfPlacement(p, def) === id;
    const floorSid = Object.keys(M.surfaces).find((s) => s.startsWith('floor:') && M.surfaces[s].rooms.includes(room.slug) && surfaces.selectable(s));
    const ceilSid = Object.keys(M.surfaces).find((s) => s.startsWith('ceiling:') && M.surfaces[s].rooms.includes(room.slug) && surfaces.selectable(s));
    const others = Object.keys(M.surfaces).filter((s) => /^(cab|counter|tile|backsplash|appliances)/.test(s) && M.surfaces[s].rooms[0] === room.slug && surfaces.selectable(s));
    const blockers = [...map].filter(([k, p]) => { const d = defOf(p.item); return d && !B.still(k, p) && d.attach === 'floor' && d.hi[2] - d.lo[2] > 0.3 && inRoom(p, d); }).map(([, p]) => items.corners(p, defOf(p.item), 0.25));
    const out = { room: id, label: room.label, level: room.level, floorZ: r1(fz), ceilingHeight: r1(((room.ceiling && room.ceiling.z) || M.floors[room.level].ceiling) - fz), bounds: bbox(room.poly).map(r1), areaSqFt: Math.round(room.area) };
    if (room.poly.length > 5) out.outline = room.poly.map((p) => p.map(r1));
    out.walls = wallsOf(room, surf);
    if (floorSid) out.floor = finishOf(floorSid, surf);
    if (ceilSid) out.ceiling = finishOf(ceilSid, surf);
    if (others.length) out.otherSurfaces = others.map((s) => ({ ...finishOf(s, surf), what: M.surfaces[s].label }));
    const tops = settler.topsIn({ items: map }, room); if (tops.length) out.tops = tops;
    out.items = listItems(inRoom); Object.assign(out, builtIn(map, room));
    // 3 ft in front of every door and archway is walkway, never free floor
    for (const w of M.walls) {
      if (w.room !== room.slug || w.level !== room.level || !w.normal) continue;
      const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, ux = (w.b[0] - w.a[0]) / len, uy = (w.b[1] - w.a[1]) / len, nx = w.normal[0], ny = w.normal[1];
      for (const oid of w.openings || []) {
        const o = M.openings.find((q) => q.id === oid); if (!o || o.kind === 'window') continue;
        const t = [[o.rect[0], o.rect[1]], [o.rect[2], o.rect[3]], [o.rect[0], o.rect[3]], [o.rect[2], o.rect[1]]].map(([x, y]) => (x - w.a[0]) * ux + (y - w.a[1]) * uy);
        const a0 = Math.max(0, Math.min(...t)), a1 = Math.min(len, Math.max(...t)); if (a1 - a0 < 0.3) continue;
        const P = (al, dp) => [w.a[0] + ux * al + nx * dp, w.a[1] + uy * al + ny * dp];
        blockers.push([P(a0, -0.5), P(a1, -0.5), P(a1, 3), P(a0, 3)]);
      }
    }
    const [bx0, by0, bx1, by1] = bbox(room.poly);
    // built-in things (island, cabinets, vanity, tub, stairs) are part of the house, not items: anything standing over half a foot high counts
    const built = (x, y) => engine.floorAt(x * FT, -y * FT, fz * FT + 0.33) / FT > fz + 0.5;
    out.free = freeFloor(room.poly, room.holes || [], blockers, 4, built).map((f) => [Math.max(f[0], r1(bx0)), Math.max(f[1], r1(by0)), Math.min(f[2], r1(bx1)), Math.min(f[3], r1(by1))]);
    out.lamps = lampsOf(house.groupOf[room.slug] || 'yard');
    const bad = problems({ items: map }, new Set([id]));
    if (bad.length) out.problems = bad.slice(0, 8);
    out.design = design.brief(design.study({ items: map }, room));
    return out;
  }

  /* ---------- find ---------- */
  function find(arg) {
    arg = arg && typeof arg === 'object' ? arg : {};
    const style = STYLES[String(arg.style || '').toLowerCase()] ? String(arg.style).toLowerCase() : '', q = words(arg.words || arg.query || (style ? STYLES[style].label : '')), kind = arg.kind === 'item' || arg.kind === 'finish' ? arg.kind : '';
    if (!q.length) return { error: 'Give "words", for example {"words":"blue armchair"} or {"words":"oak floor","kind":"finish"}.' };
    const score = (text) => { const t = text.toLowerCase(); let n = 0; for (const w of q) if (t.includes(w) || (w.endsWith('s') && t.includes(w.slice(0, -1)))) n++; return n; };
    const out = {};
    if (kind !== 'finish') {
      const list = [];
      for (const [id, d] of Object.entries(catalog)) { if (d.pick === false) continue; const s = score(`${d.label} ${d.cat} ${d.note || ''} ${id.replace(/[_:]/g, ' ')} ${stylesOf(id).map((k) => STYLES[k].label).join(' ')}`); if (s && (!style || inStyle(id, style))) list.push([s, id, d]); }
      list.sort((a, b) => b[0] - a[0]);
      out.items = list.slice(0, 14).map(([, id, d]) => { const [w, dd, h] = sizeOf(d); const o = { item: id, name: d.label, kind: d.cat, w, d: dd, h, on: d.attach, where: d.where === 'out' ? 'outdoors' : 'indoors' }; if (Object.keys(d.tints || {}).length) o.colours = d.tints; if (d.lamp) o.lamp = true; if (stylesOf(id).length) o.styles = stylesOf(id); return o; });
    }
    if (kind !== 'item') {
      const fits = arg.fits && surfaces.selectable(arg.fits) ? surfaces.familiesFor(arg.fits) : null, list = [];
      for (const [f, fam] of Object.entries(surfaces.fams)) {
        if (fits && !fits.includes(f)) continue;
        for (const o of fam.options) { const s = score(`${o.label} ${fam.label} ${o.group || ''} ${f}`); if (s) list.push([s, f, fam, o]); }
      }
      list.sort((a, b) => b[0] - a[0]);
      out.finishes = list.slice(0, 14).map(([, f, fam, o]) => ({ sample: `${f}/${o.id}`, name: o.label, family: fam.label, hex: (o.swatch || o.color).toLowerCase(), fits: fam.surfaces.slice(0, 6) }));
    }
    if (!(out.items || []).length && !(out.finishes || []).length) out.note = `Nothing matches. Try one plain word (sofa, lamp, rug, oak, tile). Kinds of things: ${[...new Set(Object.values(catalog).map((d) => d.cat))].join(', ')}. For paint any "#rrggbb" works with the colour action. If the library lacks a piece, invent it.`;
    return out;
  }

  /* ---------- plan: check a list of actions on a copy ---------- */
  function workingCopy() {
    return { surf: clone(state.design.surf), items: Object.assign(new Map([...state.items()].map(([k, p]) => [k, clone(p)])), { out: new Set(state.items().out) }), specs: clone(state.design.specs), env: clone(state.design.env), refs: new Map(), go: null, touched: new Set(), notes: [] };
  }
  function sidsOf(a, W) {
    let list = a.on ?? a.surface ?? a.surfaces ?? a.id;
    if (list === undefined && a.room) list = `room:${a.room}:${a.part || 'walls'}`;
    if (list === undefined) fail('Say which surface with "on", for example "on":"wall:living:e" or "on":"room:great:walls". Call look to get ids.');
    const out = [];
    for (const raw of [].concat(list)) {
      const s = String(raw).trim();
      const m = /^room:([^:]+):(walls?|floor|ceiling)$/.exec(s);
      if (m) {
        const room = findRoom(m[1], viewerPlace().level); if (!room) fail(`Unknown room "${m[1]}". Rooms: ${rooms.map(roomId).join(', ')}.`);
        const kind = m[2].replace(/s$/, '');
        const hit = Object.keys(M.surfaces).filter((k) => surfaces.selectable(k) && (kind === 'wall' ? k.startsWith(`wall:${room.slug}:`) : k.startsWith(kind + ':') && M.surfaces[k].rooms.includes(room.slug)));
        if (!hit.length) fail(`The ${room.label.toLowerCase()} has no ${kind} that can be changed.`);
        out.push(...hit);
      } else if (s === 'all walls' || s === 'walls') out.push(...Object.keys(M.surfaces).filter((k) => k.startsWith('wall:') && surfaces.selectable(k)));
      else if (surfaces.selectable(s)) out.push(s);
      else if (M.surfaces[s]) fail(`"${s}" is fixed and cannot be changed.`);
      else { const near = Object.keys(M.surfaces).filter((k) => surfaces.selectable(k) && words(s).every((w) => k.includes(w))).slice(0, 6); fail(`Unknown surface "${s}".${near.length ? ' Did you mean: ' + near.join(', ') + '?' : ' Call look to get surface ids such as wall:living:e, floor:main, cab:kitchen, siding.'}`); }
    }
    void W;
    return [...new Set(out)];
  }
  function setSurf(W, sid, change) {
    const cur = W.surf[sid] || {}, next = { ...cur, ...change };
    if (change.c) { delete next.f; delete next.o; } else if (change.f) delete next.c;
    if (!next.p) delete next.p;
    const t = surfaces.tidy(sid, next);
    if (t === undefined) delete W.surf[sid]; else W.surf[sid] = t;
    W.touched.add('surf:' + sid);
  }
  function resolveItem(W, ref) {
    if (ref === undefined || ref === null || ref === '') fail('Give the "id" of the thing, as listed by look.');
    const s = String(ref);
    if (W.items.has(s)) return s;
    if (W.refs.has(s)) return W.refs.get(s);
    const takeUp = (id) => { if (W.items.out.has(id)) fail(`"${id}" is taken out now. Use restore to put it back, or add another piece.`); W.items.set(id, clone(B.placements.get(id))); return id; }; // from now on it is a piece of this plan
    for (const id of [s, 'b:' + s, `b:${viewerPlace().room.replace('@2', '')}:${s}`]) if (B.info.has(id)) return W.items.has(id) ? id : takeUp(id);
    const q = words(s), hits = [...W.items].filter(([id, p]) => { const d = defOf(p.item); return d && q.length && q.every((w) => `${d.label} ${id}`.toLowerCase().includes(w)); });
    if (hits.length === 1) return hits[0][0];
    if (!hits.length && q.length) { // "the pedestal sink", "toilet": the one in the room in view first
      const all = [...B.info].filter(([id, m]) => !W.items.out.has(id) && !W.items.has(id) && q.every((w) => `${m.name} ${m.kind} ${id}`.toLowerCase().includes(w))), here = viewerPlace(), near = all.filter(([, m]) => here.def && m.room === here.def.slug), kind = (l) => l.filter(([, m]) => q.includes(m.kind));
      for (const l of [near, kind(near), all, kind(all)]) if (l.length === 1) return takeUp(l[0][0]);
      const l = near.length ? near : all; if (l.length) fail(`"${s}" fits ${l.length} built-in pieces: ${l.slice(0, 8).map(([id]) => id).join(', ')}. Use one exact id.`);
    }
    fail(hits.length ? `"${s}" fits ${hits.length} things: ${hits.slice(0, 6).map(([id]) => id).join(', ')}. Use one exact id.` : `Nothing placed has the id "${s}". Call look to list ids.`);
  }
  /** a piece that is about to change: the checks no longer see it, nor what belongs to it, in its old place */
  function own(W, ref) { const id = resolveItem(W, ref); if (B.info.has(id)) { W.lift = [id, ...B.kin(id)]; follow(W, W.lift); } return id; }
  const mates = (W, id) => [...W.items.keys()].filter((k) => k.startsWith(id + '~')); // the other panels of a fence run that was swapped
  function takeOut(W, id) { W.items.delete(id); if (B.info.has(id)) W.items.out.add(id); W.touched.add('item:' + id); }
  function tintOf(def, colours, base = {}) {
    if (colours === undefined) return base;
    if (!colours || typeof colours !== 'object') fail('"colours" must be an object such as {"slot":"#rrggbb"}.');
    const slots = Object.keys(def.tints || {}), out = { ...base };
    if (def.recess && (colours.main || colours.all || colours.cabinet)) colours = { front: colours.main || colours.all || colours.cabinet, frame: colours.main || colours.all || colours.cabinet, ...Object.fromEntries(Object.entries(colours).filter(([k]) => !/^(main|all|cabinet)$/.test(k))) };
    for (const [k, v] of Object.entries(colours)) {
      const slot = slots.find((s) => s === k) || slots.find((s) => (def.tints[s] || '').toLowerCase() === String(k).toLowerCase()) || (slots.length === 1 || k === 'main' ? slots[0] : null);
      if (!slot) fail(slots.length ? `${def.label} has no colour part "${k}". Its parts: ${slots.map((s) => `${s} (${def.tints[s]})`).join(', ')}.` : `${def.label} cannot be recoloured.`);
      if (v === null || v === 'original') { delete out[slot]; continue; }
      if (!HEX.test(v)) fail(`Colours must look like "#a1b2c3"; got "${v}".`);
      out[slot] = v.toLowerCase();
    }
    return out;
  }
  function levelFor(x, y, a, W, fallback) {
    if (a.room) { const n = String(a.room).toLowerCase(); if (['yard', 'outside'].includes(n)) return { level: 0, room: null }; const r = findRoom(a.room, a.level || viewerPlace().level); if (!r) fail(`Unknown room "${a.room}". Rooms: ${rooms.map(roomId).join(', ')}, yard.`); return { level: r.level, room: r }; }
    const here = roomsAt(x, y);
    if (!here.length) return { level: 0, room: null };
    const want = a.level || fallback || viewerPlace().level || 1;
    const r = here.find((q) => q.level === want) || here[0];
    return { level: r.level, room: r };
  }
  const down = new THREE.Vector3(0, -1, 0), up = new THREE.Vector3(0, 1, 0);
  /* the walls of the house seen from the yard, each with the doors and windows in it */
  const OUTER = 'Give "x" and "y" at the wall, "room":"yard" and "height" (feet from the ground to its middle).';
  const outerWalls = M.exteriorWalls.map((s) => { const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); return { ...s, sid: 'the outside wall', out: true, openings: M.openings.filter((o) => { const x = (o.rect[0] + o.rect[2]) / 2 - s.a[0], y = (o.rect[1] + o.rect[3]) / 2 - s.a[1], t = (x * (s.b[0] - s.a[0]) + y * (s.b[1] - s.a[1])) / len; return o.level === s.level && o.rooms.includes('outside') && Math.abs(x * s.normal[0] + y * s.normal[1]) < 0.7 && t > 0 && t < len; }).map((o) => o.id) }; });
  /** a placement from the fields of an action, through the same snapping a drag uses */
  function placeAt(W, a, def, base, skipId, face) {
    const p = { ...base, at: base.at.slice() };
    if (def.attach === 'opening') fail(`${def.label} fills an opening in a wall, and openings stay where they are. It can be swapped, recoloured or removed there.`);
    if (def.attach === 'wall') {
      let seg = null, along = a.along; const outer = !a.wall && (def.where === 'out' || (def.where !== 'in' && /^(yard|outside)$/i.test(String(a.room || '')))); // on the outside of the house
      if (outer && skipId && !base.level && !(isNum(a.x) && isNum(a.y))) a = { ...a, x: isNum(a.x) ? a.x : base.at[0] + (+a.dx || 0), y: isNum(a.y) ? a.y : base.at[1] + (+a.dy || 0), height: isNum(a.height) ? a.height : base.at[2] + (def.lo[2] + def.hi[2]) / 2 * (base.s || 1) - M.grade };
      if (a.wall) {
        const segs = M.walls.filter((w) => w.sid === a.wall).map((w) => ({ ...w, len: Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) })).sort((q, r) => r.len - q.len);
        if (!segs.length) fail(`Unknown wall "${a.wall}". Wall ids look like wall:living:e; call look to list the walls of a room.`);
        seg = segs[0];
        if (isNum(a.x) && isNum(a.y)) { let bd = 1e9; for (const s of segs) { const ux = (s.b[0] - s.a[0]) / s.len, uy = (s.b[1] - s.a[1]) / s.len, t = Math.max(0, Math.min(s.len, (a.x - s.a[0]) * ux + (a.y - s.a[1]) * uy)), d = Math.hypot(s.a[0] + ux * t - a.x, s.a[1] + uy * t - a.y); if (d < bd) { bd = d; seg = s; along = t / s.len; } } }
      } else if (isNum(a.x) && isNum(a.y)) {
        const level = outer ? (+a.level === 2 || +a.height > 9.5 ? 2 : 1) : levelFor(+a.x, +a.y, a, W, base.level).level; let bd = 1e9;
        for (const s of outer ? outerWalls : M.walls) { if (s.level !== (level || 1)) continue; const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); if (len < 1) continue; const ux = (s.b[0] - s.a[0]) / len, uy = (s.b[1] - s.a[1]) / len, t = Math.max(0, Math.min(len, (a.x - s.a[0]) * ux + (a.y - s.a[1]) * uy)), d = Math.hypot(s.a[0] + ux * t - a.x, s.a[1] + uy * t - a.y); if (d < bd) { bd = d; seg = { ...s, len }; along = t / len; } }
        if (outer && (!seg || bd > 4)) fail(`x ${r1(+a.x)}, y ${r1(+a.y)} is not near an outside wall. ${OUTER}`);
        if (!seg || bd > 4) fail('That point is not near a wall. For things that hang on a wall give "wall":"wall:<room>:<n|e|s|w>", "along" (0 to 1 from the wall\'s "from" end) and "height" (feet from the floor to its middle).');
      } else if (outer) fail(`${def.label} hangs on the outside of the house. ${OUTER}`);
      else fail(`${def.label} hangs on a wall: give "wall" (an id such as wall:living:e), "along" (0 to 1 from the wall's "from" end) and "height" (feet from the floor to its middle).`);
      along = isNum(along) ? Math.max(0, Math.min(1, +along)) : 0.5;
      const s = p.s || 1, half = (def.hi[0] - def.lo[0]) * s / 2, t = Math.max(Math.min(half + 0.1, seg.len / 2), Math.min(seg.len - Math.min(half + 0.1, seg.len / 2), along * seg.len));
      const fz = floorZ(seg.out && !(+a.level === 2 && !(+a.height > 9.5)) ? 0 : seg.level), mid = isNum(a.height) ? +a.height : (seg.out && fz < 0 ? -fz : 0) + (def.wall_z ?? Math.min(5.2, (seg.z[1] - seg.z[0]) * 0.55));
      const cz = Math.max(fz + (def.hi[2] - def.lo[2]) * s / 2 + 0.1, Math.min(seg.z[1] - (def.hi[2] - def.lo[2]) * s / 2 - 0.05, fz + mid));
      const px = seg.a[0] + (seg.b[0] - seg.a[0]) / seg.len * t, py = seg.a[1] + (seg.b[1] - seg.a[1]) / seg.len * t, z = cz - (def.lo[2] + def.hi[2]) / 2 * s;
      for (const id of seg.openings || []) { const o = M.openings.find((q) => q.id === id); if (!o) continue; const ux = (seg.b[0] - seg.a[0]) / seg.len, uy = (seg.b[1] - seg.a[1]) / seg.len, ts = [[o.rect[0], o.rect[1]], [o.rect[2], o.rect[3]], [o.rect[0], o.rect[3]], [o.rect[2], o.rect[1]]].map(([x, y]) => (x - seg.a[0]) * ux + (y - seg.a[1]) * uy), a0 = Math.min(...ts), a1 = Math.max(...ts);
        if (t + half > a0 && t - half < a1 && cz + (def.hi[2] - def.lo[2]) * s / 2 > o.sill && cz - (def.hi[2] - def.lo[2]) * s / 2 < o.head && !/Window coverings/.test(def.cat)) fail(`That spot on ${seg.sid} is a ${o.kind === 'opening' ? 'open archway' : o.kind} (${r1(a0)} to ${r1(a1)} ft along, ${r1(o.sill - fz)} to ${r1(o.head - fz)} ft high). Choose another ${seg.out ? '"x", "y"' : '"along"'} or "height".`); }
      const ray = new THREE.Ray(new THREE.Vector3((px + seg.normal[0] * 1.5) * FT, z * FT + (def.lo[2] + def.hi[2]) / 2 * s * FT, -(py + seg.normal[1] * 1.5) * FT), new THREE.Vector3(-seg.normal[0], 0, seg.normal[1]).normalize());
      const q = items.locate(ray, p, def, skipId);
      if (q && (!seg.out || Math.hypot(q.at[0] - px, q.at[1] - py) < 0.6)) { q.at[2] = r2(z); q.level = seg.out ? 0 : seg.level; delete q.on; return q; }
      return { ...p, at: [r2(px), r2(py), r2(z)], rz: Math.round(Math.atan2(seg.normal[0], -seg.normal[1]) / RAD * 10) / 10, level: seg.out ? 0 : seg.level };
    }
    let x, y;
    if ((a.on !== undefined || (a.near !== undefined && def.attach === 'surface')) && def.attach !== 'ceiling') { // on a built-in top or another piece
      if (skipId && String(a.on) === skipId) fail('A piece cannot stand on itself.');
      const oid = a.on !== undefined && !settler.names(String(a.on)) ? resolveItem(W, a.on) : settler.itemHit(W, a.on), c = oid && W.items.get(oid);
      if (c && def.attach === 'floor' && !defOf(c.item).surface) fail(`${defOf(c.item).label} cannot carry things. Tables, desks, shelves, dressers, nightstands and cabinets can; give one of those as "on".`);
      const cc = c && centreOf(c, defOf(c.item)), exact = cc && (isNum(a.dx) || isNum(a.dy)) ? { x: cc[0] + (+a.dx || 0), y: cc[1] + (+a.dy || 0) } : isNum(a.x) && isNum(a.y) ? { x: +a.x, y: +a.y } : {};
      return settler.seek(W, { item: p.item, def, id: skipId, s: p.s, tint: p.tint }, { on: oid || a.on, near: a.near, side: a.side, room: a.room ? findRoom(a.room, a.level || viewerPlace().level) : null, turn: isNum(a.turn) ? +a.turn : undefined, ...exact });
    }
    const c0 = centreOf(p, def);
    if (isNum(a.x) && isNum(a.y)) { x = +a.x; y = +a.y; }
    else if (isNum(a.dx) || isNum(a.dy)) { x = c0[0] + (+a.dx || 0); y = c0[1] + (+a.dy || 0); if (!a.room && !a.level) a = { ...a, level: p.level || undefined, room: p.level ? undefined : 'yard' }; }
    else fail(`Say where: "x" and "y" in feet${def.attach === 'surface' ? ', or "on":"<id of a table or shelf>"' : ''}. Use a spot from the "free" rectangles that look returns.`);
    if (def.attach === 'surface' && a.onFloor !== true) { // over a counter, shelf or table: the nearest free spot on it
      const lv = a.room || a.level ? levelFor(x, y, a, W, base.level).level : skipId ? p.level : viewerPlace().level || 1, own = skipId && (isNum(a.dx) || isNum(a.dy)) && settler.standsOn(W, skipId, p, def), piece = { item: p.item, def, id: skipId, s: p.s, tint: p.tint }, o = { at: [x, y], turn: isNum(a.turn) ? +a.turn : skipId ? p.rz : undefined };
      const under = settler.tops.under(x, y, lv).filter((t) => t.z - floorZ(lv) < 4.5), on = [...W.items].filter(([k, c]) => { const cd = defOf(c.item); return k !== skipId && cd && cd.surface && c.level === lv && inPoly(x, y, items.corners(c, cd, 0)); }).map(([k, c]) => settler.tops.ofItem(k, c, defOf(c.item)));
      const list = own ? [own] : [...on, ...under].sort((q, r) => r.z - q.z);
      for (const t of list) { const q = settler.settle(W, piece, t, o); if (q) return q.p; }
      if (list.length) fail(`No free spot for the ${def.label.toLowerCase()} on the ${list[0].name.toLowerCase()}. Free there: ${settler.freeWords(W, list[0], skipId).join('; ') || 'nothing'}.`);
    }
    const yb = bbox(M.yard);
    if (x < yb[0] || x > yb[2] || y < yb[1] || y > yb[3]) fail(`x ${r1(x)}, y ${r1(y)} is outside the lot. The lot runs x ${yb[0]} to ${yb[2]}, y ${yb[1]} to ${yb[3]}.`);
    const { level, room } = levelFor(x, y, a, W, base.level);
    if (room && !inPoly(x, y, room.poly)) { const b = bbox(room.poly).map(r1); fail(`x ${r1(x)}, y ${r1(y)} is not inside the ${room.label.toLowerCase()}, which spans x ${b[0]} to ${b[2]}, y ${b[1]} to ${b[3]}.`); }
    if (!level && M.footprint.feet.some((f) => inPoly(x, y, f)) && !inPoly(x, y, M.patio.poly) && !inPoly(x, y, M.porch.poly) && String(a.room || '').match(/yard|outside/)) fail(`x ${r1(x)}, y ${r1(y)} is under the house, not in the yard. The house covers x ${bbox(M.footprint.f1).map(r1).join(', ')} (x0, y0, x1, y1).`);
    const fz = room ? (room.floorZ ?? floorZ(level)) : engine.gradeAt(x);
    if (def.attach === 'ceiling') {
      const q = items.locate(new THREE.Ray(new THREE.Vector3(x * FT, (fz + 3) * FT, -y * FT), up.clone()), p, def, skipId);
      if (!q) fail(`There is no ceiling above x ${r1(x)}, y ${r1(y)}. Ceiling things go inside a room, the porch or the patio.`);
      delete q.on; return q;
    }
    p.rz = face ? face(x, y, room) : p.rz;
    const [ox, oy] = originFor(x, y, p.rz, p.s || 1, def);
    const q = items.locate(new THREE.Ray(new THREE.Vector3(ox * FT, (fz + 4.6) * FT, -oy * FT), down.clone()), { ...p, at: [ox, oy, fz] }, def, skipId || '-');
    if (!q) fail(`Nothing to stand on at x ${r1(x)}, y ${r1(y)}.`);
    delete q.on;
    return q;
  }
  /** what is wrong in these rooms right now, one plain line per trouble; the AI gets it with look and after every change */
  function problems(W, roomIds, all = false) {
    follow(W);
    const out = builtTroubles(W, roomIds), seen = new Set(), still = (id, p) => { if (B.still(id, p)) return true; const b = !all && state.asBuilt.get(id); return !!b && b.item === p.item && Math.abs(b.at[0] - p.at[0]) + Math.abs(b.at[1] - p.at[1]) < 0.02 && (b.s || 1) === (p.s || 1); };
    for (const [id, p] of W.items) {
      const def = defOf(p.item); if (!def || (!p.level && still(id, p)) || !roomIds.has(roomOfPlacement(p, def))) continue;
      if (B.still(id, p)) continue;
      const tag = `${id} (${def.label})`, home = B.placements.get(id), same = new Set(); if (home) { follow(W, [id, ...B.kin(id)]); for (const m of warnings(W, id, home, B.defs[id], null)) same.add(m); follow(W); } // what was already so as built (a sink beside the door) is not news
      if (!def.flat && def.attach !== 'opening') {
        for (const q of hits(W, id, p, def)) { const k = [id, q].sort().join('|'); if (seen.has(k) || (still(id, p) && still(q, W.items.get(q)))) continue; seen.add(k); out.push(`${tag} overlaps ${q} (${defOf(W.items.get(q).item).label})`); } // two of their own things as they stand today are not news
        if (def.attach === 'floor' || !still(id, p)) for (const m of warnings(W, id, p, def, null)) if (!m.startsWith('overlaps') && !same.has(m)) out.push(`${tag} ${m.split(';')[0].split(' (room spans')[0]}`);
        const tight = def.attach === 'floor' && arranger.crowd(W, { id, p, def }); if (tight) out.push(`${tag} ${tight}`);
      }
      const fz = p.level ? floorZ(p.level) : engine.gradeAt(p.at[0]);
      if ((def.attach === 'surface' || def.attach === 'floor') && p.at[2] > fz + 0.4 && (!still(id, p) || lostTop(W, id, p, def)) && !settler.standsOn(W, id, p, def) && Math.abs(engine.floorAt(p.at[0] * FT, -p.at[1] * FT, (p.at[2] + 0.3) * FT) / FT - p.at[2]) > 0.3
        && !onOwn(W, id, p) && ![...W.items].some(([k, c]) => { const cd = k !== id && c.level === p.level && defOf(c.item); return cd && cd.surface && Math.abs(c.at[2] + topOf(cd) * (c.s || 1) - p.at[2]) < 0.3 && inPoly(p.at[0], p.at[1], items.corners(c, cd, 0.15)); })) out.push(`${tag} hangs in the air with nothing under it`);
    }
    return out;
  }
  /** a thing of today's house that stood on a built-in top which is gone now */
  function lostTop(W, id, p, def) {
    if (!house.goneSet.size || settler.standsOn(W, id, p, def)) return false;
    settler.follow(new Map()); const was = !!settler.standsOn({ items: new Map() }, id, p, def); follow(W); return was;
  }
  /** built-in pieces left without what carried them: a tap whose sink is gone, a counter with no cabinet under it */
  /** a built-in counter, sink or tap that still sits on what carried it as built, or on what took its place */
  function onOwn(W, id, p) {
    const m = B.info.get(id), b = B.placements.get(id); if (!m || p.item.split('*')[0] !== id) return false;
    return [m.on, ...(m.kind === 'faucet' ? [...B.info].filter(([, q]) => (q.with || []).includes(id)).map(([k]) => k) : [])].some((k) => { const o = k && B.placements.get(k), q = o && valueOf(W.items, k); return q && Math.abs((p.at[2] - q.at[2]) - (b.at[2] - o.at[2])) < 0.15 && inPoly(p.at[0], p.at[1], items.corners(q, defOf(q.item), 1.2)); });
  }
  function builtTroubles(W, roomIds) {
    const out = [], gone = (id) => { const p = W.items.get(id); return (W.items.out && W.items.out.has(id)) || (!!p && !B.still(id, p)); }; if (!house.goneSet.size) return out;
    const held = (at, below) => [...W.items].some(([k, q]) => { const d = defOf(q.item); if (!d || B.still(k, q) || d.attach === 'ceiling') return false; const top = q.at[2] + d.hi[2] * (q.s || 1); return Math.abs(top - below) < 0.45 && inPoly(at[0], at[1], items.corners(q, d, 0.3)); });
    for (const [id, m] of B.info) {
      const d = B.defs[id], p = B.placements.get(id); if (gone(id) || !roomIds.has(m.room === 'outside' || !m.level ? 'yard' : roomId(rooms.find((r) => r.slug === m.room && r.level === m.level) || rooms[0]))) continue;
      if (m.on && B.info.has(m.on) && gone(m.on)) { const q = W.items.get(m.on), qd = q && defOf(q.item), on = B.placements.get(m.on); if (!(qd && Math.hypot(q.at[0] - on.at[0], q.at[1] - on.at[1]) < 1 && Math.abs(q.at[2] + qd.hi[2] - on.at[2] - B.defs[m.on].hi[2]) < 0.2) && !held(p.at, p.at[2] + (m.kind === 'sink' ? d.hi[2] : 0))) out.push(`${id} (${d.label}) hangs in the air: what carried it is gone`); }
      else if (m.kind === 'counter') { const legs = legsOf(id); if (legs.length && legs.every(gone) && !legs.some((k) => { const l = B.placements.get(k); return held(l.at, p.at[2]); })) out.push(`${id} (${d.label}) hangs in the air: no cabinet is left under it`); }
    }
    return out;
  }
  const legsMemo = new Map();
  function legsOf(id) { if (!legsMemo.has(id)) { const p = B.placements.get(id), d = B.defs[id], cs = items.corners(p, d, 0.05); legsMemo.set(id, [...B.info].filter(([k, m]) => /^(basecab|vanity|island|tallcab)$/.test(m.kind) && k !== id && m.level === B.info.get(id).level && inPoly(B.placements.get(k).at[0], B.placements.get(k).at[1], cs)).map(([k]) => k)); } return legsMemo.get(id); }
  /** soft problems with a placement, told to the AI so it can fix them */
  function warnings(W, id, p, def, old) {
    const out = [];
    if (def.flat || !p.at.every(Number.isFinite) || def.attach === 'opening') return out;
    if (!settler.fits(p, def) && !(state.base(id) && old) && !(B.info.has(id.split('~')[0]) && id.includes('~'))) out.push('is outside the lot; bring it back');
    const raised = def.attach === 'floor' && settler.standsOn(W, id, p, def); // a small piece put on a counter or table
    if (def.attach !== 'floor' || raised) {
      const hit = hits(W, id, p, def, old && defOf(old.item) && Math.abs(old.at[2] - p.at[2]) < 0.02 ? items.corners(old, defOf(old.item), -0.03) : null).map((qid) => `${qid} (${defOf(W.items.get(qid).item).label})`), into = def.recess || def.attach === 'ceiling' || /Window coverings/.test(def.cat) ? '' : settler.tops.houseHit(p, def);
      if (hit.length) out.push(`overlaps ${hit.slice(0, 3).join(' and ')}`);
      if (into) out.push(`runs into ${into}; move it clear`);
      if (def.recess) { const bad = recess.trouble(p, def), before = inFront(W, id, p, def); if (bad) out.push(bad); if (before) out.push(`is blocked by ${before} (${defOf(W.items.get(before).item).label}) standing in front of it; move that or remove it`); }
      return out;
    }
    const was = old && defOf(old.item) ? items.corners(old, defOf(old.item), -0.08) : null; // what it already stood against (a table in the corner of a sectional) is not news
    const mine = items.corners(p, def, -0.08), s = p.s || 1, z0 = p.at[2] + def.lo[2] * s, z1 = p.at[2] + def.hi[2] * s;
    if (!Number.isFinite(z0 + z1 + mine[0][0] + mine[0][1])) return out;
    const hit = hits(W, id, p, def, was).map((qid) => `${qid} (${defOf(W.items.get(qid).item).label})`);
    if (hit.length) out.push(`overlaps ${hit.slice(0, 3).join(' and ')}`);
    if (p.level) {
      const room = roomsAt(p.at[0], p.at[1]).find((r) => r.level === p.level);
      if (room) {
        const outside = items.corners(p, def, -0.15).filter((c) => !reaches(room, centreOf(p, def), c)).length;
        const fz = room.floorZ ?? floorZ(room.level), under = [[p.at[0], p.at[1]], ...mine].map(([x, y]) => engine.floorAt(x * FT, -y * FT, fz * FT + 0.33) / FT - fz);
        if (Math.max(...under) > 0.5 && room.slug !== 'stairs') out.push(`stands on or in something built-in (a counter, island, cabinet, tub or step ${r1(Math.max(...under))} ft high); move it to free floor`);
        if (M.two && Math.min(...under) < -0.4 && room.slug !== 'stairs') out.push('hangs over the open stairwell; move it to solid floor');
        if (outside) out.push(`sticks through a wall of the ${room.label.toLowerCase()} (room spans ${bbox(room.poly).map(r1).join(', ')}); move it inward`);
        const [x0, y0, x1, y1] = [Math.min(...mine.map((c) => c[0])), Math.min(...mine.map((c) => c[1])), Math.max(...mine.map((c) => c[0])), Math.max(...mine.map((c) => c[1]))];
        if (z1 - z0 > 0.4) for (const o of M.openings) { if (o.level !== p.level || o.kind === 'window' || o.kind === 'garage' || !o.rooms.includes(room.slug)) continue; const g = 2.2, thinX = o.rect[2] - o.rect[0] < o.rect[3] - o.rect[1], gx = thinX ? g : 0.6, gy = thinX ? 0.6 : g; if (x1 > o.rect[0] - gx && x0 < o.rect[2] + gx && y1 > o.rect[1] - gy && y0 < o.rect[3] + gy) { /* in front of it, not beside it along the wall */ out.push(`stands in front of a ${o.kind === 'opening' ? 'walkway opening' : 'door'} at x ${r1((o.rect[0] + o.rect[2]) / 2)}, y ${r1((o.rect[1] + o.rect[3]) / 2)}; keep 3 ft clear there`); break; } }
      }
    } else if (def.attach !== 'wall') { // what hangs outside is on the house itself
      if (z1 - z0 > 0.4 && (inPoly(p.at[0], p.at[1], M.drive) || inPoly(p.at[0], p.at[1], M.walk))) out.push('stands on the driveway or front walk; keep those clear');
      if (items.corners(p, def, -0.15).some(([x, y]) => M.footprint.feet.some((f) => inPoly(x, y, f)))) out.push(`pokes into the house (the house covers ${bbox(M.footprint.f1).map(r1).join(', ')}, less the porch and patio); move it clear of the walls`);
    }
    return out;
  }
  /** a tall loose piece that stands before a built-in one, so its doors do not open */
  function inFront(W, id, p, def) {
    const q = recess.shapeOf(p, def); if (!q || def.spec.fitted.style === 'niche') return null; const { r, s } = q, zone = [[0.15, 0.05], [s.w - 0.15, 0.05], [s.w - 0.15, -1], [0.15, -1]].map(([t, d]) => recess.at(r, s.a + t, d)), z = r.z + s.z0;
    for (const [k, o] of W.items) { if (k === id || o.level !== p.level || B.still(k, o)) continue; const d = defOf(o.item); if (!d || d.attach !== 'floor' || d.flat || o.at[2] + d.hi[2] * (o.s || 1) < z + 0.9 || /chair|stool/i.test(d.label)) continue; if (polyOverlap(zone, items.corners(o, d, -0.05))) return k; }
    return null;
  }
  function polyOverlap(a, b) {
    for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length, nx = poly[j][1] - poly[i][1], ny = -(poly[j][0] - poly[i][0]);
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const q of a) { const d = q[0] * nx + q[1] * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const q of b) { const d = q[0] * nx + q[1] * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
    }
    return true;
  }
  const where = (p, def) => { const c = def.attach === 'wall' ? p.at : centreOf(p, def); return `x ${r1(c[0])}, y ${r1(c[1])}${p.level ? '' : ' (yard)'}`; };
  const AXES = ['width', 'depth', 'height'];
  const scaleOf = (v, d = 1) => (v === undefined || (v && typeof v === 'object') ? d : isNum(v) && +v >= 0.1 && +v <= 10 ? Math.max(0.25, Math.min(4, Math.round(+v * 100) / 100)) : fail('"size" is a factor from 0.25 to 4 (1 is the real size), or {"width":7,"depth":3,"height":2.5} in feet.'));
  const variant = (base, k, glow = 1) => { const n = k.map((v) => Math.round(v * 1000) / 1000); return n.every((v) => Math.abs(v - 1) < 0.004) && glow === 1 ? base : `${base}*${n.join()}${glow === 1 ? '' : ',' + Math.round(glow * 100) / 100}`; };
  /** the item id and scale of a piece brought to a width, depth or height in feet; sides not given stay as they are */
  function toSize(item, s, want) {
    const def = defOf(item), b = def.base ? catalog[def.base] : def, k = (def.k || [1, 1, 1]).map((v) => v * (s || 1));
    AXES.forEach((name, i) => {
      if (want[name] === undefined || want[name] === null) return;
      const ft = +want[name], own = b.hi[i] - b.lo[i];
      if (!(ft > 0.02 && ft <= 60)) fail(`"${name}" is feet, from 0.1 to 60; got "${want[name]}".`);
      k[i] = ft / own;
      if (k[i] < 0.1 || k[i] > 10) fail(`${b.label} is ${r1(own)} ft in ${name}; ${ft} ft would tear it out of shape. Pick another piece or invent one.`);
    });
    return { item: variant(def.base || item, k, def.glow ?? 1), s: 1 };
  }
  const sized = (a) => (a.size && typeof a.size === 'object' ? a.size : null);
  /** the turn of a new piece: what was asked, else facing the middle of its room */
  const facing = (def, a) => (x, y, room) => {
    if (isNum(a.turn)) return ((+a.turn % 360) + 360) % 360;
    if (a.turn !== undefined) fail('"turn" is degrees: 0 faces south (-y), 90 east (+x), 180 north (+y), 270 west (-x).');
    if (def.attach !== 'floor' || !room) return 0;
    const c = room.centre, dx = c[0] - x, dy = c[1] - y;
    return Math.abs(dx) < 1 && Math.abs(dy) < 1 ? 0 : (Math.round(Math.atan2(dx, -dy) / RAD / 90) * 90 + 360) % 360;
  };
  function putItem(W, id, p, def, verb) {
    p = { item: p.item, level: p.level || 0, at: p.at.map(r2), rz: Math.round((((p.rz || 0) % 360) + 360) % 360 * 10) / 10, s: p.s || 1, tint: p.tint || {} }; if (def.recess) p = recess.seat(p, def);
    const old = W.items.get(id), oldDef = old && defOf(old.item);
    const known = oldDef ? new Set(warnings(W, id, old, oldDef).filter((m) => !m.startsWith('overlaps'))) : new Set(); // what was already so before this action is not reported again
    W.items.set(id, p); if (W.items.out) W.items.out.delete(id); W.touched.add('item:' + id); follow(W, W.lift); (W.put ||= []).push(id); (W.row ||= []).push(id);
    const w = warnings(W, id, p, def, old).filter((m) => !known.has(m));
    return `ok: ${verb} ${def.label}, id ${id}, at ${where(p, def)}${def.recess ? `, ${settler.placeWords(W, id)}` : def.attach === 'wall' ? `, ${r1(p.at[2] + (def.lo[2] + def.hi[2]) / 2 * p.s - floorZ(p.level))} ft up` : `, turn ${Math.round(p.rz)}`}${w.length ? '. WARNING: ' + w.join('; ') + '. Fix it with a move unless it is meant.' : ''}`;
  }
  let counter = 0;
  const newId = (W, item) => { let id; do { id = `${item.replace(/^(my|kit|b):/, '')}~c${(++counter).toString(36)}${Math.random().toString(36).slice(2, 4)}`; } while (W.items.has(id) || state.base(id)); return id; };

  /** a library id, or plain words for one ("walnut vanity"): the best match by name, of the kinds given first */
  /** a piece named in plain words ("walnut vanity"): with kinds, the best match among pieces of that kind and nearest in width */
  const SAME = { refrigerator: 'fridge', lavatory: 'sink', basin: 'sink', tap: 'faucet', pull: 'towelbar', cabinet: 'cab', cabinets: 'cab', stove: 'range', bathtub: 'tub', commode: 'toilet' };
  function byWords(text, kinds = [], wide = 0, at = '') {
    if (typeof text !== 'string' || catalog[text] || defOf(text)) return text; const q = words(text).filter((w) => !/^(the|an|new|with|for|and|in|inch|inches|style)$/.test(w)).map((w) => SAME[w] || w); if (!q.length) return text; let top = null;
    for (const [id, d] of Object.entries(catalog)) {
      if (d.pick === false || /_bare$/.test(id)) continue; const kin = kinds.includes(d.role), t = `${d.label} ${d.cat} ${d.role || ''} ${stylesOf(id).map((k) => STYLES[k].label).join(' ')}`.toLowerCase(), n = q.filter((w) => t.includes(w)).length;
      if (n < q.length && !(kin && n)) continue; // of the same kind most words are enough; the answer names what was taken
      const v = n * 10 + (kin ? 20 - kinds.indexOf(d.role) * 4 : 0) - (at && kin && (d.attach === 'surface') !== (at === 'surface') ? 15 : 0) - (wide ? Math.min(6, Math.abs(d.hi[0] - d.lo[0] - wide) * 2) : 0) - d.label.length / 100; if (!top || v > top.v) top = { id, v };
    }
    return top ? top.id : text;
  }
  /** a sink taken out and a vanity added in one go: the new piece takes the place that was left */
  function vacant(W, def, room) {
    const kinds = def.role && (KIN_KINDS[def.role] || [def.role]); if (!kinds) return null; const low = (d) => (d.attach === 'floor' || d.attach === 'wall' ? 'w' : d.attach), here = room || viewerPlace().def;
    return [...W.items.out].filter((id) => B.info.has(id) && kinds.includes(B.info.get(id).kind) && low(B.defs[id]) === low(def) && here && B.info.get(id).room === here.slug && B.info.get(id).level === here.level && !W.items.has(id)).sort((a, b) => kinds.indexOf(B.info.get(a).kind) - kinds.indexOf(B.info.get(b).kind))[0] || null;
  }
  const libraryItem = (id) => { if (typeof id !== 'string' || !id) fail('Give "item": a library id from the LIBRARY list or from find.'); const d = defOf(id); if (!d || (d.pick === false && !(d.base && catalog[d.base].pick !== false))) fail(`The library has no item "${id}". Use find to get exact item ids, or invent the piece.`); return d; };
  function keepSpec(W, item) { const k = baseItem(item), d = catalog[k]; if (k.startsWith('my:') && !W.specs[k] && d && d.spec) { W.specs[k] = clone(kit.slim(d.spec)); W.touched.add('spec:' + k); } }
  /* ---------- pieces built into a wall ---------- */
  const FIT_NAMES = { shoes: 'Built-in shoe cabinet', drawers: 'Built-in drawers', doors: 'Built-in cabinet', open: 'Built-in shelves', mixed: 'Built-in cabinets', niche: 'Wall niche' };
  const styleWord = (t) => { const q = String(t || '').toLowerCase(); return !q ? '' : /shoe/.test(q) ? 'shoes' : /drawer/.test(q) ? 'drawers' : /niche|alcove/.test(q) ? 'niche' : /mix|bench|combi/.test(q) ? 'mixed' : /open|shel|book|cubb|display/.test(q) ? 'open' : /door|cabinet|cupboard|closet|locker|ward/.test(q) ? 'doors' : fail(`Unknown style "${t}". Styles: ${kit.FITTED_KINDS.join(', ')}.`); };
  const followWord = (t) => { const q = String(t || '').toLowerCase(); return !q ? undefined : /step/.test(q) ? 'steps' : /flat|level|square|straight/.test(q) ? 'flat' : /stair|slope|angle|slant/.test(q) ? 'stairs' : fail('"follow" is "stairs" (the top runs along the slope), "steps" (steps down with it) or "flat".'); };
  /** one call for a new built-in piece, a change to one, and a loose piece that goes into the wall */
  /** when the place is left open: how many things hang on or stand at that part of a wall; a shower wall is for niches */
  function busyAt(W, id0, style) {
    const seen = new Map(); return (r, t0, t1, z0, z1) => {
      if (!seen.has(r)) { const l = []; for (const [id, p] of W.items) { const def = !B.info.has(id) && id !== id0 && p.level === r.level && defOf(p.item); if (!def || Math.hypot(p.at[0] - r.o[0], p.at[1] - r.o[1]) > r.len + 6) continue; const c = items.corners(p, def), T = c.map((q) => recess.along(r, q)), D = c.map((q) => (q[0] - r.o[0]) * r.n[0] + (q[1] - r.o[1]) * r.n[1]); if (Math.max(...D) < 0 || Math.min(...D) > 0.9 || def.flat) continue; const s = p.s || 1; l.push([Math.min(...T), Math.max(...T), p.at[2] + def.lo[2] * s - r.z, p.at[2] + def.hi[2] * s - r.z]); }
        if (style !== 'niche') for (const m of B.info.values()) if (m.box && m.level === r.level && /^(shower|tub|showerdoor)$/.test(m.kind)) { const b = m.box, c = [[b[0], b[1]], [b[3], b[4]], [b[0], b[4]], [b[3], b[1]]], T = c.map((q) => recess.along(r, q)), D = c.map((q) => (q[0] - r.o[0]) * r.n[0] + (q[1] - r.o[1]) * r.n[1]); if (Math.max(...D) > 0 && Math.min(...D) < 2) l.push([Math.min(...T), Math.max(...T), 0, 9]); }
        seen.set(r, l); }
      return seen.get(r).filter((q) => q[0] < t1 && q[1] > t0 && q[2] < z1 && q[3] > z0).length;
    };
  }
  function buildIn(W, a) {
    const id0 = a.id !== undefined ? own(W, a.id) : null, cur = id0 && W.items.get(id0), old = cur && defOf(cur.item), was = old && old.recess ? recess.shapeOf(cur, old) : null, lib = a.item !== undefined ? libraryItem(byWords(a.item, ['fitted'])) : null;
    if (old && !old.recess && (B.info.has(id0) || old.attach !== 'floor')) fail(`${old.label} cannot go into a wall as it is. Remove it, or give build_in without "id".`);
    if (lib && !lib.recess) fail(`${lib.label} is a loose piece. For something in the wall leave "item" out and give "style".`);
    const f0 = lib ? lib.spec.fitted : was ? old.spec.fitted : {}, say = (k, lo, hi, d) => (a[k] === undefined || a[k] === null ? d : isNum(a[k]) && +a[k] >= lo && +a[k] <= hi ? +a[k] : fail(`"${k}" is feet, ${lo} to ${hi}; got "${a[k]}".`)), ft = (v) => (v === undefined ? undefined : v / FT);
    const style = styleWord(a.style) || f0.style || (old && /shoe/i.test(old.label) ? 'shoes' : old && /book|shel/i.test(old.label) ? 'open' : old && /dresser|drawer|chest/i.test(old.label) ? 'drawers' : 'doors'), box = old && !was ? sizeOf(old, cur.s || 1) : null, high = (top) => Math.max(...top.map((q) => q[1]));
    const word = String(a.under || a.near || a.wall || '').toLowerCase(), under = !was && (/stair/.test(word) || (lib && /^kit:fit_stair/.test(a.item) && !a.wall && a.near === undefined)); let runs, near, t, room = a.room ? findRoom(a.room, a.level || viewerPlace().level) || fail(`Unknown room "${a.room}". Rooms: ${rooms.map(roomId).join(', ')}.`) : null;
    const here = viewerPlace(), wallOf = (w) => { const l = recess.runs.filter((r) => r.sid === w); if (!l.length) fail(M.walls.some((q) => q.sid === w) ? `${w} cannot be cut into; it belongs to the stairs.` : `Unknown wall "${w}". Call look to list the walls of a room.`); return l; };
    if (a.wall && !/stair/.test(String(a.wall).replace(/^wall:.*/, ''))) runs = wallOf(String(a.wall));
    else if (was && a.room === undefined && !(isNum(a.x) && isNum(a.y))) runs = [was.r];
    else if (under) { const all = recess.stairRuns(); runs = all.filter((r) => (room || here.def) === r.room); if (!runs.length && room) fail(`No wall of the ${room.label.toLowerCase()} has the space under the stairs behind it. Walls that do: ${[...new Set(all.map((r) => r.sid))].join(', ')}.`); runs = (runs.length ? runs : all).slice(0, 1); if (!runs.length) fail('There is no space under the stairs to build into.'); }
    if (isNum(a.x) && isNum(a.y)) near = [+a.x, +a.y];
    else if (a.near !== undefined && !/stair/.test(word)) { const k = resolveItem(W, a.near), q = W.items.get(k), d = defOf(q.item); near = midOf(q, d); }
    else if (cur && !was) near = centreOf(cur, old);
    if (!runs) { const lv = near ? (cur ? cur.level : a.level || here.level || 1) : 0; runs = near ? recess.runs.filter((r) => r.level === lv && (!room || r.room === room)).map((r) => ({ r, d: Math.hypot(Math.max(0, -recess.along(r, near), recess.along(r, near) - r.len), (r.o[0] - near[0]) * r.n[0] + (r.o[1] - near[1]) * r.n[1]), front: (near[0] - r.o[0]) * r.n[0] + (near[1] - r.o[1]) * r.n[1] > -0.3 })).filter((q) => q.front && q.d < 4).sort((p, q) => p.d - q.d).slice(0, cur ? 1 : 2).map((q) => q.r) : recess.runsOf(room || here.def); if (!runs.length) fail(near ? 'No wall is near that spot.' : 'Say where: "wall" (an id from look), "under":"stairs", or "room".'); }
    if (cur && !was && runs.length === 1 && a.wall === undefined) near = [near[0], near[1]];
    const r0 = runs[0]; // where along the wall
    if (a.along !== undefined) t = isNum(a.along) && +a.along >= 0 && +a.along <= 1 ? +a.along * r0.len : fail('"along" is 0 to 1 from the wall\'s "from" end.');
    else if (was && runs[0] === was.r) { t = was.s.a + was.s.w / 2; if (near) t = recess.along(was.r, near); if (isNum(a.dx) || isNum(a.dy)) t += (+a.dx || 0) * was.r.u[0] + (+a.dy || 0) * was.r.u[1]; }
    const side = String(a.side || '').toLowerCase(); if (/left|right|cent/.test(side)) { const lr = side === 'left' ? -1 : side === 'right' ? 1 : 0; t = lr ? (lr * r0.right > 0 ? r0.len : 0) : r0.len / 2; if (was && a.by !== undefined && lr) t = was.s.a + was.s.w / 2 + lr * r0.right * (+a.by || 0); }
    const keepFit = was ? old.spec.fit : {}, follow = followWord(a.follow) || (was ? (was.r === r0 ? keepFit.follow : undefined) : undefined) || (lib && /_steps/.test(a.item) ? 'steps' : undefined);
    const w = say('width', 1, 12, was ? was.s.w : lib && !under ? ft(f0.w) : box && a.width === undefined ? Math.max(1, box[0]) : undefined), z0 = say('bottom', 0, 7, was ? was.s.z0 : lib ? ft(f0.z0) : undefined);
    let h = say('height', 0.5, 9, undefined); if (h === undefined) { if (was) h = keepFit.cap !== undefined ? keepFit.cap - was.s.z0 : keepFit.follow === 'flat' || follow === 'flat' ? high(was.s.top) - was.s.z0 : undefined; else if (lib && !under) h = high(f0.top) / FT - ft(f0.z0); else if (box && box[2] >= 0.5) h = box[2]; }
    const d = say('depth', 0.23, 3.6, was ? was.s.d : lib ? undefined : box ? undefined : undefined), through = a.through === true || (a.through !== false && !!keepFit.through && was && was.r === r0);
    const oldBays = Array.isArray(f0.bays) || typeof f0.bays === 'number' ? f0.bays : undefined; let bays = a.bays === undefined ? (a.style !== undefined && styleWord(a.style) !== f0.style && Array.isArray(oldBays) ? undefined : oldBays) : isNum(a.bays) && +a.bays >= 1 && +a.bays <= 24 ? Math.round(+a.bays) : Array.isArray(a.bays) && a.bays.length && a.bays.length <= 24 ? a.bays.map((b) => (isNum(b) ? { w: +b * FT } : typeof b === 'string' ? { w: 1, kind: b } : b && typeof b === 'object' ? { w: (isNum(b.width ?? b.w) ? +(b.width ?? b.w) : 1) * FT, kind: b.kind } : fail('"bays" is a number, or a list such as [{"width":2,"kind":"doors"}].'))) : fail('"bays" is how many, 1 to 24, or a list from left to right such as [{"width":2,"kind":"drawers"},{"width":3,"kind":"bench"}].');
    if (Array.isArray(bays) && style !== 'niche' && a.bays !== undefined && !a.style) { /* bays may mix kinds under any style */ }
    let q; const wish = { runs, t, near: t === undefined ? near : undefined, w, h, z0, d, style, follow, bays, through, under, busy: busyAt(W, id0, style) };
    if (was && a.width === undefined && a.depth === undefined && a.height === undefined && a.along === undefined && a.wall === undefined && !near && !side && a.dx === undefined && a.dy === undefined && a.follow === undefined && a.bays === undefined && a.bottom === undefined && follow !== 'steps') q = { r: was.r, s: was.s, follow: keepFit.follow, cap: keepFit.cap, at: cur.at, rz: cur.rz, level: cur.level, same: true }; // only its look changes: it stays exactly as it is
    else q = recess.fit(wish);
    const { r, s } = q, look = {}; for (const k of ['door', 'pull', 'shelves', 'light', 'gloss', 'cushion', 'shoes', 'finish', 'lap', 'seat', 'front', 'frame', 'inside', 'metal']) { if (f0[k] !== undefined) look[k] = f0[k]; if (a[k] !== undefined && !['front', 'frame', 'inside', 'metal', 'seat', 'lap'].includes(k)) look[k] = a[k]; }
    if (look.finish === 'paint' || look.finish === 'painted') look.finish = 'wall'; if (a.finish !== undefined && !Object.hasOwn(kit.FITTED_FINISHES, look.finish)) fail(`"finish" is one of ${Object.keys(kit.FITTED_FINISHES).join(', ')} (wall = the colour of the wall); any other colour goes in "colours".`);
    if (a.finish !== undefined) for (const k of ['front', 'frame', 'inside', 'metal', 'door', 'pull']) if (a[k] === undefined) delete look[k];
    if (look.finish === 'wall') look.wall = finishOf(r.sid, W.surf).hex;
    const m = (v) => Math.round(v * FT * 1e4) / 1e4, spec = { name: String(a.name || (was && !lib && (a.style === undefined || style === f0.style) ? old.label : lib && a.style === undefined ? lib.label.replace(/, \d+ ft$/, '') : FIT_NAMES[style])).slice(0, 60), fitted: { ...look, w: m(s.w), d: m(s.d), z0: m(s.z0), style, ...(bays !== undefined ? { bays } : {}), top: s.top.map((v) => v.map(m)) }, colours: {}, fit: { follow: q.follow, ...(q.cap !== undefined ? { cap: q.cap } : {}), ...(through ? { through: true } : {}) } };
    let clean; try { ({ spec: clean } = pieceSpec(spec)); } catch (e) { fail(`The piece could not be built: ${String(e.message || e).slice(0, 160)}`); }
    let sid = was && JSON.stringify(kit.slim(old.spec)) === JSON.stringify(kit.slim(clean)) ? baseItem(cur.item) : null;
    if (!sid) { sid = `my:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; registerSpec(sid, clean); }
    const def = defOf(sid), id = id0 || newId(W, 'my:builtin'); keepSpec(W, sid); if (a.ref) W.refs.set(String(a.ref), id);
    const own0 = cur && !was && !lib && a.finish === undefined ? { ...((old.spec || {}).colours || {}), ...(cur.tint || {}) } : {}, hue = own0.main || own0.body || own0.front || own0.wood, asked = a.colours ?? a.colors ?? (hue ? { front: hue, frame: hue } : undefined), // a loose piece takes its colour along
      tint = tintOf(def, asked && typeof asked === 'object' && was ? Object.fromEntries(Object.entries(asked)) : asked, was && !lib && a.finish === undefined ? Object.fromEntries(Object.entries(cur.tint || {}).filter(([k]) => def.tints[k])) : {});
    const ride = cur && !was ? riders(W, id, cur, old) : [], line = putItem(W, id, { item: sid, level: q.level, at: q.at, rz: q.rz, s: 1, tint }, def, was ? 'changed' : cur ? `built ${old.label} into the wall as` : 'built in');
    if (was && baseItem(cur.item) !== sid && ![...W.items.values()].some((p) => baseItem(p.item) === baseItem(cur.item))) { delete W.specs[baseItem(cur.item)]; W.touched.add('spec:' + baseItem(cur.item)); } // the old shape is not kept in the design; undo brings it back
    const more = [];
    if (was && !q.same) more.push(carry(W, id, cur, old).replace(/^\. /, '')); if (ride.length) more.push(`WARNING: ${ride.join(', ')} stood on the old piece; move or remove them`);
    if (!q.same) { const wide = w !== undefined && Math.abs(w - s.w) > 0.1, over = s.d - (q.room && !through ? s.d : Math.min(...[0.1, 0.5, 0.9].map((k) => recess.col(r, s.a + s.w * k).lim)));
      if (wide) more.push(`FACT: made ${r1(s.w)} ft wide to fit`); if (t !== undefined && Math.abs(s.a + s.w / 2 - t) > 0.4 && !side) more.push(`FACT: the nearest place that fits is ${r1(Math.abs(s.a + s.w / 2 - t))} ft from where you asked`);
      if (q.room && !through && s.d < USUAL[style][3] - 0.1) more.push(`FACT: the wall there is thin, so it is ${r1(s.d)} ft deep; deeper takes space from the ${q.room.label.toLowerCase()} and needs the user's yes ("through":true)`);
      if (a.light && !clean.parts.some((v) => v.c === 'light')) more.push('FACT: only open shelves and niches carry a light; there is none in this one'); if (through && over > 0.05) more.push(`FACT: it takes ${r1(over)} ft from the ${q.room ? q.room.label.toLowerCase() : 'space'} behind`); if (!was) more.push('Structure, wiring and pipes in the wall need a builder\'s check (say so in one short sentence)'); }
    return [line, ...more.filter(Boolean)].join('. ');
  }
  /** ids of the things standing on a piece */
  function riders(W, id, p, def) {
    const out = [], s = p.s || 1, top = p.at[2] + topOf(def) * s, cs = items.corners(p, def, 0.1);
    if (!def.surface) return out;
    for (const [k, q] of W.items) { if (k === id || q.level !== p.level || Math.abs(q.at[2] - top) > 0.2) continue; const d = defOf(q.item); if (d && (d.attach === 'surface' || d.attach === 'floor') && inPoly(q.at[0], q.at[1], cs)) out.push(k); }
    return out;
  }
  /** what belongs to a built-in piece goes with it: the tap with the sink, the free counter with its cabinet, and what stands on them */
  function carryKin(W, id, old, oldDef) {
    if (!B.info.has(id)) return ''; const p = W.items.get(id), def = defOf(p.item), a = (p.rz - old.rz) * RAD, oc = midOf(old, oldDef), c = midOf(p, def), dz = p.at[2] - old.at[2], up = p.at[2] + def.hi[2] * (p.s || 1) - old.at[2] - oldDef.hi[2] * (old.s || 1), k3 = [0, 1].map((i) => (def.hi[i] - def.lo[i]) * (p.s || 1) / Math.max(0.05, (oldDef.hi[i] - oldDef.lo[i]) * (old.s || 1))); let n = 0;
    const list = [...B.kin(id), ...mates(W, id)].filter((k) => !W.items.out.has(k)); if (Math.hypot(oc[0] - c[0], oc[1] - c[1]) < 0.05 && Math.abs(a) < 0.01 && Math.abs(up) < 0.05 && k3.every((v) => Math.abs(v - 1) < 0.02)) return '';
    for (const k of list) {
      const q = W.items.get(k) || clone(B.placements.get(k)), d = defOf(q.item), m = midOf(q, d), r = -old.rz * RAD, dx = m[0] - oc[0], dy = m[1] - oc[1], lx = (dx * Math.cos(r) - dy * Math.sin(r)) * k3[0], ly = (dx * Math.sin(r) + dy * Math.cos(r)) * k3[1], t = p.rz * RAD, rz = Math.round((((q.rz + p.rz - old.rz) % 360) + 360) % 360 * 10) / 10, high = q.at[2] + d.hi[2] * (q.s || 1) > old.at[2] + oldDef.hi[2] * (old.s || 1) - 0.1;
      const wide = d.role === 'counter' && k3.some((v) => Math.abs(v - 1) > 0.02), item = wide ? variant(d.base || q.item, (d.k || [1, 1, 1]).map((v, i) => (i < 2 ? v * k3[i] : v)), d.glow ?? 1) : q.item, nd = defOf(item), x = c[0] + lx * Math.cos(t) - ly * Math.sin(t), y = c[1] + lx * Math.sin(t) + ly * Math.cos(t), o = nd.attach === 'wall' ? [x, y] : originFor(x, y, rz, q.s || 1, nd);
      W.items.set(k, { ...q, item, rz, level: p.level, at: [o[0], o[1], q.at[2] + (high ? up : dz)].map(r2) }); W.touched.add('item:' + k); n++; carry(W, k, q, d, true);
    }
    return n ? `. What belongs to it went along: ${list.slice(0, 5).map((k) => defOf(W.items.get(k).item).label.toLowerCase()).join(', ')}` : '';
  }
  const midOf = (p, d) => (d.attach === 'wall' || d.attach === 'opening' ? [p.at[0], p.at[1]] : centreOf(p, d));
  /** what stood on a piece goes along when the piece moves, turns, grows or is swapped */
  function carry(W, id, old, oldDef, alone = false) {
    const on = riders(W, id, old, oldDef).filter((k) => !B.info.has(k)), more = alone ? '' : carryKin(W, id, old, oldDef), p = W.items.get(id), def = defOf(p.item); if (!on.length) return more;
    if (!def.surface) return `${more}. WARNING: ${on.join(', ')} stood on the old piece and this one carries nothing; move or remove them`;
    const a = -old.rz * RAD, b = p.rz * RAD, os = old.s || 1, s = p.s || 1, oc = centreOf(old, oldDef), c = centreOf(p, def), half = (d, i, k) => Math.max(0.1, (d.hi[i] - d.lo[i]) / 2 * k);
    for (const k of on) {
      const q = W.items.get(k), dx = q.at[0] - oc[0], dy = q.at[1] - oc[1], lx = (dx * Math.cos(a) - dy * Math.sin(a)) / half(oldDef, 0, os) * half(def, 0, s), ly = (dx * Math.sin(a) + dy * Math.cos(a)) / half(oldDef, 1, os) * half(def, 1, s);
      W.items.set(k, { ...q, at: [c[0] + lx * Math.cos(b) - ly * Math.sin(b), c[1] + lx * Math.sin(b) + ly * Math.cos(b), p.at[2] + topOf(def) * s].map(r2), rz: Math.round((((q.rz + p.rz - old.rz) % 360) + 360) % 360 * 10) / 10 }); W.touched.add('item:' + k);
    }
    return `${more}. ${on.length} thing${on.length > 1 ? 's' : ''} standing on it went along`;
  }
  /** a piece that changed size or kind keeps its middle, or its back when that stood against a wall, and is eased out of walls */
  function refit(W, id, cur, def, next, nd) {
    if (nd.attach !== 'floor' && nd.attach !== 'surface') return next;
    const c = centreOf(cur, def), t = cur.rz, room = cur.level ? items.roomOf(cur, def).def : null, back = [-Math.sin(t * RAD), Math.cos(t * RAD)], d0 = (def.hi[1] - def.lo[1]) * (cur.s || 1) / 2, d1 = (nd.hi[1] - nd.lo[1]) * (next.s || 1) / 2;
    const put = (x, y) => { const [ox, oy] = originFor(x, y, t, next.s || 1, nd); return { ...next, at: [ox, oy, cur.at[2]] }; };
    const atWall = room && !inPoly(c[0] + back[0] * (d0 + 0.45), c[1] + back[1] * (d0 + 0.45), room.poly), x = c[0] + (atWall ? back[0] * (d0 - d1) : 0), y = c[1] + (atWall ? back[1] * (d0 - d1) : 0), first = put(x, y);
    if (nd.attach === 'surface') { const t = settler.standsOn(W, id, cur, def), q = t && settler.settle(W, { item: next.item, def: nd, id, s: next.s, tint: next.tint }, t, { at: centreOf(first, nd), turn: cur.rz }); return q ? q.p : first; } // stays on its counter, clear of its neighbours
    if (nd.attach !== 'floor' || nd.flat || !room) return first;
    const known = new Set(warnings(W, id, cur, def, cur)), bad = (p) => warnings(W, id, p, nd, cur).filter((m) => !known.has(m)).length; // what was already so (a sofa by the archway) does not push it around
    if (!bad(first)) return first;
    for (const r of [0.25, 0.5, 0.8, 1.2, 1.7, 2.3, 3]) for (let i = 0; i < 12; i++) { const q = put(x + Math.cos(i * 30 * RAD) * r, y + Math.sin(i * 30 * RAD) * r); if (!bad(q)) return q; }
    return first;
  }
  /** what stands right beside a piece (nightstands, side tables, lamps) steps aside when the piece grows wider, and follows when it shrinks */
  function makeRoom(W, id, cur, def, nd, s) {
    const w0 = (def.hi[0] - def.lo[0]) * (cur.s || 1) / 2, d0 = (def.hi[1] - def.lo[1]) * (cur.s || 1) / 2, by = (nd.hi[0] - nd.lo[0]) * (s || 1) / 2 - w0, c = centreOf(cur, def), u = [Math.cos(cur.rz * RAD), Math.sin(cur.rz * RAD)]; let n = 0;
    if (def.attach !== 'floor' || def.flat || Math.abs(by) < 0.05) return 0;
    for (const [k, q] of [...W.items]) {
      const qd = defOf(q.item); if (k === id || !qd || qd.attach !== 'floor' || qd.flat || q.level !== cur.level || !['night', 'side', 'floorlamp', 'plant'].includes(roleOf(q.item, qd))) continue;
      const cs = items.corners(q, qd), al = cs.map((p) => (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1]), dp = cs.map((p) => -(p[0] - c[0]) * u[1] + (p[1] - c[1]) * u[0]), side = al[0] + al[2] > 0 ? 1 : -1, gap = side > 0 ? Math.min(...al) - w0 : -w0 - Math.max(...al);
      if (gap < -0.2 || gap > 1.2 || Math.min(...dp) > d0 || Math.max(...dp) < -d0) continue;
      const p = { ...q, at: [r2(q.at[0] + u[0] * by * side), r2(q.at[1] + u[1] * by * side), q.at[2]] };
      if (warnings(W, k, p, qd, q).some((m) => !m.startsWith('overlaps ' + id))) continue;
      W.items.set(k, p); W.touched.add('item:' + k); carry(W, k, q, qd); n++;
    }
    return n;
  }
  /* ---------- another piece in the place of a built-in one ---------- */
  /** keeps the wall, the middle and the opening; takes out what the new piece brings itself; slides and slims it when the room is tight */
  function swapBuilt(W, id, item, { tint = {}, want = null, size } = {}) {
    let cur = W.items.get(id), old = defOf(cur.item), nd = defOf(item); const home = B.placements.get(id), hd = home && B.defs[id], info = B.info.get(id);
    if (nd.attach === 'floor' && old.attach === 'surface' && nd.role === 'vanity' && info && info.on && /vanity/.test((B.info.get(info.on) || {}).kind)) { const k = own(W, info.on); return swapBuilt(W, k, item, { tint, want, size }); } // a sink in a vanity: the whole vanity
    const mid = midOf(cur, old), hm = home && midOf(home, hd), stayed = home && cur.level === home.level && Math.abs(((cur.rz - home.rz) % 360 + 540) % 360 - 180) < 2 && Math.hypot(mid[0] - hm[0], mid[1] - hm[1]) < 1.6, slot = stayed ? { p: home, d: hd } : { p: cur, d: old }; // the place as built, however often it is swapped
    const s0 = slot.p.s || 1, W0 = (slot.d.hi[0] - slot.d.lo[0]) * s0, D0 = (slot.d.hi[1] - slot.d.lo[1]) * s0, H0 = (slot.d.hi[2] - slot.d.lo[2]) * s0, rz = slot.p.rz, back = [-Math.sin(rz * RAD), Math.cos(rz * RAD)], along = [Math.cos(rz * RAD), Math.sin(rz * RAD)], fz = slot.p.level ? floorZ(slot.p.level) : slot.p.at[2];
    let p = null, note = ''; for (const k of mates(W, id)) takeOut(W, k);
    if (nd.attach === 'opening' || slot.d.attach === 'opening') {
      if (nd.attach !== slot.d.attach) fail(`${old.label} ${slot.d.attach === 'opening' ? 'fills an opening in the wall; only another door or window fits there' : 'does not stand in an opening'}. Try find with "door" or "window".`);
      const fam = (r) => (/window|blind/.test(r) ? 'w' : r === 'garagedoor' ? 'g' : 'd'); if (nd.role && slot.d.role && fam(nd.role) !== fam(slot.d.role)) fail(`${nd.label} does not fit the opening of ${old.label}. The kind and size of openings are fixed.`);
      const o = (home && B.openingOf(id)) || { at: slot.p.at, w: W0, h: H0 }, box = [nd.hi[0] - nd.lo[0], nd.hi[2] - nd.lo[2]], nat = nd.spec && nd.spec.size && box.every((v, i) => Math.abs(v * FT / nd.spec.size[i ? 1 : 0] - 1) < 0.25) ? [nd.spec.size[0] / FT, nd.spec.size[1] / FT] : box;
      p = { ...slot.p, item: variant(nd.base || item, [o.w / nat[0], 1, o.h / nat[1]]), at: o.at.slice(), s: 1, tint };
    } else {
      const over = stayed && [...B.info].find(([k, m]) => m.kind === 'counter' && !W.items.out.has(k) && !/^(vanity|island)$/.test(info.kind) && inPoly(hm[0], hm[1], items.corners(B.placements.get(k), B.defs[k], 0.1)) && Math.abs(B.placements.get(k).at[2] - home.at[2] - H0) < 0.35); // a counter that stays above it
      if (over && catalog[`${item}_bare`]) { item = `${item}_bare`; nd = defOf(item); }
      const low = (d) => d.attach === 'floor'; let base = item, bs = 1; if (want) { ({ item: base } = toSize(item, 1, want)); nd = defOf(base); } else bs = scaleOf(size);
      const rule = want || bs !== 1 ? 'asked' : widthRule(nd.role) && widthRule(nd.role) === widthRule(slot.d.role) ? widthRule(nd.role) : widthRule(nd.role) === 'gap' ? 'gap' : '', k0 = (nd.k || [1, 1, 1]).map((v) => v * bs), w1 = (nd.hi[0] - nd.lo[0]) * bs, d1 = (nd.hi[1] - nd.lo[1]) * bs, h1 = (nd.hi[2] - nd.lo[2]) * bs;
      if (nd.attach === 'ceiling' || slot.d.attach === 'ceiling') { if (nd.attach !== slot.d.attach) fail(`${nd.label} goes on the ${nd.attach}, ${old.label} on the ${slot.d.attach}. Remove one and add the other instead.`); p = { ...slot.p, item: base, s: bs, tint, at: slot.p.at.slice() }; }
      else if (nd.attach === 'surface' || slot.d.attach === 'surface') {
        if (nd.attach !== 'surface' && !(low(nd) === low(slot.d))) fail(`${old.label} sits in a counter; ${nd.label} ${low(nd) ? 'stands on the floor' : 'hangs on a wall'}. Swap the cabinet or vanity under it, or remove one and add the other.`);
        if (slot.d.attach !== 'surface') fail(`${nd.label} needs a counter to sit on, and ${old.label} stands ${low(slot.d) ? 'on the floor' : 'on the wall'}. A vanity brings its own counter and sink.`);
        const on = info && info.on && !W.items.out.has(info.on) && valueOf(W.items, info.on), od = on && defOf(on.item), rim = slot.p.at[2] + (slot.d.role === 'sink' ? slot.d.hi[2] * s0 : 0), near = settler.tops.under(...midOf(slot.p, slot.d), slot.p.level).filter((t) => Math.abs(t.z - rim) < 0.3).sort((a, b) => Math.abs(a.z - rim) - Math.abs(b.z - rim))[0], z = near ? near.z : on && od.role !== 'counter' ? on.at[2] + topOf(od) * (on.s || 1) : on ? on.at[2] + 0.12 : slot.p.at[2], f = rule === 'asked' ? 1 : Math.min(1, W0 * 1.25 / w1, D0 * 1.35 / d1), k = slot.d.role === nd.role && nd.role !== 'faucet' ? Math.max(0.6, f) : 1, c = midOf(slot.p, slot.d), it = variant(nd.base || base, k0.map((v) => v * k), nd.glow ?? 1), q = defOf(it), o = originFor(c[0], c[1], rz, 1, q);
        p = { ...slot.p, item: it, s: 1, tint, at: [o[0], o[1], z] };
      } else {
        const c = midOf(slot.p, slot.d), wall = slot.d.attach === 'wall' ? c : [c[0] + back[0] * D0 / 2, c[1] + back[1] * D0 / 2], kinOut = info ? B.leaves(id, nd) : [], keep = new Set([id, ...kinOut, ...(info ? B.kin(id) : [])]); follow(W, [...keep]);
        const free = { items: copyItems([...W.items].filter(([k]) => !keep.has(k))) }; free.items.out = W.items.out;
        // feet from the wall to whatever stands opposite, at the height of the front edge
        const v = new THREE.Vector3(), ahead = Math.min(...[-0.3, 0, 0.3].map((t) => { const h = house.solid.first(new THREE.Ray(v.set((wall[0] + along[0] * t * W0 - back[0] * 0.3) * FT, (fz + 1.7) * FT, -(wall[1] + along[1] * t * W0 - back[1] * 0.3) * FT).clone(), new THREE.Vector3(-back[0], 0, back[1]))); return h ? h.distance / FT + 0.3 : 40; }));
        const wallToWall = nd.attach === 'wall' && slot.d.attach === 'wall', run = rule === 'run', ky = run && nd.role === slot.d.role && !wallToWall ? D0 / d1 : /^(vanity|sink|basecab|tallcab|washer|dryer|fridge|toilet)$/.test(nd.role) && rule !== 'asked' && slot.p.level ? Math.min(1, Math.max(Math.min(1.1, d1), ahead - 1.75, /toilet/.test(nd.role) ? d1 * 0.85 : 0) / d1) : 1;
        const kz = run && over ? (B.placements.get(over[0]).at[2] - home.at[2]) / h1 : run && nd.role === 'wallcab' && slot.d.role === 'wallcab' ? H0 / h1 : over && nd.role === 'dishwasher' ? Math.min(1, H0 / h1) : 1;
        const kx = rule === 'asked' ? [1] : run ? [W0 / w1] : rule === 'gap' ? [/^(tub|shower|showerdoor)$/.test(nd.role) && /^(tub|shower|showerdoor)$/.test(slot.d.role) ? W0 / w1 : Math.min(1, W0 / w1)] : [1, 0.92, 0.84, 0.76, 0.68, 0.6, ...(W0 < w1 * 0.6 ? [W0 / w1] : [])];
        const pieces = run && /^(fence|gate|gutter|stairrail|counter|rod)$/.test(nd.role) && kx[0] > 1.5 ? Math.min(24, Math.round(kx[0])) : 1;
        const make = (k, t) => { const it = variant(nd.base || base, [k0[0] * k, k0[1] * ky, k0[2] * kz], nd.glow ?? 1), q = defOf(it), dh = (q.hi[1] - q.lo[1]) / 2, x = wall[0] + along[0] * t, y = wall[1] + along[1] * t; if (nd.attach === 'wall') return { ...slot.p, item: it, s: 1, tint, at: [x, y, (wallToWall ? slot.p.at[2] + (slot.d.lo[2] + slot.d.hi[2]) / 2 * s0 : fz + (nd.wall_z ?? 4.5)) - (q.lo[2] + q.hi[2]) / 2] }; const f = slot.d.role === 'fence' || slot.d.role === 'gate' || slot.d.role === 'island' ? D0 / 2 : dh, o = originFor(x - back[0] * f, y - back[1] * f, rz, 1, q); return { ...slot.p, item: it, s: 1, tint, at: [o[0], o[1], slot.d.attach === 'wall' ? fz : slot.p.at[2]] }; };
        const clash = (q) => { const d = defOf(q.item), room = slot.p.level ? items.roomOf(slot.p, slot.d).def : null, cc = nd.attach === 'wall' ? [q.at[0] - back[0] * 0.5, q.at[1] - back[1] * 0.5] : midOf(q, d); if (hits(free, id, q, d).length) return true; if (room && nd.attach === 'floor' && !items.corners(q, d, -0.15).every((k) => reaches(room, cc, k))) return true; const hi = [d.hi[0] - 0.04, d.hi[1] - (nd.attach === 'wall' ? 0 : 0.16), d.hi[2]], lo = [d.lo[0] + 0.04, d.lo[1], d.lo[2] + (nd.attach === 'wall' ? 0 : Math.min(0.5, d.hi[2] / 2))]; return !!settler.tops.houseHit({ ...q, s: 1 }, { ...d, lo, hi, attach: nd.attach === 'wall' ? 'wall' : 'floor' }); };
        if (nd.role === 'hood' && info) { // a hood with a chimney takes the place of the cabinet over the old one
          const low1 = slot.p.at[2] + slot.d.lo[2] * s0, up = low1 + h1, cs = [-0.4, 0, 0.4].map((t) => [wall[0] + along[0] * t * W0 - back[0] * 0.4, wall[1] + along[1] * t * W0 - back[1] * 0.4]);
          for (const [k, m] of B.info) if (m.kind === 'wallcab' && !W.items.out.has(k)) { const q = valueOf(W.items, k), d = defOf(q.item); if (q.at[2] + d.lo[2] < up - 0.05 && q.at[2] + d.hi[2] > low1 + 0.3 && cs.every(([x, y]) => inPoly(x, y, items.corners(q, d, 0.1)))) { takeOut(W, k); note += `. The cabinet above it (${k}) made way for its chimney`; } }
          p = make(Math.min(1, W0 / w1), 0); p.at[2] = low1 - defOf(p.item).lo[2]; follow(W, W.lift);
        }
        const shifts = run || rule === 'gap' ? [0] : [0]; if (!run && rule !== 'gap') for (let t = 0.125; t <= 2; t += 0.125) shifts.push(t, -t);
        if (pieces > 1) { const step = W0 / pieces; kx[0] /= pieces; p = make(kx[0], -W0 / 2 + step / 2); for (let i = 1; i < pieces; i++) { const q = make(kx[0], -W0 / 2 + step * (i + 0.5)); let n = i; while (W.items.has(`${id}~${n}`)) n++; W.items.set(`${id}~${n}`, { ...q, at: q.at.map(r2) }); W.touched.add(`item:${id}~${n}`); } note = `. The run is ${pieces} panels long`; }
        else if (!p) { search: for (const k of kx) for (const t of shifts) { const q = make(k, t); if (!clash(q)) { p = q; break search; } } p = p || make(kx[kx.length - 1], 0); }
        const q = defOf(p.item), w2 = q.hi[0] - q.lo[0], d2 = q.hi[1] - q.lo[1]; if (rule !== 'asked' && (w2 < w1 - 0.05 || d2 < d1 - 0.05)) note += `. Made ${r1(w2)} ft wide and ${r1(d2)} deep to fit (its own size is ${r1(w1)} x ${r1(d1)})`;
        if (slot.p.level && nd.attach === 'floor' || /vanity|sink|toilet/.test(nd.role)) { const c2 = ahead - d2; if (c2 < 3 && c2 > 0) note += `. FACT: it leaves ${r1(c2)} ft of clear floor in front (it was ${r1(ahead - D0)})`; }
      }
    }
    keepSpec(W, baseItem(p.item)); let said = ''; const gone = info ? B.leaves(id, nd).filter((k) => !W.items.out.has(k)) : [], tops = gone.map((k) => [W.items.get(k) || clone(B.placements.get(k)), k]).filter(([q]) => defOf(q.item).surface);
    const line = putItem(W, id, p, defOf(p.item), `swapped ${old.label} for`);
    for (const [q, k] of tops) { W.items.delete(k); said += carry(W, id, q, defOf(q.item), true); }
    for (const k of gone) takeOut(W, k);
    said += carry(W, id, cur, old, gone.length > 0 || nd.attach !== old.attach || mates(W, id).length > 0 || (info && info.kind === 'sink' && nd.attach === 'surface'));
    if (gone.length) said += `. Taken out with the old one: ${gone.map((k) => B.defs[k].label.toLowerCase()).join(', ')}`;
    return line + note + said;
  }
  const arranger = createArranger({ roomsAt, M, engine, items, catalog, defOf, centreOf, originFor, warnings, placeAt, putItem, newId, carry, roomId, viewerPlace, polyOverlap, reaches, toSize, settler, outerWalls });
  const design = createDesign({ M, engine, house, items, defOf, centreOf, roomsAt, follow, roomId }); arranger.judge = design;

  const DO = {
    finish(W, a) {
      const s = String(a.sample || ''), [f, o] = s.split('/');
      const fam = surfaces.fams[f], opt = fam && Array.isArray(fam.options) && fam.options.find((q) => q.id === o);
      if (!opt) fail(`Unknown sample "${s}". Samples look like "paint/greige"; use find with "kind":"finish" to get exact names. For any paint colour use the colour action.`);
      const sids = sidsOf(a, W), bad = sids.filter((sid) => !surfaces.familiesFor(sid).includes(f));
      if (bad.length) fail(`${opt.label} does not fit ${bad[0]}. What fits it: ${surfaces.familiesFor(bad[0]).join(', ') || 'nothing; it only takes a colour'}. Use find with "fits":"${bad[0]}".`);
      for (const sid of sids) setSurf(W, sid, { f, o });
      W.needs = (W.needs || []).concat({ f, o });
      return `ok: ${opt.label} on ${sids.length > 1 ? sids.length + ' surfaces' : sids[0]}`;
    },
    colour(W, a) {
      const hex = a.hex || a.colour || a.color;
      if (!HEX.test(hex || '')) fail('Give "hex" as "#rrggbb", for example "#7b8f6c".');
      const sids = sidsOf(a, W);
      for (const sid of sids) setSurf(W, sid, { c: hex.toLowerCase() });
      return `ok: ${hex} on ${sids.length > 1 ? sids.length + ' surfaces' : sids[0]}`;
    },
    pattern(W, a) {
      const name = String(a.pattern ?? '').toLowerCase().trim(), key = name === 'none' || name === 'plain' ? '' : name;
      const pat = PATTERNS.find(([k, label]) => k === key || label.toLowerCase() === key);
      if (!pat) fail(`Unknown pattern "${a.pattern}". Patterns: none, ${PATTERNS.slice(1).map((p) => p[0]).join(', ')}.`);
      const sids = sidsOf(a, W), bad = sids.find((s) => !s.startsWith('wall:'));
      if (bad) fail(`Patterns only go on inside walls; ${bad} is not one.`);
      for (const sid of sids) setSurf(W, sid, { p: pat[0] });
      return `ok: ${pat[1].toLowerCase()} on ${sids.length > 1 ? sids.length + ' walls' : sids[0]}`;
    },
    build_in(W, a) { return buildIn(W, a); },
    add(W, a) {
      let def = libraryItem(a.item); if (def.recess) return buildIn(W, a); const own = a.item;
      const base = { item: a.item, level: 0, at: [0, 0, 0], rz: 0, s: scaleOf(a.size), tint: tintOf(def, a.colours ?? a.colors) };
      if (sized(a)) { Object.assign(base, toSize(a.item, 1, sized(a))); def = defOf(base.item); }
      const p = placeAt(W, a, def, base, null, facing(def, a));
      p.s = base.s; p.tint = base.tint;
      const id = newId(W, a.item);
      if (a.ref) W.refs.set(String(a.ref), id);
      keepSpec(W, own);
      return putItem(W, id, p, def, 'added');
    },
    place(W, a) {
      const ids = a.id !== undefined ? [own(W, a.id)] : null, from = ids && W.items.get(ids[0]);
      if (!ids && !a.item) fail('Give "item" (a library id) for a new piece, or "id" to put a placed one in a better spot.');
      const how = String(a.spot || 'auto').toLowerCase().replace('centre', 'center');
      if (!SPOTS.includes(how)) fail(`Unknown spot "${a.spot}". Spots: ${SPOTS.join(', ')}.`);
      let item = ids ? from.item : (a.item = byWords(a.item)), def = ids ? defOf(item) : libraryItem(item), s = ids ? from.s || 1 : 1; if (def.recess) return buildIn(W, { ...a, ...(sized(a) || {}), ...(a.of !== undefined && a.near === undefined ? { near: a.of } : {}) });
      const tint = tintOf(def, a.colours ?? a.colors, ids ? from.tint || {} : {});
      if (def.attach === 'opening') fail(`${def.label} fills an opening in a wall. Use swap with the "id" of the door or window it should replace.`);
      if (sized(a)) { ({ item, s } = toSize(item, s, sized(a))); def = defOf(item); } else s = scaleOf(a.size, s);
      if (!ids && def.role && a.of === undefined && /^(auto|wall|center)$/.test(how)) { // the place of what was just taken out
        const r = a.room ? findRoom(a.room, a.level || viewerPlace().level) : a.wall ? rooms.find((q) => M.walls.some((w) => w.sid === a.wall && w.room === q.slug && w.level === q.level)) : null, id = vacant(W, def, r);
        if (id) { W.items.set(id, clone(B.placements.get(id))); W.items.out.delete(id); own(W, id); if (a.ref) W.refs.set(String(a.ref), id); return swapBuilt(W, id, item, { tint, size: a.size }); }
      }
      const n = ids ? 1 : Math.max(1, Math.min(12, Math.round(+a.count || 1))), out = [];
      let of = null, top = null; const onTop = def.attach === 'surface' || how === 'on';
      if (onTop && (a.near !== undefined || (a.of !== undefined && (settler.names(String(a.of)) || defOf(W.items.get(resolveItem(W, a.of)).item).attach === 'surface')))) top = { on: how === 'beside' && a.near === undefined ? undefined : a.of, near: how === 'beside' && a.near === undefined ? a.of : a.near, side: a.side }; // a built-in top, or next to something that stands on one
      else if (a.of !== undefined) { const k = resolveItem(W, a.of), p = W.items.get(k); of = arranger.thing(k, p); }
      let room;
      if (a.room) { const r = String(a.room).toLowerCase(); room = ['yard', 'outside'].includes(r) ? null : findRoom(a.room, a.level || viewerPlace().level) || fail(`Unknown room "${a.room}". Rooms: ${rooms.map(roomId).join(', ')}, yard.`); }
      else if (a.wall) { const w = M.walls.find((q) => q.sid === a.wall) || fail(`Unknown wall "${a.wall}". Call look to list the walls of a room.`); room = rooms.find((r) => r.slug === w.room && r.level === w.level); }
      else if (ids) room = from.level ? items.roomOf(from, defOf(from.item)).def : null;
      else if (def.where === 'out' && !of) room = null;
      for (let i = 0; i < n; i++) {
        const id = ids ? ids[0] : newId(W, baseItem(item));
        const o = { spot: how, of, room, side: a.side, top: top && { ...top, room: a.room ? room : null }, wall: a.wall, at: isNum(a.x) && isNum(a.y) ? [+a.x, +a.y] : null, level: a.level, turn: isNum(a.turn) ? +a.turn : undefined, height: isNum(a.height) ? +a.height : undefined, count: n };
        let p, slim = '';
        try { p = arranger.spot(W, { item, def, id, s, tint }, o); } catch (e) { // a sofa or buffet that has no wall long enough comes a size narrower, as in a shop
          for (const width of ids || a.size !== undefined ? [] : arranger.narrower(item, def)) { const t = toSize(item, 1, { width }); try { p = arranger.spot(W, { item: t.item, def: defOf(t.item), id, s: 1, tint }, o); item = t.item; def = defOf(item); s = 1; slim = `. The full size has no place there, so it is ${width} ft wide`; break; } catch (_) { /* narrower still */ } }
          if (!p) throw e;
        }
        delete p.cost;
        if (isNum(a.turn) && a.turn !== undefined && def.attach !== 'wall' && !top) { const c = centreOf(p, def), o = originFor(c[0], c[1], +a.turn, p.s, def); p.at[0] = o[0]; p.at[1] = o[1]; p.rz = +a.turn; }
        if (a.ref) W.refs.set(n > 1 ? `${a.ref}${i + 1}` : String(a.ref), id);
        if (!ids) keepSpec(W, a.item);
        out.push(putItem(W, id, p, def, ids ? 'moved' : 'placed') + slim + (ids ? carry(W, id, from, defOf(from.item)) : ''));
      }
      return out.join('\n');
    },
    furnish(W, a) {
      const name = String(a.style || '').toLowerCase(), style = Object.keys(STYLES).find((k) => k === name || STYLES[k].label.toLowerCase() === name) || fail(`Unknown style "${a.style}". Styles: ${Object.keys(STYLES).join(', ')}.`);
      const room = a.room ? findRoom(a.room, a.level || viewerPlace().level) || fail(`"furnish" works on rooms: ${rooms.map(roomId).join(', ')}.`) : viewerPlace().def || fail('"furnish" works on rooms, not the yard. Give "room".');
      const keep = new Set((a.keep === undefined ? [] : [].concat(a.keep)).slice(0, 60).map((k) => resolveItem(W, k)));
      const r = arranger.furnish(W, { room, style, keep, variant: Math.min(99, Math.max(0, Math.round(+a.mix || 0))) });
      W.done = r;
      if (!r.lines.length) return `ok: the ${room.label.toLowerCase()} already is in this style${keep.size ? ', apart from what was to be kept' : ''}; nothing to change${r.skipped.length ? `. No room for: ${r.skipped.join(', ')}` : ''}`;
      return `ok: ${STYLES[style].label} in the ${room.label.toLowerCase()}: ${r.swapped} swapped, ${r.added} added${r.skipped.length ? `. No good spot for: ${r.skipped.join(', ')}` : ''}${r.spared.length ? `. Left out so the room stays open: ${r.spared.join(', ')}` : ''}\n${r.lines.join('\n')}`;
    },
    move(W, a) {
      const id = own(W, a.id), cur = W.items.get(id), def = defOf(cur.item); let near = ''; if (def.recess) { if (a.toward !== undefined || a.away !== undefined) fail(`${def.label} is in a wall: move it with "along" (0 to 1), "side" with "by" in feet, "x" and "y", or "wall".`); return buildIn(W, { ...a, ...(isNum(a.height) ? { height: undefined, bottom: a.height } : {}) }); }
      if (a.toward !== undefined || a.away !== undefined) { // "a foot closer to the TV": no sums for the AI
        if (def.attach === 'wall') fail(`${def.label} hangs on a wall; move it with "wall", "along" and "height".`);
        const k = resolveItem(W, a.toward ?? a.away), q = W.items.get(k), qd = defOf(q.item), mid = (p, d) => (d.attach === 'floor' || d.attach === 'surface' ? centreOf(p, d) : p.at), qc = mid(q, qd), c = mid(cur, def), sg = a.toward !== undefined ? 1 : -1;
        let ux = qc[0] - c[0], uy = qc[1] - c[1]; const L = Math.hypot(ux, uy), by = a.by === undefined ? 1 : isNum(a.by) && +a.by > 0 && +a.by <= 40 ? +a.by : fail('"by" is how many feet to move, more than 0.');
        if (k === id || L < 0.1) fail('"toward" and "away" take the id of another piece that stands somewhere else.');
        ux /= L; uy /= L; if (Math.abs(ux) < 0.3) { ux = 0; uy = Math.sign(uy); } else if (Math.abs(uy) < 0.3) { uy = 0; ux = Math.sign(ux); } // nearly straight on: stay square to the room
        const step = sg > 0 ? Math.min(by, Math.max(0, L - 0.5)) : by;
        a = { ...a, x: undefined, y: undefined, dx: ux * step * sg, dy: uy * step * sg }; near = `, now ${r1(Math.max(0, L - step * sg))} ft from the middle of ${qd.label}`;
      }
      const p = placeAt(W, a, def, cur, id, isNum(a.turn) ? () => ((+a.turn % 360) + 360) % 360 : null);
      p.s = cur.s; p.tint = cur.tint;
      return putItem(W, id, p, def, 'moved') + near + carry(W, id, cur, def);
    },
    turn(W, a) {
      const id = own(W, a.id), cur = W.items.get(id), def = defOf(cur.item);
      if (def.attach === 'opening') fail(`${def.label} stands in its opening and cannot be turned. It can be swapped or recoloured.`);
      if (def.attach === 'wall') fail(`${def.label} hangs on a wall and always faces the room; it cannot be turned.`);
      let to;
      if (a.face !== undefined) { // look at another piece
        const k = resolveItem(W, a.face), q = W.items.get(k), qd = defOf(q.item), qc = qd.attach === 'floor' || qd.attach === 'surface' ? centreOf(q, qd) : q.at, c = centreOf(cur, def), t = Math.atan2(qc[0] - c[0], -(qc[1] - c[1])) / RAD;
        if (k === id || Math.hypot(qc[0] - c[0], qc[1] - c[1]) < 0.1) fail('"face" takes the id of another piece that stands somewhere else.');
        to = Math.abs(t / 90 - Math.round(t / 90)) < 0.12 ? Math.round(t / 90) * 90 : Math.round(t / 5) * 5;
      } else to = isNum(a.to) ? +a.to : isNum(a.by) ? cur.rz + +a.by : fail('Give "to" (degrees: 0 faces south, 90 east, 180 north, 270 west), "by" (degrees, positive is anticlockwise seen from above) or "face" (the id of a piece to look at).');
      const rz = ((to % 360) + 360) % 360, c = centreOf(cur, def), [ox, oy] = originFor(c[0], c[1], rz, cur.s || 1, def); // turns about the middle of its footprint
      return putItem(W, id, { ...cur, rz, at: [ox, oy, cur.at[2]] }, def, 'turned') + carry(W, id, cur, def);
    },
    resize(W, a) {
      const id = own(W, a.id), cur = W.items.get(id), def = defOf(cur.item);
      if (def.recess) {
        const q = recess.shapeOf(cur, def), k = isNum(a.by) ? +a.by : isNum(a.size) ? +a.size : 1, h = Math.max(...q.s.top.map((v) => v[1])) - q.s.z0, want = sized(a) || a;
        if (k === 1 && !['width', 'height', 'depth'].some((v) => want[v] !== undefined) && a.bottom === undefined) fail('Give "width", "height" or "depth" in feet, or "by" as a factor (1.2 is a bit bigger).');
        return buildIn(W, k !== 1 ? { id, width: Math.min(12, q.s.w * k), height: def.spec.fit.follow !== 'flat' && def.spec.fit.cap === undefined ? undefined : Math.min(8.6, h * k) } : { id, width: want.width, height: want.height, depth: want.depth, bottom: a.bottom, through: a.through });
      }
      if (def.attach === 'opening') fail(`The size of an opening in a wall is fixed, so ${def.label.toLowerCase()} keeps its size. It can be swapped for another look.`);
      const want = sized(a) || (AXES.some((k) => a[k] !== undefined) ? a : null);
      if (a.by !== undefined) { if (!(isNum(a.by) && +a.by >= 0.2 && +a.by <= 5)) fail('"by" is a factor on the size it has now: 1.15 is a bit bigger, 0.85 a bit smaller.'); a = { ...a, size: Math.max(0.25, Math.min(4, (cur.s || 1) * +a.by)) }; }
      if (a.size === undefined && !want) fail('Give "width", "depth" or "height" in feet, "by" as a factor on the size it has now, or "size" as a factor on its real size.');
      const next = want ? { ...cur, ...toSize(cur.item, typeof a.size === 'object' ? cur.s : scaleOf(a.size, cur.s || 1), want) } : { ...cur, s: scaleOf(a.size) }, nd = defOf(next.item), moved = makeRoom(W, id, cur, def, nd, next.s), p = refit(W, id, cur, def, next, nd), [w, d, h] = sizeOf(nd, p.s);
      if (next.item === cur.item && Math.abs((next.s || 1) - (cur.s || 1)) < 0.004) fail(`${def.label} already has that size (${sizeOf(def, cur.s || 1).join(' x ')} ft). Give another "width", "depth", "height" or "by".`);
      return `${putItem(W, id, p, nd, 'resized')}. Now ${w} ft wide, ${d} deep, ${h} tall${moved ? `. ${moved} beside it made room` : ''}${carry(W, id, cur, def)}`;
    },
    line(W, a) {
      const ids = Array.isArray(a.ids) ? [...new Set(a.ids.slice(0, 40).map((r) => own(W, r)))] : [];
      if (ids.length < 2) fail('"line" needs "ids": two or more placed pieces, for example {"do":"line","ids":["a","b","c"],"how":"space"}.');
      const how = String(a.how || 'align').toLowerCase(); if (!['align', 'space', 'both'].includes(how)) fail('"how" is align (one straight row), space (even gaps between the two end pieces) or both.');
      const mid = (p, d) => (d.attach === 'wall' ? [p.at[0], p.at[1]] : centreOf(p, d)), T = ids.map((id) => { const p = W.items.get(id), def = defOf(p.item); return { id, p, def, c: mid(p, def), up: p.at[2] + (def.lo[2] + def.hi[2]) / 2 * (p.s || 1) - floorZ(p.level) }; });
      if (new Set(T.map((t) => t.p.level)).size > 1 || new Set(T.map((t) => t.def.attach === 'wall')).size > 1) fail('The pieces of one "line" stand on the same floor, and are all wall pieces or none.');
      const span = (i) => Math.max(...T.map((t) => t.c[i])) - Math.min(...T.map((t) => t.c[i]));
      const ax = a.axis === 'x' ? 0 : a.axis === 'y' ? 1 : a.axis === undefined ? (span(0) >= span(1) ? 0 : 1) : fail('"axis" is "x" (a row running east to west) or "y" (north to south); left out, the way they are spread now decides.'), cr = 1 - ax;
      const lead = a.with !== undefined ? (() => { const k = resolveItem(W, a.with), p = W.items.get(k), d = defOf(p.item); return { c: mid(p, d), up: p.at[2] + (d.lo[2] + d.hi[2]) / 2 * (p.s || 1) - floorZ(p.level) }; })() : T[0];
      const row = T.slice().sort((p, q) => p.c[ax] - q.c[ax]), n = row.length, a0 = row[0].c[ax], gap = a.gap === undefined ? (row[n - 1].c[ax] - a0) / (n - 1) : isNum(a.gap) ? +a.gap : NaN, out = [];
      if (how !== 'align' && !(gap >= 0.1 && gap <= 60)) fail(a.gap === undefined ? 'These pieces stand on one spot; give "gap", the feet from middle to middle.' : '"gap" is the feet from middle to middle, 0.1 to 60.');
      row.forEach((t, i) => {
        const to = t.c.slice(); if (how !== 'space') to[cr] = lead.c[cr]; if (how !== 'align') to[ax] = a0 + gap * i;
        const wall = t.def.attach === 'wall', up = wall && how !== 'space' ? lead.up : t.up;
        if (Math.hypot(to[0] - t.c[0], to[1] - t.c[1]) < 0.02 && Math.abs(up - t.up) < 0.02) return;
        const p = placeAt(W, wall ? { x: to[0], y: to[1], height: up, level: t.p.level } : { x: to[0], y: to[1], level: t.p.level || undefined, room: t.p.level ? undefined : 'yard' }, t.def, t.p, t.id, null);
        p.s = t.p.s; p.tint = t.p.tint;
        out.push(putItem(W, t.id, p, t.def, 'moved') + carry(W, t.id, t.p, t.def));
      });
      return `ok: ${n} pieces ${how === 'align' ? 'in one row' : `${how === 'both' ? 'in one row, ' : ''}${r1(gap)} ft apart from middle to middle`}, running ${ax ? 'north to south' : 'east to west'}${out.length ? '\n' + out.join('\n') : '; they already stood so'}`;
    },
    restore(W, a) { // back to how it was: before the last answers, as built ("original"), or as the user's own design ("current")
      const to = String(a.to || '').toLowerCase(), orig = /^(original|today|built|as built)$/.test(to), cur = /current|saved|mine|my design/.test(to), named = orig || cur, past = (k) => (!named && W.past ? W.past(k) : null);
      if (to && !named) fail('"to" is "original" (the house without any changes) or "current" (their own design as last saved or opened).');
      const said = orig ? 'as the house was at first' : 'as in their current design', all = a.all === true || a.id === 'all' || a.room === 'all' || a.room === 'house';
      if (all || (a.room !== undefined && a.id === undefined && a.on === undefined)) {
        if (!named) fail('Say "to":"original" or "to":"current" when a room or everything is put back.');
        const yard = /^(yard|outside)$/i.test(String(a.room)), room = all || yard ? null : findRoom(a.room, a.level || viewerPlace().level) || fail(`Unknown room "${a.room}". Rooms: ${rooms.map(roomId).join(', ')}, yard.`);
        const n = putBack(W, orig ? 'original' : 'current', all ? {} : { room: room ? roomId(room) : 'yard' }), k = n.items.length + n.sids.length;
        return k ? `ok: ${k} ${k === 1 ? 'thing' : 'things'} ${all ? 'in the whole house' : `in the ${room ? room.label.toLowerCase() : 'yard'}`} back ${said}` : fail(`Nothing differs there: it already is ${said}.`);
      }
      if (a.on !== undefined || a.surface !== undefined) {
        const sids = sidsOf(a, W); let n = 0; if (named) n = putBack(W, orig ? 'original' : 'current', { sids }).sids.length;
        else for (const sid of sids) { const was = past('surf:' + sid), v = was ? was.v : undefined; if (JSON.stringify(W.surf[sid]) === JSON.stringify(v)) continue; if (v === undefined) delete W.surf[sid]; else W.surf[sid] = clone(v); W.touched.add('surf:' + sid); n++; }
        return n ? `ok: ${n > 1 ? n + ' surfaces' : sids[0]} back ${named ? said : 'to how it was'}` : fail(`${sids.length > 1 ? 'Those surfaces are' : sids[0] + ' is'} already ${named ? said : 'as before'}; nothing to put back.`);
      }
      const raw = String(a.id ?? ''), tgt = cur ? targetOf('current') : null, known = (k) => W.items.has(k) || !!state.base(k) || (W.past && W.past('item:' + k)) || (tgt && tgt.item(k)), id = known(raw) ? raw : known('b:' + raw) ? 'b:' + raw : wordsGone(W, raw) || resolveItem(W, a.id);
      const now = valueOf(W.items, id), label = (v) => defOf((v || now || state.base(id) || {}).item)?.label || id;
      if (named) {
        const n = putBack(W, orig ? 'original' : 'current', { ids: [id] }), v = valueOf(W.items, id);
        if (!n.items.length) fail(`"${id}" already is ${said}; nothing to put back.`);
        return `ok: ${label(v)} (${id}) ${v ? `back ${said}` : `taken out; it is not there ${orig ? 'in the original house' : 'in their current design'}`}${n.items.length > 1 ? `, with ${n.items.length - 1} more that belong to it` : ''}`;
      }
      const was = past('item:' + id), v = was ? was.v : state.base(id);
      if (!was && !state.base(id)) fail(`Nothing is remembered about "${id}" from earlier answers. To take it out use remove; "to":"original" puts things back as they were.`);
      if (JSON.stringify(v || null) === JSON.stringify(now || null)) fail(`"${id}" already is as it was; nothing to put back.`);
      const kin = B.info.has(id) ? [...B.kin(id), ...mates(W, id)] : [], old = now && defOf(now.item); setValue(W, id, v);
      if (v && now && old) carry(W, id, now, old, true);
      for (const k of kin) { const w = past('item:' + k), kv = w ? w.v : state.base(k); if (w || !was) setValue(W, k, kv || null); }
      return `ok: ${label(v)} (${id}) ${v ? `back ${was ? 'where and how it was before' : 'as the house was at first'}` : 'taken out again; it was not there before'}`;
    },
    recolour(W, a) {
      const id = resolveItem(W, a.id), cur = W.items.get(id), def = defOf(cur.item);
      if (a.colours === undefined && a.colors === undefined) fail('Give "colours", for example {"main":"#7b8f6c"}.');
      return putItem(W, id, { ...cur, tint: tintOf(def, a.colours ?? a.colors, cur.tint || {}) }, def, 'recoloured');
    },
    swap(W, a) {
      const id = own(W, a.id), cur = W.items.get(id), old = defOf(cur.item); a = { ...a, item: byWords(a.item, KIN_KINDS[old.role] || [old.role], (old.hi[0] - old.lo[0]) * (cur.s || 1), old.attach) }; let def = libraryItem(a.item);
      if (def.recess) return buildIn(W, { ...a, ...(sized(a) || {}) });
      if (old.recess && !B.info.has(id)) { const q = recess.shapeOf(cur, old); takeOut(W, id); return `${DO.place(W, { ...a, id: undefined, ids: undefined, ...(q ? { wall: q.r.sid } : {}) })}. The wall is whole again`; } // a loose piece instead of a built-in one
      if (B.info.has(id) || (old.role && def.role)) return swapBuilt(W, id, a.item, { tint: tintOf(def, a.colours ?? a.colors), want: sized(a), size: a.size });
      let next = { ...cur, item: a.item, s: 1, tint: tintOf(def, a.colours ?? a.colors) };
      if (sized(a)) { Object.assign(next, toSize(a.item, 1, sized(a))); def = defOf(next.item); } else next.s = scaleOf(a.size);
      const low = (d) => d.attach === 'floor' || d.attach === 'surface'; if (def.attach !== old.attach && !(low(def) && low(old))) fail(`${def.label} goes ${def.attach === 'opening' ? 'in an opening' : `on the ${def.attach}`}, ${old.label} on the ${old.attach}. Remove one and add the other instead.`);
      keepSpec(W, a.item);
      return putItem(W, id, refit(W, id, cur, old, next, def), def, `swapped ${old.label} for`) + carry(W, id, cur, old);
    },
    remove(W, a) {
      const raw = [String(a.id), 'b:' + a.id].find((k) => W.items.out.has(k) && B.info.has(k)); if (raw) return `ok: ${B.defs[raw].label} (${raw}) is out already`;
      const id = own(W, a.id), cur = W.items.get(id), def = defOf(cur.item), kin = B.info.has(id) ? [...B.kin(id), ...mates(W, id)].filter((k) => !W.items.out.has(k)) : [], on = [[id, cur, def], ...kin.map((k) => { const q = W.items.get(k) || B.placements.get(k); return [k, q, defOf(q.item)]; })].flatMap(([k, q, d]) => riders(W, k, q, d)).filter((k) => !kin.includes(k));
      for (const k of [id, ...kin]) takeOut(W, k);
      return `ok: removed ${def.label} (${id})${kin.length ? `, with what belongs to it (${kin.slice(0, 6).join(', ')})` : ''}${on.length ? `. WARNING: these stood on it and now hang in the air: ${on.join(', ')}. Place them on something else or remove them` : ''}${state.base(id) && !B.info.has(id) ? '. It is one of the things in the house today; say so' : ''}`;
    },
    copy(W, a) {
      const id = resolveItem(W, a.id), cur = W.items.get(id), def = defOf(cur.item);
      if (def.attach === 'opening') fail(`${def.label} fills an opening in a wall and cannot be copied. Swap the other door or window for the same look instead.`);
      if (def.recess) { // the same piece again, in the nearest wall space that is free
        const q = recess.shapeOf(cur, def), f = def.spec.fitted, W0 = q.s.w, h = Math.max(...q.s.top.map((v) => v[1])) - q.s.z0, say = { style: f.style, width: W0, height: h, depth: a.wall || a.room ? undefined : q.s.d, bottom: q.s.z0, bays: f.bays && !Array.isArray(f.bays) ? f.bays : undefined, finish: f.finish, door: f.door, pull: f.pull, colours: Object.keys(cur.tint || {}).length ? cur.tint : undefined, ref: a.ref, ...(a.wall ? { wall: a.wall, along: a.along } : a.room ? { room: a.room } : isNum(a.x) && isNum(a.y) ? { x: a.x, y: a.y } : null) };
        if (a.wall || a.room || isNum(a.x)) return buildIn(W, say);
        for (const [k, w] of [[1, W0], [-1, W0], [1, W0 * 0.7], [-1, W0 * 0.7]]) { const t = q.s.a + W0 / 2 + k * (W0 / 2 + w / 2 + 0.15); if (t - w / 2 < 0.1 || t + w / 2 > q.r.len - 0.1) continue; const W2 = [W.items.size, new Map(W.items)]; try { const line = buildIn(W, { ...say, width: w, wall: q.r.sid, along: t / q.r.len }); const nid = W.put[W.put.length - 1]; if (Math.abs(recess.shapeOf(W.items.get(nid), defOf(W.items.get(nid).item)).s.a + w / 2 - t) < 0.3 && !/overlaps/.test(line)) return line; W.items.delete(nid); void W2; } catch (e) { /* the other side */ } }
        const others = recess.runsOf(q.r.room).filter((r) => r !== q.r); for (const r of others) { try { const line = buildIn(W, { ...say, depth: undefined, wall: r.sid }); if (!/overlaps/.test(line)) return line; W.items.delete(W.put[W.put.length - 1]); } catch (e) { /* next wall */ } }
        fail(`There is no wall space free beside it. Give "wall" with "along", or "room".`);
      }
      let p;
      if (isNum(a.x) || isNum(a.dx) || isNum(a.dy) || a.wall || a.on !== undefined) p = placeAt(W, a, def, cur, null);
      else { const w = (def.hi[0] - def.lo[0]) * (cur.s || 1) + 0.5; p = placeAt(W, { dx: Math.cos(cur.rz * RAD) * w, dy: Math.sin(cur.rz * RAD) * w, ...(def.attach === 'wall' ? { x: cur.at[0] + Math.cos(cur.rz * RAD) * w, y: cur.at[1] + Math.sin(cur.rz * RAD) * w, height: cur.at[2] + (def.lo[2] + def.hi[2]) / 2 * (cur.s || 1) - floorZ(cur.level), level: cur.level } : {}) }, def, cur, null); }
      p.s = cur.s; p.tint = { ...(cur.tint || {}) };
      const nid = newId(W, cur.item);
      if (a.ref) W.refs.set(String(a.ref), nid);
      const said = putItem(W, nid, p, def, 'copied');
      for (const k of B.info.has(id) ? B.kin(id) : []) { if (W.items.out.has(k)) continue; const q = W.items.get(k) || B.placements.get(k), d = defOf(q.item), t = (p.rz - cur.rz) * RAD, dx = q.at[0] - cur.at[0], dy = q.at[1] - cur.at[1], kid = newId(W, q.item); W.items.set(kid, { ...clone(q), level: p.level, rz: (((q.rz + p.rz - cur.rz) % 360) + 360) % 360, at: [p.at[0] + dx * Math.cos(t) - dy * Math.sin(t), p.at[1] + dx * Math.sin(t) + dy * Math.cos(t), q.at[2] + p.at[2] - cur.at[2]].map(r2) }); W.touched.add('item:' + kid); void d; }
      return said;
    },
    lamps(W, a) {
      if (a.id !== undefined) { // one lamp by itself, a share of its own full brightness
        const id = resolveItem(W, a.id), cur = W.items.get(id), def = defOf(cur.item);
        if (!def.lamp) fail(`${def.label} is not a lamp.`);
        const lv = a.on === false ? 0 : a.level !== undefined ? +a.level : 1; if (!(lv >= 0 && lv <= 2)) fail('"level" of one lamp is 0 (off) to 2 (twice as bright); 1 is its normal strength.');
        const item = variant(def.base || cur.item, def.k || [1, 1, 1], lv), g = items.roomOf(cur, def).group;
        W.items.set(id, { ...cur, item }); W.touched.add('item:' + id);
        return `ok: ${def.label} at ${Math.round(lv * 100)}% of its normal strength${light.levelOf(g) > 0 ? '' : `; the lamps of ${g} are off now, so it shows once they are on`}`;
      }
      const groups = light.groups, name = String(a.group ?? a.room ?? 'all').toLowerCase();
      let list;
      if (name === 'all' || name === 'house') list = groups;
      else if (groups.includes(name)) list = [name];
      else { const r = findRoom(name, viewerPlace().level); list = r && house.groupOf[r.slug] ? [house.groupOf[r.slug]] : ['yard', 'outside'].includes(name) ? ['yard', 'porch', 'patio'] : fail(`Unknown lamp group "${a.group ?? a.room}". Groups: all, ${groups.join(', ')}; a room id works too.`); }
      if (a.on === undefined && a.level === undefined && a.warmth === undefined && a.auto === undefined) fail('Give "on" (true or false), "level" (0.05 to 1), "warmth" (0 cool to 1 warm) or "auto" (true: lamps come on at dusk).');
      const e = W.env;
      if (a.auto !== undefined) e.auto = !!a.auto;
      if (a.on !== undefined || a.level !== undefined) {
        if (e.auto) { const night = light.dusk(e.hour, e.month); for (const g of groups) e.lamps[g] = { level: 1, ...(e.lamps[g] || {}), on: night }; e.auto = false; }
        for (const g of list) { const l = e.lamps[g] = { on: false, level: 1, ...(e.lamps[g] || {}) }; if (a.level !== undefined) { if (!isNum(a.level)) fail('"level" is a number from 0.05 to 1.'); l.level = Math.max(0.05, Math.min(1, +a.level)); if (a.on === undefined) l.on = true; } if (a.on !== undefined) l.on = !!a.on; }
      }
      if (a.warmth !== undefined) { const w = +a.warmth; if (!Number.isFinite(w)) fail('"warmth" is 0 (cool white) to 1 (warm, candle-like).'); e.warmth = w > 1 ? Math.max(0, Math.min(1, (5000 - w) / 2800)) : Math.max(0, Math.min(1, w)); }
      W.touched.add('env');
      return `ok: lamps ${list.length === groups.length ? 'in the whole house' : 'of ' + list.join(', ')} ${a.on === false ? 'off' : a.auto ? 'come on at dusk' : 'set'}`;
    },
    time(W, a) {
      const e = W.env;
      if (a.month !== undefined) { const m = Math.round(+a.month); if (!(m >= 1 && m <= 12)) fail('"month" is 1 to 12.'); e.month = m; }
      if (a.preset !== undefined || typeof a.hour === 'string' && PRESETS.includes(a.hour)) {
        const k = String(a.preset ?? a.hour).toLowerCase(); if (!PRESETS.includes(k)) fail(`Unknown time "${k}". Use "hour" (0 to 24) or "preset": ${PRESETS.join(', ')}.`);
        const t = light.sunTimes(e.month); e.hour = Math.round({ morning: t.rise + 2, noon: (t.rise + t.set) / 2, golden: t.set - 0.9, dusk: t.set + 0.25, night: Math.min(23.5, t.set + 1.6) }[k] * 12) / 12;
      } else if (a.hour !== undefined) { const h = +a.hour; if (!(h >= 0 && h <= 24)) fail('"hour" is 0 to 24, for example 17.5 for 5:30 pm.'); e.hour = Math.min(23.98, Math.round(h * 12) / 12); }
      else if (a.month === undefined) fail('Give "hour" (0 to 24), "preset" (morning, noon, golden, dusk, night) or "month" (1 to 12).');
      W.touched.add('env');
      return `ok: time set to ${e.hour.toFixed(2)} h, month ${e.month}${light.dusk(e.hour, e.month) && !e.auto && !Object.values(e.lamps).some((l) => l.on) ? '. It is dark and all lamps are off; consider lamps on' : ''}`;
    },
    go(W, a) {
      const view = String(a.view || '').toLowerCase();
      if (['orbit', 'plan', 'walk'].includes(view)) { W.go = { view }; return `ok: ${view} view`; }
      const name = String(a.room ?? a.spot ?? '').toLowerCase();
      const spot = M.spots.find((s) => s.name.toLowerCase() === name);
      if (spot) { W.go = { spot }; return `ok: going to ${spot.name}`; }
      if (['yard', 'outside', 'front'].includes(name)) { W.go = { spot: M.spots.find((s) => s.name === 'Front') }; return 'ok: going outside'; }
      const r = findRoom(name, viewerPlace().level); if (!r) fail(`Unknown place "${a.room ?? a.spot}". Rooms: ${rooms.map(roomId).join(', ')}. Viewpoints: ${M.spots.map((s) => s.name).join(', ')}.`);
      W.go = { room: r }; return `ok: going to the ${r.label.toLowerCase()}`;
    },
    invent(W, a) {
      let spec;
      const inst = a.id ?? a.replace, tid = inst !== undefined ? own(W, inst) : null, tdef = tid && defOf(W.items.get(tid).item);
      try { let raw = typeof a.spec === 'string' ? JSON.parse(a.spec) : a.spec; if (tdef && tdef.role && raw && typeof raw === 'object') raw = { ...raw, role: raw.role || tdef.role, ...(tdef.attach === 'opening' ? { place: 'opening' } : {}) }; const over = isNum(a.x) && isNum(a.y) && settler.tops.under(+a.x, +a.y, levelFor(+a.x, +a.y, a, W).level).some((t) => t.z - floorZ(t.level) < 4.5); ({ spec } = pieceSpec(raw, over || a.on !== undefined || a.near !== undefined)); } catch (e) { fail(`The piece could not be built: ${String(e.message || e).slice(0, 200)} Send the whole corrected spec again.`); }
      const sid = `my:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      let def; try { def = registerSpec(sid, spec); } catch (e) { fail(`The piece could not be built: ${String(e.message || e).slice(0, 200)}`); }
      const [w, d, h] = sizeOf(def);
      if (Math.max(w, d, h) < 0.15) fail('The piece comes out smaller than 2 inches. Sizes in a spec are metres.');
      W.specs[sid] = spec; W.touched.add('spec:' + sid);
      if (a.id !== undefined || a.replace !== undefined) { // "change this piece": the placed thing takes the new shape
        const id = tid, cur = W.items.get(id), old = tdef; if (old.role) return swapBuilt(W, id, sid, { tint: {} }) + `. New library id ${sid}`;
        const low = (d) => d.attach === 'floor' || d.attach === 'surface'; if (old.attach !== def.attach && !(low(old) && low(def))) fail(`The new piece goes on the ${def.attach}, the old one on the ${old.attach}. Keep "place" the same, or remove it and add the new one.`);
        return putItem(W, id, def.attach === 'surface' ? refit(W, id, cur, old, { ...cur, item: sid, tint: {} }, def) : { ...cur, item: sid, tint: {} }, def, 'reshaped') + `. New library id ${sid}`;
      }
      if (def.attach === 'opening') fail('A piece for an opening needs the "id" of the door or window it replaces.');
      const base = { item: sid, level: 0, at: [0, 0, 0], rz: 0, s: scaleOf(a.size), tint: {} };
      const p = placeAt(W, a, def, base, null, facing(def, a));
      p.s = base.s; p.tint = {};
      const id = newId(W, sid);
      if (a.ref) W.refs.set(String(a.ref), id);
      return putItem(W, id, p, def, 'invented and added') + `. It is ${w} ft wide, ${d} deep, ${h} tall; library id ${sid}`;
    },
  };

  /** a piece that ended up in another room than was asked for */
  function elsewhere(W, id, a) {
    const p = W.items.get(id), def = p && defOf(p.item), n = String(a.room).toLowerCase(), want = ['yard', 'outside'].includes(n) ? null : findRoom(a.room, a.level || viewerPlace().level); if (!def || (n !== 'here' && !want && !['yard', 'outside'].includes(n)) || n === 'here') return '';
    const at = roomOfPlacement(p, def), t = settler.standsOn(W, id, p, def); if (at === (want ? roomId(want) : 'yard') || (want && t && t.rooms.includes(want.slug))) return '';
    return `it ended up in ${at}, not in ${a.room} as asked`;
  }
  /** check a list on a copy. Returns {ok, lines, W}; W carries the result when ok */
  function plan(list, W = workingCopy(), { lenient = false } = {}) {
    if (!Array.isArray(list) || !list.length) return { ok: false, lines: ['error: "actions" must be a list with at least one action object.'], W };
    if (list.length > 60) return { ok: false, lines: ['error: at most 60 actions in one call.'], W };
    try { return planned(list, W, lenient); } finally { W.lift = null; settled(); }
  }
  function planned(list, W, lenient) {
    if (!W.items.out) W.items.out = new Set();
    const lines = [], was = copyItems(W.items); let ok = true; // placements are replaced, never changed in place, so this is a true "before"
    for (const a of list) {
      const back = lenient && copyItems(W.items); W.lift = null; follow(W);
      try {
        if (!a || typeof a !== 'object' || Array.isArray(a)) fail('Each action is an object with "do".');
        const name = a.do === 'color' ? 'colour' : a.do === 'recolor' ? 'recolour' : a.do === 'paint' ? (a.sample ? 'finish' : 'colour') : a.do === 'light' ? 'lamps' : a.do;
        if (name === 'undo') fail('undo cannot be mixed with other actions; send {"actions":[{"do":"undo"}]} alone.');
        if (!Object.hasOwn(DO, name)) fail(`Unknown action "${a.do}". "do" is one of: ${ACTION_NAMES.join(', ')}.`);
        if (typeof name !== 'string') fail(`Each action needs "do", one of: ${ACTION_NAMES.join(', ')}.`);
        if (MANY.includes(name) && Array.isArray(a.ids) && a.id === undefined) { // the same change to several pieces
          if (!a.ids.length || a.ids.length > 40) fail('"ids" is a list of 1 to 40 ids.');
          for (const id of a.ids) lines.push(`${a.do}: ${DO[name](W, { ...a, ids: undefined, id })}`);
        } else { W.put = []; lines.push(`${a.do}: ${DO[name](W, a)}`); if (a.room && ['add', 'place', 'invent', 'copy', 'move', 'build_in'].includes(name)) for (const id of W.put) { const m = elsewhere(W, id, a); if (m) lines[lines.length - 1] += `. WARNING: ${m}`; } }
      } catch (e) { if (back) W.items = back; ok = false; if (!(e instanceof Error) || /TypeError|RangeError/.test(e.name)) console.warn('action failed', e); lines.push(`${a && typeof a.do === 'string' ? a.do.slice(0, 24) : 'action'}: error: ${e instanceof TypeError || e instanceof RangeError ? 'this action could not be read; check its fields against the ACTIONS list' : e.message}`); }
    }
    if (lenient) ok = lines.some((l) => !/: error: /.test(l)); // ideas: what cannot be done is left out
    W.lift = null;
    if (ok && !lenient) { // one look at the rooms that were touched, so the AI hears of trouble it caused without asking
      const ids = [...W.touched].filter((k) => k.startsWith('item:')).map((k) => k.slice(5)), where = new Set();
      for (const id of ids) for (const m of [was, W.items]) { const p = m.get(id) || (!m.out.has(id) && B.placements.get(id)), d = p && defOf(p.item); if (d) where.add(roomOfPlacement(p, d)); }
      if (where.size && where.size <= 6) {
        const old = new Set(problems({ items: was }, where, true)), told = lines.join('\n'), fresh = problems(W, where).filter((m) => !old.has(m) && !told.includes(m.slice(m.indexOf(') ') + 2, m.indexOf(') ') + 40)));
        lines.push(fresh.length ? `check: NEW PROBLEMS in ${[...where].join(', ')}: ${fresh.slice(0, 6).join('; ')}. Fix them unless they are meant.` : `check: no new problems in ${[...where].join(', ')}.`);
      }
    }
    return { ok, lines, W };
  }
  const nowW = () => ({ items: state.items(), refs: new Map() });
  /** where changed pieces ended up, in words, and whether the user can see them: one line each */
  function report(ids, view = true) {
    const W = nowW(), out = [];
    for (const id of ids) { const p = W.items.get(id), def = p && defOf(p.item); if (!def) continue; if (out.length > 13) { out.push(`and ${ids.length - out.length} more`); break; } out.push(`${def.label} (${id}) is ${settler.placeWords(W, id)}${view ? `; ${settler.seen(W, id)}` : ''}`); }
    return out;
  }
  const HARD = /overlaps|runs into|outside the lot|hangs in the air|sticks through|pokes into|built-in|stairwell|in front of a (door|walkway)|blocked by|does not fit in its wall|not in a wall/;
  /** what is plainly wrong with these pieces now: [{id, text (for the AI), plain (for the user)}]. `was`: id -> placement before; old trouble is not repeated */
  function troubles(ids, was = new Map()) {
    const W = nowW(), set = new Set(ids), roomsNow = new Set(ids.map((id) => W.items.get(id)).filter((p) => p && defOf(p.item)).map((p) => roomOfPlacement(p, defOf(p.item))).concat(ids.filter((id) => B.info.has(id)).map((id) => roomOfPlacement(B.placements.get(id), B.defs[id])))), before = copyItems(W.items); for (const [id, p] of was) if (p) { before.set(id, p); before.out.delete(id); } else { before.delete(id); if (B.info.has(id)) before.out.add(id); }
    const old = new Set(problems({ items: before }, roomsNow, true)), now = problems(W, roomsNow); settled();
    return now.filter((m) => HARD.test(m) && !old.has(m)).map((m) => ({ m, id: ids.find((k) => m.startsWith(k + ' (')) || ids.find((k) => m.includes(` ${k} (`)) || (/hangs in the air/.test(m) ? ids[0] : undefined) })).filter((q) => q.id && set.has(q.id)).map(({ m, id }) => ({ id, text: m, plain: plainly(W, m) }));
  }
  function plainly(W, m) { for (const [k, m2] of B.info) if (m.startsWith(k + ' (')) m = m.replace(`${k} (${B.defs[k].label})`, `the ${m2.name.toLowerCase()}`); for (const [k, p] of W.items) if (m.includes(k + ' (')) m = m.replace(`${k} (${defOf(p.item)?.label})`, `the ${(defOf(p.item)?.label || '').toLowerCase()}`); m = m.replace(/ \(a counter,[^)]*\)?/, ''); return m[0].toUpperCase() + m.slice(1); }
  /** loads what a list of actions names, so that the real shape of a new table is known when something is put on it */
  async function prepare(list) { list = (Array.isArray(list) ? list : []).map((a) => (a && a.do === 'swap' ? { ...a, item: byWords(a.item) } : a)); await Promise.race([Promise.all(list.map((a) => a && typeof a.item === 'string' && defOf(a.item) && defOf(a.item).surface ? items.proto(a.item).then(items.knowTop).catch(() => {}) : null)), new Promise((r) => setTimeout(r, 4000))]); }
  /** the difference between a checked copy and the design, as state ops */
  function opsOf(W) {
    const d = state.design, ops = [], now = state.items(), used = new Set([...W.items.values()].map((p) => baseItem(p.item)));
    for (const k of Object.keys(W.specs)) if (W.specs[k].fitted && !used.has(k)) delete W.specs[k]; // the shape of a built-in piece lives as long as the piece
    for (const k of new Set([...Object.keys(d.specs), ...Object.keys(W.specs)])) if (JSON.stringify(d.specs[k]) !== JSON.stringify(W.specs[k])) ops.push({ t: 'spec', k, v: W.specs[k] });
    for (const k of new Set([...Object.keys(d.surf), ...Object.keys(W.surf)])) if (JSON.stringify(d.surf[k]) !== JSON.stringify(W.surf[k])) ops.push({ t: 'surf', k, v: W.surf[k] });
    for (const k of new Set([...now.keys(), ...now.out, ...W.items.keys(), ...(W.items.out || [])])) { const a = valueOf(now, k), b = valueOf(W.items, k); if (JSON.stringify(a) !== JSON.stringify(b)) ops.push({ t: 'item', k, v: b || null }); }
    if (JSON.stringify(d.env) !== JSON.stringify(W.env)) ops.push({ t: 'env', v: W.env });
    return ops;
  }
  /** the placement of an id in a map of placements; built-in pieces that a map does not name are as built; null when it is not there */
  const valueOf = (map, k) => map.get(k) || (map.out && map.out.has(k) ? null : B.placements.get(k)) || null;
  function setValue(W, k, v) { if (JSON.stringify(valueOf(W.items, k)) === JSON.stringify(v || null)) return false; if (v) { W.items.set(k, clone(v)); W.items.out.delete(k); keepSpec(W, v.item); W.touched.add('item:' + k); } else takeOut(W, k); return true; }

  /* ---------- put back: the house without changes, or the user's own current design ---------- */
  function targetOf(which) {
    const d = which === 'original' ? { surf: {}, items: {}, specs: {} } : current() || { surf: {}, items: {}, specs: {} };
    return { surf: d.surf, specs: d.specs || {}, item: (k) => (Object.hasOwn(d.items, k) ? d.items[k] : state.base(k)) || null, ids: () => [...new Set([...Object.keys(d.items), ...state.asBuilt.keys(), ...Object.keys(state.design.items)])] };
  }
  const roomOfId = (k, p) => { const def = defOf(p.item), m = B.info.get(k); if (m && B.still(k, p)) return m.level ? roomId(rooms.find((r) => r.slug === m.room && r.level === m.level) || rooms[0]) : 'yard'; return def ? roomOfPlacement(p, def) : ''; };
  /** scope: {} everything | {room: id} | {ids: [..]} | {sids: [..]}. Changes W; returns what was put back */
  function putBack(W, which, scope = {}) {
    const T = targetOf(which), done = { items: [], sids: [] }, all = !scope.room && !scope.ids && !scope.sids, had = (k) => !!catalog[baseItem((T.item(k) || {}).item || '')];
    for (const [k, v] of Object.entries(T.specs)) if (!W.specs[k] && (all || scope.room || scope.ids)) { W.specs[k] = clone(v); W.touched.add('spec:' + k); if (!catalog[k]) try { registerSpec(k, pieceSpec(v).spec); } catch (e) { delete W.specs[k]; } }
    const sids = scope.sids || (scope.ids ? [] : [...new Set([...Object.keys(W.surf), ...Object.keys(T.surf)])].filter((s) => all || (M.surfaces[s] && (scope.room === 'yard' ? M.surfaces[s].rooms.includes('outside') && !/^(wall|floor|ceiling|cab|counter|tile|backsplash):/.test(s) : M.surfaces[s].rooms.includes(scope.room.replace('@2', '')) && !M.surfaces[s].rooms.includes('outside')))));
    for (const s of sids) { const v = T.surf[s]; if (JSON.stringify(W.surf[s]) === JSON.stringify(v)) continue; if (v === undefined) delete W.surf[s]; else W.surf[s] = clone(v); W.touched.add('surf:' + s); done.sids.push(s); }
    if (scope.sids) return done;
    const every = new Set([...T.ids(), ...W.items.keys(), ...W.items.out]); let ids = scope.ids || [...every];
    if (scope.ids) { // with what belongs to it; what stands on it goes along
      const roots = scope.ids.slice(); for (const k of roots) { const root = B.info.has(k) ? k : k.includes('~') && B.info.has(k.slice(0, k.lastIndexOf('~'))) ? k.slice(0, k.lastIndexOf('~')) : null; if (root) ids = [...new Set([...ids, root, ...B.kin(root), ...mates(W, root)])]; }
      for (const k of ids.slice()) for (const o of B.info.keys()) if (!ids.includes(o) && B.kin(o).includes(k) && W.items.has(o) && !B.still(o, W.items.get(o)) && W.items.out.has(k)) ids.push(o); // the tap comes back with the sink that belongs to it
    } else if (scope.room) ids = ids.filter((k) => [valueOf(W.items, k), T.item(k)].some((p) => p && roomOfId(k, p) === scope.room));
    const moved = [];
    for (const k of ids) { const now = valueOf(W.items, k), v = T.item(k); if (v && !had(k) && !defOf(v.item)) continue; if (scope.ids && now && v) moved.push([k, now, riders(W, k, now, defOf(now.item))]); if (setValue(W, k, v)) done.items.push(k); }
    for (const [k, now, on] of moved) { const p = valueOf(W.items, k); if (!on.length || !p || JSON.stringify(p) === JSON.stringify(now)) continue; W.items.set(k, clone(p)); carry(W, k, now, defOf(now.item), true); for (const q of on) { const t = T.item(q), n = W.items.get(q); if (t && n && Math.hypot(...[0, 1, 2].map((i) => t.at[i] - n.at[i])) < 0.35 && Math.abs(((t.rz - n.rz) % 360 + 540) % 360 - 180) < 1) W.items.set(q, { ...clone(t), item: n.item, s: n.s, tint: n.tint }); } }
    return done;
  }
  /** how much would change: {items, sids} counts, for the menu. Nothing is touched */
  function differs(which, scope) { const n = putBack(workingCopy(), which, scope); return { items: n.items.length, sids: n.sids.length, ids: n.items, list: n.sids }; }
  /** a name for a taken-out piece ("the toilet" that was removed), or null */
  function wordsGone(W, text) { const q = words(text).filter((w) => w !== 'the'); if (!q.length) return null; const l = [...W.items.out].filter((k) => q.every((w) => `${B.info.get(k).name} ${B.info.get(k).kind} ${k}`.toLowerCase().includes(w))); return l.length === 1 ? l[0] : l.find((k) => B.info.get(k).kind === q[q.length - 1]) || null; }

  /** apply a checked plan. `group` keeps several calls of one answer in a single undo step */
  async function commit(W, label, group) {
    const ops = opsOf(W);
    await Promise.all(ops.filter((o) => o.t === 'surf' && o.v && o.v.f).map((o) => surfaces.ensure(o.v).catch(() => {})));
    const did = ops.length ? state.commit(label, ops, group ? { merge: group, hold: true } : {}) : false;
    return { did, ops };
  }
  /** a design description as data for a card: what an answer or an idea changed */
  function describe(ops) {
    const out = [];
    for (const o of ops) {
      if (o.t === 'surf') out.push({ kind: 'surf', sid: o.k, sel: o.v || null });
      else if (o.t === 'item') out.push({ kind: 'item', id: o.k, p: o.v });
      else if (o.t === 'env') out.push({ kind: 'env', env: o.v });
    }
    return out;
  }
  /** ops for one placement changed by hand, with what stands on the piece taken along */
  function opsWith(id, p) {
    const W = workingCopy(), old = valueOf(W.items, id); if (!old) return [{ t: 'item', k: id, v: p }];
    W.items.set(id, clone(p)); W.items.out.delete(id); carry(W, id, old, defOf(old.item));
    return [{ t: 'item', k: id, v: p }, ...opsOf(W).filter((o) => o.t === 'item' && o.k !== id)];
  }
  /** can this loose piece go into the wall behind it? Nothing is changed */
  function canBuildIn(id) { const p = state.item(id), d = p && defOf(p.item); if (!d || !p.level || d.attach !== 'floor' || d.flat || B.info.has(id)) return false; if (!/^(bookcase|cabinet|buffet|dresser|console|media|wardrobe|shelf)$/.test(roleOf(p.item, d)) && !/cabinet|shel|book|shoe|locker|cubb|wardrobe|dresser|sideboard|credenza/i.test(d.label)) return false; const c = centreOf(p, d), back = [-Math.sin(p.rz * RAD), Math.cos(p.rz * RAD)], h = (d.hi[1] - d.lo[1]) * (p.s || 1) / 2; if (!recess.runAt([c[0] + back[0] * h, c[1] + back[1] * h], p.level, p.rz, 0.8)) return false; return plan([{ do: 'build_in', id }]).ok; }
  /** what an answer did to the design of the rooms it touched: one line each, advice only */
  function designNotes(before, ids) {
    const now = nowW(), out = [], seen = new Set();
    for (const id of ids) for (const map of [now.items, before]) {
      const p = valueOf(map, id), def = p && defOf(p.item); if (!def || !p.level) continue;
      const room = items.roomOf(p, def).def; if (!room || seen.has(room)) continue; seen.add(room); if (seen.size > 3) break;
      const t = design.compare(design.study({ items: before }, room), design.study(now, room)); if (t) out.push(`DESIGN, ${room.label.toLowerCase()}: ${t}.`);
    }
    settled(); return out;
  }
  return { design, designNotes, itemsNow: () => copyItems(state.items()), canBuildIn, recess, putBack, differs, valueOf, builtIn, opsWith, arranger, settler, report, troubles, prepare, look, find, problems, plan, commit, opsOf, describe, workingCopy, viewerPlace, roomId, findRoom, bbox, sizeOf, rooms: () => rooms.map((r) => ({ id: roomId(r), label: r.label, level: r.level, bounds: bbox(r.poly).map(r1), area: Math.round(r.area) })) };
}
