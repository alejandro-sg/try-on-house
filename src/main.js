/* Start-up and the controller: wires pointer, keyboard and the UI to engine, light, items, surfaces and state. */
import * as THREE from 'three';
import { get, decodeImage } from './net.js';
import { fetchShape } from './shapes.js';
import { loadHouse, inPoly } from './house.js';
import { buildHouse } from './plan/build.js';
import { homeNow, lightFor, furnished, trying, arrived, leaveHome, fellBack } from './plan/home.js';
let own = false; // the visitor's house is being started: when that fails, the example comes back
import { createHomeDialog } from './plan/dialog.js';
import { createEngine } from './engine.js';
import { createLight, GROUP_LABELS } from './light.js';
import { createItems, fmtFeet } from './items.js';
import { createBuilt, KIN_KINDS } from './built.js';
import { createSurfaces, PATTERNS } from './surfaces.js';
import { createActions } from './actions.js';
import { pieceSpec, pieceDef } from './tops.js';
import { createAI, shrinkPhoto, jpegBlob } from './ai.js';
import { connect, ownAI } from './ai/client.js';
import { createAiSettings } from './ai/settings.js';
import { createDictation } from './dictation.js';
import * as kit from 'house-kit';
import { STYLES, USE, usesOf, baseItem, inStyle, rankIn } from './styles.js';
import { createState, createStore } from './state.js';
import { createGrass } from './grass.js';
import { createUI, clock, MONTH_NAMES } from './ui.js';
import { createPools } from './pools.js';
import { houseLines } from './lines.js';
import { createDims } from './dims.js';

const BASE = 'data/';
const $ = (id) => document.getElementById(id);
const RAD = Math.PI / 180;
const TABS = {
  furniture: { title: 'Furniture and decor', in: ['Yours', 'Seating', 'Tables', 'Beds', 'Storage', 'Desks and music', 'Rugs', 'Wall art and mirrors', 'Window coverings', 'Decor', 'Bath', 'Kitchen', 'Cabinets', 'Laundry'], out: ['Patio', 'Yard features', 'Fences and rails', 'Structures', 'Holiday'] },
  plants: { title: 'Plants', in: ['Indoor plants'], out: ['Trees', 'Shrubs and flowers', 'Planters and beds'] },
  lamps: { title: 'Lamps', in: ['Lamps', 'Built-in lights'], out: ['Outdoor lights'] },
};
const local = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };

async function boot() {
  const sprites = {}, ui = createUI(sprites);
  $('retry').addEventListener('click', () => location.reload());
  const canvas = $('view');
  let engine;
  try { engine = createEngine(canvas, { coarse: matchMedia('(pointer: coarse)').matches, fixedQuality: !!navigator.webdriver }); }
  catch (e) { ui.fail('This browser cannot show 3D here', 'The house needs WebGL 2. Try a current Safari, Chrome, Edge or Firefox, or switch on hardware acceleration.'); return; }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ui.fail('The 3D view was closed', 'The browser closed it to save memory, as phones do when many pages are open. Your design is saved. Try again reloads the house.'); }); // nothing can be drawn after this
  if (!engine.renderer.capabilities.isWebGL2 && engine.renderer.capabilities.isWebGL2 !== undefined) { ui.fail('This browser cannot show 3D here', 'The house needs WebGL 2.'); return; }

  /* ---------- loading, with real progress ---------- */
  let app, house, home, usedPlan;
  try {
    ui.progress(0.02, 'Getting the house');
    app = JSON.parse(new TextDecoder().decode(await get(BASE + 'app.json')));
    Object.assign(sprites, app.sprites);
    for (const k of ['items', 'finishes', 'materials']) if (app[k]) Object.setPrototypeOf(app[k], null); // ids come from the AI and from saved designs: "constructor" must not find anything
    home = homeNow(); if (!home.example && trying(home.id) > 2) { leaveHome(); home = homeNow(); } own = !home.example; usedPlan = home.plan;
    let built; try { built = buildHouse(home.plan, app.finishes); } catch (e) { if (!own) throw e; console.warn('house not built', e); leaveHome(); location.reload(); return; }
    const looks = new Set(built.manifest.materials.flatMap((m) => Object.values(m.maps || {}))), shapes = new Set(home.example ? app.placements.map((p) => p.item).filter((id) => app.items[id]) : []);
    const files = [...[...looks].map((n) => `tex/${n}`), ...[...shapes].map((id) => `shapes/${id}.shape`)], total = files.reduce((a, f) => a + (app.sizes[f] || 0), 0), got = {}, pictures = new Map();
    const bytes = (f) => (n) => { got[f] = n; const sum = Object.values(got).reduce((a, b) => a + b, 0); ui.progress(0.04 + 0.5 * Math.min(1, sum / total), `Getting the house, ${Math.round(sum / 1e5) / 10} of ${Math.round(total / 1e5) / 10} MB`); };
    const picture = (n, onBytes) => { const url = `${BASE}tex/${n}`; return get(url, onBytes).catch(() => get(url, onBytes)); }; // many small files: one hiccup is not a missing house
    for (const n of looks) { const p = picture(n, bytes(`tex/${n}`)); p.catch(() => {}); pictures.set(n, p); }
    for (const id of shapes) fetchShape(BASE, id, bytes(`shapes/${id}.shape`)).catch(() => {}); // the furniture asks again
    const probes = await lightFor(home, built, BASE, (k) => ui.progress(0.54 + 0.3 * k, 'Letting the daylight in')); await Promise.all(pictures.values());
    let step = 0.84;
    house = await loadHouse(built, probes, (n) => pictures.get(n) || picture(n), engine.renderer, (text) => { step += 0.02; ui.progress(step, text); });
    Object.setPrototypeOf(house.manifest.surfaces, null); usesOf(house.manifest.rooms); ui.two = house.manifest.two;
    engine.attach(house);
  } catch (e) {
    console.error(e);
    ui.fail(navigator.onLine === false ? 'You are offline' : 'The house could not be loaded', navigator.onLine === false ? 'Connect to the internet and try again.' : 'Something went wrong while getting the files. Check the connection and try again.');
    return;
  }
  const light = createLight(engine, house, { mapSize: matchMedia('(pointer: coarse)').matches || navigator.webdriver ? 2048 : 4096 });
  const built = createBuilt(house), items = createItems(engine, house, light, app, BASE, built);
  light.onReflect((k) => items.setReflections(k));
  const surfaces = createSurfaces(engine, house, app);
  items.finishOf = surfaces.finish; items.ownColours = surfaces.setTints;
  const grass = createGrass(engine, house);
  light.onChange((_, st) => grass.setLight(st));
  function lawnChanged(surf = state.design.surf) {
    const sel = surf.lawn || surfaces.asBuilt('lawn'), o = sel && surfaces.option(sel);
    grass.setFinish({ color: (sel && sel.c) || (o && o.swatch) || '#485e2a', blades: sel && sel.c ? true : !o || o.blades !== false, tall: o ? ({ artificial_turf: 0.5, buffalo_grass: 1.3, dormant_winter_lawn: 0.8, lush_lawn: 1.15 }[o.id] || 1) : 1 });
  }
  const defaultEnv = { month: 7, hour: 10.33, warmth: 0.5, auto: true, lamps: Object.fromEntries(light.groups.map((g) => [g, { on: false, level: 1 }])) };
  const state = createState(home.example ? app.placements : [], defaultEnv, built.placements);
  const store = createStore(home.id);
  { const t = new THREE.Texture(await decodeImage(new Uint8Array(await get(BASE + 'contact.png')), '.png')); t.flipY = false; t.needsUpdate = true; items.setContactTexture(t); }

  /* pieces made from parts: the kit's, and the user's own invented ones (kept in the design, and in a small library on this device) */
  const catalog = app.items;
  let yours = local.get('tray.yours', {}); const pointKey = `tray.point.${home.id}`;
  function registerSpec(id, spec) {
    const def = pieceDef(id, spec);
    if (String(id).startsWith('my:')) { def.kind = def.cat; def.cat = 'Yours'; def.where = 'both'; if (def.recess) def.pick = false; } // made to measure for one wall
    items.register(id, def);
    return def;
  }
  function syncSpecs() {
    let grew = false;
    for (const [id, spec] of Object.entries(state.design.specs || {})) {
      if (!/^my:[a-z0-9-]{1,40}$/i.test(id)) continue;
      if (!catalog[id]) { try { registerSpec(id, pieceSpec(spec).spec); } catch (e) { console.info('piece skipped', id, e && e.message); continue; } }
      if (!yours[id] && !spec.fitted) { yours[id] = spec; grew = true; }
    }
    if (grew) { const keys = Object.keys(yours); for (const k of keys.slice(0, Math.max(0, keys.length - 40))) delete yours[k]; local.set('tray.yours', yours); }
  }
  for (const [id, spec] of Object.entries(yours)) { try { if (/^my:[a-z0-9-]{1,40}$/i.test(id)) registerSpec(id, pieceSpec(spec).spec); } catch (e) { delete yours[id]; } }

  /* "My current design": the design as last saved or opened, or as it was when this visit began. Trying things out never changes it */
  let point = null, pointRead = null;
  function setPoint(kind, name = '', id = null) { point = { kind, name, id, at: Date.now(), data: state.serialize() }; pointRead = null; local.set(pointKey, point); }
  const pointDesign = () => (point ? (pointRead ||= state.read(point.data)) : null);
  const pointWords = () => (!point || point.kind === 'visit' ? 'As it was when you opened this page' : `“${point.name}”, as you ${point.kind} it on ${new Date(point.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`);
  function startPoint() { let same = false; const p = local.get(pointKey, null); try { same = !!sessionStorage.getItem('tray.visit'); sessionStorage.setItem('tray.visit', '1'); } catch (e) { same = !!p && Date.now() - p.at < 6 * 36e5; } if (p && p.data && (p.kind !== 'visit' || same)) point = p; else setPoint('visit'); }
  const actions = createActions({ current: pointDesign, engine, house, items, surfaces, state, light, catalog, registerSpec: (id, spec) => catalog[id] || registerSpec(id, spec) });
  const settler = actions.settler; let isOpen; const opened = new Promise((r) => { isOpen = r; });
  state.guard = settler.guard;
  state.heal = (design) => { try { return settler.heal(design, (id, spec) => { if (/^my:[a-z0-9-]{1,40}$/i.test(id) && !catalog[id]) registerSpec(id, spec); }); } finally { settler.follow(state.items()); } };
  state.onHeal = (told, raw) => { // said once, kept: the design as it was stays on this device
    console.info('put right', told.join(' | '));
    if (raw && store.current() && store.current().data === raw) { local.set('tray.before-repair', raw); store.saveCurrent(state.serialize()); }
    opened.then(() => setTimeout(() => ui.toast(told.length === 1 ? `Put right: ${told[0]}.` : `${told.length} pieces were put right. ${told.slice(0, 2).join('. ')}.`, { ms: 9000 }), 60));
  };
  items.carries = (x, y, p, id) => { const W = { items: state.items() }, d = items.ensure(p.item), t = settler.standsOn(W, id, p, d); return !!(t && t.solid(x, y)) || !!settler.tops.at(x, y, p.at[2], p.level); };
  items.hits = (p, def, id) => { const W = { items: Object.assign(new Map([...items.placed].filter(([, o]) => o.root.visible).map(([k, o]) => [k, o.p])), { out: state.items().out }) }, into = def.attach === 'surface' || def.attach === 'wall' && !/Window coverings/.test(def.cat) ? settler.tops.houseHit(p, def) : ''; return [...settler.hits(W, id, p, def).map((k) => items.placed.get(k).def.label), ...(into ? [into.replace(/^(the|an?) /, '')] : [])]; };
  const ai = createAI({ actions, engine, house, state, light, surfaces, catalog, hooks: {
    viewPicture: async () => { try { return jpegBlob(engine.still(1024, 768), 0.82); } catch (e) { return null; } },
    go: (g) => goTo(g) } });
  let started = null;
  const startAI = () => (started = ai.start(connect));
  const canAsk = () => ai.status === 'ready' || ownAI(); // a public website without its own AI does not offer any
  const aiSettings = createAiSettings({ onChange(done) { ui.toast(done); startAI(); homeDialog.aiChanged(); } });
  let play = null;
  const A = { busy: false, got: false, asked: !!local.get('tray.asked', false), note: null, laid: [], photos: [], ideas: null, ideasLabel: '', ideaOn: null, opinion: null, aboutOff: false, mic: null, listening: false, said: '' };

  const S = { tab: 'finishes', sid: null, scope: 'one', lampView: 'switches', cat: '', query: '', sub: null, moveTap: false, comparing: false, designId: null, renameId: null, roomsFloor: 1, anchor: null, style: local.get('tray.style', 'midcentury'), restyle: null, putScope: 'all' };
  if (S.style && !STYLES[S.style]) S.style = 'midcentury';
  let recent = local.get('tray.recent', []);

  /* ---------- scene follows the design ---------- */
  engine.addHook(() => { const out = viewerInside() ? 0 : 1; if (engine.ink.u.uOut.value !== out) { engine.ink.u.uOut.value = out; engine.invalidate(); } return false; });
  /* the drawing: what is in the design is real, everything else is ink. The sample house comes with two things already tried on */
  const { mesh: lineMesh, round } = houseLines(house, engine.ink); engine.ink.setLines(lineMesh); for (const p of round) p.round = true;
  const pools = createPools({ engine, house, items, surfaces, grass, light, seeds: home.example ? { sids: ['frontdoor'], ids: app.placements.filter((p) => p.item === 'kit:mcm_sofa').slice(0, 1).map((p) => p.id) } : {}, onDrained: () => { surfaces.applyAll(shownSurf()).then(items.repaint); items.sync(shownItems()); follow(true); } });
  const shownSurf = () => { const m = { ...state.design.surf }; for (const [k, sel] of pools.hold) if (!m[k]) m[k] = sel; return m; };
  const shownItems = () => { const m = state.items(); if (!pools.ghosts.size) return m; const g = new Map(m); g.out = new Set(m.out); for (const [id, p] of pools.ghosts) if (!g.has(id)) g.set(id, p); return g; };
  let given = home.example ? {} : local.get('draw.given.' + home.id, null) || {}; // furniture the page put in by itself is a suggestion: it stays line until someone moves, swaps or recolours it
  const lampsByHandOn = () => new Set(light.state.auto ? [] : light.groups.filter((g) => light.state.lamps[g].on));
  function plate() { ui.plate({ house: home.example ? 'Sample house' : house.manifest.name || 'Your house', count: pools.count(), finished: pools.finished }); }
  /** everything real, or back to the drawing with only the tried-on things in colour */
  function finish(on, instant) { pools.finish(on, instant); local.set('draw.finished', on); setNight(instant); plate(); }
  $('finish').addEventListener('click', () => { finish(!pools.finished); ui.toast(pools.finished ? 'Everything is shown real now' : 'Line again. What you tried on stays in color'); });
  function follow(instant) {
    const looks = new Map(Object.entries(state.design.surf).map(([k, sel]) => [k, JSON.stringify(sel)])); for (const [k, p] of Object.entries(state.design.items)) if (p) looks.set(k, p.item);
    pools.follow({ sids: Object.keys(state.design.surf), ids: Object.keys(state.design.items).filter((k) => state.design.items[k] && given[k] !== JSON.stringify(state.design.items[k])), lamps: lampsByHandOn(), looks, instant }); plate();
  }
  function envToLight() {
    const e = state.design.env;
    Object.assign(light.state, { month: e.month, hour: e.hour, warmth: e.warmth, auto: !!e.auto });
    for (const g of light.groups) light.state.lamps[g] = { on: false, level: 1, ...(e.lamps[g] || {}) };
    light.apply();
    ui.setClock(light.state.hour, light.sunState.el < -1);
  }
  let saveTimer = 0;
  state.on((info) => {
    if (S.comparing) endCompare();
    if (play) stopPlay(!info.kinds.has('env'));
    if (info.kinds.has('spec') || info.source === 'load') syncSpecs();
    const calm = info.source === 'load' || pools.calm.matches;
    if (!calm) for (const o of info.ops) { // what leaves drains first, in its own colour; a new colour spreads over the old one
      if (o.t === 'surf') { const now = state.design.surf[o.k], was = info.source === 'undo' ? o.b : o.a; if (!now && was) pools.hold.set(o.k, was); else { pools.hold.delete(o.k); if (was && now) pools.under(o.k, new THREE.Color(surfaces.swatch(was.c || was.f ? was : surfaces.asBuilt(o.k))).toArray()); } }
      if (o.t === 'item') { const was = info.source === 'undo' ? o.b : o.a, now = state.item(o.k); if (!now && was && pools.isReal(o.k) && !built.placements.has(o.k)) pools.ghosts.set(o.k, was); else pools.ghosts.delete(o.k); }
    }
    if (info.kinds.has('surf')) { surfaces.applyAll(shownSurf()).then(items.repaint); lawnChanged(shownSurf()); }
    if (info.kinds.has('item') || info.kinds.has('spec')) { items.sync(shownItems()); if (items.selected && !state.item(items.selected)) selectItem(null); }
    if (info.kinds.has('env')) envToLight();
    follow(info.source === 'load'); setNight(info.source === 'load');
    ui.setUndo(state.canUndo, state.canRedo);
    refreshTray(); updateItemBar(); if (ui.openPanel() === 'designs') renderShop();
    if (info.source !== 'load') { clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveTimer = 0; store.saveCurrent(state.serialize()); }, 1500); }
  });
  store.on((what) => {
    if (what === 'status') ui.setSaveState(store.status);
    if (what === 'designs') renderDesigns();
  });
  ui.setSaveState(store.status);
  addEventListener('pagehide', () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; store.saveCurrent(state.serialize()); } });

  /* ---------- tray ---------- */
  const viewerInside = () => (engine.view.mode === 'walk' ? engine.isInside() : house.cutaway !== 'none');
  function finishCard(sid, sel, builtSel, cur) {
    const o = surfaces.option(sel), fam = sel.f ? surfaces.fams[sel.f] : null;
    const isBuilt = builtSel && sel.f === builtSel.f && sel.o === builtSel.o;
    return {
      label: sel.c ? sel.c.toUpperCase() : o.label, sub: isBuilt ? 'Original' : sel.c ? 'Custom color' : fam.label.split(' (')[0], group: null,
      color: surfaces.swatch(sel), sw: o && o.sw, on: !!cur && ((sel.c && cur.c === sel.c) || (sel.f && !cur.c && cur.f === sel.f && cur.o === sel.o)),
      tap: () => applyFinish(sel, S.sid),
      drag: (phase, e) => dragFinish(phase, e, sel),
    };
  }
  function refreshTray() {
    const sel = items.selected && items.get(items.selected);
    if (S.sub === 'restore') return showRestore();
    if (S.sub === 'colour' && sel) return showColour(sel);
    if (S.sub === 'swap' && sel) return showSwap(sel);
    if (S.tab === 'finishes') {
      const sid = S.sid;
      const rec = (sid ? recent.filter((r) => r.c || surfaces.familiesFor(sid).includes(r.f)) : recent).slice(0, 8);
      if (!sid) return ui.showFinishes({ sid: null, ...finishStarts(), recent: rec.filter((r) => r.c || surfaces.option(r)).map((r) => finishCard(null, r, null, null)).slice(0, 5) });
      const built = surfaces.asBuilt(sid), raw = state.design.surf[sid], cur = raw ? (raw.c || raw.f ? raw : { ...(built || {}), p: raw.p }) : built, options = [];
      const famList = surfaces.familiesFor(sid);
      for (const f of famList) {
        const opts = surfaces.fams[f].options.slice().sort((a, b) => (built && built.f === f ? (b.id === built.o) - (a.id === built.o) : 0));
        for (const o of opts) { const c = finishCard(sid, { f, o: o.id }, built, cur); c.group = famList.length > 1 ? surfaces.fams[f].label.split(' (')[0] + (o.group ? ': ' + o.group : '') : (o.group || ''); if (built && built.f === f && built.o === o.id) c.group = options.length ? c.group : ''; options.push(c); }
      }
      const kind = sid.split(':')[0];
      const open = kind === 'wall' && surfaces.openPlan(sid.split(':')[1]).length > 1;
      const scopes = kind === 'wall' ? [['one', 'This wall'], ['room', 'Whole room'], ...(open ? [['open', 'Open plan']] : []), ['house', 'Every room']] : kind === 'floor' ? [['one', 'This floor'], ['house', 'Whole house']] : kind === 'ceiling' ? [['one', 'This ceiling'], ['house', 'Whole house']] : null;
      if (scopes && !scopes.some((s) => s[0] === S.scope)) S.scope = 'one';
      const only = sel && sel.def.src === 'built' && Object.keys(sel.def.tints).length ? [['one', `All ${surfaces.label(sid).toLowerCase()}`], ['piece', 'Only this one']] : null; // a cabinet is picked: its finish, or this one alone
      ui.showFinishes({ sid, label: surfaces.label(sid).toLowerCase().replace(/^(\w)/, (m) => m), options, scopes: only || scopes, scope: only ? 'one' : S.scope, changed: !!state.design.surf[sid], custom: cur && cur.c,
        patterns: kind === 'wall' ? PATTERNS : null, pattern: (cur && cur.p) || '', ask: ai.status === 'ready' || ai.status === 'checking' ? () => openAsk() : null,
        recent: rec.filter((r) => r.c || surfaces.option(r)).filter((r) => !(cur && JSON.stringify(cur) === JSON.stringify(r))).map((r) => finishCard(sid, r, built, cur)) });
    } else if (S.tab === 'ask') showAsk();
    else if (S.tab === 'time') showTime();
    else if (S.tab === 'lamps' && S.lampView === 'switches') showLamps();
    else if (TABS[S.tab]) showCatalog();
  }
  /** the built-in pieces of the room in view, to pick without pointing at them */
  function builtHere() {
    const here = actions.viewerPlace(), map = state.items(), seen = {}, out = [];
    for (const [id, m] of built.info) { if (here.def ? m.room !== here.def.slug || m.level !== here.def.level : m.level) continue; if (/^(outlet|vent|post|gutter|other|blind|can|counter|faucet)$/.test(m.kind) || map.out.has(id) || (seen[m.kind] = (seen[m.kind] || 0) + 1) > 3) continue; const o = items.get(id); if (o) out.push({ label: o.def.label, tap: () => { selectItem(id); S.sub = 'swap'; refreshTray(); updateItemBar(); } }); }
    return out.slice(0, 12);
  }
  /** shortcuts and ready samples for a tray with nothing picked yet */
  function finishStarts() {
    const here = actions.viewerPlace(), M = house.manifest, starts = [], pick = (label, sid, scope) => { if (sid && surfaces.selectable(sid)) starts.push({ label, tap: () => { if (scope) S.scope = scope; selectSurface(sid); } }); };
    let target = null, popular = [], popularLabel = '';
    if (here.def) {
      const slug = here.def.slug, find = (pre) => Object.keys(M.surfaces).find((k) => k.startsWith(pre) && M.surfaces[k].rooms.includes(slug) && surfaces.selectable(k));
      target = Object.keys(M.surfaces).filter((k) => k.startsWith(`wall:${slug}:`) && surfaces.selectable(k)).sort((a, b) => M.surfaces[b].sqft - M.surfaces[a].sqft)[0];
      pick(`Walls of the ${here.label.toLowerCase()}`, target, 'room'); pick('Floor', find('floor:')); pick('Ceiling', find('ceiling:'));
      for (const k of Object.keys(M.surfaces)) if (/^(cab|counter|backsplash|tile)/.test(k) && M.surfaces[k].rooms[0] === slug && starts.length < 6) pick(M.surfaces[k].label, k);
      popularLabel = `Try on the ${here.label.toLowerCase()} walls`;
    } else {
      for (const [label, sid] of [['Siding', 'siding'], ['Brick or stone', 'brick'], ['Front door', 'frontdoor'], ['Roof', 'roof'], ['Garage door', 'garagedoor'], ['Lawn', 'lawn']]) pick(label, sid);
      target = surfaces.selectable('siding') ? 'siding' : null; popularLabel = 'Try on the siding';
    }
    if (target) {
      const built = surfaces.asBuilt(target), all = surfaces.familiesFor(target).slice(0, 1).flatMap((f) => surfaces.fams[f].options.map((o) => ({ f, o: o.id }))).filter((x) => !(built && built.f === x.f && built.o === x.o));
      const step = Math.max(1, Math.floor(all.length / 6)), scope = target.startsWith('wall:') ? 'room' : 'one';
      popular = all.filter((_, i) => i % step === Math.floor(step / 2)).slice(0, 6).map((sel) => ({ ...finishCard(target, sel, built, state.design.surf[target] || built), tap: () => applyFinish(sel, target, scope), drag: (phase, e) => dragFinish(phase, e, sel) }));
    }
    if (ai.status === 'ready') starts.push({ label: 'Three ideas from AI', tap: () => { openAsk(); askIdeas(); } });
    return { starts, popular, popularLabel, built: builtHere() };
  }
  function itemCard(id, extra = {}) {
    const d = catalog[id];
    return { label: d.label, sub: `${fmtFeet(d.hi[0] - d.lo[0])} wide, ${fmtFeet(d.hi[2] - d.lo[2])} tall`, ...itemPic(id), group: d.cat, tap: () => addItem(id), drag: (phase, e) => dragItem(phase, e, id), ...extra };
  }
  function catalogItems() {
    const t = TABS[S.tab], inside = viewerInside(), cats = inside ? [...t.in, ...t.out] : [...t.out, ...t.in];
    const q = S.query.trim().toLowerCase();
    const known = new Set([...TABS.furniture.in, ...TABS.furniture.out, ...TABS.plants.in, ...TABS.plants.out, ...TABS.lamps.in, ...TABS.lamps.out]);
    if (S.tab === 'furniture') for (const d of Object.values(catalog)) if (!known.has(d.cat) && !cats.includes(d.cat)) cats.push(d.cat); // a kind this page has no shelf for still shows up
    for (const c of cats.slice()) if (!Object.values(catalog).some((d) => d.cat === c && d.pick !== false)) cats.splice(cats.indexOf(c), 1);
    const list = Object.keys(catalog).filter((id) => catalog[id].pick !== false && catalog[id].attach !== 'opening' && !/_bare$/.test(id) && cats.includes(catalog[id].cat) && (!S.cat || catalog[id].cat === S.cat) && (!q || (catalog[id].label + ' ' + catalog[id].cat + ' ' + (catalog[id].note || '')).toLowerCase().includes(q)));
    const styled = inside && S.style && Object.keys(STYLES[S.style].sets).length ? S.style : '', rest = (id) => (styled && !inStyle(id, styled) ? 1 : 0); // indoors your style comes first, everything else after it
    list.sort((a, b) => rest(a) - rest(b) || cats.indexOf(catalog[a].cat) - cats.indexOf(catalog[b].cat) || (styled ? rankIn(a, styled) - rankIn(b, styled) : 0));
    return { cats, inside, list, cards: list.map((id) => itemCard(id, rest(id) ? { group: `${catalog[id].cat}, other styles` } : {})) };
  }
  function showCatalog() {
    const { cats, inside, cards } = catalogItems();
    if (S.cat && !cats.includes(S.cat)) S.cat = '';
    const tools = S.tab === 'lamps';
    ui.showItems({ title: TABS[S.tab].title, sub: inside ? 'Tap a piece and it finds its place, or drag it into the room' : 'Tap to add it in front of you, or drag it where you want it', cats, cat: S.cat, query: S.query, items: cards,
      styles: inside ? Object.entries(STYLES).map(([k, v]) => [k, v.label]) : null, style: S.style, restyle: S.tab === 'furniture' ? restyleData() : null });
    if (tools) ui.$('tray-tools').prepend(ui.el('div', { cls: 'seg', role: 'group', 'aria-label': 'Lamps' }, [ui.el('button', { type: 'button', text: 'Switches', 'aria-pressed': 'false', onclick: () => ui.on.lampView('switches') }), ui.el('button', { type: 'button', text: 'Add a lamp', 'aria-pressed': 'true' })]));
  }
  /** the "restyle this room" button: which room, and whether the last step was a restyle that can be mixed again */
  function restyleData() {
    const here = actions.viewerPlace(); if (!S.style || !here.def || !USE[here.def.slug]) return null;
    const r = S.restyle, again = !!r && r.room === here.room && r.style === S.style && state.lastMerge === r.group;
    return { text: again ? 'Another mix' : matchMedia('(max-width: 760px)').matches ? 'Restyle this room' : `Restyle the ${here.label.toLowerCase().replace(/^dining$/, "dining room")}`, title: again ? `Another ${STYLES[S.style].label.toLowerCase()} mix for the ${here.label.toLowerCase()}` : `Restyle the ${here.label.toLowerCase()}: ${STYLES[S.style].label.toLowerCase()}`, tap: restyle };
  }
  async function restyle() {
    const here = actions.viewerPlace(); if (!here.def || !S.style || restyle.busy) return;
    restyle.busy = true;
    try {
      const last = S.restyle, again = !!last && last.room === here.room && last.style === S.style && state.lastMerge === last.group, mix = again ? (last.mix + 1) % 3 : 0;
      if (again) state.undo(); // another mix replaces the last one instead of piling up
      const W = actions.workingCopy(), r = actions.plan([{ do: 'furnish', room: here.room, style: S.style, mix }], W), group = `restyle:${Date.now()}`, name = STYLES[S.style].label;
      const did = r.ok && (await actions.commit(W, `${name} ${here.label.toLowerCase()}`, group)).did;
      if (!did) { if (again) state.redo(); S.restyle = null; ui.toast(`The ${here.label.toLowerCase()} already is ${name.toLowerCase()}, as far as it has room.`); return; }
      S.restyle = { room: here.room, style: S.style, mix, group };
      const n = W.done || {}, bits = [n.swapped > 0 ? `${n.swapped} swapped` : '', n.added > 0 ? `${n.added} added` : ''].filter(Boolean).join(', ');
      ui.toast(`${here.label} in ${name.toLowerCase()}: ${bits}`, { action: 'Undo', onAction: doUndo, ms: 8000 });
      ui.setRestyle(restyleData());
    } finally { restyle.busy = false; }
  }
  function showLamps() {
    const used = items.lampGroups();
    const groups = light.groups.filter((g) => (house.manifest.lampGroups[g] && house.manifest.lampGroups[g].lamps > 0) || used.has(g)).map((g) => ({ id: g, label: GROUP_LABELS[g] || g, on: light.levelOf(g) > 0, level: light.state.lamps[g].level }));
    ui.showLamps({ view: 'switches', groups, warmth: light.state.warmth, auto: light.state.auto });
  }
  function timeData() {
    const st = light.sunState, t = light.sunTimes(), path = [];
    for (let h = 0; h <= 24.001; h += 0.25) path.push([h, light.elevation(h).el]);
    const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], from = dirs[Math.round(st.az / 45) % 8];
    const front = Math.cos((st.az - house.manifest.facing) * RAD);
    const side = front > 0.5 ? 'on the front of the house' : front < -0.5 ? 'on the back of the house' : 'along the side of the house';
    const text = `${MONTH_NAMES[light.state.month - 1]}. ` + (st.el > 0 ? `Sun ${Math.round(st.el)}° up in the ${from}, ${side}.` : st.el > -6 ? 'The sun has just set.' : 'Night.') + ` Sunrise ${clock(t.rise)}, sunset ${clock(t.set)}.`;
    return { hour: light.state.hour, month: light.state.month, rise: t.rise, set: t.set, path, el: st.el, text, playing: !!play, auto: light.state.auto };
  }
  function showTime() { ui.showTime(timeData()); }
  /** what can take the place of a built-in piece: the same kind first, then what is used in its place */
  function showSwapBuilt(o) {
    const kinds = KIN_KINDS[o.def.role] || [o.def.role], me = o.def.hi[0] - o.def.lo[0], low = (a) => (a === 'surface' ? 's' : a === 'opening' ? 'o' : a === 'ceiling' ? 'c' : 'f');
    const list = Object.keys(catalog).filter((id) => { const d = catalog[id]; return d.pick !== false && kinds.includes(d.role) && !/_bare$/.test(id) && id !== baseItem(o.p.item) && low(d.attach) === low(o.def.attach); });
    const far = (id) => { const d = catalog[id]; return kinds.indexOf(d.role) * 40 - (S.style && inStyle(id, S.style) ? 10 : 0) + Math.abs(d.hi[0] - d.lo[0] - me); };
    list.sort((a, b) => far(a) - far(b));
    const first = built.info.get(o.id), name = o.def.label.toLowerCase();
    ui.showItems({ title: `Swap the ${name} for`, sub: list.length ? 'Tap one; it takes the same place, and is slimmed when the room is tight' : `The library has none of this kind yet${canAsk() ? '. AI can make one' : ''}`, done: () => { S.sub = null; refreshTray(); updateItemBar(); }, ask: ai.status === 'ready' || ai.status === 'checking' ? () => openAsk() : null, empty: ai.status === 'none' ? 'Nothing of this kind in the library yet. Colour, size and Remove still work.' : 'Nothing of this kind in the library yet. Tap Ask AI and say what you want here.',
      items: list.map((id) => itemCard(id, { drag: null, group: catalog[id].role === kinds[0] ? 'Same kind' : 'Also fits here', ...(catalog[id].attach === 'opening' ? { sub: 'Fits the opening' } : {}), tap: () => swapItem(o.id, id) })) });
    void first;
  }
  /* ---------- put back: one place for "Original" and "My current design" ---------- */
  const thingsIn = (n) => [n.items ? `${n.items} ${n.items === 1 ? 'piece' : 'pieces'}` : '', n.sids ? `${n.sids} ${n.sids === 1 ? 'finish' : 'finishes'}` : ''].filter(Boolean).join(' and ');
  function restoreScope() { const id = items.selected, here = actions.viewerPlace(); return S.putScope === 'piece' && id ? { scope: { ids: [id] }, name: `the ${items.get(id).def.label.toLowerCase()}` } : S.putScope === 'room' ? { scope: { room: here.room }, name: `the ${here.label.toLowerCase()}` } : { scope: {}, name: 'everything' }; }
  function showRestore() {
    if (S.putScope === 'piece' && !items.selected) S.putScope = 'room';
    const { scope, name } = restoreScope(), here = actions.viewerPlace(), cards = [];
    for (const [which, label, sub] of [['original', 'Original', 'The house without your changes'], ['current', 'My current design', pointWords()]]) { const n = actions.differs(which, scope); if (n.items || n.sids) cards.push({ label, sub, count: `Puts back ${thingsIn(n)}`, tap: () => doRestore(which) }); }
    ui.showRestore({ title: `Put back ${name}`, sub: 'One Undo takes it back. Time and lamps stay as they are', scopes: [...(items.selected ? [['piece', 'This piece']] : []), ['room', here.def ? 'This room' : 'The yard'], ['all', 'Everything']], scope: S.putScope, onScope: (v) => { S.putScope = v; showRestore(); }, cards,
      empty: `Nothing to put back: ${name === 'everything' ? 'the house' : name} is as it was${point && point.kind !== 'visit' ? ', and as in your current design' : ''}.`, done: () => { S.sub = null; refreshTray(); updateItemBar(); } });
  }
  function doRestore(which) {
    const { scope, name } = restoreScope(), W = actions.workingCopy(); actions.putBack(W, which, scope);
    const what = which === 'original' ? 'original' : 'current design';
    if (state.commit(`Put back ${name}: ${what}`, actions.opsOf(W))) { if (which === 'original' && !scope.ids && !scope.room) S.designId = null; ui.toast(which === 'original' ? `${name[0].toUpperCase() + name.slice(1)} back to the original` : `${name[0].toUpperCase() + name.slice(1)} back to your current design`, { action: 'Undo', onAction: doUndo }); }
    if (S.sub === 'restore') showRestore(); updateItemBar();
  }
  function openRestore(scope) { S.putScope = scope; S.sub = 'restore'; S.moveTap = false; ui.panel('designs', false); ui.setTray(true); showRestore(); updateItemBar(); fit(); }
  function showSwap(o) {
    if (o.def.role) return showSwapBuilt(o);
    const cat = o.def.cat, list = Object.keys(catalog).filter((id) => catalog[id].pick !== false && !catalog[id].role && catalog[id].attach === o.def.attach && (catalog[id].cat === cat || TABS.furniture.in.concat(TABS.furniture.out).includes(cat) === false && catalog[id].where === o.def.where) && id !== baseItem(o.p.item));
    const fp = (d) => [d.hi[0] - d.lo[0], d.hi[1] - d.lo[1], d.hi[2] - d.lo[2]], me = fp(o.def);
    const far = (id) => { const f = fp(catalog[id]); return (catalog[id].cat === cat ? 0 : 6) - (S.style && inStyle(id, S.style) ? 5 : 0) + Math.abs(f[0] - me[0]) + Math.abs(f[1] - me[1]) + 0.5 * Math.abs(f[2] - me[2]); };
    list.sort((a, b) => far(a) - far(b));
    ui.showItems({ title: `Swap the ${o.def.label.toLowerCase()} for`, sub: 'Tap one; it takes the same place', done: () => { S.sub = null; refreshTray(); updateItemBar(); }, items: list.map((id) => itemCard(id, { drag: null, tap: () => swapItem(o.id, id) })) });
  }
  function showColour(o) {
    const parts = Object.entries(o.def.tints).map(([name, label]) => ({ name, label, value: (o.p.tint || {})[name] || '' }));
    ui.showColour({ label: o.def.label.toLowerCase(), parts, done: () => { S.sub = null; refreshTray(); updateItemBar(); }, whole: o.def.src === 'built' && S.sid ? { label: `All ${surfaces.label(S.sid).toLowerCase()}`, tap: () => { const sid = S.sid; if (S.tab !== 'finishes') { S.tab = 'finishes'; ui.setTab('finishes'); } S.sid = sid; S.sub = null; refreshTray(); updateItemBar(); } } : null,
      reset: () => commitItem(o.id, { ...o.p, tint: {} }, 'Reset colors'),
      pick: (name, hex) => commitItem(o.id, { ...o.p, tint: { ...(o.p.tint || {}), [name]: hex } }, `Recolor ${o.def.label.toLowerCase()}`) });
  }
  function setTab(tab) {
    if (play && tab !== 'time') stopPlay(true);
    S.tab = tab; S.sub = null; S.query = ''; S.cat = '';
    if (tab !== 'finishes' && tab !== 'ask') { S.sid = null; surfaces.highlight([]); ui.chip(null); }
    ui.setTab(tab); ui.setTray(true); refreshTray(); updateItemBar(); fit();
  }

  /* ---------- finishes ---------- */
  function remember(sel) {
    recent = [sel, ...recent.filter((r) => JSON.stringify(r) !== JSON.stringify(sel))].slice(0, 12);
    local.set('tray.recent', recent);
  }
  async function applyFinish(sel, sid, scope = S.scope) {
    if (!sid) { ui.toast('Tap a surface first, then a sample.'); return; }
    try { await surfaces.ensure(sel); } catch (e) { ui.toast('That sample could not be loaded. Check the connection.'); return; }
    const sids = surfaces.scope(sid, scope);
    const ops = sids.map((k) => ({ t: 'surf', k, v: surfaces.tidy(k, { ...sel, p: (state.design.surf[k] || {}).p }) }));
    const name = surfaces.name(sel).replace(/ \(.*\)$/, '');
    if (state.commit(`${name} on ${sids.length > 1 ? sids.length + ' surfaces' : surfaces.label(sid).toLowerCase()}`, ops)) { remember(sel); announce(`${name} on ${sids.length > 1 ? sids.length + ' surfaces' : surfaces.label(sid).toLowerCase()}`); }
  }
  function selectSurface(sid, e) {
    S.sid = sid; S.sub = null;
    if (sid) { surfaces.highlight([sid], 1); clearTimeout(selectSurface.t); selectSurface.t = setTimeout(() => surfaces.highlight([]), 520); if (e) { S.anchor = { x: e.clientX, y: e.clientY }; ui.chip(surfaces.label(sid), e.clientX, e.clientY); } }
    else { surfaces.highlight([]); ui.chip(null); }
    if (S.tab === 'ask') { A.aboutOff = false; refreshTray(); return; }
    if (S.tab !== 'finishes') { S.tab = 'finishes'; ui.setTab('finishes'); }
    ui.setTray(true); refreshTray(); fit();
  }
  let dragSid = null;
  function dragFinish(phase, e, sel) {
    if (phase === 'move' || phase === 'drop') {
      const over = document.elementFromPoint(e.clientX, e.clientY) === canvas ? surfaces.pick(engine.ray(e.clientX, e.clientY)) : null;
      const sid = over && over.sid;
      if (sid !== dragSid) { dragSid = sid; surfaces.highlight(sid ? [sid] : [], 0.8); ui.chip(sid ? surfaces.label(sid) : null, e.clientX, e.clientY - 40); }
      else if (sid) ui.chip(surfaces.label(sid), e.clientX, e.clientY - 40);
      if (phase === 'drop') { pools.tap(over); surfaces.highlight([]); ui.chip(null); dragSid = null; if (sid) { S.sid = sid; applyFinish(sel, sid, 'one'); } }
    } else if (phase === 'cancel') { surfaces.highlight([]); ui.chip(null); dragSid = null; }
  }
  ui.on.scope = (v) => { if (v === 'piece') { S.sub = 'colour'; refreshTray(); updateItemBar(); return; } S.scope = v; refreshTray(); };
  ui.on.custom = (hex) => applyFinish({ c: hex }, S.sid);
  ui.on.pattern = (p) => {
    if (!S.sid) return;
    const sids = surfaces.scope(S.sid, S.scope).filter((k) => k.startsWith('wall:')), name = (PATTERNS.find((x) => x[0] === p) || PATTERNS[0])[1];
    const ops = sids.map((k) => ({ t: 'surf', k, v: surfaces.tidy(k, { ...(state.design.surf[k] || {}), p }) }));
    if (state.commit(`${name} on ${sids.length > 1 ? sids.length + ' walls' : surfaces.label(S.sid).toLowerCase()}`, ops)) announce(p ? `${name} on ${sids.length > 1 ? sids.length + ' walls' : 'this wall'}` : 'Pattern taken off');
  };
  ui.on.resetSurface = () => { if (S.sid) state.commit(`Reset ${surfaces.label(S.sid).toLowerCase()}`, surfaces.scope(S.sid, S.scope).map((k) => ({ t: 'surf', k, v: undefined }))); };

  /* ---------- items ---------- */
  const announce = (text) => ui.toast(text, { ms: 2200 });
  function selectItem(id, sid = null) { // sid: the finish of the built-in piece that was tapped
    if (id !== items.selected) { S.sub = null; S.moveTap = false; A.aboutOff = false; }
    items.select(id);
    if (id) { S.sid = null; surfaces.highlight([]); ui.chip(null); const o = items.get(id); if (o && o.def.src === 'built') { const m = built.info.get(o.def.base || o.p.item); S.sid = sid && surfaces.selectable(sid) ? sid : [...m.slots.keys()].find((k) => surfaces.selectable(k)) || null; } }
    else if (id !== undefined && S.sub) S.sub = null;
    showMeasure(false); refreshTray(); updateItemBar();
  }
  /** a piece in a wall is fitted anew wherever it lands, by the same action the AI uses; false when it cannot go there */
  function buildIn(act, label, opts) {
    const W = actions.workingCopy(), r = actions.plan([{ do: 'build_in', ...act }], W); if (!r.ok) { ui.toast(r.lines[0].replace(/^.*error: /, '').replace(/ (Give|Try find|Say where).*$/, '').replace(/: ask the user, then send.*$/, '.').slice(0, 220), { ms: 6000 }); items.sync(state.items()); return false; }
    state.commit(label, actions.opsOf(W), opts); return W.refs.get('new') || act.id;
  }
  function commitItem(id, p, label, opts) { const def = p && items.ensure(p.item); if (def && def.recess && (p.item !== (state.item(id) || {}).item || JSON.stringify(p.at) !== JSON.stringify(state.item(id).at))) return buildIn({ ...(state.item(id) ? { id } : { item: p.item, ref: 'new' }), x: p.at[0], y: p.at[1] }, label, opts); return state.commit(label, p && state.item(id) ? actions.opsWith(id, p) : [{ t: 'item', k: id, v: p }], opts); } // a lamp on a table goes with the table
  function showMeasure(on) {
    const id = items.selected, list = on && id ? items.measure(id) : [];
    items.showMeasure(list);
    ui.measures(list.map((m) => ({ text: m.text, at: engine.project(m.from.clone().lerp(m.to, 0.5)) })));
    const ov = on && id ? items.overlaps(id) : [];
    ui.notice(ov.length ? `Overlaps the ${ov[0].toLowerCase()}. You can leave it there.` : S.moveTap ? 'Tap where it should go' : '');
  }
  /* the size of a built-in piece is set one measure at a time, in feet and inches */
  const DIMS = [['width', 'Width'], ['height', 'Height'], ['depth', 'Depth'], ['bottom', 'Up']];
  function fitSize(o) { const q = settler.recess.shapeOf(o.p, o.def); if (!q) return null; const v = { width: q.s.w, height: Math.max(...q.s.top.map((t) => t[1])) - q.s.z0, depth: q.s.d, bottom: q.s.z0 }, k = DIMS.find((d) => d[0] === S.dim) || DIMS[0]; return { key: k[0], label: k[1], value: v[k[0]], text: fmtFeet(v[k[0]]) }; }
  let buildMemo = ['', false];
  function canBuild(o) { const key = o.id + JSON.stringify(o.p) + state.steps; if (buildMemo[0] !== key) { let ok = false; try { ok = !drag && !o.def.recess && actions.canBuildIn(o.id); } catch (e) { /* not this one */ } buildMemo = [key, ok]; } return buildMemo[1]; }
  function updateItemBar() {
    const id = items.selected, o = id && items.get(id);
    if (!o || drag && drag.kind === 'move') { ui.itemBar(null); if (!o) ui.notice(S.moveTap ? 'Tap where it should go' : ''); return; }
    const a = items.anchor(id), p = a && engine.project(a), r = canvas.getBoundingClientRect();
    ui.itemBar({ x: p ? p.x : r.left + r.width / 2, y: p ? p.y : r.top + 150, name: o.def.label, size: o.p.s || 1, fit: o.def.recess ? fitSize(o) : null, build: canBuild(o), tint: Object.keys(o.def.tints || {}).length > 0, turn: o.def.attach !== 'wall' && o.def.attach !== 'opening', loose: o.def.attach !== 'opening', restore: canRestore(id), restoring: S.sub === 'restore' && S.putScope === 'piece', colour: S.sub === 'colour', swap: S.sub === 'swap', move: S.moveTap, ask: ai.status !== 'none' });
  }
  /** does this piece differ from the house as built or from the current design? */
  function canRestore(id) { const now = JSON.stringify(state.item(id) || null), b = state.base(id), d = pointDesign(), c = d && (Object.hasOwn(d.items, id) ? d.items[id] : b); return !!b && JSON.stringify(state.norm(b)) !== now || !!c && JSON.stringify(state.norm(c)) !== now; }
  let barRaf = 0;
  let roomNow = '';
  engine.on('view', () => { if (!barRaf) barRaf = requestAnimationFrame(() => { barRaf = 0; updateItemBar(); if (S.sid && S.anchor) ui.chip(null);
    const r = actions.viewerPlace().room; // the empty tray and the suggested asks follow you from room to room
    if (r !== roomNow) { roomNow = r; if ((S.tab === 'finishes' && !S.sid && !S.sub) || (S.tab === 'ask' && !A.busy && !A.note)) refreshTray(); else if (S.tab === 'furniture' && !S.sub) ui.setRestyle(restyleData()); }
  }); });
  function faceViewer(at) {
    const v = engine.viewer(); if (!v) return 0;
    const fx = v.at[0] - at[0], fy = v.at[1] - at[1];
    return (Math.round(Math.atan2(fx, -fy) / RAD / 90) * 90 + 360) % 360;
  }
  /** a free, sensible spot in front of the viewer */
  function spotFor(itemId) {
    const def = catalog[itemId], r = canvas.getBoundingClientRect(), base = { item: itemId, level: 0, at: [0, 0, 0], rz: 0, s: 1, tint: {} };
    const tries = def.attach === 'ceiling' ? [0.22, 0.12, 0.34] : def.attach === 'wall' ? [0.45, 0.35, 0.55] : [0.62, 0.72, 0.5, 0.82];
    let p = null;
    for (const fy of tries) for (const fx of [0.5, 0.38, 0.62]) { if (p) break; p = items.locate(engine.ray(r.left + r.width * fx, r.top + r.height * fy), base, def, null); }
    const v = engine.viewer();
    if (p && v && def.attach !== 'wall' && def.attach !== 'ceiling') { // not too far away, not at the feet
      const dx = p.at[0] - v.at[0], dy = p.at[1] - v.at[1], d = Math.hypot(dx, dy), near = Math.max(3.5 + (def.hi[1] - def.lo[1]) / 2, (def.hi[2] - def.lo[2]) * 1.1, (def.hi[0] - def.lo[0]) * 0.9), want = Math.max(near, Math.min(Math.max(11, near), d));
      if (Math.abs(d - want) > 0.3 || Math.abs(p.at[2] - v.at[2]) > 3.5) {
        const ux = d > 0.5 ? dx / d : v.dir[0], uy = d > 0.5 ? dy / d : v.dir[1];
        const x = v.at[0] + ux * want, y = v.at[1] + uy * want, z = engine.floorAt(x * 0.3048, -y * 0.3048, v.at[2] * 0.3048 + 0.3) / 0.3048;
        p = { ...base, at: [x, y, z], level: house.roomAt([x, y, z + 0.5]).level };
      }
    }
    if (!p) {
      if (!v) return null;
      const x = v.at[0] + v.dir[0] * 6, y = v.at[1] + v.dir[1] * 6, lvl = house.roomAt([x, y, v.at[2] + 0.5]);
      if (def.attach === 'wall' || def.attach === 'ceiling') return null;
      p = { ...base, at: [x, y, v.at[2]], level: lvl.level };
    }
    if (def.attach === 'floor' || def.attach === 'surface') {
      p.rz = def.attach === 'floor' ? faceViewer(p.at) : 0;
      if (def.attach === 'floor' && !p.on) { // step aside until it does not sit inside something
        const origin = p.at.slice();
        search: for (let ring = 0; ring < 5; ring++) for (let a = 0; a < (ring ? 8 : 1); a++) {
          const q = { ...p, at: [origin[0] + Math.cos(a * 0.785) * ring * 1.6, origin[1] + Math.sin(a * 0.785) * ring * 1.6, origin[2]] };
          const here = house.roomAt([q.at[0], q.at[1], q.at[2] + 0.5]), was = house.roomAt([origin[0], origin[1], origin[2] + 0.5]);
          if (here.room !== was.room) continue;
          if (!items.overlapsAt(q, def, null).length) { p = q; break search; }
        }
      }
    }
    return p;
  }
  /** indoors a tapped piece goes where it belongs: backs to walls, a coffee table before the sofa, a lamp on a nightstand */
  function smartSpot(itemId) {
    const here = actions.viewerPlace(); if (!here.def || catalog[itemId].where === 'out' || (engine.view.mode === 'walk' && !engine.isInside())) return null;
    try { return actions.arranger.spot(actions.workingCopy(), { item: itemId, def: catalog[itemId], s: 1, tint: {} }, { room: here.def, near: here.aim || undefined }); } catch (e) { return null; }
  }
  /** turn the head toward a new piece that landed out of sight */
  function faceItem(id) {
    if (engine.view.mode !== 'walk') return;
    const a = items.anchor(id), q = a && engine.project(a), r = canvas.getBoundingClientRect(), low = $('app').classList.contains('has-item') ? 60 : 0;
    if (q && q.x > r.left + 40 && q.x < r.right - 40 && q.y > r.top + 20 && q.y < r.bottom - low) return;
    const o = items.get(id), f = engine.toFeet(a), eye = engine.viewer().eye;
    engine.jump({ eye, look: [f[0], f[1], f[2] - (o.def.hi[2] - o.def.lo[2]) / 2] });
  }
  async function addItem(itemId, placement) {
    const def = catalog[itemId];
    if (def.recess) { // into the wall in view; pieces for under the stairs find them
      const p = placement || spotFor(itemId), id = buildIn(p && !/^kit:fit_stair/.test(itemId) ? { item: itemId, x: p.at[0], y: p.at[1], ref: 'new' } : { item: itemId, ref: 'new' }, `Add ${def.label.toLowerCase()}`);
      if (id) { selectItem(id); faceItem(id); announce(`${def.label} is in the wall. Drag it along the wall to move it.`); } return;
    }
    const p = placement || smartSpot(itemId) || spotFor(itemId);
    if (!p) { ui.toast(def.attach === 'wall' ? 'Face a wall first, then add it.' : def.attach === 'ceiling' ? 'Look up at a ceiling first, then add it.' : 'Walk to where it should go, then add it.'); return; }
    const id = state.newId(itemId);
    delete p.on; delete p.cost;
    commitItem(id, p, `Add ${def.label.toLowerCase()}`);
    selectItem(id); faceItem(id);
    announce(items.overlaps(id).length ? `${def.label} added, but it is tight here. Drag it to a free spot.` : `${def.label} added. Drag it to move it.`);
    items.proto(itemId).catch(() => ui.toast('That one could not be loaded. Check the connection.', {}));
  }
  let tempId = null;
  function dragItem(phase, e, itemId) {
    const def = catalog[itemId];
    if (phase === 'start') { tempId = state.newId(itemId); return; }
    const over = document.elementFromPoint(e.clientX, e.clientY) === canvas;
    const shown = def.recess && items.get(tempId); // its own hole is under the finger
    const p = over ? items.locate(engine.ray(e.clientX, e.clientY), shown ? shown.p : { item: itemId, level: 0, at: [0, -999, 0], rz: 0, s: 1, tint: {} }, def, shown ? tempId : null) : null;
    if (p && def.attach === 'floor') p.rz = faceViewer(p.at);
    if (phase === 'move') { if (p) { delete p.on; items.put(tempId, p); $('ghost').hidden = true; } else { items.remove(tempId); $('ghost').hidden = false; } return; }
    items.remove(tempId);
    if (phase === 'drop' && p) { delete p.on; const id = tempId; const got = commitItem(id, p, `Add ${def.label.toLowerCase()}`); if (!def.recess || got) selectItem(def.recess ? got : id); }
    tempId = null;
  }
  async function swapItem(id, itemId) {
    const o = items.get(id); if (!o) return;
    const def = catalog[itemId], W = actions.workingCopy(), r = actions.plan([{ do: 'swap', id, item: itemId }], W);
    if (!r.ok) { ui.toast(o.def.role ? r.lines[0].replace(/^.*error: /, '').replace(/ Try find.*$/, '') : 'That piece does not fit there.'); return; }
    await actions.commit(W, `Swap for ${def.label.toLowerCase()}`);
    S.sub = 'swap'; refreshTray(); updateItemBar();
    const fact = /FACT: it leaves ([\d.]+) ft/.exec(r.lines[0]); announce(`Swapped for ${def.label.toLowerCase()}${fact ? `. ${fmtFeet(+fact[1])} of clear floor stays in front` : ''}`);
  }
  /** a built-in piece goes through the same checked actions the AI uses: its back stays at the wall and what belongs to it goes along */
  function byPlan(id, act, o) {
    const name = o.def.label.toLowerCase(), size = act === 'smaller' || act === 'bigger', W = actions.workingCopy(), r = actions.plan([size ? { do: 'resize', id, size: Math.max(0.25, Math.min(4, Math.round(((o.p.s || 1) + (act === 'bigger' ? 0.05 : -0.05)) * 100) / 100)) } : act === 'copy' ? { do: 'copy', id, ref: 'new' } : { do: 'remove', id }], W);
    if (!r.ok) { ui.toast(r.lines[0].replace(/^.*error: /, '')); return; }
    if (act === 'remove') selectItem(null);
    state.commit(`${size ? 'Resize' : act === 'copy' ? 'Copy' : 'Remove'} ${name}`, actions.opsOf(W), size ? { merge: 'size' + id } : {});
    if (act === 'copy') { selectItem(W.refs.get('new')); if (o.def.recess && (items.get(items.selected) || o).p.rz !== o.p.rz) faceItem(items.selected); // it went into another wall
      announce(`${o.def.label} copied`); }
    if (act === 'remove') ui.toast(`${o.def.label} removed`, { action: 'Undo', onAction: () => doUndo() });
  }
  function itemAction(act) {
    const id = items.selected, o = id && items.get(id); if (!o) return;
    const p = { ...o.p, at: o.p.at.slice() }, name = o.def.label.toLowerCase();
    if (act === 'ask') { openAsk(); return; }
    if (act === 'restore') { if (S.sub === 'restore') { S.sub = null; refreshTray(); updateItemBar(); } else openRestore('piece'); return; }
    if (o.def.attach === 'opening' && !['colour', 'swap', 'remove'].includes(act)) return; // the opening in the wall stays
    if (act === 'dim') { const k = DIMS.findIndex((d) => d[0] === (S.dim || 'width')); S.dim = DIMS[(k + 1) % DIMS.length][0]; updateItemBar(); announce(`Plus and minus now change: ${fitSize(o).label.toLowerCase()}, ${fitSize(o).text}`); return; }
    if (act === 'buildin') { const nid = buildIn({ id }, `Build ${name} into the wall`); if (nid) { selectItem(id); announce(`${items.get(id).def.label}: now built into the wall`); } return; }
    if (o.def.recess && (act === 'smaller' || act === 'bigger')) { const f = fitSize(o), step = f.key === 'depth' ? 1 / 6 : 0.25, v = Math.round((f.value + (act === 'bigger' ? step : -step)) * 24) / 24; if (buildIn({ id, [f.key]: Math.max(0, v) }, `Resize ${name}`, { merge: 'size' + id })) { updateItemBar(); announce(`${fitSize(items.get(id)).label} ${fitSize(items.get(id)).text}`); } return; }
    if ((built.info.has(id) || o.def.recess) && ['smaller', 'bigger', 'copy', 'remove'].includes(act)) { byPlan(id, act, o); return; }
    if (act === 'turn-l' || act === 'turn-r') { p.rz = (Math.round(p.rz / 15) * 15 + (act === 'turn-l' ? 15 : -15) + 360) % 360; commitItem(id, p, `Turn ${name}`, { merge: 'turn' + id }); }
    else if (act === 'smaller' || act === 'bigger') { p.s = Math.max(0.25, Math.min(4, Math.round(((p.s || 1) + (act === 'bigger' ? 0.05 : -0.05)) * 100) / 100)); commitItem(id, p, `Resize ${name}`, { merge: 'size' + id }); }
    else if (act === 'colour' || act === 'swap') { S.sub = S.sub === act ? null : act; S.moveTap = false; ui.setTray(true); refreshTray(); updateItemBar(); fit(); }
    else if (act === 'move') { S.moveTap = !S.moveTap; updateItemBar(); showMeasure(S.moveTap); }
    else if (act === 'copy') {
      const nid = state.newId(p.item), q = { ...p, at: p.at.slice() };
      let by = null; if (o.def.attach === 'surface') try { by = settler.seek(actions.workingCopy(), { item: p.item, def: o.def, s: p.s, tint: p.tint }, { near: id, turn: p.rz }); } catch (e) { /* no room beside it */ }
      if (by) Object.assign(q, { at: by.at, level: by.level });
      else if (o.def.attach === 'floor' || o.def.attach === 'surface') { const w = (o.def.hi[0] - o.def.lo[0]) * (p.s || 1) + 0.5, c = Math.cos(p.rz * RAD), s = Math.sin(p.rz * RAD); q.at[0] += c * w; q.at[1] += s * w; }
      else if (o.def.attach === 'wall') { const w = (o.def.hi[0] - o.def.lo[0]) * (p.s || 1) + 0.5; q.at[0] += Math.cos(p.rz * RAD) * w; q.at[1] += Math.sin(p.rz * RAD) * w; }
      else { q.at[0] += 2; }
      commitItem(nid, q, `Copy ${name}`); selectItem(nid); announce(`${o.def.label} copied`);
    } else if (act === 'remove') { selectItem(null); commitItem(id, null, `Remove ${name}`); ui.toast(`${o.def.label} removed`, { action: 'Undo', onAction: () => doUndo() }); }
  }
  $('itembar').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && performance.now() - +($('itembar').dataset.t || 0) > 350) itemAction(b.dataset.act); });
  function nudge(dx, dy, big) { // screen-relative, snapped to the house axes
    const id = items.selected, o = id && items.get(id); if (!o) return;
    let fx = 0, fy = 1;
    if (engine.view.mode !== 'plan') { const yaw = engine.view.mode === 'walk' ? engine.view.yaw : engine.view.orbit.az + Math.PI; const vx = -Math.sin(yaw), vy = Math.cos(yaw); if (Math.abs(vx) > Math.abs(vy)) { fx = Math.sign(vx); fy = 0; } else { fx = 0; fy = Math.sign(vy); } }
    if (o.def.attach === 'opening') return;
    const step = big ? 0.5 : 1 / 12, p = { ...o.p, at: o.p.at.slice() };
    if (o.def.attach === 'wall') { const c = Math.cos(p.rz * RAD), s = Math.sin(p.rz * RAD); p.at[0] += c * dx * step * -1; p.at[1] += s * dx * step * -1; p.at[2] += o.def.recess ? 0 : dy * step; if (o.def.recess && !dx) return; }
    else { p.at[0] += (fx * dy + fy * dx) * step; p.at[1] += (fy * dy - fx * dx) * step; }
    if (o.def.attach === 'surface') { const W = { items: state.items() }; if (settler.standsOn(W, id, o.p, o.def) && !settler.standsOn(W, id, p, o.def)) return; } // stops at the edge of the counter
    commitItem(id, p, `Move ${o.def.label.toLowerCase()}`, { merge: 'nudge' + id });
    showMeasure(true); clearTimeout(nudge.t); nudge.t = setTimeout(() => showMeasure(false), 1600);
  }

  /* ---------- undo, compare, designs ---------- */
  function doUndo() { const l = state.undo(); if (l) announce(`Undone: ${l}`); }
  function doRedo() { const l = state.redo(); if (l) announce(`Redone: ${l}`); }
  $('undo').addEventListener('click', doUndo); $('redo').addEventListener('click', doRedo);
  function startCompare() {
    if (S.comparing) return; S.comparing = true;
    selectItem(null);
    pools.hold.clear(); pools.ghosts.clear(); surfaces.applyAll({}); items.sync(state.asBuilt); follow(true); ui.compareKey(true);
  }
  function endCompare() {
    if (!S.comparing) return; S.comparing = false;
    surfaces.applyAll(state.design.surf); items.sync(state.items()); follow(true); ui.compareKey(false);
  }
  { const c = $('compare');
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); startCompare(); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) c.addEventListener(n, endCompare);
    c.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { startCompare(); e.preventDefault(); } });
    c.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') endCompare(); });
    c.addEventListener('contextmenu', (e) => e.preventDefault()); }
  /** what is in colour now, as a list to copy or keep */
  function renderShop() {
    const lines = [], n = new Map();
    for (const [sid, sel] of Object.entries(state.design.surf)) {
      const o = surfaces.option(sel), what = sel.c ? `Paint ${sel.c.toUpperCase()}` : o ? o.label : 'New pattern', ft = Math.round((house.manifest.surfaces[sid] || {}).sqft || 0), wet = sel.c || /paint|accent|siding/.test(sel.f || '');
      lines.push({ text: `${surfaces.label(sid)}: ${what}`, sub: ft ? `About ${ft.toLocaleString('en-US')} sq ft${wet ? `, ${Math.max(1, Math.ceil(ft * 2 / 350))} gal` : ''}` : '' });
    }
    for (const [id, p] of state.items()) { const was = state.base(id); if (given[id] === JSON.stringify(state.design.items[id]) && given[id]) continue; if (!was || was.item !== p.item) { const l = catalog[p.item] ? catalog[p.item].label : ''; if (l) n.set(l, (n.get(l) || 0) + 1); } }
    for (const [l, k] of n) lines.push({ text: l, sub: k > 1 ? `${k} pieces` : 'One piece' });
    const text = () => lines.map((l) => `${l.text}${l.sub ? ` (${l.sub})` : ''}`).join('\n');
    ui.showShop({ lines, onCopy: () => navigator.clipboard.writeText(text()).then(() => ui.toast('List copied'), () => ui.toast('The list could not be copied. Download it instead.')), onSave: () => saveFile(new Blob([text()], { type: 'text/plain' }), 'changes.txt', 'List saved to your downloads') });
  }
  function renderDesigns() {
    ui.showDesigns(store.designs(), S.designId);
    renderShop();
  }
  function saveDesign(id, name) {
    const d = store.saveDesign({ id, name, thumb: engine.thumbnail(), data: state.serialize() });
    S.designId = d.id; setPoint('saved', name, d.id); renderDesigns(); announce(`Saved “${name}”. It is your current design now`);
  }
  $('save-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $('save-name'), name = inp.value.trim() || `Design ${store.designs().length + 1}`;
    if (S.renameId) { const d = store.designs().find((x) => x.id === S.renameId); if (d) store.saveDesign({ id: d.id, name, thumb: d.thumb, data: d.data }); if (point && point.id === S.renameId) { point.name = name; local.set(pointKey, point); } S.renameId = null; e.target.querySelector('button').textContent = 'Save'; $('save-form').querySelector('label').textContent = 'Name this design'; }
    else saveDesign('d' + Date.now().toString(36), name);
    inp.value = ''; renderDesigns();
  });
  ui.on.openDesign = (d) => { state.open(d.data, `Open “${d.name}”`); S.designId = d.id; setPoint('opened', d.name, d.id); renderDesigns(); ui.panel('designs', false); announce(`“${d.name}” is open`); };
  ui.on.updateDesign = (d) => saveDesign(d.id, d.name);
  ui.on.renameDesign = (d) => { S.renameId = d.id; const inp = $('save-name'); inp.value = d.name; $('save-form').querySelector('button').textContent = 'Rename'; $('save-form').querySelector('label').textContent = `New name for “${d.name}”`; inp.focus(); inp.select(); };
  ui.on.copyDesign = (d) => { store.saveDesign({ id: 'd' + Date.now().toString(36), name: `${d.name} copy`.slice(0, 40), thumb: d.thumb, data: d.data }); renderDesigns(); };
  ui.on.deleteDesign = (d) => { const old = store.deleteDesign(d.id); if (S.designId === d.id) S.designId = null; renderDesigns(); ui.toast(`“${d.name}” deleted`, { action: 'Undo', onAction: () => { store.saveDesign({ id: old.id, name: old.name, thumb: old.thumb, data: old.data }); renderDesigns(); } }); };
  $('start-over').addEventListener('click', () => { openRestore('all'); const b = $('tray-body').querySelector('button'); if (b) b.focus({ preventScroll: true }); });

  /* ---------- time and lamps ---------- */
  const envNow = () => ({ month: light.state.month, hour: light.state.hour, warmth: light.state.warmth, auto: !!light.state.auto, lamps: JSON.parse(JSON.stringify(light.state.lamps)) });
  function setNight(instant) { const n = light.sunState.el < -1.5; pools.setNight(n, instant); $('app').classList.toggle('night', n && !pools.finished); }
  function liveLight() { light.apply(); setNight(); ui.setClock(light.state.hour, light.sunState.el < -1); if (S.tab === 'time') ui.timeText(timeData()); }
  ui.on.hour = (h, commit) => {
    if (play) stopPlay(false);
    if (typeof h === 'string') light.state.hour = Math.max(0, Math.min(23.98, light.state.hour + parseFloat(h)));
    else if (h !== null) light.state.hour = h;
    liveLight();
    if (commit) state.commit('Change the time', [{ t: 'env', v: envNow() }], { merge: 'time' });
  };
  ui.on.month = (m) => { light.state.month = m; liveLight(); state.commit('Change the month', [{ t: 'env', v: envNow() }]); };
  ui.on.preset = (k) => {
    const t = light.sunTimes(); const e = envNow();
    if (k === 'now') { const d = new Date(); e.month = d.getMonth() + 1; e.hour = d.getHours() + d.getMinutes() / 60; }
    else e.hour = { morning: t.rise + 2, noon: (t.rise + t.set) / 2, golden: t.set - 0.9, dusk: t.set + 0.25, night: Math.min(23.5, t.set + 1.6) }[k];
    e.hour = Math.round(e.hour * 12) / 12;
    const dark = light.dusk(e.hour, e.month);
    if (dark && !e.auto && !Object.values(e.lamps).some((l) => l.on)) for (const g of Object.keys(e.lamps)) e.lamps[g].on = true;
    state.commit(`Time: ${k}`, [{ t: 'env', v: e }]);
    if (dark) announce(e.auto ? 'Lamps came on by themselves. Change them under Lamps.' : 'Lamps are on. Change them under Lamps.');
  };
  /** switching by hand ends "come on at dusk": what is lit now stays lit */
  function lampsByHand() { if (!light.state.auto) return; for (const g of light.groups) light.state.lamps[g].on = light.levelOf(g) > 0; light.state.auto = false; }
  ui.on.autoLamps = (v) => { light.state.auto = !!v; light.apply(); state.commit(v ? 'Lamps come on at dusk' : 'Lamps switched by hand', [{ t: 'env', v: envNow() }]); announce(v ? 'Lamps now come on at dusk' : 'Lamps stay as you set them'); };
  function stopPlay(commit) {
    if (!play) return; clearInterval(play.timer); play = null;
    if (commit) queueMicrotask(() => state.commit('Play the day', [{ t: 'env', v: envNow() }], { merge: 'play' }));
    if (S.tab === 'time') queueMicrotask(showTime);
  }
  ui.on.playDay = () => {
    if (play) { stopPlay(true); announce('Paused'); return; }
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, step = calm ? 1 : 0.05;
    let left = 24;
    play = { timer: setInterval(() => {
      light.state.hour = (light.state.hour + step) % 24; left -= step; liveLight();
      if (left <= 0) { stopPlay(true); announce('A whole day played'); }
    }, calm ? 1600 : 100) };
    showTime(); const b = $('play-day'); if (b) b.focus({ preventScroll: true });
    announce(calm ? 'Playing the day, one hour at a time' : 'Playing the day');
  };
  ui.on.lamp = (g, change, commit) => {
    if ('on' in change) lampsByHand();
    Object.assign(light.state.lamps[g], change);
    if (commit) state.commit(`${GROUP_LABELS[g] || g} lamps`, [{ t: 'env', v: envNow() }], { merge: 'lamp' + g }); else light.apply();
  };
  ui.on.allLamps = (onOff) => { lampsByHand(); const e = envNow(); for (const g of Object.keys(e.lamps)) e.lamps[g].on = onOff; state.commit(onOff ? 'All lamps on' : 'All lamps off', [{ t: 'env', v: e }]); };
  ui.on.warmth = (w, commit) => { light.state.warmth = w; if (commit) state.commit('Lamp warmth', [{ t: 'env', v: envNow() }], { merge: 'warmth' }); else light.apply(); };
  ui.on.lampView = (v) => { S.lampView = v; refreshTray(); };
  ui.on.category = (c) => { S.cat = c; ui.fillItems(catalogItems().cards, S.query); };
  ui.on.search = (q) => { S.query = q; ui.fillItems(catalogItems().cards, q); };
  ui.on.style = (v) => { S.style = v; local.set('tray.style', v); ui.fillItems(catalogItems().cards, S.query); ui.setRestyle(S.tab === 'furniture' ? restyleData() : null); };
  /* the switch that is always in reach: it shows the lamps of the room one stands in, or of the whole house from outside; on means the press turns all off */
  const anyLamp = () => { const g = engine.view.mode === 'walk' && house.groupOf[house.roomAt(engine.toFeet(engine.camera.position)).room]; return g && light.state.lamps[g] ? light.levelOf(g) > 0 : light.groups.some((k) => light.levelOf(k) > 0 && !(light.state.auto && light.blind.has(k) && light.sunState.el > 0)); };
  function flipLights() {
    const on = !anyLamp(); ui.on.allLamps(on);
    if (on && light.sunState.el > 4) ui.toast('All lights on. They show best after dark.', { action: 'See it at dusk', onAction: () => ui.on.hour(light.sunTimes().set + 0.4, true), ms: 7000 }); else announce(on ? 'All lights on' : 'All lights off');
  }
  $('lights').addEventListener('click', flipLights);
  const showSwitch = () => $('lights').setAttribute('aria-pressed', String(anyLamp()));
  light.onChange(showSwitch); engine.on('view', showSwitch); showSwitch();

  /* ---------- views, rooms ---------- */
  function setMode(mode, opts) {
    engine.setMode(mode, opts);
    if (mode === 'plan') { const lv = engine.view.plan.level; const M = house.manifest, Y = M.yard, [cx, cy] = lv === 0 ? [(Y[0][0] + Y[2][0]) / 2, (Y[0][1] + Y[2][1]) / 2] : M.middle, a = engine.size.w / engine.size.h, b = lv === 0 ? [Y[2][0] - Y[0][0], Y[2][1] - Y[0][1]] : [M.box[2] - M.box[0], M.box[3] - M.box[1]]; { const wide = a > 1 && lv > 0, span = Math.max(b[0] * (wide ? 1.32 : 1.18), b[1] * a * (wide ? 1.62 : 1.18)); Object.assign(engine.view.plan, { cx, cy: cy - (wide ? span * 0.044 : 0), span }); } /* room for the measures and the title block */ engine.aim(); }
  }
  createDims({ engine, house, node: $('dims') });
  engine.on('mode', (mode, cut) => { items.setCutaway(cut); ui.setMode(mode, cut, engine.view.plan.level); light.refreshLights(); refreshTray(); updateItemBar(); });
  for (const b of $('side').querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
  ui.on.cut = (v) => { if (engine.view.mode === 'orbit') setMode('orbit', { cut: v }); else setMode('plan', { level: v }); };
  const short = (label) => label.replace(/^Primary bedroom$/, 'Primary').replace(/bathroom/i, 'Bath').replace(/bedroom /i, 'Bed ').replace(/walk-in /i, '').replace(/ room$/, '').replace(/^\w/, (c) => c.toUpperCase());
  function renderRooms() {
    const m = house.manifest, f = S.roomsFloor, here = engine.view.mode === 'walk' ? house.roomAt(engine.toFeet(engine.camera.position)) : null;
    const spots = m.spots.filter((s) => s.level === f);
    if (f === 0) return ui.showRooms({ floor: 0, box: [m.yard[0][0] - 3, m.yard[0][1] - 3, m.yard[2][0] + 3, m.yard[2][1] + 3], lot: m.yard, hard: [m.drive, m.walk, m.patio && m.patio.poly, m.porch && m.porch.poly].filter(Boolean).map((p) => (Array.isArray(p[0]) ? p : p.poly)).filter(Boolean), foot: m.footprint.f1, rooms: [], spots });
    ui.showRooms({ floor: f, box: [m.box[0] - 2, m.box[1] - 2, m.box[2] + 2, m.box[3] + 2], foot: f === 2 ? m.footprint.f1 : null, rooms: m.rooms.filter((r) => r.level === f).map((r) => ({ slug: r.slug, label: r.label, short: short(r.label), poly: r.poly, centre: r.centre, area: r.area, level: r.level, here: !!here && here.room === r.slug && here.level === r.level })), spots: [] });
  }
  ui.on.room = (r) => {
    const m = house.manifest, spot = m.spots.find((s) => s.level === r.level && inPoly(s.eye[0], s.eye[1], r.poly)) || { eye: [r.centre[0], r.centre[1], (r.level === 2 ? m.f2z : 0) + 5.4], look: [r.centre[0] + 3, r.centre[1] + 1, (r.level === 2 ? m.f2z : 0) + 4.5] };
    engine.jump(spot); ui.panel('rooms', false); announce(r.label); canvas.focus({ preventScroll: true });
  };
  function goTo(g) {
    if (!g) return;
    if (g.view) setMode(g.view);
    else if (g.spot) { engine.jump(g.spot); announce(g.spot.name); }
    else if (g.room) { const r = g.room, m = house.manifest, spot = m.spots.find((x) => x.level === r.level && inPoly(x.eye[0], x.eye[1], r.poly)) || { eye: [r.centre[0], r.centre[1], (r.level === 2 ? m.f2z : 0) + 5.4], look: [r.centre[0] + 3, r.centre[1] + 1, (r.level === 2 ? m.f2z : 0) + 4.5] }; engine.jump(spot); announce(r.label); }
  }
  ui.on.spot = (s) => { engine.jump(s); ui.panel('rooms', false); announce(s.name); canvas.focus({ preventScroll: true }); };
  if (!house.manifest.two) for (const b of $('rooms-floor').querySelectorAll('button')) { if (b.dataset.floor === '2') b.remove(); else if (b.dataset.floor === '1') b.textContent = 'Rooms'; }
  for (const b of $('rooms-floor').querySelectorAll('button')) b.addEventListener('click', () => { S.roomsFloor = +b.dataset.floor; renderRooms(); });
  const togglePanel = (id) => { const open = ui.openPanel() !== id; ui.panel(id, open); if (open && id === 'rooms') { const h = engine.view.mode === 'walk' ? house.roomAt(engine.toFeet(engine.camera.position)) : null; if (h) S.roomsFloor = h.level; renderRooms(); } if (open && id === 'designs') renderDesigns(); };
  $('rooms-btn').addEventListener('click', () => togglePanel('rooms'));
  $('designs-btn').addEventListener('click', () => togglePanel('designs'));
  $('help-btn').addEventListener('click', () => togglePanel('help'));
  for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => ui.panel(ui.openPanel(), false));
  for (const b of $('tabs').querySelectorAll('button')) b.addEventListener('click', () => { if (S.tab === b.dataset.tab && ui.trayOpen && !S.sub) { ui.setTray(false); fit(); } else if (b.dataset.tab === 'ask') openAsk(); else setTab(b.dataset.tab); });
  $('tray-toggle').addEventListener('click', () => { ui.setTray(!ui.trayOpen); fit(); });

  /* ---------- asking the AI: a decorator who lays samples on the tray ---------- */
  const FIRST = 'The AI service you chose sees the picture of this view and your list of pieces.';
  function askCtx() {
    if (A.aboutOff) return { style: S.style };
    const id = items.selected, o = id && items.get(id);
    if (o) return { style: S.style, item: { id, name: o.def.label, tints: Object.keys(o.def.tints || {}).length > 0, mine: String(o.p.item).startsWith('my:') } };
    return S.sid ? { style: S.style, sid: S.sid } : { style: S.style };
  }
  function itemPic(itemId) { const d = catalog[itemId]; return d.spec || d.src === 'built' ? { img: items.thumb(itemId) } : { thumb: d.th }; }
  /** what an answer changed, as sample cards */
  function laidCards(ops, before) {
    const out = [], bySel = new Map();
    for (const o of ops) {
      if (o.t === 'surf') {
        const sel = surfaces.current(o.k) || null, key = sel ? JSON.stringify(sel) : 'as it was';
        if (!bySel.has(key)) bySel.set(key, { sel, sids: [] });
        bySel.get(key).sids.push(o.k);
      } else if (o.t === 'item') {
        const was = before.get(o.k), p = o.v, def = items.ensure((p || was || {}).item); if (!def) continue;
        out.push({ label: def.label, sub: !p ? 'Taken out' : !was ? 'Added' : was.item !== p.item ? 'Swapped in' : JSON.stringify(was.tint || {}) !== JSON.stringify(p.tint || {}) ? 'New color' : 'Moved', ...itemPic((p || was).item), on: false, tap: p ? () => { if (items.get(o.k)) selectItem(o.k); } : null });
      }
    }
    const cards = [];
    for (const { sel, sids } of bySel.values()) {
      const opt = sel && surfaces.option(sel), label = !sel ? 'As it was' : sel.c ? `Paint ${sel.c}` : surfaces.name(sel).replace(/ \(.*\)$/, '');
      cards.push({ label, sub: sids.length > 1 ? `${sids.length} surfaces` : surfaces.label(sids[0]), color: sel ? surfaces.swatch(sel) : surfaces.baseColor(sids[0]), sw: sel && !sel.c && opt ? opt.sw : undefined, pattern: sel && sel.p, on: false,
        tap: () => { S.sid = sids[0]; A.aboutOff = false; surfaces.highlight(sids, 1); clearTimeout(selectSurface.t); selectSurface.t = setTimeout(() => surfaces.highlight([]), 900); refreshTray(); } });
    }
    return [...cards, ...out].slice(0, 12);
  }
  function showAsk(extra = {}) {
    const ctx = askCtx(), here = actions.viewerPlace(), n = A.note;
    const about = ctx.item ? ctx.item.name.toLowerCase() : ctx.sid ? surfaces.label(ctx.sid).toLowerCase() : '';
    const tools = [{ label: 'Three ideas', tap: () => askIdeas(), disabled: A.busy }, { label: 'Second opinion', tap: () => askOpinion(), disabled: A.busy }];
    if (ctx.item && ctx.item.mine) tools.push({ label: 'Change this piece', tap: () => { showAsk({ draft: 'Change this piece: ', focus: true }); }, disabled: A.busy });
    if (n || A.ideas || A.opinion || ai.history.length) tools.push({ label: 'Clear', tap: askClear, disabled: A.busy });
    tools.push({ label: 'AI settings', tap: () => aiSettings.open(), disabled: A.busy });
    let note = null;
    if (n) {
      const acts = [];
      if (!A.busy && n.group && state.lastMerge === n.group) acts.push({ label: 'Undo this', tap: () => { doUndo(); n.work = 'Taken back.'; A.laid = []; showAsk(); } });
      if (!A.busy && n.retry) acts.push({ label: 'Ask again', tap: () => askSend(n.retry) });
      if (!A.busy && n.group && state.lastMerge === n.group) for (const [label, ask] of n.follow || []) acts.push({ label, tap: () => askSend(ask) }); // one tap to nudge what was just laid out
      note = { who: n.who, text: n.text, work: n.work, error: n.error, acts };
    }
    ui.showAsk({ status: ai.status, busy: A.busy, first: !A.asked,
      sub: !A.asked ? FIRST : A.busy ? 'You can keep looking around while the AI works' : `Say what you want changed in the ${here.label.toLowerCase()}. The AI lays it out; Undo takes it back.`,
      tools, placeholder: about ? `What should change about the ${about}?` : here.room === 'yard' ? 'Add shade and seating out here' : 'Make this room warmer',
      canPhoto: ai.canSee && A.photos.length < 2, canVoice: !!A.mic, listening: A.listening, about, photos: A.photos,
      note, suggestions: note || A.ideas || A.opinion ? null : ai.suggestions(ctx), laid: A.laid,
      ideas: (A.ideas || []).map((idea, i) => ({ name: idea.name, why: idea.why, img: idea.img, on: A.ideaOn === i && state.lastMerge === idea.group, tap: () => tryIdea(i), keep: () => keepIdea(i) })), ideasLabel: A.ideasLabel,
      opinion: A.opinion && { points: A.opinion.map((pt, i) => ({ about: pt.about, says: pt.says, fix: pt.fix, has: pt.actions.length > 0, on: !!pt.group && state.lastMerge === pt.group, tap: () => tryPoint(i) })) },
      ...extra });
  }
  function openAsk() {
    if (!canAsk()) return;
    if (ai.status === 'none') { aiSettings.open().then(() => started).then(() => { if (ai.status === 'ready' && !homeDialog.isOpen) openAsk(); }); return; }
    if (S.tab !== 'ask') { const sid = S.sid; S.tab = 'ask'; S.sub = null; S.moveTap = false; S.sid = sid; ui.setTab('ask'); }
    ui.setTray(true); showAsk({ focus: true }); updateItemBar(); fit();
  }
  function askClear() { ai.forget(); Object.assign(A, { note: null, laid: [], ideas: null, opinion: null, ideaOn: null, photos: [] }); showAsk({ draft: '', focus: true, rewind: true }); }
  function markAsked() { if (!A.asked) { A.asked = true; local.set('tray.asked', true); } }
  /** run one request to the AI with the shared busy, slow and stop handling. `run` resolves the ai.js result */
  async function withAI(work, run, show = {}) {
    if (A.busy) return null;
    A.busy = true; A.got = false; markAsked();
    A.note = { who: 'AI', text: '', work };
    showAsk({ rewind: true, ...show });
    const slow = setTimeout(() => { if (A.busy && !A.got) { A.note.work = 'Still working. A big request can take half a minute; Stop ends it.'; ui.askText(undefined, A.note.work); } }, 8000);
    let r;
    try {
      if (ai.status === 'checking') await started;
      r = ai.status === 'ready' ? await run() : { error: 'No AI is set up yet. Open AI settings to choose one.' };
    } catch (e) { console.warn('ask failed', e && e.message); r = { error: 'Something went wrong while asking. Try again.' }; }
    clearTimeout(slow); A.busy = false;
    return r;
  }
  async function askSend(text) {
    const ctx = askCtx(), photos = A.photos.map((p) => p.blob), now0 = state.items(), before = { get: (k) => actions.valueOf(now0, k) || undefined };
    A.laid = []; A.ideas = null; A.opinion = null; A.ideaOn = null;
    const r = await withAI(photos.length ? 'Looking at your view and the photo' : 'Looking at your view', () => ai.ask(text, { photos, ctx,
      onText: (t) => { A.got = true; A.note.text = t; ui.askText(t); },
      onWork: (w) => { A.got = true; A.note.work = w; ui.askText(undefined, w); },
      onChange: (s) => { A.note.group = s.group; A.laid = laidCards(s.ops, before); } }), { draft: '' });
    if (!r) return;
    const s = r.session, did = s ? s.did : 0, shown = S.tab === 'ask';
    if (s && did) { A.laid = laidCards(s.ops, before); for (const o of s.ops) if (o.t === 'surf' && o.v && (o.v.c || o.v.f)) remember(o.v.c ? { c: o.v.c } : { f: o.v.f, o: o.v.o }); }
    if (r.error) {
      A.note = { who: 'AI', text: r.partial || '', work: r.error, error: !r.stopped, group: did ? s.group : null, retry: r.stopped || ['refused', 'bad_key', 'no_credit', 'model_missing', 'access_code'].includes(r.code) ? null : text };
      showAsk(did ? {} : { draft: text });
      if (!shown) ui.toast(r.error);
      return;
    }
    A.photos = [];
    A.note = { who: 'AI', follow: did ? ai.followUps(s) : [], text: r.text, work: (r.left && r.left.length ? `Not right yet: ${r.left.slice(0, 2).join('. ')}. ` : '') + (r.truncated ? 'The answer was cut short. Ask for the rest. ' : '') + (did ? `${A.laid.length || did} ${(A.laid.length || did) === 1 ? 'thing' : 'things'} laid out as one step.` : 'Nothing was changed.'), group: did ? s.group : null };
    showAsk({ reveal: '#ask-note' });
    if (!shown) ui.toast(did ? 'The AI is done. Have a look.' : 'The AI has answered.', did ? { action: 'Undo', onAction: doUndo } : {});
  }
  ui.on.askSend = (t) => askSend(t);
  ui.on.askStop = () => ai.stop();
  ui.on.askSuggest = (t) => askSend(t);
  ui.on.askAbout = () => { A.aboutOff = true; showAsk(); };
  ui.on.askPhotoRemove = (i) => { A.photos.splice(i, 1); showAsk(); };
  ui.on.askPhoto = async (files) => {
    for (const f of files) {
      if (A.photos.length >= 2) { ui.toast('Two photos at most. Take one off to add another.'); break; }
      try { A.photos.push(await shrinkPhoto(f)); } catch (e) { ui.toast('That photo could not be read. Try a JPEG or PNG.'); }
    }
    if (S.tab === 'ask') showAsk({ focus: true });
  };
  ui.on.askMic = () => {
    if (!A.mic) return;
    if (A.listening) { A.mic.stop().catch(() => {}); return; }
    A.said = (($('ask-q') || {}).value || '').trim();
    A.mic.start().catch((e) => { A.listening = false; if (e && e.code === 'not_granted') { A.mic = null; ui.toast('The microphone is not allowed here. Typing still works.'); } else ui.toast('Listening could not start. Typing still works.'); if (S.tab === 'ask') showAsk(); });
  };

  /* three ideas: each is checked on a copy, photographed without showing, and tried on with one tap */
  async function pictureIdeas(list) {
    const want = [];
    for (const idea of list) {
      const W = actions.workingCopy(), r = actions.plan(idea.actions, W, { lenient: true });
      if (!r.ok) continue;
      const ops = actions.opsOf(W); if (!ops.length) continue;
      want.push({ ...idea, W, ops });
    }
    if (!want.length) return [];
    // everything the pictures need is fetched first, so that the try-ons below finish inside one frame
    await Promise.all(want.flatMap((i) => i.ops.map((o) => (o.t === 'surf' && o.v && o.v.f ? surfaces.ensure(o.v).catch(() => {}) : o.t === 'item' && o.v ? items.proto(o.v.item).catch(() => {}) : null))));
    const sel = items.selected;
    engine.hold(true);
    try {
      for (const idea of want) {
        await surfaces.applyAll(idea.W.surf); lawnChanged(idea.W.surf); items.sync(idea.W.items); await items.whenReady();
        try { idea.img = engine.still(560, 400).toDataURL('image/jpeg', 0.8); } catch (e) { idea.img = ''; }
        delete idea.W;
      }
    } finally {
      await surfaces.applyAll(state.design.surf); lawnChanged(); items.sync(state.items()); await items.whenReady();
      if (sel && items.get(sel)) items.select(sel);
      engine.renderNow(); engine.hold(false);
    }
    return want.filter((i) => i.img);
  }
  async function askIdeas() {
    const wish = (($('ask-q') || {}).value || '').trim(), ctx = askCtx();
    Object.assign(A, { laid: [], ideas: null, opinion: null, ideaOn: null });
    let made = [];
    const r = await withAI('Thinking up three ways to do this', async () => { const out = await ai.ideas(wish, ctx); if (out.ideas) { A.got = true; A.note.work = 'Making a picture of each idea'; ui.askText(undefined, A.note.work); made = await pictureIdeas(out.ideas); } return out; });
    if (!r) return;
    if (r.error || !made.length) { A.note = { who: 'AI', text: '', work: r.error || 'None of the ideas fitted the room. Ask for them again.', error: !r.stopped }; showAsk(); return; }
    const stamp = Date.now().toString(36);
    A.ideas = made.map((m, i) => ({ ...m, group: `idea:${stamp}:${i}` })); A.ideasLabel = `${made.length === 3 ? 'Three ideas' : made.length === 2 ? 'Two ideas' : 'One idea'} for the ${String(r.where || 'room').toLowerCase()}`;
    A.note = { who: 'AI', text: 'Tap a picture to try it on. Tap it again to take it off.', work: '' };
    showAsk({ draft: '', reveal: '.idea-wrap' });
  }
  /** lay a checked list over the design as its own undo step */
  async function layOut(list, label, group) {
    const W = actions.workingCopy(), r = actions.plan(list, W, { lenient: true });
    if (!r.ok) return false;
    const out = await actions.commit(W, label, group);
    return !!out.did;
  }
  const takeOff = (group) => { if (group && state.lastMerge === group) { state.undo(); return true; } return false; };
  async function tryIdea(i) {
    const idea = A.ideas && A.ideas[i]; if (!idea || A.busy) return;
    const on = A.ideaOn !== null && A.ideas[A.ideaOn] && state.lastMerge === A.ideas[A.ideaOn].group ? A.ideaOn : null;
    if (on !== null) { takeOff(A.ideas[on].group); A.ideaOn = null; if (on === i) { announce(`${idea.name} taken off`); showAsk(); return; } }
    if (await layOut(idea.actions, `Idea: ${idea.name}`, idea.group)) { A.ideaOn = i; announce(`Trying ${idea.name}`); } else ui.toast('That idea no longer fits the room as it is now.');
    showAsk();
  }
  function keepIdea(i) { const idea = A.ideas && A.ideas[i]; if (!idea) return; A.ideas = null; A.ideaOn = null; A.note = { who: 'AI', text: `${idea.name} is yours now.`, work: 'Undo still takes it back.', group: idea.group }; showAsk({ rewind: true }); announce(`Kept ${idea.name}`); }
  async function askOpinion() {
    const ctx = askCtx();
    Object.assign(A, { laid: [], ideas: null, opinion: null, ideaOn: null });
    const r = await withAI('Taking a careful look at this view', () => ai.critique(ctx));
    if (!r) return;
    if (r.error) { A.note = { who: 'AI', text: '', work: r.error, error: !r.stopped }; showAsk(); return; }
    const stamp = Date.now().toString(36);
    A.opinion = r.points.map((pt, i) => ({ ...pt, group: `fix:${stamp}:${i}` }));
    A.note = { who: 'AI', text: r.good || 'Here is what I would look at.', work: '' };
    showAsk({ reveal: '#ask-note' });
  }
  async function tryPoint(i) {
    const pt = A.opinion && A.opinion[i]; if (!pt || A.busy) return;
    if (takeOff(pt.group)) { announce('Taken off'); showAsk(); return; }
    if (await layOut(pt.actions, `AI: ${pt.fix}`, pt.group)) announce(pt.fix); else ui.toast('That fix does not fit the room as it is now.');
    showAsk();
  }

  /** hand a file to the person as a download; false when that did not work */
  async function saveFile(blob, name, done) {
    try {
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000);
      announce(done); return true;
    } catch (e) { return false; }
  }

  /* ---------- a house of one's own ---------- */
  const homeDialog = createHomeDialog({ ui, home, plan: usedPlan, connect, aiSettings: ownAI() ? () => aiSettings.open() : null, saveFile, exportDesign: () => state.serialize(), toast: (t, o) => ui.toast(t, o) });
  $('home-btn').addEventListener('click', () => homeDialog.open());
  /* a file dropped anywhere on the page is meant for "Your house"; without this the browser would leave the page to show the file */
  const filesIn = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  addEventListener('dragover', (e) => { if (filesIn(e)) e.preventDefault(); });
  addEventListener('drop', (e) => { if (!filesIn(e)) return; e.preventDefault(); if (homeDialog.drop) homeDialog.drop(e.dataTransfer); });
  /** a new house gets its first furniture room by room, as one step that can be undone */
  async function furnishHouse() {
    const W = actions.workingCopy(); let n = 0;
    for (const r of house.manifest.rooms) { if (!['living', 'dining', 'bedroom', 'office', 'entry'].includes(r.use)) continue; ui.progress(0.95, `Furnishing the ${r.label.toLowerCase()}`); await new Promise((ok) => setTimeout(ok)); try { if (actions.plan([{ do: 'furnish', room: r.level === 2 ? `${r.slug}` : r.slug, level: r.level, style: S.style || 'midcentury', mix: n % 3 }], W).ok) n++; } catch (e) { console.info('not furnished', r.slug, e && e.message); } }
    if (n) await actions.commit(W, 'Furnish the house', 'furnish-house');
    given = Object.fromEntries(Object.entries(state.design.items).filter(([, q]) => q).map(([k, q]) => [k, JSON.stringify(q)])); local.set('draw.given.' + home.id, given); follow(true);
    furnished(home.id);
  }

  /* ---------- picture ---------- */
  $('picture').addEventListener('click', async () => {
    const wasSel = items.selected; items.select(null); surfaces.highlight([]);
    const blob = await engine.picture(2);
    items.select(wasSel); updateItemBar();
    if (!blob) { ui.toast('The picture could not be made.'); return; }
    const name = `house-${clock(light.state.hour).replace(/[: ]/g, '')}.png`;
    const touch = matchMedia('(pointer: coarse)').matches; // on a phone the picture is shown, to hold and save
    if (touch || !(await saveFile(blob, name, 'Picture saved to your downloads'))) { const fr = new FileReader(); fr.onload = () => ui.showPicture(fr.result); fr.readAsDataURL(blob); }
  });

  /* ---------- pointer on the view ---------- */
  const pointers = new Map();
  let drag = null, lastTap = { t: 0, x: 0, y: 0 }, pinch = null, hoverRaf = 0, hoverEvt = null;
  const setCursor = (c) => { canvas.classList.toggle('grabbing', c === 'grabbing'); canvas.classList.toggle('point', c === 'point'); canvas.classList.toggle('moving', c === 'moving'); };
  /** the thing under a ray: a loose piece, or a built-in one (a pane only when nothing loose is behind it) */
  function pickThing(ray) {
    const ih = items.pick(ray), all = house.pick(ray, { all: true }), sh = all.find((h) => h.part.kind !== 'glass'), of = (h) => (h && h.part.built ? built.idOf(h.part.built) : null), hit = (h) => ({ id: of(h), distance: h.distance, point: h.point, sid: h.part.sid });
    const pane = all[0] && ih && all[0].distance < ih.distance;
    if (ih && !pane && (!sh || ih.distance < sh.distance + 0.03)) return ih;
    if (all[0] && all[0].part.kind === 'glass' && of(all[0]) && !(ih && (items.get(ih.id).p.level > 0) === (house.roomAt(engine.toFeet(engine.camera.position)).level > 0)) && items.get(of(all[0]))) return hit(all[0]);
    if (ih && (!sh || ih.distance < sh.distance + 0.03)) return ih;
    return sh && of(sh) && items.get(of(sh)) ? hit(sh) : null;
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (ui.openPanel() && ui.openPanel() !== 'help') ui.panel(ui.openPanel(), false);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; if (drag && drag.kind !== 'look') cancelDrag(); drag = null; return; }
    const ray = engine.ray(e.clientX, e.clientY);
    let kind = 'look';
    if (items.selected && !S.moveTap) {
      if (items.pickKnob(ray)) kind = 'turn';
      else { const h = pickThing(ray); if (h && h.id === items.selected && items.get(h.id).def.attach !== 'opening') kind = 'move'; }
    }
    drag = { kind, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, button: e.button, shift: e.shiftKey, touch: e.pointerType !== 'mouse', start: items.selected ? JSON.parse(JSON.stringify(items.get(items.selected).p)) : null, t: performance.now() };
    if (kind !== 'look') e.preventDefault();
  });
  function cancelDrag() { if (drag && drag.start && (drag.kind === 'move' || drag.kind === 'turn') && drag.moved) items.preview(items.selected, drag.start); showMeasure(false); }
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) { hoverEvt = e; if (!hoverRaf && e.pointerType === 'mouse') hoverRaf = requestAnimationFrame(hover); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      if (pinch.d > 0) engine.zoom(d / pinch.d);
      if (engine.view.mode !== 'walk') engine.pan(cx - pinch.cx, cy - pinch.cy);
      pinch = { d, cx, cy }; return;
    }
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < (drag.touch ? 9 : 5)) return;
    if (!drag.moved) { drag.moved = true; ui.chip(null); if (drag.kind === 'move') { updateItemBar(); setCursor('moving'); } else setCursor('grabbing'); }
    if (drag.kind === 'look') { if (drag.button === 2 || drag.shift) engine.pan(dx, dy); else engine.look(dx, dy); }
    else if (drag.kind === 'move') {
      const o = items.get(items.selected); if (!o) return;
      const q = items.locate(engine.ray(e.clientX, e.clientY), o.p, o.def, o.id);
      if (q) { delete q.on; if (o.def.attach === 'wall') q.s = o.p.s; items.preview(o.id, q); showMeasure(true); }
    } else if (drag.kind === 'turn') {
      const o = items.get(items.selected), a = items.turnTo(engine.ray(e.clientX, e.clientY), o.id);
      if (a !== null) { items.preview(o.id, { ...o.p, rz: ((e.altKey ? Math.round(a) : Math.round(a / 15) * 15) + 360) % 360 }); ui.notice(`${Math.round(((o.p.rz % 360) + 360) % 360)}°`); }
    }
  });
  function endPointer(e, cancelled) {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    const d = drag; drag = null; setCursor('');
    if (!d) return;
    if (d.moved) {
      if (d.kind === 'move' || d.kind === 'turn') {
        const o = items.get(items.selected);
        if (o && !cancelled) { const after = JSON.parse(JSON.stringify(o.p)); items.preview(o.id, d.start); commitItem(o.id, after, `${d.kind === 'move' ? 'Move' : 'Turn'} ${o.def.label.toLowerCase()}`); const ov = items.overlaps(o.id); showMeasure(false); if (ov.length) ui.notice(`Overlaps the ${ov[0].toLowerCase()}. You can leave it there.`), setTimeout(() => ui.notice(''), 2600); }
        else if (o) { items.preview(o.id, d.start); showMeasure(false); }
        updateItemBar();
      }
      return;
    }
    if (!cancelled) tap(e, d);
  }
  canvas.addEventListener('pointerup', (e) => endPointer(e, false));
  canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  function tap(e) {
    const ray = engine.ray(e.clientX, e.clientY), ih = pickThing(ray), sh = surfaces.pick(ray); pools.tap(ih || sh);
    if (ih && pools.ghosts.has(ih.id)) return;
    const now = performance.now(), dbl = now - lastTap.t < 380 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 28;
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    if (S.moveTap && items.selected) {
      const o = items.get(items.selected), q = items.locate(ray, o.p, o.def, o.id);
      if (q) { delete q.on; commitItem(o.id, q, `Move ${o.def.label.toLowerCase()}`); S.moveTap = false; updateItemBar(); showMeasure(false); } else ui.toast('It cannot go there. Tap a ' + (o.def.attach === 'wall' ? 'wall.' : o.def.attach === 'ceiling' ? 'ceiling.' : 'floor.'));
      return;
    }
    const walkable = sh && sh.normal.y > 0.7 && !(ih && ih.distance < sh.distance);
    if (dbl && walkable) { // double tap: go and stand there
      if (engine.view.mode === 'walk') engine.walkTo(sh.point); else { const f = engine.toFeet(sh.point), c = engine.toFeet(engine.camera.position); engine.jump({ eye: [f[0], f[1], f[2] + 5.4], look: [f[0] + (f[0] - c[0]), f[1] + (f[1] - c[1]), f[2] + 4.6] }); }
      return;
    }
    if (ih) { selectItem(ih.id, ih.sid); return; }
    if (items.selected) { selectItem(null); return; }
    if ((S.tab === 'finishes' || S.tab === 'ask') && ui.trayOpen) { selectSurface(sh && sh.sid ? sh.sid : null, e); if (sh && !sh.sid && walkable && engine.view.mode === 'walk') engine.walkTo(sh.point); return; }
    if (walkable && engine.view.mode === 'walk') engine.walkTo(sh.point);
  }
  let hoverSid = null;
  function hover() {
    hoverRaf = 0; const e = hoverEvt; if (!e || drag || pointers.size) return;
    const ray = engine.ray(e.clientX, e.clientY), ih = pickThing(ray), sh = S.tab === 'finishes' && ui.trayOpen ? surfaces.pick(ray) : house.pick(ray);
    const onItem = !!ih, name = ih && items.get(ih.id).def.src === 'built' ? items.get(ih.id).def.label : '';
    items.hover(onItem ? ih.id : null);
    const knob = items.selected && items.pickKnob(ray);
    setCursor(knob || (onItem && ih.id === items.selected) ? 'moving' : onItem ? 'point' : '');
    const sid = !onItem && S.tab === 'finishes' && ui.trayOpen && sh && sh.sid ? sh.sid : null;
    if (sid !== hoverSid) { hoverSid = sid; clearTimeout(selectSurface.t); surfaces.highlight(sid && sid !== S.sid ? [sid] : [], 0.45); }
    if (sid) { ui.chip(surfaces.label(sid), e.clientX, e.clientY); if (!onItem) setCursor('point'); } else ui.chip(name || null, e.clientX, e.clientY);
  }
  canvas.addEventListener('pointerleave', () => { items.hover(null); if (hoverSid) { hoverSid = null; surfaces.highlight([]); } ui.chip(null); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
    if (engine.view.mode === 'walk' && !e.ctrlKey) engine.stepForward((k - 1) * 3.2); else engine.zoom(e.ctrlKey ? Math.exp(-e.deltaY * 0.01) : k);
  }, { passive: false });
  { const s = $('stick'), knob = s.firstElementChild; let id = null;
    const move = (e) => { const r = s.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } knob.style.transform = `translate(${x * 30}px, ${y * 30}px)`; engine.setStick({ x, y }); };
    s.addEventListener('pointerdown', (e) => { id = e.pointerId; s.setPointerCapture(id); move(e); });
    s.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const up = () => { id = null; knob.style.transform = ''; engine.setStick(null); };
    s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up); }

  /* ---------- keyboard ---------- */
  addEventListener('keydown', (e) => { if (e.key === 'Tab') document.body.classList.add('kbd'); }, true);
  addEventListener('pointerdown', () => document.body.classList.remove('kbd'), true);
  const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey, k = e.key;
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if (k === 'Escape') {
      if (!$('shot').hidden) $('shot-close').click();
      else if (!$('hint').hidden) $('hint-ok').click();
      else if (ui.openPanel()) { const id = ui.openPanel(); ui.panel(id, false); $(id === 'help' ? 'help-btn' : id + '-btn').focus(); }
      else if (drag && drag.moved) { cancelDrag(); drag = null; }
      else if (S.moveTap || S.sub) { S.moveTap = false; S.sub = null; refreshTray(); updateItemBar(); showMeasure(false); }
      else if (items.selected) selectItem(null);
      else if (S.sid) selectSurface(null);
      return;
    }
    if (typing(e.target) || mod && k.toLowerCase() !== 'd') return;
    const onButton = e.target && e.target.closest && e.target.closest('button, a, [role="slider"], summary');
    if (items.selected) {
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k];
      if (arrows && !onButton) { e.preventDefault(); nudge(arrows[0], arrows[1], e.shiftKey); return; }
      if (k === 'q' || k === 'Q') { itemAction('turn-l'); return; }
      if (k === 'e' || k === 'E') { itemAction('turn-r'); return; }
      if ((k === 'Delete' || k === 'Backspace') && !onButton) { e.preventDefault(); itemAction('remove'); return; }
      if (mod && k.toLowerCase() === 'd') { e.preventDefault(); itemAction('copy'); return; }
      if (k === '+' || k === '=') { itemAction('bigger'); return; }
      if (k === '-') { itemAction('smaller'); return; }
    }
    if (mod) return;
    if (k === '/') { e.preventDefault(); openAsk(); return; }
    if ((k === 'l' || k === 'L') && !e.repeat) { flipLights(); return; }
    if ((k === 'f' || k === 'F') && !e.repeat) { $('finish').click(); return; }
    if ((k === 't' || k === 'T') && !e.repeat) { startCompare(); return; }
    if (onButton && (k.startsWith('Arrow') || k === ' ' || k === 'Enter')) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) { engine.setKey(e.code, true); if (e.code.startsWith('Arrow')) e.preventDefault(); }
  });
  addEventListener('keyup', (e) => { engine.setKey(e.code, false); if (e.key === 't' || e.key === 'T') endCompare(); });
  addEventListener('blur', () => { engine.clearKeys(); endCompare(); });

  /* ---------- layout, start ---------- */
  function fit() { const r = $('stage').getBoundingClientRect(); engine.resize(Math.round(r.width), Math.round(r.height)); updateItemBar(); }
  new ResizeObserver(fit).observe($('stage'));
  light.onChange(() => { if (S.tab === 'lamps' && S.lampView === 'switches' && !document.activeElement.matches('input[type="range"]')) showLamps(); });
  engine.addHook(() => false);

  const saved = store.current();
  if (saved && saved.data) state.restore(saved.data); else state.restore(home.design || {});
  if (home.furnish) await furnishHouse();
  startPoint();
  await surfaces.applyAll(state.design.surf);
  ui.progress(0.95, 'Putting the furniture in');
  await Promise.race([items.whenReady(), new Promise((r) => setTimeout(r, 20000))]);
  fit();
  engine.jump(house.manifest.spots.find((s) => s.name === 'Front'));
  envToLight(); light.settle();
  ui.setMode('walk', 'none', 1); ui.setTab('finishes'); refreshTray(); ui.setUndo(false, false);
  if (matchMedia('(max-width: 760px)').matches) { ui.setTray(false); }
  fit();
  await Promise.race([engine.prepare(), new Promise((r) => setTimeout(r, 15000))]);
  engine.start(); isOpen(); setNight(true); if (local.get('draw.finished', false)) finish(true, true);
  $('hint').hidden = home.example || !!local.get('tray.hint', false); $('sample').hidden = !home.example || !!local.get('tray.sample', false);
  $('sample-x').addEventListener('click', () => { $('sample').hidden = true; local.set('tray.sample', true); canvas.focus({ preventScroll: true }); });
  $('sample-own').addEventListener('click', () => homeDialog.open());
  $('hint-ok').addEventListener('click', () => { $('hint').hidden = true; local.set('tray.hint', true); canvas.focus({ preventScroll: true }); });
  if (!home.example) { if (home.plan.stage === 'future') $('hint-title').textContent = 'This is your future house'; $('home-btn').classList.remove('primary'); $('designs-btn').classList.add('primary'); }
  /* AI and voice come last; nothing above waits for them */
  function aiChanged() {
    const on = ai.status !== 'none';
    $('ask-tab').hidden = $('itembar').querySelector('[data-act="ask"]').hidden = !canAsk();
    $('help-ask').textContent = !canAsk() ? 'AI works in a copy you run on your own computer, with your own key or a model on that computer. See github.com/alejandro-sg/try-on-house. Everything else works here.' : on ? 'Ask the AI to change a room, to match a photo, for three ideas or for a second opinion. It sees a picture of your view and your list of pieces. Each answer is one Undo step.' : 'No AI is set up yet. Tap Ask to choose one. Everything else works without it: finishes, furniture, plants, lamps, time and your saved designs.';
    if (!on && S.tab === 'ask') setTab('finishes'); else refreshTray();
    updateItemBar(); if (ui.openPanel() === 'designs') renderShop();
  }
  ai.on(aiChanged); aiChanged();
  startAI();
  const mic = createDictation();
  if (mic) {
    mic.onPartial(({ text }) => ui.askDraft(`${A.said} ${text || ''}`.trim()));
    mic.onFinal(({ text }) => { A.said = `${A.said} ${text || ''}`.trim(); ui.askDraft(A.said); });
    mic.onState(({ state: st }) => { const l = st === 'listening'; if (l !== A.listening) { A.listening = l; if (S.tab === 'ask' && !A.busy) showAsk({ focus: !l }); } });
    A.mic = mic;
  }


  window.app = { pools, engine, house, light, items, surfaces, state, store, ui, S, A, ai, actions, kit, data: app, THREE,
    idle: (ms = 200) => new Promise((res) => { const t0 = performance.now(); const tick = () => { if (!engine.dirty || performance.now() - t0 > 4000) setTimeout(() => requestAnimationFrame(() => res()), ms); else requestAnimationFrame(tick); }; requestAnimationFrame(() => requestAnimationFrame(tick)); }) };
  arrived(); own = false; if (fellBack()) setTimeout(() => ui.toast('Your house could not be built, so this is the sample house again. Press Your house to change its rooms and try once more.', { ms: 14000 }), 900);
  requestAnimationFrame(() => requestAnimationFrame(() => { ui.ready(); document.body.dataset.ready = '1'; if ($('hint').hidden) canvas.focus({ preventScroll: true }); else $('hint-ok').focus(); }));
}
boot().catch((e) => { console.error(e); if (own) { leaveHome(); location.reload(); return; } const t = document.getElementById('load-title'); if (t) { document.getElementById('loading').classList.add('failed'); document.getElementById('loading').hidden = false; t.textContent = 'Something went wrong'; document.getElementById('load-text').textContent = 'Reload the page to try again.'; document.getElementById('retry').hidden = false; } document.body.dataset.failed = String(e && e.message || e); });
