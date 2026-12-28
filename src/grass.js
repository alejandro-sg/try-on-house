/* Grass blades near the viewer: one scrolling patch of single-triangle blades, drawn only where the lawn is,
   coloured and sized by the chosen lawn finish. */
import * as THREE from 'three';
import { FT } from './lit.js';
import { MASKED_LIGHTS, MASK_PARS, lightGroups } from './house.js';
import { inkU } from './ink.js';

const SIZE = 9, COUNT = 90000; // metres across, blades

export function createGrass(engine, house) {
  const m = house.manifest;
  // where the lawn is: looked up from straight above, 1 ft cells
  const X0 = Math.floor(m.yard[0][0]) - 2, Y0 = Math.floor(m.yard[0][1]) - 2, W = Math.ceil((m.yard[2][0] - X0 + 2) / 4) * 4, H = Math.ceil(m.yard[2][1] - Y0) + 2;
  const mask = new Uint8Array(W * H);
  const tex = new THREE.DataTexture(mask, W, H, THREE.RedFormat); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  let row = 0;
  function fillRows(ms) {
    const t0 = performance.now();
    while (row < H && performance.now() - t0 < ms) {
      for (let i = 0; i < W; i++) {
        ray.origin.set((X0 + i + 0.5) * FT, 12, -(Y0 + row + 0.5) * FT);
        const h = house.pick(ray);
        mask[row * W + i] = h && h.part.sid === 'lawn' ? 255 : 0;
      }
      row++;
    }
    tex.needsUpdate = true; engine.invalidate();
    if (row < H) setTimeout(() => fillRows(6), 30);
  }

  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pos = new Float32Array(COUNT * 9), off = new Float32Array(COUNT * 9), tone = new Float32Array(COUNT * 6);
  for (let i = 0; i < COUNT; i++) {
    const x = rnd() * SIZE, z = rnd() * SIZE, a = rnd() * 6.283, w = 0.0035 + rnd() * 0.004, h = 0.028 + rnd() * rnd() * 0.05, lean = (rnd() - 0.3) * 0.035, la = rnd() * 6.283, t = rnd();
    const dx = Math.cos(a) * w, dz = Math.sin(a) * w;
    for (let k = 0; k < 3; k++) { pos[i * 9 + k * 3] = x; pos[i * 9 + k * 3 + 1] = 0; pos[i * 9 + k * 3 + 2] = z; tone[i * 6 + k * 2] = t; tone[i * 6 + k * 2 + 1] = k === 2 ? 1 : 0; }
    off.set([-dx, 0, -dz, dx, 0, dz, Math.cos(la) * lean, h, Math.sin(la) * lean], i * 9);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aOff', new THREE.BufferAttribute(off, 3));
  geo.setAttribute('aTone', new THREE.BufferAttribute(tone, 2));
  const gp = m.gradeProfile.slice(0, 6);
  const uniforms = {
    uCam: { value: new THREE.Vector3() }, tMask: { value: tex }, uMask: { value: new THREE.Vector4(X0 * FT, Y0 * FT, W * FT, H * FT) },
    uGx: { value: gp.map((p) => p[0] * FT) }, uGy: { value: gp.map((p) => p[1] * FT) }, uTall: { value: 1 }, uAmb: { value: new THREE.Vector3() }, uGroup: { value: house.groupIndex('yard') }, uPool: { value: new THREE.Vector4(0, 0, 0, -1) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a6a2a, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lightGroups, uniforms, inkU);
    shader.vertexShader = `uniform vec4 uPool, uAll; attribute vec3 aOff; attribute vec2 aTone; uniform vec3 uCam; uniform sampler2D tMask; uniform vec4 uMask; uniform float uGx[${gp.length}]; uniform float uGy[${gp.length}]; uniform float uTall; varying vec2 vTone;
      float gradeY( float x ) { float y = uGy[0]; for ( int i = 1; i < ${gp.length}; i++ ) { if ( x > uGx[i - 1] ) y = mix( uGy[i - 1], uGy[i], clamp( ( x - uGx[i - 1] ) / ( uGx[i] - uGx[i - 1] ), 0.0, 1.0 ) ); } return y; }\n` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
      .replace('#include <begin_vertex>', `vec2 w = mod( position.xz - uCam.xz + ${(SIZE / 2).toFixed(1)}, ${SIZE.toFixed(1)} ) - ${(SIZE / 2).toFixed(1)} + uCam.xz;
        float dist = length( w - uCam.xz );
        float lawn = texture2D( tMask, ( vec2( w.x, - w.y ) - uMask.xy ) / uMask.zw ).r;
        float grow = ( 1.0 - smoothstep( ${(SIZE * 0.3).toFixed(1)}, ${(SIZE * 0.47).toFixed(1)}, dist ) ) * smoothstep( 0.55, 0.95, lawn ) * uTall; { vec3 at = vec3( w.x, gradeY( w.x ), w.y ); grow *= max( smoothstep( 0.0, 0.7, uPool.w * 0.9 - distance( at, uPool.xyz ) ), smoothstep( 0.0, 0.7, uAll.w * 0.9 - distance( at, uAll.xyz ) ) ); }
        vec3 transformed = vec3( w.x, gradeY( w.x ) + 0.004, w.y ) + aOff * vec3( 1.0, grow, 1.0 ) * step( 0.01, grow );
        vTone = aTone;`);
    shader.fragmentShader = `varying vec2 vTone; uniform vec3 uAmb; uniform float uGroup;
      #define HOUSE_GROUP uGroup
      ${MASK_PARS}\n` + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= ( 0.7 + 0.42 * vTone.x ) * ( 0.5 + 0.5 * vTone.y );')
      .replace('#include <lights_fragment_begin>', MASKED_LIGHTS())
      .replace('#include <premultiplied_alpha_fragment>', 'gl_FragColor.a = 0.0; inkData = vec4( 0.5, 1.0, 120.0 / 255.0, 1.0 );\n#include <premultiplied_alpha_fragment>')
      .replace('#include <lights_fragment_maps>', 'irradiance += PI * uAmb;\n#include <lights_fragment_maps>');
  };
  mat.customProgramCacheKey = () => 'grass';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.name = 'grass';
  engine.scene.add(mesh);
  let on = true, started = false;
  function update() {
    const v = engine.view, c = engine.camera.position;
    const near = v.mode === 'walk' && on && c.y - engine.gradeAt(c.x / FT) * FT < 3.2 && house.roomAt(engine.toFeet(c)).room === 'outside';
    if (near && !started) { started = true; fillRows(10); }
    mesh.visible = near;
    if (near) uniforms.uCam.value.copy(c);
  }
  engine.on('view', update); engine.on('mode', update);
  return {
    mesh, pool: uniforms.uPool.value,
    /** finish: {color '#rrggbb', blades bool, tall 0..1.3} */
    setFinish(f) { on = f.blades !== false; mat.color.set(f.color); uniforms.uTall.value = f.tall ?? 1; update(); engine.invalidate(); },
    setLight(state) { const b = state.bounceOut || []; uniforms.uAmb.value.set(...[0, 1, 2].map((i) => state.sky[i] * 0.55 + (b[1] ? (b[0][i] + b[1][i] + b[2][i]) * 0.2 : 0))); },
  };
}
