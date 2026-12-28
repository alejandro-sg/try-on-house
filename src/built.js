/* The built-in pieces of the house (sinks, cabinets, doors, windows, fences...) as pieces that can be moved, swapped, coloured and taken out.
 * While one is where it was built the house draws it, with its baked light, and nothing here costs anything. Once it is moved or swapped its
 * triangles leave the house (house.show, house.follow) and the item system draws what is there instead. Contract: house/PARTS.md.
 *   placements  id -> placement as built       defs  id -> catalogue entry       still(id, p)  is it as built, colour aside
 *   goneIn(map) which are not in their place in a design       kin(id)  what belongs to it (the tap of a sink, the counter of a vanity) */
import * as THREE from 'three';
import { FT, toThree } from './lit.js';

const RAD = Math.PI / 180;
export const isBuilt = (id) => typeof id === 'string' && id.startsWith('b:');
/** kinds that may stand in for each other, the nearest first */
export const KIN_KINDS = { __proto__: null, sink: ['sink', 'vanity'], vanity: ['vanity', 'sink'], tub: ['tub', 'shower'], shower: ['shower', 'tub'], basecab: ['basecab', 'tallcab', 'island'], wallcab: ['wallcab', 'shelf'], tallcab: ['tallcab', 'basecab'], island: ['island', 'basecab'], can: ['can'], sconce: ['sconce', 'lightbar', 'coachlight'], lightbar: ['lightbar', 'sconce'], coachlight: ['coachlight', 'sconce'], door: ['door', 'frontdoor'], frontdoor: ['frontdoor', 'door'], fence: ['fence', 'gate'], gate: ['gate', 'fence'], washer: ['washer', 'dryer'], dryer: ['dryer', 'washer'], shelf: ['shelf', 'wallcab', 'rod'], rod: ['rod', 'shelf'], towelbar: ['towelbar', 'tpholder'], cooktop: ['cooktop', 'range', 'oven'], range: ['range', 'oven', 'cooktop'], oven: ['oven', 'range', 'microwave', 'cooktop'], microwave: ['microwave', 'oven'], showerhead: ['showerhead', 'faucet'] };
/** runs and gaps: a new piece takes the width of the old one */
const RUN = new Set(['fence', 'gate', 'gutter', 'counter', 'rod', 'stairrail', 'basecab', 'wallcab', 'tallcab', 'shelf']), GAP = new Set(['fridge', 'oven', 'microwave', 'dishwasher', 'cooktop', 'washer', 'dryer', 'tub', 'shower', 'showerdoor']);
export const widthRule = (kind) => (RUN.has(kind) ? 'run' : GAP.has(kind) ? 'gap' : '');
/** what goes with the old piece when another one takes its place: a new sink brings its own tap, a new cabinet keeps the counter on top */
const LEAVES = { __proto__: null, sink: /^(faucet)$/, vanity: /^(sink|faucet|counter)$/, tub: /^(faucet|showerhead|showerdoor)$/, shower: /^(faucet|showerhead|showerdoor)$/, island: /^(counter|sink|faucet|cooktop)$/, cooktop: /^$/, door: /^other$/ };
const levelOf = (l) => (l === 1 || l === 'f1' ? 1 : l === 2 || l === 'f2' ? 2 : 0);

export function createBuilt(house) {
  const list = house.builtList, placements = new Map(), defs = Object.create(null), num = new Map(), info = new Map(), tris = new Map(), v = new THREE.Vector3(), o3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const p of house.parts) if (p.built) { if (!tris.has(p.built)) tris.set(p.built, []); tris.get(p.built).push(p); }
  list.forEach((m, i) => {
    const own = tris.get(i + 1); if (!own || !m || !isBuilt(m.id) || !Array.isArray(m.at)) return; // nothing drawn, nothing to pick
    const at = m.at.map((c) => Math.round(c * 1000) / 1000), rz = Math.round((((m.rz || 0) % 360) + 360) % 360 * 10) / 10, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    toThree(at, o3);
    const c = Math.cos(rz * RAD), s = Math.sin(rz * RAD), ox = at[0] * FT, oy = at[2] * FT, oz = -at[1] * FT;
    for (const p of own) for (let k = 0; k < p.nv; k++) { const x = p.pos[k * 3] - ox, y = p.pos[k * 3 + 1] - oy, z = p.pos[k * 3 + 2] - oz, q = [(x * c - z * s) / FT, -(x * s + z * c) / FT, y / FT]; for (let a = 0; a < 3; a++) { if (q[a] < lo[a]) lo[a] = q[a]; if (q[a] > hi[a]) hi[a] = q[a]; } }
    const colours = m.colours && Object.keys(m.colours).length ? m.colours : {}, tints = {}, slots = new Map();
    for (const [slot, sid] of Object.entries(colours)) { if (!own.some((p) => p.kind === 'std' && p.sid === sid)) continue; tints[slot] = slot[0].toUpperCase() + slot.slice(1).replace(/_/g, ' '); slots.set(sid, slot); }
    const level = levelOf(m.level), attach = ['floor', 'wall', 'ceiling', 'surface', 'opening'].includes(m.attach) ? m.attach : 'floor';
    num.set(m.id, i + 1); info.set(m.id, { ...m, level, slots, parts: own });
    placements.set(m.id, { item: m.id, level, at, rz, s: 1, tint: {} });
    defs[m.id] = { label: m.name || m.kind, cat: 'Built in', role: m.kind, tints, attach, where: m.side === 'out' || !level ? 'out' : 'in', lamp: null, surface: !!m.surface, flat: false, wall_z: null, note: '', pick: false, lo, hi, tris: own.reduce((n, p) => n + p.idx.length / 3, 0), src: 'built' };
  });
  /** every piece that belongs to one: its own parts, and theirs */
  const BASE = /^(basecab|tallcab|vanity|island)$/, over = (a, b) => a && b && a[0] < b[3] - 0.3 && b[0] < a[3] - 0.3 && a[1] < b[4] - 0.3 && b[1] < a[4] - 0.3 && Math.abs(a[5] - b[2]) < 0.5;
  /** a counter that lies on several cabinets stays when one of them goes */
  const shared = (m) => m.kind === 'counter' && [...info.values()].filter((q) => BASE.test(q.kind) && over(q.box, m.box)).length > 1;
  const under = new Map(); for (const [id, m] of info) if (m.on && info.has(m.on) && !shared(m)) { if (!under.has(m.on)) under.set(m.on, []); under.get(m.on).push(id); }
  const kinMemo = new Map();
  function kin(id) { if (!kinMemo.has(id)) kinMemo.set(id, kinOf(id)); return kinMemo.get(id).slice(); }
  function kinOf(id) { const out = new Set(), todo = [id]; while (todo.length) { const k = todo.pop(), m = info.get(k); for (const q of [...((m && m.with) || []), ...(under.get(k) || [])]) if (q !== id && info.has(q) && !out.has(q)) { out.add(q); todo.push(q); } } return [...out]; }

  const near = (a, b) => Math.abs(a - b) < 0.002;
  /** as built, apart from its colour */
  function still(id, p) { const b = placements.get(id); return !!b && !!p && p.item === id && near(p.at[0], b.at[0]) && near(p.at[1], b.at[1]) && near(p.at[2], b.at[2]) && Math.abs(((p.rz - b.rz) % 360 + 540) % 360 - 180) < 0.06 && (p.s || 1) === 1; }
  /** numbers of the pieces that a design has taken from their place. `map` is state.items(), with the removed ones in map.out */
  function goneIn(map) { const set = new Set(api.cutOff ? api.cutOff(map) : []); if (!num.size) return set; for (const id of map.out || []) if (num.has(id)) set.add(num.get(id)); for (const [id, p] of map) if (num.has(id) && !still(id, p)) set.add(num.get(id)); return set; }

  /* the shape of a piece from the house's own triangles, around its own base point */
  const protos = new Map();
  function proto(id) {
    if (protos.has(id)) return protos.get(id);
    const m = info.get(id), b = placements.get(id), org = toThree(b.at), prims = m.parts.map((part) => {
      const pos = new Float32Array(part.pos.length), nrm = new Float32Array(part.nrm.length);
      for (let k = 0; k < part.nv; k++) { v.fromArray(part.pos, k * 3).sub(org).applyAxisAngle(up, -b.rz * RAD).toArray(pos, k * 3); v.fromArray(part.nrm, k * 3).applyAxisAngle(up, -b.rz * RAD).toArray(nrm, k * 3); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2)); geo.setAttribute('aAO', new THREE.BufferAttribute(new Float32Array(part.nv).fill(1), 1));
      geo.setIndex(new THREE.BufferAttribute(part.idx, 1)); geo.computeBoundingSphere(); geo.computeBoundingBox();
      return { geo, k: 'house', part, spin: false, slot: m.slots.get(part.sid) };
    });
    const pr = { id, def: defs[id], prims, c: new THREE.Vector3(), h: 1 }; protos.set(id, pr);
    return pr;
  }
  /** the rectangle an opening piece fills: {at (middle of its foot), w, h, id} */
  function openingOf(id) {
    const m = info.get(id), d = defs[id]; if (!m || d.attach !== 'opening') return null;
    const o = house.manifest.openings.find((q) => q.id === m.opening); if (!o) return { at: m.at, w: d.hi[0] - d.lo[0], h: d.hi[2] - d.lo[2] };
    const thinX = o.rect[2] - o.rect[0] < o.rect[3] - o.rect[1], mid = [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2]; let a = -1e9, b = 1e9;
    for (const q of [[o.rect[0], o.rect[1]], [o.rect[2], o.rect[3]]]) { const t = thinX ? q[1] : q[0]; a = Math.max(a, t); b = Math.min(b, t); }
    return { at: [mid[0], mid[1], o.sill], w: a - b, h: o.head - o.sill, deep: thinX ? o.rect[2] - o.rect[0] : o.rect[3] - o.rect[1] };
  }
  /** the parts that a new piece makes needless */
  const ownTap = (def) => def.attach === 'floor' || def.attach === 'wall' || !!(def.spec && def.spec.parts.some((p) => p.c === 'faucet' || p.c === 'tap'));
  function leaves(id, def) { const m = info.get(id), re = m && LEAVES[m.kind]; return re ? kin(id).filter((k) => re.test(info.get(k).kind) && !(m.kind === 'sink' && !ownTap(def))) : []; }
  const api = { cutOff: null, numOf: (id) => num.get(id), placements, defs, info, kin, still, goneIn, proto, openingOf, leaves, idOf: (n) => (list[n - 1] ? list[n - 1].id : null), get size() { return num.size; } }; // cutOff(map): outlets and vents that a recess in the wall takes away, set by settle.js
  return api;
}
