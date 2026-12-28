/* What the readers of single files share: pictures small enough to send, plain errors, scale notes, a drawn sheet with feet along its edges. */
export const LONG = 1568, HEAVY = 1.45e6, MB = 1048576;
/** an error that already says, in one sentence each, what is wrong and what to do */
export class Plain extends Error { constructor(why, fix) { super(why); this.why = why; this.fix = fix; } }
export const aborted = () => new DOMException('Reading was stopped.', 'AbortError');
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
export const extOf = (n) => { const m = /\.([a-z0-9]{1,9})$/i.exec(String(n || '').trim()); return m ? m[1].toLowerCase() : ''; };
export const baseName = (n) => String(n || '').replace(/\\/g, '/').split('/').pop();
export const soon = (p, ms, why = 'It took too long to open.', fix = 'Try a smaller file, or a screenshot of it.') => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Plain(why, fix)), ms); })]).finally(() => clearTimeout(t)); };

/* ---------- canvas ---------- */
export function canvas(w, h, paper = '#fff') { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const g = c.getContext('2d', { willReadFrequently: true }); if (!g) throw new Plain('This browser has no memory left for a picture of this size.', 'Close other tabs, or use a smaller picture.'); if (paper) { g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height); } return c; }
export const free = (c) => { if (c && 'width' in c && c.getContext) c.width = c.height = 0; else if (c && c.close) c.close(); };
/** part of a picture, drawn so that its long side is at most `long`; halved step by step so that thin lines stay */
export function shrink(src, long = LONG, [x, y, w, h] = [0, 0, src.width, src.height]) {
  const k = Math.min(1, long / Math.max(w, h)), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)); let from = src, own = null;
  while (w > W * 2.01 && h > H * 2.01) { const c = canvas(w / 2, h / 2); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, x, y, w, h, 0, 0, c.width, c.height); free(own); own = from = c; x = y = 0; w = c.width; h = c.height; }
  const c = canvas(W, H), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, x, y, w, h, 0, 0, W, H); free(own); return c;
}
const toBlob = (c, type, q) => new Promise((ok, no) => { try { c.toBlob(ok, type, q); } catch (e) { no(e); } });
/** lines and lettering stay sharp as PNG; photos, and drawings that are too heavy, become JPEG */
export async function encode(c, sharp) {
  let b = null; if (sharp) { b = await toBlob(c, 'image/png'); if (b && b.size < HEAVY) return { blob: b, w: c.width, h: c.height }; }
  for (const q of [sharp ? 0.92 : 0.86, 0.78, 0.62, 0.45]) { b = await toBlob(c, 'image/jpeg', q); if (b && b.size < HEAVY) return { blob: b, w: c.width, h: c.height }; }
  if (!b) throw new Plain('This browser could not store the picture.', 'Try again in a new tab, or use a smaller picture.');
  const s = shrink(c, Math.max(c.width, c.height) * 0.7); try { return await encode(s, false); } finally { free(s); }
}
/** how a picture looks: flat (a drawing on even paper), blank, colorful; and the box of what is drawn on it */
export function look(c) {
  const k = Math.min(1, 320 / Math.max(c.width, c.height)), w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k)), s = canvas(w, h); s.getContext('2d').drawImage(c, 0, 0, w, h);
  const d = s.getContext('2d').getImageData(0, 0, w, h).data, n = w * h, bins = new Map(); let sat = 0;
  for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], q = (r >> 4) << 8 | (g >> 4) << 4 | b >> 4; bins.set(q, (bins.get(q) || 0) + 1); sat += Math.max(r, g, b) - Math.min(r, g, b); }
  let top = 0, q = 0; for (const [a, m] of bins) if (m > top) { top = m; q = a; }
  const R = (q >> 8) * 17, G = (q >> 4 & 15) * 17, B = (q & 15) * 17; let x0 = w, y0 = h, x1 = -1, y1 = -1, same = 0, rough = 0;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { if (Math.abs(d[i] - R) + Math.abs(d[i + 1] - G) + Math.abs(d[i + 2] - B) < 42) { same++; if (x) rough += Math.abs(d[i] - d[i - 4]) + Math.abs(d[i + 1] - d[i - 3]) + Math.abs(d[i + 2] - d[i - 2]); continue; } if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  free(s); const pad = 4; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w, x1 + 1 + pad); y1 = Math.min(h, y1 + 1 + pad);
  return { flat: same / n > 0.45 && sat / n < 60 && (same / n > 0.8 || rough / same < 14), blank: n - same < Math.max(2, n * 0.0002), share: same / n, box: x1 > x0 && y1 > y0 ? [x0 / k, y0 / k, Math.min(c.width - x0 / k, (x1 - x0) / k), Math.min(c.height - y0 / k, (y1 - y0) / k)].map(Math.round) : [0, 0, c.width, c.height] };
}

/* ---------- words ---------- */
export const PLANNY = /\b(floor ?-?plans?|(first|second|third|ground|main|upper|lower|1st|2nd|basement) (floor|level|storey|story)|plan view|as[- ]built|grundriss|plan d'?étage|planta)\b/i;
export const ROOMS = /\b(kitchen|bed ?room|bath(room)?|living|dining|garage|closet|hall(way)?|laundry|foyer|entry|pantry|office|den|family|great room|powder|mud ?room|porch|patio|w\.?i\.?c)\b/gi;
export const SIDEWAYS = /\b(elevations?|sections?|facade|façade|details?|schedule|roof plan|framing|foundation|electrical|plumbing|mechanical|reflected ceiling|survey)\b/i;
export const feetInches = (ft) => { let i = Math.round(ft * 12); const f = Math.floor(i / 12); i -= f * 12; return `${f}'-${i}"`; };
const NICE = new Set([5, 10, 15, 16, 20, 24, 25, 30, 32, 33, 40, 48, 50, 60, 64, 75, 96, 100, 120, 125, 128, 150, 192, 200, 240, 250, 300, 384, 400, 480, 500, 600, 1000]);
const frac = (s) => s.trim().split(/[\s-]+/).reduce((a, p) => { const [n, d] = p.split('/'); return a + (d ? n / d : +n); }, 0);
/** scale notes in a text: [{feet: feet of house for one inch of paper, said}] */
export function scales(text) {
  const t = String(text).replace(/[″“”„]|''/g, '"').replace(/[′‘’]/g, "'").replace(/⁄/g, '/').replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4').replace(/⅛/g, ' 1/8').replace(/⅜/g, ' 3/8'), out = [];
  for (const m of t.matchAll(/(?<![\d/.'-])(\d+[ -]+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d*\.\d+|\d+)\s*(?:"|in(?:ch(?:es)?)?\b\.?)\s*(?:=|equals|to)\s*(\d+(?:\.\d+)?)\s*(?:'|ft\b\.?|feet\b|foot\b)(?:\s*-?\s*(\d+)\s*")?/gi)) { const a = frac(m[1].replace(/\s*\/\s*/, '/')), f = +m[2] + (+m[3] || 0) / 12; if (a > 0 && f > 0) out.push({ feet: f / a, said: m[0].trim(), at: m.index }); }
  for (const m of t.matchAll(/(?<![\d:./])1\s?:\s?(\d{1,4})(?![\d:]|\s?[ap]\.?m)/gi)) if (NICE.has(+m[1])) out.push({ feet: +m[1] / 12, said: m[0], at: m.index });
  return out.filter((s) => s.feet >= 0.3 && s.feet <= 120);
}
/** the scale a floor plan on this sheet most likely has */
export function planScale(text) {
  const all = scales(text); if (!all.length) return null; const n = new Map(); for (const s of all) { const k = s.feet.toFixed(3); n.set(k, (n.get(k) || 0) + 1); }
  const worth = (s) => (s.feet >= 1.9 && s.feet <= 17 ? 4 : s.feet >= 1 && s.feet <= 42 ? 1.5 : 0) + n.get(s.feet.toFixed(3)) * 0.3 + (PLANNY.test(text.slice(Math.max(0, s.at - 70), s.at + 40)) ? 2 : 0);
  const best = all.slice().sort((a, b) => worth(b) - worth(a))[0]; return { ...best, several: n.size > 1 };
}

/* ---------- a drawn sheet: feet in, picture out ---------- */
/** box = [x0, y0, x1, y1] in feet with y up. paint(g, px) draws with X(x), Y(y). Feet are marked along the edges. */
export function sheet(box, title, paint) {
  const w = Math.max(0.5, box[2] - box[0]), d = Math.max(0.5, box[3] - box[1]), M = 46, px = Math.min((LONG - M * 2) / Math.max(w, d), 240), c = canvas(w * px + M * 2, d * px + M * 2 + 6), g = c.getContext('2d');
  const X = (x) => M + (x - box[0]) * px, Y = (y) => M + (box[3] - y) * px, step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((s) => s * px >= 58) || 200;
  g.font = '13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 1;
  for (let x = 0; x <= w + 1e-6; x += step) { const p = Math.round(X(box[0] + x)) + 0.5; g.strokeStyle = '#eceef1'; g.beginPath(); g.moveTo(p, M); g.lineTo(p, M + d * px); g.stroke(); g.fillStyle = '#7a828c'; g.fillText(r1(x) + (x ? '' : ' ft'), p, M + d * px + 14); }
  for (let y = 0; y <= d + 1e-6; y += step) { const p = Math.round(Y(box[1] + y)) + 0.5; g.strokeStyle = '#eceef1'; g.beginPath(); g.moveTo(M, p); g.lineTo(M + w * px, p); g.stroke(); if (y) { g.fillStyle = '#7a828c'; g.fillText(r1(y), 24, p); } }
  g.save(); paint(g, X, Y, px); g.restore();
  g.font = '14px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#39414b'; g.fillText(title, M, 20, c.width - M - 8); return { c, feetPerPixel: 1 / px };
}
export const bytesOf64 = (s) => { const b = atob(s.replace(/[^A-Za-z0-9+/]/g, '')), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
/** bytes to text: BOM, UTF-16 without BOM, UTF-8, else the old Western set */
export function decode(u, charset) {
  if (charset) { try { return new TextDecoder(charset).decode(u); } catch (e) { /* an unknown name: guessed below */ } }
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u); if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  const n = Math.min(u.length, 4000); let odd = 0, even = 0; for (let i = 0; i < n; i++) if (!u[i]) (i & 1 ? odd++ : even++); if (odd > n * 0.3 && !even) return new TextDecoder('utf-16le').decode(u); if (even > n * 0.3 && !odd) return new TextDecoder('utf-16be').decode(u);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (e) { return new TextDecoder('windows-1252').decode(u); }
}
export const readable = (u) => { const s = decode(u.subarray(0, 6000)); if (!s.trim()) return false; let bad = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12) || (c > 126 && c < 160)) bad++; } return bad < s.length * 0.02; };
export const tidyText = (s) => String(s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u00ad\u200b-\u200f\u2028-\u202e\ufeff]/g, '').replace(/[ \t\u00a0]+/g, (m) => (m.includes('\t') ? '\t' : ' ')).replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
/** the words of a page, one line per block; pictures written into the page go to `picture` */
export function pageText(html, picture) {
  const doc = new DOMParser().parseFromString(html, 'text/html'), out = [], BLOCK = /^(P|DIV|BR|LI|TR|H[1-6]|TABLE|SECTION|ARTICLE|HEADER|FOOTER|UL|OL|DL|DT|DD|PRE|BLOCKQUOTE|FIGURE|OPTION)$/;
  const go = (n, deep) => { if (n.nodeType === 3) { out.push(n.data.replace(/\s+/g, ' ')); return; } if (n.nodeType !== 1 || deep > 400 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD)$/.test(n.tagName)) return; if (n.tagName === 'IMG') { const s = n.getAttribute('src') || ''; if (picture && s.startsWith('data:')) picture(s, n.getAttribute('alt')); if (n.getAttribute('alt')) out.push(` [${n.getAttribute('alt')}] `); return; } for (const k of n.childNodes) go(k, deep + 1); if (/^T[DH]$/.test(n.tagName)) out.push('\t'); if (BLOCK.test(n.tagName)) out.push('\n'); };
  const title = doc.title; if (doc.body) go(doc.body, 0); return tidyText((title ? `${title}\n` : '') + out.join(''));
}
