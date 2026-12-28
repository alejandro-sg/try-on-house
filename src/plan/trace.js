/* The first thing a ray hits in the house. rust/trace.rs does the work, compiled to data/trace.wasm; a browser without
 * WebAssembly SIMD (before 2023) gets the same answers from three-mesh-bvh, about ten times slower. */

/** `positions`: x, y, z of every corner, `indices`: three corners a triangle, `wasm`: the bytes of trace.wasm, or null.
 * Gives first(from, direction, far) -> triangle or -1; how far away it was is then in .distance */
export async function createTracer(positions, indices, wasm) {
  if (wasm) try { return withWasm(positions, indices, (await WebAssembly.instantiate(wasm)).instance.exports); } catch (e) { console.info('trace.wasm not used:', e && e.message); }
  return withBvh(positions, indices);
}

function withWasm(positions, indices, rust) {
  const at = rust.alloc(positions.byteLength), index = rust.alloc(indices.byteLength), ray = rust.alloc(28), hit = rust.alloc(4), distance = rust.alloc(4);
  new Float32Array(rust.memory.buffer, at, positions.length).set(positions);
  new Uint32Array(rust.memory.buffer, index, indices.length).set(indices);
  rust.build(at, index, indices.length / 3);
  const R = new Float32Array(rust.memory.buffer, ray, 7), H = new Int32Array(rust.memory.buffer, hit, 1), D = new Float32Array(rust.memory.buffer, distance, 1); // only now: building may move the memory
  return {
    distance: 0,
    first(o, d, far = 1e4) {
      R[0] = o[0]; R[1] = o[1]; R[2] = o[2]; R[3] = d[0]; R[4] = d[1]; R[5] = d[2]; R[6] = far;
      rust.trace(ray, 1, hit, distance); this.distance = D[0];
      return H[0];
    },
  };
}

async function withBvh(positions, indices) {
  const [THREE, { MeshBVH }] = await Promise.all([import('three'), import('three-mesh-bvh')]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(positions, 3)); g.setIndex(new THREE.BufferAttribute(indices, 1));
  const bvh = new MeshBVH(g, { indirect: true }), ray = new THREE.Ray();
  return {
    distance: 0,
    first(o, d, far = 1e4) {
      ray.origin.fromArray(o); ray.direction.fromArray(d);
      const h = bvh.raycastFirst(ray, THREE.DoubleSide, 0, far); this.distance = h ? h.distance : far;
      return h ? h.faceIndex : -1;
    },
  };
}
