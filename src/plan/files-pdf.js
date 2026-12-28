/* PDF pages as pictures and words. pdf.js runs on the page's own thread (its worker module is imported, not started as a worker), because the
 * page may not start blob workers; it is given every byte it needs, so it never fetches anything. */
import { Plain, canvas, free, planScale, PLANNY, ROOMS, SIDEWAYS, soon, clamp } from './files-util.js';

const PAGES = 9, LOOKED = 250;
let lib = null;
async function load() {
  if (!lib) lib = (async () => { const w = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs'); globalThis.pdfjsWorker = { WorkerMessageHandler: w.WorkerMessageHandler }; return import('pdfjs-dist/legacy/build/pdf.min.mjs'); })();
  try { return await lib; } catch (e) { lib = null; throw e; }
}
/** decoders for scanned pages come with the page's own code; fonts and character maps that are not in the PDF are done without */
class Bytes {
  async fetch({ filename }) {
    const m = filename === 'jbig2.wasm' ? await import('./files-jbig2.js') : filename === 'openjpeg.wasm' ? await import('./files-openjpeg.js') : null; if (!m) throw new Error('not here: ' + filename);
    const { unzlibSync } = await import('fflate'), b = atob(m.default), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return unzlibSync(u);
  }
}
const wasmAllowed = () => { try { return !!new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); } catch (e) { return false; } };

/** the words of a page, line by line */
function lines(content) {
  let out = '', x = 0, y = 0, h = 0; for (const it of content.items) { if (it.str === undefined) continue; const t = it.transform, H = Math.hypot(t[2], t[3]) || it.height || 8, turned = Math.abs(t[1]) > Math.abs(t[0]), a = turned ? t[5] : t[4], b = turned ? t[4] : t[5]; if (out && it.str) { if (Math.abs(b - y) > Math.max(H, h) * 0.55 || a < x - H * 2) { if (!out.endsWith('\n')) out += '\n'; } else if (a - x > H * 1.6) out += '  '; else if (a - x > H * 0.18 && !out.endsWith(' ')) out += ' '; } out += it.str; if (it.str) { x = a + it.width; y = b; h = H; } if (it.hasEOL && !out.endsWith('\n')) out += '\n'; }
  return out.trim();
}
export async function readPdf(ctx, blob, name) {
  ctx.step(`Opening ${name}`); const pdf = await load(); ctx.stop(); const data = new Uint8Array(await blob.arrayBuffer()), wasm = wasmAllowed();
  const task = pdf.getDocument({ data, BinaryDataFactory: Bytes, useWorkerFetch: false, useWasm: wasm, isOffscreenCanvasSupported: true, maxImageSize: 120e6, canvasMaxAreaInBytes: 128e6, disableAutoFetch: true, disableStream: true, enableXfa: false, stopAtErrors: false, verbosity: 0 }); let locked = false; task.onPassword = () => { locked = true; task.destroy(); };
  let doc; try { doc = await soon(Promise.race([task.promise, new Promise((_, no) => { const t = setInterval(() => { if (locked || (ctx.signal && ctx.signal.aborted)) { clearInterval(t); no(new Error('locked')); } }, 60); task.promise.then(() => clearInterval(t), () => clearInterval(t)); })]), 60000); } catch (e) {
    task.destroy(); ctx.stop(); if (locked || (e && e.name === 'PasswordException')) throw new Plain('The PDF is protected with a password.', 'Open it with the password, print it to a new PDF, and choose that one.'); if (e instanceof Plain) throw e; if (e && /import|module/i.test(e.message || '')) throw e; throw new Plain('The PDF is damaged.', 'Open it on your computer and print it to a new PDF, or take a screenshot of the page.');
  }
  try {
    const N = doc.numPages, seen = [], t0 = performance.now(), many = N > PAGES; if (!N) throw new Plain('The PDF has no pages.', 'Export it again.');
    for (let i = 1; i <= Math.min(N, LOOKED); i++) {
      ctx.step(`Looking through ${name}, page ${i} of ${N}`, i / N * 0.4); await ctx.tick(); if (performance.now() - t0 > 25000 && i > PAGES) break; let text = '', page; try { page = await soon(doc.getPage(i), 20000); text = lines(await soon(page.getTextContent(), 20000)); } catch (e) { ctx.stop(); if (!page) continue; }
      const rooms = new Set((text.match(ROOMS) || []).map((s) => s.toLowerCase())).size, sizes = (text.match(/\d+\s*['′’]\s*-?\s*\d+|\d+['′’]?\s*[x×]\s*\d+/g) || []).length, scale = planScale(text), planny = PLANNY.test(text), side = SIDEWAYS.test(text), v = page.getViewport({ scale: 1 });
      seen.push({ i, page, text, scale, rooms, planny, side, worth: (planny ? 5 : 0) + Math.min(6, rooms * 1.2) + Math.min(4, sizes / 4) + (scale ? 2.5 : 0) - (side && !planny ? 2.5 : 0) - (text.length > 1600 ? Math.min(5, text.length / 1200) : 0) + (v.width * v.height > 700 * 1000 ? 2 : 0) });
      if (many) page.cleanup();
    }
    if (!seen.length) throw new Plain('No page of the PDF could be read.', 'Print it to a new PDF, or take a screenshot of the page.');
    // how much is drawn on a page: only the most likely ones are taken apart
    seen.sort((a, b) => b.worth - a.worth || a.i - b.i); const near = seen.slice(0, many ? 28 : PAGES), O = pdf.OPS, t1 = performance.now();
    for (const s of near) {
      ctx.step(`Looking for the plans in ${name}`, 0.45); await ctx.tick(); if (performance.now() - t1 > 25000) { s.paths = 0; s.images = 0; s.unseen = true; continue; } s.paths = 0; s.images = 0;
      try { const ops = await soon(s.page.getOperatorList(), 20000); for (let k = 0; k < ops.fnArray.length; k++) { const f = ops.fnArray[k]; if (f === O.constructPath) { const a = ops.argsArray[k], p = a && a[1] && a[1][0]; s.paths += p && p.length ? p.length / 3 : 1; } else if (f === O.paintImageXObject || f === O.paintInlineImageXObject || f === O.paintImageMaskXObject || f === O.paintImageXObjectRepeat) s.images++; } } catch (e) { ctx.stop(); s.unseen = true; }
      s.worth += clamp(Math.log10(1 + s.paths) * 1.6, 0, 7) + (s.images ? 1.5 : 0); s.wordy = !s.unseen && s.paths < 60 && !s.images && s.text.length > 200; if (many) s.page.cleanup();
    }
    near.sort((a, b) => b.worth - a.worth || a.i - b.i); const pick = near.filter((s) => !s.wordy && (s.unseen || s.paths > 5 || s.images || s.text)).slice(0, PAGES); let shown = 0, failed = 0, k = 0;
    for (const s of pick) {
      ctx.step(`Drawing page ${s.i} of ${name}`, 0.5 + 0.5 * k++ / pick.length); await ctx.tick(); let c = null;
      try {
        const v1 = s.page.getViewport({ scale: 1 }), scale = Math.min(3400 / Math.max(v1.width, v1.height), 8), v = s.page.getViewport({ scale }); c = canvas(v.width, v.height); const job = s.page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v, background: '#ffffff' });
        const kill = () => job.cancel(); if (ctx.signal) ctx.signal.addEventListener('abort', kill); try { await soon(job.promise, 45000); } catch (e) { job.cancel(); throw e; } finally { if (ctx.signal) ctx.signal.removeEventListener('abort', kill); }
        const plan = s.planny || s.rooms > 2, kind = plan ? 'plan' : s.side ? 'drawing' : undefined, note = s.scale ? `Page ${s.i}. Scale note: ${s.scale.said}${s.scale.several ? ' (the sheet has other scales too)' : ''}. feetPerPixel holds only if the PDF has its full paper size; check it against a written size.` : `Page ${s.i} of ${N}.`;
        if (await ctx.image(c, N > 1 ? `${name}, page ${s.i}` : name, { trim: true, ...(kind ? { kind } : {}), note, words: s.text.slice(0, 4000), feetPerSource: s.scale && !(s.side && !plan) ? s.scale.feet / 72 / scale : 0, ...(kind === 'plan' ? { worth: 100 - k * 0.6 } : kind ? {} : { worth: 60 - k }) })) shown++;
      } catch (e) { ctx.stop(); failed++; } finally { free(c); s.page.cleanup(); }
    }
    // words: the drawn pages first, then the others in order
    const order = [...pick, ...seen.filter((s) => !pick.includes(s)).sort((a, b) => a.i - b.i)]; let size = 0; const said = []; for (const s of order) { if (!s.text || size > 60000) continue; said.push(N > 1 ? `[Page ${s.i}]\n${s.text}` : s.text); size += s.text.length; } if (said.length) ctx.text(name, said.join('\n\n'), 2);
    if (!shown && !said.length) throw new Plain(!failed && pick.some((s) => s.images) ? 'The scan in this PDF is packed in a way that this browser cannot show.' : failed ? 'The pages of the PDF could not be drawn.' : 'The pages of the PDF are blank.', 'Open it on your computer and take a screenshot of the plan.');
    if (failed) ctx.problem(name, `${failed} ${failed === 1 ? 'page' : 'pages'} of the PDF could not be drawn.`, 'Take a screenshot of the page if it matters.');
    const worthy = near.filter((s) => !s.wordy).length; if (worthy > PAGES) ctx.problem(name, `The PDF has ${N} pages, and only the ${pick.length} that look most like plans were drawn.`, 'Save the page you need as its own PDF if it is missing.');
  } finally { try { await task.destroy(); } catch (e) { /* closed already */ } }
}
