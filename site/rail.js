/* A clothes rail of houses, drawn with WebGL2. Each house is a sheet of cloth on a hanger: it swings, ripples, and turns from a
   drawing into its finishes as it comes round to the front. No library. Lengths are in house widths. */
const H = .2036, DROP = .088, HOOK = .435, GAP = 1.13, TAU = Math.PI * 2
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k, smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x) }

const NOISE = `float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}`
const VERT = `#version 300 es
in vec2 p; uniform vec3 at,dir; uniform vec4 lens; uniform vec3 eye; uniform float swing,wave,time,gather; out vec2 uv; out float slope;
void main(){
  float x=p.x-${HOOK}, y=-p.y; float low=smoothstep(${DROP},${(DROP + H).toFixed(4)},p.y);
  float a=x*9.+time*2.6, b=x*21.-time*3.7;
  float bend=(sin(a)+.45*sin(b+p.y*9.))*wave*low; slope=(cos(a)*9.+.45*21.*cos(b+p.y*9.))*wave*low;
  float c=cos(swing), s=sin(swing); vec2 q=vec2(x*c-y*s, x*s+y*c);
  vec3 w=at+dir*q.x+vec3(0,q.y,0)+vec3(-dir.z,0,dir.x)*bend; vec3 v=w-eye;
  gl_Position=vec4(v.x*lens.x, v.y*lens.y - v.z*lens.z, -v.z-.05, -v.z); uv=vec2(p.x,(p.y-${DROP})/${H});
}`
const FRAG = `#version 300 es
precision highp float; in vec2 uv; in float slope; out vec4 o; uniform sampler2D real,ink; uniform float wet,flat_,fade; uniform vec4 tint; ${NOISE}
void main(){
  if(flat_>.5){o=vec4(tint.rgb*tint.a,tint.a)*fade;return;}
  vec4 a=texture(ink,uv), b=texture(real,uv); vec2 q=vec2(uv.x,uv.y*${H});
  float r=wet*1.25-distance(q,vec2(.33,.15))-(n(q*13.)*.6+n(q*34.)*.28+n(q*90.)*.12-.5)*.2*step(wet,.999);
  float k=gl_FrontFacing?smoothstep(0.,.012,r)*(wet>.999?1.:.7+.3*smoothstep(.0,.09,r)):0.;
  if(!gl_FrontFacing) a.rgb*=.84;
  vec4 c=mix(a,b,k); c.rgb*=1.+clamp(slope*.55,-.28,.24); o=vec4(c.rgb*c.a,c.a)*fade;
}`

export function createRail(canvas, { count, start = 0, pick }) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true })
  if (!gl) return null
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const program = gl.createProgram()
  for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const shader = gl.createShader(type); gl.shaderSource(shader, text); gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program); gl.useProgram(program)
  const u = Object.fromEntries(['at', 'dir', 'lens', 'eye', 'swing', 'wave', 'time', 'wet', 'flat_', 'tint', 'real', 'ink', 'fade'].map(k => [k, gl.getUniformLocation(program, k)]))

  /* ---- Shapes: the sheet, the hanger, and the rail ---- */
  const sheet = [], NX = 60, NY = 8
  for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) {
    const x = i / NX, y = DROP + j / NY * H, X = (i + 1) / NX, Y = DROP + (j + 1) / NY * H
    sheet.push(x, Y, X, Y, x, y, x, y, X, Y, X, y)
  }
  const line = (points, w) => {  // a bent wire as quads with round joints
    const out = []
    points.forEach(([x, y], i) => {
      for (let k = 0; k < 10; k++) { const a = k / 10 * TAU, b = (k + 1) / 10 * TAU; out.push(x, y, x + Math.cos(a) * w, y + Math.sin(a) * w, x + Math.cos(b) * w, y + Math.sin(b) * w) }
      if (!i) return
      const [p, q] = points[i - 1], l = Math.hypot(x - p, y - q) || 1, nx = -(y - q) / l * w, ny = (x - p) / l * w
      out.push(p + nx, q + ny, p - nx, q - ny, x + nx, y + ny, x + nx, y + ny, p - nx, q - ny, x - nx, y - ny)
    })
    return out
  }
  const hook = []
  for (let k = 0; k <= 16; k++) { const a = Math.PI * (1.12 - k / 16 * 1.5); hook.push([HOOK + Math.cos(a) * .0165, .0125 - Math.sin(a) * .0165]) }
  hook.push([HOOK + .004, .036], [HOOK, .05])
  // The arms rest on the end of the roof and on the peak over the garage, as in the logo.
  const hanger = [...line(hook, .0042), ...line([[.034, DROP + .004], [HOOK, .047], [.838, DROP + .017]], .0058)]
  const data = new Float32Array([...sheet, ...hanger]), SHEET = sheet.length / 2, HANGER = hanger.length / 2
  const shapes = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, shapes); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(program, 0, 'p')
  const slot = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0)
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

  /* ---- Pictures ---- */
  const wide = gl.getExtension('EXT_texture_filter_anisotropic')
  const texture = src => {
    const t = gl.createTexture(); t.ready = false
    const image = new Image()
    image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      for (const s of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, s, gl.CLAMP_TO_EDGE)
      if (wide) gl.texParameterf(gl.TEXTURE_2D, wide.TEXTURE_MAX_ANISOTROPY_EXT, 8)
      t.ready = true; wake()
    }
    image.src = src
    return t
  }
  const ink = texture('/try-on-house/img/ink.webp'), houses = Array.from({ length: count }, (_, i) => ({ real: texture(`/try-on-house/img/h${i}.webp`), angle: 0, turn: 0, wave: 0, stiff: 26 + (i * 7 % 5) * 3, wet: 0 }))

  /* ---- The path: a loop on wide screens, rows one above another on tall ones ---- */
  const LOOP = count * GAP, R = .62, STRAIGHT = (LOOP - TAU * R) / 2
  let tall = false, W = 1, Hpx = 1, lens = [1, 1, 0], eye = [0, 0, 1], rows = 4
  function path(s) {  // s = 0 is the front, in the middle
    s = ((s % LOOP) + LOOP) % LOOP
    if (tall) { const span = GAP * 2, t = (s + GAP) % LOOP, r = Math.floor(t / span), x = t - GAP - r * span; return { at: [r % 2 ? -x : x, r * .36, 0], dir: [1, 0, 0], way: r % 2 ? -1 : 1, near: 1, row: r } }
    const half = STRAIGHT / 2, arc = Math.PI * R
    if (s < half) return { at: [s, 0, 0], dir: [1, 0, 0], way: 1, near: 1 }
    if (s < half + arc) { const a = (s - half) / R; return { at: [half + Math.sin(a) * R, 0, -R + Math.cos(a) * R], dir: [Math.cos(a), 0, -Math.sin(a)], way: 1, near: 1 - a / Math.PI } }
    if (s < half + arc + STRAIGHT) return { at: [half - (s - half - arc), 0, -2 * R], dir: [-1, 0, 0], way: 1, near: 0 }
    if (s < LOOP - half) { const a = Math.PI + (s - half - arc - STRAIGHT) / R; return { at: [-half + Math.sin(a) * R, 0, -R + Math.cos(a) * R], dir: [Math.cos(a), 0, -Math.sin(a)], way: 1, near: a / Math.PI - 1 } }
    return { at: [s - LOOP, 0, 0], dir: [1, 0, 0], way: 1, near: 1 }
  }
  function size() {
    const scale = Math.min(devicePixelRatio, 2); W = canvas.clientWidth; Hpx = canvas.clientHeight
    canvas.width = W * scale; canvas.height = Hpx * scale; gl.viewport(0, 0, canvas.width, canvas.height)
    tall = W < 760 || W / Hpx < 1.5
    const a = W / Hpx
    if (tall) {
      const d = 6, view = 1.07, k = d / (view / 2); rows = clamp(Math.floor((Hpx / W * view - .02) / .36), 1, 6)
      eye = [.065, 0, d]; lens = [k, k * a, .95 - (rows - 1) * .36 * k * a / d]
    } else {
      // The front house is as large as fits under the back row, which hangs one rail higher.
      const d = 2.7, far = 1 - d / (d + 2 * R), room = .375, view = Math.max(1.12, a * (room + .1)), k = d / (view / 2), up = clamp((view / a - room) / far, .3, .9)
      eye = [.065, up, d]; lens = [k, k * a, 0]; lens[2] = .955 + up / (d + 2 * R) * lens[1]  // the lens is shifted, not tilted, so walls stay upright
    }
    wake()
  }

  /* ---- Motion ---- */
  let place = (-start - 2.8) * GAP, goal = -start * GAP, speed = 0, held = null, last = 0, frame = 0, time = 0, breeze = 1, chosen = start
  const wake = () => { frame ||= requestAnimationFrame(draw) }
  const front = () => ((Math.round(-place / GAP) % count) + count) % count
  function draw(now) {
    frame = 0
    const dt = Math.min(.033, (now - last) / 1000 || .016); last = now; time += dt
    const before = speed
    if (held === null) { speed += ((goal - place) * 22 - speed * 7.5) * dt; place += speed * dt }
    else { const was = place; place = mix(place, held, 1 - Math.exp(-dt * 24)); speed = (place - was) / dt }
    if (calm.matches) { place = held ?? goal; speed = 0 }
    const pull = clamp((speed - before) / dt, -30, 30)
    breeze *= Math.exp(-dt / 5)
    let busy = Math.abs(speed) > .002 || Math.abs(goal - place) > .001 || breeze > .04
    // The page changes color as a house arrives, not for every house that passes on the way in.
    const next = front(); if (next !== chosen && Math.abs(goal - place) < GAP * .75) { chosen = next; pick(chosen) }

    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform3fv(u.eye, eye); gl.uniform4f(u.lens, ...lens, 0); gl.uniform1f(u.time, time); gl.uniform1i(u.real, 0); gl.uniform1i(u.ink, 1)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ink); gl.activeTexture(gl.TEXTURE0)
    const list = houses.map((house, i) => {
      const spot = path(place + i * GAP)
      house.turn += (-house.stiff * Math.sin(house.angle) - 2.4 * house.turn - pull * spot.way * .32) * dt; house.angle = clamp(house.angle + house.turn * dt, -.3, .3)
      house.wave = mix(house.wave, clamp(Math.abs(speed) * .006 + Math.abs(house.turn) * .012, 0, .02) + breeze * .0035, 1 - Math.exp(-dt * 4))
      if (calm.matches) house.angle = house.turn = house.wave = 0
      const target = tall ? 1 : smooth(.32, .8, spot.near)
      house.wet = calm.matches ? Math.round(target) : target
      if (Math.abs(house.turn) > .003) busy = true
      return { house, spot }
    }).sort((a, b) => a.spot.at[2] - b.spot.at[2] || (b.spot.row ?? 0) - (a.spot.row ?? 0))
    rail(true)
    let railed = tall
    for (const { house, spot } of list) {
      if (!railed && spot.at[2] > -R) { rail(false); railed = true }
      if (!ink.ready || (tall && (spot.row >= rows || Math.abs(spot.at[0]) > 1.1))) continue
      gl.uniform3fv(u.at, spot.at); gl.uniform3fv(u.dir, spot.dir); gl.uniform1f(u.swing, house.angle * (spot.dir[0] < 0 ? -1 : 1) * .6); gl.uniform1f(u.wave, house.wave); gl.uniform1f(u.fade, 1)
      gl.bindTexture(gl.TEXTURE_2D, house.real.ready ? house.real : ink); gl.uniform1f(u.wet, house.real.ready ? house.wet : 0)
      gl.uniform1f(u.flat_, 0); gl.drawArrays(gl.TRIANGLES, 0, SHEET)
      gl.uniform1f(u.flat_, 1); gl.uniform4f(u.tint, ...color, 1); gl.drawArrays(gl.TRIANGLES, SHEET, HANGER)
    }
    if (busy || held !== null) wake()
  }
  // The rail is a flat ribbon that faces the viewer, drawn with the hanger's color.
  const ribbon = gl.createBuffer(); let color = [.08, .1, .17]
  function rail(back) {
    const points = []
    if (tall) for (let r = 0; r < rows; r++) points.push([[-2, r], [2, r]])
    else { const all = []; for (let k = 0; k <= 160; k++) all.push(path(k / 160 * LOOP).at); let run = []; for (const p of all) { if ((p[2] <= -R) === back) run.push(p); else if (run.length) { points.push(run); run = [] } } if (run.length) points.push(run) }
    gl.uniform1f(u.flat_, 1); gl.uniform4f(u.tint, ...color, 1); gl.uniform1f(u.swing, 0); gl.uniform1f(u.wave, 0); gl.uniform1f(u.fade, 1)
    for (const run of points) for (let i = 1; i < run.length; i++) {
      let a = run[i - 1], b = run[i]
      if (tall) { const y = path(b[1] * GAP * 2).at[1]; a = [a[0], y, 0]; b = [b[0], y, 0] }
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]), t = .0062
      gl.uniform3fv(u.at, a); gl.uniform3f(u.dir, (b[0] - a[0]) / l, 0, (b[2] - a[2]) / l)
      gl.bindBuffer(gl.ARRAY_BUFFER, ribbon); const x = HOOK, X = HOOK + l + .001
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x, -t, X, -t, x, t, x, t, X, -t, X, t]), gl.STREAM_DRAW); gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, shapes); gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0)
  }

  /* ---- Hands ---- */
  let from = null
  canvas.onpointerdown = e => { from = [e.clientX, place]; held = place; canvas.setPointerCapture(e.pointerId); breeze = 1; wake() }
  canvas.onpointermove = e => { if (from) { held = from[1] + (e.clientX - from[0]) / W * 1.3 * (e.pointerType === 'touch' ? 1.4 : 1); wake() } }
  canvas.onpointerup = canvas.onpointercancel = () => { if (!from) return; from = null; held = null; goal = Math.round((place + speed * .22) / GAP) * GAP; breeze = 1; wake() }
  new ResizeObserver(size).observe(canvas)
  if (calm.matches) place = goal
  return { step(by) { goal = (Math.round(goal / GAP) - by) * GAP; breeze = 1; wake(); return ((Math.round(-goal / GAP) % count) + count) % count }, ink(c) { color = c; wake() } }
}
