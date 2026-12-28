/* Movable things: catalogue, lazy geometry packs, placed objects, picking, snapping, lamps, contact shadows. */
import * as THREE from 'three';
import { FT, toThree } from './lit.js';
import { getPack } from './net.js';
import { MASKED_LIGHTS, MASK_PARS, probeChunks, inPoly, highlightColor, lightGroups } from './house.js';
import { INK_GLSL, inkU, KIND, markUp, seeThrough } from './ink.js';
import * as kit from 'house-kit';
import { carrierTop, topOf } from './tops.js';

/* looks of the materials a spec piece may name: roughness, metalness */
const SPEC_MATS = { matte: [0.85, 0], wood: [0.5, 0], fabric: [1, 0], metal: [0.32, 1], gloss: [0.12, 0], leather: [0.42, 0], plastic: [0.45, 0], leaf: [0.6, 0], glass: [0.03, 0], glow: [0.5, 0], stone: [0.75, 0], mirror: [0.03, 1], woven: [1, 0] };
const HEX = /^#[0-9a-f]{6}$/i;

const RAD = Math.PI / 180;
const MAP_CHUNK = () => THREE.ShaderChunk.lights_fragment_maps
  .replace('irradiance += lightMapIrradiance;', '').replace('vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );', '')
  .replace('vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;', '').replace('irradiance += getIBLIrradiance( geometryNormal );', '');
const LEAF = /leaf|petal|needle|frond|blade/, PEN = /^(lf|fl|gr)_|feather|fern|succulent|spine/, leafy = (n) => (LEAF.test(n) ? 1 : PEN.test(n) ? 0.001 : 0); // the second kind only counts as leaves for the pen
const lin = (hex) => new THREE.Color(hex);
export const fmtFeet = (ft) => { let inches = Math.round(Math.abs(ft) * 12); const f = Math.floor(inches / 12); inches -= f * 12; return f ? `${f}' ${inches}"` : `${inches}"`; };

/** a lamp's glowing part: paper white in the drawing, itself when lit */
function patchGlow(material, uniforms) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, inkU);
    sh.vertexShader = 'varying vec3 vInkP;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vInkP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    sh.fragmentShader = `varying vec3 vInkP; uniform vec4 uPool; uniform float uKind; ${INK_GLSL}\n` + sh.fragmentShader
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n float inkR = max( inkReal( vInkP, uPool ), smoothstep( 0.02, 0.2, max( totalEmissiveRadiance.r, totalEmissiveRadiance.g ) ) ); totalEmissiveRadiance = mix( vec3( 0.55 / max( toneMappingExposure, 0.05 ) ), totalEmissiveRadiance, inkR );')
      .replace('#include <premultiplied_alpha_fragment>', 'gl_FragColor.a = 0.0; inkData = vec4( 0.5, 0.5, uKind / 255.0, inkR );\n#include <premultiplied_alpha_fragment>');
  };
  material.customProgramCacheKey = () => 'item-glow';
}
function patchItem(material, uniforms, palette) {
  const pc = probeChunks();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lightGroups, uniforms, inkU);
    shader.vertexShader = `attribute float aAO; varying float vAO;
      #ifdef ITEM_PAL
        attribute float aPal; varying float vPal;
      #endif\n` + pc.vertexPars + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vAO = aAO;
      #ifdef ITEM_PAL
        vPal = aPal;
      #endif
      ${pc.vertexMain}`);
    shader.fragmentShader = `varying float vAO; uniform vec4 uPool; uniform float uKind; uniform vec3 uInkO, uInkC, uInkS; float inkR = 0.0; ${INK_GLSL} uniform float uGroup; uniform vec3 uOpen;
 float houseOpen( vec3 n ) { return 0.26 + 0.26 * n.y + 0.6 * max( dot( n, vec3( 0.46, 0.55, 0.70 ) ), 0.0 ); }
 uniform float uInside; uniform float uSel; uniform vec3 uHL; uniform float uLeaf;
      #define HOUSE_GROUP uGroup
      ${MASK_PARS}
      #ifdef ITEM_PAL
        varying float vPal; uniform vec3 uPal[16]; uniform vec3 uPalP[16];
      #endif
      vec3 houseBack = vec3( 0.0 ); float houseLeaf = 0.0;\n` + pc.fragmentPars + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        #ifdef ITEM_PAL
          int pi = int( vPal + 0.5 ); vec3 palP = uPalP[ pi ]; diffuseColor.rgb *= uPal[ pi ]; houseLeaf = palP.z;
        #else
          houseLeaf = uLeaf;
        #endif
        inkR = inkReal( vHousePos, uPool ); diffuseColor.rgb = mix( vec3( mix( 0.3, 0.62, uInside ) ), diffuseColor.rgb, inkR );`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize( mix( nonPerturbedNormal, normal, inkR ) );')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #ifdef ITEM_PAL
          roughnessFactor = palP.x;
        #endif`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        #ifdef ITEM_PAL
          metalnessFactor = palP.y;
        #endif
        metalnessFactor *= inkR; roughnessFactor = mix( 1.0, roughnessFactor, inkR );`)
      .replace('#include <lights_fragment_begin>', MASKED_LIGHTS().replace(/RE_Direct\( directLight,/g, 'houseBack += directLight.color * saturate( dot( - geometryNormal, directLight.direction ) );\n\t\tRE_Direct( directLight,'))
      .replace('#include <lights_fragment_maps>', `${MAP_CHUNK()}
        irradiance += PI * ( houseProbe() + uOpen * uInside * houseOpen( inverseTransformDirection( geometryNormal, viewMatrix ) ) ) * ( 0.25 + 0.75 * vAO );`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += houseBack * BRDF_Lambert( material.diffuseColor ) * 0.55 * houseLeaf;`)
      .replace('#include <premultiplied_alpha_fragment>', `float inkA = 0.0; vec3 inkN = normalize( vHouseNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 ); bool inkLeaf = houseLeaf > 0.0005;
        if ( inkR < 1.0 ) { vec3 q = vHousePos - uInkO; vec2 pl = inkLeaf ? vec2( dot( q, vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ) ), q.y ) : inkPlane( q, inkN ); 
          if ( inkLeaf ) { vec3 sunW = vec3( 0.3, 0.9, 0.3 );
            #if NUM_DIR_LIGHTS > 0
              sunW = inverseTransformDirection( directionalLights[ 0 ].direction, viewMatrix );
            #endif
            float up = clamp( dot( normalize( ( vHousePos - uInkC ) / uInkS ), normalize( sunW + vec3( 0.0, 0.5, 0.0 ) ) ), -1.0, 1.0 ), k = 2.2 / max( uInkS.y, 0.12 ), cl = inkN2( pl * k * 1.6 + 3.0 ), tone = 0.62 + 0.3 * up + ( cl - 0.5 ) * 0.7;
            gl_FragColor.rgb = mix( vec3( mix( 0.42, 0.95, smoothstep( 0.1, 0.8, tone ) ) ) * mix( 1.0, dot( gl_FragColor.rgb, INK_LUM ) * 1.5, uNight ), gl_FragColor.rgb, inkR ); inkA = inkCurl( pl, mix( 1.0 - tone, tone * smoothstep( 0.05, 0.4, dot( gl_FragColor.rgb, INK_LUM ) ), uNight ), uFoot.x * vViewPosition.z + uFoot.y );
          } else inkA = inkHatch( pl, dot( gl_FragColor.rgb, INK_LUM ) ); }
        float inkK = uKind;
        #ifdef ITEM_PAL
          inkK += floor( vPal + 0.5 ) * 7.0;
        #endif
        inkK = inkLeaf ? 200.0 + mod( inkK, 50.0 ) : 128.0 + mod( inkK, 72.0 );
        gl_FragColor.a = inkA; inkData = vec4( inkOct( inkN ), inkK / 255.0, inkR );
        #include <premultiplied_alpha_fragment>`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 1.0, 0.95, 0.88 ), uSel );');
  };
  if (palette) material.defines = { ...(material.defines || {}), ITEM_PAL: 1 };
  material.customProgramCacheKey = () => 'item-' + (palette ? 'pal' : 'tex');
}

/** `built`: the house's own pieces (built.js). Untouched they are drawn by the house and only known here by id: get(id) gives a stand-in without a mesh */
export function createItems(engine, house, light, app, base, built) {
  const manifest = house.manifest, catalog = app.items, mats = app.materials;
  const group = new THREE.Group(); group.name = 'items';
  engine.scene.add(group);
  const packs = new Map(), protos = new Map(), placed = new Map();
  for (const [id, spec] of Object.entries(kit.KIT_ITEMS || {})) { try { catalog[id] ||= kit.specDef(id, spec); } catch (e) { console.warn('kit piece failed', id, e && e.message); } }
  Object.assign(catalog, built.defs);
  const stubs = new Map(); let stillP = new Map(), out = new Set(); // stand-ins for pieces in their built place; their own colours; the ones taken out
  let reflK = 1, cutaway = 'none', selected = null, hovered = null, onChange = () => {};

  /* ---------- pieces in other proportions ----------
   * "<id>*kx,ky,kz" is the same piece made kx wider, ky deeper, kz taller; an optional fourth number dims or brightens its own lamp. */
  function ensure(id) {
    if (catalog[id]) return catalog[id];
    const m = /^([^*]+)\*([\d.]+),([\d.]+),([\d.]+)(?:,([\d.]+))?$/.exec(String(id)), b = m && catalog[m[1]];
    if (!b) return null;
    const k = [m[2], m[3], m[4]].map((v) => Math.max(0.1, Math.min(10, +v || 1))), glow = m[5] === undefined ? 1 : Math.max(0, Math.min(3, +m[5])), mul = (v) => v.map((c, i) => c * k[i]);
    const def = { ...b, base: m[1], k, glow, pick: false, tris: b.tris, topMap: undefined, topZ: undefined, lo: mul(b.lo), hi: mul(b.hi) };
    if (b.ao) def.ao = [b.ao[0] * k[0], b.ao[1] * k[1], b.ao[2] * k[0], b.ao[3] * k[1]];
    if (b.lamp) def.lamp = b.lamp.map((l) => ({ ...l, at: mul(l.at), lm: l.lm * glow }));
    catalog[id] = def;
    return def;
  }

  /* ---------- catalogue geometry ---------- */
  function pack(name) {
    if (!packs.has(name)) packs.set(name, getPack(base, `items_${name}`).catch((e) => { packs.delete(name); throw e; }));
    return packs.get(name);
  }
  async function proto(id) {
    if (protos.has(id)) return protos.get(id);
    const def = ensure(id);
    if (!def) throw new Error('unknown item ' + id);
    if (def.src === 'built' && !def.base) return built.proto(id);
    if (def.base) return proto(def.base).then((pr) => ({ ...pr, def, k: def.k })); // same geometry, stretched when it is built
    if (def.spec) { // a piece described by parts (kit and invented pieces): built here, lit like every other item
      const pr = Promise.resolve().then(() => {
        const prims = kit.buildSpec(def.spec, id).map((g) => { if (!g.geo.boundingSphere) g.geo.computeBoundingSphere(); return { geo: g.geo, k: 'spec', spin: !!g.spin, slot: g.slot, mat: SPEC_MATS[g.mat] ? g.mat : 'matte', rough: g.rough, metal: g.metal, gain: g.k, pat: g.pat, cols: g.cols, seed: g.seed }; });
        return { id, def, prims, c: new THREE.Vector3(0, 0, 0), h: 1 };
      });
      protos.set(id, pr); pr.catch(() => protos.delete(id));
      return pr;
    }
    const pr = pack(def.pack).then((p) => {
      const blob = p.get(id), g = def.geo;
      const prims = g.prims.map((m) => {
        const geo = new THREE.BufferGeometry();
        const pb = new THREE.InterleavedBuffer(new Int16Array(blob, m.p, m.nv * 4), 4), nb = new THREE.InterleavedBuffer(new Int8Array(blob, m.n, m.nv * 4), 4);
        geo.setAttribute('position', new THREE.InterleavedBufferAttribute(pb, 3, 0, true));
        geo.setAttribute('aPal', new THREE.InterleavedBufferAttribute(pb, 1, 3, false));
        geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(nb, 3, 0, true));
        geo.setAttribute('aAO', new THREE.InterleavedBufferAttribute(nb, 1, 3, true));
        if (m.uv !== undefined) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(blob, m.uv, m.nv * 2), 2));
        geo.setIndex(new THREE.BufferAttribute(m.nv > 65535 ? new Uint32Array(blob, m.i, m.ni) : new Uint16Array(blob, m.i, m.ni), 1));
        geo.computeBoundingSphere(); geo.computeBoundingBox();
        return { geo, k: m.k, spin: !!m.spin, pal: m.pal };
      });
      return { id, def, prims, c: new THREE.Vector3(...g.c), h: g.h };
    });
    protos.set(id, pr);
    pr.catch(() => protos.delete(id));
    return pr;
  }

  /* ---------- rooms ---------- */
  const rooms1 = manifest.rooms.filter((r) => r.level === 1), rooms2 = manifest.rooms.filter((r) => r.level === 2);
  function roomOf(p, def) {
    if (built.info.has(def.base || p.item) && built.still(p.item, p)) { const b = built.info.get(p.item), l = b.level, q = l && manifest.rooms.find((k) => k.slug === b.room && k.level === l); if (q) return { room: q.slug, level: l, group: house.groupOf[q.slug] || 'yard', def: q }; }
    if (!p.level) {
      for (const k of ['porch', 'patio']) if (manifest[k] && inPoly(p.at[0], p.at[1], manifest[k].poly)) return { room: k, level: 0, group: k };
      return { room: 'outside', level: 0, group: 'yard' };
    }
    let x = p.at[0], y = p.at[1];
    if (def.attach === 'wall' || def.attach === 'opening') { x += Math.sin(p.rz * RAD) * 0.6; y += -Math.cos(p.rz * RAD) * 0.6; }
    const list = p.level === 2 ? rooms2 : rooms1;
    let best = list.find((r) => inPoly(x, y, r.poly));
    if (!best) { let d = 1e9; for (const r of list) { const q = Math.hypot(r.centre[0] - x, r.centre[1] - y); if (q < d) { d = q; best = r; } } }
    return { room: best.slug, level: p.level, group: house.groupOf[best.slug] || 'yard', def: best };
  }
  function levelAt(x, y, z) {
    if (z >= manifest.f2z - 0.6 && rooms2.some((r) => inPoly(x, y, r.poly))) return 2;
    if (z < manifest.f2z - 0.6 && rooms1.some((r) => inPoly(x, y, r.poly))) return 1;
    return 0;
  }

  /* ---------- placed objects ---------- */
  function makeMaterials(o, pr) {
    let nth = 0;
    return pr.prims.map((prim) => {
      let m; const u = { ...o.uniforms, uKind: { value: o.kind + nth++ * 11 } };
      if (prim.k === 'house') { // the house's own triangles, lit like a loose thing
        const kind = prim.part.kind;
        if (kind === 'glass') m = seeThrough(new THREE.MeshStandardMaterial({ color: 0x223033, roughness: 0.03, transparent: true, opacity: 0.1, depthWrite: false, envMap: house.envTex, envMapIntensity: 0.5 }));
        else if (kind === 'emit') { m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(...prim.part.spec.color), emissiveIntensity: 0 }); m.userData.emit = { strength: prim.part.def.strength }; patchGlow(m, u); }
        else { m = new THREE.MeshStandardMaterial({ envMap: house.envTex, envMapIntensity: 0.3 }); m.userData.leaf = { value: 0 }; patchItem(m, { ...u, uLeaf: m.userData.leaf }, false); }
        m.userData.k = kind === 'std' ? 'house' : kind; m.userData.house = prim;
        m.side = THREE.DoubleSide; m.shadowSide = THREE.DoubleSide;
        return m;
      }
      if (prim.k === 'spec') {
        const rough = prim.rough ?? SPEC_MATS[prim.mat][0], metal = prim.metal ?? SPEC_MATS[prim.mat][1];
        if (prim.mat === 'glow') { m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 0 }); m.userData.emit = { strength: 2.2 }; m.userData.always = !o.def.lamp; m.userData.k = 'emit'; patchGlow(m, u); }
        else if (prim.mat === 'glass') { m = seeThrough(new THREE.MeshStandardMaterial({ color: 0x223033, roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false, envMap: house.envTex, envMapIntensity: 0.5 })); m.userData.k = 'glass'; }
        else {
          m = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal, envMap: house.envTex, envMapIntensity: metal ? 0.6 : 0.2 });
          if (prim.pat && kit.pattern) { try { m.map = patternFor(prim.pat, (prim.cols || []).map((c) => specColour(o, c)), prim.seed || 1); m.userData.patOf = prim; } catch (e) { /* plain colour */ } }
          m.userData.leaf = { value: prim.mat === 'leaf' ? 1 : 0 }; m.userData.k = 'spec';
          patchItem(m, { ...u, uLeaf: m.userData.leaf }, false);
        }
        m.userData.slot = prim.slot; m.userData.pat = !!m.map;
        m.side = THREE.DoubleSide; m.shadowSide = THREE.DoubleSide;
        return m;
      }
      if (prim.k === 'body') {
        m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, envMap: house.envTex, envMapIntensity: 0.25 });
        const pal = { uPal: { value: prim.pal.map(() => new THREE.Color()) }, uPalP: { value: prim.pal.map(() => new THREE.Vector3()) } };
        while (pal.uPal.value.length < 16) { pal.uPal.value.push(new THREE.Color()); pal.uPalP.value.push(new THREE.Vector3()); }
        m.userData.pal = pal; m.userData.names = prim.pal;
        patchItem(m, { ...u, ...pal }, true);
      } else if (prim.k === 'tex') {
        const d = mats[prim.pal[0]];
        m = new THREE.MeshStandardMaterial({ roughness: d.maps.rgh ? 1 : d.rough, metalness: d.metal || 0, envMap: house.envTex, envMapIntensity: 0.2 });
        if (d.maps.col) m.map = house.texture('tex/' + d.maps.col, { srgb: true, repeat: d.repeat });
        if (d.maps.nrm) m.normalMap = house.texture('tex/' + d.maps.nrm, { repeat: d.repeat });
        if (d.maps.rgh) m.roughnessMap = house.texture('tex/' + d.maps.rgh, { repeat: d.repeat });
        m.userData.names = prim.pal; m.userData.leaf = { value: leafy(prim.pal[0]) };
        patchItem(m, { ...u, uLeaf: m.userData.leaf }, false);
      } else if (prim.k === 'emit') {
        const d = mats[prim.pal[0]];
        m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(...d.emit), emissiveIntensity: 0 });
        m.userData.emit = d; m.userData.always = /flame|screen/.test(prim.pal[0]); patchGlow(m, u);
      } else {
        m = seeThrough(new THREE.MeshStandardMaterial({ color: 0x223033, roughness: 0.03, transparent: true, opacity: prim.pal[0] === 'glass_clear' ? 0.1 : 0.16, depthWrite: false, envMap: house.envTex, envMapIntensity: 0.5 }));
      }
      m.side = THREE.DoubleSide; m.shadowSide = THREE.DoubleSide; m.userData.k = prim.k;
      return m;
    });
  }
  /* pattern textures (art, rugs) are shared by pattern + colours, and never thrown away while the page lives: there are few */
  const patCache = new Map();
  function patternFor(kind, cols, seed) {
    const key = `${kind}|${cols.join()}|${seed}`;
    if (!patCache.has(key)) patCache.set(key, kit.pattern(kind, cols, seed));
    return patCache.get(key);
  }
  function specColour(o, slot) {
    const t = (o.p.tint || {})[slot], c = t || (o.def.spec.colours || {})[slot] || slot;
    return HEX.test(c) ? c : '#b9b3a8';
  }
  function paintHouse(m, hex) { // its own colour, else the finish that is on this surface of the house now
    const s = api.finishOf(m.userData.house.part, hex), tex = (name, c) => (name ? house.texture('tex/' + name, { srgb: c, repeat: s.repeat }) : null), set = { map: tex(s.maps.col, true), normalMap: tex(s.maps.nrm), roughnessMap: tex(s.maps.rgh) };
    for (const [k, t] of Object.entries(set)) if ((m[k] || null) !== t) { m[k] = t; m.needsUpdate = true; }
    m.color.setRGB(s.color[0], s.color[1], s.color[2]); m.roughness = s.rough; m.metalness = s.metal;
  }
  function paint(o) { // colours from the catalogue materials and the placement's tints
    const tint = o.p.tint || {};
    for (const m of o.materials) {
      if (m.userData.house) { if (m.userData.k === 'house') paintHouse(m, tint[m.userData.house.slot]); continue; }
      if (m.userData.slot !== undefined) {
        const c = specColour(o, m.userData.slot);
        if (m.userData.k === 'emit') m.emissive.set(c); else if (m.userData.k === 'spec') {
          if (m.userData.patOf) { const pr = m.userData.patOf, map = patternFor(pr.pat, (pr.cols || []).map((q) => specColour(o, q)), pr.seed || 1); if (map !== m.map) { m.map = map; m.needsUpdate = true; } m.color.setRGB(1, 1, 1); } else m.color.set(c);
        }
        continue;
      }
      if (m.userData.k === 'body') {
        m.userData.names.forEach((name, i) => {
          const d = mats[name];
          if (tint[name]) m.userData.pal.uPal.value[i].set(tint[name]); else m.userData.pal.uPal.value[i].setRGB(d.color[0], d.color[1], d.color[2]);
          m.userData.pal.uPalP.value[i].set(d.rough ?? 0.6, d.metal || 0, leafy(name));
        });
      } else if (m.userData.k === 'tex') {
        const name = m.userData.names[0];
        if (tint[name]) { const c = lin(tint[name]); const avg = mats[name].avg || 0.35; m.color.setRGB(Math.min(3, c.r / avg), Math.min(3, c.g / avg), Math.min(3, c.b / avg)); } else m.color.setRGB(1, 1, 1);
      }
    }
  }
  function updateRoom(o) {
    const r = roomOf(o.p, o.def);
    o.room = r;
    const g = house.gridFor(r.room, r.level), u = o.uniforms;
    u.tProbe.value = g.tex; u.uProbeMin.value.copy(g.min); u.uProbeMax.value.copy(g.max); u.uProbeDims.value.copy(g.dimsV); u.uProbeZ.value = g.zs;
    u.uGroup.value = house.groupIndex(r.group); u.uInside.value = r.room === 'outside' ? 0 : 1;
  }
  function place(o) {
    const p = o.p;
    o.root.position.copy(toThree(p.at)); o.root.rotation.y = p.rz * RAD; o.root.scale.setScalar(p.s || 1);
    o.root.updateMatrixWorld(true); o.uniforms.uInkO.value.copy(o.root.position); { const s = p.s || 1, d = o.def; o.uniforms.uInkS.value.set(Math.max(0.05, (d.hi[0] - d.lo[0]) * FT * s / 2), Math.max(0.05, (d.hi[2] - d.lo[2]) * FT * s / 2), Math.max(0.05, (d.hi[1] - d.lo[1]) * FT * s / 2)); o.uniforms.uInkC.value.copy(o.root.position); o.uniforms.uInkC.value.y += (d.hi[2] + d.lo[2]) * FT * s / 2 + (d.hi[2] - d.lo[2] > 7 ? (d.hi[2] - d.lo[2]) * FT * s * 0.12 : 0); }
    updateRoom(o);
    o.root.visible = !(cutaway === 'ground' && p.at[2] >= manifest.f2z - 0.6) && !(cutaway !== 'none' && o.def.attach === 'ceiling' && p.level === 2);
  }
  /** once its shape is loaded, a table or shelf knows where its top really is */
  function knowTop(pr) { if (pr.def.surface && pr.def.topMap === undefined) { const t = carrierTop(pr); pr.def.topMap = t; if (t) pr.def.topZ = t.z; } }
  function build(o, pr) {
    o.proto = pr;
    knowTop(pr);
    const [kx, ky, kz] = pr.k || [1, 1, 1]; // width, depth, height; three's y is up and z is depth
    for (const g of [o.inner, o.spinInner]) { g.position.set(pr.c.x * kx, pr.c.y * kz, pr.c.z * ky); g.scale.set(pr.h * kx, pr.h * kz, pr.h * ky); }
    o.materials = makeMaterials(o, pr);
    pr.prims.forEach((prim, i) => {
      const mesh = new THREE.Mesh(prim.geo, o.materials[i]), kind = o.materials[i].userData.k;
      mesh.userData.item = o.id;
      if (kind === 'glass') mesh.renderOrder = 3; else { mesh.castShadow = kind !== 'emit'; mesh.receiveShadow = kind !== 'emit'; }
      (prim.spin ? o.spinInner : o.inner).add(mesh);
    });
    paint(o); o.ready = true;
    for (const m of o.materials) if (m.envMap) { m.userData.env0 = m.envMapIntensity; m.envMapIntensity *= reflK; }
    o.root.updateMatrixWorld(true);
  }
  function dispose(o) {
    group.remove(o.root);
    for (const m of o.materials || []) m.dispose();
  }
  /* contact shadow for a piece that has none baked: borrow the blob of a catalogue item with the same kind of footprint */
  function borrowAo(def) {
    if (def.attach !== 'floor' || def.hi[2] - def.lo[2] < 0.2 || def.src === 'built') return;
    const w = def.hi[0] - def.lo[0], d = def.hi[1] - def.lo[1], ratio = Math.max(w, d) / Math.max(0.1, Math.min(w, d)), legs = def.lo[2] > 0.05;
    let best = null, bd = 1e9;
    for (const c of Object.values(catalog)) {
      if (c.aoi === undefined || c.spec || c.attach !== 'floor' || !/Seating|Tables|Storage|Beds|Planters|Patio/.test(c.cat)) continue;
      const cw = c.hi[0] - c.lo[0], cd = c.hi[1] - c.lo[1], r = Math.max(cw, cd) / Math.max(0.1, Math.min(cw, cd));
      const k = Math.abs(r - ratio) + ((cw >= cd) === (w >= d) ? 0 : 3) + (legs ? 0 : Math.abs((c.hi[2] - c.lo[2]) - (def.hi[2] - def.lo[2])) * 0.1);
      if (k < bd) { bd = k; best = c; }
    }
    if (best) { def.aoi = best.aoi; const m = Math.min(1, 0.22 * Math.max(w, d)); def.ao = [def.lo[0] - m, def.lo[1] - m, def.hi[0] + m, def.hi[1] + m]; }
  }
  let nKind = 0;
  const getProto = (id) => { const d = ensure(id), pr = built.proto(d.base || id); return d.base ? { ...pr, def: d, k: d.k } : pr; };
  /** the placed object of an id, or the stand-in of a built-in piece that is where it was built */
  function get(id) {
    const o = placed.get(id); if (o) return o;
    const b = !out.has(id) && built.placements.get(id); if (!b) return undefined;
    const p = stillP.get(id) || b; let q = stubs.get(id);
    if (!q) { q = create(id, p, true); stubs.set(id, q); } else if (q.p.tint !== p.tint) { q.p = { ...p, at: p.at.slice(), tint: { ...p.tint } }; }
    place(q); return q;
  }
  function create(id, p, stub = false) {
    const def = ensure(p.item);
    if (def.spec && def.aoi === undefined && !def.aoTried) { def.aoTried = true; borrowAo(def); }
    const o = { id, p: { ...p, at: p.at.slice(), tint: { ...(p.tint || {}) } }, def, root: new THREE.Group(), inner: new THREE.Group(), spin: new THREE.Group(), spinInner: new THREE.Group(), materials: [], ready: false, room: null, kind: nKind = (nKind + 13) % 72,
      uniforms: { uPool: { value: new THREE.Vector4(0, 0, 0, -1) }, uInkO: { value: new THREE.Vector3() }, uInkC: { value: new THREE.Vector3() }, uInkS: { value: new THREE.Vector3(1, 1, 1) }, tProbe: { value: null }, uProbeMin: { value: new THREE.Vector3() }, uProbeMax: { value: new THREE.Vector3() }, uProbeDims: { value: new THREE.Vector3() }, uProbeZ: { value: [] }, uGroup: { value: 0 }, uInside: { value: 0 }, uOpen: house.openLight, uSel: { value: 0 }, uHL: highlightColor } };
    if (stub) { o.stub = true; place(o); return o; }
    o.spin.add(o.spinInner); o.root.add(o.inner, o.spin);
    group.add(o.root);
    place(o);
    if (def.src === 'built') { build(o, getProto(p.item)); o.loading = Promise.resolve(); return o; } // its triangles are here already: no empty frame
    o.loading = proto(p.item).then((pr) => { if (placed.get(id) === o) { build(o, pr); refresh(); } }).catch((e) => { o.failed = true; console.warn('item failed', p.item, e); onChange('error', o); });
    return o;
  }

  /* ---------- derived: lamps, contact shadows, selection ---------- */
  const decalMax = 400;
  const decalGeo = new THREE.BufferGeometry();
  decalGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(decalMax * 12), 3));
  decalGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(decalMax * 8), 2));
  { const idx = new Uint16Array(decalMax * 6); for (let i = 0; i < decalMax; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); decalGeo.setIndex(new THREE.BufferAttribute(idx, 1)); }
  const decalMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); seeThrough(decalMat);
  const decals = new THREE.Mesh(decalGeo, decalMat); decals.frustumCulled = false; decals.renderOrder = 1;
  engine.scene.add(decals);
  function setContactTexture(tex) { decalMat.alphaMap = tex; decalMat.needsUpdate = true; }
  const v3 = new THREE.Vector3();
  function refresh() {
    if (api.recess && house.showCuts(api.recess.list([...placed.values()].filter((o) => o.root.visible || cutaway === 'none').map((o) => [o.id, o.p])))) engine.invalidate(true); // the holes of built-in pieces
    // contact shadows
    const [cols, rows, cell] = app.sprites.ao, P = decalGeo.attributes.position, U = decalGeo.attributes.uv; let n = 0;
    for (const o of placed.values()) {
      if (!o.ready || !o.root.visible || o.def.aoi === undefined || n >= decalMax) continue;
      const [x0, y0, x1, y1] = o.def.ao, z = o.def.lo[2] + 0.012 / (o.p.s || 1), cx = o.def.aoi % cols, cy = Math.floor(o.def.aoi / cols);
      const u0 = (cx * cell + 1) / (cols * cell), u1 = (cx * cell + cell - 1) / (cols * cell), vt = 1 - (cy * cell + 1) / (rows * cell), vb = 1 - (cy * cell + cell - 1) / (rows * cell);
      [[x0, y0, u0, vb], [x1, y0, u1, vb], [x1, y1, u1, vt], [x0, y1, u0, vt]].forEach(([x, y, uu, vv], k) => {
        v3.set(x * FT, z * FT, -y * FT).applyMatrix4(o.root.matrixWorld);
        P.setXYZ(n * 4 + k, v3.x, v3.y, v3.z); U.setXY(n * 4 + k, uu, vv);
      });
      n++;
    }
    decalGeo.setDrawRange(0, n * 6); P.needsUpdate = true; U.needsUpdate = true;
    // lamps
    const sources = [];
    for (const o of placed.values()) {
      if (!o.def.lamp || !o.ready) continue;
      for (const l of o.def.lamp) {
        const pos = new THREE.Vector3(l.at[0] * FT, l.at[2] * FT, -l.at[1] * FT).applyMatrix4(o.root.matrixWorld);
        const d = l.dir || [0, 0, -1], dir = new THREE.Vector3(d[0], d[2], -d[1]).transformDirection(o.root.matrixWorld);
        sources.push({ pos, dir, lm: l.lm, k: l.k, r: l.r * (o.p.s || 1), spot: l.spot, group: o.room.group, hidden: !o.root.visible });
      }
    }
    light.setSources(sources);
    glow();
    engine.invalidate(true);
  }
  function glow() {
    for (const o of placed.values()) for (const m of o.materials) if (m.userData.k === 'emit') {
      const lv = m.userData.always ? 1 : (o.def.lamp || o.def.src === 'built' ? light.levelOf(o.room.group) : 1);
      m.emissiveIntensity = Math.min(m.userData.emit.strength, 8) * 0.32 * lv * (o.def.glow ?? 1) + (o.def.lamp && !m.userData.always ? 0.015 : 0);
    }
  }
  light.onChange(glow);
  let anySpin = false;
  engine.addHook((dt) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    let any = false;
    for (const o of placed.values()) if (o.ready && o.spinInner.children.length && o.root.visible) {
      const lv = light.levelOf(o.room.group);
      if (lv > 0) { o.spin.rotation.y -= dt * 5.5; any = true; }
    }
    anySpin = any;
    return any;
  });

  /* selection outline and turn ring */
  const selGroup = new THREE.Group(); selGroup.visible = false; selGroup.renderOrder = 20;
  const lineMat = new THREE.LineBasicMaterial({ color: 0xc4432b, depthTest: false, transparent: true, opacity: 0.95, fog: false, toneMapped: false });
  const softMat = new THREE.LineBasicMaterial({ color: 0xc4432b, transparent: true, opacity: 0.55, fog: false, toneMapped: false });
  const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), softMat);
  const foot = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 0, -0.5), new THREE.Vector3(0.5, 0, 0.5), new THREE.Vector3(-0.5, 0, 0.5)]), lineMat);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1.0, 96), new THREE.MeshBasicMaterial({ color: 0xc4432b, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.5, fog: false, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xc4432b, depthTest: false, fog: false, toneMapped: false }));
  const knobIn = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfffdf8, depthTest: false, fog: false, toneMapped: false }));
  knob.add(knobIn);
  for (const m of [box, foot, ring, knob, knobIn]) m.renderOrder = 20;
  for (const m of [box, foot, ring, knob, knobIn]) markUp(m.material);
  selGroup.add(box, foot, ring, knob);
  engine.scene.add(selGroup);
  const measureLines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)), new THREE.LineBasicMaterial({ color: 0x23211d, depthTest: false, transparent: true, opacity: 0.8, fog: false, toneMapped: false }));
  markUp(measureLines.material); measureLines.frustumCulled = false; measureLines.visible = false; measureLines.renderOrder = 21;
  engine.scene.add(measureLines);
  let ringR = 1;
  function updateSelection() {
    const o = selected && get(selected);
    selGroup.visible = !!o && o.root.visible;
    if (!o) { measureLines.visible = false; return; }
    const d = o.def, s = o.p.s || 1, w = (d.hi[0] - d.lo[0]) * FT * s, dp = (d.hi[1] - d.lo[1]) * FT * s, hgt = (d.hi[2] - d.lo[2]) * FT * s;
    selGroup.position.copy(o.root.position); selGroup.rotation.y = o.root.rotation.y;
    const cx = (d.hi[0] + d.lo[0]) / 2 * FT * s, cz = -(d.hi[1] + d.lo[1]) / 2 * FT * s, cy = (d.hi[2] + d.lo[2]) / 2 * FT * s;
    box.position.set(cx, cy, cz); box.scale.set(Math.max(w, 0.02), Math.max(hgt, 0.02), Math.max(dp, 0.02));
    const base = d.attach === 'ceiling' ? d.lo[2] * FT * s : d.attach === 'wall' ? d.lo[2] * FT * s : d.lo[2] * FT * s + 0.01;
    foot.position.set(cx, base, cz); foot.scale.set(w, 1, dp);
    const turn = d.attach !== 'wall' && d.attach !== 'opening';
    ring.visible = knob.visible = turn;
    ringR = Math.max(0.45, Math.hypot(w, dp) / 2 + 0.16);
    ring.position.set(0, base, 0); ring.scale.setScalar(ringR);
    knob.position.set(0, base, ringR); // the front of an item faces local +Z in three space
    const dist = engine.camera.isOrthographicCamera ? engine.view.plan.span * FT * 0.5 : engine.camera.position.distanceTo(o.root.position);
    knob.scale.setScalar(Math.max(0.045, dist * 0.017));
  }
  engine.on('view', updateSelection);

  /* ---------- geometry helpers (feet) ---------- */
  function corners(p, def, grow = 0) {
    const s = p.s || 1, c = Math.cos(p.rz * RAD), sn = Math.sin(p.rz * RAD);
    return [[def.lo[0] * s - grow, def.lo[1] * s - grow], [def.hi[0] * s + grow, def.lo[1] * s - grow], [def.hi[0] * s + grow, def.hi[1] * s + grow], [def.lo[0] * s - grow, def.hi[1] * s + grow]].map(([x, y]) => [p.at[0] + x * c - y * sn, p.at[1] + x * sn + y * c]);
  }
  function aabb(p, def) { const cs = corners(p, def); return [Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[1]))]; }
  function obbOverlap(a, b) {
    for (const poly of [a, b]) for (let i = 0; i < 4; i++) {
      const nx = poly[(i + 1) % 4][1] - poly[i][1], ny = -(poly[(i + 1) % 4][0] - poly[i][0]);
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const q of a) { const d = q[0] * nx + q[1] * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const q of b) { const d = q[0] * nx + q[1] * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
    }
    return true;
  }
  function overlaps(id) { const o = get(id); return o ? overlapsAt(o.p, o.def, id) : []; }
  function overlapsAt(p, def, skipId) {
    if (api.hits) return api.hits(p, def, skipId); // the same checks the AI gets, set by main.js
    const o = { p, def, id: skipId }; if (def.attach !== 'floor') return [];
    const s = o.p.s || 1, z0 = o.p.at[2] + o.def.lo[2] * s, z1 = o.p.at[2] + o.def.hi[2] * s;
    if (z1 - z0 < 0.25) return [];
    const mine = corners(o.p, o.def, -0.08), out = [];
    for (const q of placed.values()) {
      if (q.id === skipId || q.def.attach !== 'floor' || q.def.flat || def.flat || !q.root.visible) continue;
      const qs = q.p.s || 1, q0 = q.p.at[2] + q.def.lo[2] * qs, q1 = q.p.at[2] + q.def.hi[2] * qs;
      if (q1 - q0 < 0.25 || q1 <= z0 + 0.1 || q0 >= z1 - 0.1) continue;
      if (Math.hypot(q.p.at[0] - o.p.at[0], q.p.at[1] - o.p.at[1]) > 14) continue;
      if (obbOverlap(mine, corners(q.p, q.def, -0.08))) out.push(q.def.label);
    }
    return out;
  }
  const edgesOf = (poly) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]]);
  function boundary(o) {
    if (o.room.def) return [...edgesOf(o.room.def.poly), ...(o.room.def.holes || []).flatMap(edgesOf)];
    return [...edgesOf(manifest.yard), ...manifest.footprint.feet.flatMap(edgesOf)];
  }
  /** distances from the item's sides to the nearest walls, one per axis: [{from, to (three), feet, side}] */
  function measure(id) {
    const o = get(id); if (!o || o.def.attach !== 'floor') return [];
    const [x0, y0, x1, y1] = aabb(o.p, o.def), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, z = o.p.at[2] + 0.15, E = boundary(o), res = [];
    const cast = (px, py, dx, dy) => {
      let best = 1e9;
      for (const [a, b] of E) {
        const ex = b[0] - a[0], ey = b[1] - a[1], den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((a[0] - px) * ey - (a[1] - py) * ex) / den, u2 = ((a[0] - px) * dy - (a[1] - py) * dx) / den;
        if (t > -0.02 && u2 >= -0.001 && u2 <= 1.001) best = Math.min(best, Math.max(0, t));
      }
      return best;
    };
    const cand = [[x1, my, 1, 0, 'front'], [x0, my, -1, 0, 'back'], [mx, y1, 0, 1, 'left'], [mx, y0, 0, -1, 'right']].map(([px, py, dx, dy, side]) => ({ px, py, dx, dy, side, d: cast(px, py, dx, dy) }));
    for (const pair of [[cand[0], cand[1]], [cand[2], cand[3]]]) {
      const m = pair[0].d <= pair[1].d ? pair[0] : pair[1];
      if (m.d < 60) res.push({ from: toThree([m.px, m.py, z]), to: toThree([m.px + m.dx * m.d, m.py + m.dy * m.d, z]), feet: m.d, text: fmtFeet(m.d) });
    }
    return res;
  }
  function showMeasure(list) {
    measureLines.visible = list.length > 0;
    const P = measureLines.geometry.attributes.position;
    for (let i = 0; i < 2; i++) { const m = list[i]; if (m) { P.setXYZ(i * 2, m.from.x, m.from.y, m.from.z); P.setXYZ(i * 2 + 1, m.to.x, m.to.y, m.to.z); } else { P.setXYZ(i * 2, 0, -99, 0); P.setXYZ(i * 2 + 1, 0, -99, 0); } }
    P.needsUpdate = true;
  }
  /** magnetic snap of a floor item's sides to the walls of its room */
  function snapWalls(p, def, room) {
    const E = room && room.def ? [...edgesOf(room.def.poly)] : manifest.footprint.feet.flatMap(edgesOf), tol = 0.35, gap = 0.04;
    for (let pass = 0; pass < 2; pass++) {
      const [x0, y0, x1, y1] = aabb(p, def);
      for (const [a, b] of E) {
        if (Math.abs(a[0] - b[0]) < 0.01) { // wall along y at x = a[0]
          const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]); if (y1 < lo || y0 > hi) continue;
          if (Math.abs(x0 - a[0]) < tol) p.at[0] += a[0] + gap - x0; else if (Math.abs(x1 - a[0]) < tol) p.at[0] += a[0] - gap - x1;
        } else if (Math.abs(a[1] - b[1]) < 0.01) {
          const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]); if (x1 < lo || x0 > hi) continue;
          if (Math.abs(y0 - a[1]) < tol) p.at[1] += a[1] + gap - y0; else if (Math.abs(y1 - a[1]) < tol) p.at[1] += a[1] - gap - y1;
        }
      }
    }
  }
  function groundZ(x, y, zHint) { // feet: the floor under a point
    const y3 = engine.floorAt(x * FT, -y * FT, zHint * FT + 0.2);
    return y3 / FT;
  }

  /* tops of things that can carry other things */
  function surfaceHit(ray, skipId) {
    let best = null;
    const inv = new THREE.Matrix4(), r2 = new THREE.Ray(), pt = new THREE.Vector3();
    for (const o of placed.values()) {
      if (!o.def.surface || o.id === skipId || !o.root.visible) continue;
      inv.copy(o.root.matrixWorld).invert(); r2.copy(ray).applyMatrix4(inv);
      const top = topOf(o.def) * FT;
      if (Math.abs(r2.direction.y) < 1e-5) continue;
      const t = (top - r2.origin.y) / r2.direction.y; if (t <= 0) continue;
      pt.copy(r2.origin).addScaledVector(r2.direction, t);
      const x = pt.x / FT, y = -pt.z / FT;
      if (x < o.def.lo[0] || x > o.def.hi[0] || y < o.def.lo[1] || y > o.def.hi[1]) continue;
      const tm = o.def.topMap; if (tm && !tm.m[Math.min(tm.ny - 1, Math.floor((y - o.def.lo[1]) / (o.def.hi[1] - o.def.lo[1]) * tm.ny)) * tm.nx + Math.min(tm.nx - 1, Math.floor((x - o.def.lo[0]) / (o.def.hi[0] - o.def.lo[0]) * tm.nx))]) continue;
      const w = pt.clone().applyMatrix4(o.root.matrixWorld), d = w.distanceTo(ray.origin);
      if (!best || d < best.distance) best = { point: w, distance: d, on: o.id };
    }
    return best;
  }

  /** where a ray puts an item: a new placement (not applied), or null when the ray finds no fitting surface */
  /** sinks whose cut-out in the counter is still in use, by the new sink that hangs in it */
  function holesIn(off, map) {
    const holes = new Set();
    for (const [id, b] of built.placements) { const n = built.numOf(id), p = off.has(n) && built.info.get(id).kind === 'sink' && map.get(id), d = p && ensure(p.item); if (d && d.attach === 'surface' && (d.src === 'built' || (d.spec && d.spec.hole)) && Math.hypot(p.at[0] - b.at[0], p.at[1] - b.at[1]) < 0.35 && Math.abs(p.at[2] - b.at[2]) < 1) holes.add(n); }
    return holes;
  }
  function locate(ray, p, def, skipId) {
    if (!built.info.has(skipId) || placed.has(skipId)) return locateIn(ray, p, def, skipId);
    const now = house.goneSet; house.follow(new Set([...now, ...[skipId, ...built.kin(skipId)].map(built.numOf)])); // a built-in piece is taken up first: it does not stand on itself
    try { return locateIn(ray, p, def, skipId); } finally { house.follow(now); }
  }
  function locateIn(ray, p, def, skipId) {
    const q = { ...p, at: p.at.slice() };
    const hits = house.pick(ray, { all: true }), walk = engine.view.mode === 'walk' && Math.abs(ray.direction.y) < 0.995;
    const stop = walk && hits.find((k) => Math.abs(k.normal.y) < 0.35 && /^(wall|siding|brick|shake|fence|frontdoor|garagedoor|fixed:glass|doors|winframes)/.test(k.part.sid || '')), before = (d) => !stop || d < stop.distance + 0.05; // a hand never reaches through a wall or a window
    const inLot = (r) => (r && inPoly(r.at[0], r.at[1], manifest.yard) ? r : null);
    if (def.attach === 'wall') {
      const g = def.recess && skipId && api.recess && api.recess.onPlane(ray, p, hits[0] && hits[0].distance); if (g) return api.recess.slide(q, def, g.at, g.n); // its own hole is under the finger
      const h = hits.find((k) => Math.abs(k.normal.y) < 0.35 && k.part.kind !== 'glass' && !/^fixed:(black|pole)/.test(k.part.sid));
      if (!h) return null;
      const n = h.normal, len = Math.hypot(n.x, n.z) || 1, nx = n.x / len, ny = -n.z / len;
      const f = engine.toFeet(h.point);
      q.at = [f[0], f[1], Math.round(f[2] * 12) / 12]; q.rz = Math.round(Math.atan2(nx, -ny) / RAD * 10) / 10;
      q.level = h.part.side === 'out' ? 0 : (f[2] >= manifest.f2z - 0.6 ? 2 : 1);
      if (def.recess) return api.recess && q.level ? api.recess.slide(q, def, f, [nx, ny]) : null;
      return inLot(q);
    }
    if (def.attach === 'ceiling') {
      const h = hits.find((k) => k.normal.y < -0.5);
      if (!h) return null;
      const f = engine.toFeet(h.point);
      q.at = [f[0], f[1], f[2]]; q.level = h.part.side === 'out' ? 0 : (f[2] > manifest.f2z + 1 ? 2 : 1);
      return inLot(q);
    }
    const GROUND = /^(floor:|lawn|beds|drive|walk|patio|porch$|fixed:(asphalt|concrete|mulch))/;
    let h = hits.find((k) => k.normal.y > 0.7 && (def.attach === 'surface' || GROUND.test(k.part.sid || '')));
    if (def.attach === 'surface') {
      if (skipId && Math.abs(ray.direction.y) > 0.02) { // held by its body: it slides along the top it stands on
        const mid = p.at[2] + (def.lo[2] + def.hi[2]) / 2 * (p.s || 1), t = (mid * FT - ray.origin.y) / ray.direction.y, w = v3.copy(ray.origin).addScaledVector(ray.direction, t), g = engine.toFeet(w);
        if (t > 0 && before(t) && api.carries && api.carries(g[0], g[1], p, skipId)) { q.at = [g[0], g[1], p.at[2]]; return inLot(q); }
      }
      const s = surfaceHit(ray, skipId);
      if (s && before(s.distance) && (!h || s.distance < h.distance + 0.05) && !hits.some((k) => k.distance < s.distance - 0.05 && Math.abs(k.normal.y) < 0.5)) { const f = engine.toFeet(s.point); q.at = f; q.level = levelAt(f[0], f[1], f[2]); q.on = s.on; return inLot(q); }
      if (!h || !before(h.distance)) return null;
      const f = engine.toFeet(h.point); q.at = f; q.level = levelAt(f[0], f[1], f[2]); return inLot(q);
    }
    // floor things: slide on the plane they stand on, then settle on the floor found there
    let f;
    if (skipId && Math.abs(ray.direction.y) > 0.02) {
      const t = (p.at[2] * FT - ray.origin.y) / ray.direction.y;
      if (t > 0 && t < 80) f = engine.toFeet(v3.copy(ray.origin).addScaledVector(ray.direction, t));
    }
    if (!f || (h && h.distance < v3.distanceTo(ray.origin) - 0.3 && h.point.y > p.at[2] * FT + 0.25)) { if (!h) { if (!f) return null; } else f = engine.toFeet(h.point); }
    if (stop && Math.hypot(f[0] - ray.origin.x / FT, f[1] + ray.origin.z / FT) > Math.hypot(stop.point.x - ray.origin.x, stop.point.z - ray.origin.z) / FT) { // held up at the wall in between, its side against it
      const g = engine.toFeet(stop.point), L = Math.hypot(stop.normal.x, stop.normal.z) || 1, nx = stop.normal.x / L, ny = -stop.normal.z / L, bk = Math.max(...corners({ ...p, at: [0, 0, 0] }, def).map((c) => -(c[0] * nx + c[1] * ny)));
      f = [g[0] + nx * (bk + 0.05), g[1] + ny * (bk + 0.05), f[2]];
    }
    if (!inPoly(f[0], f[1], manifest.yard)) return null; // the lot ends here
    const z = groundZ(f[0], f[1], Math.max(f[2], p.at[2]));
    q.at = [Math.round(f[0] * 12) / 12, Math.round(f[1] * 12) / 12, Math.abs(z - f[2]) < 2.2 ? z : f[2]];
    q.level = levelAt(q.at[0], q.at[1], q.at[2] + 0.5);
    const room = roomOf(q, def);
    if (q.level) snapWalls(q, def, room);
    return q;
  }

  /* ---------- picking ---------- */
  const rc = new THREE.Raycaster(), tmpBox = new THREE.Box3(), invM = new THREE.Matrix4(), lray = new THREE.Ray(), hitP = new THREE.Vector3();
  function pick(ray, maxDist = Infinity) {
    const cand = [];
    for (const o of placed.values()) {
      if (!o.ready || !o.root.visible) continue;
      invM.copy(o.root.matrixWorld).invert(); lray.copy(ray).applyMatrix4(invM);
      const d = o.def;
      tmpBox.min.set(d.lo[0] * FT - 0.03, d.lo[2] * FT - 0.03, -d.hi[1] * FT - 0.03); tmpBox.max.set(d.hi[0] * FT + 0.03, d.hi[2] * FT + 0.03, -d.lo[1] * FT + 0.03);
      if (lray.intersectBox(tmpBox, hitP)) { const dist = hitP.applyMatrix4(o.root.matrixWorld).distanceTo(ray.origin); if (dist < maxDist) cand.push({ o, dist }); }
    }
    cand.sort((a, b) => a.dist - b.dist);
    rc.ray.copy(ray); rc.near = 0; rc.far = maxDist;
    let best = null;
    for (const c of cand.slice(0, 6)) {
      if (best && c.dist > best.distance) break;
      const hit = rc.intersectObject(c.o.root, true)[0];
      // flat or thin things (rugs, art, shades) are easy to miss: accept their box
      const thin = Math.min(c.o.def.hi[0] - c.o.def.lo[0], c.o.def.hi[1] - c.o.def.lo[1], c.o.def.hi[2] - c.o.def.lo[2]) < 0.35;
      const d = hit ? hit.distance : thin ? c.dist : Infinity;
      if (d < maxDist && (!best || d < best.distance)) best = { id: c.o.id, distance: d, point: hit ? hit.point : ray.at(c.dist, new THREE.Vector3()) };
    }
    return best;
  }
  function pickKnob(ray) {
    if (!selGroup.visible || !knob.visible) return false;
    const c = knob.getWorldPosition(new THREE.Vector3()), r = knob.scale.x * 2.2;
    return ray.distanceSqToPoint(c) < r * r;
  }
  /** angle (degrees) for the selected item so its front points at where the ray meets its floor plane */
  function turnTo(ray, id) {
    const o = get(id); if (!o) return null;
    const y = o.root.position.y + o.def.lo[2] * FT * (o.p.s || 1);
    if (Math.abs(ray.direction.y) < 1e-4) return null;
    const t = (y - ray.origin.y) / ray.direction.y; if (t <= 0) return null;
    const p = ray.at(t, new THREE.Vector3()), f = engine.toFeet(p);
    return Math.atan2(f[0] - o.p.at[0], -(f[1] - o.p.at[1])) / RAD;
  }

  /* small pictures of spec pieces, drawn here (the packed sprite only holds the packed catalogue) */
  const thumbs = new Map();
  let thumbRig = null;
  function thumb(id, size = 168) {
    if (catalog[id] && catalog[id].base) return thumb(catalog[id].base, size);
    if (thumbs.has(id)) return thumbs.get(id);
    const job = Promise.resolve(proto(id)).then((pr) => new Promise((done) => requestAnimationFrame(() => {
      if (!thumbRig) {
        const scene = new THREE.Scene(); scene.background = new THREE.Color(0xdedcd5);
        scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 2.1));
        const key = new THREE.DirectionalLight(0xfff4e0, 2.4); key.position.set(2.5, 5, 4); scene.add(key);
        thumbRig = { scene, cam: new THREE.PerspectiveCamera(28, 1, 0.05, 80), target: new THREE.WebGLRenderTarget(size * 2, size * 2, { samples: 4 }), holder: new THREE.Group(),
          floor: new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xcfccc3 })) };
        scene.add(thumbRig.holder, thumbRig.floor);
      }
      const R = thumbRig, mats = [], spec = pr.def.spec || {};
      R.holder.clear();
      for (const prim of pr.prims) {
        const col = (q) => (HEX.test((spec.colours || {})[q] || q) ? ((spec.colours || {})[q] || q) : '#b9b3a8'), c = col(prim.slot), [rough, metal] = SPEC_MATS[prim.mat] || SPEC_MATS.matte;
        let map = null; if (prim.pat && kit.pattern) { try { map = patternFor(prim.pat, (prim.cols || []).map(col), prim.seed || 1); } catch (e) { /* plain */ } }
        if (prim.k === 'house') { const s = api.finishOf(prim.part), g = prim.part.kind === 'glass', m = prim.part.kind === 'emit' ? new THREE.MeshBasicMaterial({ color: 0xfff2dd }) : new THREE.MeshStandardMaterial({ roughness: s.rough, metalness: s.metal * 0.5, side: THREE.DoubleSide, transparent: g, opacity: g ? 0.3 : 1 }); m.color.setRGB(s.color[0], s.color[1], s.color[2]); if (s.maps && s.maps.col) m.map = house.texture('tex/' + s.maps.col, { srgb: true, repeat: s.repeat }); mats.push(m); R.holder.add(new THREE.Mesh(prim.geo, m)); continue; }
        const m = prim.mat === 'glow' ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshStandardMaterial({ color: map ? 0xffffff : c, map, roughness: rough, metalness: metal * 0.5, side: THREE.DoubleSide, transparent: prim.mat === 'glass', opacity: prim.mat === 'glass' ? 0.3 : 1 });
        mats.push(m); R.holder.add(new THREE.Mesh(prim.geo, m));
      }
      const d = pr.def, cx = (d.lo[0] + d.hi[0]) / 2 * FT, cy = (d.lo[2] + d.hi[2]) / 2 * FT, cz = -(d.lo[1] + d.hi[1]) / 2 * FT;
      const r = Math.max(0.12, Math.hypot(d.hi[0] - d.lo[0], d.hi[1] - d.lo[1], d.hi[2] - d.lo[2]) * FT / 2);
      const dist = r / Math.sin(14 * RAD) * 1.04, dir = d.attach === 'wall' ? new THREE.Vector3(0.45, 0.2, 1) : d.attach === 'ceiling' ? new THREE.Vector3(0.6, -0.12, 1) : new THREE.Vector3(0.62, 0.48, 1);
      R.cam.position.set(cx, cy, cz).addScaledVector(dir.normalize(), dist); R.cam.lookAt(cx, cy, cz); R.cam.updateMatrixWorld();
      R.floor.visible = d.attach === 'floor'; R.floor.position.set(cx, d.lo[2] * FT - 0.004, cz); R.floor.scale.setScalar(r * 1.25);
      const renderer = engine.renderer, old = renderer.getRenderTarget(), n = size * 2;
      renderer.setRenderTarget(R.target); renderer.render(R.scene, R.cam);
      const px = new Uint8Array(n * n * 4); renderer.readRenderTargetPixels(R.target, 0, 0, n, n, px);
      renderer.setRenderTarget(old); for (const m of mats) m.dispose(); R.holder.clear();
      const big = document.createElement('canvas'); big.width = big.height = n;
      const img = new ImageData(n, n), lut = new Uint8Array(256); for (let i = 0; i < 256; i++) lut[i] = Math.round(255 * Math.pow(i / 255, 1 / 2.2));
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = ((n - 1 - y) * n + x) * 4, b = (y * n + x) * 4; img.data[b] = lut[px[a]]; img.data[b + 1] = lut[px[a + 1]]; img.data[b + 2] = lut[px[a + 2]]; img.data[b + 3] = 255; }
      big.getContext('2d').putImageData(img, 0, 0);
      const c = document.createElement('canvas'); c.width = c.height = size; c.getContext('2d').drawImage(big, 0, 0, size, size);
      engine.invalidate();
      done(c.toDataURL('image/webp', 0.82));
    })));
    thumbs.set(id, job); job.catch(() => thumbs.delete(id));
    return job;
  }

  const api = {
    catalog, placed, get, built, finishOf: (part) => part.spec, group, proto, knowTop, roomOf, overlaps, measure, showMeasure, locate, pick, pickKnob, turnTo, setContactTexture, fmtFeet,
    onChange(fn) { onChange = fn; }, overlapsAt, corners, levelAt, surfaceHit,
    /** add or replace a catalogue entry made from a spec ('kit:<id>' or 'my:<id>') */
    register(id, def) { catalog[id] = def; protos.delete(id); for (const k of Object.keys(catalog)) if (k.startsWith(id + '*')) delete catalog[k]; },
    /** the catalogue entry of an id, made on the spot for a piece in other proportions; null when unknown */
    ensure,
    thumb,
    setReflections(k) { reflK = k; for (const o of placed.values()) for (const m of o.materials) if (m.envMap) m.envMapIntensity = (m.userData.env0 ?? (m.userData.env0 = m.envMapIntensity)) * k; },
    providePack(name, promise) { packs.set(name, promise); },
    /** the colour every recolourable part has now, by the part's name: {Upholstery: '#3f5a2c'} */
    colours(p, def) {
      const out = {}, tint = p.tint || {};
      for (const [slot, label] of Object.entries(def.tints || {})) {
        let hex = HEX.test(tint[slot] || '') ? tint[slot] : null;
        if (!hex && def.spec) { const c = (def.spec.colours || {})[slot] || slot; hex = HEX.test(c) ? c : null; }
        if (!hex && def.src === 'built') { const part = built.info.get(def.base || p.item).parts.find((q) => built.info.get(def.base || p.item).slots.get(q.sid) === slot), c = part && api.finishOf(part); if (c) hex = '#' + new THREE.Color().setRGB(c.color[0], c.color[1], c.color[2]).getHexString(); }
        if (!hex && mats[slot] && Array.isArray(mats[slot].color)) hex = '#' + new THREE.Color().setRGB(mats[slot].color[0], mats[slot].color[1], mats[slot].color[2]).getHexString();
        if (hex) out[label && !(label in out) ? label : slot] = hex.toLowerCase();
      }
      return out;
    },
    /** lamp groups that have at least one placed lamp */
    lampGroups() { const s = new Set(); for (const o of placed.values()) if (o.def.lamp && o.room) s.add(o.room.group); return s; },
    /** a temporary object while dragging from the tray */
    put(id, p) { if (!ensure(p.item)) return; if (placed.has(id)) api.preview(id, p); else { placed.set(id, create(id, p)); refresh(); } },
    remove(id) { const o = placed.get(id); if (o) { dispose(o); placed.delete(id); refresh(); updateSelection(); } },
    /** make the scene match a Map id -> placement */
    sync(map) {
      stillP = new Map(); out = map.out || new Set();
      const off = built.goneIn(map), own = new Map();
      if (built.size) {
        const all = map; map = new Map();
        for (const [id, p] of all) if (built.still(id, p)) { stillP.set(id, p); for (const part of built.info.get(id).parts) { const slot = built.info.get(id).slots.get(part.sid); if (slot && HEX.test(p.tint[slot] || '')) own.set(part, p.tint[slot]); } } else map.set(id, p);
      }
      if (api.recess) house.followCuts(api.recess.list(map)); house.follow(off); if (house.show(off, holesIn(off, map))) engine.invalidate(true); if (api.ownColours) api.ownColours(own);
      for (const [id, o] of placed) if (!map.has(id) || map.get(id).item !== o.p.item) { dispose(o); placed.delete(id); }
      for (const [id, p] of map) {
        if (!ensure(p.item)) continue; // a piece this page does not know (newer page, lost spec): kept in the design, not shown
        const o = placed.get(id);
        if (!o) placed.set(id, create(id, p));
        else { o.p = { ...p, at: p.at.slice(), tint: { ...(p.tint || {}) } }; place(o); if (o.ready) paint(o); }
      }
      if (selected && !get(selected)) selected = null;
      refresh(); updateSelection();
    },
    /** live change of one placed item (dragging); nothing is recorded */
    preview(id, p) {
      let o = placed.get(id);
      if (built.placements.has(id) && get(id)) { // lifted from its built place, or put back into it
        const still = built.still(id, p), n = built.numOf(id);
        if (still && o) { dispose(o); placed.delete(id); } else if (!still && !o) { o = create(id, p); placed.set(id, o); }
        const off = new Set([...built.goneIn(new Map([...placed].map(([k, q]) => [k, q.p]))), ...[...out].map((k) => built.numOf(k))]); if (still) off.delete(n); else off.add(n);
        house.follow(off); if (house.show(off, holesIn(off, new Map([...placed].map(([k, q]) => [k, q.p]))))) engine.invalidate(true);
        if (still) { refresh(); updateSelection(); return; }
      }
      if (!o) return;
      o.p = { ...p, at: p.at.slice(), tint: { ...(p.tint || {}) } }; place(o); if (o.ready) paint(o);
      refresh(); updateSelection();
    },
    whenReady() { return Promise.all([...placed.values()].map((o) => o.loading)); },
    select(id) { selected = id && get(id) ? id : null; updateSelection(); engine.invalidate(); },
    get selected() { return selected; },
    hover(id) {
      if (id === hovered) return;
      for (const [k, v] of [[hovered, 0], [id, 0.16]]) { const o = k && get(k); if (o && o.stub) house.setHighlight(built.info.get(k).parts, v * 3); else if (o) o.uniforms.uSel.value = v; }
      hovered = id; engine.invalidate();
    },
    /** pieces made of house triangles follow a new finish */
    repaint() { for (const o of placed.values()) if (o.ready && o.def.src === 'built') paint(o); },
    setCutaway(mode) { cutaway = mode; for (const o of placed.values()) place(o); refresh(); updateSelection(); },
    /** world point above an item, for the floating toolbar */
    anchor(id) {
      const o = get(id); if (!o) return null;
      const s = o.p.s || 1, d = o.def;
      return new THREE.Vector3((d.lo[0] + d.hi[0]) / 2 * FT * s, d.hi[2] * FT * s, -(d.lo[1] + d.hi[1]) / 2 * FT * s).applyMatrix4(new THREE.Matrix4().compose(o.root.position, o.root.quaternion, new THREE.Vector3(1, 1, 1)));
    },
    get spinning() { return anySpin; },
    count() { let tris = 0; for (const o of placed.values()) if (o.root.visible) tris += o.def.tris; return { items: placed.size, tris }; },
  };
  return api;
}
