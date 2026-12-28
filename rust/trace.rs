//! First hit of many rays among the triangles of a house: the slow part of working out its light.
//! No crates. `npm run build:wasm` compiles it to public/data/trace.wasm; src/plan/trace.js is the only caller.
//!
//! A tree of boxes (split by surface area) is walked nearest side first. Hits count on both sides of a triangle, and its
//! edges are a hair wider than they are, so that no light leaks through the seam between two of them.
#![allow(static_mut_refs)] // one thread, one tree
use core::arch::wasm32::*;

const LEAF: usize = 4;
const BINS: usize = 16;
const EDGE: f32 = 1e-5;

#[derive(Clone, Copy)]
struct Bounds { lo: [f32; 3], hi: [f32; 3] }
impl Bounds {
    const EMPTY: Bounds = Bounds { lo: [f32::INFINITY; 3], hi: [f32::NEG_INFINITY; 3] };
    fn add(&mut self, o: &Bounds) { for a in 0..3 { self.lo[a] = self.lo[a].min(o.lo[a]); self.hi[a] = self.hi[a].max(o.hi[a]); } }
    fn add_point(&mut self, p: [f32; 3]) { self.add(&Bounds { lo: p, hi: p }); }
    fn middle(&self, a: usize) -> f32 { (self.lo[a] + self.hi[a]) * 0.5 }
    fn area(&self) -> f32 {
        let d = [self.hi[0] - self.lo[0], self.hi[1] - self.lo[1], self.hi[2] - self.lo[2]];
        d[0] * d[1] + d[1] * d[2] + d[2] * d[0]
    }
}

/// `count` 0: a branch, its left child comes next and `at` is the right one. Otherwise a leaf with triangles at..at+count.
struct Node { lo: v128, hi: v128, at: u32, count: u32, axis: usize }
/// a corner, the two edges from it, and its number in the index list
struct Triangle { p: [f32; 3], e1: [f32; 3], e2: [f32; 3], id: i32 }

static mut NODES: Vec<Node> = Vec::new();
static mut TRIANGLES: Vec<Triangle> = Vec::new();

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }

/// Room for the page to put its data in; kept as long as the module lives
#[unsafe(no_mangle)]
pub extern "C" fn alloc(bytes: usize) -> *mut u64 { Box::leak(vec![0u64; bytes.div_ceil(8)].into_boxed_slice()).as_mut_ptr() }

/// The cheapest cut: axis and the bin it comes after
fn best_split(ids: &[u32], boxes: &[Bounds], middles: &Bounds) -> Option<(f32, usize, usize)> {
    let mut best: Option<(f32, usize, usize)> = None;
    for axis in 0..3 {
        if middles.hi[axis] - middles.lo[axis] < 1e-6 { continue; }
        let mut bins = [(Bounds::EMPTY, 0usize); BINS];
        for &i in ids { let b = &boxes[i as usize]; let bin = &mut bins[bin_of(b, middles, axis)]; bin.0.add(b); bin.1 += 1; }
        let mut right = [f32::INFINITY; BINS];
        let (mut sum, mut n) = (Bounds::EMPTY, 0);
        for k in (1..BINS).rev() { sum.add(&bins[k].0); n += bins[k].1; if n > 0 { right[k] = sum.area() * n as f32; } }
        let (mut sum, mut n) = (Bounds::EMPTY, 0);
        for k in 0..BINS - 1 {
            sum.add(&bins[k].0); n += bins[k].1;
            if n == 0 { continue; }
            let cost = sum.area() * n as f32 + right[k + 1];
            if cost.is_finite() && best.is_none_or(|b| cost < b.0) { best = Some((cost, axis, k)); }
        }
    }
    best
}
fn bin_of(b: &Bounds, middles: &Bounds, axis: usize) -> usize {
    (((b.middle(axis) - middles.lo[axis]) / (middles.hi[axis] - middles.lo[axis]) * BINS as f32) as usize).min(BINS - 1)
}

fn grow(ids: &mut [u32], first: usize, boxes: &[Bounds], nodes: &mut Vec<Node>) {
    let (mut all, mut middles) = (Bounds::EMPTY, Bounds::EMPTY);
    for &i in ids.iter() { let b = &boxes[i as usize]; all.add(b); middles.add_point([b.middle(0), b.middle(1), b.middle(2)]); }
    let me = nodes.len();
    nodes.push(Node { lo: f32x4(all.lo[0], all.lo[1], all.lo[2], 0.0), hi: f32x4(all.hi[0], all.hi[1], all.hi[2], f32::INFINITY), at: first as u32, count: ids.len() as u32, axis: 0 });
    if ids.len() <= LEAF { return; }
    let Some((_, axis, bin)) = best_split(ids, boxes, &middles) else { return }; // all in one spot
    let mut cut = 0;
    for i in 0..ids.len() { if bin_of(&boxes[ids[i] as usize], &middles, axis) <= bin { ids.swap(i, cut); cut += 1; } }
    let (left, right) = ids.split_at_mut(cut);
    grow(left, first, boxes, nodes);
    nodes[me].at = nodes.len() as u32; nodes[me].count = 0; nodes[me].axis = axis;
    grow(right, first + cut, boxes, nodes);
}

/// Builds the tree. `positions`: x, y, z of every corner; `indices`: three corners a triangle
#[unsafe(no_mangle)]
pub unsafe extern "C" fn build(positions: *const f32, indices: *const u32, triangles: usize) {
    let corner = |k: usize| { let v = *indices.add(k) as usize * 3; [*positions.add(v), *positions.add(v + 1), *positions.add(v + 2)] };
    let mut boxes = Vec::with_capacity(triangles);
    for t in 0..triangles { let mut b = Bounds::EMPTY; for c in 0..3 { b.add_point(corner(t * 3 + c)); } boxes.push(b); }
    let mut ids: Vec<u32> = (0..triangles as u32).collect();
    let mut nodes = Vec::new();
    if triangles > 0 { grow(&mut ids, 0, &boxes, &mut nodes); }
    TRIANGLES = ids.iter().map(|&i| {
        let k = i as usize * 3; let p = corner(k);
        Triangle { p, e1: sub(corner(k + 1), p), e2: sub(corner(k + 2), p), id: i as i32 }
    }).collect();
    NODES = nodes;
}

/// Does the ray pass the box before `far`? The fourth lane holds 0 and `far`
#[inline(always)]
fn meets(n: &Node, o: v128, inv: v128, far: f32) -> bool {
    let a = f32x4_mul(f32x4_sub(n.lo, o), inv); let b = f32x4_mul(f32x4_sub(n.hi, o), inv);
    let near = f32x4_replace_lane::<3>(f32x4_pmin(a, b), 0.0); let away = f32x4_replace_lane::<3>(f32x4_pmax(a, b), far);
    let near = f32x4_pmax(near, i32x4_shuffle::<2, 3, 0, 1>(near, near)); let near = f32x4_pmax(near, i32x4_shuffle::<1, 0, 3, 2>(near, near));
    let away = f32x4_pmin(away, i32x4_shuffle::<2, 3, 0, 1>(away, away)); let away = f32x4_pmin(away, i32x4_shuffle::<1, 0, 3, 2>(away, away));
    f32x4_extract_lane::<0>(near) <= f32x4_extract_lane::<0>(away) * 1.000001
}

/// `rays`: origin, direction, farthest distance (7 numbers each). Writes the triangle hit first, or -1, and how far it is
#[unsafe(no_mangle)]
pub unsafe extern "C" fn trace(rays: *const f32, count: usize, hit: *mut i32, distance: *mut f32) {
    if NODES.is_empty() { for q in 0..count { *hit.add(q) = -1; } return; }
    let mut stack = [0u32; 128];
    for q in 0..count {
        let r = rays.add(q * 7);
        let (o, d) = ([*r, *r.add(1), *r.add(2)], [*r.add(3), *r.add(4), *r.add(5)]);
        let over = |v: f32| 1.0 / if v.abs() < 1e-12 { 1e-12f32.copysign(v) } else { v }; // never 0 x infinity
        let (from, inv) = (f32x4(o[0], o[1], o[2], 0.0), f32x4(over(d[0]), over(d[1]), over(d[2]), 1.0));
        let (mut best, mut id, mut top) = (*r.add(6), -1, 1);
        stack[0] = 0;
        while top > 0 {
            top -= 1;
            let k = stack[top]; let n = NODES.get_unchecked(k as usize);
            if !meets(n, from, inv, best) { continue; }
            if n.count == 0 {
                let (near, far) = if d[n.axis] >= 0.0 { (k + 1, n.at) } else { (n.at, k + 1) };
                stack[top] = far; stack[top + 1] = near; top += 2;
                continue;
            }
            for t in TRIANGLES.get_unchecked(n.at as usize..(n.at + n.count) as usize) {
                let p = cross(d, t.e2); let det = dot(t.e1, p);
                if det == 0.0 { continue; }
                let (inv, s) = (1.0 / det, sub(o, t.p));
                let u = dot(s, p) * inv;
                if !(-EDGE..=1.0 + EDGE).contains(&u) { continue; }
                let c = cross(s, t.e1); let v = dot(d, c) * inv;
                if v < -EDGE || u + v > 1.0 + EDGE { continue; }
                let far = dot(t.e2, c) * inv;
                if far >= 0.0 && far < best { best = far; id = t.id; }
            }
        }
        *hit.add(q) = id; *distance.add(q) = best;
    }
}
