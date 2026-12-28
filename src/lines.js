/* The lines of the house: its true edges, taken from the triangles once, cleaned of the seams between parts, joined into long strokes and drawn by hand. */
import * as THREE from 'three';
import { INK_GLSL, inkU } from './ink.js';

const COS = Math.cos(28 * Math.PI / 180), SMALL = 0.012, WEIGHT = { wall: 1, siding: 1.1, roof: 1.25, 'fixed:foundation': 0.9, trim: 0.55, xtrim: 0.7, ceiling: 0.9, floor: 0.7, frontdoor: 0.85, garagedoor: 0.7, winframes: 0.55, fence: 0.6, cab: 0.8, counter: 0.9, appliances: 0.8 };
const kind = (sid) => sid.split(':').slice(0, sid.startsWith('fixed') ? 2 : 1).join(':');

/** creases and rims of one part: [ax, ay, az, bx, by, bz, normals of the faces beside it]; `bend` tells round things from boxes */
function creases(p) {
  const key = new Map(), id = (i) => { const k = `${Math.round(p.pos[i * 3] * 2e3)},${Math.round(p.pos[i * 3 + 1] * 2e3)},${Math.round(p.pos[i * 3 + 2] * 2e3)}`; let v = key.get(k); if (v === undefined) key.set(k, v = i); return v; };
  const edges = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < p.idx.length; i += 3) {
    const v = [id(p.idx[i]), id(p.idx[i + 1]), id(p.idx[i + 2])]; if (v[0] === v[1] || v[1] === v[2] || v[2] === v[0]) continue;
    a.fromArray(p.pos, v[0] * 3); b.fromArray(p.pos, v[1] * 3); c.fromArray(p.pos, v[2] * 3); n.subVectors(b, a).cross(t.subVectors(c, a)); if (n.lengthSq() < 1e-14) continue; n.normalize();
    const q = p.nrm, s = p.idx[i] * 3; if (n.x * q[s] + n.y * q[s + 1] + n.z * q[s + 2] < 0) n.negate(); // the way the part faces
    for (let k = 0; k < 3; k++) { const u = v[k], w = v[(k + 1) % 3], o = v[(k + 2) % 3], e = u < w ? `${u}_${w}` : `${w}_${u}`; let E = edges.get(e); if (!E) edges.set(e, E = { u, w, f: [] }); E.f.push([n.x, n.y, n.z, o]); }
  }
  const out = []; let soft = 0, all = 0;
  for (const E of edges.values()) {
    const [f, g] = E.f; let keep = E.f.length !== 2; if (!keep) { const d = f[0] * g[0] + f[1] * g[1] + f[2] * g[2]; keep = d < COS; if (d < 0.9995) { all++; if (!keep) soft++; } }
    if (keep) out.push({ a: [...p.pos.slice(E.u * 3, E.u * 3 + 3)], b: [...p.pos.slice(E.w * 3, E.w * 3 + 3)], f: E.f.map((q) => [q[0], q[1], q[2], ...p.pos.slice(q[3] * 3, q[3] * 3 + 3)]) });
  }
  return { out, round: soft > 8 && soft > all * 0.3 };
}

export function houseLines(house, ink) {
  const V = (q) => new THREE.Vector3(q[0], q[1], q[2]), ray = new THREE.Ray(), runs = [], round = new Set(); let rnd = 7; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const seen = new Set(), p = new THREE.Vector3(), o = new THREE.Vector3(), d = new THREE.Vector3(), m = new THREE.Vector3();
  for (const part of house.parts) {
    const k = kind(part.sid); if (part.kind === 'glass' || k === 'lawn' || /^fixed:(grass|street)$/.test(part.sid)) continue; // the lawn ends where the walk, the beds and the drive draw their own edge
    const { out, round: r } = creases(part); if (r && part.built) { round.add(part); continue; }
    for (const E of out) {
      const A = V(E.a), B = V(E.b), len = A.distanceTo(B); if (len < SMALL) continue;
      if (part.built) { runs.push({ A, B, part, k, len }); continue; }
      /* a stretch of the edge is a seam when the same finish goes on, in the same plane, beyond it */
      d.subVectors(B, A).normalize(); const N = Math.max(2, Math.min(60, Math.ceil(len / 0.22))), keep = [];
      for (let i = 0; i < N; i++) {
        p.lerpVectors(A, B, (i + 0.5) / N); let seam = false;
        for (const f of E.f) { o.set(f[3], f[4], f[5]).sub(p); o.addScaledVector(d, -o.dot(d)).normalize().multiplyScalar(-0.012); // away from the face, across the edge
          ray.origin.set(p.x + o.x + f[0] * 0.01, p.y + o.y + f[1] * 0.01, p.z + o.z + f[2] * 0.01); ray.direction.set(-f[0], -f[1], -f[2]);
          const h = house.solid.bvh.raycastFirst(ray, THREE.DoubleSide); if (h && h.distance < 0.0145) { const q = house.solid.partOf(h.faceIndex); if (q === part || q.sid === part.sid || kind(q.sid) === k && /^(wall|ceiling|siding|roof|trim|xtrim|lawn)$/.test(k)) { if (Math.abs(h.face.normal.x * f[0] + h.face.normal.y * f[1] + h.face.normal.z * f[2]) > 0.995) { seam = true; break; } } } }
        keep.push(!seam);
      }
      for (let i = 0; i < N;) { if (!keep[i]) { i++; continue; } let j = i; while (j < N && keep[j]) j++; const a = A.clone().lerp(B, i / N), b = A.clone().lerp(B, j / N), l = a.distanceTo(b); if (l > SMALL) runs.push({ A: a, B: b, part, k, len: l }); i = j; }
    }
  }
  /* pieces of one line become one stroke */
  const groups = new Map(), out = [];
  for (const r of runs) {
    d.subVectors(r.B, r.A).normalize(); if (d.x < -1e-4 || Math.abs(d.x) <= 1e-4 && (d.y < -1e-4 || Math.abs(d.y) <= 1e-4 && d.z < 0)) { d.negate(); const t = r.A; r.A = r.B; r.B = t; }
    m.copy(r.A).addScaledVector(d, -r.A.dot(d)); const q = (v, s) => Math.round(v * s), key = [r.part.built || 0, r.part.level, r.part.built ? r.part.id : r.k, q(d.x, 200), q(d.y, 200), q(d.z, 200), q(m.x, 90), q(m.y, 90), q(m.z, 90)].join();
    r.t0 = r.A.dot(d); r.t1 = r.B.dot(d); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r);
  }
  for (const g of groups.values()) { g.sort((a, b) => a.t0 - b.t0); let c = null; for (const r of g) { if (c && r.t0 < c.t1 + 0.03) { if (r.t1 > c.t1) { c.t1 = r.t1; c.B = r.B; } } else { c = { ...r }; out.push(c); } } }
  const list = [];
  for (const r of out) { // two parts with the same edge draw it once
    const a = r.A, b = r.B, len = a.distanceTo(b), key = [a.x + b.x, a.y + b.y, a.z + b.z, len].map((v) => Math.round(v * 60)).join(); if (seen.has(key)) continue; seen.add(key);
    const w = WEIGHT[r.k] || (r.part.built ? 0.6 : 0.75), big = /^(wall|siding|roof|fixed:foundation|xtrim|ceiling|garagedoor|frontdoor|cab|counter|drive|walk|patio|porch|fixed:sidewalk)$/.test(r.k);
    list.push([a, b, r.part.id, rand(), w, big ? Math.min(0.16, len * 0.09) : Math.min(0.03, len * 0.06)]);
    if (len > 3.2 && /^(siding|roof|fixed:foundation|drive|walk|xtrim)$/.test(r.k)) list.push([a, b, r.part.id, rand(), 0.4, -(0.5 + rand() * 1.3)]); // the light construction line under it
  }
  const n = list.length, A = new Float32Array(n * 3), B = new Float32Array(n * 3), S = new Float32Array(n * 4);
  list.forEach(([a, b, id, s, w, x], i) => { a.toArray(A, i * 3); b.toArray(B, i * 3); S.set([id, s, w, x], i * 4); });
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 3)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 3)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4)); g.instanceCount = n;
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, uniforms: { ...ink.u, ...inkU, tParts: { value: house.partTexture } },
    vertexShader: `precision highp float; precision highp int; in vec3 position, aA, aB; in vec4 aS; uniform mat4 modelViewMatrix, projectionMatrix; uniform vec2 uRes; uniform float uPx, uOrtho; uniform vec2 uNF; uniform highp sampler2D tParts;
      out vec3 vT; out vec2 vN; flat out vec4 vS; flat out vec3 vE;
      void main() {
        int pi = int( aS.x + 0.5 ); ivec2 pc = ivec2( pi % ${house.PART_W}, pi / ${house.PART_W} * ${house.ROWS} ); vS = aS; vN = vec2( 0.0 ); vT = vec3( 0.0 ); vE = vec3( 0.0 ); gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        if ( texelFetch( tParts, pc + ivec2( 0, 2 ), 0 ).x > 0.5 || texelFetch( tParts, pc + ivec2( 0, 3 ), 0 ).w > 0.5 ) return;
        float len = distance( aA, aB ); vec3 a = ( modelViewMatrix * vec4( aA, 1.0 ) ).xyz, b = ( modelViewMatrix * vec4( aB, 1.0 ) ).xyz, d = ( b - a ) / len; float ra = fract( aS.y * 17.3 ), rb = fract( aS.y * 31.7 ), k = projectionMatrix[1][1] * uRes.y * 0.5;
        float ka = uOrtho > 0.5 ? k : k / max( - a.z, 0.3 ), kb = uOrtho > 0.5 ? k : k / max( - b.z, 0.3 ), over = abs( aS.w ), cap = aS.w < 0.0 ? 1e4 : 15.0 * uPx, t0 = - min( over * ( 0.35 + ra ), cap * ra / ka ), t1 = len + min( over * ( 0.35 + rb ), cap * rb / kb );
        vec3 p = a + d * t0, q = a + d * t1; float near = - uNF.x * 1.2; if ( uOrtho < 0.5 ) { if ( p.z > near && q.z > near ) return; if ( p.z > near ) { float f = ( near - q.z ) / ( p.z - q.z ); t0 = mix( t1, t0, f ); p = a + d * t0; } else if ( q.z > near ) { float f = ( near - p.z ) / ( q.z - p.z ); t1 = mix( t0, t1, f ); q = a + d * t1; } }
        vec4 cp = projectionMatrix * vec4( p, 1.0 ), cq = projectionMatrix * vec4( q, 1.0 ); vec2 sp = cp.xy / cp.w * uRes * 0.5, sq = cq.xy / cq.w * uRes * 0.5, dir = sq - sp; float px = length( dir ); if ( px < 1.2 * uPx ) return; dir /= px; vec2 nn = vec2( - dir.y, dir.x );
        float half_ = 4.2 * uPx; vec4 c = position.x < 0.5 ? cp : cq; c.xy += ( nn * position.y * half_ + dir * ( position.x - 0.5 ) * 2.0 * uPx ) * 2.0 / uRes * c.w;
        gl_Position = c; vT = vec3( position.x < 0.5 ? t0 : t1, position.y * half_ * c.w, c.w ); vN = nn; vE = vec3( t0, t1, px / uPx );
      }`,
    fragmentShader: `precision highp float; precision highp int; in vec3 vT; in vec2 vN; flat in vec4 vS; flat in vec3 vE; out vec4 o; uniform sampler2D tD; uniform vec2 uRes; 
      ${ink.DEPTH} ${INK_GLSL}
      void main() {
        float y = vT.y / vT.z, t = vT.x, L = vE.y - vE.x, ppm = vE.z / L, F = exp2( floor( log2( ppm / 70.0 ) ) ), s = vS.y * 91.0, x = t * F;
        float amp = clamp( vE.z / 90.0, 0.15, 1.0 ), c = ( ( inkN2( vec2( x, s ) ) - 0.5 ) * 1.9 + ( inkN2( vec2( x * 4.3, s + 9.0 ) ) - 0.5 ) * 0.5 ) * uPx * amp, press = 0.72 + 0.56 * inkN2( vec2( x * 0.8 + 4.0, s + 3.0 ) );
        vec2 at = gl_FragCoord.xy - vN * y, h = vN * 2.3 * uPx; vec2 A = ( at + h ) / uRes, B = ( at - h ) / uRes, C = at / uRes;
        vec2 hh = vN * uPx / uRes; float zl = lin( gl_FragCoord.z ), zv = max( lin( texture( tZ, C + hh ).r ), lin( texture( tZ, C - hh ).r ) ), za = lin( texture( tZ, A ).r ), zb = lin( texture( tZ, B ).r ), zc = lin( texture( tZ, C ).r ), far = max( za, max( zb, zc ) ), jump = max( 0.0, abs( za + zb - 2.0 * zc ) - zl * zl * uFoot.x * 3.2 );
        vec4 da = texture( tD, A ), db = texture( tD, B ); float graze = zl * zl * uFoot.x, level = smoothstep( 0.03, 0.01, min( length( texture( tD, C ).rg - 0.5 ), min( length( da.rg - 0.5 ), length( db.rg - 0.5 ) ) ) ); jump *= 1.0 - 0.9 * level * smoothstep( 0.04, 0.12, graze ); zv = max( zv, zc ); if ( zl > zv * 1.0025 + 0.014 + graze * 1.1 * level || max( da.b, db.b ) > 0.997 ) discard;
        float open = 1.0 - min( da.a, db.a ), guide = step( vS.w, 0.0 ), e = min( t - vE.x, vE.y - t ) * ppm, w = vS.z * uPx * ( 0.36 + 0.36 * press + 0.62 * smoothstep( 0.2, 3.5, jump ) * ( 1.0 - guide ) );
        w *= mix( smoothstep( -1.0, 7.0, e ) * ( 1.0 + 0.35 * smoothstep( 26.0, 6.0, e ) ), 1.0, guide ); w *= mix( 1.0, 0.7, smoothstep( 12.0, 40.0, zl ) );
        float ink = clamp( w + 0.5 - abs( y - c ), 0.0, 1.0 ) * min( 1.0, w + 0.45 ) * open * smoothstep( 2.0, 14.0, vE.z ) * mix( 0.78 + 0.2 * press, 0.2, guide ) * mix( 1.0, 0.62, smoothstep( 14.0, 60.0, zl ) );
        if ( ink < 0.01 ) discard; o = vec4( mix( vec3( 0.098, 0.122, 0.176 ), vec3( 0.89, 0.94, 1.0 ), inkDusk( gl_FragCoord.xy / uRes ) ), min( ink, 1.0 ) );
      }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.count_ = n;
  return { mesh, round };
}
