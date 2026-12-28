/* The house made by plan/build.js and lit by plan/bake.js: its parts merged into a few dozen batches. Every vertex carries its part index; a small float
 * texture holds, per part, colour, roughness, metalness, lamp level, highlight and cutaway visibility.
 *   diffuse = albedo * (sky + bounce(AM,Noon,PM) + lamps*group + realtime sun and lamps)
 * Large surfaces read the five light layers from atlases, small ones from values baked per vertex out of the probe grids. */
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { FT } from './lit.js';
import { decodeImage } from './net.js';
import { inRegion } from './recess.js';
import { INK_GLSL, inkU, KIND, seeThrough } from './ink.js';

export const N_POINT = 5, N_SPOT = 4;
const PART_W = 1024, ROWS = 6;
const MAP_CHUNK = () => THREE.ShaderChunk.lights_fragment_maps
  .replace('irradiance += lightMapIrradiance;', '')
  .replace('vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );', '')
  .replace('vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;', '')
  .replace('irradiance += getIBLIrradiance( geometryNormal );', '');
/** lamps only light surfaces of their own lamp group, so they do not shine through walls */
export const MASKED_LIGHTS = () => THREE.ShaderChunk.lights_fragment_begin
  .replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tdirectLight.color *= houseMask( uPointGroup[ i ] );')
  .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', 'getSpotLightInfo( spotLight, geometryPosition, directLight );\n\t\tdirectLight.color *= houseMask( uSpotGroup[ i ] );');
export const MASK_PARS = `uniform float uPointGroup[ ${N_POINT} ]; uniform float uSpotGroup[ ${N_SPOT} ];
  float houseMask( float g ) { return abs( g - HOUSE_GROUP ) < 0.5 ? 1.0 : 0.0; }\n`;
export const lightGroups = { uPointGroup: { value: new Array(N_POINT).fill(-1) }, uSpotGroup: { value: new Array(N_SPOT).fill(-1) } };
export const highlightColor = { value: new THREE.Color(0xc4432b) };

export function probeChunks() {
  return {
    vertexPars: 'varying vec3 vHousePos;\nvarying vec3 vHouseNormal;\n',
    vertexMain: `{ vec4 hp = vec4( transformed, 1.0 ); vec3 hn = objectNormal;
        #ifdef USE_INSTANCING
          hp = instanceMatrix * hp; hn = mat3( instanceMatrix ) * hn;
        #endif
        vHousePos = ( modelMatrix * hp ).xyz; vHouseNormal = normalize( mat3( modelMatrix ) * hn ); }`,
    fragmentPars: `uniform highp sampler3D tProbe;
      uniform vec3 uProbeMin, uProbeMax, uProbeDims; uniform float uProbeZ[6];
      varying vec3 vHousePos; varying vec3 vHouseNormal;
      vec3 houseProbe() {
        vec3 n = normalize( vHouseNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 );
        vec3 hn = vec3( n.x, -n.z, n.y );
        vec3 p = vec3( vHousePos.x, -vHousePos.z, vHousePos.y ) / ${FT} + hn * 0.8;
        vec3 g;
        g.xy = clamp( ( p.xy - uProbeMin.xy ) / ( uProbeMax.xy - uProbeMin.xy ), 0.0, 1.0 ) * ( uProbeDims.xy - 1.0 );
        g.z = 0.0;
        int nz = int( uProbeDims.z );
        for ( int i = 1; i < 6; i++ ) { if ( i < nz ) g.z += clamp( ( p.z - uProbeZ[ i - 1 ] ) / ( uProbeZ[ i ] - uProbeZ[ i - 1 ] ), 0.0, 1.0 ); }
        vec3 size = vec3( uProbeDims.x * 6.0, uProbeDims.y, uProbeDims.z );
        vec3 n2 = hn * hn;
        vec3 face = vec3( hn.x >= 0.0 ? 0.0 : 1.0, hn.y >= 0.0 ? 2.0 : 3.0, hn.z >= 0.0 ? 4.0 : 5.0 );
        return n2.x * texture( tProbe, ( g + vec3( face.x * uProbeDims.x, 0.0, 0.0 ) + 0.5 ) / size ).rgb
             + n2.y * texture( tProbe, ( g + vec3( face.y * uProbeDims.x, 0.0, 0.0 ) + 0.5 ) / size ).rgb
             + n2.z * texture( tProbe, ( g + vec3( face.z * uProbeDims.x, 0.0, 0.0 ) + 0.5 ) / size ).rgb;
      }\n`,
  };
}

const WB = [1.06, 1, 0.92];
const bn = (f) => (f || '').replace(/^tex\//, '');
const srgb = (hex) => new THREE.Color(hex).toArray(); // linear rgb of an sRGB hex

/** `source` is {manifest, meshes, collide, collidePart} from buildHouse with the light of bakeHouse in it; `probeRaw` its probes; `picture(name)` fetches a file of data/tex/ */
export async function loadHouse(source, probeRaw, picture, renderer, step = () => {}) {
  const { manifest } = source, builtList = manifest.parts; // the built-in pieces; triangles carry 1 + index
  step('Reading the house');

  /* ---- images ---- */
  const bitmaps = new Map(), wanted = new Map(); // file name -> ImageBitmap; -> its promise
  /** picture files (names in data/tex/) in memory, each fetched once */
  function needPictures(names) {
    return Promise.all([...new Set(names)].filter(Boolean).map((n) => {
      const key = `tex/${n}`;
      if (!wanted.has(key)) wanted.set(key, picture(n).then((bytes) => decodeImage(bytes, n)).then((bm) => { bitmaps.set(key, bm); }).catch((e) => { wanted.delete(key); throw e; }));
      return wanted.get(key);
    }));
  }
  await needPictures(manifest.materials.flatMap((m) => Object.values(m.maps || {})));
  step('Unpacking textures');
  const texCache = new Map();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  function texture(name, { srgb: s = false, repeat, channel = 0 } = {}) {
    const key = `${name}|${repeat ? repeat.join(',') : ''}|${channel}`;
    if (texCache.has(key)) return texCache.get(key);
    const bm = bitmaps.get(name);
    if (!bm) throw new Error('texture not loaded: ' + name);
    const t = new THREE.Texture(bm);
    t.flipY = false; // bitmaps are decoded already flipped
    if (s) t.colorSpace = THREE.SRGBColorSpace;
    t.channel = channel;
    if (channel === 0) { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (repeat) t.repeat.set(repeat[0], repeat[1]); t.anisotropy = maxAniso; }
    t.needsUpdate = true;
    texCache.set(key, t);
    return t;
  }
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;

  /* ---- probes ---- */
  const bytes = new Uint8Array(probeRaw), nLayers = manifest.layers.length, stride = nLayers * 18;
  const linear = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) { const v = bytes[i] / 255; linear[i] = v * v * manifest.probes.scales[Math.floor((i % stride) / 18)]; }
  const grids = new Map();
  for (const g of manifest.probes.grids) {
    const [nx, ny, nz] = g.dims;
    const data = new Uint16Array(nx * 6 * ny * nz * 4);
    const tex = new THREE.Data3DTexture(data, nx * 6, ny, nz);
    tex.type = THREE.HalfFloatType; tex.format = THREE.RGBAFormat; tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const z = Array.from({ length: 6 }, (_, i) => (i < nz ? g.z[i] : g.z[nz - 1] + i));
    grids.set(`${g.room}|${g.level}`, { ...g, tex, data, min: new THREE.Vector3(g.x[0], g.y[0], g.z[0]), max: new THREE.Vector3(g.x[1], g.y[1], g.z[nz - 1]), dimsV: new THREE.Vector3(nx, ny, nz), zs: z });
  }
  const gridFor = (room, level) => grids.get(`${room}|${level}`) || grids.get(`${room}|1`) || grids.get(`${room}|2`) || grids.get('outside|0');
  const groupOf = {};
  for (const [g, v] of Object.entries(manifest.lampGroups)) for (const r of v.rooms) groupOf[r] = g;
  const groupNames = [...Object.keys(manifest.lampGroups), 'yard'];
  const groupIndex = (g) => { const i = groupNames.indexOf(g); return i < 0 ? groupNames.length - 1 : i; };

  /** five layers x rgb at a point (feet) for a normal (house axes), from one grid */
  const tmp15 = new Float32Array(15);
  function sampleProbe(g, x, y, z, nx, ny, nz) {
    const [dx, dy, dz] = g.dims;
    x += nx * 0.8; y += ny * 0.8; z += nz * 0.8;
    const gx = Math.min(1, Math.max(0, (x - g.x[0]) / (g.x[1] - g.x[0] || 1))) * (dx - 1);
    const gy = Math.min(1, Math.max(0, (y - g.y[0]) / (g.y[1] - g.y[0] || 1))) * (dy - 1);
    let gz = 0;
    for (let i = 1; i < dz; i++) gz += Math.min(1, Math.max(0, (z - g.z[i - 1]) / (g.z[i] - g.z[i - 1])));
    const x0 = Math.min(dx - 1, Math.floor(gx)), y0 = Math.min(dy - 1, Math.floor(gy)), z0 = Math.min(dz - 1, Math.floor(gz));
    const x1 = Math.min(dx - 1, x0 + 1), y1 = Math.min(dy - 1, y0 + 1), z1 = Math.min(dz - 1, z0 + 1);
    const fx = gx - x0, fy = gy - y0, fz = gz - z0;
    const faces = [nx >= 0 ? 0 : 1, ny >= 0 ? 2 : 3, nz >= 0 ? 4 : 5], w = [nx * nx, ny * ny, nz * nz];
    tmp15.fill(0);
    for (let c = 0; c < 8; c++) {
      const wt = ((c & 1) ? fx : 1 - fx) * ((c & 2) ? fy : 1 - fy) * ((c & 4) ? fz : 1 - fz);
      if (wt < 1e-4) continue;
      const p = g.offset + ((c & 1) ? x1 : x0) + dx * (((c & 2) ? y1 : y0) + dy * ((c & 4) ? z1 : z0));
      for (let l = 0; l < nLayers; l++) for (let a = 0; a < 3; a++) {
        const from = p * stride + l * 18 + faces[a] * 3, k = wt * w[a];
        tmp15[l * 3] += linear[from] * k; tmp15[l * 3 + 1] += linear[from + 1] * k; tmp15[l * 3 + 2] += linear[from + 2] * k;
      }
    }
    return tmp15;
  }

  /* Where a built-in piece was taken away the baked light of the wall and floor behind it is black. There the probes of the room take over:
   * one row per piece in tHole: box min, box max, then five layers for a wall and five for a floor */
  const HOLES = 24, hdata = new Float32Array(12 * HOLES * 4), thole = new THREE.DataTexture(hdata, 12, HOLES, THREE.RGBAFormat, THREE.FloatType), holeU = { tHole: { value: thole }, uHoles: { value: 0 } };
  thole.minFilter = thole.magFilter = THREE.NearestFilter; thole.needsUpdate = true;
  function lightHoles(set) {
    const list = [...set].map((i) => builtList[i - 1]).filter((m) => m && m.box && !/^(outlet|vent|can|faucet|fence|gate|gutter|door|window)$/.test(m.kind)).map((m) => ({ m, b: m.box, v: (m.box[3] - m.box[0]) * (m.box[5] - m.box[2]) + (m.box[4] - m.box[1]) * (m.box[5] - m.box[2]) })).filter((q) => q.v > 0.5).sort((a, b) => b.v - a.v).slice(0, HOLES), sc = manifest.probes.scales;
    list.forEach(({ m, b }, i) => {
      const put = (col, r, g, bl) => { const a = (i * 12 + col) * 4; hdata[a] = r; hdata[a + 1] = g; hdata[a + 2] = bl; }, t = (m.rz || 0) * Math.PI / 180, f = [Math.sin(t), -Math.cos(t)], half = Math.abs(f[0]) * (b[3] - b[0]) / 2 + Math.abs(f[1]) * (b[4] - b[1]) / 2 + 0.6, c = [(b[0] + b[3]) / 2 + f[0] * half, (b[1] + b[4]) / 2 + f[1] * half];
      put(0, b[0] * FT, b[2] * FT, -b[4] * FT); put(1, b[3] * FT, b[5] * FT, -b[1] * FT);
      const g = gridFor(m.room, m.level === 2 || m.level === 'f2' ? 2 : m.level ? 1 : 0), z = Math.max(b[2] + 1, (b[2] + b[5]) / 2);
      for (const [o, n] of [[2, [f[0], f[1], 0]], [7, [0, 0, 1]]]) { const s = sampleProbe(g, c[0], c[1], n[2] ? b[2] + 0.2 : z, ...n); for (let l = 0; l < 5; l++) put(o + l, s[l * 3] / sc[l], s[l * 3 + 1] / sc[l], s[l * 3 + 2] / sc[l]); }
    });
    holeU.uHoles.value = list.length; thole.needsUpdate = true;
  }

  /* Recesses cut into walls (house/RECESS.md): one row per cut in tCut, metres: origin and depth, along and width, normal and bottom, then the points of its top edge.
   * The surfaces stay as they are, with their baked light; what lies in a cut is not drawn, throws no shadow and is not there for the checks. */
  const CUTS = 16, CUT_W = 16, cdata = new Float32Array(CUT_W * CUTS * 4), tcut = new THREE.DataTexture(cdata, CUT_W, CUTS, THREE.RGBAFormat, THREE.FloatType), cutU = { tCut: { value: tcut }, uCuts: { value: 0 } };
  tcut.minFilter = tcut.magFilter = THREE.NearestFilter; tcut.needsUpdate = true;
  const CUT_GLSL = `uniform highp sampler2D tCut; uniform int uCuts;
    bool cutAway( vec3 p, float up ) {
      for ( int i = 0; i < uCuts; i ++ ) {
        vec4 o = texelFetch( tCut, ivec2( 0, i ), 0 ), u = texelFetch( tCut, ivec2( 1, i ), 0 ), n = texelFetch( tCut, ivec2( 2, i ), 0 ); vec3 q = p - o.xyz; float d = - dot( q.xz, n.xy ), t = dot( q.xz, u.xy );
        if ( d < -0.076 || d > o.w || t < u.z || t > u.w || q.y < n.z || ( up > 0.9 && q.y < 0.02 ) ) continue; // the floor in front stays
        int k = int( n.w + 0.5 ); vec2 a = texelFetch( tCut, ivec2( 3, i ), 0 ).xy;
        for ( int j = 1; j < k; j ++ ) { vec4 c = texelFetch( tCut, ivec2( 3 + j / 2, i ), 0 ); vec2 b = ( j & 1 ) == 1 ? c.zw : c.xy; if ( b.x - a.x > 1e-5 && t >= a.x && t <= b.x ) { if ( q.y <= mix( a.y, b.y, ( t - a.x ) / ( b.x - a.x ) ) ) return true; break; } a = b; }
      }
      return false;
    }\n`;
  let cutDepth = null, shown = '', cuts = [];
  function depthMaterial() { // the sun shines into a niche
    const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, cutU); sh.vertexShader = 'varying vec3 vCutPos;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vCutPos = transformed;'); sh.fragmentShader = 'varying vec3 vCutPos;\n' + CUT_GLSL + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if ( uCuts > 0 && cutAway( vCutPos, 0.0 ) ) discard;'); };
    m.customProgramCacheKey = () => 'house-cut-depth'; return m;
  }
  const holed = (x, y, z) => cuts.length > 0 && cuts.some((g) => inRegion(g, x, y, z));

  /* ---- parts ---- */
  const defs = Object.fromEntries(manifest.materials.map((m) => [m.name, m]));
  const parts = [], bySid = new Map();
  const v = new THREE.Vector3();
  const doorsOut = manifest.openings.filter((o) => o.rooms.includes('outside') && o.kind !== 'window').map((o) => { const room = o.rooms.find((r) => r !== 'outside'), c = (manifest.rooms.find((r) => r.slug === room) || { centre: manifest.middle }).centre, [x0, y0, x1, y1] = o.rect, X = x1 - x0 > y1 - y0; return { room, box: [x0 - 0.6, y0 - 0.6, x1 + 0.6, y1 + 0.6], n: X ? [0, Math.sign((y0 + y1) / 2 - c[1]) || 1] : [Math.sign((x0 + x1) / 2 - c[0]) || 1, 0] }; });
  function vertexLight(part) { // light from the probes, stored per vertex: 5 layers, sqrt-encoded bytes
    if (part.vl || part.lm || part.kind !== 'std') return;
    const { pos, nrm, nv } = part, g = gridFor(part.room, part.floor), vl = new Uint8Array(nv * 20), sc = manifest.probes.scales;
    const ways = part.side === 'in' && part.built ? doorsOut.filter((o) => o.room === part.room) : [], yard = gridFor('outside', 0); // the outer face of a door in an outside wall is lit by the day
    for (let i = 0; i < nv; i++) {
      const X = pos[i * 3] / FT, Y = -pos[i * 3 + 2] / FT, w = ways.find((o) => X > o.box[0] && X < o.box[2] && Y > o.box[1] && Y < o.box[3] && nrm[i * 3] * o.n[0] - nrm[i * 3 + 2] * o.n[1] > 0.1);
      const s = w ? sampleProbe(yard, X + w.n[0] * 1.5, Y + w.n[1] * 1.5, pos[i * 3 + 1] / FT, nrm[i * 3], -nrm[i * 3 + 2], nrm[i * 3 + 1]) : sampleProbe(g, pos[i * 3] / FT, -pos[i * 3 + 2] / FT, pos[i * 3 + 1] / FT, nrm[i * 3], -nrm[i * 3 + 2], nrm[i * 3 + 1]);
      for (let l = 0; l < 5; l++) for (let c = 0; c < 3; c++) vl[i * 20 + l * 4 + c] = Math.min(255, Math.round(Math.sqrt(s[l * 3 + c] / sc[l]) * 255));
    }
    part.vl = vl;
  }
  function addPart(info, pos, nrm, uv, uv2, idx) {
    const def = defs[info.mat];
    const floor = info.side === 'in' ? (info.level === 'f2' || info.level === 'ceil2' || info.level === 'roof' ? 2 : 1) : 0;
    const nv = pos.length / 3;
    if (!uv) { // box projection in feet, so any textured finish can go on
      uv = new Float32Array(nv * 2);
      for (let i = 0; i < nv; i++) {
        const x = pos[i * 3] / FT, y = -pos[i * 3 + 2] / FT, z = pos[i * 3 + 1] / FT;
        const ax = Math.abs(nrm[i * 3]), ay = Math.abs(nrm[i * 3 + 2]), az = Math.abs(nrm[i * 3 + 1]);
        if (az >= ax && az >= ay) { uv[i * 2] = x; uv[i * 2 + 1] = y; } else if (ax >= ay) { uv[i * 2] = y; uv[i * 2 + 1] = z; } else { uv[i * 2] = x; uv[i * 2 + 1] = z; }
      }
    }
    const group = info.side === 'out' && !groupOf[info.room] ? 'yard' : (groupOf[info.room] || 'yard');
    const part = { id: parts.length, built: 0, patch: 0, ...info, def, floor, group, kind: def.kind, pos, nrm, uv, uv2, idx, nv, vl: null, spec: null, base: null, hidden: false, cut: false, off: !!info.patch || !!info.off, hl: 0 };
    part.base = { color: def.kind === 'emit' ? def.emit.slice() : (def.maps && def.maps.col ? (def.tint || [1, 1, 1]).slice() : def.color.slice()), rough: def.maps && def.maps.rgh ? 1 : (def.rough ?? 0.5), metal: def.metal || 0,
      maps: { col: bn(def.maps?.col), nrm: bn(def.maps?.nrm), rgh: bn(def.maps?.rgh) }, repeat: def.repeat || [1, 1] };
    part.spec = part.base;
    if (!part.off) vertexLight(part);
    parts.push(part);
    if (!bySid.has(info.sid)) bySid.set(info.sid, []);
    bySid.get(info.sid).push(part);
    return part;
  }
  for (const { sid, room, level, side, mat, built, vl, pos, nrm, idx } of source.meshes) { const p = addPart({ sid, room, level, side, lm: null, mat, built, off: true }, pos, nrm, null, null, idx); p.off = false; if (vl) p.vl = vl; }
  step('Building the house');

  /* ---- per-part data texture ---- */
  const rows = ROWS * Math.ceil(parts.length / PART_W), pdata = new Float32Array(PART_W * rows * 4), cell = (p, row) => ((Math.floor(p.id / PART_W) * ROWS + row) * PART_W + p.id % PART_W) * 4;
  const ptex = new THREE.DataTexture(pdata, PART_W, rows, THREE.RGBAFormat, THREE.FloatType);
  ptex.minFilter = ptex.magFilter = THREE.NearestFilter; ptex.needsUpdate = true;
  const DRY = [0, 0, 0, -1]; let lampRGB = {}; // group -> [r,g,b]
  function writePart(p) {
    const s = p.spec, a = cell(p, 0);
    const k = p.kind === 'emit' ? Math.min(p.def.strength, 6) * 0.25 : 1;
    pdata[a] = s.color[0] * k; pdata[a + 1] = s.color[1] * k; pdata[a + 2] = s.color[2] * k; pdata[a + 3] = s.rough;
    const b = cell(p, 1), L = lampRGB[p.group] || [0, 0, 0];
    pdata[b] = L[0]; pdata[b + 1] = L[1]; pdata[b + 2] = L[2]; pdata[b + 3] = s.metal;
    const c = cell(p, 2);
    pdata[c] = p.hidden ? 1 : 0; pdata[c + 1] = p.hl; pdata[c + 2] = groupIndex(p.group); pdata[c + 3] = p.side === 'out' ? 1 : 0;
    const e = cell(p, 3); pdata[e] = s.pat || 0; // wall pattern, drawn in the shader over whatever colour the wall has
    pdata[e + 1] = p.mark || 0; pdata[e + 2] = p.round ? KIND.thing(p.id) : KIND.house(p.id); pdata[e + 3] = p.off ? 1 : 0; // the drawing: how the material is marked, what kind of pixel it is, whether its lines are drawn
    pdata.set(p.pool || DRY, cell(p, 4)); pdata.set(p.under || DRY, cell(p, 5)); // the pool of colour (centre, radius) and the flat colour under it
    ptex.needsUpdate = true;
  }

  /* ---- batches ---- */
  const openLight = { value: new THREE.Vector3() }; // daylight let in when the roof is lifted off (cutaways)
  const group = new THREE.Group(); group.name = 'house';
  const batches = new Map(), dirty = new Set(); let reflK = 1;
  const envTex = gradientEnvironment(renderer);
  const light = { // shared uniforms
    tParts: { value: ptex }, uWin: { value: 0 }, uOff: { value: 0 }, uHL: highlightColor, uOpen: openLight,
    uVSky: { value: new THREE.Vector3() }, uVSkyIn: { value: new THREE.Vector3() }, uVLamp: { value: 0 }, uVIn: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, uVOut: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
    ...lightGroups,
  };
  const pageUniforms = new Map();
  function pageSet(page) {
    if (pageUniforms.has(page)) return pageUniforms.get(page);
    const layers = manifest.pages[page];
    const tex = (l) => (layers[l] ? texture(`lm/${layers[l].file.replace(/^lm\//, '')}`, { channel: 1 }) : black);
    const u = { tSky: { value: tex('sky') }, tLamps: { value: tex('lamps') }, tAM: { value: tex('bounceAM') }, tNoon: { value: tex('bounceNoon') }, tPM: { value: tex('bouncePM') },
      uSky: { value: new THREE.Vector3() }, uLampK: { value: 0 }, uAM: { value: new THREE.Vector3() }, uNoon: { value: new THREE.Vector3() }, uPM: { value: new THREE.Vector3() } };
    pageUniforms.set(page, u);
    return u;
  }
  const batchKey = (p) => (p.kind !== 'std' ? p.kind : ['std', p.lm || 'v', p.spec.maps.col, p.spec.maps.nrm, p.spec.maps.rgh, p.spec.repeat.join(',')].join('|'));

  function makeMaterial(p) {
    let m;
    if (p.kind === 'glass') {
      m = new THREE.MeshStandardMaterial({ color: 0x223033, roughness: 0.02, transparent: true, opacity: 0.1, depthWrite: false, envMap: envTex }); seeThrough(m);
    } else if (p.kind === 'emit') {
      m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff });
    } else {
      const s = p.spec;
      m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, envMap: envTex, envMapIntensity: 0.3 });
      if (s.maps.col) m.map = texture('tex/' + s.maps.col, { srgb: true, repeat: s.repeat });
      if (s.maps.rgh) m.roughnessMap = texture('tex/' + s.maps.rgh, { repeat: s.repeat });
      if (s.maps.nrm) m.normalMap = texture('tex/' + s.maps.nrm, { repeat: s.repeat });
      if (p.lm) m.lightMap = pageSet(p.lm).tSky.value;
    }
    m.side = THREE.DoubleSide; m.shadowSide = THREE.DoubleSide;
    const variant = p.kind !== 'std' ? p.kind : p.lm ? 'lm' : 'v';
    const pu = p.lm && p.kind === 'std' ? pageSet(p.lm) : null;
    const START = `ivec2 inkC = ivec2( vPart % ${PART_W}, vPart / ${PART_W} * ${ROWS} ); inkR = inkReal( vWPos, texelFetch( tParts, inkC + ivec2( 0, 4 ), 0 ) );`, PUT = (marks) => `gl_FragColor.a = ${marks}; inkData = vec4( inkOct( normalize( vWNrm ) ), texelFetch( tParts, inkC + ivec2( 0, 3 ), 0 ).z / 255.0, inkR );\n#include <premultiplied_alpha_fragment>`;
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, light, pu || {}, holeU, cutU, inkU);
      shader.vertexShader = `attribute float aPart; uniform sampler2D tParts;
        varying vec4 vTint; varying vec4 vLampM; varying vec4 vFlags; varying float vPat; varying vec3 vWPos; varying vec3 vWNrm; flat varying int vPart;
        #ifdef HOUSE_V
          attribute vec4 aL0; attribute vec4 aL1; attribute vec4 aL2; attribute vec4 aL3; attribute vec4 aL4;
          uniform vec3 uVSky; uniform vec3 uVSkyIn; uniform float uVLamp; uniform vec3 uVIn[3]; uniform vec3 uVOut[3];
          varying vec3 vIrr;
        #endif\n` + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        { int pi = int( aPart + 0.5 ); ivec2 pc = ivec2( pi % ${PART_W}, pi / ${PART_W} * ${ROWS} );
          vTint = texelFetch( tParts, pc, 0 ); vLampM = texelFetch( tParts, pc + ivec2( 0, 1 ), 0 ); vFlags = texelFetch( tParts, pc + ivec2( 0, 2 ), 0 );
          vPat = texelFetch( tParts, pc + ivec2( 0, 3 ), 0 ).x; vWPos = transformed; vWNrm = objectNormal; vPart = pi;
          if ( vFlags.x > 0.5 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          #ifdef HOUSE_V
            vIrr = aL0.rgb * aL0.rgb * ( vFlags.w > 0.5 ? uVSky : uVSkyIn ) + aL1.rgb * aL1.rgb * uVLamp * vLampM.rgb;
            if ( vFlags.w > 0.5 ) vIrr += aL2.rgb * aL2.rgb * uVOut[0] + aL3.rgb * aL3.rgb * uVOut[1] + aL4.rgb * aL4.rgb * uVOut[2];
            else vIrr += aL2.rgb * aL2.rgb * uVIn[0] + aL3.rgb * aL3.rgb * uVIn[1] + aL4.rgb * aL4.rgb * uVIn[2];
          #endif
        }`);
      let f = shader.fragmentShader;
      f = `varying vec4 vTint; varying vec4 vLampM; varying vec4 vFlags; varying float vPat; varying vec3 vWPos; varying vec3 vWNrm; flat varying int vPart; uniform highp sampler2D tParts; float inkR = 0.0, inkM = 0.0; ${INK_GLSL} uniform vec3 uHL; uniform vec3 uOpen; uniform vec2 uTrue;
 float hsh( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
 float nse( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( hsh( i ), hsh( i + vec2( 1, 0 ) ), f.x ), mix( hsh( i + vec2( 0, 1 ) ), hsh( i + vec2( 1, 1 ) ), f.x ), f.y ); }
 float edge( float x, float w ) { float a = fwidth( x ) * 1.2; float d = abs( fract( x - 0.5 ) - 0.5 ); return 1.0 - smoothstep( w, w + a + 1e-4, d ); }
 /* wall patterns from the world position (metres): 1 limewash, 2 wood slats, 3 shiplap, 4 panel moulding, 5 wide stripe, 6 two-tone lower half */
 vec3 housePattern( vec3 pc, int pt, vec3 wp, vec3 n ) {
   if ( abs( n.y ) > 0.7 ) return pc;
   float hh = abs( n.x ) > abs( n.z ) ? wp.z : wp.x, vy = wp.y > ${(manifest.f2z * FT - 0.05).toFixed(3)} ? wp.y - ${(manifest.f2z * FT).toFixed(3)} : wp.y;
   if ( pt == 1 ) { float q = nse( vec2( hh, vy ) * 2.3 ) * 0.5 + nse( vec2( hh, vy ) * 6.1 + 7.0 ) * 0.3 + nse( vec2( hh, vy * 0.6 ) * 17.0 ) * 0.2; pc *= 0.8 + 0.4 * q; }
   else if ( pt == 2 ) { float g = edge( hh / 0.055, 0.1 ); float gr = nse( vec2( hh * 90.0, vy * 3.0 ) + floor( hh / 0.055 ) * 17.0 ) * 0.22 + 0.89; pc = mix( mix( pc, vec3( 0.43, 0.26, 0.13 ), 0.72 ) * gr, pc * 0.07, g ); }
   else if ( pt == 3 ) pc *= mix( 1.0, 0.55, edge( vy / 0.18, 0.018 ) );
   else if ( pt == 4 ) { float a = abs( fract( hh / 0.95 ) - 0.5 ) * 0.95, b = vy < 0.98 ? abs( vy - 0.52 ) - 0.32 : abs( vy - 1.72 ) - 0.6; float d = max( a - 0.36, b ); pc *= 1.0 - 0.3 * ( 1.0 - smoothstep( 0.006, 0.014, abs( d ) ) ) + 0.12 * ( 1.0 - smoothstep( 0.004, 0.012, abs( d - 0.016 ) ) ); }
   else if ( pt == 5 ) { float w = fwidth( hh ) * 2.0; pc *= mix( 1.0, 0.82, smoothstep( 0.5 - w, 0.5 + w, abs( fract( hh / 0.5 ) - 0.5 ) * 2.0 ) ); }
   else if ( pt == 6 ) pc = vy < 1.12 ? pc : vy < 1.15 ? pc * 0.7 : vec3( 0.86, 0.855, 0.83 );
   return pc;
 }
 float houseOpen( vec3 n ) { return 0.26 + 0.26 * n.y + 0.6 * max( dot( n, vec3( 0.46, 0.55, 0.70 ) ), 0.0 ); }

        #define HOUSE_GROUP vFlags.z
        ${MASK_PARS}
        #ifdef HOUSE_V
          varying vec3 vIrr;
        #endif
        #ifdef HOUSE_LM
          uniform sampler2D tSky, tLamps, tAM, tNoon, tPM; uniform vec3 uSky, uAM, uNoon, uPM; uniform float uLampK;
          #define lmv( t ) pow( texture2D( t, vLightMapUv ).rgb, vec3( 3.0 ) )
          uniform vec3 uVSky, uVSkyIn; uniform float uVLamp; uniform vec3 uVIn[3]; uniform vec3 uVOut[3]; uniform sampler2D tHole; uniform int uHoles;
          vec3 holeLight( vec3 baked ) {
            float best = 0.0; int row = 0;
            for ( int i = 0; i < uHoles; i ++ ) { vec3 a = texelFetch( tHole, ivec2( 0, i ), 0 ).xyz, b = texelFetch( tHole, ivec2( 1, i ), 0 ).xyz, d = abs( vWPos - ( a + b ) * 0.5 ) - ( b - a ) * 0.5; float w = 1.0 - smoothstep( 0.03, 0.3, length( max( d, 0.0 ) ) ); if ( w > best ) { best = w; row = i; } }
            if ( best <= 0.0 ) return baked; int c = abs( vWNrm.y ) > 0.7 ? 7 : 2;
            #define hol( k ) texelFetch( tHole, ivec2( c + k, row ), 0 ).rgb
            vec3 q = hol( 0 ) * ( vFlags.w > 0.5 ? uVSky : uVSkyIn ) + hol( 1 ) * uVLamp * vLampM.rgb;
            for ( int k = 0; k < 3; k ++ ) q += hol( 2 + k ) * ( vFlags.w > 0.5 ? uVOut[ k ] : uVIn[ k ] );
            return mix( baked, max( baked, q ), best );
          }
        #endif\n` + f;
      if (variant !== 'glass') f = CUT_GLSL + f.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if ( uCuts > 0 && cutAway( vWPos, vWNrm.y ) ) discard;');
      if (variant === 'emit') f = 'uniform float uOff;\n' + f.replace('#include <emissivemap_fragment>', `${START} float lit = dot( vLampM.rgb, vec3( 0.3333 ) ); inkR = max( inkR, smoothstep( 0.0, 0.2, lit ) ); totalEmissiveRadiance = mix( vec3( 0.55 / max( toneMappingExposure, 0.05 ) ), vTint.rgb * ( lit + uOff ), inkR );`).replace('#include <premultiplied_alpha_fragment>', PUT('0.0')); // a lamp that is off is still a pale disc
      else if (variant === 'glass') { // lit rooms glow through the panes when seen from outside after dark
        f = 'uniform float uWin;\n' + f.replace('#include <emissivemap_fragment>', 'float win = uWin * dot( vLampM.rgb, vec3( 0.3333 ) ); totalEmissiveRadiance = vLampM.rgb * vec3( 0.2, 0.125, 0.052 ) * uWin; diffuseColor.a = mix( diffuseColor.a, 0.72, clamp( win, 0.0, 1.0 ) );');
      } else {
        f = f.replace('#include <color_fragment>', `#include <color_fragment>\n diffuseColor.rgb *= vTint.rgb; if ( vPat > 0.5 ) diffuseColor.rgb = housePattern( diffuseColor.rgb, int( vPat + 0.5 ), vWPos, vWNrm );
          ${START} if ( inkR < 1.0 ) { vec4 under = texelFetch( tParts, inkC + ivec2( 0, 5 ), 0 ); if ( under.w > 0.5 ) { diffuseColor.rgb = mix( under.rgb, diffuseColor.rgb, inkR ); inkM = 1.0; } else diffuseColor.rgb = mix( vec3( vFlags.w > 0.5 ? 0.3 : 0.62 ), diffuseColor.rgb, inkR ); }`)
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize( mix( nonPerturbedNormal, normal, inkR ) );')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( 1.0, roughnessFactor * vTint.a, inkR );')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = vLampM.a * inkR;')
          .replace('#include <lights_fragment_begin>', MASKED_LIGHTS())
          .replace('#include <lights_fragment_maps>', `${MAP_CHUNK()}
          #ifdef HOUSE_LM
            vec3 baked = lmv( tSky ) * uSky + lmv( tLamps ) * uLampK * vLampM.rgb + lmv( tAM ) * uAM + lmv( tNoon ) * uNoon + lmv( tPM ) * uPM;
            irradiance += PI * ( uHoles > 0 ? holeLight( baked ) : baked );
          #else
            irradiance += PI * vIrr;
          #endif
          if ( vFlags.w < 0.5 ) irradiance += PI * uOpen * houseOpen( inverseTransformDirection( geometryNormal, viewMatrix ) );`)
          .replace('#include <premultiplied_alpha_fragment>', 'if ( inkM > 0.5 ) inkR = 1.0; float inkA = 0.0; if ( inkR < 1.0 ) { vec3 wn = normalize( vWNrm ); inkA = max( inkHatch( inkPlane( vWPos, wn ), dot( gl_FragColor.rgb, INK_LUM ) ), inkMark( int( texelFetch( tParts, inkC + ivec2( 0, 3 ), 0 ).y + 0.5 ), vWPos, wn ) ); }\n' + PUT('inkA'))
          .replace('#include <tonemapping_fragment>', `{ /* indoors a chosen finish has to match its sample: the light of the room is evened out and its tint taken back, the shading stays */
            float k = uTrue.x * inkR * ( 1.0 - vFlags.w ); if ( k > 0.0 ) { vec3 e = gl_FragColor.rgb / max( diffuseColor.rgb, vec3( 0.012 ) ); float l = max( dot( e, INK_LUM ), 1e-5 ), a = dot( diffuseColor.rgb, INK_LUM ), t = uTrue.y * ( 1.0 + 4.0 * a * a * a ) / max( toneMappingExposure, 1e-3 ); // the film curve holds whites back
              gl_FragColor.rgb *= mix( vec3( 1.0 ), vec3( l ) / max( e, vec3( 1e-5 ) ), k ) * pow( t / l, k ); } }\n#include <tonemapping_fragment>`)
          .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.rgb = mix( gl_FragColor.rgb, uHL, vFlags.y * 0.32 );');
      }
      shader.fragmentShader = f;
    };
    if (variant === 'lm') m.defines = { ...(m.defines || {}), HOUSE_LM: 1 };
    if (variant === 'v') m.defines = { ...(m.defines || {}), HOUSE_V: 1 };
    m.customProgramCacheKey = () => 'house-' + variant;
    return m;
  }

  function buildBatch(key) {
    const old = batches.get(key);
    const list = parts.filter((p) => p.batch === key && !p.off); // a piece that was moved, swapped or taken out, and the patch behind one that was not, are not in the drawing at all
    if (old) { group.remove(old.mesh); old.mesh.geometry.dispose(); }
    if (!list.length) { if (old) { old.mesh.material.dispose(); batches.delete(key); } return; }
    let nv = 0, ni = 0;
    for (const p of list) vertexLight(p);
    for (const p of list) { nv += p.nv; ni += p.idx.length; }
    const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), uv = new Float32Array(nv * 2), part = new Uint16Array(nv), idx = new Uint32Array(ni);
    const p0 = list[0], hasLm = p0.kind === 'std' && !!p0.lm, hasV = p0.kind === 'std' && !p0.lm;
    const uv2 = hasLm ? new Float32Array(nv * 2) : null, vl = hasV ? new Uint8Array(nv * 20) : null;
    let a = 0, b = 0;
    for (const p of list) {
      pos.set(p.pos, a * 3); uv.set(p.uv, a * 2); part.fill(p.id, a, a + p.nv);
      for (let i = 0; i < p.nv; i++) for (let c = 0; c < 3; c++) nrm[(a + i) * 4 + c] = Math.round(p.nrm[i * 3 + c] * 127);
      if (uv2) uv2.set(p.uv2, a * 2);
      if (vl) vl.set(p.vl, a * 20);
      for (let i = 0; i < p.idx.length; i++) idx[b + i] = p.idx[i] + a;
      a += p.nv; b += p.idx.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    if (uv2) g.setAttribute('uv1', new THREE.BufferAttribute(uv2, 2));
    if (vl) { const ib = new THREE.InterleavedBuffer(vl, 20); for (let l = 0; l < 5; l++) g.setAttribute('aL' + l, new THREE.InterleavedBufferAttribute(ib, 4, l * 4, true)); }
    g.setIndex(new THREE.BufferAttribute(nv > 65535 ? idx : Uint16Array.from(idx), 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, old ? old.mesh.material : makeMaterial(p0));
    mesh.name = key;
    if (p0.kind === 'glass') mesh.renderOrder = 2; else { mesh.castShadow = p0.kind !== 'emit'; mesh.receiveShadow = true; }
    if (cutDepth && mesh.castShadow) mesh.customDepthMaterial = cutDepth;
    mesh.frustumCulled = false; // parts are spread over the lot; hidden ones are moved by the shader
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    batches.set(key, { mesh, page: p0.lm, kind: p0.kind });
    if (!old) house.setReflections(reflK);
  }
  for (const p of parts) { p.batch = batchKey(p); if (!p.off) dirty.add(p.batch); writePart(p); }

  /* ---- picking ---- */
  let pickBvh = null, triPart = null;
  function buildPick() {
    let nv = 0, ni = 0;
    for (const p of parts) { nv += p.nv; ni += p.idx.length; }
    const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni); triPart = new Uint16Array(ni / 3);
    let a = 0, b = 0;
    for (const p of parts) { pos.set(p.pos, a * 3); for (let i = 0; i < p.idx.length; i++) idx[b + i] = p.idx[i] + a; triPart.fill(p.id, b / 3, (b + p.idx.length) / 3); a += p.nv; b += p.idx.length; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    pickBvh = new MeshBVH(g, { indirect: true });
  }
  buildPick();
  const collide = source.collide, tri9 = collide.length / 9, ownCol = source.collidePart; // which piece each collision triangle belongs to
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(collide, 3));
  const collideBvh = new MeshBVH(cg), colPart = ownCol && Uint16Array.from({ length: tri9 }, (_, i) => ownCol[Math.floor(cg.index.getX(i * 3) / 3)]); // the tree sorts its triangles

  /* ---------- built-in pieces that are not where they were built ---------- */
  const gone = new Uint8Array(builtList.length + 1); let nGone = 0; // what the checks go by; a plan on a copy of the design may differ from what is drawn
  const nums = new Map(builtList.map((m, i) => [m.id, i + 1])), beside = new Map();
  /** the pieces that stand against one: with one of them gone its own back can be seen */
  const nextTo = (k) => { if (!beside.has(k)) { const a = builtList[k - 1].box, out = []; if (a) builtList.forEach((m, i) => { const b = m.box; if (i !== k - 1 && b && a[0] < b[3] + 0.2 && b[0] < a[3] + 0.2 && a[1] < b[4] + 0.2 && b[1] < a[4] + 0.2 && a[2] < b[5] + 0.2 && b[2] < a[5] + 0.2) out.push(i + 1); }); beside.set(k, out); } return beside.get(k); };
  /** the plate over a sink cut-out goes with its counter, and stays off when the new sink needs the hole */
  const noPlate = (p, isGone, holes) => (p.needs && isGone(p.needs)) || (p.over && builtList[p.patch - 1].kind === 'sink' && (holes.has(p.patch) || isGone(nums.get(builtList[p.patch - 1].on))));
  const NONE = new Set(), missing = (p) => (p.built ? gone[p.built] === 1 : p.patch ? gone[p.patch] === 0 || noPlate(p, (k) => gone[k] === 1, NONE) : false), noCol = (t) => gone[colPart[t]] === 1, near = new THREE.Vector3();
  step('Lighting');

  function setOpen() {
    if (!house.lightNow || house.cutaway === 'none') { openLight.value.set(0, 0, 0); return; }
    const sky = house.lightNow.state.sky, b = house.lightNow.state.bounceOut || [], sum = [0, 1, 2].map((i) => sky[i] * 0.5 + (b[1] ? b[0][i] + b[1][i] + b[2][i] : 0) * 0.25);
    openLight.value.set(sum[0], sum[1], sum[2]);
  }
  const house = {
    PART_W, ROWS, partTexture: ptex, writePart, manifest, group, parts, bySid, grids, gridFor, groupOf, groupNames, groupIndex, collideBvh, bitmaps, texture, envTex, defs,
    needPictures,
    /** the whole building as one searchable mesh, for 3D collision checks */
    solid: { bvh: pickBvh, partOf: (tri) => parts[triPart[tri]], missing,
      first(ray) { const no = (h) => missing(parts[triPart[h.faceIndex]]) || holed(h.point.x, h.point.y, h.point.z), h = pickBvh.raycastFirst(ray, THREE.DoubleSide); return h && no(h) ? pickBvh.raycast(ray, THREE.DoubleSide).filter((k) => !no(k)).sort((a, b) => a.distance - b.distance)[0] || null : h; },
      /** everything along a ray as it was built, holes or not: [{part, distance}] */
      all(ray) { return pickBvh.raycast(ray, THREE.DoubleSide).map((h) => ({ part: parts[triPart[h.faceIndex]], distance: h.distance })).filter((h) => !missing(h.part)).sort((a, b) => a.distance - b.distance); },
      /** is a box (three's axes, already in the world) wholly inside a hole, or in front of one? then the wall there is not in its way */
      inHole(pts) { return cuts.some((g) => pts.every((p) => inRegion(g, p.x, p.y, p.z, 0.02, 1.5))); } },
    builtList, goneSet: new Set(),
    /** which built-in pieces (1 + index) count as gone from here on. Only the checks follow; `show` is what the eye sees */
    follow(set) { if (!nGone && !set.size) return; house.goneSet = set; gone.fill(0); nGone = set.size; for (const i of set) gone[i] = 1; },
    /** the holes in the walls, for the checks and for the eye: lists of regions from recess.js */
    followCuts(list) { cuts = list; },
    showCuts(list) {
      const key = JSON.stringify(list); if (key === shown) return false; shown = key;
      list.slice(0, CUTS).forEach((g, i) => { cdata.set([...g.o, g.d, ...g.u, ...g.w, ...g.n, g.y0, g.top.length], i * CUT_W * 4); g.top.forEach((p, j) => cdata.set(p, i * CUT_W * 4 + 12 + j * 2)); });
      cutU.uCuts.value = Math.min(CUTS, list.length); tcut.needsUpdate = true;
      if (list.length && !cutDepth) { cutDepth = depthMaterial(); for (const b of batches.values()) if (b.mesh.castShadow) b.mesh.customDepthMaterial = cutDepth; }
      return true;
    },
    show(set, holes = NONE) {
      let any = false; lightHoles(set);
      for (const p of parts) { const k = p.built || p.patch; if (!k) continue; const off = p.built ? set.has(k) || !!p.skin && !(set.size && nextTo(k).some((n) => set.has(n))) : !set.has(k) || noPlate(p, (n) => set.has(n), holes); if (off !== p.off) { p.off = off; writePart(p); dirty.add(p.batch); any = true; } }
      return any;
    },
    collide: {
      first(ray) { const h = collideBvh.raycastFirst(ray, THREE.DoubleSide); return h && nGone && colPart && noCol(h.faceIndex) ? collideBvh.raycast(ray, THREE.DoubleSide).filter((k) => !noCol(k.faceIndex)).sort((a, b) => a.distance - b.distance)[0] || null : h; },
      closest(point, out, max) {
        const h = collideBvh.closestPointToPoint(point, out, 0, max); if (!h || !nGone || !colPart || !noCol(h.faceIndex)) return h;
        let best = null; out.distance = max;
        collideBvh.shapecast({ boundsTraverseOrder: (b) => b.distanceToPoint(point), intersectsBounds: (b, leaf, d) => d < out.distance, intersectsTriangle: (t, i) => { if (noCol(i)) return false; t.closestPointToPoint(point, near); const d = near.distanceTo(point); if (d < out.distance) { best = out; out.distance = d; (out.point ||= new THREE.Vector3()).copy(near); } return false; } });
        return best;
      },
    },
    /** all hits along a ray, nearest first: {part, point, normal (three space), distance}. Hidden (cutaway) parts are skipped. */
    pick(ray, { all = false, filter } = {}) {
      const hits = pickBvh.raycast(ray, THREE.DoubleSide).sort((a, b) => a.distance - b.distance);
      const out = [];
      for (const h of hits) {
        const part = parts[triPart[h.faceIndex]];
        if (part.cut || missing(part) || part.kind === 'glass' && !all || holed(h.point.x, h.point.y, h.point.z)) continue;
        const n = h.face.normal.clone(); if (n.dot(ray.direction) > 0) n.negate();
        const hit = { part, point: h.point, normal: n, distance: h.distance };
        if (filter && !filter(hit)) continue;
        if (!all) return hit;
        out.push(hit);
      }
      return all ? out : null;
    },
    setSpec(part, spec) {
      part.spec = spec || part.base;
      const key = batchKey(part);
      if (key !== part.batch) { dirty.add(part.batch); dirty.add(key); part.batch = key; }
      writePart(part);
    },
    setHighlight(list, value) { for (const p of list) { p.hl = value; writePart(p); } },
    /** 'none' | 'ground' (hide everything above the ground floor) | 'upper' (hide roof and upstairs ceilings) */
    setCutaway(mode) {
      const hide = mode === 'ground' ? ['ceil1', 'f2', 'ceil2', 'roof'] : mode === 'upper' ? ['ceil2', 'roof'] : [];
      for (const p of parts) { const h = hide.includes(p.level); if (h !== p.cut) { p.cut = p.hidden = h; writePart(p); } }
      house.cutaway = mode; setOpen();
    },
    cutaway: 'none',
    /** rebuild batches whose parts changed; call before rendering */
    flush() { if (!dirty.size) return false; for (const k of dirty) buildBatch(k); dirty.clear(); return true; },
    get drawCalls() { return batches.size; },
    /** state from lit.js lightState; lamps {group: [r,g,b]} already multiplied by level and warmth */
    setLight(state, lamps) {
      lampRGB = lamps; house.lightNow = { state, lamps }; light.uOff.value = (state.sky[0] + state.sky[1] + state.sky[2]) / 3 * 0.006; setOpen();
      const kL = manifest.lighting.k.lamps, sc = manifest.probes.scales;
      const skyIn = state.sky.map((v, i) => v * WB[i]); // eyes and cameras balance the blue of sky-lit rooms
      for (const p of parts) { const b = cell(p, 1), L = lamps[p.group] || [0, 0, 0]; pdata[b] = L[0]; pdata[b + 1] = L[1]; pdata[b + 2] = L[2]; }
      ptex.needsUpdate = true;
      for (const [page, u] of pageUniforms) {
        const layers = manifest.pages[page];
        const put = (name, layer, rgb) => u[name].value.fromArray(rgb).multiplyScalar(layers[layer] ? layers[layer].scale : 0);
        put('uSky', 'sky', /^int/.test(page) ? skyIn : state.sky);
        u.uLampK.value = layers.lamps ? layers.lamps.scale * kL : 0;
        const bounce = /^(ext|ground)/.test(page) ? state.bounceOut : state.bounce;
        ['AM', 'Noon', 'PM'].forEach((n, i) => put(`u${n}`, `bounce${n}`, bounce[i]));
      }
      light.uVSky.value.fromArray(state.sky).multiplyScalar(sc[0]); light.uVSkyIn.value.fromArray(skyIn).multiplyScalar(sc[0]);
      light.uVLamp.value = sc[1] * kL;
      for (let i = 0; i < 3; i++) { light.uVIn.value[i].fromArray(state.bounce[i]).multiplyScalar(sc[2 + i]); light.uVOut.value[i].fromArray(state.bounceOut[i]).multiplyScalar(sc[2 + i]); }
      // probe grids for the movable items
      for (const g of grids.values()) {
        const [nx, ny, nz] = g.dims;
        const L = (lamps[groupOf[g.room] || 'yard'] || [0, 0, 0]).map((c) => c * kL);
        const mult = [g.room === 'outside' ? state.sky : skyIn, L, ...(g.room === 'outside' ? state.bounceOut : state.bounce)];
        for (let p = 0; p < nx * ny * nz; p++) {
          const i = p % nx, j = Math.floor(p / nx) % ny, kk = Math.floor(p / (nx * ny));
          for (let f = 0; f < 6; f++) {
            const at = ((kk * ny + j) * nx * 6 + f * nx + i) * 4, from = (g.offset + p) * stride + f * 3;
            for (let c = 0; c < 3; c++) {
              let s = 0;
              for (let l = 0; l < nLayers; l++) s += linear[from + l * 18 + c] * mult[l][c];
              g.data[at + c] = THREE.DataUtils.toHalfFloat(s);
            }
            g.data[at + 3] = 15360;
          }
        }
        g.tex.needsUpdate = true;
      }
    },
    setWindowGlow(v) { light.uWin.value = v; },
    /** reflections follow the exposure, so they neither glow at night nor wash out a dim room */
    setReflections(k) { reflK = k; for (const b of batches.values()) if (b.kind === 'glass') b.mesh.material.envMapIntensity = 0.7 * k; else if (b.kind === 'std') b.mesh.material.envMapIntensity = 0.4 * k; },
    /** mean irradiance (baked layers with the current sun and lamps) around a point in feet: drives the exposure */
    openLight,
    ambientAt([x, y, z]) {
      const r = house.roomAt([x, y, z]), g = gridFor(r.room, r.level);
      if (!house.lightNow) return 1;
      const { state, lamps } = house.lightNow, kL = manifest.lighting.k.lamps;
      const L = (lamps[groupOf[g.room] || 'yard'] || [0, 0, 0]).map((c) => c * kL);
      const mult = [state.sky, L, ...(g.room === 'outside' ? state.bounceOut : state.bounce)];
      let sum = 0;
      for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const s = sampleProbe(g, x - n[0] * 0.8, y - n[1] * 0.8, z - n[2] * 0.8, n[0], n[1], n[2]);
        for (let l = 0; l < 5; l++) sum += (s[l * 3] * mult[l][0] + s[l * 3 + 1] * mult[l][1] + s[l * 3 + 2] * mult[l][2]) / 3;
      }
      return sum / 6;
    },
    /** room slug and level containing a point given in model feet */
    roomAt([x, y, z]) {
      const level = z >= manifest.f2z - 0.3 ? 2 : 1;
      if (z < manifest.f2z + 9.5) for (const r of manifest.rooms) {
        if (r.level !== level) continue;
        if (inPoly(x, y, r.poly)) return { room: r.slug, level, def: r };
      }
      return { room: 'outside', level: 0, def: null };
    },
  };
  house.flush();
  return house;
}
export function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/* A small neutral environment so metals, glass and polished floors have something to reflect. */
function gradientEnvironment(renderer) {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 d; void main(){ float h = d.y; vec3 c = h < 0.0 ? mix(vec3(.25,.22,.19), vec3(.6), h + 1.0) : mix(vec3(.75,.8,.85), vec3(.25,.35,.6), h); gl_FragColor = vec4(c, 1.0); }',
  })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene).texture;
  pmrem.dispose();
  return tex;
}
