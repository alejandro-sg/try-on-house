/* Units, sun and the light of the day.
 *   final diffuse = albedo * (sky*skyColor*skyLevel + sum(bounce_i*w_i)*sunColor + lamps*groupLevel + realtime sun)
 * Big surfaces read the five layers from lightmap atlases; small ones (and movable items) from the probe grids. */
import * as THREE from 'three';

export const FT = 0.3048;
/** model feet (x, y plan, z up) -> three.js metres (Y up) */
export const toThree = ([x, y, z]) => new THREE.Vector3(x * FT, z * FT, -y * FT);
const RAD = Math.PI / 180;
const smooth = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/* ---------- sun ---------- */
/** Compass azimuth and elevation (degrees) for a local clock time. US daylight saving is applied Apr-Oct. */
export function sunPosition(month, day, hour, lat = 39, lon = -90) {
  const dst = month > 3 && month < 11 ? 1 : 0;
  const n = Math.floor((Date.UTC(2025, month - 1, day) - Date.UTC(2025, 0, 1)) / 864e5) + 1;
  const g = (2 * Math.PI / 365) * (n - 1 + (hour - 12) / 24);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const solar = (hour - dst) * 60 + eot + 4 * (lon - -90); // minutes, Central time meridian
  const ha = (solar / 4 - 180) * RAD, la = lat * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(dec) * Math.cos(la)) / RAD + 180;
  return { az: (az + 360) % 360, el: el / RAD };
}

/** Everything that depends on time of day, as linear RGB multipliers for each layer. */
export function lightState(manifest, az, el) {
  const L = manifest.lighting, k = L.k;
  const sunUp = smooth(-0.5, 8, el);
  const sunColor = lerp3([1, 0.55, 0.26], L.sunColor, smooth(0, 22, el));
  const skyLevel = el >= 20 ? 1 : el >= 0 ? 0.3 + 0.7 * smooth(0, 20, el) : Math.max(0.008, 0.3 * (1 - smooth(-12, 0, el)) ** 1 * smooth(-14, 0, el));
  const skyColor = el > 8 ? [1, 1, 1] : el > 0 ? lerp3([1.15, 0.9, 0.8], [1, 1, 1], el / 8) : lerp3([0.55, 0.65, 1.0], [1.15, 0.9, 0.8], smooth(-9, 0, el));
  let w = [1, 0, 0];
  const a = L.bounceSuns.bounceAM.az, b = L.bounceSuns.bounceNoon.az, c = L.bounceSuns.bouncePM.az;
  if (az >= c) w = [0, 0, 1];
  else if (az >= b) w = [0, 1 - (az - b) / (c - b), (az - b) / (c - b)];
  else if (az >= a) w = [1 - (az - a) / (b - a), (az - a) / (b - a), 0];
  // the bake suns are fixed: rooms get less bounce from a high sun (little of it enters a window), the ground side more
  const ref = [30, 55, 30];
  const scale = (f) => w.map((v, i) => v * Math.min(1.6, f(Math.max(el, 0) * RAD) / f(ref[i] * RAD)));
  const tint = (ws, kk) => ws.map((v) => sunColor.map((s) => s * v * sunUp * kk));
  return {
    az, el,
    sky: skyColor.map((v) => v * skyLevel * k.sky),
    bounce: tint(scale(Math.cos), k.bounce),
    bounceOut: tint(scale(Math.sin), k.bounceOut ?? 1),
    sun: { color: sunColor, intensity: L.sunIntensity * sunUp * k.sun },
    skyColor, skyLevel, sunColor, sunUp,
  };
}
/** Unit vector (three.js space) pointing at the sun. */
export function sunDirection(manifest, az, el) {
  const a = (manifest.lighting.frontAzimuth - az) * RAD, e = el * RAD;
  return new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e));
}
