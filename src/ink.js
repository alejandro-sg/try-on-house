/* The unfinished drawing: everything is ink on paper until it has been tried on; what has been tried on is real.
 *   one scene pass into two textures (colour + ink marks, normal + kind + how real), then the sheet (paper, wash, contours of the loose things),
 *   then the lines of the house itself: its true edges, drawn as strokes with a hand's wobble, weight and overshoot. */
import * as THREE from 'three';

/** shared by every material that can be a drawing */
export const inkU = {
  uAll: { value: new THREE.Vector4(0, 0, 0, -1) }, // "Finish the drawing": centre and radius of the flood
  uPx: { value: 1 }, // device pixels per CSS pixel
  uFoot: { value: new THREE.Vector2(0.001, 0) }, // metres under one device pixel: per metre of distance, and flat (the plan)
  uTrue: { value: new THREE.Vector2(0, 1) }, // how far chosen finishes indoors are evened out to match their samples, and the light they are shown in
  uNight: { value: 0 }, // 0 ink on white paper, 1 white line on blue
};
/* what a pixel is, 0..255: 0 sky, 1-127 the house (its lines are drawn from its edges), 128-199 loose things, 200-250 leaves, 255 marks of the tool itself */
export const KIND = { house: (i) => 1 + (i * 37) % 119, thing: (i) => 128 + (i * 29) % 72, leaf: (i) => 200 + (i * 7) % 50 };

/** noise, the wet front, hatching and the marks for materials. Everything is anchored to the world, so nothing swims over the picture */
export const INK_GLSL = /* glsl */`
uniform vec4 uAll; uniform float uPx, uNight; uniform vec2 uFoot;
float inkH1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
float inkH2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float inkH3( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float inkN2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( inkH2( i ), inkH2( i + vec2( 1, 0 ) ), f.x ), mix( inkH2( i + vec2( 0, 1 ) ), inkH2( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float inkN3( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( inkH3( i ), inkH3( i + vec3( 1, 0, 0 ) ), f.x ), mix( inkH3( i + vec3( 0, 1, 0 ) ), inkH3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( inkH3( i + vec3( 0, 0, 1 ) ), inkH3( i + vec3( 1, 0, 1 ) ), f.x ), mix( inkH3( i + vec3( 0, 1, 1 ) ), inkH3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
/* how real a point is while a pool of colour of radius b.w spreads from b.xyz: a ragged wet edge, pigment gathered at its rim, paler just behind it */
float inkPool( vec3 p, vec4 b ) {
  if ( b.w > 900.0 ) return 1.0; if ( b.w < -0.5 ) return 0.0;
  vec3 q = p * 1.6; q += 0.8 * vec3( inkN3( p * 2.3 + 7.0 ), inkN3( p * 2.3 + 19.0 ), inkN3( p * 2.3 + 3.0 ) );
  float n = inkN3( q ) * 0.55 + inkN3( q * 2.9 ) * 0.28 + inkN3( q * 9.0 ) * 0.17, a = 0.12 + min( b.w, 4.0 ) * 0.3;
  float x = b.w - distance( p, b.xyz ) + ( n - 0.62 ) * a * 1.7, w = 0.018 + a * 0.02;
  return smoothstep( 0.0, w, x ) * ( 0.94 - 0.42 * smoothstep( w * 1.2, a * 0.22, x ) + 0.48 * smoothstep( a * 0.25, a * 0.95, x ) );
}
float inkReal( vec3 p, vec4 b ) { return max( inkPool( p, b ), inkPool( p, uAll ) ); }
/* one family of pen strokes across a plane: a runs across them, b along, F is how many to the metre, m the metres under one pixel */
float inkFam( float a, float b, float F, float dens, float m ) {
  float x = a * F + ( inkN2( vec2( b * F * 0.07, a * F * 0.05 ) ) - 0.5 ) * 0.55, k = floor( x ), j = ( inkH1( k + 0.37 ) - 0.5 ) * 0.5;
  float y = b * F * 0.055 + inkH1( k + 5.1 ) * 9.0, g = floor( y ), u = y - g, r = inkH2( vec2( k, g ) + 0.5 );
  if ( r * 0.45 + smoothstep( 0.15, 0.85, inkN2( vec2( a, b * 0.6 ) * F * 0.09 + 40.0 ) ) * 0.55 > dens ) return 0.0;
  float w = uPx * ( 0.34 + 0.32 * inkH2( vec2( g, k ) + 9.5 ) ) * smoothstep( 0.0, 0.1, u ) * smoothstep( 1.0, 0.72, u ), d = abs( x - k - 0.5 - j ) / F / m;
  return clamp( w + 0.5 - d, 0.0, 1.0 ) * ( 0.55 + 0.45 * inkH2( vec2( k, g + 31.0 ) ) );
}
float inkStrokes( vec2 q, float ang, float gap, float dens ) {
  if ( dens <= 0.01 ) return 0.0;
  vec2 d = vec2( cos( ang ), sin( ang ) ); float a = dot( q, vec2( - d.y, d.x ) ), b = dot( q, d ), m = max( length( vec2( dFdx( a ), dFdy( a ) ) ), 1e-6 );
  float l = log2( 1.0 / ( m * uPx * gap ) ), i = floor( l ), t = smoothstep( 0.25, 0.75, l - i );
  float r = 0.0; if ( t < 1.0 ) r += ( 1.0 - t ) * inkFam( a, b, exp2( i ), dens, m ); if ( t > 0.0 ) r += t * inkFam( a, b, exp2( i + 1.0 ), dens, m ); return r;
}
vec2 inkPlane( vec3 p, vec3 n ) { vec3 a = abs( n ); return a.y > max( a.x, a.z ) ? p.xz : a.x > a.z ? p.zy : p.xy; }
/* shade as hatching: one direction for a half tone, a second across it for the dark. On blue paper the pen draws the light instead */
float inkHatch( vec2 q, float s ) {
  float dk = mix( 1.0 - s, s * 0.6, uNight );
  float h = inkStrokes( q, 0.86, 5.6, smoothstep( 0.31, 0.78, dk ) ); if ( uNight > 0.5 ) return h * 0.7;
  return max( h, inkStrokes( q, -0.62, 6.4, smoothstep( 0.55, 0.95, dk ) ) );
}
/* leaves as a pen draws them: loose curls that never close, thicker where the crown is dark */
float inkCurl( vec2 q, float dk, float m ) {
  float l = log2( 1.0 / ( m * uPx * 26.0 ) ), i = floor( l ), t = smoothstep( 0.3, 0.7, l - i ), r = 0.0;
  for ( int j = 0; j < 2; j ++ ) { float F = exp2( i + float( j ) ), a = j == 0 ? 1.0 - t : t; if ( a <= 0.0 ) continue; vec2 p = q * F; p += 0.55 * vec2( inkN2( p * 2.1 + 5.0 ), inkN2( p * 2.1 + 17.0 ) );
    float n = inkN2( p * 1.6 ), g = length( vec2( inkN2( p * 1.6 + vec2( 0.08, 0.0 ) ), inkN2( p * 1.6 + vec2( 0.0, 0.08 ) ) ) - n ) / 0.05 * F * m, band = n * 3.0, d = abs( fract( band ) - 0.5 ) / 3.0 / max( g, 1e-4 ), keep = smoothstep( 0.0, 0.12, dk * 1.25 + 0.02 - inkN2( p * 0.9 + 31.0 ) );
    r += a * keep * clamp( uPx * ( 0.3 + 0.5 * clamp( dk, 0.0, 1.0 ) ) + 0.5 - d, 0.0, 1.0 ) * step( 0.002, g ); }
  return r * 0.9;
}
float inkLine( float x, float m, float w ) { return clamp( w * uPx + 0.5 - abs( x ) / m, 0.0, 1.0 ); }
/* materials as a draftsman marks them: only here and there, never the whole field.  1 lawn  2 shingles  3 siding  4 boards  5 tiles  6 stipple  7 brick  8 mulch */
float inkMark( int k, vec3 p, vec3 n ) {
  vec2 q = inkPlane( p, n ); float mx = length( vec2( dFdx( q.x ), dFdy( q.x ) ) ), my = length( vec2( dFdx( q.y ), dFdy( q.y ) ) ), r = 0.0, patchy = inkN2( q * 0.42 + float( k ) * 3.7 );
  if ( k == 1 ) { // tufts: three short blades standing in a cell
    float F = exp2( floor( log2( 1.0 / ( max( mx, my ) * uPx * 26.0 ) ) ) ); F = clamp( F, 0.5, 8.0 ); vec2 c = q * F, id = floor( c ); float keep = step( inkH2( id + 3.0 ), 0.75 * smoothstep( 0.5, 0.75, patchy ) );
    vec2 f = c - id - 0.5 + ( vec2( inkH2( id ), inkH2( id + 7.0 ) ) - 0.5 ) * 0.5; if ( keep > 0.0 ) for ( int j = 0; j < 3; j ++ ) { float t = float( j ) - 1.0, u = clamp( - f.y / 0.34 + 0.35, 0.0, 1.0 ); r = max( r, inkLine( ( f.x - t * 0.07 - t * u * u * 0.12 ) / F, mx, 0.42 ) * step( 0.001, u ) * step( u, 0.98 - abs( t ) * 0.25 ) ); }
    return r * 0.8 * smoothstep( 0.05, 0.02, max( mx, my ) );
  }
  if ( k == 2 || k == 7 ) { // courses, with a joint now and then
    bool slope = k == 2; float h = slope ? 0.19 : 0.075, len = slope ? 0.34 : 0.21; vec2 u = slope ? ( abs( n.x ) > abs( n.z ) ? vec2( p.z, p.y / max( 0.2, length( n.xz ) ) ) : vec2( p.x, p.y / max( 0.2, length( n.xz ) ) ) ) : q;
    float mu = length( vec2( dFdx( u.x ), dFdy( u.x ) ) ), mv = length( vec2( dFdx( u.y ), dFdy( u.y ) ) ), st = max( 1.0, exp2( ceil( log2( mv * uPx * 4.0 / h ) ) ) ); h *= st; len *= st;
    float y = u.y / h, i = floor( y ), row = ( y - i - 0.5 + ( inkN2( vec2( u.x * 1.1, i * 3.1 ) ) - 0.5 ) * 0.16 ) * h, run = inkN2( vec2( u.x * 0.55 + inkH1( i ) * 20.0, i * 0.37 ) );
    r = inkLine( row, mv, 0.32 ) * smoothstep( 0.42, 0.6, run ); float yj = y + 0.5, ij = floor( yj ), x = u.x / len + inkH1( ij + 2.0 ), ix = floor( x );
    r = max( r, inkLine( ( x - ix - 0.5 ) * len, mu, 0.3 ) * step( 0.56, inkN2( vec2( ix * 0.31 + inkH1( ij ) * 9.0, ij * 0.4 ) ) ) ); return r * 0.62;
  }
  if ( k == 3 ) { float h = 0.2 * max( 1.0, exp2( ceil( log2( my * uPx * 5.0 / 0.2 ) ) ) ), y = q.y / h, i = floor( y ); if ( abs( n.y ) > 0.5 ) return 0.0; float run = inkN2( vec2( q.x * 0.5 + inkH1( i ) * 30.0, i * 0.61 ) ); return inkLine( ( y - i - 0.5 ) * h + ( inkN2( vec2( q.x * 1.3, i ) ) - 0.5 ) * 0.012, my, 0.3 ) * smoothstep( 0.5, 0.68, run ) * 0.7; }
  if ( k == 4 ) { float h = 0.19 * max( 1.0, exp2( ceil( log2( my * uPx * 5.0 / 0.19 ) ) ) ), y = q.y / h, i = floor( y ), run = inkN2( vec2( q.x * 0.45 + inkH1( i ) * 30.0, i * 0.53 ) ); r = inkLine( ( y - i - 0.5 ) * h, my, 0.32 ) * smoothstep( 0.4, 0.62, run );
    float ij = floor( y + 0.5 ), x = q.x / 1.7 + inkH1( ij + 8.0 ), ix = floor( x ); return max( r, inkLine( ( x - ix - 0.5 ) * 1.7, mx, 0.32 ) * step( 0.45, inkH2( vec2( ix, ij ) ) ) ) * 0.72; }
  if ( k == 5 ) { float h = 0.61; vec2 c = q / h, i = floor( c ), e = ( c - i - 0.5 ) * h; return max( inkLine( e.x, mx, 0.3 ) * smoothstep( 0.42, 0.58, inkN2( q * 0.9 ) ), inkLine( e.y, my, 0.3 ) * smoothstep( 0.42, 0.58, inkN2( q * 0.9 + 9.0 ) ) ) * 0.66; }
  if ( k == 6 || k == 8 ) { float g = k == 8 ? 4.5 : 9.0, F = exp2( floor( log2( 1.0 / ( max( mx, my ) * uPx * g ) ) ) ); vec2 c = q * F, id = floor( c ), f = c - id - 0.5 + ( vec2( inkH2( id ), inkH2( id + 7.0 ) ) - 0.5 ) * 0.7; float s = max( length( f / F / vec2( mx, my ) ), 0.0 );
    return clamp( ( k == 8 ? 0.95 : 0.62 ) * uPx + 0.5 - s, 0.0, 1.0 ) * step( inkH2( id + 3.0 ), k == 8 ? 0.72 : 0.6 * smoothstep( 0.5, 0.78, patchy ) ) * 0.85; }
  return 0.0;
}
vec2 inkOct( vec3 n ) { n /= abs( n.x ) + abs( n.y ) + abs( n.z ); vec2 e = n.y >= 0.0 ? n.xz : ( 1.0 - abs( n.zx ) ) * vec2( n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0 ); return e * 0.5 + 0.5; }
/* night comes down the sheet like a wash of blue; every point is either day or night, so a line is never lost between them */
float inkDusk( vec2 uv ) { if ( uNight <= 0.0 ) return 0.0; if ( uNight >= 1.0 ) return 1.0; return smoothstep( 0.0, 0.03, uNight * 1.5 - ( 1.0 - uv.y ) - ( inkN2( uv * vec2( 7.0, 4.0 ) ) * 0.7 + inkN2( uv * vec2( 31.0, 19.0 ) ) * 0.3 ) * 0.42 ); }
const vec3 INK_LUM = vec3( 0.2126, 0.7152, 0.0722 );
\n`;

/** every built-in material also writes the second texture; nothing by default (a see-through thing leaves what is behind it) */
export function installInk() {
  const C = THREE.ShaderChunk; if (C.clipping_planes_pars_fragment.includes('gData')) return;
  C.clipping_planes_pars_fragment += '\nlayout(location = 1) out highp vec4 gData;\nvec4 inkData = vec4( 0.0 );\n';
  C.premultiplied_alpha_fragment += '\ngData = inkData;\n';
}
/** a mark of the tool (selection, measures): shown as it is, on top of drawing and colour alike */
export function markUp(material) { material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <premultiplied_alpha_fragment>', 'inkData = vec4( 0.5, 0.5, 1.0, 1.0 );\n#include <premultiplied_alpha_fragment>'); }; material.customProgramCacheKey = () => 'markup'; return material; }
/** a see-through material must not change the ink and the second texture under it */
export function seeThrough(material) { Object.assign(material, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); return material; }

const FULL = 'out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const DEPTH = `uniform highp sampler2D tZ; uniform vec2 uNF; uniform float uOrtho;
float lin( float z ) { return uOrtho > 0.5 ? uNF.x + z * ( uNF.y - uNF.x ) : uNF.x * uNF.y / ( uNF.y - z * ( uNF.y - uNF.x ) ); }\n`;

export function createInk(renderer, { coarse = false } = {}) {
  let target = null;
  const u = { tC: { value: null }, tD: { value: null }, tZ: { value: null }, uRes: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2(0.08, 900) }, uOrtho: { value: 0 }, uInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() },
    uPaper: { value: new THREE.Color() }, uInk: { value: new THREE.Color() }, uDone: { value: 0 }, uOut: { value: 1 }, ...inkU };
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const flat = new THREE.Camera(), sheetScene = new THREE.Scene(), lineScene = new THREE.Scene();
  const sheet = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: u,
    vertexShader: 'in vec3 position;\n' + FULL,
    fragmentShader: `precision highp float; precision highp int; in vec2 vUv; out vec4 o;
      uniform sampler2D tC, tD; uniform vec2 uRes; uniform mat4 uInv; uniform vec3 uCam; uniform float uDone, uOut;
      ${DEPTH} ${INK_GLSL}
      vec3 unoct( vec2 e ) { e = e * 2.0 - 1.0; vec3 n = vec3( e.x, 1.0 - abs( e.x ) - abs( e.y ), e.y ); float t = max( - n.y, 0.0 ); n.x += n.x >= 0.0 ? - t : t; n.z += n.z >= 0.0 ? - t : t; return normalize( n ); }
      void main() {
        vec4 c = texture( tC, vUv ), d = texture( tD, vUv ); float id = d.b * 255.0;
        if ( uDone > 0.5 || id > 254.0 ) { o = vec4( c.rgb, 1.0 ); return; }
        vec4 far = uInv * vec4( vUv * 2.0 - 1.0, 1.0, 1.0 ); vec3 dir = uOrtho > 0.5 ? vec3( far.x, 0.0, far.z ) / far.w * 0.02 : normalize( far.xyz / far.w - uCam );
        vec2 px = uPx / uRes;
        /* contours of loose things: the pen follows the outline with a small wander of its own */
        vec3 g = dir * 46.0; vec2 wob = vec2( inkN3( g ), inkN3( g + 40.0 ) ) - 0.5; wob += ( vec2( inkN3( g * 4.1 ), inkN3( g * 4.1 + 11.0 ) ) - 0.5 ) * 0.4;
        vec2 at = vUv + wob * px * 2.6; float press = 0.62 + 0.55 * inkN3( g * 1.7 + 5.0 );
        vec4 d0 = texture( tD, at ); float z0 = lin( texture( tZ, at ).r ), i0 = d0.b * 255.0, line = 0.0, open = 1.0 - d0.a, leaves = 0.0, bare = 0.0; vec2 e = px * 0.95;
        const vec2 K[ 4 ] = vec2[ 4 ]( vec2( 0.924, 0.383 ), vec2( 0.383, 0.924 ), vec2( -0.383, 0.924 ), vec2( -0.924, 0.383 ) );
        for ( int k = 0; k < 4; k ++ ) {
          vec2 h = K[ k ] * e; vec4 a = texture( tD, at + h ), b = texture( tD, at - h ); float ia = a.b * 255.0, ib = b.b * 255.0, top = max( i0, max( ia, ib ) );
          if ( top < 127.5 || top > 254.0 ) continue; open = max( open, 1.0 - min( a.a, b.a ) );
          if ( top > 199.5 ) { leaves += 1.0; continue; }
          float za = lin( texture( tZ, at + h ).r ), zb = lin( texture( tZ, at - h ).r ), bend = uOrtho > 0.5 ? abs( za + zb - 2.0 * z0 ) * 0.4 : abs( 1.0 / za + 1.0 / zb - 2.0 / z0 ) * min( z0, min( za, zb ) ), jump = abs( za - zb );
          float l = smoothstep( 0.008, 0.026, bend ) * ( 0.8 + 0.5 * smoothstep( 0.3, 3.0, jump ) ); if ( abs( ia - ib ) > 0.8 ) l = max( l, 0.8 );
          l = max( l, smoothstep( 0.24, 0.6, 1.0 - dot( unoct( a.rg ), unoct( b.rg ) ) ) * step( 127.5, min( ia, ib ) ) * 0.75 ); line += l;
        }
        line = min( line * 0.42, 1.0 ); float fill = 0.0; vec2 near = at;
        if ( leaves > 0.0 || i0 > 199.5 && i0 < 254.5 ) { // the outline of a crown: where most of a wider ring stops being leaves
          float n = 0.0; for ( int k = 0; k < 14; k ++ ) { float t = float( k ) * 2.4 + 0.3; vec2 q = at + vec2( cos( t ), sin( t ) ) * px * ( 1.4 + 0.29 * float( k ) ); float ia = texture( tD, q ).b * 255.0, in_ = step( 199.5, ia ) * step( ia, 254.0 ); n += in_; if ( in_ > 0.5 && k < 9 ) near = q; }
          n /= 14.0; line = max( line, 0.95 * smoothstep( 0.18, 0.33, n ) * smoothstep( 0.6, 0.45, n ) ); fill = smoothstep( 0.52, 0.6, n );
        }
        if ( fill > 0.0 && near != at && ( id < 199.5 || id > 254.0 ) ) { c = mix( c, texture( tC, near ), fill ); d = mix( d, texture( tD, near ), fill ); id = 201.0; } // the pen does not draw every gap between leaves
        float ink = max( line * press * open, c.a * ( 1.0 - d.a ) );
        /* paper: a sheet with tooth, the same everywhere on the screen */
        vec2 s = gl_FragCoord.xy / uPx; float tooth = inkN2( s * 0.9 ) * 0.5 + inkN2( s * vec2( 0.31, 0.37 ) ) * 0.5 - 0.5, L = dot( c.rgb, INK_LUM );
        float wet = inkN3( dir * 9.0 ) * 0.6 + inkN3( dir * 27.0 ) * 0.4;
        vec3 day = vec3( 0.957, 0.961, 0.953 ) + tooth * 0.022, blue = vec3( 0.063, 0.141, 0.302 ) + tooth * 0.02 + ( wet - 0.5 ) * 0.018;
        vec3 hue = c.rgb / max( L, 0.03 );
        if ( id < 0.5 ) { // sky: one loose wash, left white where the clouds are
          float up = uOrtho > 0.5 ? 0.0 : dir.y, n = inkN3( vec3( dir.x, dir.y * 2.6, dir.z ) * 3.4 + 2.0 ) * 0.62 + inkN3( vec3( dir.x, dir.y * 2.2, dir.z ) * 9.0 ) * 0.27 + inkN3( dir * 34.0 ) * 0.11;
          float v = n + smoothstep( 0.02, 0.55, up ) * 0.3 - 0.56, body = smoothstep( 0.0, 0.03, v ), rim = body * ( 1.0 - smoothstep( 0.02, 0.09, v ) ), lay = body * ( 0.34 + 0.4 * smoothstep( 0.1, 0.4, v ) ) + rim * 0.22;
          lay *= 0.8 + tooth * 0.9; vec3 tint = mix( vec3( 0.8, 0.83, 0.87 ), pow( clamp( hue, 0.0, 1.6 ), vec3( 1.4 ) ), 0.3 ); // diluted ink: colour is kept for what is decided
          day *= mix( vec3( 1.0 ), min( tint, vec3( 1.0 ) ) * 0.93, lay * step( 0.0, up ) );
          blue += vec3( 0.012, 0.035, 0.075 ) * lay * step( 0.0, up );
        } else { // shade as a thin wash; the color of a lamp comes through on the paper
          float dk = smoothstep( 0.72, 0.18, L + ( wet - 0.5 ) * 0.1 ); day *= mix( vec3( 1.0 ), vec3( 0.62, 0.68, 0.78 ), dk * ( 0.62 + tooth * 0.5 ) );
          vec3 warm = clamp( hue, 0.4, 1.9 ); day *= mix( vec3( 1.0 ), warm, 0.6 * smoothstep( 0.0, 0.2, warm.r - warm.b ) * smoothstep( 0.05, 0.3, max( warm.r, max( warm.g, warm.b ) ) - min( warm.r, min( warm.g, warm.b ) ) ) );
          vec3 lit = max( c.rgb, 0.0 ); float grain = 0.95 + tooth * 0.5 + ( wet - 0.5 ) * 0.6, hot = smoothstep( 0.42, 0.8, L ) * uOut; blue += pow( lit, vec3( 1.7 ) ) * vec3( 0.09, 0.14, 0.23 ) * grain + smoothstep( 0.62, 1.0, L ) * vec3( 0.16, 0.12, 0.03 ) * grain; blue = mix( blue, vec3( 0.97, 0.71, 0.33 ) * ( 0.9 + wet * 0.14 + tooth * 0.12 ), hot * 0.88 ); // chalk on blue paper; from outside a lit window glows
        }
        float dusk = inkDusk( vUv ); vec3 pap = mix( day, blue, dusk ), pen = mix( vec3( 0.098, 0.122, 0.176 ), vec3( 0.89, 0.94, 1.0 ), dusk );
        vec3 sketch = mix( pap, pen, clamp( ink, 0.0, 1.0 ) * ( 0.9 + tooth * 0.35 ) );
        /* wet colour: the paper shows through where the pool is thin, pigment gathers at the rim */
        float r = d.a, rim = smoothstep( 0.62, 0.94, r ) * smoothstep( 1.0, 0.95, r ); vec3 col = pow( max( c.rgb, 0.0 ), vec3( 1.0 + rim * 0.9 ) );
        o = vec4( mix( sketch, col, r ), 1.0 );
      }` });
  const quad = new THREE.Mesh(tri, sheet); quad.frustumCulled = false; sheetScene.add(quad);
  let lines = null;

  function size(w, h) {
    if (target && target.width === w && target.height === h) return;
    if (target) target.dispose();
    target = new THREE.WebGLRenderTarget(w, h, { count: 2, samples: 4, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, stencilBuffer: false });
    target.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    target.isXRRenderTarget = true; target.textures[0].colorSpace = THREE.SRGBColorSpace; for (const t of target.textures) t.internalFormat = 'RGBA8'; // three then applies tone mapping and sRGB as it would for the canvas
    target.textures[0].minFilter = target.textures[0].magFilter = THREE.LinearFilter;
    u.tC.value = target.textures[0]; u.tD.value = target.textures[1]; u.tZ.value = target.depthTexture; u.uRes.value.set(w, h);
  }
  const buf = new THREE.Vector2();
  return {
    u, lineScene, target: () => target,
    setLines(mesh) { if (lines) lineScene.remove(lines); lines = mesh; lineScene.add(mesh); },
    /** have the browser build every shader of the first picture off the main thread; without this the first draw stops the page until all are built */
    async prepare(scene, camera) {
      renderer.getDrawingBufferSize(buf); size(buf.x, buf.y);
      const build = (s, c, t) => { renderer.setRenderTarget(t); try { return renderer.compileAsync(s, c); } finally { renderer.setRenderTarget(null); } }; // the target decides which variant is built
      await Promise.all([build(scene, camera, target), build(sheetScene, flat, null), lines && build(lineScene, camera, null)]);
      for (const p of renderer.info.programs) { p.getUniforms(); await new Promise((ok) => setTimeout(ok)); } // a browser that cannot say when a shader is ready stops here instead: one at a time, so the page stays alive
    },
    /** draw the scene as it is now onto the canvas */
    draw(scene, camera) {
      renderer.getDrawingBufferSize(buf); size(buf.x, buf.y); inkU.uPx.value = renderer.getPixelRatio(); if (camera.isOrthographicCamera) inkU.uFoot.value.set(0, (camera.top - camera.bottom) / buf.y); else inkU.uFoot.value.set(2 / camera.projectionMatrix.elements[5] / buf.y, 0);
      const done = inkU.uAll.value.w > 900; u.uDone.value = done ? 1 : 0;
      u.uNF.value.set(camera.near, camera.far); u.uOrtho.value = camera.isOrthographicCamera ? 1 : 0; u.uInv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse); u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
      renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 0); renderer.render(scene, camera);
      renderer.setRenderTarget(null); renderer.render(sheetScene, flat);
      if (lines && !done) { const a = renderer.autoClear, s = renderer.shadowMap.enabled; renderer.autoClear = false; renderer.render(lineScene, camera); renderer.autoClear = a; renderer.shadowMap.enabled = s; }
    },
    DEPTH,
  };
}
