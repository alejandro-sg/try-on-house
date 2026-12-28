/* Sun by date and hour, sky, horizon, lamp groups, realtime lamps of items, exposure. */
import * as THREE from 'three';
import { FT, toThree, sunPosition, lightState, sunDirection } from './lit.js';
import { N_POINT, N_SPOT, lightGroups } from './house.js';
import { INK_GLSL, inkU } from './ink.js';

const smooth = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const LAMP_CD = 3.4e-4; // lumens -> intensity in the units of the bake (calibrated against the recessed cans)

export const GROUP_LABELS = {}; // lamp group -> its name, filled from the house

export function lampTint(kelvin, warmth) {
  const t = (3000 - kelvin) / 800 + (warmth - 0.5) * 3.2;
  return [1, Math.max(0.6, Math.min(1, 0.94 - 0.107 * t)), Math.max(0.3, Math.min(1.08, 0.86 - 0.267 * t))];
}

function treeLineTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 128;
  const g = c.getContext('2d');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#fff';
  for (let pass = 0; pass < 2; pass++) for (let x = -20; x < 2068;) {
    const w = 18 + rnd() * 46, h = 30 + rnd() * (pass ? 52 : 78);
    for (const dx of [0, 2048, -2048]) {
      g.beginPath(); g.ellipse(x + dx + w / 2, 128 - h * 0.55, w * 0.62, h * 0.5, 0, 0, 7); g.fill();
      for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(x + dx + rnd() * w, 128 - h * (0.55 + rnd() * 0.5), 5 + rnd() * 9, 0, 7); g.fill(); }
      g.fillRect(x + dx - 4, 128 - h * 0.4, w + 8, h * 0.4);
    }
    x += w * (0.55 + rnd() * 0.5);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(4, 1);
  return t;
}

export function createLight(engine, house, { mapSize = 2048 } = {}) {
  const { scene, renderer } = engine, manifest = house.manifest, L = manifest.lighting;
  const groups = house.groupNames; Object.assign(GROUP_LABELS, manifest.groupLabels);
  const yardAt = [(manifest.yard[0][0] + manifest.yard[2][0]) / 2, (manifest.yard[0][1] + manifest.yard[2][1]) / 2];
  const state = { month: 7, day: 15, hour: 10.33, warmth: 0.5, auto: false, lamps: Object.fromEntries(groups.map((g) => [g, { on: false, level: 1 }])) };
  let st = lightState(manifest, 180, 55), sources = [], exposure = L.exposure.exterior, exposureTarget = exposure, firstExposure = true, reflect = null;
  const listeners = [];

  /* sun */
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.castShadow = true; sun.shadow.mapSize.set(mapSize, mapSize);
  const c = toThree([...yardAt, 8]), R = Math.max(62, Math.hypot(manifest.yard[2][0] - manifest.yard[0][0], manifest.yard[2][1] - manifest.yard[0][1]) * 0.5 + 6) * FT;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 140 });
  sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02; sun.shadow.radius = 1.6;
  sun.target.position.copy(c);
  scene.add(sun, sun.target);

  /* sky */
  const u = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uZenith: { value: new THREE.Vector3() }, uHorizon: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
    uDisc: { value: new THREE.Vector3() }, uGround: { value: new THREE.Vector3() }, uStars: { value: 0 }, uAt: { value: new THREE.Vector3() }, ...inkU };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 48, 24), new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `layout(location = 1) out highp vec4 gData; uniform vec3 uAt; ${INK_GLSL}
      uniform vec3 uSun, uZenith, uHorizon, uGlow, uDisc, uGround; uniform float uStars; varying vec3 vDir;
      float hash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
      void main(){
        vec3 d = normalize( vDir ); float h = d.y;
        vec3 c = mix( uHorizon, uZenith, pow( clamp( h, 0.0, 1.0 ), 0.42 ) );
        float s = max( dot( d, uSun ), 0.0 );
        c += uGlow * ( pow( s, 6.0 ) * 0.22 + pow( s, 48.0 ) * 0.5 ) * smoothstep( -0.12, 0.05, h );
        c += uDisc * smoothstep( 0.99965, 0.9998, s );
        float starry = 0.0; if ( uStars > 0.0 && h > 0.0 ) {
          // small round points: one candidate per cell of a coarse grid, placed off-centre, edge softened by a pixel
          vec3 p = d * 150.0, ip = floor( p ); float r = hash( ip );
          vec3 sc = ip + 0.5 + ( vec3( hash( ip + 1.3 ), hash( ip + 2.1 ), hash( ip + 4.7 ) ) - 0.5 ) * 0.5;
          float sd = length( p - sc ), sr = 0.05 + 0.07 * hash( ip + 3.7 ), aa = max( fwidth( sd ), 0.012 );
          float star = step( 0.972, r ) * ( 0.45 + 0.55 * hash( ip + 5.9 ) ) * ( 1.0 - smoothstep( sr - aa * 0.5, sr + aa, sd ) );
          starry = star * uStars; c += mix( vec3( 1.0, 0.93, 0.82 ), vec3( 0.82, 0.9, 1.0 ), hash( ip + 7.1 ) ) * star * uStars * smoothstep( 0.02, 0.3, h );
        }
        if ( h < 0.0 ) c = mix( uHorizon, uGround, clamp( -h * 9.0, 0.0, 1.0 ) );
        gl_FragColor = vec4( c, smoothstep( 0.1, 0.5, starry ) ); gData = vec4( 0.5, 0.5, 0.0, inkPool( uAt + d * 34.0, uAll ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false; sky.renderOrder = -10;
  sky.onBeforeRender = (r, s, camera) => { camera.getWorldPosition(sky.position); u.uAt.value.copy(sky.position); sky.updateMatrixWorld(); };
  scene.add(sky);
  scene.fog = new THREE.FogExp2(0xffffff, 0.0052);

  /* far tree line, no houses */
  const trees = new THREE.Mesh(new THREE.CylinderGeometry(69, 69, 13, 96, 1, true), new THREE.MeshBasicMaterial({ alphaMap: treeLineTexture(), alphaToCoverage: true, side: THREE.BackSide, alphaTest: 0.35 }));
  trees.position.copy(toThree([...yardAt, manifest.grade])).y += 6.2;
  trees.renderOrder = -5;
  trees.material.onBeforeCompile = (s) => { Object.assign(s.uniforms, inkU); s.vertexShader = 'varying vec3 vInkP;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vInkP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = `varying vec3 vInkP; ${INK_GLSL}\n` + s.fragmentShader.replace('#include <premultiplied_alpha_fragment>', `float r = inkPool( vInkP, uAll ); gl_FragColor.rgb = mix( vec3( 0.62, 0.66, 0.7 ), gl_FragColor.rgb, r ); inkData = vec4( 0.5, 0.5, 201.0 / 255.0, r );
      if ( r < 1.0 ) gl_FragColor.a = inkStrokes( vec2( atan( vInkP.x, vInkP.z ) * 69.0, vInkP.y ), 1.2, 7.0, 0.42 * smoothstep( 7.0, 1.0, vInkP.y ) ) * 0.5;\n#include <premultiplied_alpha_fragment>`); };
  scene.add(trees);

  /* realtime lamps: a fixed pool, so shaders never recompile */
  const points = Array.from({ length: N_POINT }, () => new THREE.PointLight(0xffffff, 0, 6, 2));
  const spots = Array.from({ length: N_SPOT }, () => { const s = new THREE.SpotLight(0xffffff, 0, 6, 1, 0.7, 2); scene.add(s.target); return s; });
  for (const l of [...points, ...spots]) scene.add(l);

  const KEYS = [ // elevation, zenith, horizon (scene-linear at outdoor exposure)
    [-18, [0.0035, 0.006, 0.016], [0.008, 0.012, 0.026]],
    [-8, [0.012, 0.02, 0.06], [0.05, 0.05, 0.085]],
    [-3, [0.05, 0.085, 0.22], [0.42, 0.24, 0.2]],
    [1, [0.1, 0.17, 0.4], [0.95, 0.52, 0.3]],
    [8, [0.11, 0.24, 0.58], [0.86, 0.72, 0.62]],
    [22, [0.09, 0.22, 0.55], [0.66, 0.74, 0.86]],
    [90, [0.08, 0.2, 0.55], [0.64, 0.74, 0.88]],
  ];
  function skyColors(el) {
    let i = 1;
    while (i < KEYS.length - 1 && el > KEYS[i][0]) i++;
    const a = KEYS[i - 1], b = KEYS[i], t = Math.min(1, Math.max(0, (el - a[0]) / (b[0] - a[0])));
    return { zenith: lerp3(a[1], b[1], t), horizon: lerp3(a[2], b[2], t) };
  }

  /* "Lamps come on at dusk": with auto on, every group is lit while the sun is down, at its own dimmer level */
  const DUSK = 2.5;
  const blind = new Set(Object.entries(manifest.lampGroups).filter(([, v]) => !v.rooms.some((id) => /porch|patio/.test(id) || manifest.openings.some((o) => o.rooms.includes(id) && o.rooms.includes('outside')))).map(([k]) => k)); // rooms with no window keep theirs on
  const levelOf = (g) => { const s = state.lamps[g]; if (!s) return 0; return (state.auto ? st.el < DUSK || blind.has(g) : s.on) ? s.level : 0; };
  function lampRGB() {
    const base = lampTint(3000, state.warmth), out = {};
    for (const g of groups) { const v = levelOf(g); out[g] = base.map((c) => c * v); }
    return out;
  }
  function assignLights() {
    const cam = engine.camera.position, ref = engine.view.mode === 'walk' ? cam : engine.view.mode === 'orbit' ? engine.view.orbit.target : toThree([engine.view.plan.cx, engine.view.plan.cy, 4]);
    const here = engine.view.mode === 'walk' ? (() => { const r = house.roomAt(engine.toFeet(cam)); return house.groupOf[r.room] || (r.room === 'outside' ? 'yard' : ''); })() : '';
    const scored = [];
    for (const s of sources) {
      const level = levelOf(s.group);
      if (level <= 0 || s.hidden) continue;
      scored.push({ s, level, score: (s.lm * level * (s.group === here ? 4 : 1)) / (s.pos.distanceToSquared(ref) + 6) });
    }
    scored.sort((a, b) => b.score - a.score);
    let pi = 0, si = 0;
    for (const { s, level } of scored) {
      const col = lampTint(s.k, state.warmth), gi = house.groupIndex(s.group);
      if (s.spot && si < N_SPOT) {
        const l = spots[si]; const ang = Math.min(88, s.spot) * Math.PI / 180;
        l.position.copy(s.pos); l.target.position.copy(s.pos).add(s.dir); l.target.updateMatrixWorld();
        l.angle = ang; l.penumbra = s.spot > 60 ? 0.9 : 0.5; l.distance = s.r * FT * 1.7; l.color.setRGB(col[0], col[1], col[2]);
        l.intensity = s.lm * level * LAMP_CD * Math.min(6, 2 / (1 - Math.cos(ang)));
        lightGroups.uSpotGroup.value[si++] = gi;
      } else if (pi < N_POINT) {
        const l = points[pi];
        l.position.copy(s.pos); l.distance = s.r * FT * 1.7; l.color.setRGB(col[0], col[1], col[2]); l.intensity = s.lm * level * LAMP_CD;
        lightGroups.uPointGroup.value[pi++] = gi;
      }
    }
    for (; pi < N_POINT; pi++) { points[pi].intensity = 0; lightGroups.uPointGroup.value[pi] = -1; }
    for (; si < N_SPOT; si++) { spots[si].intensity = 0; lightGroups.uSpotGroup.value[si] = -1; }
  }
  /* Exposure adapts like an eye: from the baked light around the viewer, with a soft curve so dim rooms still read as dim. */
  const front = { s: [0, -1], n: [0, 1], e: [1, 0], w: [-1, 0] }[manifest.front] || [0, -1], FRONT = [manifest.middle[0] + front[0] * (manifest.size * 0.5 + 12), manifest.middle[1] + front[1] * (manifest.size * 0.5 + 12), 6], day = manifest.rooms.filter((r) => /living|kitchen|dining|bedroom|primary/.test(r.type)).slice(0, 4);
  const indoors = () => day.reduce((s, r) => s + house.ambientAt([r.centre[0], r.centre[1], r.floorZ + 4]), 0) / (day.length || 1);
  function computeExposure() {
    house.setWindowGlow(engine.view.mode === 'walk' && house.roomAt(engine.toFeet(engine.camera.position)).room !== 'outside' ? 0 : 1 - smooth(-7, 1, st.el));
    const v = engine.view, amb = st.skyLevel;
    let A, max = 3.6 + 3.4 * (1 - smooth(-7, 1, st.el)), gain = 1;
    if (v.mode === 'walk') {
      const f = engine.toFeet(engine.camera.position), r = house.roomAt(f);
      A = house.ambientAt(f);
      if (r.room !== "outside") { max = 104; gain = 2.15; }
    } else if (house.cutaway === 'none') A = house.ambientAt(FRONT);
    else { A = house.ambientAt(FRONT); const o = house.openLight.value, I = indoors() + (o.x + o.y + o.z) / 3; A = Math.min(A, Math.max(I * 1.6, A * 0.25)); max = 6; }
    void amb;
    return Math.min(max, Math.max(0.9, 1.1 * gain * Math.pow(0.3 / Math.max(A, 1e-4), 0.9)));
  }
  function apply() {
    const sp = sunPosition(state.month, state.day, state.hour, L.location.lat, L.location.lon);
    st = lightState(manifest, sp.az, sp.el);
    house.setLight(st, lampRGB());
    const dir = sunDirection(manifest, st.az, Math.max(st.el, 1.5));
    sun.position.copy(c).addScaledVector(dir, 60);
    sun.color.setRGB(...st.sun.color); sun.intensity = st.sun.intensity;
    const k = skyColors(st.el);
    u.uSun.value.copy(sunDirection(manifest, st.az, st.el));
    u.uZenith.value.fromArray(k.zenith); u.uHorizon.value.fromArray(k.horizon);
    const up = smooth(-6, 4, st.el);
    u.uGlow.value.fromArray(lerp3([1.0, 0.42, 0.16], [1, 0.95, 0.85], smooth(0, 25, st.el))).multiplyScalar(up * 0.9);
    inkU.uTrue.value.x = 0.25 + 0.45 * smooth(-2, 8, st.el);
    u.uDisc.value.fromArray(st.sun.color).multiplyScalar(smooth(-1, 1, st.el) * 30);
    u.uStars.value = (1 - smooth(-12, -4, st.el)) * 0.42;
    const amb = st.skyLevel + st.sunUp * 1.2;
    u.uGround.value.set(0.09, 0.12, 0.06).multiplyScalar(0.02 + amb * 0.45);
    scene.fog.color.setRGB(k.horizon[0], k.horizon[1], k.horizon[2]);
    scene.fog.density = 0.0045 + 0.004 * (1 - smooth(0, 25, st.el)) * smooth(-10, 2, st.el);
    trees.material.color.setRGB(0.045, 0.07, 0.04).multiplyScalar(0.03 + amb * 0.75).lerp(scene.fog.color, 0.35);
    assignLights();
    exposureTarget = computeExposure();
    if (firstExposure) { exposure = exposureTarget; firstExposure = false; }
    engine.invalidate(true);
    listeners.forEach((f) => f(state, st));
  }
  function setExposure() { const k = Math.min(1, 14 / exposure) / exposure; renderer.toneMappingExposure = exposure; house.setReflections(k); if (reflect) reflect(k); } // in the dark metal has nothing to reflect
  engine.addHook((dt) => {
    if (Math.abs(exposure - exposureTarget) > 0.004) {
      exposure += (exposureTarget - exposure) * Math.min(1, dt * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 30 : 3.2));
      setExposure();
      return true;
    }
    if (renderer.toneMappingExposure !== exposureTarget) { exposure = exposureTarget; setExposure(); return true; }
    return false;
  });
  let lastRef = new THREE.Vector3(1e9, 0, 0);
  engine.on('view', () => {
    const p = engine.camera.position;
    if (p.distanceToSquared(lastRef) > 0.3) { lastRef.copy(p); assignLights(); exposureTarget = computeExposure(); }
  });
  engine.on('mode', () => { lastRef.set(1e9, 0, 0); assignLights(); exposureTarget = computeExposure(); });

  /** hour of sunrise / sunset for the month */
  function sunTimes(month = state.month, day = state.day) {
    const el = (h) => sunPosition(month, day, h, L.location.lat, L.location.lon).el;
    const cross = (a, b) => { for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if ((el(a) < 0) === (el(m) < 0)) a = m; else b = m; } return (a + b) / 2; };
    return { rise: cross(3, 12.5), set: cross(13.5, 23.5) };
  }
  return {
    state, sun, groups,
    get sunState() { return st; },
    get exposure() { return exposure; },
    apply, sunTimes,
    elevation: (h, month = state.month) => sunPosition(month, state.day, h, L.location.lat, L.location.lon),
    onChange(fn) { listeners.push(fn); },
    onReflect(fn) { reflect = fn; },
    setSources(list) { sources = list; assignLights(); engine.invalidate(); },
    refreshLights() { assignLights(); exposureTarget = computeExposure(); },
    levelOf, blind,
    /** true when the sun is low enough for lamps at that hour */
    dusk(hour = state.hour, month = state.month) { return sunPosition(month, state.day, hour, L.location.lat, L.location.lon).el < DUSK; },
    settle() { exposure = exposureTarget = computeExposure(); setExposure(); engine.invalidate(); },
    setShadowSize(n) { sun.shadow.mapSize.set(n, n); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } engine.invalidate(true); },
  };
}
