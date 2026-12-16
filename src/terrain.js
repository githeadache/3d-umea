import * as THREE from 'three';
import { digFloor, isTunnel, FLOOR } from './dig.js';

// Markhöjd (m över älvens yta) ur datafilens rutnät. Sätts när staden laddas;
// innan dess är marken platt (0).
let T = null;
export function setTerrain(t) { T = t || null; }

// Marken inklusive öppna schakt (stationstunneln)
export function groundAt(x, z) { return digFloor(x, z) ?? surfaceAt(x, z); }
// Golvet under en punkt: nere i tunneln gäller tunnelgolvet, inte gatan ovanför
export const groundUnder = (x, z, y) => (isTunnel(x, z) && y < surfaceAt(x, z) - 0.4 ? FLOOR : groundAt(x, z));
// Markytan som om schakten vore igenfyllda (vägar och markbilder)
export function surfaceAt(x, z) {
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
// Del av terrängen som täcker en ruta (samma hörn och trianglar som helheten)
export function terrainPatch(x0, z0, x1, z1) {
  const c = (v, n) => Math.max(0, Math.min(n - 1, v)), i0 = c(Math.floor((x0 - T.x0) / T.step), T.nx), i1 = c(Math.ceil((x1 - T.x0) / T.step), T.nx), j0 = c(Math.floor((z0 - T.z0) / T.step), T.nz), j1 = c(Math.ceil((z1 - T.z0) / T.step), T.nz);
  const w = i1 - i0 + 1, pos = [], nor = [], uv = [], idx = [], H = (i, j) => T.h[c(j, T.nz) * T.nx + c(i, T.nx)] / 10;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = T.x0 + i * T.step, z = T.z0 + j * T.step, nx = H(i - 1, j) - H(i + 1, j), nz = H(i, j - 1) - H(i, j + 1), L = Math.hypot(nx, 2 * T.step, nz);
    pos.push(x, H(i, j), z); nor.push(nx / L, (2 * T.step) / L, nz / L); uv.push(...groundUv(x, z));
  }
  for (let j = 0; j < j1 - j0; j++) for (let i = 0; i < i1 - i0; i++) { const a = j * w + i, b = a + 1, d = a + w, e = d + 1; idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
export const hasTerrain = () => !!T;

// Texturkoordinat i satellitbilden (data/ground.jpg täcker terrängrutnätet)
export function groundUv(x, z) {
  const W = (T.nx - 1) * T.step, H = (T.nz - 1) * T.step;
  return [Math.min(1, Math.max(0, (x - T.x0) / W)), 1 - Math.min(1, Math.max(0, (z - T.z0) / H))];
}
