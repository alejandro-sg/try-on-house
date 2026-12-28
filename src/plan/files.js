/* Any file about a house -> what the AI can look at: pictures, words and real sizes.
 * This file sorts the files by what is in them (not only by their names) and keeps count; the readers of single kinds are in files-*.js
 * and are loaded when a file needs them. Nothing leaves the browser here, and nothing throws but an AbortError. */
import { Plain, aborted, extOf, baseName, encode, shrink, look, free, decode, readable, tidyText, pageText, planScale, PLANNY, SIDEWAYS, LONG, MB, bytesOf64, soon } from './files-util.js';

export const ACCEPT_HINT = 'Floor plans, photos, PDFs, videos, Word or Excel files, notes, CAD drawings (DXF), 3D models or a zip of them.';
const MAX_IMAGES = 12, MAX_CHARS = 60000, MAX_FILE = 200 * MB, MAX_VIDEO = 2048 * MB, MAX_FILES = 60;
const EXT = { __proto__: null };
const kinds = (kind, list) => list.split(' ').forEach((e) => { EXT[e] = kind; });
kinds('image', 'jpg jpeg jpe jfif png apng webp gif avif bmp ico tif tiff'); kinds('heic', 'heic heif hif'); kinds('video', 'mp4 m4v mov webm mkv ogv avi 3gp mpg mpeg wmv');
kinds('text', 'txt md markdown csv tsv log ini yaml yml tex srt vtt url webloc geojson kml text'); kinds('html', 'html htm xhtml'); kinds('xml', 'xml'); kinds('json', 'json'); kinds('mail', 'eml mht mhtml');
kinds('zip', 'zip docx docm dotx xlsx xlsm pptx ppsx pptm odt ods odp odg pages numbers key epub kmz ifczip'); kinds('model', 'glb gltf obj stl ply dae fbx 3mf usdz usda usdc usd 3ds'); kinds('audio', 'mp3 m4a wav ogg oga aac flac opus');
/** formats a browser cannot read: [what it is, how to export] */
const CLOSED = { __proto__: null };
const closed = (list, what, fix) => list.split(' ').forEach((e) => { CLOSED[e] = [what, fix]; });
closed('dwg', 'DWG is a closed AutoCAD format that a web page cannot read.', 'In your CAD program choose Save As and pick DXF, or plot the plan to PDF.');
closed('dwf dwfx', 'DWF is a closed Autodesk format that a web page cannot read.', 'Open it in Autodesk Design Review and print it to PDF, or ask for the DXF.');
closed('dgn', 'DGN is a MicroStation format that a web page cannot read.', 'In MicroStation choose File, Export and pick DXF, or print the plan to PDF.');
closed('skp', 'SKP is a closed SketchUp format that a web page cannot read.', 'In SketchUp choose File, Export, 3D Model and pick GLB, DAE or OBJ, or export a top view as a picture.');
closed('rvt rfa rte', 'This is a closed Revit format that a web page cannot read.', 'In Revit open the floor plan, choose File, Export and pick PDF or CAD Formats, DXF.');
closed('3dm', '3DM is a Rhino format that this page cannot read.', 'In Rhino choose File, Export Selected and pick OBJ or GLB, or print the plan to PDF.');
closed('pln pla tpl', 'This is a closed Archicad format that a web page cannot read.', 'In Archicad open the floor plan, choose File, Save As and pick PDF or DXF.');
closed('vwx', 'VWX is a closed Vectorworks format that a web page cannot read.', 'In Vectorworks choose File, Export and pick PDF or DXF.');
closed('plan layout', 'This is a closed Chief Architect format that a web page cannot read.', 'In Chief Architect open the floor plan, choose File, Export and pick PDF, a picture or DXF.');
closed('sh3d sh3x', 'This is a Sweet Home 3D file, which this page cannot read.', 'In Sweet Home 3D choose Plan, then Print to PDF, or 3D view, then Export to OBJ format.');
closed('blend', 'BLEND is a Blender format that this page cannot read.', 'In Blender choose File, Export, glTF 2.0 and pick GLB.');
closed('max', 'MAX is a closed 3ds Max format that a web page cannot read.', 'In 3ds Max choose File, Export and pick FBX or OBJ.');
closed('ma mb c4d lwo x3d wrl abc', 'This 3D format cannot be read here.', 'Export the model as GLB, FBX or OBJ.');
closed('step stp iges igs sat x_t sldprt sldasm f3d ipt iam prt', 'This is an engineering CAD format that this page cannot read.', 'Export the model as STL or OBJ, or the drawing as PDF or DXF.');
closed('e57 las laz rcp rcs pts ptx xyz pcd', 'This is a raw laser scan, which this page cannot read.', 'In the scan app export a floor plan as PDF, DXF or picture, or the mesh as GLB.');
closed('psd psb ai eps ps indd cdr xps oxps djvu vsd vsdx pub fig sketch xd', 'This design format cannot be read here.', 'Open it in its program and export it as PDF or PNG.');
closed('emf wmf', 'This is an old Windows drawing format that a web page cannot show.', 'Open it in Word or Paint and save it as PNG or PDF.');
closed('doc dot', 'This is the old Word format, which this page cannot read.', 'In Word choose Save As and pick Word Document (.docx) or PDF.');
closed('xls', 'This is the old Excel format, which this page cannot read.', 'In Excel choose Save As and pick Excel Workbook (.xlsx) or PDF.');
closed('ppt pps', 'This is the old PowerPoint format, which this page cannot read.', 'In PowerPoint choose Save As and pick PowerPoint Presentation (.pptx) or PDF.');
closed('msg', 'This is an Outlook message, which this page cannot read.', 'Save the attachments and choose them here, or print the message to PDF.');
closed('gdoc gsheet gslides gdraw', 'This is only a link to a Google file, without what is in it.', 'Open it in Google Drive, choose File, Download and pick PDF.');
closed('rar 7z tar tgz bz2 xz dmg iso cab', 'This archive cannot be opened here.', 'Unpack it on your computer and choose the files in it, or pack them as a .zip.');
closed('jxl jp2 j2k jpx', 'This browser cannot show this kind of picture.', 'Open it in a photo program and export it as JPEG.');
closed('dng cr2 cr3 nef arw raf orf rw2 raw', 'This is a raw camera file that a web page cannot develop.', 'Export the photo as JPEG and choose that.');
closed('exe msi app apk dll bat sh com', 'This is a program, not a file about a house.', 'Choose a plan, a photo, a PDF or a document.');
const HEIC_FIX = 'On the phone or computer open the photo and export it as JPEG, or take a screenshot of it.';

const has = (u, s, at = 0) => { for (let i = 0; i < s.length; i++) if (u[at + i] !== s.charCodeAt(i)) return false; return true; };
/** what the bytes say; '' when they say nothing */
function sniff(u, ext) {
  const box = has(u, 'ftyp', 4) ? String.fromCharCode(...u.subarray(8, 32)) : '';
  if (u[0] === 0xff && u[1] === 0xd8) return 'image'; if (has(u, '\x89PNG') || has(u, 'GIF8') || (has(u, 'RIFF') && has(u, 'WEBP', 8))) return 'image'; if (has(u, 'BM') && !u[6] && !u[7] && !u[8] && !u[9] && u[14] >= 12 && u[14] <= 124) return 'image';
  if ((has(u, 'II*\0') || has(u, 'MM\0*')) && !CLOSED[ext]) return 'image';
  if (box) return /avif|avis/.test(box) ? 'image' : /heic|heix|hevc|heim|heis|mif1|msf1/.test(box) ? 'heic' : /^(M4A|M4B)/.test(box) ? 'audio' : /^crx/.test(box) ? '' : 'video';
  if (u[0] === 0x1a && u[1] === 0x45 && u[2] === 0xdf && u[3] === 0xa3) return 'video'; if (has(u, 'RIFF') && has(u, 'AVI ', 8)) return 'video'; if (has(u, 'moov', 4) || has(u, 'mdat', 4) || has(u, 'wide', 4)) return 'video'; if (has(u, 'RIFF') && has(u, 'WAVE', 8)) return 'audio'; if (has(u, 'ID3') || has(u, 'fLaC')) return 'audio'; if (has(u, 'OggS')) return ext === 'ogv' ? 'video' : 'audio';
  for (let i = 0; i < Math.min(1024, u.length - 5); i++) if (u[i] === 37 && has(u, '%PDF-', i)) return 'pdf';
  if (has(u, 'glTF') || has(u, 'Kaydara FBX Binary') || has(u, 'PXR-USDC') || has(u, '#usda')) return 'model'; if (has(u, 'ply\n') || has(u, 'ply\r')) return 'model';
  if (has(u, 'PK\x03\x04') || has(u, 'PK\x05\x06')) return 'zip'; if (u[0] === 0x1f && u[1] === 0x8b) return 'gz'; if (has(u, 'AutoCAD Binary DXF')) return 'dxf';
  if (/^AC10\d\d/.test(String.fromCharCode(...u.subarray(0, 6)))) return 'x:dwg'; if (has(u, 'Rar!')) return 'x:rar'; if (has(u, "7z\xbc\xaf")) return 'x:7z'; if (has(u, '8BPS')) return 'x:psd'; if (has(u, '%!PS')) return 'x:eps'; if (has(u, 'MZ') && !readable(u)) return 'x:exe'; if (has(u, '3D Geometry File Format')) return 'x:3dm'; if (has(u, 'BLENDER')) return 'x:blend'; if (u[0] === 0xff && u[1] === 0xfe && u[2] === 0xff && u[3] === 0x0e) return 'x:skp';
  if (u[0] === 0xd0 && u[1] === 0xcf && u[2] === 0x11 && u[3] === 0xe0) return CLOSED[ext] ? 'x:' + ext : 'x:doc'; if (has(u, '{\\rtf')) return 'rtf'; return '';
}
function sniffText(t, ext) {
  const s = t.slice(0, 3000).replace(/^\ufeff/, '').trimStart(), l = s.toLowerCase();
  if (/^iso-10303-21/i.test(s)) return /ifc\d/i.test(t.slice(0, 6000)) ? 'ifc' : 'x:step'; if (/^(999\s*\r?\n.*\r?\n\s*)*0\s*\r?\n\s*SECTION\s*\r?\n/i.test(s)) return 'dxf';
  if (/^; ?fbx/i.test(s)) return 'model'; if (/<collada[\s>]/i.test(s)) return 'model'; if (/^solid\b/i.test(s) && /facet\s+normal/i.test(s)) return 'model'; if (/<svg[\s>]/i.test(s) && !/<html[\s>]/i.test(s)) return 'svg'; if (/^(<!doctype html|<html)/i.test(l)) return 'html';
  if (/^(received|from|return-path|mime-version|delivered-to|message-id|date|subject|to):/i.test(s) && /\n(content-type|mime-version|from|subject):/i.test(s)) return 'mail'; if (/^[{[]/.test(s) && ext !== 'txt' && ext !== 'md') return 'json';
  if (ext !== 'txt' && (s.match(/^v\s+-?[\d.]+\s+-?[\d.e+-]+\s+-?[\d.]/gim) || []).length > 5) return 'model'; if (/^<\?xml/.test(l)) return 'xml'; return '';
}

/* ---------- pictures ---------- */
/** width and height from the first bytes, so that a giant is refused before it is unpacked */
function sizeOf(u) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength); try {
    if (has(u, '\x89PNG')) return [v.getUint32(16), v.getUint32(20)]; if (has(u, 'GIF8')) return [v.getUint16(6, true), v.getUint16(8, true)]; if (has(u, 'BM')) return [Math.abs(v.getInt32(18, true)), Math.abs(v.getInt32(22, true))];
    if (u[0] === 0xff) for (let i = 2; i < u.length - 9;) { if (u[i] !== 0xff) { i++; continue; } const m = u[i + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [v.getUint16(i + 7), v.getUint16(i + 5)]; if (m === 0xff) { i++; continue; } i += m === 1 || (m >= 0xd0 && m <= 0xd9) ? 2 : 2 + v.getUint16(i + 2); }
  } catch (e) { /* unknown: the browser decides */ } return null;
}
const viaTag = (url) => soon(new Promise((ok, no) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().then(() => ok(i), () => ok(i)) : ok(i)); i.onerror = () => no(new Error('not shown')); i.src = url; }), 25000);
/** a blob as something drawImage takes, upright */
export async function picture(blob) {
  try { return await soon(createImageBitmap(blob, { imageOrientation: 'from-image' }), 40000); } catch (e) { if (e instanceof Plain) throw e; }
  const url = URL.createObjectURL(blob); try { return await viaTag(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
async function readImage(ctx, blob, name, opt = {}) {
  const head = new Uint8Array(await blob.slice(0, 400000).arrayBuffer()), dim = sizeOf(head); if (dim && dim[0] * dim[1] > 260e6) throw new Plain(`The picture is ${dim[0]} by ${dim[1]} pixels, which is more than a browser can open.`, 'Save it at half the size or less, and choose that.');
  let src = null; const tif = has(head, 'II*\0') || has(head, 'MM\0*');
  try { src = await picture(blob); } catch (e) {
    if (e instanceof Plain) throw e; if (!tif) throw new Plain(opt.heic ? 'This browser cannot open HEIC photos.' : 'The picture is damaged, or of a kind that this browser cannot show.', opt.heic ? HEIC_FIX : 'Open it on your computer and save it again as JPEG or PNG.');
    const { TIFFLoader } = await import('three/examples/jsm/loaders/TIFFLoader.js'); let t; try { t = new TIFFLoader().parse(await blob.arrayBuffer()); } catch (x) { t = null; } if (!t || !(t.width > 0) || !t.data || t.width * t.height > 260e6 || t.data.length < t.width * t.height * 4) throw new Plain('This TIFF picture could not be read.', 'Open it on your computer and save it as PNG, JPEG or PDF.');
    src = document.createElement('canvas'); src.width = t.width; src.height = t.height; const g = src.getContext('2d'); if (!g) throw new Plain('The picture is too large for this browser.', 'Save it at half the size as PNG.'); g.putImageData(new ImageData(new Uint8ClampedArray(t.data.buffer, t.data.byteOffset, t.width * t.height * 4), t.width, t.height), 0, 0);
  }
  try { const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height; if (!w || !h) throw new Plain('The picture is empty.', 'Choose another picture.'); await ctx.tick(); await ctx.image(src, name, { ...opt, size: [w, h] }); } finally { free(src); }
}
async function readSvg(ctx, text, name) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), root = doc.documentElement; if (!root || root.localName !== 'svg' || doc.querySelector('parsererror')) throw new Plain('The SVG drawing is damaged.', 'Export it again, or save it as PNG or PDF.');
  const len = (s) => { const m = /^\s*([\d.]+(?:e[+-]?\d+)?)\s*([a-z%]*)/i.exec(s || ''); return m && m[2] !== '%' ? { px: m[1] * ({ in: 96, cm: 37.795, mm: 3.7795, pt: 1.3333, pc: 16 }[m[2]] || 1), paper: /^(in|cm|mm|pt|pc)$/.test(m[2]) } : null; };
  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), W = len(root.getAttribute('width')), H = len(root.getAttribute('height')), boxed = vb.length === 4 && vb[2] > 0 && vb[3] > 0; let w = W ? W.px : boxed ? vb[2] : 800, h = H ? H.px : boxed ? vb[3] : 600; if (W && !H && boxed) h = w * vb[3] / vb[2]; if (H && !W && boxed) w = h * vb[2] / vb[3]; if (!(w > 0 && h > 0)) { w = 800; h = 600; }
  if (!boxed) root.setAttribute('viewBox', `0 0 ${w} ${h}`); const k = LONG * 1.5 / Math.max(w, h); root.setAttribute('width', Math.max(1, Math.round(w * k))); root.setAttribute('height', Math.max(1, Math.round(h * k))); for (const s of doc.querySelectorAll('script,foreignObject')) s.remove();
  const words = [...doc.querySelectorAll('text')].slice(0, 3000).map((t) => t.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'), s = new XMLSerializer().serializeToString(root), said = planScale(words);
  let img = null; const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
  try { try { img = await viaTag(url); } catch (e) { img = await viaTag('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s)); } } catch (e) { throw new Plain('The browser could not draw this SVG.', 'Export it as PNG or PDF.'); } finally { URL.revokeObjectURL(url); }
  await ctx.image(img, name, { size: [Math.round(w * k), Math.round(h * k)], drawn: true, words, parts: words.length > 1500, ...(said && W && W.paper ? { feetPerSource: said.feet / 96 / k, note: `Scale note on the drawing: ${said.said}.` } : {}) }); if (words) ctx.text(name, words, 2);
}

/* ---------- video ---------- */
async function readVideo(ctx, blob, name) {
  const v = document.createElement('video'), url = URL.createObjectURL(blob), ev = (ok, ms, go) => soon(new Promise((yes, no) => { const done = (f) => (e) => { v.removeEventListener(ok, a); v.removeEventListener('error', b); f(e); }, a = done(yes), b = done(no); v.addEventListener(ok, a); v.addEventListener('error', b); go && go(); }), ms, 'The video did not open in time.', 'Take a few screenshots of it, or cut it shorter.');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; let got = 0;
  try {
    try { await ev('loadeddata', 30000, () => { v.src = url; v.load(); }); } catch (e) { if (e instanceof Plain) throw e; throw new Plain('This browser cannot play the video.', 'Save it as MP4 (H.264), or take a few screenshots of it.'); }
    if (!v.videoWidth) throw new Plain('The file has sound but no picture.', 'Choose a video with a picture, or photos.');
    if (!Number.isFinite(v.duration)) { try { await ev('durationchange', 6000, () => { v.currentTime = 1e7; }); } catch (e) { /* the length stays unknown */ } }
    const T = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0, n = T < 2 ? 1 : Math.round(Math.min(8, Math.max(3, T / 4))); let last = null;
    for (let i = 0; i < n; i++) {
      const t = T * (i + 0.5) / n; ctx.step(`Looking at the video, picture ${i + 1} of ${n}`, i / n);
      try { await ev('seeked', 12000, () => { v.currentTime = t; }); } catch (e) { if (got) break; }
      await ctx.tick(); const c = shrink(v, LONG, [0, 0, v.videoWidth, v.videoHeight]), s = shrink(c, 24), d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data; free(s);
      let diff = 1e9, sum = 0; for (let k = 0; k < d.length; k += 4) sum += d[k] + d[k + 1] + d[k + 2]; if (last) { diff = 0; for (let k = 0; k < d.length; k++) diff += Math.abs(d[k] - last[k]); diff /= d.length; }
      if (diff < 2.5 || sum / d.length < 4) { free(c); if (i < n - 1 || got) continue; } last = d; await ctx.image(c, `${name} at ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, { kind: 'photo', worth: 30 - i * 0.5, note: 'A moment of a video.' }); free(c); got++;
    }
    if (!got) throw new Plain('The video is black.', 'Choose another video, or photos.');
  } finally { v.removeAttribute('src'); try { v.load(); } catch (e) { /* gone already */ } URL.revokeObjectURL(url); }
}

/* ---------- words and saved houses ---------- */
async function readJson(ctx, text, name, blob) {
  let j; try { j = JSON.parse(text.replace(/^\ufeff/, '')); } catch (e) { if (/"tray-house"/.test(text.slice(0, 400))) throw new Plain('This house file is damaged: part of it is missing.', 'Save the house again and choose the new file.'); ctx.text(name, text); return; }
  if (j && typeof j === 'object' && 'tray-house' in j) {
    const { cleanPlan } = await import('./plan.js'); let plan = null; try { plan = j.plan && cleanPlan(j.plan).plan; } catch (e) { plan = null; } if (!plan) throw new Plain('This house file has no rooms in it.', 'Save the house again and choose the new file.');
    if (ctx.out.home) { ctx.problem(name, 'Only one saved house can be opened at a time, and another one was chosen first.', 'Choose this file alone.'); return; }
    ctx.out.home = { plan, ...(j.design && typeof j.design === 'object' && !Array.isArray(j.design) ? { design: j.design } : {}), name: String(plan.name || name.replace(/(\.house)?\.json$/i, '')).slice(0, 60) }; return;
  }
  if (j && j.asset && j.asset.version && (j.meshes || j.nodes || j.scenes)) return (await import('./files-model.js')).readModel(ctx, blob, name, 'gltf');
  ctx.text(name, text.length < 20000 ? JSON.stringify(j, null, 1) : text);
}
/** old CAD and 3D files often carry a small PNG of themselves */
async function preview(ctx, blob, name) {
  const u = new Uint8Array(await blob.slice(0, 3 * MB).arrayBuffer()); let best = null;
  for (let i = 0; i < u.length - 60; i++) { if (u[i] !== 0x89 || !has(u, '\x89PNG\r\n\x1a\n', i)) continue; const v = new DataView(u.buffer); let p = i + 8; while (p < u.length - 12) { const n = v.getUint32(p), end = has(u, 'IEND', p + 4); p += n + 12; if (end) break; } if (p <= u.length && (!best || p - i > best.length)) best = u.subarray(i, p); i = Math.min(p, u.length) - 1; }
  if (!best || best.length < 2500) return false; const d = sizeOf(best); if (!d || d[0] < 120 || d[1] < 90) return false; try { await readImage(ctx, new Blob([best], { type: 'image/png' }), `${name} (preview)`, { kind: 'drawing', worth: 34, note: 'Only the small preview stored in the file; sizes are not known.' }); return true; } catch (e) { return false; }
}

/* ---------- one file ---------- */
async function readOne(ctx, blob, name, depth) {
  const ext = extOf(name); if (!blob.size) throw new Plain('The file is empty.', 'If it lies in a cloud folder, download it first, then choose it again.');
  let head; try { head = new Uint8Array(await soon(blob.slice(0, 8192).arrayBuffer(), 30000)); } catch (e) { if (e instanceof Plain) throw e; throw new Plain('The browser could not read it: it may be a folder, or it was moved or changed.', 'Open the folder and choose the files in it, or choose the file again.'); }
  let kind = sniff(head, ext), text = null; const big = kind === 'video' || (!kind && EXT[ext] === 'video');
  if (blob.size > (big ? MAX_VIDEO : MAX_FILE)) throw new Plain(`The file is too large: ${Math.round(blob.size / MB)} MB, and ${big ? '2 GB' : '200 MB'} is the most.`, big ? 'Cut the video shorter, or take a few screenshots of it.' : 'Export a smaller version, or only the pages or the floor that matter.');
  if (!kind || kind === 'model') { if (EXT[ext] === 'video' || EXT[ext] === 'audio') kind = EXT[ext]; else if (ext === 'stl' || ext === '3ds' || ext === 'fbx') kind = 'model'; }
  if (!kind && CLOSED[ext] && !(/^(plan|layout|raw|com|key|app|sh|pts|xyz|prt|max|fig)$/.test(ext) && readable(head))) kind = 'x:' + ext;
  const all = async () => { if (text === null) text = decode(new Uint8Array(await blob.arrayBuffer())); return text; };
  if (!kind) {
    if (readable(head)) kind = sniffText(decode(head), ext) || (ext === 'dxf' ? 'dxf' : EXT[ext] === 'model' ? 'model' : EXT[ext] && !/^(zip|image|heic|json)$/.test(EXT[ext]) ? EXT[ext] : ext === 'svg' ? 'svg' : ext === 'rtf' ? 'rtf' : 'text');
    else if (/^(image|heic|zip|pdf|model)$/.test(EXT[ext] || '') || /^(pdf|svg|dxf|ifc|json|rtf)$/.test(ext)) throw new Plain('The file is damaged, or its name does not fit what is in it.', 'Open it on your computer to check it, then save or export it again.');
    else throw new Plain('This kind of file is not known here.', 'Export it as PDF, JPEG or PNG, or as DXF for a CAD drawing.');
  }
  if (CLOSED[ext] && (kind === 'zip' || kind === 'text') && !/^(plan|layout|raw|com|key|app|sh|max|fig|prt)$/.test(ext)) kind = 'x:' + ext; // e.g. a new SKP or VSDX is a zip inside
  if (kind === 'zip' && EXT[ext] === 'model') kind = 'model';
  if (kind.startsWith('x:')) { const c = CLOSED[kind.slice(2)], seen = /^x:(dwg|skp|rvt|rfa|3dm|pln|vwx|dgn|sh3d)$/.test(kind) && await preview(ctx, blob, name); throw new Plain(c[0] + (seen ? ' Only its small preview picture was used.' : ''), c[1]); }
  if (kind === 'audio') throw new Plain('This is a sound file, and this page cannot listen.', 'Write down what it says in the box for your own words.');
  switch (kind) {
    case 'image': return readImage(ctx, blob, name);
    case 'heic': return readImage(ctx, blob, name, { heic: true });
    case 'svg': return readSvg(ctx, await all(), name);
    case 'video': return readVideo(ctx, blob, name);
    case 'pdf': return (await import('./files-pdf.js')).readPdf(ctx, blob, name);
    case 'dxf': return (await import('./files-dxf.js')).readDxf(ctx, blob, name);
    case 'ifc': return (await import('./files-dxf.js')).readIfc(ctx, await all(), name);
    case 'model': return (await import('./files-model.js')).readModel(ctx, blob, name, sniffText(decode(head), '') === 'model' && /^solid/i.test(decode(head).trimStart()) ? 'stl' : EXT[ext] === 'model' ? ext : '');
    case 'zip': return (await import('./files-pack.js')).readZip(ctx, blob, name, depth);
    case 'gz': return (await import('./files-pack.js')).readGz(ctx, blob, name, depth);
    case 'mail': return (await import('./files-pack.js')).readMail(ctx, blob, name, depth);
    case 'rtf': return (await import('./files-pack.js')).readRtf(ctx, blob, name);
    case 'json': return readJson(ctx, await all(), name, blob);
    case 'html': { const pics = []; const t = pageText(await all(), (s, alt) => { if (pics.length < 12) pics.push([s, alt]); }); if (t) ctx.text(name, t); for (const [s, alt] of pics) await ctx.dataPicture(s, `${name} › ${alt || 'picture'}`); if (!t && !pics.length) throw new Plain('The page has no words or pictures in it.', 'Print the page to PDF, or take a screenshot of it.'); return undefined; }
    case 'xml': { const doc = new DOMParser().parseFromString(await all(), 'application/xml'); const t = doc.querySelector('parsererror') ? text : text.length < 30000 ? text : [...doc.documentElement.querySelectorAll('*')].filter((n) => !n.children.length).slice(0, 8000).map((n) => (n.textContent.trim() ? `${n.localName}: ${n.textContent.trim()}` : '')).filter(Boolean).join('\n'); ctx.text(name, t); return undefined; }
    default: ctx.text(name, await all()); if (!tidyText(text.slice(0, 5000)) && !tidyText(text)) throw new Plain('There are no words in the file.', 'Choose another file.'); return undefined;
  }
}

/* ---------- all files ---------- */
export async function readFiles(fileList, { onProgress, signal } = {}) {
  const files = Array.from(fileList || []).filter((f) => f && typeof f.slice === 'function' && !/^(\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i.test(f.name || '')), pics = [], words = [], out = { images: [], texts: [], dims: [], home: null, problems: [] }; let at = 0, last = performance.now(), dropped = 0, share0 = 0;
  const stop = () => { if (signal && signal.aborted) throw aborted(); }, tell = (t, s) => { if (onProgress && !(signal && signal.aborted)) try { onProgress(t, Math.min(1, s)); } catch (e) { /* the page's own matter */ } };
  const put = (e) => { pics.push(e); if (pics.length > 40) { pics.sort((a, b) => b.worth - a.worth); const x = pics.pop(); if (!x.part) dropped++; } };
  const ctx = {
    out, signal, files, stop,
    /** stops when asked to, and lets the page breathe every few milliseconds */
    async tick() { stop(); if (performance.now() - last > 20) { await new Promise((r) => setTimeout(r, 0)); last = performance.now(); stop(); } },
    step(t, s = 0) { share0 = Math.max(share0, (at + s) / Math.max(1, files.length)); tell(t, share0); },
    problem(name, why, fix) { if (out.problems.length < 30 && !out.problems.some((p) => p.name === name && p.why === why)) out.problems.push({ name, why, fix }); },
    text(name, t, worth = 1) { const s = tidyText(t); if (s && words.length < 200) words.push({ name, text: s.length > MAX_CHARS ? s.slice(0, MAX_CHARS) + '…' : s, worth }); },
    dim(name, w, d, h) { const r = (v) => Math.round(v * 100) / 100; if (w > 0 && d > 0 && out.dims.length < 30) out.dims.push({ name, w: r(w), d: r(d), ...(h > 0 ? { h: r(h) } : {}) }); },
    /** a picture source -> one entry, and for a large flat sheet also its four parts, where small figures can be read */
    async image(src, name, { size, kind, worth, note, words: said = '', drawn = false, feetPerSource = 0, trim = false, parts = true, keepBlank = false } = {}) {
      stop(); const [w, h] = size || [src.width, src.height]; if (w < 24 || h < 24) return false; let c = shrink(src, 3400, [0, 0, w, h]), k = c.width / w; const seen = look(c);
      if (seen.blank && !keepBlank) { free(c); if (trim) return false; throw new Plain('The picture is blank.', 'Choose another picture.'); }
      if (trim && seen.flat && seen.box[2] * seen.box[3] < c.width * c.height * 0.92) { const t = shrink(c, 3400, seen.box); free(c); c = t; }
      const all = `${baseName(name)} ${said}`, flat = drawn || seen.flat, what = kind || (PLANNY.test(all.replace(/[_-]/g, ' ')) ? 'plan' : flat ? (SIDEWAYS.test(all.replace(/[_-]/g, ' ')) ? 'drawing' : 'plan') : 'photo');
      const small = shrink(c), e = await encode(small, flat), f = feetPerSource ? feetPerSource / k * (c.width / e.w) : 0, value = worth ?? ({ plan: 100, model: 55, drawing: 50, photo: 40 }[what]); free(small);
      put({ worth: value - pics.length * 0.01, blob: e.blob, name, kind: what, w: e.w, h: e.h, ...(f ? { feetPerPixel: +f.toPrecision(5) } : {}), ...(note ? { note } : {}) });
      if (parts && flat && what === 'plan' && Math.max(c.width, c.height) > 2300 && Math.min(c.width, c.height) > 1100 && value >= 80) for (let i = 0; i < 4; i++) { await ctx.tick(); const pw = Math.round(c.width * 0.54), ph = Math.round(c.height * 0.54), box = [i % 2 ? c.width - pw : 0, i > 1 ? c.height - ph : 0, pw, ph], q = shrink(c, LONG, box); if (!look(q).blank) { const b = await encode(q, true); put({ part: true, worth: 45 - pics.length * 0.05, blob: b.blob, name: `${name} (${i > 1 ? 'lower' : 'upper'} ${i % 2 ? 'right' : 'left'} part)`, kind: what, w: b.w, h: b.h, ...(f ? { feetPerPixel: +(feetPerSource / k * (box[2] / b.w)).toPrecision(5) } : {}), note: 'Closer look at a part of the sheet, for small lettering.' }); } free(q); }
      free(c); return true;
    },
    async dataPicture(url, name) { const m = /^data:([^;,]+)[^,]*?(;base64)?,(.*)$/s.exec(url); if (!m) return; try { const u = m[2] ? bytesOf64(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3])); if (/svg/.test(m[1])) await readSvg(ctx, decode(u), name); else if (u.length > 3000) await readImage(ctx, new Blob([u], { type: m[1] }), name, { worth: 38 }); } catch (e) { stop(); } },
    readImage: (blob, name, o) => readImage(ctx, blob, name, o),
    readImageOrSvg: async (blob, name) => (/svg/.test(blob.type) ? readSvg(ctx, await blob.text(), name) : readImage(ctx, blob, name)),
    /** a file inside another one */
    async child(blob, name, depth) { try { stop(); await readOne(ctx, blob, name, depth); return true; } catch (e) { stop(); ctx.problem(name, ...plainOf(e)); return false; } },
  };
  const work = async () => {
    stop(); const used = new Set();
    for (const f of files.slice(0, MAX_FILES)) {
      const name = String(f.name || 'file').slice(0, 120), key = `${name}|${f.size}`; if (used.has(key)) { at++; continue; } used.add(key); ctx.step(`Reading ${name}`); await ctx.tick();
      if (extOf(name) === 'bin' && files.some((g) => extOf(g.name) === 'gltf')) { at++; continue; } if (extOf(name) === 'mtl') { at++; continue; } // belongs to the model beside it
      try { await readOne(ctx, f, name, 0); } catch (e) { stop(); ctx.problem(name, ...plainOf(e)); if (!(e instanceof Plain)) console.warn('file not read', e); } at++;
    }
    if (files.length > MAX_FILES) ctx.problem('Files', `Only the first ${MAX_FILES} of ${files.length} files were read.`, 'Choose the plans and the best photos.');
    stop(); pics.sort((a, b) => b.worth - a.worth); dropped += pics.slice(MAX_IMAGES).filter((p) => !p.part).length;
    out.images = pics.slice(0, MAX_IMAGES).map(({ worth, part, ...p }) => p); if (dropped) ctx.problem('Pictures', `Only the ${MAX_IMAGES} most useful pictures are used, and ${dropped} ${dropped === 1 ? 'was' : 'were'} left out.`, 'Choose fewer files if one that matters is missing.');
    // every text gets a fair part of the room there is; short ones leave theirs to the long ones
    words.sort((a, b) => b.worth - a.worth); let left = MAX_CHARS, sum = words.reduce((a, t) => a + t.worth, 0); const lot = new Map(); for (const t of words.slice().sort((a, b) => a.text.length / a.worth - b.text.length / b.worth)) { const n = Math.min(t.text.length, Math.floor(left * t.worth / sum)); lot.set(t, n); left -= n; sum -= t.worth; }
    out.texts = words.map((t) => ({ name: t.name, text: lot.get(t) < t.text.length ? t.text.slice(0, Math.max(0, lot.get(t) - 1)) + '…' : t.text })).filter((t) => t.text.length > 1); tell('Done', 1); return out;
  };
  if (!signal) return work(); if (signal.aborted) throw aborted(); let off; const p = work(); p.catch(() => {});
  try { return await Promise.race([p, new Promise((_, no) => { off = () => no(aborted()); signal.addEventListener('abort', off); })]); } finally { signal.removeEventListener('abort', off); }
}
function plainOf(e) {
  if (e instanceof Plain) return [e.why, e.fix]; const m = String((e && e.message) || e);
  if (/allocation|out of memory|array length|string length|array buffer/i.test(m)) return ['The file needs more memory than this browser has.', 'Close other tabs, or export a smaller version.'];
  if (/dynamically imported|module script|import/i.test(m)) return ['The part of this page that reads such files did not load.', 'Check the connection, load the page again and try once more.'];
  return ['The file is damaged, or made in a way that could not be read.', 'Save or export it again, best as PDF, PNG or JPEG.'];
}
