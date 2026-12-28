/* Dimension lines round the plan, as on any architect's sheet: each step of the outer walls, then the whole length. Real sizes of this house. */
import { toThree } from './lit.js';
import { fmtFeet } from './items.js';
const NS = 'http://www.w3.org/2000/svg', put = (n, a) => { for (const k in a) n.setAttribute(k, a[k]); return n; };

export function createDims({ engine, house, node }) {
  let raf = 0, was = '';
  const breaks = (poly, i) => { const v = poly.map((p) => p[i]).sort((a, b) => a - b), out = [v[0]]; for (const q of v) if (q - out[out.length - 1] > 1.5) out.push(q); return out; };
  function draw() {
    raf = 0; const M = house.manifest, plan = engine.view.mode === 'plan', level = engine.view.plan.level; const off = !plan || level < 1; node.toggleAttribute('hidden', off); if (off) return;
    const F = M.footprint, poly = level === 2 && F.f2 ? F.f2 : F.f1, X = breaks(poly, 0), Y = breaks(poly, 1), x1 = X[X.length - 1], y0 = Math.min(Y[0], ...(level === 1 ? (M.beds || []).flat().map((p) => p[1]).filter(Number.isFinite) : []));
    const r = engine.renderer.domElement.getBoundingClientRect(), P = (x, y) => { const q = engine.project(toThree([x, y, 0])); return q ? [q.x - r.left, q.y - r.top] : null; };
    const list = []; const chain = (at, axis, k) => { for (let i = 1; i < at.length; i++) list.push({ a: at[i - 1], b: at[i], axis, k }); };
    if (X.length > 2) chain(X, 0, 0); chain([X[0], x1], 0, X.length > 2 ? 1 : 0); if (Y.length > 2) chain(Y, 1, 0); chain([Y[0], Y[Y.length - 1]], 1, Y.length > 2 ? 1 : 0);
    const kids = [];
    for (const [i, d] of list.entries()) {
      const p = d.axis ? P(x1, d.a) : P(d.a, y0), q = d.axis ? P(x1, d.b) : P(d.b, y0); if (!p || !q) continue; const off = 26 + d.k * 26, o = d.axis ? [off, 0] : [0, off], len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 34) continue;
      const u = [(q[0] - p[0]) / len, (q[1] - p[1]) / len], a = [p[0] + o[0], p[1] + o[1]], b = [q[0] + o[0], q[1] + o[1]], over = 9, bow = ((i * 37) % 5 - 2) * 0.45, f = (v) => v.toFixed(1);
      let s = `M${f(a[0] - u[0] * over)} ${f(a[1] - u[1] * over)}Q${f((a[0] + b[0]) / 2 + u[1] * bow)} ${f((a[1] + b[1]) / 2 + u[0] * bow)} ${f(b[0] + u[0] * over)} ${f(b[1] + u[1] * over)}`;
      for (const [e, g] of [[a, p], [b, q]]) s += `M${f(e[0] - 5)} ${f(e[1] + 5)}L${f(e[0] + 5.500)} ${f(e[1] - 5)}M${f(g[0] + Math.sign(o[0]) * 6)} ${f(g[1] + Math.sign(o[1]) * 6)}L${f(e[0] + Math.sign(o[0]) * 5)} ${f(e[1] + Math.sign(o[1]) * 5)}`;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], t = put(document.createElementNS(NS, 'text'), { x: f(m[0]), y: f(m[1]), dy: '4.500', ...(d.axis ? { transform: `rotate(-90 ${f(m[0])} ${f(m[1])})` } : {}) }); t.textContent = fmtFeet(Math.abs(d.b - d.a)); kids.push(put(document.createElementNS(NS, 'path'), { d: s }), t);
    }
    const now = kids.map((n) => n.getAttribute('d') || '').join(); if (now !== was) { was = now; node.replaceChildren(...kids); }
  }
  const ask = () => { if (!raf) raf = requestAnimationFrame(draw); };
  engine.on('view', ask); engine.on('mode', ask); ask();
}
