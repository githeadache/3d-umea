import * as THREE from 'three';

// Markhöjd (m över älvens yta) ur datafilens rutnät. Sätts när staden laddas;
// innan dess är marken platt (0).
let T = null;
export function setTerrain(t) { T = t || null; }

export function groundAt(x, z) {
  if (!T) return 0;
  const fx = Math.min(T.nx - 1.001, Math.max(0, (x - T.x0) / T.step));
  const fz = Math.min(T.nz - 1.001, Math.max(0, (z - T.z0) / T.step));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * T.nx + i, h = T.h;
  return ((h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + T.nx] * (1 - u) + h[k + T.nx + 1] * u) * v) / 10;
}

// Terrängmesh: ett rutnät i datans upplösning, färgat som stadsmark
export function terrainGeometry() {
  const { nx, nz, x0, z0, step, h } = T;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos[k * 3] = x0 + i * step; pos[k * 3 + 1] = h[k] / 10; pos[k * 3 + 2] = z0 + j * step;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let n = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[n++] = a; idx[n++] = c; idx[n++] = b; idx[n++] = b; idx[n++] = c; idx[n++] = d;
  }
  const uv = new Float32Array(nx * nz * 2);
  for (let k = 0; k < nx * nz; k++) { const [u, v] = groundUv(pos[k * 3], pos[k * 3 + 2]); uv[k * 2] = u; uv[k * 2 + 1] = v; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}
export const hasTerrain = () => !!T;

// Texturkoordinat i satellitbilden (data/ground.jpg täcker terrängrutnätet)
export function groundUv(x, z) {
  const W = (T.nx - 1) * T.step, H = (T.nz - 1) * T.step;
  return [Math.min(1, Math.max(0, (x - T.x0) / W)), 1 - Math.min(1, Math.max(0, (z - T.z0) / H))];
}
