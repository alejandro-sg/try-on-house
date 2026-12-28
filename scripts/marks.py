"""Draws the drafting marks the controls are made of: ruled boxes with crossed corners, pencil loops, underlines, a scale, brushed-out paint. Run once; writes public/marks.css (as data addresses, so there is nothing more to fetch)"""
import math, random, os
from urllib.parse import quote
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'marks.css'); DAY, NIGHT = [], []
INK, CHALK, RED, ROSE = '#191f2d', '#dfe9ff', '#b8321f', '#ff9c87'
def save(n, vb, body, extra=''):
    u = quote(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vb[0]} {vb[1]}" {extra}>{body}</svg>', safe=" =:/,.()'-;")
    u = u.replace('%22', "'") ; (NIGHT if n.endswith('-n') else DAY).append(f'  --m-{n.removesuffix("-n")}: url("data:image/svg+xml,{u}");')
def stroke(pts, w, c, taper=.35, seed=0, op=1):
    """a pen line as a filled shape: swells in the middle, thins at the ends, never quite even"""
    r = random.Random(seed); L, R = [], []; n = len(pts)
    for i, (x, y) in enumerate(pts):
        a, b = pts[max(0, i-1)], pts[min(n-1, i+1)]; d = math.hypot(b[0]-a[0], b[1]-a[1]) or 1; nx, ny = -(b[1]-a[1])/d, (b[0]-a[0])/d
        t = i/(n-1); k = w/2*(taper+(1-taper)*min(1, math.sin(math.pi*min(max(t, .0), 1))*2.2))*(1+r.uniform(-.12, .12)); L.append((x+nx*k, y+ny*k)); R.append((x-nx*k, y-ny*k))
    p = L+R[::-1]; return f'<path fill="{c}" opacity="{op}" d="M'+'L'.join(f'{x:.2f} {y:.2f}' for x, y in p)+'Z"/>'
def line(a, b, w, c, wob=.5, n=14, seed=0, **k):
    r = random.Random(seed*7+3); d = math.hypot(b[0]-a[0], b[1]-a[1]); nx, ny = -(b[1]-a[1])/d, (b[0]-a[0])/d; ph, f = r.uniform(0, 6), r.uniform(1.2, 2.2); out = []
    for i in range(n+1): t = i/n; o = math.sin(ph+t*f*math.pi)*wob*math.sin(math.pi*t)+r.uniform(-.12, .12); out.append((a[0]+(b[0]-a[0])*t+nx*o, a[1]+(b[1]-a[1])*t+ny*o))
    return stroke(out, w, c, seed=seed, **k)
def box(n, c, w, over, seed, twice=False):
    S, m = 160, 14 # the ruled edge runs at m from the outside; its ends cross by `over`
    b = ''
    for i, (a, e) in enumerate([((m-over, m), (S-m+over*.7, m)), ((S-m, m-over*.8), (S-m, S-m+over)), ((S-m+over, S-m), (m-over*.6, S-m)), ((m, S-m+over*.9), (m, m-over))]): b += line(a, e, w, c, .55, seed=seed+i, taper=.5)
    if twice: b += line((m-over*.3, m+1.9), (S-m+over*.9, m-.7), w*.45, c, .5, seed=seed+9, op=.7)+line((m-1.2, m-over*.4), (m+1, S-m+over*.5), w*.45, c, .5, seed=seed+10, op=.7)
    save(n, (S, S), b, 'width="160" height="160"')
for s, c in (('', INK), ('-n', CHALK)):
    box('box'+s, c, 1.7, 9, 3, True); box('thin'+s, c, 1.05, 5, 21)
    save('under'+s, (200, 12), line((3, 5.5), (197, 4.2), 3.6, c, 1.0, 26, seed=5, taper=.25)+line((14, 9.6), (170, 8.4), 1.2, c, .8, 20, seed=8, taper=.2), 'width="200" height="12" preserveAspectRatio="none"')
    t = ''.join(f'<path d="M{x+.5} 0v{h}" stroke="{c}" stroke-width="{w}"/>' for x, h, w in [(i*8, 11 if i == 0 else 8 if i == 6 else 5, 1.2 if i % 6 == 0 else .8) for i in range(12)])
    save('scale'+s, (96, 14), t+f'<path d="M0 .7h96" stroke="{c}" stroke-width="1.4"/>', 'width="96" height="14"')
for s, c in (('', RED), ('-n', ROSE)):
    r = random.Random(11); b = ''; S, m = 160, 13
    for k in range(2): # a loop of red pencil gone round nearly twice
        pts = []; N = 72
        for i in range(N+8):
            t = (i/N+.04*k)*4; e = int(t) % 4; f = t-int(t); q = m+(-3.2 if k else 0)+math.sin(i*.5+k*2)*1.1; a = q+f*(S-2*q)
            x, y = [(a, q), (S-q, a), (S-a, S-q), (q, S-a)][e]; cx = 7*math.exp(-(min(f, 1-f)/.05)**2)
            x += (cx if x < S/2 else -cx)*.45; y += (cx if y < S/2 else -cx)*.45; pts.append((x, y))
        b += stroke(pts, 3.2 if not k else 1.9, c, taper=.4, seed=k+30, op=.95 if not k else .8)
    save('pick'+s, (S, S), b, 'width="160" height="160"')
def brush(n, seed):
    """a patch of paint brushed out on paper: flat inside, ragged where the brush lifts"""
    r = random.Random(seed); W, H = 134, 104; rows = 9; top = []; L, R = [], []
    for i in range(rows*4+1):
        y = 5+(H-11)*i/(rows*4); k = i % 4; row = i//4; r2 = random.Random(seed*100+row); ex, ey = r2.uniform(1.5, 8), r2.uniform(1.5, 9); g = abs(k-2)/2
        L.append((ex*.6+g*2.6+r.uniform(0, 1.2), y)); R.append((W-ey-g*2.4-r.uniform(0, 1.6), y))
    p = L+R[::-1]; d = 'M'+'L'.join(f'{x:.1f} {y:.1f}' for x, y in p)+'Z'; extra = ''
    for i in range(7): y = r.uniform(10, H-10); x = W-r.uniform(3, 9); extra += f'<path d="M{x-12:.1f} {y:.1f}L{min(W-1.5, x+r.uniform(2, 7)):.1f} {y+r.uniform(-.6, .6):.1f}" stroke="#000" stroke-width="{r.uniform(.7, 1.9):.1f}" stroke-linecap="round"/>'
    save(n, (W, H), f'<path d="{d}"/>'+extra, f'width="{W}" height="{H}" preserveAspectRatio="none"')
for i in range(3): brush(f'brush{i+1}', i+1)
open(OUT, 'w').write('/* made by tools/marks.py */\n:root, #home, #loading {\n' + '\n'.join(DAY) + '\n}\n#app.night {\n' + '\n'.join(NIGHT) + '\n}\n')
