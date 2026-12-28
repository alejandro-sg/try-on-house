/* Which house is on the tray: the example, or the visitor's own. It is kept in this browser only.
 * Changing houses stores the plan and loads the page again, so nothing of the old house is left behind in memory. */
import { EXAMPLE, cleanPlan } from './plan.js';
import { bakeHouse, packLight, unpackLight } from './bake.js';
import { get, getBytes } from '../net.js';

const HOMES = 'tray.homes', NOW = 'tray.home', VERSION = 1;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const handed = () => { try { const v = JSON.parse(window.name); return v && v.tray ? v : null; } catch (e) { return null; } }; // where this browser keeps nothing: the plan goes along with the reload

/** the houses drawn on this device: [{id, name, plan, at}] */
export const homes = () => { const l = read(HOMES); return Array.isArray(l) ? l.filter((h) => h && typeof h.id === 'string' && h.plan && Array.isArray(h.plan.rooms) && h.plan.rooms.length && h.plan.rooms.every((r) => r && Array.isArray(r.poly) && r.poly.length > 2)) : []; };
export function homeNow() {
  const h = handed(), id = h ? h.id : read(NOW), own = h && h.plan ? h : homes().find((q) => q.id === id);
  if (own && own.plan) { try { const plan = cleanPlan(own.plan).plan; if (plan) return { id: own.id, plan, furnish: !!own.furnish, design: h && h.design, example: false }; } catch (e) { console.warn('plan not read', e && e.message); } }
  return { id: 'example', plan: { ...cleanPlan(EXAMPLE).plan, example: true }, design: null, furnish: false, example: true };
}
/** put a house on the tray. `design` is what came with it in a house file */
export function useHome(id, plan, { furnish = false, design = null, reload = true } = {}) {
  let kept = true;
  if (plan) { const rest = homes().filter((h) => h.id !== id); kept = write(HOMES, [{ id, name: plan.name, plan, at: Date.now(), furnish }, ...rest].slice(0, 12)); if (design) kept = write(`tray.v1.${id}`, { current: { data: design, updatedAt: Date.now() }, designs: {} }) && kept; }
  kept = write(NOW, id) && kept;
  try { window.name = kept ? '' : JSON.stringify({ tray: 1, id, plan, furnish, design }); } catch (e) { /* the example comes back */ }
  if (reload) location.reload();
}
export function furnished(id) { const l = homes(), h = l.find((q) => q.id === id); if (h) { h.furnish = false; write(HOMES, l); } } // a house that is only handed on (this browser keeps nothing) is furnished again after a reload, because its furniture could not be kept either
export function dropHome(id) { write(HOMES, homes().filter((h) => h.id !== id)); try { localStorage.removeItem(`tray.v1.${id}`); localStorage.removeItem(`tray.point.${id}`); } catch (e) { /* nothing was kept */ } if (read(NOW) === id) write(NOW, 'example'); }

/* a house that cannot be built must not lock the page: after one failed load the example comes back, with a sentence */
const TRY = 'tray.trying', FELL = 'tray.fell', sess = (f) => { try { return f(sessionStorage); } catch (e) { return null; } };
/** how often this house has been started without getting ready, this one included */
export function trying(id) { const v = String(sess((s) => s.getItem(TRY)) || '').split('|'), n = v[0] === id ? (+v[1] || 0) + 1 : 1; sess((s) => s.setItem(TRY, `${id}|${n}`)); return n; }
export function arrived() { sess((s) => s.removeItem(TRY)); }
/** back to the example; the house stays in the list. The next load says so once */
export function leaveHome() { write(NOW, 'example'); sess((s) => s.removeItem(TRY)); try { window.name = ''; } catch (e) { /* nothing was handed on */ } if (!sess((s) => (s.setItem(FELL, '1'), true))) { try { window.name = JSON.stringify({ trayFell: 1 }); } catch (e) { /* said nowhere */ } } }
export function fellBack() { let was = !!sess((s) => { const v = s.getItem(FELL); s.removeItem(FELL); return v; }); try { if (JSON.parse(window.name).trayFell) { was = true; window.name = ''; } } catch (e) { /* no note */ } return was; }

/* light takes a few seconds to work out, so it is kept too */
function shelf(mode, use) { return new Promise((ok) => { try { const o = indexedDB.open('tray-light', 1); o.onupgradeneeded = () => o.result.createObjectStore('light'); o.onerror = () => ok(null); o.onsuccess = () => { try { const t = o.result.transaction('light', mode), r = use(t.objectStore('light')); t.oncomplete = () => { ok(r && r.result); o.result.close(); }; t.onerror = t.onabort = () => ok(null); } catch (e) { ok(null); } }; } catch (e) { ok(null); } }); }
const soon = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
const keyOf = (plan) => { const s = JSON.stringify(plan); let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { a = (a * 33) ^ s.charCodeAt(i); b = (b * 31) ^ s.charCodeAt(i); } return `${VERSION}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`; };
/** the probes of a built house, with the light written into its meshes: from the file that comes with the example, from this device, or worked out now */
export async function lightFor(home, built, base, step) {
  if (home.example) { try { const p = unpackLight(built, await getBytes(`${base}light.json`)); if (p) return p; } catch (e) { console.warn('light file not read', e && e.message); } }
  const key = keyOf(home.plan), old = await soon(shelf('readonly', (s) => s.get(key)), 1500);
  if (old) { try { const p = unpackLight(built, new Uint8Array(old)); if (p) return p; } catch (e) { /* worked out again */ } }
  const wasm = await get(`${base}trace.wasm`).catch(() => null);
  const probes = await bakeHouse(built, { wasm, rays: matchMedia('(pointer: coarse)').matches ? 40 : 56, around: 80, step: (_, k) => step(k) });
  soon(shelf('readwrite', (s) => { s.clear(); return s.put(packLight(built, probes), key); }), 4000);
  return probes;
}
