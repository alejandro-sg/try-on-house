/* The design (differences from today's house), undo/redo, and storage (localStorage). */
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/* Saved designs come back from storage or the database and may be old, cut short or not ours at all: only what has the right shape is taken in,
 * and the maps have no prototype, so a key such as "constructor" or "__proto__" is just a key. */
const HEX = /^#[0-9a-f]{6}$/i, fin = (v) => typeof v === 'number' && Number.isFinite(v);
const bag = (o) => Object.assign(Object.create(null), o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const okKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 120;
/** a placement in its stored form, or undefined when it cannot be one */
export function tidyItem(p) {
  if (!p || typeof p !== 'object' || typeof p.item !== 'string' || !p.item || p.item.length > 120 || !Array.isArray(p.at) || p.at.length < 3 || !p.at.slice(0, 3).every((v) => fin(v) && Math.abs(v) < 1e4)) return undefined;
  const tint = {}; if (p.tint && typeof p.tint === 'object') for (const [k, v] of Object.entries(p.tint).slice(0, 24)) if (okKey(k) && typeof v === 'string' && HEX.test(v)) tint[k] = v.toLowerCase();
  const cut = tidyCut(p.cut);
  return { item: p.item, level: p.level === 1 || p.level === 2 ? p.level : 0, at: p.at.slice(0, 3), rz: fin(p.rz) ? p.rz : 0, s: fin(p.s) && p.s > 0 ? Math.max(0.25, Math.min(4, p.s)) : 1, tint, ...(cut ? { cut } : {}) };
}
/** the hole of a built-in piece (house/RECESS.md); the guard works it out again from the piece itself */
function tidyCut(c) {
  if (!c || typeof c !== 'object' || !okKey(c.wall) || ![c.a, c.b, c.z0, c.depth].every((v) => fin(v) && Math.abs(v) < 200) || !Array.isArray(c.top) || c.top.length < 2 || c.top.length > 40 || !c.top.every((q) => Array.isArray(q) && fin(q[0]) && fin(q[1]))) return undefined;
  return { wall: c.wall, a: c.a, b: c.b, z0: c.z0, depth: c.depth, top: c.top.map((q) => [q[0], q[1]]) };
}
function tidySurf(v) {
  if (!v || typeof v !== 'object') return undefined;
  const out = {};
  if (typeof v.c === 'string' && HEX.test(v.c)) out.c = v.c.toLowerCase(); else if (typeof v.f === 'string' && typeof v.o === 'string' && v.f.length < 60 && v.o.length < 80) { out.f = v.f; out.o = v.o; }
  if (typeof v.p === 'string' && v.p.length < 24) out.p = v.p;
  return Object.keys(out).length ? out : undefined;
}
function tidyEnv(e, def) {
  const out = clone(def); if (!e || typeof e !== 'object') return out;
  if (fin(e.month) && e.month >= 1 && e.month <= 12) out.month = Math.round(e.month);
  if (fin(e.hour) && e.hour >= 0 && e.hour <= 24) out.hour = Math.min(23.98, e.hour);
  if (fin(e.warmth)) out.warmth = Math.max(0, Math.min(1, e.warmth));
  if (e.auto !== undefined) out.auto = !!e.auto;
  if (e.lamps && typeof e.lamps === 'object') for (const g of Object.keys(out.lamps)) { const l = Object.hasOwn(e.lamps, g) ? e.lamps[g] : null; if (l && typeof l === 'object') out.lamps[g] = { on: !!l.on, level: fin(l.level) ? Math.max(0.05, Math.min(1, l.level)) : 1 }; }
  return out;
}
/** a stored design made safe: {surf, items, specs, env} */
function tidyDesign(data, def, asBuilt) {
  const d = data && typeof data === 'object' ? data : {}, out = { surf: bag(), items: bag(), specs: bag(), env: tidyEnv(d.env, def) };
  for (const [k, v] of Object.entries(bag(d.surf)).slice(0, 2000)) { const t = okKey(k) && tidySurf(v); if (t) out.surf[k] = t; }
  for (const [k, v] of Object.entries(bag(d.items)).slice(0, 3000)) { if (!okKey(k)) continue; if (v === null) { if (asBuilt.has(k)) out.items[k] = null; continue; } const t = tidyItem(v); if (t) out.items[k] = t; }
  for (const [k, v] of Object.entries(bag(d.specs)).slice(0, 200)) if (okKey(k) && v && typeof v === 'object' && !Array.isArray(v)) out.specs[k] = clone(v);
  return out;
}

/** `built`: the house's own pieces (sinks, doors, cabinets...), id -> placement. They are listed by items() only once they differ; items().out names the ones taken out */
export function createState(asBuiltList, defaultEnv, built = new Map()) {
  const asBuilt = new Map(asBuiltList.map((p) => [p.id, { item: p.item, level: p.level, at: p.at, rz: p.rz, s: p.s || 1, tint: p.tint || {} }]));
  let design = { surf: bag(), items: bag(), specs: bag(), env: clone(defaultEnv) };
  let undo = [], redo = [], counter = 0, group = null;
  const listeners = [], known = { has: (k) => asBuilt.has(k) || built.has(k), get: (k) => asBuilt.get(k) || built.get(k) };
  const emit = (info) => listeners.forEach((f) => f(info));
  const norm = (p) => (p ? { item: p.item, level: p.level, at: p.at.map((v) => Math.round(v * 1000) / 1000), rz: Math.round(((p.rz % 360) + 360) % 360 * 10) / 10, s: Math.round((p.s || 1) * 100) / 100, tint: p.tint || {}, ...(p.cut ? { cut: p.cut } : {}) } : p);

  function get(op) {
    if (op.t === 'surf') return clone(design.surf[op.k]);
    if (op.t === 'item') return clone(design.items[op.k]);
    if (op.t === 'spec') return clone(design.specs[op.k]);
    return clone(design.env);
  }
  function put(op, v) {
    if (op.t === 'surf') { if (v === undefined) delete design.surf[op.k]; else design.surf[op.k] = clone(v); }
    else if (op.t === 'spec') { if (v === undefined || v === null) delete design.specs[op.k]; else design.specs[op.k] = clone(v); }
    else if (op.t === 'item') {
      if (v !== undefined && v !== null && known.has(op.k) && same(norm(v), norm(known.get(op.k)))) v = undefined;
      if (v === null && !known.has(op.k)) v = undefined;
      if (v === undefined) delete design.items[op.k]; else design.items[op.k] = v === null ? null : norm(v);
    } else design.env = clone(v);
  }
  function run(entry, dir) {
    const kinds = new Set();
    for (const op of dir > 0 ? entry.ops : entry.ops.slice().reverse()) { put(op, dir > 0 ? op.b : op.a); kinds.add(op.t); }
    emit({ kinds, label: entry.label, source: dir > 0 ? 'redo' : 'undo', ops: entry.ops });
  }
  const api = {
    asBuilt, built, base: (k) => known.get(k), guard: null, heal: null, onHeal() {}, // set by main.js: keeps pieces in the lot, puts old designs right
    get design() { return design; },
    on(fn) { listeners.push(fn); },
    /** id -> placement of everything in the house now */
    items() {
      const m = new Map();
      for (const [id, p] of asBuilt) if (design.items[id] === undefined) m.set(id, p);
      m.out = new Set();
      for (const [id, p] of Object.entries(design.items)) if (p) m.set(id, p); else if (built.has(id)) m.out.add(id);
      return m;
    },
    item(id) { const d = design.items[id]; return d === undefined ? known.get(id) : d; },
    newId(item) { let id; do { id = `${String(item).replace(/^b:/, '')}~${(++counter).toString(36)}${Math.random().toString(36).slice(2, 5)}`; } while (known.has(id) || id in design.items); return id; },
    /** ops: [{t:'surf',k,v} | {t:'item',k,v (null removes)} | {t:'env',v}] applied as one undo step */
    commit(label, ops, { merge, hold } = {}) {
      const done = [];
      for (let op of ops) {
        if (op.t === 'item' && op.v && api.guard) op = { ...op, v: api.guard(op.k, op.v) }; // no write puts a piece outside the lot
        const a = get(op);
        put(op, op.t === 'env' ? { ...design.env, ...clone(op.v), lamps: { ...design.env.lamps, ...(clone(op.v).lamps || {}) } } : op.v);
        const b = get(op);
        if (!same(a, b)) done.push({ t: op.t, k: op.k, a, b });
      }
      if (!done.length) return false;
      const lastEntry = undo[undo.length - 1];
      if (merge && lastEntry && lastEntry.merge === merge && (hold || Date.now() - lastEntry.time < 1500)) {
        for (const d of done) { const prev = lastEntry.ops.find((o) => o.t === d.t && o.k === d.k); if (prev) prev.b = d.b; else lastEntry.ops.push(d); }
        lastEntry.time = Date.now(); if (hold) lastEntry.label = label;
        lastEntry.ops = lastEntry.ops.filter((o) => !same(o.a, o.b));
        if (!lastEntry.ops.length) undo.pop();
      } else { undo.push({ label, ops: done, merge, time: Date.now() }); if (undo.length > 200) undo.shift(); }
      redo = [];
      emit({ kinds: new Set(done.map((d) => d.t)), label, source: 'commit', ops: done });
      return true;
    },
    undo() { const e = undo.pop(); if (!e) return null; redo.push(e); run(e, -1); return e.label; },
    redo() { const e = redo.pop(); if (!e) return null; undo.push(e); run(e, 1); return e.label; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    get steps() { return undo.length; },
    isChanged() { return Object.keys(design.surf).length > 0 || Object.keys(design.items).length > 0; },
    /** label of the step undo would take back */
    get lastLabel() { return undo.length ? undo[undo.length - 1].label : ''; },
    get lastMerge() { return undo.length ? undo[undo.length - 1].merge : ''; },
    serialize() { return clone({ v: 1, surf: design.surf, items: design.items, specs: design.specs, env: design.env }); },
    /** replace the design (opening a saved one); undoable as one step */
    open(data, label = 'Open design') {
      const next = tidyDesign(data, defaultEnv, known), told = api.heal ? api.heal(next) : [];
      const ops = [];
      for (const k of new Set([...Object.keys(design.specs), ...Object.keys(next.specs)])) ops.push({ t: 'spec', k, v: next.specs[k] });
      for (const k of new Set([...Object.keys(design.surf), ...Object.keys(next.surf)])) ops.push({ t: 'surf', k, v: next.surf[k] });
      for (const k of new Set([...Object.keys(design.items), ...Object.keys(next.items)])) ops.push({ t: 'item', k, v: next.items[k] });
      ops.push({ t: 'env', v: next.env });
      const did = api.commit(label, ops); if (told.length) api.onHeal(told);
      return did;
    },
    /** a stored design made safe and put right, without opening it */
    read(data) { const d = tidyDesign(data, defaultEnv, known); if (api.heal) api.heal(d); for (const k of Object.keys(d.items)) if (d.items[k]) d.items[k] = norm(d.items[k]); return d; },
    norm,
    /** silent load at start-up (no undo step) */
    restore(data) {
      const next = tidyDesign(data, defaultEnv, known), told = api.heal ? api.heal(next) : [];
      for (const k of Object.keys(next.items)) if (next.items[k]) next.items[k] = norm(next.items[k]);
      design = next;
      undo = []; redo = [];
      emit({ kinds: new Set(['surf', 'item', 'env', 'spec']), label: '', source: 'load', ops: [] });
      if (told.length) api.onHeal(told, data);
    },
  };
  return api;
}

/* ---------- storage ---------- */
/** what is kept on this device for one house: the design as it is now, and the ones saved by name */
export function createStore(home) {
  const KEY = `tray.v1.${home}`; let local = { current: null, designs: {} }, status = 'saved';
  const listeners = [];
  try { const raw = localStorage.getItem(KEY); if (raw) { const v = JSON.parse(raw); if (v && typeof v === 'object') local = { current: v.current || null, designs: v.designs || {} }; } } catch (e) { status = 'retry'; }
  const emit = (what) => listeners.forEach((f) => f(what));
  function persist() { let s = 'saved'; try { localStorage.setItem(KEY, JSON.stringify(local)); } catch (e) { s = 'retry'; } if (s !== status) { status = s; emit('status'); } }
  return {
    get status() { return status; },
    on(fn) { listeners.push(fn); },
    current() { return local.current; },
    designs() { return Object.values(local.designs).sort((a, b) => b.updatedAt - a.updatedAt); },
    saveCurrent(data) { local.current = { data, updatedAt: Date.now() }; persist(); },
    saveDesign(d) { local.designs[d.id] = { ...d, updatedAt: Date.now() }; persist(); emit('designs'); return local.designs[d.id]; }, // {id, name, thumb, data}
    deleteDesign(id) { const d = local.designs[id]; if (!d) return null; delete local.designs[id]; persist(); emit('designs'); return d; },
  };
}
