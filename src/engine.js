/* Renderer, cameras (walk / orbit / plan), collision, render-on-demand loop, picture export. No DOM besides the canvas. */
import * as THREE from 'three';
import { FT, toThree } from './lit.js';
import { createInk, installInk, inkU } from './ink.js';

const EYE = 5.4 * FT, RADIUS = 0.7 * FT;
export const toFeet = (v) => [v.x / FT, -v.z / FT, v.y / FT];

export function createEngine(canvas, { coarse = false, fixedQuality = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // AgX with a little contrast, close to the look of the reference stills
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    `vec3 CustomToneMapping( vec3 color ) {
      vec3 c = AgXToneMapping( color );
      vec3 s = pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
      s = clamp( mix( s, s * s * ( 3.0 - 2.0 * s ), 0.35 ), 0.0, 1.0 );
      return pow( s, vec3( 2.2 ) );
    }`);
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.info.autoReset = false;
  installInk(); const ink = createInk(renderer, { coarse });

  const scene = new THREE.Scene();
  const persp = new THREE.PerspectiveCamera(62, 1, 0.08, 900);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  let camera = persp;
  let house = null, manifest = null;

  const view = {
    mode: 'walk', feet: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 62,
    orbit: { target: toThree([34, 14, 6]), dist: 34, az: 0.9, pol: 1.05, cut: 'none' },
    plan: { cx: 36, cy: 12, span: 110, level: 1 },
  };
  let glide = null, tween = null;
  let held = false, dirty = true, shadowDirty = true, size = { w: 1, h: 1 }, ratioCap = Math.min(window.devicePixelRatio || 1, coarse ? 2 : 2), ratio = ratioCap;
  const hooks = [], listeners = { view: [], mode: [], quality: [] };
  const emit = (n, ...a) => listeners[n].forEach((f) => f(...a));
  const stats = { calls: 0, triangles: 0, ms: 0, shadowCalls: 0, frames: 0 };

  /* ---------- world queries ---------- */
  const ray = new THREE.Ray(), sphere = new THREE.Vector3(), closest = {};
  function gradeAt(x) { // feet
    const gp = manifest.gradeProfile;
    if (x <= gp[0][0]) return gp[0][1];
    for (let i = 1; i < gp.length; i++) if (x <= gp[i][0]) { const t = (x - gp[i - 1][0]) / (gp[i][0] - gp[i - 1][0]); return gp[i - 1][1] + t * (gp[i][1] - gp[i - 1][1]); }
    return gp[gp.length - 1][1];
  }
  function floorAt(x, z, y) {
    ray.origin.set(x, y + 0.65, z); ray.direction.set(0, -1, 0);
    const hit = house.collide.first(ray);
    const g = gradeAt(x / FT) * FT;
    if (hit && hit.point.y > g - 0.3) return hit.point.y;
    return g;
  }
  function resolve(p) {
    let pushed = false;
    for (const h of [0.78, 1.15, 1.55]) {
      sphere.set(p.x, p.y + h, p.z);
      for (let i = 0; i < 3; i++) {
        const hit = house.collide.closest(sphere, closest, RADIUS);
        if (!hit || hit.distance >= RADIUS) break;
        const dx = sphere.x - hit.point.x, dz = sphere.z - hit.point.z, flat = Math.hypot(dx, dz);
        if (flat < 1e-5) break;
        const need = Math.sqrt(Math.max(0, RADIUS * RADIUS - (sphere.y - hit.point.y) ** 2)) - flat;
        if (need <= 0.0005) break;
        p.x += (dx / flat) * need; p.z += (dz / flat) * need;
        sphere.x = p.x; sphere.z = p.z; pushed = true;
      }
    }
    return pushed;
  }
  function walkBy(dx, dz) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
    for (let i = 0; i < steps; i++) {
      view.feet.x += dx / steps; view.feet.z += dz / steps;
      resolve(view.feet);
      view.feet.y = floorAt(view.feet.x, view.feet.z, view.feet.y);
    }
  }
  function clearSpot(p) {
    const q = new THREE.Vector3();
    for (let r = 0; r <= 1.8; r += 0.15) for (let a = 0; a < 6.28; a += r ? 0.5 : 7) {
      q.set(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r);
      q.y = floorAt(q.x, q.z, p.y);
      if (Math.abs(q.y - p.y) < 0.35 && !resolve(q.clone())) return q;
    }
    return p;
  }

  /* ---------- cameras ---------- */
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  function aim() {
    if (view.mode === 'walk') {
      camera = persp;
      persp.fov = view.fov;
      persp.position.set(view.feet.x, view.feet.y + EYE, view.feet.z);
      persp.quaternion.setFromEuler(euler.set(view.pitch, view.yaw, 0));
    } else if (view.mode === 'orbit') {
      camera = persp;
      const o = view.orbit;
      persp.fov = 42;
      persp.position.set(o.target.x + o.dist * Math.sin(o.pol) * Math.sin(o.az), o.target.y + o.dist * Math.cos(o.pol), o.target.z + o.dist * Math.sin(o.pol) * Math.cos(o.az));
      persp.lookAt(o.target);
    } else {
      camera = ortho;
      const p = view.plan, a = size.w / size.h, hw = (p.span * FT) / 2, hh = hw / a;
      ortho.left = -hw; ortho.right = hw; ortho.top = hh; ortho.bottom = -hh;
      ortho.position.set(p.cx * FT, 60, -p.cy * FT);
      ortho.up.set(0, 0, -1);
      ortho.lookAt(p.cx * FT, 0, -p.cy * FT);
    }
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function setMode(mode, opts = {}) {
    if (opts.cut) view.orbit.cut = opts.cut;
    if (opts.level !== undefined) view.plan.level = opts.level;
    const changed = mode !== view.mode;
    if (mode === 'walk' && changed && view.mode === 'orbit' && !opts.keep) {
      // step back in where the orbit was looking
    }
    view.mode = mode; glide = null; tween = null;
    const cut = mode === 'orbit' ? view.orbit.cut : mode === 'plan' ? (view.plan.level === 1 ? 'ground' : view.plan.level === 2 ? 'upper' : 'none') : 'none';
    house.setCutaway(cut);
    aim(); invalidate(true);
    emit('mode', view.mode, cut);
    emit('view');
  }
  function standAt(eyeFeet, lookFeet) {
    const eye = toThree(eyeFeet);
    view.feet.set(eye.x, eye.y - EYE, eye.z);
    view.feet.y = floorAt(view.feet.x, view.feet.z, view.feet.y);
    view.feet.copy(clearSpot(view.feet));
    if (lookFeet) {
      const d = toThree(lookFeet).sub(new THREE.Vector3(view.feet.x, view.feet.y + EYE, view.feet.z));
      view.yaw = Math.atan2(-d.x, -d.z); view.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    }
  }
  /** jump to a viewpoint {eye, look} in feet */
  function jump(spot) {
    view.fov = 62;
    if (view.mode !== 'walk') { view.mode = 'walk'; house.setCutaway('none'); emit('mode', 'walk', 'none'); }
    glide = null; tween = null;
    const tall = !spot.level && spot.name === 'Front' && camera.aspect < 0.8, back = tall ? Math.min(2.3, 1.1 / camera.aspect) : 1; if (tall) view.fov = 74; // a tall screen sees less of the front, so stand farther off and look wider
    standAt(back === 1 ? spot.eye : [spot.look[0] + (spot.eye[0] - spot.look[0]) * back, spot.look[1] + (spot.eye[1] - spot.look[1]) * back, spot.eye[2]], spot.look);
    aim(); invalidate(true); emit('view');
  }
  function walkTo(point) { // three space point on a floor
    glide = { x: point.x, z: point.z, y: point.y, stuck: 0 };
    invalidate();
  }
  function stepForward(m) {
    if (view.mode !== 'walk') return;
    walkTo({ x: view.feet.x - Math.sin(view.yaw) * m * FT * 3, y: view.feet.y, z: view.feet.z - Math.cos(view.yaw) * m * FT * 3 });
  }
  function look(dx, dy) {
    if (view.mode === 'walk') {
      const k = (view.fov / 62) * 0.0042;
      view.yaw += dx * k; view.pitch = Math.max(-1.45, Math.min(1.45, view.pitch + dy * k));
    } else if (view.mode === 'orbit') {
      view.orbit.az -= dx * 0.006; view.orbit.pol = Math.max(0.12, Math.min(1.5, view.orbit.pol - dy * 0.005));
    } else pan(dx, dy);
    aim(); invalidate(); emit('view');
  }
  function pan(dx, dy) {
    if (view.mode === 'plan') {
      const k = view.plan.span / size.w;
      view.plan.cx = Math.max(manifest.yard[0][0], Math.min(manifest.yard[2][0], view.plan.cx - dx * k)); view.plan.cy = Math.max(manifest.yard[0][1], Math.min(manifest.yard[2][1], view.plan.cy + dy * k));
    } else if (view.mode === 'orbit') {
      const o = view.orbit, k = o.dist * 0.0014;
      const right = new THREE.Vector3().setFromMatrixColumn(persp.matrixWorld, 0), fwd = new THREE.Vector3(-Math.sin(o.az), 0, -Math.cos(o.az));
      o.target.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k);
      const [a, , b] = manifest.yard; o.target.x = Math.max(a[0] * FT, Math.min(b[0] * FT, o.target.x)); o.target.z = Math.max(-b[1] * FT, Math.min(-a[1] * FT, o.target.z));
    }
    aim(); invalidate(); emit('view');
  }
  function zoom(f) { // f > 1 zooms in
    if (view.mode === 'walk') view.fov = Math.max(28, Math.min(80, view.fov / f));
    else if (view.mode === 'orbit') view.orbit.dist = Math.max(5, Math.min(70, view.orbit.dist / f));
    else view.plan.span = Math.max(18, Math.min(Math.max(170, manifest.size * 2.6), view.plan.span / f));
    aim(); invalidate(); emit('view');
  }
  const keys = new Set();
  function setKey(code, down) { if (down) keys.add(code); else keys.delete(code); if (down) invalidate(); }
  let stick = null;
  function setStick(v) { stick = v; if (v) invalidate(); }

  /* ---------- loop ---------- */
  let last = performance.now(), slow = 0, fast = 0;
  function invalidate(shadows = false) { dirty = true; if (shadows) shadowDirty = true; }
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    let moving = false;
    if (view.mode === 'walk' && house) {
      const turn = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
      let f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      let s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      let t = turn;
      if (stick) { f += -stick.y; t += -stick.x * 0.9; }
      if (f || s || t) {
        glide = null;
        view.yaw += t * 1.7 * dt;
        const sp = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.6 : 1.5) * dt;
        const sin = Math.sin(view.yaw), cos = Math.cos(view.yaw);
        walkBy((-sin * f + cos * s) * sp, (-cos * f - sin * s) * sp);
        moving = true;
      }
      if (glide) {
        const dx = glide.x - view.feet.x, dz = glide.z - view.feet.z, d = Math.hypot(dx, dz), stepLen = Math.min(d, 3.2 * dt);
        if (d < 0.05 || glide.stuck > 12) glide = null;
        else {
          const bx = view.feet.x, bz = view.feet.z;
          walkBy((dx / d) * stepLen, (dz / d) * stepLen);
          if (Math.hypot(view.feet.x - bx, view.feet.z - bz) < stepLen * 0.25) glide.stuck++; else glide.stuck = 0;
          moving = true;
        }
      }
    } else if (house) {
      const dx = (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0) - (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0);
      const dy = (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0);
      if (dx || dy) { if (view.mode === 'orbit') look(dx * 220 * dt, dy * 160 * dt); else pan(dx * 500 * dt, dy * 500 * dt); moving = true; }
    }
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      tween.step(tween.t * tween.t * (3 - 2 * tween.t));
      if (tween.t >= 1) tween = null;
      moving = true;
    }
    if (moving) { aim(); dirty = true; emit('view'); }
    if (!api.manual) for (const h of hooks) if (h(dt, now)) dirty = true;
    if (!dirty || !house || held) return;
    dirty = false;
    house.flush();
    if (shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
    const t0 = performance.now();
    renderer.info.reset();
    ink.draw(scene, camera);
    stats.calls = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles; stats.ms = performance.now() - t0; stats.frames++;
    // automatic quality: sustained slow frames lower the pixel ratio, sustained fast ones restore it
    if (!fixedQuality && moving) {
      const ms = dt * 1000;
      if (ms > 30) { slow++; fast = 0; } else if (ms < 19) { fast++; slow = Math.max(0, slow - 1); }
      if (slow > 25 && ratio > 0.75) { ratio = Math.max(0.75, ratio - 0.25); slow = 0; applySize(); emit('quality', ratio); }
      else if (fast > 240 && ratio < ratioCap) { ratio = Math.min(ratioCap, ratio + 0.25); fast = 0; applySize(); emit('quality', ratio); }
    }
  }
  function applySize() { renderer.setPixelRatio(ratio); renderer.setSize(size.w, size.h, false); aim(); dirty = true; }
  function resize(w, h) { size = { w: Math.max(1, w), h: Math.max(1, h) }; applySize(); emit('view'); }

  const ndc = new THREE.Vector2(), rc = new THREE.Raycaster(), pv = new THREE.Vector3();
  const api = {
    renderer, scene, view, stats, toFeet, ink,
    get camera() { return camera; },
    get size() { return size; },
    get dirty() { return dirty; },
    attach(h) {
      house = h; manifest = h.manifest; scene.add(h.group); const [mx, my] = manifest.middle, k = manifest.size;
      view.orbit.target.copy(toThree([mx, my, manifest.two ? 9 : 4])); view.orbit.dist = Math.max(20, Math.min(60, k * 0.46)); view.orbit.az = { s: 0.6, e: 2.1, n: 3.7, w: -0.95 }[manifest.front] || 0.6; Object.assign(view.plan, { cx: mx, cy: my, span: k * 1.5 });
    },
    on(name, fn) { listeners[name].push(fn); },
    addHook(fn) { hooks.push(fn); },
    invalidate, resize, setMode, jump, stepForward, walkTo, look, pan, zoom, setKey, setStick, standAt, aim, gradeAt, floorAt,
    clearKeys() { keys.clear(); },
    start() { requestAnimationFrame(frame); },
    prepare() { house.flush(); return ink.prepare(scene, camera); },
    manual: false, tick(dt) { for (const h of hooks) if (h(dt, performance.now())) dirty = true; }, // tests step the time themselves
    /** ray through a point of the canvas (client coordinates) */
    ray(cx, cy) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, camera);
      return rc.ray;
    },
    /** client coordinates of a world point, or null when behind the camera */
    project(p) {
      pv.copy(p).project(camera);
      if (pv.z > 1 || pv.z < -1) return null;
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (pv.x * 0.5 + 0.5) * r.width, y: r.top + (-pv.y * 0.5 + 0.5) * r.height };
    },
    /** feet position and facing of the viewer, for placing new things */
    viewer() {
      if (view.mode === 'walk') return { at: toFeet(view.feet), dir: [-Math.sin(view.yaw), Math.cos(view.yaw)] , eye: toFeet(persp.position) };
      return null;
    },
    isInside() {
      if (view.mode !== 'walk') return false;
      return house.roomAt(toFeet(persp.position)).room !== 'outside';
    },
    tweenTo(dur, step) { tween = { t: 0, dur, step }; invalidate(); },
    /** PNG blob of the current view at `scale` times the CSS size */
    async picture(scale = 2) {
      const max = renderer.capabilities.maxTextureSize, k = Math.min(scale, 4096 / size.w, max / size.w);
      renderer.setPixelRatio(k); renderer.setSize(size.w, size.h, false);
      house.flush(); ink.draw(scene, camera);
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
      applySize(); ink.draw(scene, camera);
      return blob;
    },
    /** draw the scene now, in this task (the caller may read the canvas right after) */
    /** stop drawing frames while the scene is borrowed for a picture */
    hold(v) { held = !!v; if (!held) dirty = true; },
    renderNow() { house.flush(); renderer.shadowMap.needsUpdate = true; ink.draw(scene, camera); dirty = true; shadowDirty = true; },
    /** the current view on a 2D canvas at most maxW wide; synchronous, so a scene changed and restored in one task never shows */
    still(maxW = 1024, maxH = 768) { // the AI looks at the real house, not at the drawing
      const a = inkU.uAll.value, was = a.w; a.w = 1e4; api.renderNow(); a.w = was;
      const k = Math.min(1, maxW / canvas.width, maxH / canvas.height), c = document.createElement('canvas');
      c.width = Math.max(2, Math.round(canvas.width * k)); c.height = Math.max(2, Math.round(canvas.height * k));
      c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
      return c;
    },

    thumbnail(w = 200, h = 130) {
      house.flush(); ink.draw(scene, camera);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const s = Math.max(w / canvas.width, h / canvas.height), sw = w / s, sh = h / s;
      c.getContext('2d').drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, 0, 0, w, h);
      let q = 0.72, url = c.toDataURL('image/jpeg', q);
      while (url.length > 24000 && q > 0.3) { q -= 0.12; url = c.toDataURL('image/jpeg', q); }
      return url;
    },
  };
  return api;
}
