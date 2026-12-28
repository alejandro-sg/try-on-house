/* "Your house": bring files, let the AI read them (or draw by hand), check the rooms, build. One full-screen dialog in three steps. */
import { cleanPlan } from './plan.js';
import { homeNow, useHome, homes, dropHome } from './home.js';
import { readPlan, troubleOf } from './read.js';
import { createEditor, miniPlan, asPicture, layPicture, icon, sqft } from './editor.js';

const DRAFT = 'tray.draft', newId = () => 'h' + Date.now().toString(36);
const R = (id, name, type, x, y, w, d, level) => ({ id, name, type, x, y, w, d, ...(level ? { level } : {}) });
/** invented starting points for drawing by hand */
const TEMPLATES = [
  ['Empty sheet', 'Add every room yourself', { rooms: [] }],
  ['Simple shell', 'One room to split up', { rooms: [R('living', 'Living room', 'living', 0, 0, 40, 28)] }],
  ['Apartment', 'One bedroom', { rooms: [R('living', 'Living room', 'living', 0, 0, 16, 14), R('kitchen', 'Kitchen', 'kitchen', 0, 14, 12, 11), R('hall', 'Hall', 'hall', 12, 14, 4, 11), R('bed', 'Bedroom', 'bedroom', 16, 0, 12, 14), R('bath', 'Bathroom', 'bath', 16, 14, 8, 11), R('closet', 'Closet', 'closet', 24, 14, 4, 11)], openings: [{ kind: 'opening', at: [6, 14], w: 7 }, { kind: 'opening', at: [14, 14], w: 3 }], roof: { type: 'flat', pitch: 1 } }],
  ['One floor', 'Three bedrooms, garage', { rooms: [R('living', 'Living room', 'living', 20, 0, 18, 15), R('entry', 'Entry', 'entry', 14, 0, 6, 11), R('bed2', 'Bedroom 2', 'bedroom', 0, 0, 14, 11), R('hall', 'Hall', 'hall', 0, 11, 20, 4), R('primary', 'Primary bedroom', 'primary', 0, 15, 14, 14), R('bath', 'Bathroom', 'bath', 14, 15, 9, 8), R('laundry', 'Laundry', 'laundry', 14, 23, 9, 6), R('kitchen', 'Kitchen', 'kitchen', 23, 15, 15, 14), R('dining', 'Dining room', 'dining', 38, 15, 12, 14), R('bed3', 'Bedroom 3', 'bedroom', 38, 0, 12, 15), R('garage', 'Garage', 'garage', 50, 0, 22, 24)] }],
  ['Two floors', 'Bedrooms upstairs', { rooms: [R('living', 'Living room', 'living', 0, 0, 15, 26), R('entry', 'Entry', 'entry', 15, 0, 7, 12), R('stairs', 'Stairs', 'stairs', 15, 12, 7, 14), R('dining', 'Dining room', 'dining', 22, 0, 14, 12), R('kitchen', 'Kitchen', 'kitchen', 22, 12, 14, 14), R('primary', 'Primary bedroom', 'primary', 0, 0, 15, 15, 2), R('bath', 'Bathroom', 'bath', 0, 15, 15, 11, 2), R('hall', 'Upstairs hall', 'hall', 15, 0, 7, 12, 2), R('stairs2', 'Stairs up here', 'stairs', 15, 12, 7, 14, 2), R('bed2', 'Bedroom 2', 'bedroom', 22, 0, 14, 13, 2), R('bed3', 'Bedroom 3', 'bedroom', 22, 13, 14, 13, 2)] }],
];
const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return !(m >= 0) ? 'earlier' : m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 120 ? 'an hour ago' : m < 1440 ? `${Math.round(m / 60)} hours ago` : m < 2880 ? 'yesterday' : `${Math.round(m / 1440)} days ago`; };
const mb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** the two kinds of house people bring, and what helps for each */
const STAGES = {
  today: { name: 'My house today', sub: 'It is standing. I want to change how it looks.', drop: 'Drop your floor plan or photos here', add: 'Add your floor plan or photos', tip: 'No floor plan? Take a photo from the corner of each room, and measure one or two rooms.', words: 'Such as: 1,600 sq ft, front faces west, 9 ft ceilings, garage on the right' },
  future: { name: 'My future house', sub: 'It is being planned or built, or I am still dreaming.', drop: 'Drop your plans or sketches here', add: 'Add your plans or sketches', tip: 'Plans from an architect or builder, a brochure page or a sketch on paper all work. No drawing yet? Describe the house below.', words: 'Such as: one floor, about 2,000 sq ft, 3 bedrooms, open kitchen facing the yard, two-car garage' },
};
const STAGE = 'tray.stage', RANK = { plan: 0, drawing: 1, model: 2, photo: 3 };

export function createHomeDialog({ ui, home, plan: planNow, connect = async () => null, aiSettings, saveFile, exportDesign, toast }) {
  const el = ui.el, say = (t) => (toast || ui.toast || (() => {}))(t), current = home && home.plan ? home : homeNow(); if (!current.plan && planNow) current.plan = planNow;
  const host = document.getElementById('app') || document.body, coarse = matchMedia('(pointer: coarse)').matches;
  let box = null, body, bar, back = null, step = 'bring', editor = null, entries = [], words = '', sample, aiName = '', asking = null, kind = get(STAGE) === 'future' ? 'future' : 'today', reader = null, queue = Promise.resolve(), ctl = null, serial = 0, turn = 0, over = 0;
  const loadReader = () => reader || (reader = import('./files.js').catch((e) => { reader = null; throw e; }));
  const btn = (text, cls, onclick, extra = {}) => el('button', { type: 'button', cls, text, onclick, ...extra });

  /* ---------- the dialog itself ---------- */
  function open() {
    if (box) return; back = document.activeElement; const x = el('button', { type: 'button', cls: 'x', 'aria-label': 'Close', onclick: () => close() }); x.append(icon('close'));
    bar = el('ol', { cls: 'hm-steps', 'aria-label': 'Steps' }); body = el('div', { cls: 'hm-body' });
    box = el('div', { id: 'home', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'hm-title', tabindex: '-1' }, [el('header', { cls: 'hm-head' }, [el('div', { cls: 'hm-backslot' }), el('h2', { id: 'hm-title', tabindex: '-1', text: 'Bring your house' }), bar, x]), body]);
    for (const n of host.children) if (!/^(toast)$/.test(n.id)) { if (!n.inert) { n.inert = true; n.dataset.hm = '1'; } } host.append(box);
    box.addEventListener('keydown', keys); for (const t of ['keyup', 'keypress']) box.addEventListener(t, (e) => e.stopPropagation()); document.addEventListener('focusin', keepIn); document.addEventListener('paste', paste, true); addEventListener('pagehide', hide);
    box.addEventListener('dragenter', (e) => { if (step !== 'bring') return; e.preventDefault(); over++; box.classList.add('drop'); }); box.addEventListener('dragleave', () => { if (over && !--over) box.classList.remove('drop'); }); box.addEventListener('dragover', (e) => e.preventDefault());
    box.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); over = 0; box.classList.remove('drop'); if (step === 'bring' && e.dataTransfer) dropped(e.dataTransfer); });
    if (sample === undefined) findAI();
    loadReader().catch(() => {}); bring();
  }
  function findAI() { asking = Promise.resolve(connect()).catch(() => null).then((c) => { sample = c ? c.sample : null; aiName = c ? c.label : ''; if (box && step === 'bring') paintSend(); return sample; });
  }
  function close() {
    if (!box) return; if (ctl) ctl.abort(); ctl = null; turn++; if (editor) { editor.destroy(); const kept = editor.changed; editor = null; if (kept) say('Your drawing is kept. Open Your house to go on.'); }
    document.removeEventListener('focusin', keepIn); document.removeEventListener('paste', paste, true); removeEventListener('pagehide', hide); box.remove(); box = null; for (const n of host.querySelectorAll('[data-hm]')) { n.inert = false; delete n.dataset.hm; } if (back && back.isConnected) back.focus();
  }
  const hide = () => { if (editor) editor.flush(); };
  const stops = () => [...box.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')].filter((n) => !n.disabled && n.tabIndex >= 0 && n.getClientRects().length);
  const keepIn = (e) => { if (box && !box.contains(e.target) && !(e.target.closest && e.target.closest('#toast, dialog'))) (stops()[0] || box).focus(); };
  function keys(e) {
    e.stopPropagation(); if (step === 'check' && editor && editor.onKey(e)) { e.preventDefault(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (step === 'read' && ctl) ctl.abort(); else close(); return; }
    if (e.key === 'Tab') { const l = stops(), a = document.activeElement; if (!l.length) return; if (e.shiftKey ? a === l[0] || !l.includes(a) && a.id === 'hm-title' : a === l[l.length - 1]) { e.preventDefault(); l[e.shiftKey ? l.length - 1 : 0].focus(); } }
  }
  function stage(name, title, backTo) {
    step = name; box.dataset.step = name; const h = box.querySelector('#hm-title'); h.textContent = title; const slot = box.querySelector('.hm-backslot'); slot.replaceChildren(); if (backTo) { const b = btn('', 'hm-ib to-left', backTo, { 'aria-label': 'Back to your files', title: 'Back to your files' }); b.append(icon('down')); slot.append(b); }
    const all = [['bring', 'Bring'], ['read', 'Read'], ['check', 'Check']], at = all.findIndex(([k]) => k === name); bar.replaceChildren(...all.map(([, t], i) => el('li', { cls: i < at ? 'done' : i === at ? 'now' : '', text: t, ...(i === at ? { 'aria-current': 'step' } : {}) }))); body.replaceChildren(); body.scrollTop = 0; h.focus({ preventScroll: true });
  }

  /* ---------- step 1: what they have ---------- */
  let listBox, sendBox, houseBox, wordBox;
  function bring() {
    if (editor) { editor.destroy(); editor = null; } stage('bring', 'Bring your house');
    const pick = el('input', { type: 'file', multiple: true, id: 'hm-files', 'aria-describedby': 'hm-hint' }); pick.addEventListener('change', () => { add([...pick.files]); pick.value = ''; });
    const cam = el('input', { type: 'file', accept: 'image/*' }); cam.setAttribute('capture', 'environment'); cam.setAttribute('aria-label', 'Take a photo'); cam.addEventListener('change', () => { add([...cam.files]); cam.value = ''; });
    const hint = el('p', { id: 'hm-hint', cls: 'fine', text: 'A floor plan works best. Photos, PDF, video, CAD drawings, 3D models and documents work too.' }); loadReader().then((m) => { if (m.ACCEPT_HINT && hint.isConnected) hint.textContent = m.ACCEPT_HINT; }).catch(() => {});
    const big = el('p', { cls: 'big' }), tip = el('p', { cls: 'hm-tip' });
    const zone = el('div', { cls: 'hm-drop' }, [icon('photo'), big, el('div', { cls: 'row wrap' }, [el('label', { cls: 'hm-file strong' }, [el('span', { text: 'Choose files' }), pick]), coarse ? el('label', { cls: 'hm-file' }, [el('span', { text: 'Take a photo' }), cam]) : null]), tip, hint, coarse ? null : el('p', { cls: 'fine', text: 'You can also paste a picture.' })]);
    wordBox = el('textarea', { id: 'hm-words', rows: 3, maxLength: 4000, value: words }); wordBox.addEventListener('input', () => { words = wordBox.value; paintSend(); });
    const suit = () => { const s = STAGES[kind]; big.textContent = coarse ? s.add : s.drop; tip.textContent = s.tip; wordBox.placeholder = s.words; }; suit();
    const which = el('fieldset', { cls: 'hm-which' }, [el('legend', { text: 'Which house is it?' }), ...Object.entries(STAGES).map(([k, s]) => { const i = el('input', { type: 'radio', name: 'hm-stage', value: k, checked: k === kind }); i.addEventListener('change', () => { kind = k; try { localStorage.setItem(STAGE, JSON.stringify(k)); } catch (e) { /* asked again next time */ } suit(); }); return el('label', {}, [i, el('span', {}, [el('b', { text: s.name }), el('small', { text: s.sub })])]); })]);
    listBox = el('ul', { cls: 'hm-files', 'aria-label': 'Your files' }); sendBox = el('div', { cls: 'hm-send' }); houseBox = el('section', { cls: 'hm-group' });
    const draft = get(DRAFT), resume = draft && draft.plan && Array.isArray(draft.plan.rooms) ? el('div', { cls: 'hm-resume' }, [miniPlan(draft.plan, 84, 60), el('p', {}, [el('b', { text: 'You have an unfinished drawing' }), el('span', { text: ` from ${ago(draft.at)}.` })]), btn('Go on drawing', 'hm-dark', () => check({ ...draft, resumed: true })), btn('Discard', 'pill', (e) => { const p = e.target.parentNode; try { localStorage.removeItem(DRAFT); } catch (x) { /* none kept */ } p.replaceChildren(el('p', { text: 'The drawing was discarded.' }), btn('Undo', 'pill', () => { try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch (x) { /* none kept */ } bring(); })); p.lastChild.focus(); })]) : null;
    body.append(el('div', { cls: 'hm-cols' }, [
      el('div', { cls: 'hm-col' }, [resume, which, zone, listBox, el('div', { cls: 'hm-field', hidden: !aiSettings && sample === null }, [el('label', { for: 'hm-words', text: 'Anything the AI should know' }), wordBox]), sendBox]),
      el('div', { cls: 'hm-col hm-other' }, [handBox(), houseBox])]));
    paintList(); paintSend(); paintHouses();
  }
  function handBox() {
    return el('section', { cls: 'hm-group' }, [el('h3', { text: 'Draw it by hand' }), el('p', { cls: 'fine', text: 'Pick a start and drag the walls to match. Your picture can lie underneath.' }), el('div', { cls: 'hm-starts' }, TEMPLATES.map(([name, sub, raw]) => { const p = raw.rooms.length ? cleanPlan(raw).plan : { rooms: [] }; const b = btn('', 'hm-start', () => byHand(raw)); b.append(p.rooms.length ? miniPlan(p, 96, 62) : el('span', { cls: 'hm-mini blank' }), el('b', { text: name }), el('small', { text: sub })); return b; }))]);
  }
  /** a small picture of a file, when the browser can make one itself */
  async function thumb(file) { try { const b = await createImageBitmap(file, { resizeWidth: 160, resizeQuality: 'medium' }); return b; } catch (e) { return null; } }
  const paste = (e) => { if (step !== 'bring') return; const f = e.clipboardData ? [...e.clipboardData.files] : []; if (!f.length) return; e.preventDefault(); e.stopImmediatePropagation(); add(f); };
  /** what was dropped, with the files inside dropped folders (up to 200, hidden ones left out). The entries must be taken before the first wait */
  async function dropped(dt) {
    const plain = [...(dt.files || [])], roots = [...(dt.items || [])].map((i) => (i.kind === 'file' && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    if (!roots.some((r) => r.isDirectory)) { add(plain); return; }
    const out = [], walk = async (en, depth) => { if (out.length >= 200 || /^\./.test(en.name)) return;
      if (en.isFile) { const f = await new Promise((ok) => en.file(ok, () => ok(null))); if (f) out.push(f); } else if (en.isDirectory && depth < 6) { const rd = en.createReader(); for (;;) { const part = await new Promise((ok) => rd.readEntries(ok, () => ok([]))); if (!part.length) break; for (const k of part) await walk(k, depth + 1); } } };
    try { for (const r of roots) await walk(r, 0); } catch (e) { /* what was found so far is used */ }
    if (out.length) add(out); else say('That folder has no files this page can use.');
  }
  /** files that only make sense together (a model with its materials and textures) are read as one */
  function add(files) {
    if (!files.length) return; const lead = files.find((f) => /\.(gltf|obj)$/i.test(f.name)), sets = lead ? [[lead, ...files.filter((f) => f !== lead && /\.(mtl|bin|jpe?g|png|webp)$/i.test(f.name))]] : [], rest = files.filter((f) => !sets.some((s) => s.includes(f)));
    for (const f of [...sets, ...rest.map((q) => [q])]) { const q = { id: ++serial, files: f, name: f[0].name || 'Pasted picture', more: f.length - 1, size: f.reduce((s, k) => s + k.size, 0), state: 'wait', share: 0, note: 'Waiting', ctl: new AbortController() }; entries.push(q); queue = queue.then(() => take(q)); if (/^image\//.test(f[0].type)) thumb(f[0]).then((b) => { q.pic = b; if (b) paintList(); }); }
    paintList(); paintSend();
  }
  async function take(q) {
    if (q.gone) return; q.state = 'read'; q.note = 'Opening'; paintRow(q);
    try {
      const m = await loadReader(), r = await m.readFiles(q.files, { signal: q.ctl.signal, onProgress: (text, share) => { q.note = String(text || 'Reading'); q.share = Number.isFinite(share) ? share : q.share; paintRow(q); } }); q.got = { images: [], texts: [], dims: [], problems: [], home: null, ...r }; q.state = 'done';
      const g = q.got, bits = []; if (g.home && g.home.plan) bits.push('House file'); if (g.images.length) bits.push(`${g.images.length} ${g.images.length === 1 ? 'picture' : 'pictures'}`); if (g.texts.length) bits.push('text'); if (g.dims.length) bits.push('real sizes'); q.note = bits.length ? `Ready: ${bits.join(', ')}` : ''; if (!bits.length) q.state = 'bad';
      if (!bits.length && !g.problems.length) g.problems.push({ why: 'Nothing about a house could be read from this file.', fix: 'Try a picture or a PDF of the floor plan.' });
      if (!q.pic && g.images[0]) thumb(g.images[0].blob).then((b) => { q.pic = b; if (b) paintList(); });
    } catch (e) { if (q.gone) return; q.state = 'bad'; q.note = ''; const net = !reader; q.got = { images: [], texts: [], dims: [], problems: [net ? { why: 'The part of this page that opens files did not load.', fix: 'Check the connection, then add the file again.' } : { why: 'This file could not be opened.', fix: 'Save it as a PDF, JPEG or PNG and add it again.' }] }; }
    paintList(); paintSend();
  }
  function paintRow(q) { const n = box && listBox && listBox.querySelector(`[data-q="${q.id}"]`); if (!n) return; const p = n.querySelector('progress'), s = n.querySelector('.hm-note'); if (s) s.textContent = q.note; if (p) { if (q.share) p.value = q.share; } else paintList(); }
  function paintList() {
    if (!box || step !== 'bring') return; const act = document.activeElement, fk = act && listBox.contains(act) ? act.dataset.k : null;
    listBox.replaceChildren(...entries.map((q) => {
      const pic = el('canvas', { cls: 'hm-thumb', width: 64, height: 64 }); if (q.pic) { const s = Math.max(64 / q.pic.width, 64 / q.pic.height); pic.getContext('2d').drawImage(q.pic, 32 - q.pic.width * s / 2, 32 - q.pic.height * s / 2, q.pic.width * s, q.pic.height * s); pic.setAttribute('aria-hidden', 'true'); }
      const ext = (q.name.match(/\.([a-z0-9]{1,5})$/i) || [0, 'file'])[1].toUpperCase(), x = el('button', { type: 'button', cls: 'hm-ib', 'aria-label': `Remove ${q.name}`, 'data-k': 'x' + q.id, onclick: () => { const i = entries.indexOf(q); q.gone = true; q.ctl.abort(); entries.splice(i, 1); paintList(); paintSend(); const l = listBox.querySelectorAll('.hm-ib'); (l[Math.min(i, l.length - 1)] || box.querySelector('#hm-files')).focus(); } }); x.append(icon('close'));
      const pr = q.state === 'read' || q.state === 'wait' ? el('progress', { max: 1, 'aria-label': `Reading ${q.name}` }) : null; if (pr && (q.share || q.state === 'wait')) pr.value = q.share;
      const probs = q.got ? q.got.problems.slice(0, 3).map((p) => el('p', { cls: 'prob', text: [p.why, p.fix].filter(Boolean).join(' ') })) : [], h = q.got && q.got.home && q.got.home.plan;
      return el('li', { 'data-q': String(q.id), cls: q.state === 'bad' ? 'failed' : q.state }, [q.pic ? pic : el('span', { cls: 'hm-thumb ext', text: ext, 'aria-hidden': 'true' }), el('div', { cls: 'what' }, [el('b', { text: q.more ? `${q.name} and ${q.more} more` : q.name }), el('span', { cls: 'hm-note', text: q.note || mb(q.size) }), pr, ...probs, h ? btn('Open this house', 'hm-dark', () => openFile(q.got.home), { 'data-k': 'h' + q.id }) : null]), x]);
    })); listBox.hidden = !entries.length; if (fk) { const m = listBox.querySelector(`[data-k="${fk}"]`); if (m) m.focus(); }
  }
  const gather = () => { const g = entries.filter((q) => q.got && !q.gone).map((q) => q.got), images = g.flatMap((q) => q.images).map((i, n) => [i, n]).sort((a, b) => (RANK[a[0].kind] ?? 3) - (RANK[b[0].kind] ?? 3) || a[1] - b[1]).map(([i]) => i).slice(0, 12); let room = 60000; const texts = g.flatMap((q) => q.texts).map((t) => { const s = { name: t.name, text: String(t.text).slice(0, room) }; room -= s.text.length; return s; }).filter((t) => t.text); return { images, texts, dims: g.flatMap((q) => q.dims) }; };
  const pending = () => entries.some((q) => q.state === 'wait' || q.state === 'read');
  function paintSend() {
    if (!box || step !== 'bring' || !sendBox) return; const f = gather(), any = f.images.length || f.texts.length || f.dims.length, usable = any || pending() || words.trim().length > 8, act = document.activeElement, had = act && sendBox.contains(act);
    const key = JSON.stringify([sample === null, aiName, !!usable, !!f.images.length]); if (sendBox.dataset.key === key) return; sendBox.dataset.key = key;
    if (sample === null) sendBox.replaceChildren(el('p', { cls: 'hm-off', text: aiSettings ? 'An AI can draw your house from your files once you choose one. Without it, you can draw it by hand here with your picture underneath.' : 'Draw your house by hand here, with your picture underneath. To have an AI draw it from your files, run Try-On House on your own computer.' }), aiSettings ? btn('Set up AI', 'hm-dark', () => aiSettings()) : el('a', { href: 'https://github.com/alejandro-sg/try-on-house#ai', target: '_blank', rel: 'noreferrer', text: 'How to run it with AI' }), btn(f.images.length ? 'Draw it by hand over my picture' : 'Draw it by hand', 'go big', () => byHand(TEMPLATES[0][2])));
    else sendBox.replaceChildren(el('p', { cls: 'fine', id: 'hm-private', text: 'Your files stay in this browser. When you press Draw my house, the pictures and text are sent to the AI service you use here' + (aiName ? `, ${aiName}` : '') + '. This page keeps nothing anywhere else.' }), btn('Draw my house', 'go big', draw, { 'aria-describedby': 'hm-private' }), el('p', { cls: 'bad', role: 'alert' }));
    wordBox.parentNode.hidden = !aiSettings && sample === null;
    if (had) sendBox.querySelector('button').focus();
  }
  function paintHouses() {
    const l = homes(), row = (h, mine) => { const here = h.id === current.id, li = el('li', {}, [miniPlan(h.plan, 72, 50), el('div', { cls: 'what' }, [el('b', { text: h.name || h.plan.name || 'My house' }), el('span', { cls: 'hm-note', text: `${sqft(h.plan).toLocaleString('en-US')} sq ft${h.plan.stage === 'future' ? ', planned' : ''}${here ? ', on the tray now' : ''}` })])]), acts = el('div', { cls: 'hm-acts' });
      const plain = () => { acts.replaceChildren(...[here ? btn('Edit rooms', 'pill', edit) : btn('Open', 'pill', () => useHome(h.id, null), { 'aria-label': `Open ${h.name || 'this house'}` }), mine ? btn('Delete', 'pill', ask, { 'aria-label': `Delete ${h.name || 'this house'}` }) : null].filter(Boolean)); };
      const ask = () => { const no = btn('Keep it', 'pill', () => { plain(); acts.lastChild.focus(); }); acts.replaceChildren(el('p', { cls: 'fine', text: here ? 'Delete this house and its furniture for good? The sample house comes back.' : 'Delete this house and its furniture for good?' }), btn('Delete it', 'pill danger', () => { dropHome(h.id); if (here) useHome('example', null); else { paintHouses(); say('The house was deleted.'); const n = houseBox.querySelector('button'); if (n) n.focus(); } }), no); no.focus(); }; plain(); li.append(acts); return li; };
    const bad = el('p', { cls: 'bad', role: 'alert' }), file = el('input', { type: 'file', accept: '.json,application/json' }); file.setAttribute('aria-label', 'Open a house file'); file.addEventListener('change', async () => { const f = file.files[0]; file.value = ''; if (!f) return; bad.textContent = ''; try { const j = JSON.parse(await f.text()); if (!j || !j['tray-house'] || !j.plan) throw 0; openFile(j); } catch (e) { bad.textContent = 'This is not a house file from this page. Choose a file whose name ends in .house.json.'; } });
    houseBox.replaceChildren(el('h3', { text: 'Houses on this device' }), el('ul', { cls: 'hm-houses' }, [...l.map((h) => row(h, true)), ...(current.example ? [row({ id: 'example', name: 'Sample house', plan: current.plan }, false)] : [])]), ...(l.length ? [] : [el('p', { cls: 'fine', text: 'Houses you build are listed here.' })]),
      el('div', { cls: 'hm-acts' }, [current.example ? null : btn('Back to the sample house', 'pill', () => useHome('example', null)), el('label', { cls: 'pill hm-file' }, [el('span', { text: 'Open a house file' }), file]), saveFile ? btn('Save this house to a file', 'pill', save) : null]), bad);
  }
  async function save() { const p = { ...current.plan }; delete p.example; let design = null; try { design = exportDesign ? await exportDesign() : null; } catch (e) { /* the plan alone */ } const ok = await saveFile(new Blob([JSON.stringify({ 'tray-house': 1, plan: p, design })], { type: 'application/json' }), `${(p.name || 'My house').replace(/[^\w .-]+/g, ' ').trim() || 'My house'}.house.json`, 'House file saved'); if (ok === false) say('The file could not be saved here.'); }
  function openFile(h) { const r = cleanPlan(h.plan); if (!r.plan) { say('This house file has no rooms in it.'); return; } if (h.name && !h.plan.name) r.plan.name = h.name; useHome(newId(), r.plan, { design: h.design || null, furnish: false }); }
  const edit = () => check({ plan: current.plan, told: [], asked: [], editing: !current.example, id: current.example ? null : current.id });

  /* ---------- by hand ---------- */
  async function pictures(list) { const out = []; for (const i of list.slice(0, 8)) { try { out.push(await asPicture(i.blob, { name: i.name, kind: i.kind, feetPerPixel: i.feetPerPixel })); } catch (e) { /* left out */ } } return out; }
  async function byHand(raw) { const mine = ++turn, wait = pending(); if (wait) { say('Opening your files first.'); await queue; if (mine !== turn || !box) return; } const images = await pictures(gather().images); if (mine !== turn || !box) return; const empty = !raw.rooms.length, plan = empty ? { ...cleanPlan(TEMPLATES[1][2]).plan, rooms: [], openings: [], fixtures: [] } : cleanPlan(raw).plan, first = images.find((i) => i.kind !== 'photo' && i.kind !== 'model') || images[0]; if (kind === 'future') plan.stage = 'future'; check({ plan, images, pics: first ? { 1: layPicture(first) } : {}, told: [], asked: [] }); }

  /* ---------- step 2: the AI reads ---------- */
  async function draw() {
    const err = sendBox.querySelector('.bad'); if (!entries.length && words.trim().length < 9) { err.textContent = 'Add a file, or describe your house in a few words first.'; box.querySelector('#hm-files').focus(); return; }
    const mine = ++turn; ctl = new AbortController(); const my = ctl, skip = new AbortController(), offs = [], stopB = btn('Stop', 'go stop', () => my.abort());
    stage('read', 'Reading your house'); const steps = [['files', 'Opening your files'], ['look', 'The AI looks at them and draws the rooms'], ['check', 'Checking the plan']], ul = el('ol', { cls: 'hm-stages' }, steps.map(([k, t]) => el('li', { 'data-s': k }, [el('b', { text: t }), el('span', { cls: 'hm-note' })]))), clockT = el('p', { cls: 'fine' }), live = el('p', { cls: 'hm-sr', role: 'status' }), skipB = btn('Skip this check', 'pill', () => skip.abort(), { hidden: true }), sheet = el('div', { cls: 'hm-reading' }, [ul, clockT, el('div', { cls: 'row wrap' }, [stopB, skipB]), live]);
    body.append(el('div', { cls: 'hm-paper' }, sheet)); stopB.focus();
    const mark = (k, note = '') => { const at = steps.findIndex(([q]) => q === k); [...ul.children].forEach((li, i) => { li.className = i < at ? 'done' : i === at ? 'now' : ''; if (i === at) li.lastChild.textContent = note; else if (i > at) li.lastChild.textContent = ''; }); const t = `${steps[at][1]}. ${note}`; if (live.textContent !== t) live.textContent = t; };
    const t0 = Date.now(), tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); clockT.textContent = `${s < 60 ? `${s} seconds` : `${Math.floor(s / 60)} min ${s % 60} s`} so far. A detailed plan can take two or three minutes.`; }, 1000); offs.push(() => clearInterval(tick)); clockT.textContent = 'A detailed plan can take two or three minutes.';
    const halt = new Promise((_, no) => my.signal.addEventListener('abort', () => no({ code: 'cancelled' }), { once: true })); halt.catch(() => {});
    try {
      mark('files', pending() ? 'This takes a moment.' : ''); await Promise.race([queue, halt]); const found = gather(), n = found.images.length; ul.children[0].lastChild.textContent = [n && `${n} ${n === 1 ? 'picture' : 'pictures'}`, found.texts.length && 'text', found.dims.length && 'real sizes', !n && !found.texts.length && !found.dims.length && 'Your words only'].filter(Boolean).join(', ');
      if (!n && !found.texts.length && !found.dims.length && words.trim().length < 9) throw { code: 'empty' };
      mark('look'); const s = sample || await Promise.race([asking, halt]); if (!s) throw { code: 'not_set' };
      const r = await Promise.race([readPlan({ sample: s, found, words, stage: kind, signal: my.signal, skip: skip.signal, onStep: (k, i) => { if (mine !== turn) return; skipB.hidden = k !== 'compare'; if (k === 'look') { if (i.rooms) mark('look', `${i.rooms} ${i.rooms === 1 ? 'room' : 'rooms'} so far`); } else if (k === 'again') mark('look', 'The first drawing could not be used, so the AI draws it once more.'); else if (k === 'check') mark('check'); else if (k === 'compare') mark('check', 'The AI compares the drawing with your plan.'); } }), halt]);
      if (kind === 'future') r.plan.stage = 'future'; const kept = [...new Set([...r.pictures.map((p) => p.image), ...found.images])], images = await pictures(kept), pics = {}; if (mine !== turn || !box) return;
      for (const p of r.pictures) { const q = images.find((i) => i.name === p.image.name && i.kind === p.image.kind) || images[kept.indexOf(p.image)], rooms = r.plan.rooms.filter((o) => o.level === p.level); if (q && rooms.length && !pics[p.level]) { pics[p.level] = layPicture(q, { box: p.box, rooms }); q.box = q.box || p.box; } }
      check({ plan: r.plan, told: r.told, asked: r.asked, pics, images, read: true });
    } catch (e) {
      if (mine !== turn || !box) return; const t = troubleOf(e); if (e && !e.code) console.warn('reading', e); if (t.code === 'cancelled') { bring(); say('Stopped. Nothing was drawn.'); return; }
      box.querySelector('#hm-title').textContent = 'The house could not be drawn'; const act = { again: ['Try again', draw], words: ['Change files or words', bring], hand: ['Draw it by hand', () => byHand(TEMPLATES[0][2])] }, order = [t.lead, ...['again', 'words', 'hand'].filter((k) => k !== t.lead)];
      sheet.replaceChildren(el('div', { role: 'alert', cls: 'hm-err' }, [el('b', { text: t.what }), el('p', { text: t.fix })]), el('div', { cls: 'row wrap' }, order.map((k, i) => btn(act[k][0], i ? 'pill' : 'go', act[k][1])))); sheet.querySelector('button').focus();
    } finally { offs.forEach((f) => f()); if (ctl === my) ctl = null; }
  }

  /* ---------- step 3: the editor ---------- */
  function check(s) {
    const id = s.id || newId(), editing = !!s.editing && s.id === current.id; stage('check', editing ? 'Change your rooms' : 'Check your rooms', () => { bring(); });
    if (editing) body.append(el('p', { cls: 'hm-warn', text: 'Your furniture stays where it was, even when you move the walls around it.' }));
    const wrap = el('div', { cls: 'hm-wrap' }); body.append(wrap);
    editor = createEditor({ root: wrap, el, start: { ...s, editing, images: s.images || Object.values(s.pics || {}).filter(Boolean) }, hooks: { toast: say,
      build: (plan, { furnish }) => { editor = null; try { localStorage.removeItem(DRAFT); } catch (e) { /* none kept */ } useHome(id, plan, { furnish }); },
      draft: (d) => { const o = { ...d, at: Date.now(), id: s.id || null, editing }; try { localStorage.setItem(DRAFT, JSON.stringify(o)); } catch (e) { try { localStorage.setItem(DRAFT, JSON.stringify({ ...o, pics: {} })); } catch (x) { /* this browser keeps nothing */ } } },
      pictures: async (files) => { const im = files.filter((f) => /^image\/(jpe?g|png|webp|gif|bmp|avif)/.test(f.type)), rest = files.filter((f) => !im.includes(f)), out = await pictures(im.map((f) => ({ blob: f, name: f.name, kind: 'plan' }))); if (rest.length) { const r = await (await loadReader()).readFiles(rest, { onProgress() {} }); out.push(...await pictures(r.images || [])); } return out; } } });
  }
  return { open, close, drop: (dt) => { if (!box) open(); if (step === 'bring') dropped(dt); }, /** the AI settings changed */ aiChanged() { sample = undefined; if (box) findAI(); }, get isOpen() { return !!box; } };
}
