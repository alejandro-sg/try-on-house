/* Finishes on the shell: which samples fit a surface, what is there today, applying choices. */
import * as THREE from 'three';
import { getPack } from './net.js';

const lin = (hex) => new THREE.Color(hex).toArray();
/** wall patterns: drawn in the shader over any wall colour */
export const PATTERNS = [['', 'Plain'], ['limewash', 'Limewash'], ['slats', 'Wood slats'], ['shiplap', 'Shiplap'], ['panel', 'Panel moulding'], ['stripe', 'Wide stripe'], ['twotone', 'Two-tone, lower half']];
const PAT_INDEX = Object.fromEntries(PATTERNS.map(([k], i) => [k, i]));
const hexOf = (rgb) => '#' + new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]).getHexString();

export function createSurfaces(engine, house, app, base) {
  const fams = app.finishes, manifest = house.manifest, loaded = new Map();
  const match = (pattern, sid) => (pattern.endsWith('*') ? sid.startsWith(pattern.slice(0, -1)) : pattern === sid);
  const famCache = new Map();
  let applied = {}, hl = [];

  function familiesFor(sid) {
    if (!famCache.has(sid)) famCache.set(sid, Object.keys(fams).filter((f) => fams[f].surfaces.some((p) => match(p, sid))));
    return famCache.get(sid);
  }
  const mainPart = (sid) => { let top; for (const p of house.bySid.get(sid) || []) if (p.kind === 'std' && (!top || p.idx.length > top.idx.length)) top = p; return top; };
  function selectable(sid) {
    const s = manifest.surfaces[sid];
    return !!s && s.recolour && !sid.startsWith('fixed:') && !!mainPart(sid);
  }
  /** the sample that the house came with: {f, o}, or null when it is a colour of its own */
  function asBuilt(sid) { return (manifest.surfaces[sid] || {}).built || null; }
  const option = (sel) => sel && sel.f && fams[sel.f] ? fams[sel.f].options.find((o) => o.id === sel.o) : null;
  function specFor(part, sel) {
    if (!sel) return null;
    const pat = part.sid.startsWith('wall:') ? PAT_INDEX[sel.p] || 0 : 0;
    if (pat) { const { p, ...rest } = sel; const plain = rest.c || rest.f ? specFor(part, rest) : null; return { ...(plain || part.base), pat }; }
    if (sel.c) return { color: lin(sel.c), rough: part.base.maps.rgh ? 0.6 : part.base.rough, metal: 0, maps: { col: '', nrm: part.base.maps.col ? '' : part.base.maps.nrm, rgh: '' }, repeat: part.base.repeat };
    const o = option(sel); if (!o) return null;
    const m = o.maps || {};
    return { color: lin(o.color), rough: m.rgh ? 1 : o.rough, metal: o.metal || 0, maps: { col: m.col || '', nrm: m.nrm || '', rgh: m.rgh || '' }, repeat: o.repeat ? [1 / o.repeat[0], 1 / o.repeat[1]] : part.base.repeat };
  }
  /** make sure the textures of a choice are in memory */
  async function ensure(sel) {
    const o = option(sel); if (!o || !o.maps) return;
    const need = Object.values(o.maps).filter((n) => !house.bitmaps.has('tex/' + n));
    if (!need.length) return;
    const file = fams[sel.f].pack; if (!file) throw new Error('missing texture ' + need[0]);
    if (!loaded.has(file)) loaded.set(file, getPack(base, file, app.packs[file]).then((p) => house.addImages(p, 'tex/')).catch((e) => { loaded.delete(file); throw e; }));
    await loaded.get(file);
  }
  function setOne(sid, sel) {
    const built = asBuilt(sid);
    const same = sel && built && !sel.p && sel.f === built.f && sel.o === built.o;
    for (const p of house.bySid.get(sid) || []) if (p.kind === 'std') house.setSpec(p, tints.has(p) ? specFor(p, { c: tints.get(p) }) : sel && !same ? specFor(p, sel) : null);
  }
  let tints = new Map(); // house part -> colour of its own, for a single door or cabinet
  function label(sid) {
    const s = manifest.surfaces[sid]; if (!s) return '';
    return s.label.replace(': ', ', ');
  }
  const api = {
    fams, familiesFor, selectable, asBuilt, option, label, ensure,
    /** apply a whole map sid -> choice (the design); surfaces not in it go back to as built */
    async applyAll(map) {
      await Promise.all(Object.values(map).map((s) => ensure(s).catch(() => {})));
      for (const sid of new Set([...Object.keys(applied), ...Object.keys(map)])) if (JSON.stringify(applied[sid]) !== JSON.stringify(map[sid])) setOne(sid, map[sid]);
      applied = JSON.parse(JSON.stringify(map));
      engine.invalidate(true);
    },
    /** colours of single built-in pieces that stand where they were built: Map house part -> '#rrggbb' */
    setTints(map) {
      const sids = new Set(); for (const p of new Set([...tints.keys(), ...map.keys()])) if (tints.get(p) !== map.get(p)) sids.add(p.sid);
      if (!sids.size) return; tints = map; for (const sid of sids) setOne(sid, applied[sid]); engine.invalidate(true);
    },
    specFor, /** how a house part looks now, its own colour aside */ finish(part, hex) { if (part.kind !== 'std') return part.spec; if (hex) return specFor(part, { c: hex }); const sel = applied[part.sid]; return (sel && specFor(part, sel)) || part.base; },
    current(sid) { const a = applied[sid]; return a && !a.c && !a.f ? { ...(asBuilt(sid) || {}), p: a.p } : a || asBuilt(sid); },
    /** a choice in its shortest form; undefined when it is what the surface has today */
    tidy(sid, sel) {
      if (!sel) return undefined;
      const b = asBuilt(sid), out = {};
      if (sel.c) out.c = sel.c.toLowerCase(); else if (sel.f && !(b && b.f === sel.f && b.o === sel.o)) { out.f = sel.f; out.o = sel.o; }
      if (sel.p && PAT_INDEX[sel.p] && sid.startsWith('wall:')) out.p = sel.p;
      return Object.keys(out).length ? out : undefined;
    },
    patternName(sel) { const p = PATTERNS.find((x) => x[0] === ((sel && sel.p) || '')); return p ? p[1] : 'Plain'; },
    /** rooms that flow into each other without a door (same lamp circuit, no door between) */
    openPlan(room) {
      const g = house.groupOf[room]; if (!g) return [room];
      const set = new Set(manifest.lampGroups[g].rooms);
      for (const o of manifest.openings) if (o.kind === 'door' && o.rooms[0] !== o.rooms[1]) for (const r of o.rooms) { const other = o.rooms.find((x) => x !== r); if (r !== room && set.has(r) && set.has(other) && manifest.openings.every((q) => q.kind !== 'opening' || !q.rooms.includes(r))) set.delete(r); }
      return [...set];
    },
    /** a colour to show for a choice in the UI */
    swatch(sel) { if (!sel) return '#cccccc'; if (sel.c) return sel.c; const o = option(sel); return o ? (o.swatch || o.color) : '#cccccc'; },
    name(sel) { if (!sel) return 'As it was'; if (sel.c) return 'Custom ' + sel.c.toUpperCase(); const o = option(sel); return o ? o.label : sel.p ? api.patternName(sel) : ''; },
    baseColor(sid) { const p = mainPart(sid); return p ? hexOf(p.base.color) : '#cccccc'; },
    /** surfaces a choice spreads to: 'one' | 'room' | 'house' */
    scope(sid, scope) {
      const all = [...house.bySid.keys()].filter(selectable), [kind, room] = sid.split(':');
      if (scope === 'one' || !['wall', 'ceiling', 'floor'].includes(kind)) return [sid];
      if (kind === 'wall' && scope === 'open') { const rooms = api.openPlan(room); return all.filter((s) => s.startsWith('wall:') && rooms.includes(s.split(':')[1])); }
      if (kind === 'wall') return all.filter((s) => s.startsWith(scope === 'room' ? `wall:${room}:` : 'wall:'));
      if (scope === 'room') return [sid];
      if (kind === 'floor') { const fam = familiesFor(sid).join(); return all.filter((s) => s.startsWith('floor:') && s !== 'floor:garage' && familiesFor(s).join() === fam); }
      return all.filter((s) => s.startsWith(kind + ':'));
    },
    hasScope(sid) { return ['wall', 'ceiling', 'floor'].includes(sid.split(':')[0]); },
    pick(ray) {
      const h = house.pick(ray);
      if (!h) return null;
      return { sid: selectable(h.part.sid) ? h.part.sid : null, part: h.part, point: h.point, normal: h.normal, distance: h.distance };
    },
    highlight(sids, strength = 1) {
      house.setHighlight(hl, 0);
      hl = (sids || []).flatMap((s) => (house.bySid.get(s) || []).filter((p) => p.kind === 'std'));
      house.setHighlight(hl, strength);
      engine.invalidate();
    },
  };
  return api;
}
