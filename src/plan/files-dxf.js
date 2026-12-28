/* DXF drawings (a small reader of our own) as plan pictures with real sizes, and the plain facts of an IFC building model. */
import { Plain, sheet, free, decode, r1, clamp, feetInches } from './files-util.js';

/** feet for one drawing unit, by $INSUNITS */
const UNIT = { 1: 1 / 12, 2: 1, 3: 5280, 4: 1 / 304.8, 5: 1 / 30.48, 6: 3.28084, 7: 3280.84, 8: 1 / 12e6, 9: 1 / 12e3, 10: 3, 13: 3.28084e-6, 14: 0.328084, 15: 32.8084, 21: 1 };
const UNIT_NAME = { 1: 'inches', 2: 'feet', 4: 'millimeters', 5: 'centimeters', 6: 'meters', 10: 'yards', 14: 'decimeters' };
const MOST = 1.2e6;

async function pairsOf(ctx, text) {
  // [code, value] pairs in two arrays; walks the text by hand so that a large file needs no array of all its lines
  const code = [], val = []; let p = 0, n = 0; const L = text.length;
  const line = () => { let e = text.indexOf('\n', p); if (e < 0) e = L; const s = text.slice(p, e > p && text.charCodeAt(e - 1) === 13 ? e - 1 : e); p = e + 1; return s; };
  if (text.indexOf('\n') < 0) text = text.replace(/\r/g, '\n'); while (p < L) { const c = parseInt(line(), 10); if (p > L && !(c >= 0)) break; const v = line(); if (Number.isNaN(c)) continue; code.push(c); val.push(c < 10 && c !== 5 ? v.trim() : v.trim()); if (!(++n & 8191)) await ctx.tick(); if (n > 24e6) break; } return { code, val };
}
const plainMText = (s) => s.replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\S([^;^/#]*)[\^/#]([^;]*);/g, '$1/$2').replace(/\\[ACcFfHhQTWp][^;\\]*;/g, '').replace(/\\[Pn]/g, '\n').replace(/\\~/g, ' ').replace(/\\[LlOoKk]/g, '').replace(/[{}]/g, '').replace(/\\\\/g, '\\');
const codes = (s) => s.replace(/%%c/gi, 'Ø').replace(/%%d/gi, '°').replace(/%%p/gi, '±').replace(/%%[uok]/gi, '').replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n)).replace(/\^I/g, ' ');

export async function readDxf(ctx, blob, name) {
  const raw = new Uint8Array(await blob.arrayBuffer()), head = String.fromCharCode(...raw.subarray(0, 18)); if (head === 'AutoCAD Binary DXF') throw new Plain('This is a binary DXF, and only the text kind can be read here.', 'In the CAD program choose Save As, DXF, and in the options pick ASCII, or plot it to PDF.');
  ctx.step(`Reading the drawing ${name}`, 0.1); const { code, val } = await pairsOf(ctx, decode(raw)), n = code.length; if (!val.includes('ENTITIES')) throw new Plain('The DXF drawing is damaged or empty.', 'Save it again as ASCII DXF, or plot it to PDF.');
  const vars = {}, layers = {}, blocks = { __proto__: null }, ents = []; let i = 0;
  const group = () => { const g = { t: val[i], v: {}, xs: null, ys: null, bs: null, s: null }; i++; for (; i < n && code[i] !== 0; i++) { const c = code[i], v = val[i]; if (c === 10) (g.xs ||= []).push(+v); else if (c === 20) (g.ys ||= []).push(+v); else if (c === 42 && g.t === 'LWPOLYLINE') (g.bs ||= {})[g.xs ? g.xs.length - 1 : 0] = +v; else if (c === 3 && g.t === 'MTEXT') g.s = (g.s || '') + v; else if (c === 40 && g.t === 'SPLINE') continue; else if (c === 11 && g.t === 'SPLINE') (g.fx ||= []).push(+v); else if (c === 21 && g.t === 'SPLINE') (g.fy ||= []).push(+v); else if (c === 67 || !(c in g.v)) g.v[c] = v; } return g; };
  const list = async (into, end) => { let poly = null, k = 0; while (i < n && !(code[i] === 0 && end.includes(val[i]))) { if (code[i] !== 0) { i++; continue; } const g = group(); if (!(++k & 1023)) await ctx.tick(); if (g.t === 'POLYLINE') { poly = g; g.pts = []; into.push(g); } else if (g.t === 'VERTEX') { if (poly && g.xs && !(+g.v[70] & 16 && +poly.v[70] & 6)) poly.pts.push([g.xs[0], g.ys ? g.ys[0] : 0, +g.v[42] || 0]); } else if (g.t === 'SEQEND') poly = null; else into.push(g); } };
  while (i < n) {
    if (code[i] !== 0 || val[i] !== 'SECTION') { i++; continue; } i++; const sec = val[i++];
    if (sec === 'HEADER') { let k = ''; while (i < n && code[i] !== 0) { if (code[i] === 9) k = val[i]; else if (k && !(k in vars)) vars[k] = val[i]; i++; } }
    else if (sec === 'TABLES') { while (i < n && !(code[i] === 0 && val[i] === 'ENDSEC')) { if (code[i] === 0 && val[i] === 'LAYER') { const g = group(); if (g.v[2]) layers[g.v[2]] = { off: +g.v[62] < 0 || !!(+g.v[70] & 1), color: Math.abs(+g.v[62] || 7) }; } else i++; } }
    else if (sec === 'BLOCKS') { while (i < n && !(code[i] === 0 && val[i] === 'ENDSEC')) { if (code[i] === 0 && val[i] === 'BLOCK') { const g = group(), b = { x: g.xs ? g.xs[0] : 0, y: g.ys ? g.ys[0] : 0, list: [] }; await list(b.list, ['ENDBLK', 'ENDSEC']); if (g.v[2]) blocks[g.v[2]] = b; } else i++; } }
    else if (sec === 'ENTITIES') await list(ents, ['ENDSEC', 'EOF']);
  }
  // everything flat, in drawing units: segs [x1, y1, x2, y2, tone], texts
  const segs = [], texts = [], wall = /wall|wand|mur(?!al)|parede|a-wal/i; let count = 0, skipped = 0;
  const seg = (m, x1, y1, x2, y2, tone) => { const a = m[0] * x1 + m[2] * y1 + m[4], b = m[1] * x1 + m[3] * y1 + m[5], c = m[0] * x2 + m[2] * y2 + m[4], d = m[1] * x2 + m[3] * y2 + m[5]; if (Number.isFinite(a + b + c + d) && (a !== c || b !== d)) { if (count++ < MOST) segs.push(a, b, c, d, tone); } };
  const arc = (m, cx, cy, rx, ry, a0, a1, rot, tone) => { if (!(rx > 0)) return; const s = clamp(Math.ceil(Math.abs(a1 - a0) / 0.16), 2, 64), C = Math.cos(rot), S = Math.sin(rot), at = (t) => { const u = Math.cos(t) * rx, v = Math.sin(t) * ry; return [cx + u * C - v * S, cy + u * S + v * C]; }; let p = at(a0); for (let k = 1; k <= s; k++) { const q = at(a0 + (a1 - a0) * k / s); seg(m, ...p, ...q, tone); p = q; } };
  const bulge = (m, a, b, B, tone) => { if (!B || Math.abs(B) < 1e-4) return seg(m, a[0], a[1], b[0], b[1], tone); const th = 4 * Math.atan(B), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (!L) return undefined; const r = L / 2 / Math.sin(th / 2), h = r * Math.cos(th / 2), cx = (a[0] + b[0]) / 2 - dy / L * h, cy = (a[1] + b[1]) / 2 + dx / L * h, a0 = Math.atan2(a[1] - cy, a[0] - cx); return arc(m, cx, cy, Math.abs(r), Math.abs(r), a0, a0 + th, 0, tone); };
  const say = (m, x, y, h, rot, s, dim, side = 0) => { s = codes(s).trim(); if (!s || texts.length > 6000) return; const k = Math.hypot(m[0], m[1]) || 1; texts.push({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5], h: h * k, rot: rot + Math.atan2(m[1], m[0]), s, dim, side }); };
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]], RAD = Math.PI / 180;
  const draw = async (all, m, deep, up, dim) => {
    for (const e of all) {
      if (count > MOST) return; if (!(++skipped & 511)) await ctx.tick(); const v = e.v, layer = v[8] === '0' && up ? up : v[8] || '0', L = layers[layer]; if ((L && L.off) || v[67] === '1' || v[60] === '1') continue; const tone = dim ? 2 : wall.test(layer) ? 1 : 0;
      const M = v[230] !== undefined && +v[230] < 0 && !/^(LINE|MTEXT|DIMENSION|SPLINE|ELLIPSE|3DFACE)$/.test(e.t) ? mul(m, [-1, 0, 0, 1, 0, 0]) : m, x = e.xs ? e.xs[0] : 0, y = e.ys ? e.ys[0] : 0;
      switch (e.t) {
        case 'LINE': seg(M, x, y, +v[11], +v[21], tone); break;
        case 'LWPOLYLINE': { const p = (e.xs || []).map((q, k) => [q, e.ys ? e.ys[k] : 0]), k1 = +v[70] & 1 ? p.length : p.length - 1; for (let k = 0; k < k1; k++) bulge(M, p[k], p[(k + 1) % p.length], e.bs && e.bs[k], tone); break; }
        case 'POLYLINE': { const p = e.pts || [], k1 = +v[70] & 1 ? p.length : p.length - 1; for (let k = 0; k < k1; k++) bulge(M, p[k], p[(k + 1) % p.length], p[k][2], tone); break; }
        case 'ARC': { let a = +v[50] * RAD, b = +v[51] * RAD; if (b <= a) b += 2 * Math.PI; arc(M, x, y, +v[40], +v[40], a, b, 0, tone); break; }
        case 'CIRCLE': arc(M, x, y, +v[40], +v[40], 0, 2 * Math.PI, 0, tone); break;
        case 'ELLIPSE': { const r = Math.hypot(+v[11], +v[21]); let a = +(v[41] ?? 0), b = +(v[42] ?? 2 * Math.PI); if (b <= a) b += 2 * Math.PI; arc(M, x, y, r, r * (+v[40] || 1), a, b, Math.atan2(+v[21], +v[11]), tone); break; }
        case 'SPLINE': { const X = e.fx || e.xs || [], Y = e.fy || e.ys || []; for (let k = 1; k < X.length; k++) seg(M, X[k - 1], Y[k - 1], X[k], Y[k], tone); break; }
        case 'SOLID': case 'TRACE': case '3DFACE': { const q = [[x, y], [+v[11], +v[21]], ...(e.t === '3DFACE' ? [[+v[12], +v[22]], [+(v[13] ?? v[12]), +(v[23] ?? v[22])]] : [[+(v[13] ?? v[12]), +(v[23] ?? v[22])], [+v[12], +v[22]]])]; for (let k = 0; k < 4; k++) seg(M, ...q[k], ...q[(k + 1) % 4], tone); break; }
        case 'TEXT': case 'ATTRIB': if (!(+v[70] & 1 && e.t === 'ATTRIB')) say(M, x, y, +v[40] || 1, (+v[50] || 0) * RAD, v[1] || '', dim); break;
        case 'MTEXT': say(M, x, y - (+v[71] <= 3 || !v[71] ? (+v[40] || 1) : 0), +v[40] || 1, v[11] !== undefined ? Math.atan2(+v[21], +v[11]) : (+v[50] || 0) * RAD, plainMText((e.s || '') + (v[1] || '')), dim, ((+v[71] || 1) - 1) % 3); break;
        case 'DIMENSION': { const b = v[2] && blocks[v[2]]; if (b && deep < 9) await draw(b.list, m, deep + 1, layer, true); else if (+v[42] > 0) say(m, +(v[11] ?? x), +(v[21] ?? y), 0, 0, v[1] && v[1] !== '<>' ? v[1] : r1(+v[42]) + '', true, 1); break; }
        case 'INSERT': { const b = blocks[v[2]]; if (!b || deep > 8) break; const r = (+v[50] || 0) * RAD, sx = +(v[41] ?? 1) || 1, sy = +(v[42] ?? 1) || 1, C = Math.cos(r), S = Math.sin(r), nc = clamp(+v[70] || 1, 1, 60), nr = clamp(+v[71] || 1, 1, 60);
          for (let a = 0; a < nc; a++) for (let q = 0; q < nr; q++) { const ox = a * (+v[44] || 0), oy = q * (+v[45] || 0); await draw(b.list, mul(M, mul([C, S, -S, C, x + ox * C - oy * S, y + ox * S + oy * C], [sx, 0, 0, sy, -b.x * sx, -b.y * sy])), deep + 1, layer, dim); } break; }
        default:
      }
    }
  };
  await draw(ents, [1, 0, 0, 1, 0, 0], 0, ''); if (!segs.length) throw new Plain('There is nothing drawn in the model space of this DXF.', 'Save the drawing with the plan in model space, or plot it to PDF.');
  if (count > MOST) ctx.problem(name, 'The drawing is very large, so part of it was left out.', 'Export only the layers with walls, doors and windows.');
  // drawings that stand apart (floors side by side, a stray point far away) become separate pictures
  const parts = split(segs).slice(0, 6), biggest = Math.max(...parts.map((p) => Math.max(p.box[2] - p.box[0], p.box[3] - p.box[1])));
  let units = +vars.$INSUNITS || 0, k = UNIT[units] || 0, sure = !!k; if (k && (biggest * k < 6 || biggest * k > 3000)) { k = 0; sure = false; }
  if (!k) { const metric = vars.$MEASUREMENT === '1', c = (metric ? [4, 6, 5, 1, 2] : [1, 2, 4, 6, 5]).map((u, r) => ({ u, s: Math.abs(Math.log(biggest * UNIT[u] / 62)) + r * 0.12 })).sort((a, b) => a.s - b.s)[0]; units = c.u; k = UNIT[units]; }
  const said = sure ? `Drawn in ${UNIT_NAME[units] || 'known units'}.` : `The file does not say its units; ${UNIT_NAME[units]} were assumed because the size then fits a house.`, words = [`Drawing ${name}. ${said}`]; let shown = 0;
  for (const p of parts) {
    await ctx.tick(); ctx.step(`Drawing ${name}`, 0.5 + shown / 14); const own = parts.length > 1 ? `${name}, drawing ${shown + 1}` : name, b = p.box.map((v) => v * k), pad = Math.max(b[2] - b[0], b[3] - b[1]) * 0.02 + 0.3, near = (t) => t.x * k > b[0] - pad * 4 && t.x * k < b[2] + pad * 4 && t.y * k > b[1] - pad * 4 && t.y * k < b[3] + pad * 4, T = texts.filter(near), box = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad], hasWalls = p.at.some((q) => segs[q + 4] === 1);
    const s = sheet(box, `${own} · ${r1(b[2] - b[0])} x ${r1(b[3] - b[1])} ft over all${sure ? '' : ' (units guessed)'}`, (g, X, Y, px) => {
      g.lineCap = 'round'; for (const [tone, color, w] of [[2, '#7d93ad', 1], [0, hasWalls ? '#5b6470' : '#1d232b', 1.3], [1, '#0b0f14', 2.4]]) { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); let c = 0; for (const q of p.at) { if (segs[q + 4] !== tone) continue; g.moveTo(X(segs[q] * k), Y(segs[q + 1] * k)); g.lineTo(X(segs[q + 2] * k), Y(segs[q + 3] * k)); if (++c % 20000 === 0) { g.stroke(); g.beginPath(); } } g.stroke(); }
      for (const t of T) { const size = clamp(t.h * k * px, 9, 42); g.save(); g.translate(X(t.x * k), Y(t.y * k)); g.rotate(-t.rot); g.font = `${size}px sans-serif`; g.textBaseline = 'alphabetic'; g.textAlign = ['left', 'center', 'right'][t.side]; g.fillStyle = t.dim ? '#40618a' : '#12519c'; t.s.split('\n').slice(0, 8).forEach((l, q) => g.fillText(l, 0, q * size * 1.3)); g.restore(); }
    });
    const walls = hasWalls ? box4(segs, p.at.filter((q) => segs[q + 4] === 1)).map((v) => v * k) : box4(segs, p.at.filter((q) => segs[q + 4] !== 2)).map((v) => v * k); await ctx.image(s.c, own, { drawn: true, kind: 'plan', worth: 104 - shown, keepBlank: true, feetPerSource: s.feetPerPixel, parts: false, note: `CAD drawing. ${said} Feet are marked along the edges from the lower left corner.` }); free(s.c);
    if (Number.isFinite(walls[0])) ctx.dim(own + (hasWalls ? ' (walls)' : ''), walls[2] - walls[0], walls[3] - walls[1]); shown++;
    if (T.length) words.push(`${own}: words and where they stand (feet from the lower left corner of the picture's grid):\n` + T.slice(0, 700).map((t) => `${t.s.replace(/\s*\n\s*/g, ' / ').slice(0, 160)} @ ${r1(t.x * k - box[0])}, ${r1(t.y * k - box[1])}`).join('\n'));
  }
  if (words.length > 1) ctx.text(name, words.join('\n\n'), 2);
}
const box4 = (s, at) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const q of at) { b[0] = Math.min(b[0], s[q], s[q + 2]); b[1] = Math.min(b[1], s[q + 1], s[q + 3]); b[2] = Math.max(b[2], s[q], s[q + 2]); b[3] = Math.max(b[3], s[q + 1], s[q + 3]); } return b; };
/** groups of lines with empty space between them, largest first: [{at: offsets of segments, box}] */
function split(s, at = null, deep = 0) {
  if (!at) { at = []; for (let q = 0; q < s.length; q += 5) at.push(q); } const b = box4(s, at), W = Math.max(b[2] - b[0], b[3] - b[1]); if (!(W > 0)) return [{ at, box: [b[0], b[1], b[0] + 1, b[1] + 1] }];
  const G = 160, c = W / (G - 1), grid = new Int32Array(G * G), of = (x, y) => Math.min(G - 1, Math.floor((y - b[1]) / c)) * G + Math.min(G - 1, Math.floor((x - b[0]) / c));
  for (const q of at) { const L = Math.hypot(s[q + 2] - s[q], s[q + 3] - s[q + 1]), m = Math.min(400, Math.ceil(L / c * 1.5)); for (let k = 0; k <= m; k++) grid[of(s[q] + (s[q + 2] - s[q]) * k / (m || 1), s[q + 1] + (s[q + 3] - s[q + 1]) * k / (m || 1))] = -1; }
  let id = 0; const R = 5; for (let k = 0; k < grid.length; k++) { if (grid[k] !== -1) continue; id++; const st = [k]; grid[k] = id; while (st.length) { const p = st.pop(), px = p % G, py = (p - px) / G; for (let y = Math.max(0, py - R); y <= Math.min(G - 1, py + R); y++) for (let x = Math.max(0, px - R); x <= Math.min(G - 1, px + R); x++) if (grid[y * G + x] === -1) { grid[y * G + x] = id; st.push(y * G + x); } } }
  if (id < 2) return [{ at, box: b }]; const g = Array.from({ length: id + 1 }, () => []); for (const q of at) g[grid[of(s[q], s[q + 1])]].push(q);
  const parts = []; for (const p of g.filter((q) => q.length).map((q) => ({ at: q, box: box4(s, q) })).sort((x, y) => y.at.length - x.at.length)) { const [x0, y0, x1, y1] = p.box, home = parts.find(({ box: q }) => x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]); if (home) { for (const q of p.at) home.at.push(q); home.box = [Math.min(x0, home.box[0]), Math.min(y0, home.box[1]), Math.max(x1, home.box[2]), Math.max(y1, home.box[3])]; } else parts.push(p); } // furniture inside a room belongs to it
  parts.sort((x, y) => y.at.length - x.at.length); const keep = parts.filter((p) => p.at.length >= Math.max(4, parts[0].at.length * 0.06)); if (keep.length > 8 && keep[0].at.length < at.length * 0.3) return [{ at, box: b }];
  return keep.flatMap((p) => (deep < 4 && Math.max(p.box[2] - p.box[0], p.box[3] - p.box[1]) < W * 0.12 ? split(s, p.at, deep + 1) : [p])).sort((x, y) => y.at.length - x.at.length);
}

/* ---------- IFC: names and sizes, no shapes ---------- */
export async function readIfc(ctx, text, name) {
  const str = (s) => (s && s[0] === "'" ? s.slice(1, -1).replace(/''/g, "'").replace(/\\X2\\([0-9A-F]+)\\X0\\/g, (_, h) => h.match(/.{4}/g).map((c) => String.fromCharCode(parseInt(c, 16))).join('')).replace(/\\X\\([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\S\\(.)/g, (_, c) => String.fromCharCode(c.charCodeAt(0) + 128)) : ''), args = (s) => { const o = []; let d = 0, q = false, a = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === "'") q = !q; else if (!q) { if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && !d) { o.push(s.slice(a, i).trim()); a = i + 1; } } } o.push(s.slice(a).trim()); return o; };
  const at = { __proto__: null }, re = /#(\d+)\s*=\s*(IFC(?:BUILDINGSTOREY|BUILDING|SPACE|DOOR|WINDOW|WALL|WALLSTANDARDCASE|STAIR|QUANTITYAREA|QUANTITYLENGTH|ELEMENTQUANTITY|RELDEFINESBYPROPERTIES|RELAGGREGATES|RELCONTAINEDINSPATIALSTRUCTURE|SIUNIT|CONVERSIONBASEDUNIT))\s*\(((?:[^';]|'(?:[^']|'')*')*)\)\s*;/gi; let m, c = 0;
  while ((m = re.exec(text))) { at[m[1]] = { t: m[2].toUpperCase(), a: args(m[3]) }; if (!(++c & 1023)) { ctx.step(`Reading the building model ${name}`, m.index / text.length); await ctx.tick(); } if (c > 400000) break; }
  const all = Object.entries(at).map(([id, e]) => ({ id, ...e })), of = (t) => all.filter((e) => e.t === t), refs = (s) => (String(s).match(/#(\d+)/g) || []).map((r) => r.slice(1));
  let k = 3.28084; for (const u of of('IFCSIUNIT')) if (/LENGTHUNIT/.test(u.a.join())) k = 3.28084 * ({ '.MILLI.': 0.001, '.CENTI.': 0.01, '.DECI.': 0.1 }[u.a[2]] || 1); for (const u of of('IFCCONVERSIONBASEDUNIT')) if (/LENGTHUNIT/.test(u.a.join())) k = /inch/i.test(u.a[2]) ? 1 / 12 : /foot|feet/i.test(u.a[2]) ? 1 : k;
  const home = {}, sizes = {}; for (const r of of('IFCRELAGGREGATES')) for (const q of refs(r.a[5])) home[q] = refs(r.a[4])[0]; for (const r of of('IFCRELCONTAINEDINSPATIALSTRUCTURE')) for (const q of refs(r.a[4])) home[q] = refs(r.a[5])[0];
  for (const r of of('IFCRELDEFINESBYPROPERTIES')) { const e = at[refs(r.a[5])[0]]; if (!e || e.t !== 'IFCELEMENTQUANTITY') continue; const s = refs(e.a[5]).map((q) => at[q]).filter(Boolean).map((q) => (q.t === 'IFCQUANTITYLENGTH' ? `${str(q.a[0])} ${r1(+q.a[3] * k)} ft` : `${str(q.a[0])} ${Math.round(+q.a[3] * 10.7639)} sq ft`)); for (const o of refs(r.a[4])) if (at[o] && at[o].t === 'IFCSPACE') sizes[o] = s.join(', '); }
  const storeys = of('IFCBUILDINGSTOREY').sort((a, b) => parseFloat(a.a[9]) - parseFloat(b.a[9])), spaces = of('IFCSPACE'), label = (e) => [...new Set([str(e.a[2]), str(e.a[7])].filter(Boolean))].join(' ') || 'unnamed', out = [`Building model ${name}. Only names and sizes are read from it, not the shape of the rooms.`];
  const line = (s) => `- ${label(s)}${sizes[s.id] ? `: ${sizes[s.id]}` : ''}`; for (const s of storeys) { out.push(`${str(s.a[2]) || 'Floor'}${Number.isFinite(parseFloat(s.a[9])) ? ` (${feetInches(parseFloat(s.a[9]) * k)} above zero)` : ''}`); const own = spaces.filter((q) => home[q.id] === s.id); own.slice(0, 200).forEach((q) => { out.push(line(q)); q.told = true; }); } const rest = spaces.filter((q) => !q.told); if (rest.length) out.push('Rooms', ...rest.slice(0, 300).map(line));
  for (const [t, w] of [['IFCDOOR', 'doors'], ['IFCWINDOW', 'windows']]) { const l = of(t); if (!l.length) continue; const n = new Map(); for (const e of l) { const h = parseFloat(e.a[8]) * k, b = parseFloat(e.a[9]) * k, s = h > 0 && b > 0 ? `${r1(b)} x ${r1(h)} ft` : 'size not given'; n.set(s, (n.get(s) || 0) + 1); } out.push(`${l.length} ${w}: ${[...n].slice(0, 30).map(([s, q]) => `${q} of ${s}`).join(', ')}`); }
  if (out.length < 2) throw new Plain('No floors or rooms are named in this IFC model.', 'In the building program open the floor plan and export it as PDF or DXF.'); ctx.text(name, out.join('\n'), 2); ctx.problem(name, 'Only the names and sizes of the rooms could be read from this IFC model, not their shapes.', 'Also export the floor plans as PDF or DXF, or the model as GLB, and add them.');
}
