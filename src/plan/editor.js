/* The plan editor: rooms as outlines on a sheet of paper that lies on the tray. All state is one plan (see plan.js) plus the
 * pictures that lie under it. Every change is one step of undo, and every step is kept as a draft in this browser. */
import { ROOM_TYPES, OPENINGS, FIXTURES, FLOORS, PC, cleanPlan, seat, area, inside, bounds, centreOf, toSegment, tidyRing } from './plan.js';

const NS = 'http://www.w3.org/2000/svg';
export const svg = (tag, attrs = {}, kids = []) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) n.setAttribute(k, v); for (const k of [].concat(kids)) if (k) n.append(k); return n; };
export const icon = (name) => svg('svg', { 'aria-hidden': 'true' }, svg('use', { href: '#i-' + name }));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), r2 = (v) => Math.round(v * 100) / 100, grid = (v, s = 0.5) => Math.round(v / s) * s;
export const feet = (v) => { const i = Math.round(v * 12), f = Math.floor(i / 12), n = i % 12; return n ? `${f}' ${n}"` : `${f}'`; };
/** 12.5, 12'6", 12 ft 6 in, 12 6 -> feet; NaN when it is no length */
export function parseFeet(s) { const inch = String(s).trim().match(/^(\d+(?:\.\d+)?)\s*(?:"|″|”|in\.?|inches)$/i); if (inch) return +inch[1] / 12; const m = String(s).trim().toLowerCase().replace(/[′’]/g, "'").replace(/[″”]/g, '"').match(/^(\d+(?:[.,]\d+)?)\s*(?:'|ft\.?|feet|foot)?\s*(?:-?\s*(\d+(?:\.\d+)?)\s*(?:"|''|in\.?|inches)?)?$/); if (!m) return NaN; return parseFloat(m[1].replace(',', '.')) + (m[2] ? +m[2] / 12 : 0); }
export const sqft = (plan) => Math.round(plan.rooms.filter((r) => r.type !== 'garage').reduce((s, r) => s + Math.abs(area(r.poly)), 0));
const FLOOR_NAMES = { wood: 'Light oak', darkwood: 'Dark wood', graywood: 'Gray wood', honeywood: 'Honey oak', tile: 'Marble-look tile', stone: 'Limestone', terracotta: 'Terracotta', carpet: 'Carpet', concrete: 'Concrete' };
const FIX = { sink: ['Sink', 2.2, 1.8], toilet: ['Toilet', 1.6, 2.3], vanity: ['Vanity', 4, 1.8], tub: ['Tub', 5, 2.6], shower: ['Shower', 3.2, 3.2], fridge: ['Fridge', 3, 2.6], range: ['Range', 2.5, 2.2], dishwasher: ['Dishwasher', 2, 2], island: ['Island', 6, 3], washer: ['Washer', 2.3, 2.5], dryer: ['Dryer', 2.3, 2.5] };
const SIDES = [['s', 'Bottom of the drawing'], ['n', 'Top of the drawing'], ['e', 'Right side of the drawing'], ['w', 'Left side of the drawing']];
const WINDS = [[0, 'North'], [45, 'Northeast'], [90, 'East'], [135, 'Southeast'], [180, 'South'], [225, 'Southwest'], [270, 'West'], [315, 'Northwest']];
const OUTSIDE = [['siding', 'Siding'], ['brick', 'Red brick'], ['white_brick', 'White painted brick'], ['stone', 'Limestone'], ['gray_brick', 'Gray brick']];
const ROOFS = [['weathered_wood_shingle', 'Weathered wood shingles'], ['charcoal_shingle', 'Charcoal shingles'], ['light_gray_shingle', 'Light gray shingles'], ['black_metal', 'Black metal']];
const COLOURS = [['siding', 'Siding', '#a9bccb'], ['trim', 'Trim and window frames', '#f2efe6'], ['frontdoor', 'Front door', '#e0a92f'], ['garagedoor', 'Garage door', '#efe8d8'], ['cabinets', 'Kitchen cabinets', '#f1eee6'], ['walls', 'Inside walls', '#f3f0e8']];
const same = (a, b) => Math.abs(a - b) < 0.3;

/** a small still picture of a plan, for lists and templates */
export function miniPlan(plan, w = 120, h = 84) {
  const rooms = plan.rooms.filter((r) => r.level !== 2 && Array.isArray(r.poly)), b = bounds(rooms.length ? rooms.flatMap((r) => r.poly) : [[0, 0], [1, 1]]), k = Math.min((w - 8) / (b[2] - b[0]), (h - 8) / (b[3] - b[1])), ox = (w - (b[2] - b[0]) * k) / 2, oy = (h - (b[3] - b[1]) * k) / 2;
  return svg('svg', { class: 'hm-mini', viewBox: `0 0 ${w} ${h}`, 'aria-hidden': 'true' }, rooms.map((r) => svg('polygon', { points: r.poly.map((p) => `${r2(ox + (p[0] - b[0]) * k)},${r2(h - oy - (p[1] - b[1]) * k)}`).join(' ') })));
}
/** any picture file or blob as a data: URL that the editor can lay under the plan */
export async function asPicture(blob, extra = {}) {
  const bmp = await createImageBitmap(blob), s = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
  return { src: c.toDataURL('image/jpeg', 0.78), w: c.width, h: c.height, ...extra, ...(extra.feetPerPixel ? { feetPerPixel: extra.feetPerPixel / s } : {}) };
}
/** where a picture lies: x, y = its top left corner in feet, s = feet per pixel */
export function layPicture(pic, { box, rooms } = {}) {
  const base = { ...pic, on: true, opacity: 0.45 };
  if (box && rooms && rooms.length) { const b = bounds(rooms.flatMap((r) => r.poly)), s = ((b[2] - b[0]) / ((box[2] - box[0]) * pic.w) + (b[3] - b[1]) / ((box[3] - box[1]) * pic.h)) / 2; return { ...base, s, sized: true, x: (b[0] + b[2]) / 2 - (box[0] + box[2]) / 2 * pic.w * s, y: (b[1] + b[3]) / 2 + (box[1] + box[3]) / 2 * pic.h * s }; }
  const s = pic.feetPerPixel || 50 / pic.w; return { ...base, s, sized: !!pic.feetPerPixel, x: 0, y: pic.h * s };
}

/** start: {plan, told, asked, pics:{1,2}, images, read, editing}; hooks: {build(plan, {furnish}), draft(state), pictures(files), toast} */
export function createEditor({ root, el, start, hooks }) {
  let plan = structuredClone(start.plan), pics = { ...(start.pics || {}) }, told = start.told || [], asked = start.asked || [], images = start.images || [];
  let level = 1, sel = null, tool = 'select', tab = told.length || asked.length ? 'notes' : pics[1] && !plan.rooms.length ? 'picture' : 'room', together = true, furnish = !start.editing, drag = null, guides = [], line = null, busy = false, held = null, trouble = '';
  let view = { x: 0, y: 0, k: 10 }, W = 0, H = 0, fitted = false, keyN = 0, raf = 0;
  const past = [], next = [], key = (o) => { if (!o.key) o.key = ++keyN; return o; };
  const tag = () => { plan.openings.forEach(key); plan.fixtures.forEach(key); }; tag();
  const uniq = (id) => { const used = new Set(plan.rooms.map((r) => r.id)); let i = 1, n = id; while (used.has(n)) n = id + ++i; return n; };
  const shot = () => JSON.stringify({ plan, pics: Object.fromEntries(Object.entries(pics).map(([l, p]) => [l, p && { ...p, src: srcId(p.src) }])) });
  const srcs = []; const srcId = (s) => { let i = srcs.indexOf(s); if (i < 0) i = srcs.push(s) - 1; return i; };
  const room = (id) => plan.rooms.find((r) => r.id === id), here = () => plan.rooms.filter((r) => r.level === level), things = (l) => (sel.t === 'open' ? plan.openings : plan.fixtures);
  const now = () => (!sel ? null : sel.t === 'room' ? room(sel.id) : things().find((o) => o.key === sel.id)) || null;
  const coarse = matchMedia('(pointer: coarse)').matches, roomy = () => matchMedia('(min-width: 861px)').matches;

  /* ---------- the page of the dialog ---------- */
  const btn = (text, cls, onclick, extra = {}) => el('button', { type: 'button', cls, text, onclick, ...extra });
  const ib = (name, label, onclick, cls = 'hm-ib') => { const b = el('button', { type: 'button', cls, 'aria-label': label, title: label, onclick }); b.append(icon(name)); return b; };
  const stage = svg('svg', { class: 'hm-plan', tabindex: 0, role: 'application', 'aria-label': 'Floor plan. Pick a room, door or window here or in the list, then move it with the arrow keys. Delete removes it.', 'data-k': 'plan' });
  const sheet = el('div', { cls: 'hm-sheet' }), hint = el('div', { cls: 'hm-hint' }), live = el('p', { cls: 'hm-sr', role: 'status', 'aria-live': 'polite' }), panel = el('div', { cls: 'hm-panel', id: 'hm-panel', role: 'tabpanel' }), tabs = el('div', { cls: 'hm-tabs', role: 'tablist', 'aria-label': 'What to change' });
  const undoB = ib('undo', 'Undo', () => undo()), redoB = ib('redo', 'Redo', () => redo()), total = el('span', { cls: 'hm-total' }), floors = el('div', { cls: 'seg hm-floors', role: 'group', 'aria-label': 'Floor' }), tools = el('div', { cls: 'hm-tools', role: 'toolbar', 'aria-label': 'Add to the plan' }), empty = el('div', { cls: 'hm-empty' });
  const zoom = el('div', { cls: 'hm-zoom', role: 'group', 'aria-label': 'Zoom' }, [ib('plus', 'Zoom in', () => zoomBy(1.3)), ib('minus', 'Zoom out', () => zoomBy(1 / 1.3)), ib('plan', 'Fit the plan to the window', () => { fit(); draw(); })]);
  const furnishBox = el('input', { type: 'checkbox', checked: furnish }); furnishBox.addEventListener('change', () => { furnish = furnishBox.checked; });
  const go = btn(start.editing ? 'Update my house' : 'Build my house', 'go hm-build', () => build()), notice = el('div', { cls: 'hm-notice', role: 'alert' });
  sheet.append(stage, floors, zoom, empty);
  root.append(el('div', { cls: 'hm-edit' }, [
    el('div', { cls: 'hm-main' }, [el('div', { cls: 'hm-bar' }, [undoB, redoB, tools]), hint, el('div', { cls: 'hm-tray' }, sheet)]),
    el('div', { cls: 'hm-side' }, [tabs, panel]),
    el('div', { cls: 'hm-foot' }, [notice, el('div', { cls: 'hm-footrow' }, [total, el('label', { cls: 'hm-check' }, [furnishBox, el('span', { text: 'Furnish it for me' })]), go])]), live]));

  const TOOLS = [['select', 'Select'], ['room', 'Add room'], ['door', 'Door'], ['opening', 'Open doorway'], ['window', 'Window'], ['front', 'Front door'], ['slider', 'Glass doors'], ['garage', 'Garage door']];
  for (const [t, name] of TOOLS) tools.append(btn(name, 'hm-tool', () => (t === 'room' ? addRoom('other') : setTool(tool === t ? 'select' : t)), { 'data-tool': t }));
  const fixSel = el('select', { cls: 'hm-tool', 'aria-label': 'Add a fixture or appliance' }, [el('option', { value: '', text: 'Fixture' }), ...FIXTURES.map((f) => el('option', { value: f, text: FIX[f][0] }))]); fixSel.addEventListener('change', () => setTool(fixSel.value ? 'fix:' + fixSel.value : 'select')); tools.append(fixSel);
  const fade = () => { tools.classList.toggle('more', tools.scrollWidth - tools.clientWidth - tools.scrollLeft > 6); }; tools.addEventListener('scroll', fade, { passive: true });

  function setTool(t) { tool = t; line = null; paint(); draw(); if (t !== 'select') say(hintText()); }
  const nameOf = (t) => (t.startsWith('fix:') ? FIX[t.slice(4)][0].toLowerCase() : (OPENINGS[t] || [''])[0].toLowerCase()), an = (w) => (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w;
  function hintText() {
    if (tool === 'measure') return line && line.b ? 'How long is this line in real life?' : 'Drag a line along something whose length you know, such as an outside wall.';
    if (tool === 'picture') return 'Drag the picture until its walls lie under the rooms. The arrow keys move it too.';
    if (tool.startsWith('fix:')) return `Tap the spot for the ${nameOf(tool)}. It is set against the nearest wall when the house is built.`;
    if (tool !== 'select') return tool === 'slider' ? 'Tap a wall to put glass doors there.' : tool === 'garage' || tool === 'window' || tool === 'front' ? `Tap an outside wall to put ${an(nameOf(tool))} there.` : `Tap a wall to put ${an(nameOf(tool))} there.`;
    return '';
  }
  const say = (t) => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30); };

  /* ---------- steps ---------- */
  let last = shot(), lastTag = '', lastAt = 0;
  /** one change is done: keep it for undo; quick repeats of the same `kind` are one step */
  function commit(kind = '', words = '') {
    const s = shot(); if (s === last) { paint(); draw(); return; }
    const join = kind && kind === lastTag && Date.now() - lastAt < 900; if (!join) { past.push(last); if (past.length > 120) past.shift(); } next.length = 0; last = s; lastTag = kind; lastAt = Date.now(); held = null; notice.replaceChildren();
    if (words) say(words); keepDraft(); paint(); draw();
  }
  let draftTimer = 0; const keepDraft = () => { clearTimeout(draftTimer); draftTimer = setTimeout(flush, 350); };
  function flush() { clearTimeout(draftTimer); if (past.length || start.read || start.resumed) hooks.draft({ plan, pics, told, asked }); }
  function restore(s) { const o = JSON.parse(s); plan = o.plan; pics = Object.fromEntries(Object.entries(o.pics).map(([l, p]) => [l, p && { ...p, src: srcs[p.src] }])); last = s; lastTag = ''; held = null; notice.replaceChildren(); if (!now()) sel = null; keepDraft(); paint(); draw(); }
  function undo() { if (!past.length) return; next.push(last); restore(past.pop()); say('Undone.'); }
  function redo() { if (!next.length) return; past.push(last); restore(next.pop()); say('Redone.'); }

  /* ---------- geometry ---------- */
  const edge = (r, i) => [r.poly[i], r.poly[(i + 1) % r.poly.length]];
  const axisOf = ([a, b]) => (Math.abs(a[0] - b[0]) < 0.05 ? 0 : Math.abs(a[1] - b[1]) < 0.05 ? 1 : -1); // 0: a wall that moves left and right, 1: up and down
  /** the wall and every wall of another room that lies along it: {ax, at, edges, lo, hi} */
  function wallOf(r, i) {
    const e = edge(r, i), ax = axisOf(e), n = 1 - ax; if (ax < 0) return { ax, edges: [{ r, i }], e };
    const g = { ax, at: e[0][ax], edges: [{ r, i }], lo: Math.min(e[0][n], e[1][n]), hi: Math.max(e[0][n], e[1][n]) }; if (!together) return g;
    for (let more = true; more;) { more = false; for (const q of plan.rooms) if (q.level === r.level) for (let j = 0; j < q.poly.length; j++) { if (g.edges.some((k) => k.r === q && k.i === j)) continue; const f = edge(q, j); if (axisOf(f) !== ax || !same(f[0][ax], g.at)) continue; const lo = Math.min(f[0][n], f[1][n]), hi = Math.max(f[0][n], f[1][n]); if (Math.min(hi, g.hi) - Math.max(lo, g.lo) > 0.2) { g.edges.push({ r: q, i: j }); g.lo = Math.min(g.lo, lo); g.hi = Math.max(g.hi, hi); more = true; } } }
    return g;
  }
  function sound(p, was) { const a = area(p); if (Math.abs(a) < 6 || a * area(was) <= 0) return false; const b = bounds(p); if (b[2] - b[0] < 1.9 || b[3] - b[1] < 1.9) return false; const c = (o, q, s) => (q[0] - o[0]) * (s[1] - o[1]) - (q[1] - o[1]) * (s[0] - o[0]); for (let i = 0; i < p.length; i++) { const e = [p[i], p[(i + 1) % p.length]], w = [was[i], was[(i + 1) % was.length]]; if ((e[1][0] - e[0][0]) * (w[1][0] - w[0][0]) + (e[1][1] - e[0][1]) * (w[1][1] - w[0][1]) <= 0) return false; for (let j = i + 2; j < p.length; j++) { if ((j + 1) % p.length === i) continue; const f = [p[j], p[(j + 1) % p.length]]; if (c(e[0], e[1], f[0]) * c(e[0], e[1], f[1]) < 0 && c(f[0], f[1], e[0]) * c(f[0], f[1], e[1]) < 0) return false; } } return true; }
  /** moves walls to where they are asked to go; false, with nothing changed, when a room would vanish. moves: [{g, d}] */
  function moveWalls(moves) {
    const polys = new Map(), touched = new Map(), of = (r) => { if (!polys.has(r)) polys.set(r, r.poly.map((p) => p.slice())); return polys.get(r); };
    for (const { g, d } of moves) for (const { r, i } of g.edges) { const p = of(r), n = p.length; for (const j of [i, (i + 1) % n]) { const k = `${r.id}:${j}:${g.ax}`; if (touched.has(k)) continue; touched.set(k, 1); if (g.ax < 0) { p[j][0] += d[0]; p[j][1] += d[1]; } else p[j][g.ax] = r2(p[j][g.ax] + d); } }
    for (const [r, p] of polys) if (!sound(p, r.poly)) return false;
    for (const { g, d } of moves) if (g.ax >= 0) for (const o of plan.openings) if (o.level === g.edges[0].r.level && same(o.at[g.ax], g.at) && o.at[1 - g.ax] > g.lo && o.at[1 - g.ax] < g.hi && (!o.u || Math.abs(o.u[g.ax]) < 0.1)) o.at[g.ax] = r2(o.at[g.ax] + d);
    for (const [r, p] of polys) r.poly = p; return true;
  }
  /** a door or window with changes, seated as if it were not there yet */
  const place = (o, ch, far) => { const all = plan.openings; plan.openings = all.filter((k) => k !== o); const q = seat(plan, { ...o, ...ch }, far); plan.openings = all; return q; };
  /** put every door and window back on its wall; one that has no wall now is kept, marked loose */
  function settle(far = 1.2) { for (const o of plan.openings) { const q = seat(plan, o, far); if (q) { const k = o.key; Object.assign(o, q, { key: k }); delete o.loose; } else o.loose = true; } }
  const linesAt = (ax, skip) => { const s = new Set(); for (const r of plan.rooms) if (!skip.has(r)) for (const p of r.poly) s.add(p[ax]); return [...s]; };
  function snap(v, ax, skip, tol = Math.min(0.9, 9 / view.k)) { let best = null; for (const c of linesAt(ax, skip)) if (Math.abs(c - v) < tol && (best === null || Math.abs(c - v) < Math.abs(best - v))) best = c; if (best !== null) { guides.push([ax, best]); return best; } return grid(v); }
  const overlap = (a, b) => { const p = bounds(a.poly), q = bounds(b.poly); if (Math.min(p[2], q[2]) - Math.max(p[0], q[0]) < 0.3 || Math.min(p[3], q[3]) - Math.max(p[1], q[1]) < 0.3) return 0; try { return PC.intersection([a.poly], [b.poly]).reduce((s, m) => s + Math.abs(area(m[0].slice(0, -1))), 0); } catch (e) { return 0; } };
  function issues() { const out = [], clash = new Set(); for (let i = 0; i < plan.rooms.length; i++) for (let j = i + 1; j < plan.rooms.length; j++) { const a = plan.rooms[i], b = plan.rooms[j]; if (a.level === b.level && overlap(a, b) > 2) { clash.add(a.id).add(b.id); out.push(`${a.name} and ${b.name} overlap. Move one of them, or the larger one is trimmed.`); } } const n = plan.openings.filter((o) => o.loose).length; if (n) out.push(`${n === 1 ? 'One door or window has' : `${n} doors or windows have`} no wall. Drag ${n === 1 ? 'it' : 'them'} onto a wall, or ${n === 1 ? 'it is' : 'they are'} left out.`); return { out, clash }; }
  let found = issues();

  /* ---------- changes ---------- */
  function translate(r, dx, dy) { for (const p of r.poly) { p[0] = r2(p[0] + dx); p[1] = r2(p[1] + dy); } }
  const passengers = (r) => ({ fix: plan.fixtures.filter((f) => f.level === r.level && inside(...f.at, r.poly)), ops: plan.openings.filter((o) => o.level === r.level && (o.rooms || []).includes(r.id) && ((o.rooms || []).includes('outside') || o.loose)) });
  function carry(r, dx, dy, w = passengers(r)) { translate(r, dx, dy); for (const o of [...w.fix, ...w.ops]) o.at = [r2(o.at[0] + dx), r2(o.at[1] + dy)]; }
  function resize(r, ax, want) {
    const b = bounds(r.poly), hi = b[2 + ax], i = r.poly.findIndex((_, k) => { const e = edge(r, k); return axisOf(e) === ax && same(e[0][ax], hi); }), lo = r.poly.findIndex((_, k) => { const e = edge(r, k); return axisOf(e) === ax && same(e[0][ax], b[ax]); });
    const d = want - (hi - b[ax]); if (Math.abs(d) < 0.01) return true; if (i >= 0 && moveWalls([{ g: wallOf(r, i), d }])) { settle(); return true; } if (lo >= 0 && moveWalls([{ g: wallOf(r, lo), d: -d }])) { settle(); return true; } return false;
  }
  function freeSpot(w, d, near) {
    const l = here(), all = l.length ? l : plan.rooms; if (!all.length) return [0, 0]; const c = near || (all.length ? [(bounds(all.flatMap((r) => r.poly))[0] + bounds(all.flatMap((r) => r.poly))[2]) / 2, (bounds(all.flatMap((r) => r.poly))[1] + bounds(all.flatMap((r) => r.poly))[3]) / 2] : [0, 0]); let best = null;
    for (const r of all) { const b = bounds(r.poly); for (const [x, y] of [[b[2], b[1]], [b[2], b[3] - d], [b[0] - w, b[1]], [b[0] - w, b[3] - d], [b[0], b[3]], [b[2] - w, b[3]], [b[0], b[1] - d], [b[2] - w, b[1] - d], [b[0], b[1]]]) { const t = { poly: [[x, y], [x + w, y], [x + w, y + d], [x, y + d]] }; if (l.some((q) => overlap(q, t) > 0.5)) continue; const shut = plan.openings.some((o) => o.level === level && /^(front|garage|slider)$/.test(o.kind) && (o.rooms || []).includes('outside') && o.at[0] > x - 1.5 && o.at[0] < x + w + 1.5 && o.at[1] > y - 1.5 && o.at[1] < y + d + 1.5), m = Math.hypot(x + w / 2 - c[0], y + d / 2 - c[1]) + (shut ? 500 : 0); if (!best || m < best.m) best = { m, at: [x, y] }; } }
    if (best) return best.at; const b = bounds(all.flatMap((r) => r.poly)); return [b[2], b[1]];
  }
  function reveal(r) { const b = bounds(r.poly), a = toPx(b[0], b[3]), c = toPx(b[2], b[1]); if (a[0] < 8 || a[1] < 8 || c[0] > W - 8 || c[1] > H - 8) fit(); }
  function addRoom(type, w = 12, d = 12) {
    const from = sel && sel.t === 'room' && now(), [x, y] = freeSpot(w, d, from ? centreOf(from.poly) : null), names = new Set(plan.rooms.map((r) => r.name)), base = type === 'other' ? 'New room' : ROOM_TYPES[type]; let name = base; for (let i = 2; names.has(name); i++) name = `${base} ${i}`;
    const r = { id: uniq(type === 'other' ? 'room' : type), name, type, level, poly: [[x, y], [x + w, y], [x + w, y + d], [x, y + d]], floor: { kitchen: 'wood', bath: 'tile', powder: 'tile', laundry: 'tile', mudroom: 'tile', garage: 'concrete', bedroom: 'carpet', primary: 'carpet', closet: 'carpet' }[type] || 'wood' };
    plan.rooms.push(r); sel = { t: 'room', id: r.id }; tab = 'room'; tool = 'select'; settle(); reveal(r); commit('', `${name} added, ${w} by ${d} feet. Drag it, or use the arrow keys.`);
  }
  function copyRoom(r) { const b = bounds(r.poly), [x, y] = freeSpot(b[2] - b[0], b[3] - b[1], centreOf(r.poly)), q = structuredClone(r); q.id = uniq(r.id.replace(/\d+$/, '')); q.name = `${r.name.replace(/ \d+$/, '')} ${plan.rooms.length + 1}`; translate(q, x - b[0], y - b[1]); plan.rooms.push(q); sel = { t: 'room', id: q.id }; settle(); reveal(q); commit('', `${q.name} added.`); }
  function split(r) {
    const b = bounds(r.poly), ax = b[2] - b[0] >= b[3] - b[1] ? 0 : 1, m = grid((b[ax] + b[ax + 2]) / 2), big = 1e3, half = (lo) => { const p = [[-big, -big], [big, -big], [big, big], [-big, big]].map((q) => q.slice()); for (const q of p) if (lo ? q[ax] > 0 : q[ax] < 0) q[ax] = m; return p; };
    const cut = (lo) => PC.intersection([r.poly], [half(lo)]).map((q) => tidyRing(q[0].slice(0, -1).map((v) => v.map(r2)))).sort((p, q) => area(q) - area(p)); const A = cut(true), B = cut(false); if (!A[0] || !B[0] || b[ax + 2] - b[ax] < 4.5) { say('This room is too small to split.'); hooks.toast('This room is too small to split.'); return; }
    r.poly = A[0]; const parts = [...A.slice(1), ...B]; for (const p of parts) plan.rooms.push({ ...r, id: uniq(r.id.replace(/\d+$/, '')), name: `${r.name.replace(/ \d+$/, '')} ${plan.rooms.length + 1}`, poly: p }); settle(); commit('', 'The room is split in two. Drag the wall between them to where it belongs.');
  }
  function remove() {
    const o = now(); if (!o) return; const name = sel.t === 'room' ? o.name : sel.t === 'open' ? OPENINGS[o.kind][0] : FIX[o.kind][0];
    if (sel.t === 'room') { const w = passengers(o); plan.rooms = plan.rooms.filter((r) => r !== o); plan.fixtures = plan.fixtures.filter((f) => !w.fix.includes(f)); plan.openings = plan.openings.filter((q) => !w.ops.includes(q)); settle(); plan.openings = plan.openings.filter((q) => !(q.loose && (q.rooms || []).includes(o.id))); } else if (sel.t === 'open') plan.openings = plan.openings.filter((q) => q !== o); else plan.fixtures = plan.fixtures.filter((q) => q !== o);
    sel = null; commit('', `${name} removed. Undo brings it back.`);
  }
  function addOpening(kind, at, far) {
    const d = OPENINGS[kind], o = seat(plan, { kind, level, at, w: kind === 'garage' && nearRoomWall(at) < 18 ? 9 : d[1], h: d[2], sill: d[3] }, far);
    if (!o) { const m = !here().length ? 'Add a room first.' : kind === 'window' || kind === 'front' || kind === 'garage' ? `${an(d[0].toLowerCase()).replace(/^a/, 'A')} needs a free stretch of outside wall. Tap closer to one.` : 'There is no free wall here. Tap closer to a wall.'; say(m); hooks.toast(m); return null; }
    if (o.kind !== kind) hooks.toast('That wall is inside the house, so a normal door was used.'); if (o.kind === 'front') for (const q of plan.openings) if (q.kind === 'front') q.kind = 'door';
    plan.openings.push(key(o)); sel = { t: 'open', id: o.key }; tab = 'room'; commit('', `${OPENINGS[o.kind][0]} added.`); return o;
  }
  function nearRoomWall(at) { let best = [1e9, 0]; for (const r of here()) for (let i = 0; i < r.poly.length; i++) { const e = edge(r, i), q = toSegment(...at, ...e); if (q.d < best[0]) best = [q.d, q.L]; } return best[1]; }
  function addFixture(kind, at) { const r = here().find((q) => inside(...at, q.poly)); if (!r) { hooks.toast('Tap inside a room.'); say('Tap inside a room.'); return; } const f = key({ kind, level, at: at.map(r2) }); plan.fixtures.push(f); sel = { t: 'fix', id: f.key }; tab = 'room'; commit('', `${FIX[kind][0]} added to ${r.name}.`); }
  function nudge(dx, dy) {
    if (tool === 'picture' && pics[level]) { pics[level].x += dx; pics[level].y += dy; commit('pic'); return true; } const o = now(); if (!o) return false; guides = [];
    if (sel.t === 'fix') { const p = [r2(o.at[0] + dx), r2(o.at[1] + dy)]; if (here().some((r) => inside(...p, r.poly))) o.at = p; commit('nudge' + sel.id); return true; }
    if (sel.t === 'open') { const u = o.u || [1, 0], t = Math.abs(u[0]) > Math.abs(u[1]) ? dx * Math.sign(u[0]) : dy * Math.sign(u[1]); if (t) { const q = place(o, { at: [o.at[0] + u[0] * t, o.at[1] + u[1] * t] }, 1); if (q && !plan.openings.some((k) => k !== o && k.level === o.level && Math.hypot(k.at[0] - q.at[0], k.at[1] - q.at[1]) < (k.w + q.w) / 2 && Math.abs(k.u[0] * u[1] - k.u[1] * u[0]) < 0.1)) { Object.assign(o, q); delete o.loose; } commit('nudge' + sel.id); } return true; }
    if (sel.wall !== undefined && o.poly[sel.wall]) { const g = wallOf(o, sel.wall), d = g.ax < 0 ? [dx, dy] : [dx, dy][g.ax]; if (g.ax < 0 || d) { if (moveWalls([{ g, d }])) { settle(); commit('nudgew' + sel.id); } else say('A room would become too small.'); } return true; }
    carry(o, dx, dy); settle(); commit('nudge' + sel.id); return true;
  }
  const pick = (s, t = 'room') => { sel = s; tab = t; paint(); draw(); const o = now(); if (o) say(`${s.t === 'room' ? o.name : (s.t === 'open' ? OPENINGS : FIX)[o.kind][0]} selected.`); };

  /* ---------- drawing ---------- */
  const toPx = (x, y) => [(x - view.x) * view.k + W / 2, H / 2 - (y - view.y) * view.k], toFt = (px, py) => [(px - W / 2) / view.k + view.x, (H / 2 - py) / view.k + view.y];
  function fit() {
    const l = here().length ? here() : plan.rooms, pts = l.flatMap((r) => r.poly), p = pics[level]; if (p && p.on && !l.length) pts.push([p.x, p.y], [p.x + p.w * p.s, p.y - p.h * p.s]); if (!pts.length) pts.push([0, 0], [40, 30]);
    const b = bounds(pts), top = 64, foot = roomy() ? 40 : 58, side = roomy() ? 54 : 26; view.k = clamp(Math.min((W - side * 2) / (b[2] - b[0] || 1), (H - top - foot) / (b[3] - b[1] || 1)), 1.5, 60); view.x = (b[0] + b[2]) / 2; view.y = (b[1] + b[3]) / 2 + (top - foot) / 2 / view.k; fitted = true;
  }
  function zoomBy(f, px = W / 2, py = H / 2) { const a = toFt(px, py); view.k = clamp(view.k * f, 1.5, 90); const b = toFt(px, py); view.x += a[0] - b[0]; view.y += a[1] - b[1]; fitted = false; draw(); }
  const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
  const text = (x, y, s, cls) => { const t = svg('text', { x: r2(x), y: r2(y), class: cls }); t.textContent = s; return t; };
  const ptsOf = (p) => p.map((v) => toPx(...v).map(r2).join(',')).join(' ');
  function render() {
    if (!W || !H) return; const k = view.k, out = [], wall = clamp(0.42 * k, 2, 14), pic = pics[level]; stage.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (pic && pic.on) { const [x, y] = toPx(pic.x, pic.y); out.push(svg('image', { href: pic.src, x, y, width: pic.w * pic.s * k, height: pic.h * pic.s * k, opacity: tool === 'measure' ? Math.max(0.8, pic.opacity) : pic.opacity, preserveAspectRatio: 'none' })); }
    const step = k > 14 ? 5 : k > 4 ? 10 : 20, a = toFt(0, H), b = toFt(W, 0), gridG = svg('g', { class: 'grid' }); for (let x = Math.ceil(a[0] / step) * step; x < b[0]; x += step) { const p = toPx(x, 0)[0]; gridG.append(svg('line', { x1: p, x2: p, y1: 0, y2: H })); } for (let y = Math.ceil(a[1] / step) * step; y < b[1]; y += step) { const p = toPx(0, y)[1]; gridG.append(svg('line', { y1: p, y2: p, x1: 0, x2: W })); } out.push(gridG);
    for (const r of plan.rooms) if (r.level !== level && (level === 2 || !here().length)) out.push(svg('polygon', { class: 'ghost', points: ptsOf(r.poly) }));
    const list = here(), sr = sel && sel.t === 'room' ? now() : null, over = pic && pic.on ? ' over' : '';
    for (const r of list) out.push(svg('polygon', { class: `room t-${r.type}${r === sr ? ' on' : ''}${found.clash.has(r.id) ? ' bad' : ''}${over}`, points: ptsOf(r.poly) }));
    for (const r of list) out.push(svg('polygon', { class: 'walls', points: ptsOf(r.poly), 'stroke-width': r2(wall) }));
    if (sr) out.push(svg('polygon', { class: 'walls on', points: ptsOf(sr.poly), 'stroke-width': r2(Math.max(3, wall * 0.8)) }));
    for (const o of plan.openings) if (o.level === level) out.push(openingShape(o, wall, k));
    for (const f of plan.fixtures) if (f.level === level) { const [n, w, d] = FIX[f.kind], [x, y] = toPx(...f.at), on = sel && sel.t === 'fix' && sel.id === f.key; out.push(svg('rect', { class: 'fix' + (on ? ' on' : ''), x: x - w * k / 2, y: y - d * k / 2, width: w * k, height: d * k, rx: Math.min(4, k * 0.3) })); if (w * k > n.length * 6.4 || on) out.push(text(x, y + 4, n, 'fixname')); }
    for (const r of list) { const [cx, cy] = toPx(...centreOf(r.poly)), e = bounds(r.poly), w = (e[2] - e[0]) * k, h = (e[3] - e[1]) * k, size = `${feet(e[2] - e[0])} x ${feet(e[3] - e[1])}`, max = Math.floor((w - 6) / 6.5); if (w < 26 || h < 18) continue; let words = [r.name]; if (r.name.length > max && r.name.includes(' ') && h > 44) { const s = r.name.split(' '), m = Math.ceil(s.length / 2); words = [s.slice(0, m).join(' '), s.slice(m).join(' ')]; } words = words.map((t) => (t.length > max ? (max > 3 ? t.slice(0, max - 1).trim() + '…' : '') : t)).filter(Boolean); const dims = r === sr ? false : w > size.length * 6.6 && h > words.length * 15 + 26; let y = cy - (words.length - 1) * 7.5 + (dims ? -3 : 4); { const tall = words.length * 15 + (dims ? 15 : 0); for (const f of plan.fixtures) if (f.level === level) { const [, fw, fd] = FIX[f.kind], [fx, fy] = toPx(...f.at); if (Math.abs(fx - cx) < fw * k / 2 + 40 && y - 13 < fy + fd * k / 2 && y - 13 + tall > fy - fd * k / 2) { const above = fy - fd * k / 2 - tall + 6; y = above - 12 > toPx(0, e[3])[1] ? above : fy + fd * k / 2 + 17; } } } for (const t of words) { out.push(text(cx, y, t, 'name')); y += 15; } if (dims) out.push(text(cx, y, size, 'dims')); }
    if (sr) {
      const e = bounds(sr.poly), [x0, y0] = toPx(e[0], e[3]), [x1, y1] = toPx(e[2], e[1]), tip = (x, y, s) => { const w = s.length * 7 + 14, g = svg('g', { class: 'tip' }, svg('rect', { x: x - w / 2, y: y - 11, width: w, height: 22, rx: 6 })); g.append(text(x, y + 4.5, s, '')); return g; };
      if (tool === 'select') sr.poly.forEach((p, i) => { const q = edge(sr, i), m = toPx((q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2), L = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) * k, up = Math.abs(q[1][0] - q[0][0]) > Math.abs(q[1][1] - q[0][1]); if (L > 34) out.push(svg('rect', { class: 'grip' + (sel.wall === i ? ' on' : ''), x: m[0] - (up ? 11 : 4), y: m[1] - (up ? 4 : 11), width: up ? 22 : 8, height: up ? 8 : 22, rx: 4 })); });
      if (tool === 'select') for (const p of sr.poly) { const q = toPx(...p); out.push(svg('rect', { class: 'corner', x: q[0] - 6, y: q[1] - 6, width: 12, height: 12, rx: 2 })); }
      out.push(tip(clamp((x0 + x1) / 2, 40, W - 40), clamp(y0 - 20, 14, H - 14), feet(e[2] - e[0])), tip(clamp(x1 + 34, 30, W - 30), clamp((y0 + y1) / 2, 14, H - 14), feet(e[3] - e[1])));
    }
    for (const [ax, v] of drag ? guides : []) { const p = toPx(v, v)[ax]; out.push(svg('line', ax ? { class: 'guide', x1: 0, x2: W, y1: p, y2: p } : { class: 'guide', y1: 0, y2: H, x1: p, x2: p })); }
    if (level === 1 && list.length) { const e = bounds(list.flatMap((r) => r.poly)), m = [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2], f = { s: [m[0], e[1]], n: [m[0], e[3]], e: [e[2], m[1]], w: [e[0], m[1]] }[plan.front], [x, y] = toPx(...f), o = { s: [0, 24], n: [0, sr ? -38 : -14], e: [18, 0], w: [-18, 0] }[plan.front], t = text(x + o[0], y + o[1], 'Front', 'front'); if (o[0]) t.setAttribute('transform', `rotate(${o[0] > 0 ? 90 : -90} ${x + o[0]} ${y + o[1]})`); out.push(t); }
    { const turn = { n: 0, e: 90, s: 180, w: 270 }[plan.front] - plan.facing, g = svg('g', { class: 'north', transform: `translate(${W - 28} 30)` }, [svg('circle', { r: 17 }), svg('path', { d: 'M0 -13 L5 3 L0 0 L-5 3 Z', transform: `rotate(${turn})` })]), A = turn * Math.PI / 180; g.append(text(-Math.sin(A) * 9, Math.cos(A) * 9 + 4, 'N', '')); out.push(g); }
    if (line && line.a) { const p = toPx(...line.a), q = toPx(...(line.b || line.a)); out.push(svg('line', { class: 'ruler', x1: p[0], y1: p[1], x2: q[0], y2: q[1] }), svg('circle', { class: 'ruler', cx: p[0], cy: p[1], r: 6 }), svg('circle', { class: 'ruler', cx: q[0], cy: q[1], r: 6 })); }
    stage.replaceChildren(...out); stage.dataset.tool = tool === 'select' ? '' : tool;
    empty.hidden = !!list.length; if (!list.length) { const pk = pic && pic.on; empty.classList.toggle('over', !!pk); empty.replaceChildren(el('p', { text: level === 2 ? 'Nothing upstairs yet. The ground floor shows as a faint outline.' : pk ? 'Your picture is on the sheet. Set its size first, then add rooms over it.' : 'An empty sheet. Add the first room and drag its walls into shape.' }), el('div', { cls: 'row wrap' }, [pk && !pic.sized ? btn('Set the size', 'go', () => setTool('measure')) : null, btn('Add a room', pk && !pic.sized ? 'pill' : 'go', () => addRoom(level === 2 ? 'bedroom' : 'living')), level === 2 ? btn('Copy the ground floor outline', 'pill', copyDown) : null])); empty.hidden = tool !== 'select'; }
  }
  function openingShape(o, wall, k) {
    const u = o.u || [1, 0], h = o.w / 2, on = sel && sel.t === 'open' && sel.id === o.key, P = (s, n = 0) => toPx(o.at[0] + u[0] * s - u[1] * n, o.at[1] + u[1] * s + u[0] * n), L = (p, q, cls, w) => svg('line', { class: cls, x1: p[0], y1: p[1], x2: q[0], y2: q[1], 'stroke-width': w }), g = svg('g', { class: `op ${o.kind}${on ? ' on' : ''}${o.loose ? ' bad' : ''}` }), t = wall / k;
    if (on) g.append(L(P(-h), P(h), 'glow', wall + 12)); g.append(L(P(-h), P(h), 'gap', wall + 1));
    if (o.kind === 'window') g.append(L(P(-h, t / 2), P(h, t / 2), 'pane', 1.4), L(P(-h, -t / 2), P(h, -t / 2), 'pane', 1.4), L(P(-h), P(h), 'pane', 1.4));
    else if (o.kind === 'slider') g.append(L(P(-h, t / 4), P(0.3, t / 4), 'leaf', 2.2), L(P(-0.3, -t / 4), P(h, -t / 4), 'leaf', 2.2)); else if (o.kind === 'garage') g.append(svg('line', { class: 'leaf dash', x1: P(-h)[0], y1: P(-h)[1], x2: P(h)[0], y2: P(h)[1], 'stroke-width': 2.4 }));
    else if (o.kind === 'opening') g.append(L(P(-h, t / 2), P(-h, -t / 2), 'leaf', 2), L(P(h, t / 2), P(h, -t / 2), 'leaf', 2));
    else { const into = o.rooms && o.rooms[0] === 'outside' ? -1 : 1, a = P(-h, into * o.w), b = P(h), r = o.w * k; g.append(L(P(-h), a, 'leaf', o.kind === 'front' ? 3.4 : 2), svg('path', { class: 'swing', d: `M${a.map(r2).join(' ')} A${r2(r)} ${r2(r)} 0 0 ${into > 0 ? 1 : 0} ${b.map(r2).join(' ')}` })); }
    return g;
  }
  function copyDown() { const g = plan.rooms.filter((r) => r.level === 1 && r.type !== 'garage'); for (const r of g) plan.rooms.push({ ...structuredClone(r), id: uniq(r.type === 'stairs' ? 'stairs' : 'room'), type: r.type === 'stairs' ? 'stairs' : 'bedroom', name: r.type === 'stairs' ? 'Stairs up here' : `Upstairs room ${plan.rooms.length + 1 - g.length}`, floor: r.type === 'stairs' ? 'wood' : 'carpet', level: 2 }); settle(); fit(); commit('', 'The ground floor rooms were copied upstairs. Remove or change what differs.'); }

  /* ---------- pointer ---------- */
  const fingers = new Map(); let pinch = null; const at = (e) => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function hit(px, py, touch) {
    const p = toFt(px, py), pad = (touch ? 22 : 11) / view.k, sr = sel && sel.t === 'room' ? now() : null;
    if (sr) { const e = bounds(sr.poly), small = Math.min(e[2] - e[0], e[3] - e[1]) * view.k < 90, q = pad * (small ? 0.7 : 1); let best = null; sr.poly.forEach((v, i) => { const d = Math.hypot(v[0] - p[0], v[1] - p[1]); if (d < q && (!best || d < best.d)) best = { d, t: 'corner', i }; }); if (best) return best; }
    let near = null; for (const o of plan.openings) if (o.level === level) { const u = o.u || [1, 0], s = Math.abs((p[0] - o.at[0]) * u[0] + (p[1] - o.at[1]) * u[1]) - o.w / 2, n = Math.abs((p[0] - o.at[0]) * u[1] - (p[1] - o.at[1]) * u[0]), d = Math.hypot(Math.max(0, s), n), own = sel && sel.t === 'open' && sel.id === o.key; if (d < pad * (own ? 1.2 : 0.75) && (!near || d < near.d)) near = { d, t: 'open', o }; } if (near) return near;
    for (const f of plan.fixtures) if (f.level === level) { const [, w, d] = FIX[f.kind]; if (Math.abs(f.at[0] - p[0]) < Math.max(w / 2, pad * 0.8) && Math.abs(f.at[1] - p[1]) < Math.max(d / 2, pad * 0.8)) return { t: 'fix', o: f }; }
    if (sr) { let best = null; sr.poly.forEach((_, i) => { const q = toSegment(...p, ...edge(sr, i)); if (q.d < pad * 0.8 && (!best || q.d < best.d)) best = { d: q.d, t: 'wall', i }; }); if (best) return best; if (inside(...p, sr.poly)) return { t: 'room', o: sr }; }
    const r = here().filter((q) => inside(...p, q.poly)).sort((a, b) => area(a.poly) - area(b.poly))[0]; return r ? { t: 'room', o: r } : { t: 'none' };
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 1) return; const q = at(e); fingers.set(e.pointerId, q); try { stage.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } stage.focus({ preventScroll: true });
    if (fingers.size === 2) { if (drag && drag.moved && drag.back) { const s = sel; restore(drag.back); sel = s; } drag = null; line = line && !line.done ? null : line; const [a, b] = [...fingers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; draw(); return; } if (fingers.size > 2) return;
    const touch = e.pointerType !== 'mouse', p = toFt(...q), h = tool === 'measure' ? { t: 'measure' } : tool === 'picture' ? { t: pics[level] ? 'picture' : 'none' } : e.button === 1 ? { t: 'none' } : hit(...q, touch);
    drag = { h, q, p, last: q, moved: false, touch, back: last, tap: tool !== 'select' && tool !== 'measure' && tool !== 'picture' }; if (h.t === 'measure') { line = { a: p }; draw(); } if (h.t === 'picture') drag.from = { ...pics[level] };
    if (h.t === 'room' && sel && sel.t === 'room' && sel.id === h.o.id && !drag.tap) { drag.take = passengers(h.o); drag.box = bounds(h.o.poly); drag.done = [0, 0]; } if (h.t === 'wall') { drag.g = wallOf(now(), h.i); drag.sum = 0; }
    if (h.t === 'corner') { const r = now(), n = r.poly.length, i = h.i; drag.gs = [wallOf(r, (i + n - 1) % n), wallOf(r, i)]; drag.v = r.poly[i].slice(); }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return; const q = at(e); fingers.set(e.pointerId, q);
    if (pinch) { if (fingers.size < 2) return; const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; zoomBy(d / pinch.d, ...m); view.x -= (m[0] - pinch.m[0]) / view.k; view.y += (m[1] - pinch.m[1]) / view.k; pinch = { d, m }; fitted = false; draw(); return; }
    if (!drag) return; if (!drag.moved && Math.hypot(q[0] - drag.q[0], q[1] - drag.q[1]) < (drag.touch ? 8 : 4)) return; drag.moved = true; const { h } = drag, p = toFt(...q), dx = p[0] - drag.p[0], dy = p[1] - drag.p[1]; guides = [];
    if (h.t === 'measure') { line.b = p; const s = toPx(...line.a); if (Math.abs(s[1] - q[1]) < 7) line.b[1] = line.a[1]; else if (Math.abs(s[0] - q[0]) < 7) line.b[0] = line.a[0]; draw(); return; }
    if (h.t === 'picture') { pics[level].x = drag.from.x + dx; pics[level].y = drag.from.y + dy; draw(); return; }
    if (h.t === 'open' && !(drag.tap && drag.touch)) { const o = h.o; if (!sel || sel.id !== o.key) { sel = { t: 'open', id: o.key }; paint(); } const s = place(o, { at: p, w: o.full || (o.full = o.w) }, Math.max(3, 40 / view.k)); if (s) { const others = plan.openings.some((k) => k !== o && k.level === o.level && Math.hypot(k.at[0] - s.at[0], k.at[1] - s.at[1]) < (k.w + s.w) / 2 && Math.abs(k.u[0] * s.u[1] - k.u[1] * s.u[0]) < 0.1); if (!others) { Object.assign(o, s); delete o.loose; } } draw(); return; }
    if (h.t === 'fix' && !drag.tap) { sel = { t: 'fix', id: h.o.key }; if (here().some((r) => inside(...p, r.poly))) h.o.at = p.map((v) => r2(grid(v, 0.25))); draw(); return; }
    if (h.t === 'wall') { const g = drag.g; let d; if (g.ax < 0) d = [grid(dx) - (drag.sx || 0), grid(dy) - (drag.sy || 0)]; else { const skip = new Set(g.edges.map((k) => k.r)), want = snap(drag.g0 === undefined ? (drag.g0 = g.at) + [dx, dy][g.ax] : drag.g0 + [dx, dy][g.ax], g.ax, skip); d = want - g.at; } if (g.ax < 0 ? d[0] || d[1] : Math.abs(d) > 0.01) { if (moveWalls([{ g, d }])) { if (g.ax < 0) { drag.sx = grid(dx); drag.sy = grid(dy); } else g.at = r2(g.at + d); } } draw(); return; }
    if (h.t === 'corner') { const r = now(), [g1, g2] = drag.gs, skip = new Set([...g1.edges, ...g2.edges].map((k) => k.r)), want = [snap(drag.v[0] + dx, 0, skip), snap(drag.v[1] + dy, 1, skip)], moves = []; if (g1.ax >= 0 && g2.ax >= 0 && g1.ax !== g2.ax) { for (const g of [g1, g2]) { const d = want[g.ax] - g.at; if (Math.abs(d) > 0.01) moves.push({ g, d }); } for (const m of moves) if (moveWalls([m])) m.g.at = r2(m.g.at + m.d); } else { const old = r.poly[h.i], was = r.poly.map((v) => v.slice()), k = plan.rooms.filter((o) => o.level === r.level).flatMap((o) => o.poly.map((v, j) => [o, j, v])).filter(([, , v]) => same(v[0], old[0]) && same(v[1], old[1])); r.poly[h.i] = want; if (!sound(r.poly, was)) r.poly = was; else if (together) for (const [o, j] of k) if (o !== r) o.poly[j] = want.slice(); } draw(); return; }
    if (h.t === 'room' && drag.take) { const b = drag.box, w = [0, 0], skip = new Set([h.o]); for (const ax of [0, 1]) { const d = [dx, dy][ax], n = guides.length, lo = snap(b[ax] + d, ax, skip), g1 = guides.length > n, hi = snap(b[ax + 2] + d, ax, skip), g2 = guides.length > n + (g1 ? 1 : 0); w[ax] = g1 || !g2 ? lo - b[ax] : hi - b[ax + 2]; if (g1 && g2 && Math.abs(lo - b[ax] - (hi - b[ax + 2])) > 0.01) guides.pop(); } carry(h.o, r2(w[0] - drag.done[0]), r2(w[1] - drag.done[1]), drag.take); drag.done = w; draw(); return; }
    view.x -= (q[0] - drag.last[0]) / view.k; view.y += (q[1] - drag.last[1]) / view.k; drag.last = q; drag.pan = true; fitted = false; draw();
  });
  const up = (e) => {
    if (!fingers.has(e.pointerId)) return; const q = at(e); fingers.delete(e.pointerId); if (pinch) { if (!fingers.size) pinch = null; return; } const d = drag; drag = null; guides = []; if (!d) return;
    if (e.type === 'pointercancel') { if (d.moved && d.back) restore(d.back); line = null; draw(); return; } const { h } = d;
    if (h.t === 'measure') { if (!line || !line.b || Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1]) * view.k < 24) { line = null; say('Drag a longer line.'); } else { line.done = true; } paint(); draw(); const f = hint.querySelector('input'); if (line && f) f.focus(); return; }
    if (d.moved) { for (const o of plan.openings) delete o.full; if (['wall', 'corner', 'room'].includes(h.t) && !d.pan) { if (h.t !== 'room') for (const r of plan.rooms) { const t = tidyRing(r.poly); if (t.length > 2 && t.length < r.poly.length) r.poly = t; } settle(h.t === 'room' ? 1.5 : 1.2); } const r = sel && sel.t === 'room' && now(); if (!d.pan) commit(h.t === 'picture' ? 'pic' : '', r ? `${r.name}, ${feet(bounds(r.poly)[2] - bounds(r.poly)[0])} by ${feet(bounds(r.poly)[3] - bounds(r.poly)[1])}.` : ''); return; }
    const p = toFt(...q); if (d.tap && !(h.t === 'open' && h.o.kind === tool)) { if (tool.startsWith('fix:')) addFixture(tool.slice(4), p); else addOpening(tool, p, Math.max(2.5, (d.touch ? 34 : 22) / view.k)); return; }
    if (h.t === 'room') pick({ t: 'room', id: h.o.id }); else if (h.t === 'open' || h.t === 'fix') pick({ t: h.t, id: h.o.key }); else if (h.t === 'wall') pick({ t: 'room', id: sel.id, wall: h.i }); else if (h.t === 'none' && tool === 'select') { sel = null; paint(); draw(); }
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const f = Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -120, 120) * (e.ctrlKey ? 0.01 : 0.0022)); zoomBy(f, ...at(e)); }, { passive: false });

  /* ---------- keys: true when used ---------- */
  function onKey(e) {
    const field = e.target.closest && e.target.closest('input, select, textarea'), mod = e.metaKey || e.ctrlKey;
    if (mod && !field && /^[zy]$/i.test(e.key)) { if (e.shiftKey || /y/i.test(e.key)) redo(); else undo(); e.preventDefault(); return true; }
    if (e.key === 'Escape') { if (tool !== 'select') { setTool('select'); fixSel.value = ''; stage.focus(); return true; } if (sel && !field) { sel = null; paint(); draw(); return true; } return false; }
    if (field || mod || e.altKey) return false; const onPlan = document.activeElement === stage;
    if (onPlan) {
      const s = e.shiftKey ? 2 : 0.5, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key]; if (m) { e.preventDefault(); if (!nudge(...m)) { view.x += m[0] * 40 / view.k * (s === 2 ? 1 : 2); view.y += m[1] * 40 / view.k * (s === 2 ? 1 : 2); fitted = false; draw(); } return true; }
      if (e.key === 'Enter' || e.key === ' ') { const l = here(); if (l.length) { e.preventDefault(); const i = sel && sel.t === 'room' ? l.findIndex((r) => r.id === sel.id) : -1; pick({ t: 'room', id: l[(i + 1) % l.length].id }); } return true; }
      if (e.key === '+' || e.key === '=') { zoomBy(1.3); return true; } if (e.key === '-') { zoomBy(1 / 1.3); return true; } if (e.key === '0') { fit(); draw(); return true; }
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && now() && !e.target.closest('.hm-foot, .hm-tabs')) { e.preventDefault(); remove(); stage.focus(); return true; } return false;
  }

  /* ---------- fields ---------- */
  let shown = '', upd = []; const F = (label, node, note) => { const id = `hm-f${++keyN}`; node.id = id; const n = note ? el('small', { text: note, id: id + 'n' }) : null; if (n) node.setAttribute('aria-describedby', id + 'n'); return el('div', { cls: 'hm-field' }, [el('label', { text: label, for: id }), node, n]); };
  const field = (label, get, set, extra = {}) => { const i = el('input', { type: 'text', autocomplete: 'off', value: get(), 'data-k': label, ...extra }); i.addEventListener('change', () => { const bad = set(i.value); wrong(i, bad); if (bad) say(bad); }); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(), i.focus(); }); upd.push(() => { i.value = get(); wrong(i, ''); }); return F(label, i); };
  function wrong(i, t) { const box = i.closest('.hm-field'), old = box && box.querySelector('.bad'); if (old) old.remove(); i.removeAttribute('aria-invalid'); if (t && box) { i.setAttribute('aria-invalid', 'true'); box.append(el('small', { cls: 'bad', text: t })); } }
  const size = (label, get, set, lo, hi) => field(label, () => feet(get()), (v) => { const f = parseFeet(v); if (!(f >= lo && f <= hi)) return `Type a length from ${lo} to ${hi} feet, for example 12 or 12' 6".`; return set(f); }, { inputMode: 'text' });
  const choice = (label, opts, get, set, note) => { const s = el('select', { 'data-k': label }, opts.map(([v, t]) => el('option', { value: String(v), text: t }))); s.value = String(get()); s.addEventListener('change', () => set(s.value)); upd.push(() => { s.value = String(get()); }); return F(label, s, note); };
  const tick = (label, get, set) => { const i = el('input', { type: 'checkbox', checked: get(), 'data-k': label }); i.addEventListener('change', () => set(i.checked)); upd.push(() => { i.checked = get(); }); return el('label', { cls: 'hm-check' }, [i, el('span', { text: label })]); };
  const pair = (...k) => el('div', { cls: 'hm-pair' }, k), acts = (...k) => el('div', { cls: 'hm-acts' }, k), group = (title, ...k) => el('section', { cls: 'hm-group' }, [el('h3', { text: title }), ...k]);
  const pads = () => el('div', { cls: 'hm-pad', role: 'group', 'aria-label': 'Move by half a foot' }, [['left', -0.5, 0], ['right', 0.5, 0], ['up', 0, 0.5], ['down', 0, -0.5]].map(([d, x, y]) => { const b = ib('down', `Move ${d}`, () => nudge(x, y), `hm-ib to-${d}`); b.dataset.k = 'mv' + d; return b; }));
  const opts = (o) => Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]);

  const PANES = {
    room() {
      const o = now(); if (sel && !o) sel = null;
      if (!sel) {
        const type = el('select', { 'aria-label': 'Kind of room', 'data-k': 'newtype' }, opts(ROOM_TYPES).map(([v, t]) => el('option', { value: v, text: t }))), l = here();
        return [group(level === 2 ? 'Upstairs' : 'Ground floor', l.length ? el('p', { cls: 'fine', text: `${coarse ? 'Tap' : 'Click'} a room to change it. Drag the paper to move around.` }) : null, el('ul', { cls: 'hm-list' }, l.map((r) => { const b = bounds(r.poly), q = el('button', { type: 'button', 'data-k': 'r' + r.id, onclick: () => { pick({ t: 'room', id: r.id }); focusPanel(); } }, [el('b', { text: r.name }), el('span', { text: `${feet(b[2] - b[0])} x ${feet(b[3] - b[1])}` })]); return el('li', {}, q); }))), group('Add a room', el('div', { cls: 'row' }, [type, btn('Add', 'pill', () => { addRoom(type.value); focusPanel(); }, { 'data-k': 'add' })]))];
      }
      const all = btn('All rooms', 'hm-back', () => { sel = null; paint(); draw(); focusPanel(); }, { 'data-k': 'all' });
      if (sel.t === 'open') { const re = (ch) => { const q = place(o, ch, 1.5); if (!q) return 'It does not fit on this wall.'; if (ch.w && q.w < ch.w - 0.05) { Object.assign(o, q); commit(); return `This wall has room for ${feet(q.w)}.`; } Object.assign(o, q); delete o.loose; commit('', 'Changed.'); return ''; };
        return [all, group(OPENINGS[o.kind][0], choice('Kind', opts(OPENINGS), () => o.kind, (k) => { const d = OPENINGS[k], bad = re({ kind: k, w: d[1], h: d[2], sill: d[3] }); if (bad) hooks.toast(bad); else if (o.kind !== k) hooks.toast('This wall is inside the house, so it became a normal door.'); paint(); }), pair(size('Width', () => o.w, (w) => re({ w }), 1.5, 24), size('Height', () => o.h, (h) => re({ h }), 1, 12)), o.kind === 'window' ? size('Height above the floor', () => o.sill, (sill) => re({ sill }), 0, 9) : null, el('p', { cls: 'fine', text: 'Drag it along its wall, or use these buttons.' }), pads(), acts(btn('Remove', 'pill danger', () => { remove(); focusPanel(); })))]; }
      if (sel.t === 'fix') return [all, group(FIX[o.kind][0], choice('Kind', FIXTURES.map((k) => [k, FIX[k][0]]), () => o.kind, (k) => { o.kind = k; commit('', 'Changed.'); }), el('p', { cls: 'fine', text: 'It is set against the nearest wall when the house is built.' }), pads(), acts(btn('Remove', 'pill danger', () => { remove(); focusPanel(); })))];
      const b = () => bounds(o.poly), wallName = (i) => { const e = edge(o, i), ax = axisOf(e), L = feet(Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1])), out = area(o.poly) > 0 ? 1 : -1; return `${ax < 0 ? 'Angled' : ax ? ((e[1][0] - e[0][0]) * out > 0 ? 'Bottom' : 'Top') : (e[1][1] - e[0][1]) * out > 0 ? 'Right' : 'Left'} wall, ${L}`; }, tooSmall = 'That does not fit: a room next to it would become too small.';
      const kind = el('select', { 'aria-label': 'What to add', 'data-k': 'opk' }, opts(OPENINGS).map(([v, t]) => el('option', { value: v, text: t }))), wallS = el('select', { 'aria-label': 'On which wall', 'data-k': 'opw' }, o.poly.map((_, i) => el('option', { value: String(i), text: wallName(i) })));
      const mine = plan.openings.filter((q) => q.level === o.level && (q.rooms || []).includes(o.id)), fix = plan.fixtures.filter((f) => f.level === o.level && inside(...f.at, o.poly)), other = (q) => { const id = q.rooms.find((k) => k !== o.id); return id === 'outside' ? 'to outside' : `to ${room(id) ? room(id).name : 'outside'}`; };
      return [all, group(o.name, field('Name', () => o.name, (v) => { v = v.trim().slice(0, 30); if (!v) return 'Give the room a name.'; o.name = v; commit('', 'Renamed.'); return ''; }, { maxLength: 30 }),
        pair(choice('Kind of room', opts(ROOM_TYPES), () => o.type, (v) => { const plain = Object.values(ROOM_TYPES).some((n) => o.name.replace(/ \d+$/, '') === n) || /^(New room|Room|Unnamed space)/.test(o.name); if (plain) { const names = new Set(plan.rooms.filter((r) => r !== o).map((r) => r.name)); let n = ROOM_TYPES[v]; for (let i = 2; names.has(n); i++) n = `${ROOM_TYPES[v]} ${i}`; o.name = n; } o.type = v; commit('', 'Changed.'); }), choice('Floor', Object.keys(FLOORS).map((k) => [k, FLOOR_NAMES[k] || k]), () => o.floor, (v) => { o.floor = v; commit('', 'Changed.'); })),
        pair(size('Width', () => b()[2] - b()[0], (v) => { if (!resize(o, 0, v)) return tooSmall; commit('', 'Changed.'); return ''; }, 2, 200), size('Depth', () => b()[3] - b()[1], (v) => { if (!resize(o, 1, v)) return tooSmall; commit('', 'Changed.'); return ''; }, 2, 200)),
        o.type === 'kitchen' || o.type === 'bath' || o.type === 'powder' || o.type === 'laundry' ? el('p', { cls: 'fine', text: fix.length ? 'Only the fixtures you placed here are used, set against the nearest walls.' : 'This room lays itself out. Place a fixture only when you want it in a certain spot.' }) : null,
        acts(btn('Duplicate', 'pill', () => copyRoom(o), { 'data-k': 'dup' }), btn('Split in two', 'pill', () => split(o), { 'data-k': 'split' }), btn('Remove', 'pill danger', () => { remove(); focusPanel(); }, { 'data-k': 'del' }))),
      group('Move', choice('What moves', [['', 'The whole room'], ...o.poly.map((_, i) => [i, wallName(i)])], () => (sel.wall === undefined ? '' : sel.wall), (v) => { sel = { t: 'room', id: o.id, ...(v === '' ? {} : { wall: +v }) }; paint(); draw(); }), pads(), tick('Shared walls move together', () => together, (v) => { together = v; })),
      group('Doors and windows', mine.length || fix.length ? el('ul', { cls: 'hm-list' }, [...mine.map((q) => el('li', {}, el('button', { type: 'button', 'data-k': 'o' + q.key, onclick: () => { pick({ t: 'open', id: q.key }); focusPanel(); } }, [el('b', { text: OPENINGS[q.kind][0] }), el('span', { text: `${feet(q.w)}, ${other(q)}` })]))), ...fix.map((q) => el('li', {}, el('button', { type: 'button', 'data-k': 'f' + q.key, onclick: () => { pick({ t: 'fix', id: q.key }); focusPanel(); } }, [el('b', { text: FIX[q.kind][0] }), el('span', { text: 'in this room' })])))]) : el('p', { cls: 'fine', text: 'None yet.' }), pair(kind, wallS), acts(btn('Add to this wall', 'pill', () => { const e = edge(o, +wallS.value), n = plan.openings.length, back = sel; if (addOpening(kind.value, [(e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2], 0.6) && plan.openings.length > n) { sel = back; paint(); draw(); } }, { 'data-k': 'addop' })))];
    },
    house() {
      const L = () => plan.look || (plan.look = {}), set = (k) => (v) => { L()[k] = v; commit('look' + k); };
      return [group('The house', field('Name', () => plan.name, (v) => { v = v.trim().slice(0, 40); if (!v) return 'Give the house a name.'; plan.name = v; commit('', 'Renamed.'); return ''; }, { maxLength: 40 }), choice('This house is', [['today', 'Standing today'], ['future', 'Still being planned']], () => plan.stage || 'today', (v) => { if (v === 'future') plan.stage = v; else delete plan.stage; commit('', 'Changed.'); }), size('Ceiling height', () => plan.ceiling, (v) => { plan.ceiling = r2(v); settle(); commit('', 'Changed.'); return ''; }, 7, 14),
        choice('Front of the house', SIDES, () => plan.front, (v) => { plan.front = v; commit('', 'Changed.'); }, 'The side with the front door and the street.'), choice('The front faces', WINDS, () => Math.round(plan.facing / 45) % 8 * 45, (v) => { plan.facing = +v; commit('', 'Changed.'); }, 'This decides where the sun comes in.')),
      group('Roof', pair(choice('Shape', [['gable', 'Gable'], ['hip', 'Hip'], ['flat', 'Flat']], () => plan.roof.type, (v) => { plan.roof = { ...plan.roof, type: v }; commit('', 'Changed.'); }), plan.roof.type === 'flat' ? null : choice('Slope', [[3, 'Low'], [5, 'Normal'], [8, 'Steep'], [12, 'Very steep']], () => [3, 5, 8, 12].reduce((a, c) => (Math.abs(c - plan.roof.pitch) < Math.abs(a - plan.roof.pitch) ? c : a)), (v) => { plan.roof = { ...plan.roof, pitch: +v }; commit('', 'Changed.'); })), choice('Material', ROOFS, () => L().roof || 'weathered_wood_shingle', set('roof'))),
      group('Outside and colors', choice('Outside walls', OUTSIDE, () => L().outside || 'siding', set('outside')), el('ul', { cls: 'hm-colours' }, COLOURS.filter(([k]) => k !== 'siding' || !L().outside || L().outside === 'siding').map(([k, t, d]) => { const i = el('input', { type: 'color', value: L()[k] || d, 'data-k': 'c' + k }); i.addEventListener('change', () => set(k)(i.value)); upd.push(() => { i.value = L()[k] || d; }); return el('li', {}, el('label', {}, [i, el('span', { text: t })])); })), el('p', { cls: 'fine', text: 'You can change every color and surface later, on the house itself.' }))];
    },
    picture() {
      const p = pics[level], file = el('input', { type: 'file', 'aria-label': 'Add a picture of the plan' }); file.addEventListener('change', async () => { if (!file.files.length || busy) return; busy = true; trouble = ''; paint(); try { const got = await hooks.pictures([...file.files]); if (got.length) { images.push(...got); use(got[0]); } else trouble = 'No picture could be made from that file. Try a JPEG, PNG or PDF.'; } catch (e) { trouble = 'That file could not be opened. Try a JPEG, PNG or PDF.'; } busy = false; paint(); draw(); });
      const pickP = el('label', { cls: 'pill hm-file' }, [el('span', { text: busy ? 'Opening the file' : p ? 'Use another picture' : 'Add a picture' }), file]);
      const strip = images.length > (p ? 1 : 0) ? el('div', { cls: 'hm-strip', role: 'group', 'aria-label': 'Pictures you added' }, images.map((q, i) => { const b = el('button', { type: 'button', 'aria-pressed': String(!!p && p.src === q.src), 'aria-label': `Use ${q.name || `picture ${i + 1}`}`, onclick: () => use(q) }); const m = el('img', { alt: '', src: q.src }); b.append(m); return b; })) : null;
      if (!p) return [group('Picture under the plan', el('p', { text: 'Lay your floor plan under the drawing and trace it.' }), strip, acts(pickP), trouble ? el('p', { cls: 'bad', text: trouble }) : null)];
      const o = el('input', { type: 'range', min: 5, max: 100, value: Math.round(p.opacity * 100), 'data-k': 'op' }); o.addEventListener('input', () => { p.opacity = o.value / 100; draw(); }); o.addEventListener('change', () => commit('op')); upd.push(() => { o.value = Math.round(pics[level].opacity * 100); });
      return [group('Picture under the plan', tick('Show the picture', () => pics[level].on, (v) => { pics[level].on = v; commit('', v ? 'Shown.' : 'Hidden.'); }), F('How strong it shows', o), el('p', { cls: 'fine', text: p.sized ? 'If the rooms and the picture do not match, set the size or move the picture.' : 'The size of the picture is not known yet. Set it before you trace.' }),
        acts(btn('Set the size', p.sized ? 'pill' : 'pill strong', () => { p.on = true; setTool('measure'); }), btn('Move the picture', 'pill', () => { p.on = true; setTool('picture'); }), btn('Turn it', 'pill', () => turn(p))), strip, acts(pickP, btn('Take it away', 'pill danger', () => { delete pics[level]; tool = 'select'; commit('', 'The picture was taken away.'); })), trouble ? el('p', { cls: 'bad', text: trouble }) : null)];
    },
    notes() {
      const ul = (l) => el('ul', { cls: 'hm-notes' }, l.map((t) => el('li', { text: t }))); const out = [];
      if (found.out.length) out.push(group('To put right', ul(found.out))); if (asked.length) out.push(group('What the AI assumed', el('p', { cls: 'fine', text: plan.stage === 'future' ? 'Check these against your plans.' : 'Check these against your real house.' }), ul(asked))); if (told.length) out.push(group('What this page changed', ul(told)));
      if (!out.length) out.push(group('Notes', el('p', { text: 'Nothing to check. Rooms that overlap or doors without a wall would be listed here.' }))); return out;
    },
  };
  function use(q) { const g = here(); pics[level] = layPicture(q, { box: q.box, rooms: q.box ? g : null }); if (!g.length) fit(); else if (!q.box) { const b = bounds(g.flatMap((r) => r.poly)), p = pics[level]; if (!q.feetPerPixel) p.s = (b[2] - b[0]) / p.w; p.x = (b[0] + b[2]) / 2 - p.w * p.s / 2; p.y = (b[1] + b[3]) / 2 + p.h * p.s / 2; } commit('', 'The picture lies under the plan.'); }
  async function turn(p) { const i = new Image(); i.src = p.src; try { await i.decode(); } catch (e) { return; } const c = document.createElement('canvas'); c.width = p.h; c.height = p.w; const g = c.getContext('2d'); g.translate(p.h, 0); g.rotate(Math.PI / 2); g.drawImage(i, 0, 0); const cx = p.x + p.w * p.s / 2, cy = p.y - p.h * p.s / 2; Object.assign(p, { src: c.toDataURL('image/jpeg', 0.8), w: p.h, h: p.w }); p.x = cx - p.w * p.s / 2; p.y = cy + p.h * p.s / 2; commit('', 'The picture was turned a quarter.'); }
  function applySize(f, rooms) {
    const p = pics[level], L = Math.hypot(line.b[0] - line.a[0], line.b[1] - line.a[1]), k = f / L, [ax, ay] = line.a; for (const q of rooms ? Object.values(pics) : [p]) if (q) { q.x = ax + (q.x - ax) * k; q.y = ay + (q.y - ay) * k; q.s *= k; } p.sized = true;
    if (rooms) { const m = (v) => [r2(ax + (v[0] - ax) * k), r2(ay + (v[1] - ay) * k)]; for (const r of plan.rooms) r.poly = r.poly.map(m); for (const o of plan.openings) { o.at = m(o.at); if (o.kind !== 'door' && o.kind !== 'front') o.w = r2(o.w * k); } for (const o of plan.fixtures) o.at = m(o.at); settle(1.5); }
    line = null; tool = 'select'; fit(); commit('', `The size is set: that line is ${feet(f)}.`);
  }
  const focusPanel = () => { rebuild(true); const b = panel.querySelector('button, input, select'); if (b) b.focus({ preventScroll: true }); };

  /* ---------- keeping the page in step ---------- */
  function paint() {
    found = issues(); undoB.disabled = !past.length; redoB.disabled = !next.length; total.replaceChildren(el('b', { text: `${sqft(plan).toLocaleString('en-US')} sq ft` }), el('small', { text: `${plan.rooms.length} ${plan.rooms.length === 1 ? 'room' : 'rooms'}, garage not counted` })); if (!plan.rooms.some((r) => r.type === 'garage')) total.lastChild.textContent = `${plan.rooms.length} ${plan.rooms.length === 1 ? 'room' : 'rooms'}`;
    for (const b of tools.querySelectorAll('button')) if (b.dataset.tool !== 'room') b.setAttribute('aria-pressed', String(b.dataset.tool === tool)); if (!tool.startsWith('fix:')) fixSel.value = ''; fixSel.classList.toggle('on', tool.startsWith('fix:'));
    if (!floors.children.length) for (const [l, t] of [[1, 'Ground floor'], [2, 'Upstairs']]) floors.append(btn(t, '', () => { if (level === l) return; level = l; sel = null; line = null; if (tool === 'measure' || tool === 'picture') tool = 'select'; fit(); paint(); draw(); say(t); }, { 'data-l': l })); for (const b of floors.children) b.setAttribute('aria-pressed', String(+b.dataset.l === level));
    const ht = hintText(), had = hint.dataset.t; if (ht !== had || (line && line.done) !== !!hint.querySelector('form')) { hint.dataset.t = ht; hint.replaceChildren(); hint.hidden = !ht; if (ht) { if (line && line.done) { const i = el('input', { type: 'text', 'aria-label': 'Length of the line in feet', placeholder: "Such as 42 or 42' 6\"", autocomplete: 'off' }), both = el('input', { type: 'checkbox', checked: !!start.read && plan.rooms.length > 0 }), err = el('small', { cls: 'bad', role: 'alert' }), f = el('form', {}, [el('span', { text: ht }), i, plan.rooms.length ? el('label', { cls: 'hm-check' }, [both, el('span', { text: 'Resize the rooms too' })]) : null, el('button', { type: 'submit', cls: 'go', text: 'Set' }), btn('Cancel', 'pill', () => setTool('select')), err]); f.addEventListener('submit', (e) => { e.preventDefault(); const v = parseFeet(i.value); if (!(v >= 1 && v <= 300)) { err.textContent = "Type a length from 1 to 300 feet, for example 42 or 42' 6\"."; i.focus(); return; } applySize(v, both.checked && plan.rooms.length); stage.focus(); }); hint.append(f); } else hint.append(el('span', { text: ht }), btn('Done', 'pill', () => { setTool('select'); stage.focus(); })); } }
    const T = [['room', 'Rooms'], ['house', 'House'], ['picture', 'Picture'], ['notes', 'Notes']], n = found.out.length + asked.length + told.length; if (!tabs.children.length) for (const [t] of T) { const b = btn('', '', () => { tab = t; paint(); }, { role: 'tab', id: 'hm-t-' + t, 'aria-controls': 'hm-panel', 'data-t': t }); tabs.append(b); } T.forEach(([t, name], i) => { const b = tabs.children[i]; b.replaceChildren(name, ...(t === 'notes' && n ? [el('span', { cls: 'n' + (found.out.length ? ' bad' : ''), text: String(n) })] : [])); b.setAttribute('aria-selected', String(t === tab)); b.tabIndex = t === tab ? 0 : -1; }); panel.setAttribute('aria-labelledby', 'hm-t-' + tab);
    const o = now(), k = JSON.stringify([tab, level, tab === 'room' && [sel, o && sel.t === 'room' ? [o.name, o.type, o.poly, plan.openings.filter((q) => (q.rooms || []).includes(o.id)).map((q) => [q.key, q.kind, q.w, q.rooms]), plan.fixtures.length] : o ? o.kind : here().map((r) => [r.name, bounds(r.poly)])], tab === 'house' && [plan.roof.type, plan.look && plan.look.outside], tab === 'picture' && [pics[level] && [srcId(pics[level].src), pics[level].sized], images.length, busy, trouble], tab === 'notes' && [found.out, asked, told]]);
    if (k === shown) { upd.forEach((f) => f()); return; } wanted = k; if (shown) setTimeout(() => rebuild()); else rebuild();
  }
  /* the panel is made again only when its contents change, and never between pressing a button and letting go: the click would be lost */
  let wanted = '', pressing = false; const mark = (n) => n.dataset.k || n.getAttribute('aria-label') || n.textContent;
  const press = () => { pressing = true; }, letGo = () => { if (pressing) setTimeout(() => { pressing = false; rebuild(); }); }; root.addEventListener('pointerdown', press, true); addEventListener('pointerup', letGo); addEventListener('pointercancel', letGo);
  function rebuild(force) {
    if ((pressing && !force) || wanted === shown || !root.isConnected) return; const a = document.activeElement, fk = a && panel.contains(a) ? mark(a) : null, old = shown ? JSON.parse(shown) : [], nu = JSON.parse(wanted), keep = old[0] === nu[0] && JSON.stringify((old[2] || [])[0]) === JSON.stringify((nu[2] || [])[0]) ? panel.scrollTop : 0;
    shown = wanted; upd = []; panel.replaceChildren(...PANES[tab]().filter(Boolean)); panel.scrollTop = keep; if (fk) { const m = [...panel.querySelectorAll('button, input, select')].find((x) => mark(x) === fk); (m || panel.querySelector('button, input, select') || stage).focus({ preventScroll: true }); }
  }
  tabs.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const l = [...tabs.children], i = (l.findIndex((b) => b.dataset.t === tab) + d + l.length) % l.length; l[i].click(); l[i].focus(); e.preventDefault(); e.stopPropagation(); });

  /** the last check: what cannot be built is put right and shown first, then the house is built */
  async function build() {
    if (busy) return; const r = cleanPlan(plan); if (!r.plan) { shout('There is no room yet.', 'Add at least one room, then build.'); return; }
    const big = r.told.filter((t) => /trimmed|left out|smaller/.test(t));
    if (big.length && !held) { const a = bounds(plan.rooms.flatMap((q) => q.poly)), b = bounds(r.plan.rooms.flatMap((q) => q.poly)), s = (b[2] - b[0]) / (a[2] - a[0]); for (const p of Object.values(pics)) if (p) { p.x = (p.x - a[0]) * s; p.y = (p.y - a[1]) * s; p.s *= s; } plan = r.plan; tag(); told = r.told; sel = null; fit(); commit('', big.join(' ')); held = true; tab = 'notes'; paint(); shout('The plan was tidied so that it can be built.', `${big.join(' ')} Look it over, then build. Undo takes it back.`); return; }
    busy = true; go.disabled = true; go.textContent = 'Building'; flush(); clearTimeout(draftTimer); try { await hooks.build(r.plan, { furnish }); } catch (e) { busy = false; go.disabled = false; go.textContent = 'Build my house'; shout('The house could not be stored.', 'Free some space in this browser, or save the house to a file.'); }
  }
  function shout(title, words) { notice.replaceChildren(el('b', { text: title }), el('span', { text: ' ' + words })); }

  const ro = new ResizeObserver(() => { const w = sheet.clientWidth, h = sheet.clientHeight; if (!w || !h) return; const was = W; W = w; H = h; stage.setAttribute('width', w); stage.setAttribute('height', h); if (!was || fitted) fit(); render(); fade(); }); ro.observe(sheet);
  paint(); if (start.read) keepDraft();
  return { onKey, flush, destroy() { flush(); removeEventListener('pointerup', letGo); removeEventListener('pointercancel', letGo); ro.disconnect(); cancelAnimationFrame(raf); }, get changed() { return past.length > 0; }, get plan() { return plan; }, get pics() { return pics; } };
}
