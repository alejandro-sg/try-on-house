/* All DOM. The engine never touches the document; this file never touches three.js. Re-skin here and in style.css. */
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'text') n.textContent = v; else if (k === 'cls') n.className = v; else if (k.startsWith('data-') || k.startsWith('aria-') || k === 'role' || k === 'for' || k === 'type' || k === 'title' || k === 'tabindex') n.setAttribute(k, v); else n[k] = v; }
  for (const k of [].concat(kids)) if (k) n.append(k);
  return n;
};
const svgNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, kids = []) => { const n = document.createElementNS(svgNS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); for (const k of [].concat(kids)) if (k) n.append(k); return n; };
const icon = (name) => svg('svg', { 'aria-hidden': 'true' }, svg('use', { href: '#i-' + name }));
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function clock(hour) {
  let m = Math.round(hour * 60) % 1440; if (m < 0) m += 1440;
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'am' : 'pm'}`;
}
const PALETTE = ['#f5f4ef', '#e6e2d8', '#d8cdb9', '#bfb6a8', '#94826f', '#b9bcbc', '#6e757a', '#2f3437', '#1f1d1b', '#b5c0a5', '#7b8f6c', '#4f6b4a', '#2c4a3e', '#a7c0c9', '#5f8aa0', '#2f4f6f', '#1f2f45', '#c4432b', '#b9603f', '#d9a441', '#c88f8a', '#6d3b47', '#8a5a36', '#5a3b22'];

export function createUI(sprites) {
  const app = $('app'), body = $('tray-body'), tools = $('tray-tools');
  const on = {}; // handlers set by main.js
  let toastTimer = 0;

  function sprite(node, kind, index) {
    const [cols, rows] = sprites[kind];
    node.style.backgroundImage = `url("data/${kind === 'thumb' ? 'thumbs' : 'swatches'}.webp")`;
    node.style.backgroundSize = `${cols * 100}% ${rows * 100}%`;
    node.style.backgroundPosition = `${cols > 1 ? ((index % cols) / (cols - 1)) * 100 : 0}% ${rows > 1 ? (Math.floor(index / cols) / (rows - 1)) * 100 : 0}%`;
  }
  function head(title, sub) { $('tray-title').textContent = title; $('tray-sub').textContent = sub || ''; }
  function clear(cls = '') { body.replaceChildren(); tools.replaceChildren(); body.className = cls; body.scrollLeft = 0; if (cls !== 'ask') app.style.removeProperty('--tray-h'); }
  function message(text) { body.classList.add('message'); body.append(el('p', { text })); }
  function seg(label, options, value, cb) {
    const s = el('div', { cls: 'seg', role: 'group', 'aria-label': label });
    for (const [v, text] of options) s.append(el('button', { type: 'button', text, 'aria-pressed': String(v === value), onclick: () => cb(v) }));
    return s;
  }
  /* a row that scrolls sideways shows a fade on the side that has more */
  function hintScroll(node) {
    const upd = () => { const more = node.scrollWidth - node.clientWidth - node.scrollLeft > 6; node.classList.toggle('more', more); node.classList.toggle('less', node.scrollLeft > 6); };
    node.addEventListener('scroll', upd, { passive: true }); requestAnimationFrame(upd); setTimeout(upd, 300);
    return upd;
  }
  const check = (text, on_, cb) => { const i = el('input', { type: 'checkbox', checked: !!on_ }); i.addEventListener('change', () => cb(i.checked)); return el('label', { cls: 'pill check' }, [i, el('span', { text })]); };
  const pill = (text, cb, extra = {}) => el('button', { type: 'button', cls: 'pill', text, onclick: cb, ...extra });

  /* the answer is always whole: the tray rises until it fits (to about half the window); past that the words scroll by full lines
     and a button says there is more. While the AI is still writing the tray keeps its height, so the view does not jump. */
  const lineOf = (t) => parseFloat(getComputedStyle(t).lineHeight) || 20;
  let more = null; // the button of the answer on show; in the page only when needed
  function fitNote() {
    const n = $('ask-note'), t = $('ask-text');
    const busy = n && n.classList.contains('busy');
    if (!busy) app.style.removeProperty('--tray-h');
    if (!n || app.classList.contains('tray-closed')) return;
    const at = t.scrollTop, phone = matchMedia('(max-width: 760px)').matches, pad = getComputedStyle(body), room = () => body.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom);
    const had = document.activeElement === more; t.style.maxHeight = ''; more.remove();
    body.classList.add('measure');
    const tall = Math.max(...[...body.querySelectorAll(phone ? '.note' : '.note, .point')].map((x) => x.offsetHeight)), own = n.offsetHeight, words = t.offsetHeight;
    t.after(more); const extra = n.offsetHeight - words; more.remove();
    body.classList.remove('measure');
    const line = lineOf(t), tray = $('tray').offsetHeight, four = tray + extra + line * 4 - room(); // in a very low window still four lines
    const want = Math.min(tray + tall - room(), Math.max(Math.round(innerHeight * (phone ? 0.6 : 0.5)), Math.min(four, Math.round(innerHeight * 0.75))));
    if (!busy && want > tray) app.style.setProperty('--tray-h', want + 'px');
    const space = room() - (phone && busy ? n.offsetTop - body.offsetTop - parseFloat(pad.paddingTop) : 0), cut = own > space + 1; // on a phone the pad with its Stop button stays in sight above
    if (cut) t.style.maxHeight = Math.max(2, Math.floor((space - (busy ? own - words : extra)) / line)) * line + 'px';
    if (cut && !busy) { t.after(more); if (had) more.focus({ preventScroll: true }); }
    if (cut) { t.tabIndex = 0; t.setAttribute('role', 'group'); t.setAttribute('aria-label', 'The answer'); } else { t.removeAttribute('tabindex'); t.removeAttribute('role'); t.removeAttribute('aria-label'); }
    t.scrollTop = busy ? t.scrollHeight : at; moreLabel();
  }
  function moreLabel() { const t = $('ask-text'); if (!t || !more) return; const end = t.scrollHeight - t.clientHeight - t.scrollTop < 4; more.classList.toggle('end', end); more.firstChild.textContent = end ? 'Back to the start' : 'More of this answer'; }
  /** scrolling by hand comes to rest on a full line */
  function restOnLine(t) { let timer = 0; t.addEventListener('scroll', () => { moreLabel(); clearTimeout(timer); timer = setTimeout(() => { const line = lineOf(t), y = Math.round(t.scrollTop / line) * line; if (Math.abs(y - t.scrollTop) > 1) t.scrollTop = y; }, 160); }, { passive: true }); }
  addEventListener('resize', () => { if (body.classList.contains('ask')) fitNote(); });

  /* cards can be tapped, or dragged onto the view */
  function card(o) {
    const pic = o.thumb !== undefined || o.img !== undefined;
    const sw = el('span', { cls: 'sw' + (pic ? ' thumb' : '') + (o.pattern ? ' pat-' + o.pattern : '') });
    if (o.img !== undefined) { sw.classList.add('made'); Promise.resolve(o.img).then((url) => { if (typeof url === 'string' && url.startsWith('data:image/')) sw.style.backgroundImage = `url("${url}")`; }).catch(() => {}); }
    else if (o.thumb !== undefined) sprite(sw, 'thumb', o.thumb); else if (o.sw !== undefined) sprite(sw, 'swatch', o.sw); else sw.style.backgroundColor = o.color;
    const b = el('button', { type: 'button', cls: 'card' + (pic ? ' item' : ''), 'aria-pressed': String(!!o.on), 'aria-label': o.label + (o.sub ? ', ' + o.sub : '') }, [el('span', { cls: 'patch' }, sw), el('span', { cls: 'cap' }, [el('b', { text: o.label }), o.sub ? el('small', { text: o.sub }) : null])]);
    let start = null, dragging = false;
    b.addEventListener('pointerdown', (e) => { if (e.button) return; start = { x: e.clientX, y: e.clientY, id: e.pointerId }; dragging = false; });
    b.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id || !o.drag) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!dragging && (e.pointerType === 'mouse' ? Math.hypot(dx, dy) > 8 : dy < -14 && Math.abs(dy) > Math.abs(dx))) {
        dragging = true; b.setPointerCapture(e.pointerId);
        const g = $('ghost'); g.hidden = false; g.style.backgroundImage = sw.style.backgroundImage; g.style.backgroundSize = sw.style.backgroundSize; g.style.backgroundPosition = sw.style.backgroundPosition; g.style.backgroundColor = sw.style.backgroundColor || '';
        o.drag('start', e);
      }
      if (dragging) { const g = $('ghost'); g.style.left = e.clientX + 'px'; g.style.top = e.clientY + 'px'; o.drag('move', e); e.preventDefault(); }
    });
    const end = (e, cancel) => { if (!start) return; if (dragging) { $('ghost').hidden = true; o.drag(cancel ? 'cancel' : 'drop', e); b.dataset.dragged = '1'; setTimeout(() => delete b.dataset.dragged, 50); } start = null; dragging = false; };
    b.addEventListener('pointerup', (e) => end(e, false));
    b.addEventListener('pointercancel', (e) => end(e, true));
    b.addEventListener('click', (e) => { if (b.dataset.dragged) { e.preventDefault(); return; } if (o.tap) o.tap(); });
    return b;
  }

  const strokes = [...document.querySelectorAll('#load-art path[pathLength]')]; // the house is drawn stroke by stroke while it loads
  function drawTo(f) { strokes.forEach((p, i) => { p.style.strokeDashoffset = String(1 - Math.max(0, Math.min(1, f * 1.05 * (strokes.length + 1.5) - i))); }); $('load-art').classList.toggle('done', f >= 0.999); }

  const ui = {
    on, el, $,
    progress(frac, text) { if ($('loading').classList.contains('failed')) return; $('load-bar').value = frac; drawTo(frac); if (text) $('load-text').textContent = text; },
    fail(title, text) {
      const l = $('loading'); l.classList.remove('done'); l.classList.add('failed'); l.hidden = false;
      $('load-title').textContent = title; $('load-text').textContent = text; $('retry').hidden = false;
      document.body.dataset.failed = title;
    },
    ready() { drawTo(1); $('loading').classList.add('done'); setTimeout(() => { $('loading').hidden = true; }, 400); },
    toast(text, { action, onAction, ms = 4200 } = {}) {
      const t = $('toast'); t.replaceChildren(el('span', { text }));
      if (action) t.append(el('button', { type: 'button', text: action, onclick: () => { t.classList.remove('on'); onAction(); } }));
      t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), action ? 7000 : ms);
    },
    setTab(tab) {
      app.dataset.tab = tab || '';
      for (const b of $('tabs').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    },
    setTray(open) { app.classList.toggle('tray-closed', !open); if (open && body.classList.contains('ask')) fitNote(); $('tray-toggle').setAttribute('aria-expanded', String(open)); $('tray-toggle').setAttribute('aria-label', open ? 'Hide the tray' : 'Show the tray'); },
    get trayOpen() { return !app.classList.contains('tray-closed'); },
    setUndo(u, r) { $('undo').disabled = !u; $('redo').disabled = !r; },
    setClock(hour, night) { $('clock').textContent = clock(hour); $('time-icon').setAttribute('href', night ? '#i-moon' : '#i-sun'); },
    setSaveState(s) { const n = $('save-state'); n.textContent = s === 'saved' ? 'Saved' : s === 'saving' ? 'Saving' : 'This browser keeps nothing. Save the house to a file'; n.className = s === 'retry' ? 'retry' : ''; },
    setMode(mode, cut, level) {
      for (const b of $('side').querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
      const c = $('cuts'); c.replaceChildren(); c.hidden = mode === 'walk';
      const opts = mode === 'orbit' ? [['none', 'Whole'], ...(this.two ? [['upper', 'Upstairs'], ['ground', 'Ground']] : [['ground', 'Roof off']])] : mode === 'plan' ? [[1, this.two ? 'Ground' : 'Rooms'], ...(this.two ? [[2, 'Upstairs']] : []), [0, 'Yard']] : [];
      for (const [v, text] of opts) c.append(el('button', { type: 'button', text, 'aria-pressed': String(mode === 'orbit' ? v === cut : v === level), onclick: () => on.cut(v) }));
      $('stick').hidden = !(mode === 'walk' && matchMedia('(pointer: coarse)').matches);
    },
    chip(text, x, y) { const c = $('chip'); if (!text) { c.hidden = true; return; } c.textContent = text; c.hidden = false; const r = $('stage').getBoundingClientRect(); c.style.left = Math.max(90, Math.min(r.width - 90, x - r.left)) + 'px'; c.style.top = Math.max(60, y - r.top) + 'px'; },
    measures(list) {
      ['measure-a', 'measure-b'].forEach((id, i) => { const n = $(id), m = list[i]; if (!m || !m.at) { n.hidden = true; return; } n.hidden = false; n.textContent = m.text; const r = $('stage').getBoundingClientRect(); n.style.left = m.at.x - r.left + 'px'; n.style.top = m.at.y - r.top + 'px'; });
    },
    notice(text) { const n = $('notice'); n.hidden = !text; n.textContent = text || ''; },
    /** the title block: whose house, how much of it is decided, and whether everything is shown real */
    plate({ house, count, finished }) {
      $('plate-house').textContent = house; $('plate-count').textContent = finished ? 'All of it' : count ? `${count} thing${count > 1 ? 's' : ''}` : 'Nothing yet';
      const b = $('finish'); b.setAttribute('aria-pressed', String(!!finished)); b.querySelector('span').textContent = finished ? 'Back to the drawing' : 'Finish the drawing'; b.querySelector('use').setAttribute('href', finished ? '#i-line' : '#i-finish');
    },
    compareKey(show) { $('compare-key').hidden = !show; $('compare').classList.toggle('held', show); },
    itemBar(info) { // {x, y, name, size, colour, move, swap, tint, turn} or null
      const b = $('itembar');
      app.classList.toggle('has-item', !!info);
      if (!info) { b.hidden = true; return; }
      if (b.hidden) b.dataset.t = String(performance.now());
      b.hidden = false;
      $('item-name').textContent = info.name;
      const r = $('stage').getBoundingClientRect(), w = b.offsetWidth || 420, hgt = b.offsetHeight || 54;
      b.style.left = Math.max(w / 2 + 8, Math.min(r.width - w / 2 - 8, info.x - r.left)) + 'px';
      b.style.top = Math.max(hgt + 86, Math.min(r.height - 8, info.y - r.top - 22)) + 'px';
      $('item-name').textContent = info.name; $('item-size').textContent = info.fit ? info.fit.text : Math.round(info.size * 100) + '%';
      { const d = b.querySelector('[data-act="dim"]'); d.hidden = !info.fit; if (info.fit) { d.textContent = info.fit.label; d.setAttribute('aria-label', `Size: ${info.fit.label}. Tap to choose another measure`); } b.querySelector('[data-act="buildin"]').hidden = !info.build; }
      const q = (a) => b.querySelector(`[data-act="${a}"]`);
      q('colour').hidden = !info.tint; q('turn-l').hidden = q('turn-r').hidden = !info.turn; q('ask').hidden = !info.ask; q('move').hidden = q('copy').hidden = b.querySelector('.size').hidden = !info.loose; q('restore').hidden = !info.restore; q('restore').setAttribute('aria-pressed', String(!!info.restoring));
      q('colour').setAttribute('aria-pressed', String(!!info.colour)); q('swap').setAttribute('aria-pressed', String(!!info.swap)); q('move').setAttribute('aria-pressed', String(!!info.move));
    },

    /* ---- tray contents ---- */
    showFinishes(d) {
      clear();
      if (!d.sid) {
        head('Finishes', 'Tap a wall, a floor, a counter or the siding, or start with one of these');
        const slips = el('div', { cls: 'slips', role: 'group', 'aria-label': 'Start with' }, (d.starts || []).map((s) => el('button', { type: 'button', cls: 'slip', text: s.label, onclick: s.tap })));
        body.append(el('div', { cls: 'lead' }, [el('p', { text: 'Tap a wall, a floor, a counter or the siding. Or start with:' }), slips, ...(d.built && d.built.length ? [el('p', { text: 'Or swap what is built in:' }), el('div', { cls: 'slips', role: 'group', 'aria-label': 'Built in here' }, d.built.filter((s, i, all) => all.findIndex((q) => q.label === s.label) === i).map((s) => el('button', { type: 'button', cls: 'slip', text: s.label, onclick: s.tap })))] : [])]));
        if (d.recent.length) { body.append(el('span', { cls: 'group', text: 'Used lately' })); for (const o of d.recent) body.append(card(o)); }
        if (d.popular && d.popular.length) { body.append(el('span', { cls: 'group', text: d.popularLabel || 'Try on these walls' })); for (const o of d.popular) body.append(card(o)); }
        return;
      }
      head(`Samples for ${d.label}`, d.options.length ? 'Tap a sample, or drag it onto any surface' : 'Pick any color for this');
      if (d.scopes) tools.append(seg('Where the sample goes', d.scopes, d.scope, on.scope));
      const inp = el('input', { type: 'color', value: d.custom || '#c4432b', 'aria-label': 'Custom color' });
      inp.addEventListener('change', () => on.custom(inp.value));
      tools.append(el('label', { cls: 'pill' }, [inp, el('span', { text: 'Any color' })]));
      if (d.patterns) {
        const sel = el('select', { cls: 'pill', 'aria-label': 'Pattern on this wall' }, d.patterns.map(([v, t]) => el('option', { value: v, text: v ? t : 'No pattern', selected: v === (d.pattern || '') })));
        sel.addEventListener('change', () => on.pattern(sel.value));
        tools.append(sel);
      }
      if (d.changed) tools.append(pill('Reset', on.resetSurface));
      if (d.ask) tools.append(pill('Ask AI', d.ask));
      hintScroll(tools);
      let group = null;
      for (const o of d.options) { if (o.group !== group) { group = o.group; if (group) body.append(el('span', { cls: 'group', text: group })); } body.append(card(o)); }
      if (d.recent.length) { body.append(el('span', { cls: 'group', text: 'Used lately' })); for (const o of d.recent) body.append(card(o)); }
      const cur = body.querySelector('[aria-pressed="true"]'); if (cur && cur.offsetLeft > body.clientWidth - 100) body.scrollLeft = cur.offsetLeft - 60;
    },
    showItems(d) { // {title, sub, cats, cat, query, items:[{label, sub, thumb, group, tap, drag}], done}
      clear('grid');
      head(d.title, d.sub);
      if (d.ask) tools.append(pill('Ask AI', d.ask));
      if (d.done) tools.append(pill('Done', d.done));
      if (d.styles) {
        const st = el('select', { cls: 'pill', 'aria-label': 'Style' }, [...d.styles, ['', 'Any style']].map(([v, t]) => el('option', { value: v, text: t, selected: v === (d.style || '') })));
        st.addEventListener('change', () => on.style(st.value));
        tools.append(st);
      }
      ui.setRestyle(d.restyle);
      if (d.cats) {
        const sel = el('select', { cls: 'pill', 'aria-label': 'Kind' }, [el('option', { value: '', text: 'All kinds' }), ...d.cats.map((c) => el('option', { value: c, text: c, selected: c === d.cat }))]);
        sel.addEventListener('change', () => on.category(sel.value));
        const s = el('input', { type: 'search', placeholder: 'Search', value: d.query || '', 'aria-label': 'Search things' });
        s.addEventListener('input', () => on.search(s.value));
        tools.append(sel, s);
      }
      hintScroll(tools);
      if (!d.items.length && d.empty) message(d.empty); else ui.fillItems(d.items, d.query);
    },
    /** put back: {title, sub, scopes, scope, onScope, cards:[{label, sub, count, tap}], empty, done} */
    showRestore(d) {
      const act = document.activeElement, keep = act && $('tray').contains(act) ? act.textContent : '';
      clear('putback'); head(d.title, d.sub);
      tools.append(seg('What to put back', d.scopes, d.scope, d.onScope), pill('Done', d.done)); hintScroll(tools);
      for (const c of d.cards) body.append(el('button', { type: 'button', cls: 'put', onclick: c.tap }, [el('b', { text: c.label }), el('span', { text: c.sub }), el('small', { text: c.count })]));
      if (!d.cards.length) message(d.empty);
      if (keep) { const b = [...$('tray').querySelectorAll('button')].find((n) => n.textContent === keep) || tools.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
    },
    /** d: {text, title, tap} or null */
    setRestyle(d) {
      let b = $('restyle');
      if (!d) { if (b) b.remove(); return; }
      if (!b) { b = el('button', { type: 'button', id: 'restyle', cls: 'pill primary' }); const st = tools.querySelector('select[aria-label="Style"]'); if (st) st.after(b); else tools.append(b); }
      b.textContent = d.text; b.title = d.title; b.setAttribute('aria-label', d.title); b.onclick = d.tap;
    },
    fillItems(items, query) {
      body.replaceChildren(); body.classList.remove('message');
      if (!items.length) { message(query ? `Nothing matches “${query}”. Try another word.` : 'Nothing here yet.'); return; }
      let group = null;
      for (const o of items) { if (o.group !== group) { group = o.group; if (group) body.append(el('span', { cls: 'group', text: group })); } body.append(card(o)); }
    },
    showColour(d) { // {label, parts:[{name, label, value}], done, reset, pick(name, hex)}
      clear();
      head(`Colors of ${d.label}`, 'Pick a part, then a color');
      if (d.whole) tools.append(pill(d.whole.label, d.whole.tap)); tools.append(pill('Reset colors', d.reset), pill('Done', d.done)); hintScroll(tools);
      for (const p of d.parts) {
        body.append(el('span', { cls: 'group', text: p.label }));
        const pal = el('div', { cls: 'palette', role: 'group', 'aria-label': p.label });
        for (const hex of PALETTE) { const b = el('button', { type: 'button', cls: 'dot', 'aria-label': `${p.label} ${hex}`, 'aria-pressed': String((p.value || '').toLowerCase() === hex), onclick: () => d.pick(p.name, hex) }); b.style.backgroundColor = hex; pal.append(b); }
        const inp = el('input', { type: 'color', value: p.value || '#888888', 'aria-label': `${p.label}, any color` });
        inp.addEventListener('change', () => d.pick(p.name, inp.value));
        pal.append(el('label', { cls: 'dot custom', title: 'Any color' }, inp));
        body.append(pal);
      }
    },
    showLamps(d) { // {view, groups:[{id,label,on,level,count}], warmth}
      clear();
      head('Lamps', d.view === 'switches' ? 'Switch rooms on and off, dim them, make them warmer' : 'Tap a lamp to add it, or drag it into the room');
      tools.append(seg('Lamps', [['switches', 'Switches'], ['add', 'Add a lamp']], d.view, on.lampView));
      if (d.view !== 'switches') return false;
      tools.append(check('Come on at dusk', d.auto, (v) => on.autoLamps(v)), pill('All on', () => on.allLamps(true)), pill('All off', () => on.allLamps(false)));
      body.classList.add('lamps'); hintScroll(tools);
      const w = el('input', { type: 'range', min: 0, max: 100, value: Math.round(d.warmth * 100), 'aria-label': 'Warmth of all lamps' });
      w.addEventListener('input', () => on.warmth(w.value / 100, false)); w.addEventListener('change', () => on.warmth(w.value / 100, true));
      const first = el('div', { cls: 'switch' }, [el('b', { text: 'All lamps' }), el('span', { text: 'Cool to warm' }), el('label', {}, [el('span', { text: 'Warmth' }), w])]);
      body.append(first);
      for (const g of d.groups) {
        const tog = el('button', { type: 'button', cls: 'tog', text: g.on ? 'On' : 'Off', 'aria-pressed': String(g.on), 'aria-label': `${g.label} lamps`, onclick: () => on.lamp(g.id, { on: !g.on }, true) });
        const r = el('input', { type: 'range', min: 5, max: 100, value: Math.round(g.level * 100), 'aria-label': `${g.label} dimmer` });
        r.addEventListener('input', () => on.lamp(g.id, { level: r.value / 100, on: true }, false)); r.addEventListener('change', () => on.lamp(g.id, { level: r.value / 100, on: true }, true));
        body.append(el('div', { cls: 'switch', 'data-group': g.id }, [el('b', { text: g.label }), tog, el('label', {}, [el('span', { text: 'Dimmer' }), r])]));
      }
      return true;
    },
    /** d: {hour, month, rise, set, path:[[hour, el]], text} */
    showTime(d) {
      clear('time');
      const H = 150, hz = 104; let W = 1000, put = () => {};
      const a = svg('svg', { class: 'arc', role: 'slider', tabindex: '0', 'aria-label': 'Time of day', 'aria-valuemin': '0', 'aria-valuemax': '24', 'aria-valuenow': d.hour.toFixed(2), 'aria-valuetext': clock(d.hour) });
      const X = (h) => 30 + (h / 24) * (W - 60), Y = (e) => hz - (e / 90) * (hz - 10);
      let now = [d.hour, d.el];
      const draw = () => {
        const r = a.getBoundingClientRect(); if (r.width < 10 || r.height < 10) return;
        W = Math.round(H * r.width / r.height); a.setAttribute('viewBox', `0 0 ${W} ${H}`); a.replaceChildren();
        const k = H / r.height; a.style.setProperty('--k', k.toFixed(3));
        const pts = d.path.map(([h, e]) => `${X(h).toFixed(1)},${Y(Math.max(e, -38)).toFixed(1)}`);
        const iR = d.path.findIndex(([h]) => h >= d.rise), iS = d.path.findIndex(([h]) => h >= d.set);
        a.append(svg('polyline', { class: 'night', points: pts.slice(0, iR + 1).join(' ') }), svg('polyline', { class: 'night', points: pts.slice(iS - 1).join(' ') }), svg('line', { class: 'horizon', x1: 0, x2: W, y1: hz, y2: hz }),
          svg('polyline', { class: 'day', points: [`${X(d.rise).toFixed(1)},${hz}`, ...pts.slice(iR, iS), `${X(d.set).toFixed(1)},${hz}`].join(' ') }));
        const wide = r.width > 520;
        for (const [h, t] of [[d.rise, clock(d.rise)], [d.set, clock(d.set)]]) { const tx = svg('text', { x: X(h), y: hz + 6 + 13 * k }); tx.textContent = t; a.append(tx); }
        for (const [h, t] of wide ? [[3, '3 am'], [9, '9 am'], [12, 'noon'], [15, '3 pm'], [23, '11 pm']] : [[12, 'noon']]) if (Math.abs(h - d.rise) > 1.6 && Math.abs(h - d.set) > 1.6) { const tx = svg('text', { x: X(h), y: hz + 6 + 13 * k, opacity: '.75' }); tx.textContent = t; a.append(tx); }
        const halo = svg('circle', { class: 'halo', r: 19 * k }), sun = svg('circle', { class: 'sun', r: 11 * k });
        a.append(halo, sun);
        put = (hour, elv) => { now = [hour, elv]; for (const c of [halo, sun]) { c.setAttribute('cx', X(hour)); c.setAttribute('cy', Y(Math.max(elv, -38))); } sun.classList.toggle('down', elv < 0); a.setAttribute('aria-valuenow', hour.toFixed(2)); a.setAttribute('aria-valuetext', clock(hour)); };
        put(now[0], now[1]);
      };
      if (ui.arcObserver) ui.arcObserver.disconnect();
      ui.arcObserver = new ResizeObserver(draw); ui.arcObserver.observe(a);
      const hourAt = (e) => { const r = a.getBoundingClientRect(); return Math.max(0, Math.min(23.98, (((e.clientX - r.left) / r.width) * W - 30) / (W - 60) * 24)); };
      let drag = false;
      a.addEventListener('pointerdown', (e) => { drag = true; a.setPointerCapture(e.pointerId); on.hour(Math.round(hourAt(e) * 12) / 12, false); e.preventDefault(); });
      a.addEventListener('pointermove', (e) => { if (drag) on.hour(Math.round(hourAt(e) * 12) / 12, false); });
      const up = () => { if (drag) { drag = false; on.hour(null, true); } };
      a.addEventListener('pointerup', up); a.addEventListener('pointercancel', up);
      a.addEventListener('keydown', (e) => { const k = { ArrowLeft: -0.25, ArrowRight: 0.25, ArrowDown: -1, ArrowUp: 1, PageDown: -3, PageUp: 3 }[e.key]; if (k) { on.hour('+' + k, true); e.preventDefault(); e.stopPropagation(); } });
      const months = el('div', { cls: 'months', role: 'group', 'aria-label': 'Month' }, MONTHS.map((m, i) => el('button', { type: 'button', text: m, 'aria-label': MONTH_NAMES[i], 'aria-pressed': String(i + 1 === d.month), onclick: () => on.month(i + 1) })));
      const presets = el('div', { cls: 'presets', role: 'group', 'aria-label': 'Jump to' }, [['morning', 'Morning'], ['noon', 'Noon'], ['golden', 'Golden hour'], ['dusk', 'Dusk'], ['night', 'Night'], ['now', 'Now']].map(([k, t]) => el('button', { type: 'button', text: t, onclick: () => on.preset(k) })));
      const play = el('button', { type: 'button', cls: 'play', id: 'play-day', 'aria-pressed': String(!!d.playing) }, [icon(d.playing ? 'pause' : 'play'), el('span', { text: d.playing ? 'Pause' : 'Play the day' })]);
      play.addEventListener('click', () => on.playDay());
      presets.append(play);
      tools.append(check('Lamps come on at dusk', d.auto, (v) => on.autoLamps(v)));
      body.append(el('div', { id: 'sunpath' }, [a, presets, months]));
      ui.timeLive = { put: (h, e) => put(h, e), months }; requestAnimationFrame(draw);
      ui.timeText(d);
    },
    timeText(d) { head(clock(d.hour), d.text); if (ui.timeLive && $('sunpath')) { ui.timeLive.put(d.hour, d.el); } },

    /* ---- panels ---- */
    panel(id, open) {
      
      for (const p of ['rooms', 'designs', 'help']) { const show = p === id && open; $(p).hidden = !show; const btn = $(p === 'help' ? 'help-btn' : p + '-btn'); btn.setAttribute('aria-expanded', String(show)); }
      if (open) { const f = $(id).querySelector('input, [data-close]'); if (f) f.focus({ preventScroll: true }); }
    },
    openPanel() { return ['rooms', 'designs', 'help'].find((p) => !$(p).hidden) || null; },
    showRooms(d) { // {floor, rooms:[{slug,label,poly,centre,here}], spots:[{name}], lot, hard:[poly], foot}
      for (const b of $('rooms-floor').querySelectorAll('button')) b.setAttribute('aria-pressed', String(+b.dataset.floor === d.floor));
      const path = (poly) => 'M' + poly.map(([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`).join('L') + 'Z';
      const [x0, y0, x1, y1] = d.box;
      const s = svg('svg', { viewBox: `${x0} ${-y1} ${x1 - x0} ${y1 - y0}`, role: 'group', 'aria-label': 'Plan' });
      if (d.lot) s.append(svg('path', { class: 'lot', d: path(d.lot) }));
      for (const h of d.hard || []) s.append(svg('path', { class: 'hard', d: path(h) }));
      if (d.foot) s.append(svg('path', { class: 'foot', d: path(d.foot) }));
      for (const r of d.rooms) {
        const a = svg('a', { href: '#', role: 'button', 'aria-label': r.label }, [svg('path', { class: 'room' + (r.here ? ' here' : ''), d: path(r.poly) })]);
        if (r.area > 45) { const words = r.short.split(' '); const t = svg('text', { x: r.centre[0], y: -r.centre[1] + (words.length > 1 ? -0.6 : 0.8) }); words.forEach((w, i) => { const ts = svg('tspan', { x: r.centre[0], dy: i ? 2.5 : 0 }); ts.textContent = w; t.append(ts); }); a.append(t); }
        a.addEventListener('click', (e) => { e.preventDefault(); on.room(r); });
        s.append(a);
      }
      $('rooms-plan').replaceChildren(s);
      $('rooms-list').replaceChildren(...d.spots.map((sp) => el('li', {}, el('button', { type: 'button', text: sp.name, onclick: () => on.spot(sp) }))));
    },
    showDesigns(list, currentId) {
      $('design-empty').hidden = list.length > 0;
      $('design-list').replaceChildren(...list.map((d) => {
        const img = d.thumb ? el('img', { alt: '', src: d.thumb }) : el('span', { cls: 'nothumb' });
        const act = (text, fn, label) => el('button', { type: 'button', text, 'aria-label': `${label || text} ${d.name}`, onclick: () => fn(d) });
        return el('li', {}, [img, el('div', {}, [el('b', { text: d.name + (d.id === currentId ? ' (open)' : '') }), el('br'), el('small', { text: new Date(d.updatedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) })]),
          el('div', { cls: 'acts' }, [act('Open', on.openDesign), act('Save over', on.updateDesign), act('Rename', on.renameDesign), act('Copy', on.copyDesign, 'Duplicate'), act('Delete', on.deleteDesign)])]);
      }));
    },
    /* ---- asking the AI: a note pad on the tray, the answer as a note, what was laid out as samples ---- */
    showAsk(d) {
      const old = $('ask-q'), draft = d.draft !== undefined ? d.draft : old ? old.value : '', hadFocus = old && document.activeElement === old, wasAsk = body.classList.contains('ask'), scroll = wasAsk ? body.scrollLeft : 0, scrollT = wasAsk ? body.scrollTop : 0;
      // rebuilding must not drop a keyboard user's place: the control with the same name gets the focus back
      const act = document.activeElement, inTray = act && act !== old && $('tray').contains(act) && act.matches('button, select, input'), FOC = 'button:not([disabled]), select, input:not([type="file"])';
      const nameOf = (n) => (n.classList.contains('idea') ? 'idea:' + n.querySelector('b').textContent : n.closest('.point') ? 'point:' + n.closest('.point').querySelector('p').textContent.slice(0, 40) : (n.getAttribute('aria-label') || n.textContent || '').trim());
      const was = inTray ? { name: nameOf(act), i: [...$('tray').querySelectorAll(FOC)].indexOf(act) } : null;
      clear('ask');
      head('Ask AI', d.sub);
      $('tray-sub').classList.toggle('keep', !!d.first);
      if (d.tools) { for (const t of d.tools) tools.append(pill(t.label, t.tap, t.disabled ? { disabled: true } : {})); hintScroll(tools); }
      const q = el('textarea', { id: 'ask-q', rows: 2, maxLength: 600, placeholder: d.placeholder || 'Make this room warmer', value: draft, 'aria-label': 'Ask the AI to change something', disabled: d.status !== 'ready' && d.status !== 'checking' });
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } e.stopPropagation(); });
      q.addEventListener('paste', (e) => { const f = [...(e.clipboardData ? e.clipboardData.files : [])].filter((x) => /^image\//.test(x.type)); if (f.length && d.canPhoto) { e.preventDefault(); on.askPhoto(f); } });
      const go = el('button', { type: 'submit', cls: 'go' + (d.busy ? ' stop' : ''), id: 'ask-go' }, d.busy ? [icon('stop'), el('span', { text: 'Stop' })] : [el('span', { text: 'Ask' })]);
      const row = el('div', { cls: 'row' });
      if (d.canPhoto) {
        const file = el('input', { type: 'file', accept: 'image/*', multiple: true, id: 'ask-file', 'aria-label': 'Add a photo to match' });
        file.addEventListener('change', () => { const f = [...file.files]; file.value = ''; if (f.length) on.askPhoto(f); });
        row.append(el('label', { cls: 'tool', title: 'Add a photo to match' }, [file, icon('photo'), el('span', { text: 'Photo' })]));
      }
      if (d.canVoice) row.append(el('button', { type: 'button', cls: 'tool' + (d.listening ? ' on' : ''), id: 'ask-mic', 'aria-pressed': String(!!d.listening), 'aria-label': d.listening ? 'Stop listening' : 'Speak instead of typing', onclick: () => on.askMic() }, [icon('mic'), el('span', { text: d.listening ? 'Listening' : 'Speak' })]));
      row.append(el('span', { cls: 'flex' }), go);
      const chips = el('div', { cls: 'chips' });
      if (d.about) chips.append(el('span', { cls: 'about' }, [el('span', { text: 'About: ' + d.about }), el('button', { type: 'button', 'aria-label': 'Not about this', onclick: () => on.askAbout(null) }, icon('close'))]));
      for (const [i, ph] of (d.photos || []).entries()) { const im = el('img', { alt: `Photo ${i + 1} to match`, src: ph.thumb }); chips.append(el('span', { cls: 'pic' }, [im, el('button', { type: 'button', 'aria-label': `Remove photo ${i + 1}`, onclick: () => on.askPhotoRemove(i) }, icon('close'))])); }
      const form = el('form', { cls: 'pad', id: 'ask-form' }, [chips.childNodes.length ? chips : null, q, row]);
      form.addEventListener('submit', (e) => { e.preventDefault(); if (d.busy) on.askStop(); else { const t = q.value.trim(); if (t) on.askSend(t); else q.focus(); } });
      form.addEventListener('dragover', (e) => { if (d.canPhoto) { e.preventDefault(); form.classList.add('drop'); } });
      form.addEventListener('dragleave', () => form.classList.remove('drop'));
      form.addEventListener('drop', (e) => { form.classList.remove('drop'); const f = [...(e.dataTransfer ? e.dataTransfer.files : [])].filter((x) => /^image\//.test(x.type)); if (f.length && d.canPhoto) { e.preventDefault(); on.askPhoto(f); } });
      body.append(form);
      if (d.note) {
        const text = el('p', { id: 'ask-text', text: d.note.text || '' }), work = el('p', { cls: 'work', id: 'ask-work', text: d.note.work || '' }), size = (d.note.text || '').length;
        more = el('button', { type: 'button', cls: 'more', id: 'ask-more', onclick: () => { text.scrollTop = more.classList.contains('end') ? 0 : text.scrollTop + Math.max(text.clientHeight - lineOf(text), lineOf(text)); } }, [el('span', { text: 'More of this answer' }), icon('down')]);
        restOnLine(text);
        const acts = el('div', { cls: 'row wrap' }, (d.note.acts || []).map((a) => el('button', { type: 'button', text: a.label, onclick: a.tap })));
        body.append(el('article', { cls: 'note' + (d.note.error ? ' err' : '') + (d.busy ? ' busy' : '') + ((d.note.acts || []).length > 2 ? ' wide' : '') + (size > 240 ? ' long' : '') + (work.textContent.length > 60 ? ' tell' : ''), id: 'ask-note', role: 'status', 'aria-live': 'polite', 'aria-busy': String(!!d.busy) }, [el('b', { text: d.note.who || 'AI' }), text, work, acts.childNodes.length ? acts : null]));
      } else if (d.suggestions && d.suggestions.length) {
        body.append(el('div', { cls: 'slips', role: 'group', 'aria-label': 'Things to ask' }, d.suggestions.map((t) => el('button', { type: 'button', cls: 'slip', text: t, onclick: () => on.askSuggest(t) }))));
      }
      if (d.laid && d.laid.length) { body.append(el('span', { cls: 'group', text: 'Laid on your tray' })); for (const o of d.laid) body.append(card(o)); }
      for (const [i, idea] of (d.ideas || []).entries()) {
        const img = el('img', { alt: '', src: idea.img });
        const b = el('button', { type: 'button', cls: 'idea', 'aria-pressed': String(!!idea.on), 'aria-label': `${idea.name}. ${idea.why} ${idea.on ? 'On now; tap to take it off.' : 'Tap to try it.'}`, onclick: idea.tap }, [img, el('span', { cls: 'cap' }, [el('b', { text: idea.name }), el('small', { text: idea.why })])]);
        const wrap = el('div', { cls: 'idea-wrap' }, [b, idea.on ? el('button', { type: 'button', cls: 'keep', text: 'Keep', onclick: idea.keep }) : null]);
        if (i === 0) body.append(el('span', { cls: 'group', text: d.ideasLabel || 'Three ideas' }));
        body.append(wrap);
      }
      if (d.opinion) {
        body.append(el('span', { cls: 'group', text: 'Second opinion' }));
        for (const pt of d.opinion.points) body.append(el('article', { cls: 'point' }, [el('b', { text: pt.about[0].toUpperCase() + pt.about.slice(1) }), el('p', { text: pt.says }), pt.has ? el('button', { type: 'button', 'aria-pressed': String(!!pt.on), text: pt.on ? 'Take it off' : pt.fix, onclick: pt.tap }) : null]));
      }
      if (hadFocus || d.focus) { const n = $('ask-q'); n.focus({ preventScroll: true }); n.setSelectionRange(n.value.length, n.value.length); }
      else if (was) { const all = [...$('tray').querySelectorAll(FOC)], n = all.find((x) => nameOf(x) === was.name) || (was.name.startsWith('idea:') || was.name.startsWith('point:') ? null : all[Math.min(was.i, all.length - 1)]) || $('ask-q'); if (n) n.focus({ preventScroll: true }); }
      fitNote();
      if (!d.rewind) { if (scroll) body.scrollLeft = scroll; if (scrollT) body.scrollTop = scrollT; }
      if (d.reveal) requestAnimationFrame(() => { const n = body.querySelector(d.reveal); if (n) n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    },
    /** streaming: only the words change */
    askText(text, work) { const t = $('ask-text'); const w = $('ask-work'); if (w && work !== undefined) w.textContent = work; if (t && text !== undefined) t.textContent = text; if (t) fitNote(); },
    askDraft(text) { const q = $('ask-q'); if (q) q.value = text; },
    /** a note that arrived from the chat */
    /** d: {lines:[{text, sub, find}], onCopy, onSave} ; find(node) asks for products */
    showShop(d) {
      $('shop-empty').hidden = d.lines.length > 0; $('shop-acts').hidden = $('shop-note').hidden = !d.lines.length;
      $('shop-list').replaceChildren(...d.lines.map((l) => {
        const out = el('div', { cls: 'finds', hidden: true, role: 'status', 'aria-live': 'polite' });
        const li = el('li', {}, [el('div', {}, [el('b', { text: l.text }), l.sub ? el('small', { text: l.sub }) : null]), l.find ? el('button', { type: 'button', text: 'Find products like this', onclick: (e) => l.find(out, e.currentTarget) }) : null, out]);
        return li;
      }));
      $('shop-copy').onclick = d.onCopy; $('shop-save').onclick = d.onSave;
    },
    /** results of a product search: plain text and https links only */
    showFinds(node, r) {
      node.hidden = false; node.replaceChildren();
      if (r.busy) { node.append(el('p', { cls: 'work', text: 'Searching the shops' })); return; }
      if (r.error) { node.append(el('p', { text: r.error })); return; }
      node.append(el('p', { cls: 'pre', text: r.text || 'Nothing close was found.' }));
      if (r.sources && r.sources.length) node.append(el('ul', {}, r.sources.map((s) => el('li', {}, el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', text: s.title })))));
    },
    hintScroll,
    showPicture(url) { $('shot-img').src = url; $('shot').hidden = false; $('shot-close').focus(); },
  };
  $('shot-close').addEventListener('click', () => { $('shot').hidden = true; $('shot-img').removeAttribute('src'); });
  return ui;
}
