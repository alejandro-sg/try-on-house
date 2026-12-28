/* Light for a generated house: how much sky, lamp light and sunlight thrown back from floors and walls reaches every corner of the shell,
 * and small grids of the same for the things that stand in the rooms. Rays are traced once and reused for every bounce and every light. */
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { FT } from '../lit.js';
import { offset } from './build.js';
import { inside, bounds } from './plan.js';

const SKY = 0.85, SUN = 4 / Math.PI, RAD = Math.PI / 180, LAMP = 0.2, L5 = 15;
const pause = () => new Promise((ok) => setTimeout(ok));
function cosineSet(n) { const out = []; for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n), a = i * 2.399963; out.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]); } return out; }
function sphereSet(n) { const out = []; for (let i = 0; i < n; i++) { const z = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - z * z), a = i * 2.399963; out.push([r * Math.cos(a), r * Math.sin(a), z]); } return out; }

/** `house` from buildHouse. Adds manifest.probes, gives {probes: Uint8Array} and a `vl` (light per corner) to every mesh of the shell */
export async function bakeHouse(house, { rays = 64, around = 96, bounces = 3, step = () => {} } = {}) {
  const { manifest: M, meshes } = house, defs = Object.fromEntries(M.materials.map((m) => [m.name, m])), solid = meshes.filter((m) => defs[m.mat].kind === 'std'), shell = solid.filter((m) => !m.built);
  let last = Date.now(); const breathe = async (label, k) => { if (Date.now() - last > 60) { step(label, k); await pause(); last = Date.now(); } };

  /* everything light can hit, in feet with z up */
  let nv = 0, nt = 0; for (const m of solid) { m.at = nv; nv += m.pos.length / 3; nt += m.idx.length / 3; }
  const P = new Float32Array(nv * 3), I = new Uint32Array(nt * 3), triMesh = new Uint16Array(nt); let t = 0;
  solid.forEach((m, k) => { for (let i = 0; i < m.pos.length; i += 3) { P[m.at * 3 + i] = m.pos[i] / FT; P[m.at * 3 + i + 1] = -m.pos[i + 2] / FT; P[m.at * 3 + i + 2] = m.pos[i + 1] / FT; } for (let i = 0; i < m.idx.length; i += 3) { I[t * 3] = m.idx[i] + m.at; I[t * 3 + 1] = m.idx[i + 1] + m.at; I[t * 3 + 2] = m.idx[i + 2] + m.at; triMesh[t++] = k; } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(I, 1));
  const bvh = new MeshBVH(g, { indirect: true }), ray = new THREE.Ray();
  const first = (o, d, far = 1e4) => { ray.origin.fromArray(o); ray.direction.fromArray(d); return bvh.raycastFirst(ray, THREE.DoubleSide, 0, far); };
  await breathe('Lighting', 0);

  const rooms = new Map(M.rooms.map((r) => [`${r.slug}|${r.level}`, { ...r, ring: offset(r.poly, 0.18), group: r.lampGroup, sum: new Float32Array(L5), n: 0 }])), levelOf = (m) => (m.level === 'f2' || (m.level === 'ceil2' && M.two) ? 2 : 1), roomFor = (m) => (m.side === 'in' ? rooms.get(`${m.room}|${levelOf(m)}`) || rooms.get(`${m.room}|1`) || rooms.get(`${m.room}|2`) : null);
  const pull = (p, ring) => { if (inside(p[0], p[1], ring)) return; let best = 1e9, x = p[0], y = p[1]; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], s = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))), qx = a[0] + dx * s, qy = a[1] + dy * s, d = (qx - p[0]) ** 2 + (qy - p[1]) ** 2; if (d < best) { best = d; x = qx; y = qy; } } p[0] = x; p[1] = y; };

  /* daylight comes in by windows: each is a few small panes to aim at */
  const panes = new Map(); for (const o of M.openings) { if (!o.rooms.includes('outside') || !(o.kind === 'window' || o.style === 'slider')) continue; const id = o.rooms.find((r) => r !== 'outside'), r = M.rooms.find((q) => q.slug === id && q.level === o.level) || M.rooms.find((q) => q.slug === id); if (!r) continue; const [x0, y0, x1, y1] = o.rect, X = x1 - x0 > y1 - y0, c = r.centre, n = X ? [0, Math.sign(c[1] - (y0 + y1) / 2) || 1, 0] : [Math.sign(c[0] - (x0 + x1) / 2) || 1, 0, 0], w = X ? x1 - x0 : y1 - y0, h = o.head - o.sill, nu = Math.max(2, Math.min(4, Math.round(w / 1.6))), nz = 3, list = panes.get(r.lampGroup) || panes.set(r.lampGroup, []).get(r.lampGroup); for (let i = 0; i < nu; i++) for (let j = 0; j < nz; j++) { const s = (i + 0.5) / nu, z = o.sill + h * (j + 0.5) / nz; list.push({ c: X ? [x0 + w * s, (y0 + y1) / 2, z] : [(x0 + x1) / 2, y0 + w * s, z], n, a: w * h / nu / nz * 0.82 }); } }
  const lampsOf = new Map(); for (const l of M.lights) { const r = rooms.get(`${l.room}|${l.level}`); if (r) (lampsOf.get(r.group) || lampsOf.set(r.group, []).get(r.group)).push(l); }
  const suns = ['bounceAM', 'bounceNoon', 'bouncePM'].map((k) => { const s = M.lighting.bounceSuns[k], a = (M.lighting.frontAzimuth - s.az) * RAD, e = s.el * RAD; return [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)]; });

  /* what a point sees: where its rays land, how much of each window and lamp reaches it. Hits are kept as (triangle, weight) */
  const inOf = (k) => solid[k].side === 'in';
  const dir = [0, 0, 0], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  /** light through windows to a point: calls use(w, hit or null, direction) with w = share of what the point sees, before its cosine */
  function throughWindows(o, group, use) { for (const p of panes.get(group) || []) { const d = sub(p.c, o), r2 = Math.max(0.6, d[0] * d[0] + d[1] * d[1] + d[2] * d[2]), r = Math.sqrt(r2), v = [d[0] / r, d[1] / r, d[2] / r], cw = -(v[0] * p.n[0] + v[1] * p.n[1] + v[2] * p.n[2]); if (cw < 0.03) continue; use(p.a * cw / (r2 + p.a * 0.4) / Math.PI, v); } }

  /* ---------- the shell ---------- */
  const verts = shell.reduce((s, m) => s + m.pos.length / 3, 0), E = new Float32Array(nv * L5), direct = new Float32Array(nv * L5), set = cosineSet(rays), hitT = new Int32Array(verts * rays), hitB = new Uint8Array(verts * rays), winT = [], winW = [], winV = []; let k = 0;
  const N = [0, 0, 0], o = [0, 0, 0];
  for (const m of shell) {
    const r = roomFor(m), n = m.pos.length / 3; m.k = k;
    for (let i = 0; i < n; i++, k++) {
      const v = m.at + i; N[0] = m.nrm[i * 3]; N[1] = -m.nrm[i * 3 + 2]; N[2] = m.nrm[i * 3 + 1]; for (let c = 0; c < 3; c++) o[c] = P[v * 3 + c]; if (r) pull(o, r.ring); for (let c = 0; c < 3; c++) o[c] += N[c] * 0.1; if (r) o[2] = Math.max(r.floorZ + 0.1, Math.min(r.ceiling.z - 0.1, o[2]));
      const a = Math.abs(N[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], T = [N[1] * a[2] - N[2] * a[1], N[2] * a[0] - N[0] * a[2], N[0] * a[1] - N[1] * a[0]], tl = Math.hypot(...T); T[0] /= tl; T[1] /= tl; T[2] /= tl; const B = [N[1] * T[2] - N[2] * T[1], N[2] * T[0] - N[0] * T[2], N[0] * T[1] - N[1] * T[0]];
      let open = 0;
      for (let q = 0; q < rays; q++) { const s = set[q]; for (let c = 0; c < 3; c++) dir[c] = T[c] * s[0] + B[c] * s[1] + N[c] * s[2]; const h = first(o, dir), at = k * rays + q; if (!h || (r && !inOf(triMesh[h.faceIndex]))) { hitT[at] = -1; if (!r) open += dir[2] > -0.02 ? SKY : 0.12; continue; } hitT[at] = h.faceIndex; hitB[at] = nearestCorner(h); }
      const D = v * L5; if (!r) for (let c = 0; c < 3; c++) direct[D + c] = open / rays;
      if (r) { throughWindows(o, r.group, (w, u) => { const cn = u[0] * N[0] + u[1] * N[1] + u[2] * N[2]; if (cn < 0.02) return; const h = first(o, u); if (!h) { for (let c = 0; c < 3; c++) direct[D + c] += SKY * w * cn * (u[2] > 0 ? 1 : 0.2); } else if (!inOf(triMesh[h.faceIndex])) { winV.push(v); winT.push(I[h.faceIndex * 3 + nearestCorner(h)]); winW.push(w * cn); } });
        for (const l of lampsOf.get(r.group) || []) { const d = sub(l.at, o), r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], len = Math.sqrt(r2); if (len > 34) continue; const u = [d[0] / len, d[1] / len, d[2] / len], cn = u[0] * N[0] + u[1] * N[1] + u[2] * N[2]; if (cn <= 0) continue; if (first(o, u, len - 0.35)) continue; const e = l.w * (0.25 + 0.75 * Math.max(0, u[2])) * cn / (r2 + 1.5); for (let c = 0; c < 3; c++) direct[D + 3 + c] += e; } }
      for (let s = 0; s < 3; s++) { const u = suns[s], cn = u[0] * N[0] + u[1] * N[1] + u[2] * N[2]; if (cn > 0.01 && !first(o, u)) E[D + 6 + s * 3] = cn; } // the sun itself, only to be thrown on
      if (!(k & 63)) await breathe('Lighting', k / verts * 0.75);
    }
  }
  function nearestCorner(h) { const f = h.faceIndex, x = h.point.x, y = h.point.y, z = h.point.z; let b = 0, bd = 1e9; for (let c = 0; c < 3; c++) { const i = I[f * 3 + c] * 3, d = (P[i] - x) ** 2 + (P[i + 1] - y) ** 2 + (P[i + 2] - z) ** 2; if (d < bd) { bd = d; b = c; } } return b; }

  /* light given off by every corner, then gathered again, a few times over */
  const albedo = solid.map((m) => { const c = defs[m.mat].avg || defs[m.mat].color, g = (c[0] + c[1] + c[2]) / 3; return c.map((v) => Math.min(0.8, g + (v - g) * 0.15)); }), sunHit = new Float32Array(nv * 3); for (let v = 0; v < nv; v++) for (let s = 0; s < 3; s++) sunHit[v * 3 + s] = E[v * L5 + 6 + s * 3];
  E.set(direct); const B = new Float32Array(nv * L5), next = new Float32Array(nv * L5), roomMean = solid.map((m) => roomFor(m)), outMean = new Float32Array(L5);
  function giveOff() { // what leaves each corner: colour x light. Built-in pieces take the average of their room
    for (const r of rooms.values()) { r.sum.fill(0); r.n = 0; } outMean.fill(0); let on = 0;
    for (const m of shell) { const r = roomFor(m), n = m.pos.length / 3; if (!r) { if (m.sid === 'lawn') { for (let i = 0; i < n; i += 3) { for (let l = 0; l < L5; l++) outMean[l] += E[(m.at + i) * L5 + l] + (l > 5 ? sunHit[(m.at + i) * 3 + Math.floor((l - 6) / 3)] * SUN : 0); on++; } } continue; } for (let i = 0; i < n; i++) { for (let l = 0; l < L5; l++) r.sum[l] += E[(m.at + i) * L5 + l]; r.n++; } }
    solid.forEach((m, j) => { const A = albedo[j], n = m.pos.length / 3, r = roomMean[j]; for (let i = 0; i < n; i++) { const D = (m.at + i) * L5; for (let l = 0; l < L5; l++) { const e = m.built ? (r && r.n ? r.sum[l] / r.n : on ? outMean[l] / on * 0.6 : 0) : E[D + l] + (l > 5 ? sunHit[(m.at + i) * 3 + Math.floor((l - 6) / 3)] * SUN : 0); B[D + l] = A[l % 3] * e; } } });
  }
  for (let b = 0; b < bounces; b++) {
    giveOff(); next.set(direct); k = 0;
    for (const m of shell) { const n = m.pos.length / 3; for (let i = 0; i < n; i++, k++) { const D = (m.at + i) * L5; for (let q = k * rays; q < (k + 1) * rays; q++) { const f = hitT[q]; if (f < 0) continue; const S = I[f * 3 + hitB[q]] * L5; for (let l = 0; l < L5; l++) next[D + l] += B[S + l] / rays; } if (!(k & 511)) await breathe('Lighting', 0.75 + 0.08 * (b + k / verts) / bounces); } }
    for (let q = 0; q < winV.length; q++) { const D = winV[q] * L5, S = winT[q] * L5; for (let l = 0; l < L5; l++) next[D + l] += B[S + l] * winW[q]; }
    E.set(next);
  }
  giveOff();
  /* even out what is left of the sampling, between neighbouring corners of one surface */
  for (const m of shell) {
    const n = m.pos.length / 3, own = new Uint32Array(n), seen = new Map(); let c = 0; // corners at one place, facing one way, count as one
    for (let i = 0; i < n; i++) { const key = [0, 1, 2].map((a) => Math.round(m.pos[i * 3 + a] * 200)).join() + [0, 1, 2].map((a) => Math.round(m.nrm[i * 3 + a] * 4)).join(); let w = seen.get(key); if (w === undefined) seen.set(key, w = c++); own[i] = w; }
    let V = new Float32Array(c * L5); const many = new Float32Array(c); for (let i = 0; i < n; i++) { many[own[i]]++; for (let l = 0; l < L5; l++) V[own[i] * L5 + l] += E[(m.at + i) * L5 + l]; } for (let i = 0; i < c; i++) for (let l = 0; l < L5; l++) V[i * L5 + l] /= many[i];
    for (let pass = 0; pass < (roomFor(m) ? 4 : 2); pass++) { const sum = new Float32Array(c * L5), w = new Float32Array(c); for (let q = 0; q < m.idx.length; q += 3) for (let e = 0; e < 3; e++) { const a = own[m.idx[q + e]], b = own[m.idx[q + (e + 1) % 3]]; if (a === b) continue; const i = m.idx[q + e] * 3, j = m.idx[q + (e + 1) % 3] * 3, g = 1 / (0.3 + Math.hypot(m.pos[i] - m.pos[j], m.pos[i + 1] - m.pos[j + 1], m.pos[i + 2] - m.pos[j + 2])); w[a] += g; w[b] += g; for (let l = 0; l < L5; l++) { sum[a * L5 + l] += V[b * L5 + l] * g; sum[b * L5 + l] += V[a * L5 + l] * g; } } for (let i = 0; i < c; i++) if (w[i]) for (let l = 0; l < L5; l++) V[i * L5 + l] = V[i * L5 + l] * 0.5 + sum[i * L5 + l] / w[i] * 0.5; }
    for (let i = 0; i < n; i++) for (let l = 0; l < L5; l++) E[(m.at + i) * L5 + l] = V[own[i] * L5 + l];
  }

  /* ---------- grids in the rooms and around the house ---------- */
  let topOf = 20; for (const m of shell) if (!roomFor(m) && m.level === 'roof') for (let i = 1; i < m.pos.length; i += 3) topOf = Math.max(topOf, m.pos[i] / FT);
  const grids = [], pts = []; const axis = (a, b, s, max = 24) => { const n = Math.max(2, Math.min(max, Math.round((b - a) / s) + 1)); return Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1)); };
  for (const r of rooms.values()) { const b = bounds(r.ring), x = axis(b[0] + 0.4, b[2] - 0.4, 2.2), y = axis(b[1] + 0.4, b[3] - 0.4, 2.2), h = r.ceiling.z - r.floorZ, z = [0.35, 2.2, 4.5, h - 1.9, h - 0.35].map((v) => r.floorZ + v); grids.push({ room: r.slug, level: r.level, offset: pts.length, dims: [x.length, y.length, z.length], x: [x[0], x[x.length - 1]], y: [y[0], y[y.length - 1]], z }); for (const c of z) for (const q of y) for (const p of x) pts.push({ o: [p, q, c], r }); }
  { const b = bounds(M.yard), x = axis(b[0], b[2], 5.5, 26), y = axis(b[1], b[3], 5.5, 26), z = [M.grade + 0.4, M.grade + 2.6, M.grade + 6, 11, topOf + 3]; grids.push({ room: 'outside', level: 0, offset: pts.length, dims: [x.length, y.length, z.length], x: [x[0], x[x.length - 1]], y: [y[0], y[y.length - 1]], z }); for (const c of z) for (const q of y) for (const p of x) pts.push({ o: [p, q, c], r: null }); }
  const F = 18, G = new Float32Array(pts.length * 5 * F), ball = sphereSet(around), feet = M.footprint.feet || [M.footprint.f1], covered = (p) => p[2] < topOf + 1 && feet.some((f) => inside(p[0], p[1], f));
  const face = (u, f) => (f & 1 ? -1 : 1) * u[f >> 1], weight = Array.from({ length: 6 }, (_, f) => 1 / ball.reduce((s, u) => s + Math.max(0, face(u, f)), 0)), dark = [], buried = [];
  for (let q = 0; q < pts.length; q++) {
    const { r } = pts[q], p = pts[q].o.slice(), at = q * 5 * F; if (r) pull(p, r.ring); else if (covered(p)) { dark.push(q); continue; }
    const give = (u, w, get) => { for (let f = 0; f < 6; f++) { const c = face(u, f); if (c <= 0) continue; for (let l = 0; l < 5; l++) for (let j = 0; j < 3; j++) G[at + l * F + f * 3 + j] += get(l * 3 + j) * c * (w || weight[f]); } };
    let within = 0;
    for (const u of ball) { const h = first(p, u); if (r && h && solid[triMesh[h.faceIndex]].built && h.face.normal.x * u[0] + h.face.normal.y * u[1] + h.face.normal.z * u[2] > 0) within++; if (!h || (r && !inOf(triMesh[h.faceIndex]))) { if (!r) give(u, 0, (l) => (l < 3 ? (u[2] > -0.02 ? SKY : 0.12) : l < 6 ? 0 : u[2] < 0 ? outMean[l] * 0 + 0.1 : 0)); continue; } const S = I[h.faceIndex * 3 + nearestCorner(h)] * L5; give(u, 0, (l) => B[S + l]); }
    if (r) { throughWindows(p, r.group, (w, u) => { const h = first(p, u); if (!h) give(u, w, (l) => (l < 3 ? SKY : 0)); else if (!inOf(triMesh[h.faceIndex])) { const S = I[h.faceIndex * 3 + nearestCorner(h)] * L5; give(u, w, (l) => B[S + l]); } });
      for (const l of lampsOf.get(r.group) || []) { const d = sub(l.at, p), r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], len = Math.sqrt(r2); if (len > 34 || len < 0.2) continue; const u = [d[0] / len, d[1] / len, d[2] / len]; if (first(p, u, len - 0.35)) continue; const e = l.w * (0.25 + 0.75 * Math.max(0, u[2])) / (r2 + 1.5); give(u, e, (i) => (i > 2 && i < 6 ? 1 : 0)); } }
    if (within > ball.length * 0.35) buried.push(q); // inside a cabinet or under the stairs
    if (!(q & 31)) await breathe('Lighting', 0.83 + 0.16 * q / pts.length);
  }
  { const no = new Set(buried); for (const q of buried) { let best = -1, bd = 1e9; const a = pts[q]; for (let j = 0; j < pts.length; j++) { const b = pts[j]; if (b.r !== a.r || no.has(j)) continue; const d = (b.o[0] - a.o[0]) ** 2 + (b.o[1] - a.o[1]) ** 2 + (b.o[2] - a.o[2]) ** 2 * 0.5; if (d < bd) { bd = d; best = j; } } if (best >= 0) G.copyWithin(q * 5 * F, best * 5 * F, (best + 1) * 5 * F); } }
  for (const q of dark) { let best = -1, bd = 1e9; const g0 = grids[grids.length - 1]; for (let j = g0.offset; j < pts.length; j++) { if (covered(pts[j].o) || pts[j].o[2] !== pts[q].o[2]) continue; const d = (pts[j].o[0] - pts[q].o[0]) ** 2 + (pts[j].o[1] - pts[q].o[1]) ** 2; if (d < bd) { bd = d; best = j; } } if (best >= 0) G.copyWithin(q * 5 * F, best * 5 * F, (best + 1) * 5 * F); }

  /* ---------- lamps to one level in every room, then everything to bytes ---------- */
  const gain = new Map(); for (const id of Object.keys(M.lampGroups)) { let s = 0, n = 0; for (const m of shell) { const r = roomFor(m); if (!r || r.group !== id || Math.abs(m.nrm[1]) > 0.9) continue; for (let i = 0; i < m.pos.length / 3; i += 2) { s += E[(m.at + i) * L5 + 4]; n++; } } gain.set(id, s > 0 ? LAMP / (s / n) : 0); }
  for (const m of shell) { const r = roomFor(m); if (r) { const c = gain.get(r.group); for (let i = 0; i < m.pos.length / 3; i++) for (let j = 3; j < 6; j++) E[(m.at + i) * L5 + j] *= c; } }
  pts.forEach(({ r }, q) => { if (r) for (let j = 0; j < F; j++) G[q * 5 * F + F + j] *= gain.get(r.group); });
  { const f = 0.0055 ** 2, lift = (A, i) => { A[i] = Math.sqrt(A[i] * A[i] + f); }; // no room is pitch dark by day: the eye fills in what little light goes round corners
    for (const m of shell) if (roomFor(m)) for (let i = 0; i < m.pos.length / 3; i++) for (let c = 0; c < 3; c++) lift(E, (m.at + i) * L5 + c); pts.forEach(({ r }, q) => { if (r) for (let j = 0; j < F; j++) lift(G, q * 5 * F + j); }); }
  const tops = [0, 1, 2, 3, 4].map((l) => { const all = []; for (const m of shell) for (let i = 0; i < m.pos.length / 3; i += 3) all.push(E[(m.at + i) * L5 + l * 3 + 1]); for (let q = 0; q < pts.length; q += 2) for (let f = 0; f < 6; f++) all.push(G[q * 5 * F + l * F + f * 3 + 1]); all.sort((a, b) => a - b); return Math.max(0.05, all[Math.floor(all.length * 0.998)] * 1.05); }), code = (v, l) => Math.min(255, Math.round(Math.sqrt(Math.max(0, v) / tops[l]) * 255));
  for (const m of shell) { const n = m.pos.length / 3, vl = new Uint8Array(n * 20); for (let i = 0; i < n; i++) for (let l = 0; l < 5; l++) for (let c = 0; c < 3; c++) vl[i * 20 + l * 4 + c] = code(E[(m.at + i) * L5 + l * 3 + c], l); m.vl = vl; }
  const probes = new Uint8Array(G.length); for (let i = 0; i < G.length; i++) probes[i] = code(G[i], Math.floor((i % (5 * F)) / F));
  M.probes = { scales: tops.map((v) => Math.round(v * 1e5) / 1e5), grids };
  for (const m of solid) { delete m.at; delete m.k; }
  return probes;
}
/** the light of a house as one block of bytes, and back */
export function packLight(house, probes) { const shell = house.meshes.filter((m) => m.vl), head = new TextEncoder().encode(JSON.stringify({ probes: house.manifest.probes, n: probes.length, shell: shell.map((m) => m.vl.length) })), out = new Uint8Array(4 + head.length + probes.length + shell.reduce((s, m) => s + m.vl.length, 0)); new DataView(out.buffer).setUint32(0, head.length); out.set(head, 4); let at = 4 + head.length; out.set(probes, at); at += probes.length; for (const m of shell) { out.set(m.vl, at); at += m.vl.length; } return out; }
export function unpackLight(house, bytes) {
  const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0), h = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + n))), kind = Object.fromEntries(house.manifest.materials.map((m) => [m.name, m.kind])), shell = house.meshes.filter((m) => !m.built && kind[m.mat] === 'std');
  if (h.shell.length !== shell.length || shell.some((m, i) => m.pos.length / 3 * 20 !== h.shell[i])) return null; let at = 4 + n; const probes = bytes.slice(at, at += h.n); for (const m of shell) { m.vl = bytes.slice(at, at += m.pos.length / 3 * 20); } house.manifest.probes = h.probes; return probes;
}
