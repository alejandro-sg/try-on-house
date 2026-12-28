/* What has been tried on is real, the rest is a drawing. This keeps the two apart: for every surface and piece a pool of colour that spreads
 *   from the point that was tapped and drains again when the step is taken back. Driven by the design only; nothing here is stored. */
import * as THREE from 'three';
import { FT, toThree } from './lit.js';
import { inkU } from './ink.js';

const MARKS = [[/^lawn|^fixed:grass/, 1], [/^roof/, 2], [/^siding/, 3], [/^brick/, 7], [/^beds|^fixed:mulch/, 8], [/^(drive|walk|patio|porch|fixed:(street|sidewalk))/, 6]], FULL = 1e4, GONE = -1;

export function createPools({ engine, house, items, surfaces, grass, light, seeds = {}, onDrained }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), jobs = new Set(), realParts = new Map(), realItems = new Map(), hold = new Map(), ghosts = new Map(), box = new Map(), v = new THREE.Vector3();
  let last = null, finished = false, all = null, night = null, sig = new Map();
  for (const p of house.parts) {
    const b = asFam(p); p.mark = b; p.pool = [0, 0, 0, GONE]; const bb = new THREE.Box3(); for (let i = 0; i < p.pos.length; i += 3) bb.expandByPoint(v.set(p.pos[i], p.pos[i + 1], p.pos[i + 2])); box.set(p, bb); house.writePart(p);
  }
  function asFam(p) { for (const [re, k] of MARKS) if (re.test(p.sid)) return k; if (p.sid.startsWith('floor:')) { const b = surfaces.asBuilt(p.sid); return b && /tile/.test(b.f) ? 5 : b && /carpet/.test(b.f) ? 6 : /garage/.test(p.sid) ? 6 : 4; } if (/^(backsplash|tile)/.test(p.sid)) return 5; return 0; }
  const far = (bb, o) => Math.hypot(Math.max(Math.abs(bb.min.x - o.x), Math.abs(bb.max.x - o.x)), Math.max(Math.abs(bb.min.y - o.y), Math.abs(bb.max.y - o.y)), Math.max(Math.abs(bb.min.z - o.z), Math.abs(bb.max.z - o.z)));
  const put = (t, o, w) => { if (t.part) { const q = t.part.pool; q[0] = o.x; q[1] = o.y; q[2] = o.z; q[3] = w; house.writePart(t.part); if (t.part.sid === 'lawn') grass.pool.set(o.x, o.y, o.z, w); } else t.item.uniforms.uPool.value.set(o.x, o.y, o.z, w); };

  /** where the colour starts: the last tapped point when it belongs to this change, otherwise the middle of the view on it, otherwise its own middle */
  function originFor(parts) {
    const has = (sid) => parts.some((p) => p.sid === sid);
    if (last && has(last.sid) && performance.now() - last.t < 9e5) return last.point.clone();
    const r = engine.renderer.domElement.getBoundingClientRect(); for (const [x, y] of [[0.5, 0.5], [0.5, 0.35], [0.35, 0.5], [0.65, 0.5], [0.5, 0.75]]) { const h = house.pick(engine.ray(r.left + r.width * x, r.top + r.height * y)); if (h && has(h.part.sid)) return h.point.clone(); }
    let best = null, d = 1e9; for (const p of parts) { const q = box.get(p).clampPoint(engine.camera.position, new THREE.Vector3()).distanceTo(engine.camera.position); if (q < d) { d = q; best = p; } } return box.get(best).getCenter(new THREE.Vector3());
  }
  function itemOrigin(o) { const h = (o.def.hi[2] - o.def.lo[2]) * FT * (o.p.s || 1), q = toThree(o.p.at); q.y += (o.def.lo[2] * FT) + h * (o.def.attach === 'floor' ? 0.35 : 0.5); if (last && last.id === o.id && performance.now() - last.t < 2e4 && last.point.distanceTo(q) < 4) return last.point.clone(); const w = Math.max(o.def.hi[0] - o.def.lo[0], o.def.hi[1] - o.def.lo[1]) * FT * 0.4; return q.addScaledVector(v.subVectors(engine.camera.position, q).setY(0).normalize(), Math.min(w, 1)); }
  function reach(o) { return Math.hypot(o.def.hi[0] - o.def.lo[0], o.def.hi[1] - o.def.lo[1], o.def.hi[2] - o.def.lo[2]) * FT * (o.p.s || 1); }
  function drop(t) { for (const j of jobs) { j.list = j.list.filter((q) => (t.part ? q.part !== t.part : q.item !== t.item)); if (!j.list.length) jobs.delete(j); } }
  function run(list, origin, ext, up, done) {
    for (const t of list) drop(t); const top = ext + 3.1;
    if (calm.matches || !origin) { for (const t of list) { put(t, origin || v.set(0, 0, 0), up ? FULL : GONE); if (t.part) t.part.under = null, house.writePart(t.part); } if (done) done(); engine.invalidate(); return; }
    const dur = up ? Math.min(2.6, 1.15 + ext * 0.11) : Math.min(1.3, 0.62 + ext * 0.05); jobs.add({ list, origin, top, up, t: 0, dur, done }); for (const t of list) put(t, origin, up ? -0.4 : top); engine.invalidate();
  }
  engine.addHook((dt) => {
    let any = false;
    for (const j of [...jobs]) {
      j.t = Math.min(1, j.t + dt / j.dur); const k = j.up ? Math.pow(j.t, 1.25) : 1 - j.t * j.t * (3 - 2 * j.t), w = -0.4 + (j.top + 0.4) * k; any = true;
      for (const t of j.list) put(t, j.origin, w);
      if (j.t >= 1) { jobs.delete(j); for (const t of j.list) { if (t.part) t.part.under = null; put(t, j.origin, j.up ? FULL : GONE); } if (j.done) j.done(); }
    }
    if (all) { all.t = Math.min(1, all.t + dt / 2.8); const e = all.up ? all.t : 1 - all.t; inkU.uAll.value.w = -0.4 + 78 * Math.pow(e, 2.1); any = true; if (all.t >= 1) { inkU.uAll.value.w = all.up ? FULL : GONE; all = null; } }
    if (night) { night.t = Math.min(1, night.t + dt / 1.5); inkU.uNight.value = night.to ? night.t : 1 - night.t; any = true; if (night.t >= 1) night = null; }
    return any;
  });
  function floor() { const c = engine.camera.position; if (engine.view.mode === 'walk') { const d = engine.camera.getWorldDirection(new THREE.Vector3()); return c.clone().addScaledVector(d, 3); } return toThree([...house.manifest.middle, 4]); }

  const api = {
    hold, ghosts,
    /** the point under the finger, and what it is on */
    tap(hit) { if (hit && hit.point) last = { point: hit.point.clone(), sid: hit.sid || (hit.part && hit.part.sid) || null, id: hit.id || null, t: performance.now() }; },
    get animating() { return jobs.size > 0 || !!all || !!night; },
    get finished() { return finished; },
    /** follow the design: `sids` tried-on surfaces, `ids` tried-on pieces, `looks` a word per thing that changes when it is tried on anew */
    follow({ sids, ids, lamps, looks, instant }) {
      const want = new Set(), fresh = [], again = [], gone = [];
      for (const s of [...sids, ...(seeds.sids || [])]) for (const p of house.bySid.get(s) || []) want.add(p);
      for (const id of [...ids, ...(seeds.ids || [])]) { const b = items.built.info.get(id); if (b && !items.placed.has(id)) for (const p of b.parts) want.add(p); }
      for (const p of want) { const l = looks.get(p.sid) || ''; if (!realParts.has(p)) fresh.push(p); else if (realParts.get(p) !== l) again.push(p); realParts.set(p, l); }
      for (const p of [...realParts.keys()]) if (!want.has(p)) { realParts.delete(p); gone.push(p); }
      const put1 = (list, up, done) => { if (!list.length) return; const o = instant ? null : originFor(list); run(list.map((part) => ({ part })), o, o ? Math.max(...list.map((p) => far(box.get(p), o))) : 0, up, done); };
      put1(fresh, true); if (again.length && !instant) put1(again, true);
      const left = new Set(gone.map((p) => p.sid)); put1(gone, false, () => { let any = false; for (const s of left) any = hold.delete(s) || any; if (any) onDrained(); });
      const on = new Set([...ids, ...(seeds.ids || [])]);
      for (const o of items.placed.values()) if (lamps.has(o.room && o.room.group) && o.def.lamp) on.add(o.id);
      for (const o of items.placed.values()) {
        const real = on.has(o.id) && !ghosts.has(o.id), l = looks.get(o.id) || o.p.item, was = realItems.get(o.id);
        if (real) { if (!was || was.o !== o || was.l !== l) { const keep = was && was.l === l; realItems.set(o.id, { o, l }); if (keep || instant) put({ item: o }, v.set(0, 0, 0), FULL); else { const q = itemOrigin(o); Promise.resolve(o.loading).then(() => { if (items.placed.get(o.id) === o && realItems.has(o.id)) run([{ item: o }], q, reach(o), true); }); } } }
        else if (was) { realItems.delete(o.id); if (was.o !== o || instant) put({ item: o }, v.set(0, 0, 0), GONE); else run([{ item: o }], itemOrigin(o), reach(o), false, ghosts.has(o.id) ? () => { ghosts.delete(o.id); onDrained(); } : null); }
      }
      for (const id of [...realItems.keys()]) if (!items.placed.has(id)) realItems.delete(id);
      engine.invalidate();
    },
    /** how many things are in colour now */ count: () => new Set([...realParts.keys()].map((p) => p.sid)).size + realItems.size,
    isReal: (id) => realItems.has(id), partReal: (sid) => (house.bySid.get(sid) || []).some((p) => realParts.has(p)), calm,
    /** the flat colour that lies under a new one while it spreads */
    under(sid, rgb) { for (const p of house.bySid.get(sid) || []) if (realParts.has(p)) p.under = [...rgb, 1]; },
    /** the whole drawing becomes real, or a drawing again */
    finish(on, instant) { if (finished === on) return; finished = on; const o = floor(); inkU.uAll.value.set(o.x, o.y, o.z, on ? -0.4 : 78); if (instant || calm.matches) { all = null; inkU.uAll.value.w = on ? FULL : GONE; } else all = { t: 0, up: on }; engine.invalidate(true); },
    setNight(on, instant) { const to = on ? 1 : 0; if ((night ? night.to : inkU.uNight.value) === to) return; if (instant || calm.matches) { night = null; inkU.uNight.value = to; } else night = { to, t: 0 }; engine.invalidate(); },
  };
  return api;
}
