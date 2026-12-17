import * as THREE from 'three';
import { buildBuildings, BuildingGrid } from './buildings.js';
import { buildTrees, buildNearTrees } from './trees.js';
import { buildBus } from './bus.js';
import { snowAll } from './season.js';
import { DETAIL_DIST } from './details.js';
import { createMinimap } from './minimap.js';
import { buildTraffic } from './traffic.js';
import { profiles } from './bridges.js';
import { buildLamps, buildCars, buildCabs, buildMills, buildPortals, buildFurniture, buildHedges } from './props.js';
import { buildBoats } from './boats.js';
import { buildArt } from './art.js';
import { groundMaterial, orthoMaterial, orthoTiles } from './ground.js';
import { setTerrain, groundUnder, surfaceAt, terrainGeometry, terrainPatch, hasTerrain, groundUv } from './terrain.js';
import { setDig } from './dig.js';
import { buildStation, cutHole, touchesDig } from './station.js';
import { buildTorget } from './torget.js';
import { buildUmeaC } from './umea-c.js';
import { buildCentrum, prepCentrum } from './centrum.js';
import { Decks } from './airspace.js';
import { buildResecentrum } from './resecentrum.js';

// Markskikten (mark, gräs, vatten, vägar …) ligger bara centimeter ovanför
// varandra. Djupbufferten kan inte skilja dem på avstånd (z-fighting = flimmer),
// så de ritas utan djupskrivning i fast ordning, som en målare: senare skikt
// hamnar alltid överst. Hus, träd och broar ritas efteråt med vanligt djup.
const LAYER = { ground: -9, urban: -8, green: -7, paved: -6, water: -5, rail: -4, road: -3, marking: -2 };
// Terrängen själv skriver djup (så att kullar skymmer det som ligger bakom),
// skikten ovanpå den skriver inte djup men dras fram med polygonOffset.
function flatMat(mat, order, mesh) {
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -8;
  mesh.renderOrder = order;
  mesh.userData.noCast = true; // ligger på marken
  return mesh;
}
const gy = (x, z) => Math.max(0, surfaceAt(x, z));
// Tät ut en linje så att den kan följa terrängen
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

// Bygger Umeå ur den förbehandlade OSM-datan. Allt slås ihop till ett fåtal
// meshar (en per materialtyp) så att Quest klarar det med få draw calls.

const Y = { green: 0.04, water: 0.07, rail: 0.1, road: 0.12, path: 0.15 };

function hash(n) {
  n = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

function stripClosed(r) {
  const a = r[0], b = r[r.length - 1];
  return a[0] === b[0] && a[1] === b[1] ? r.slice(0, -1) : r;
}

function signedArea(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

// Platta polygoner (vatten, grönytor)
// ---- Marktexturer (ritas i canvas, inga bildfiler) ----
function tex(cv, renderer) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
const noiseFill = (g, w, h, base, amp, n) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { const v = (Math.random() - 0.5) * amp; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
};
// En ruta = 2,5 m bred × 16 m: 5 m parkeringsruta, 6 m körfil, 5 m parkeringsruta
function parkingCanvas() {
  const W = 64, H = 410, cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = cv.getContext('2d');
  noiseFill(g, W, H, '#5d5f63', 0.12, 1500);
  g.fillStyle = 'rgba(235,235,230,0.9)';
  const m = H / 16;
  g.fillRect(0, 0, 3, 5 * m); g.fillRect(0, 11 * m, 3, 5 * m);           // skiljelinjer mellan platserna
  g.fillRect(0, 5 * m - 2, W, 2); g.fillRect(0, 11 * m, W, 2);            // slutlinjer mot körfilen
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(W * 0.3, 1.2 * m, W * 0.4, 2.6 * m); g.fillRect(W * 0.3, 12.2 * m, W * 0.4, 2.6 * m); // oljefläckar
  return cv;
}
// En ruta = 4 × 4 m gatsten (ca 12 × 12 cm) i rader, med fogar och färgvariation
function settsCanvas() {
  const S = 512, cv = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = cv.getContext('2d');
  g.fillStyle = '#8f8a82'; g.fillRect(0, 0, S, S);
  const n = 32, w = S / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n + 1; c++) {
    const x = (c + (r % 2) * 0.5) * w - w / 2, v = 160 + Math.random() * 45, t = Math.random() * 14;
    g.fillStyle = `rgb(${v + t},${v + t * 0.6},${v - 8})`;
    g.fillRect(x + 1, r * w + 1, w - 2, w - 2);
  }
  return cv;
}

// Stadsmark i centrum (trottoar, torg, hårdgjord gård) som en mjuk mask: raderna på
// 2 m-rutnätet ritas i en canvas (en färgkanal per typ), suddas lite och läses
// bilinjärt i shadern – kanterna blir jämna i stället för trappstegade.
function buildUrban(runs, renderer) {
  const RAD = 950, C = 2, N = (RAD * 2) / C;
  const cv = Object.assign(document.createElement('canvas'), { width: N, height: N }), g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'lighter';
  const COL = { 1: '#ff0000', 2: '#00ff00', 3: '#0000ff' };
  const cover = new Set();
  for (let k = 0; k < runs.length; k += 4) {
    const x0 = runs[k], z = runs[k + 1], x1 = runs[k + 2], t = runs[k + 3];
    g.fillStyle = COL[t]; g.fillRect((x0 + RAD) / C, (z + RAD) / C, (x1 - x0) / C, 1);
    for (let x = Math.floor(x0 / 10); x <= Math.floor(x1 / 10); x++) cover.add(x + ',' + Math.floor(z / 10));
  }
  const cv2 = Object.assign(document.createElement('canvas'), { width: N, height: N }), g2 = cv2.getContext('2d');
  g2.filter = 'blur(0.8px)'; g2.drawImage(cv, 0, 0);
  const mask = new THREE.CanvasTexture(cv2);
  mask.flipY = false; mask.generateMipmaps = false; mask.minFilter = mask.magFilter = THREE.LinearFilter;
  // Draperat rutnät (10 m) bara där det finns stadsmark (+ en ruta runt om)
  const pos = [], quads = new Set();
  for (const c of cover) { const [i, j] = c.split(',').map(Number); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) quads.add((i + a) + ',' + (j + b)); }
  for (const c of quads) {
    const [i, j] = c.split(',').map(Number), x0 = i * 10, z0 = j * 10, x1 = x0 + 10, z1 = z0 + 10;
    for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) pos.push(x, gy(x, z) + 0.06, z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ transparent: true });
  const uni = { uMask: { value: mask }, uSlabs: { value: tex(slabsCanvas(), renderer) }, uSetts: { value: tex(settsCanvas(), renderer) }, uYard: { value: tex(yardCanvas(), renderer) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvXZ = position.xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vXZ;\nuniform sampler2D uMask, uSlabs, uSetts, uYard;')
      .replace('#include <map_fragment>', `
        vec4 mk = texture2D(uMask, (vXZ + ${RAD.toFixed(1)}) / ${(RAD * 2).toFixed(1)});
        float a1 = smoothstep(0.3, 0.6, mk.r), a2 = smoothstep(0.3, 0.6, mk.g), a3 = smoothstep(0.3, 0.6, mk.b);
        vec3 col = texture2D(uYard, vXZ / 6.0).rgb;
        col = mix(col, texture2D(uSlabs, vXZ / 3.0).rgb, a1);
        col = mix(col, texture2D(uSetts, vXZ / 4.0).rgb, a2);
        diffuseColor.rgb *= col;
        diffuseColor.a *= max(max(a1, a2), a3);
      `);
  };
  return new THREE.Mesh(geo, mat);
}
// (äldre) rader som separata rutor
function buildCells(runs, type, y, uvScale) {
  const pos = [], uv = [], col = [];
  for (let k = 0; k < runs.length; k += 4) {
    if (runs[k + 3] !== type) continue;
    const x0 = runs[k], z0 = runs[k + 1], x1 = runs[k + 2], z1 = z0 + 2;
    const n = Math.max(1, Math.ceil((x1 - x0) / 8));
    for (let s = 0; s < n; s++) {
      const a = x0 + ((x1 - x0) * s) / n, b = x0 + ((x1 - x0) * (s + 1)) / n;
      for (const [x, z] of [[a, z0], [a, z1], [b, z1], [a, z0], [b, z1], [b, z0]]) {
        pos.push(x, gy(x, z) + y, z); uv.push(x / uvScale, z / uvScale); col.push(1, 1, 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
// Rabatt: mörk jord med blomsterklungor, en ruta = 3 × 3 m
function flowerCanvas() {
  const S = 256, cv = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = cv.getContext('2d');
  g.fillStyle = '#4a3b2c'; g.fillRect(0, 0, S, S);
  const cols = ['#c8324a', '#e8c13a', '#f2f0ea', '#8a4fb8', '#e8742c', '#d95c8a'];
  for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(60,100,45,0.9)'; g.beginPath(); g.arc(Math.random() * S, Math.random() * S, 4 + Math.random() * 6, 0, 7); g.fill(); }
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * S, y = Math.random() * S, c = cols[(Math.random() * cols.length) | 0];
    for (let k = 0; k < 14; k++) { g.fillStyle = c; g.beginPath(); g.arc(x + (Math.random() - 0.5) * 18, y + (Math.random() - 0.5) * 18, 1.5 + Math.random() * 2, 0, 7); g.fill(); }
  }
  return cv;
}
// Gräs: en ruta = 6 × 6 m, grönt med strån och fläckar
function grassCanvas() {
  const S = 256, cv = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = cv.getContext('2d');
  g.fillStyle = '#62804c'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '78,100,58' : '120,138,88'},0.25)`; g.beginPath(); g.arc(Math.random() * S, Math.random() * S, 10 + Math.random() * 30, 0, 7); g.fill(); }
  for (let i = 0; i < 5000; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? 'rgba(48,66,36,0.35)' : 'rgba(150,165,110,0.3)'; g.fillRect(Math.random() * S, Math.random() * S, 1, 2 + Math.random() * 2); }
  return cv;
}
// Hårdgjord gård / öppen stadsmark: grå asfalt med lagningar, en ruta = 6 × 6 m
function yardCanvas() {
  const S = 256, cv = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = cv.getContext('2d');
  noiseFill(g, S, S, '#7b7a76', 0.14, 4000);
  for (let i = 0; i < 6; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)'; g.fillRect(Math.random() * S, Math.random() * S, 20 + Math.random() * 60, 15 + Math.random() * 40); }
  return cv;
}
// Trottoar: betongplattor 0,6 m, en ruta = 3 × 3 m
function slabsCanvas() {
  const S = 256, cv = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = cv.getContext('2d');
  g.fillStyle = '#9b9893'; g.fillRect(0, 0, S, S);
  const n = 5, w = S / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const v = 178 + Math.random() * 22;
    g.fillStyle = `rgb(${v},${v - 2},${v - 6})`; g.fillRect(c * w + 1, r * w + 1, w - 2, w - 2);
  }
  noiseFill(g, 0, 0, 'rgba(0,0,0,0)', 0.1, 0);
  for (let i = 0; i < 1200; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)'; g.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
  return cv;
}

function buildFlat(polys, y, colorOf, drape = true, uvOf = null) {
  const pos = [], colr = [], uvs = [];
  const c = new THREE.Color();
  polys.forEach((p, i) => {
    const ring = stripClosed(p.r);
    if (ring.length < 3) return;
    const holes = (p.holes || []).map(stripClosed).filter((h) => h.length >= 3);
    const all = ring.concat(...holes);
    let tris;
    try {
      tris = THREE.ShapeUtils.triangulateShape(
        ring.map((v) => new THREE.Vector2(v[0], v[1])),
        holes.map((h) => h.map((v) => new THREE.Vector2(v[0], v[1]))),
      );
    } catch { return; }
    c.set(colorOf(p, i));
    const uvf = uvOf ? uvOf(p, ring) : null;
    const fixed = p.y != null || !drape;
    const hy = (v) => (p.y != null ? p.y + y : !drape ? y : gy(v[0], v[1]) + y);
    const emit = (a, b, d, depth) => {
      const l = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(d[0] - b[0], d[1] - b[1]), Math.hypot(a[0] - d[0], a[1] - d[1]));
      if (!fixed && l > 12 && depth < 6) {
        const m = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
        const ab = m(a, b), bd = m(b, d), da = m(d, a);
        emit(a, ab, da, depth + 1); emit(ab, b, bd, depth + 1); emit(da, bd, d, depth + 1); emit(ab, bd, da, depth + 1);
        return;
      }
      for (const v of [a, b, d]) { pos.push(v[0], hy(v), v[1]); colr.push(c.r, c.g, c.b); if (uvf) uvs.push(...uvf(v)); }
    };
    for (const t of tris) {
      let [a, b, d] = t.map((k) => all[k]);
      const cy = (b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]);
      if (cy < 0) [b, d] = [d, b];
      emit(a, b, d, 0);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  if (uvOf) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

// Band längs en linje (vägar, räls). heightAt(t) ger y längs linjen (0..1).
function pushRibbon(out, pts, width, heightAt, color, sides = 0) {
  const n = pts.length;
  if (n < 2) return;
  let total = 0;
  const acc = [0];
  for (let i = 1; i < n; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc.push(total); }
  if (total < 0.5) return;
  const L = [], R = [], H = [];
  const hw = width / 2;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    let nx = -dz, nz = dx;
    // Gering-skarvar: förläng i skarpa svängar men begränsa.
    if (i > 0 && i < n - 1) {
      const d1x = p[0] - a[0], d1z = p[1] - a[1], l1 = Math.hypot(d1x, d1z) || 1;
      const m = Math.max(0.5, (-d1z / l1) * nx + (d1x / l1) * nz);
      nx /= m; nz /= m;
    }
    L.push([p[0] + nx * hw, p[1] + nz * hw]);
    R.push([p[0] - nx * hw, p[1] - nz * hw]);
    H.push(typeof heightAt === 'function' ? heightAt(acc[i] / total, p) : heightAt[i]);
  }
  const { pos, nor, col } = out;
  const push = (x, y, z, nx2, ny, nz2) => { pos.push(x, y, z); nor.push(nx2, ny, nz2); col.push(color.r, color.g, color.b); };
  for (let i = 0; i < n - 1; i++) {
    const l0 = L[i], l1 = L[i + 1], r0 = R[i], r1 = R[i + 1], h0 = H[i], h1 = H[i + 1];
    // Vänd så att normalen pekar uppåt
    const cy = (l1[1] - l0[1]) * (r0[0] - l0[0]) - (l1[0] - l0[0]) * (r0[1] - l0[1]);
    if (cy >= 0) {
      push(l0[0], h0, l0[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0); push(r0[0], h0, r0[1], 0, 1, 0);
      push(r0[0], h0, r0[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0); push(r1[0], h1, r1[1], 0, 1, 0);
    } else {
      push(l0[0], h0, l0[1], 0, 1, 0); push(r0[0], h0, r0[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0);
      push(r0[0], h0, r0[1], 0, 1, 0); push(r1[0], h1, r1[1], 0, 1, 0); push(l1[0], h1, l1[1], 0, 1, 0);
    }
    if (sides > 0) {
      // Brobaneskant ned till brons underkant (dubbelsidigt material)
      for (const [s0, s1] of [[l0, l1], [r0, r1]]) {
        push(s0[0], h0, s0[1], 0, 0, 1); push(s1[0], h1, s1[1], 0, 0, 1); push(s1[0], h1 - sides, s1[1], 0, 0, 1);
        push(s0[0], h0, s0[1], 0, 0, 1); push(s1[0], h1 - sides, s1[1], 0, 0, 1); push(s0[0], h0 - sides, s0[1], 0, 0, 1);
      }
    }
  }
}

// Bank under en upphöjd väg: slänt 1:1,5 från vägkanten ned till marken på båda sidor
function pushBank(out, pts, width, ys, color) {
  const n = pts.length, hw = width / 2, { pos, nor, col } = out;
  const push = (x, y, z, nx, ny, nz) => { pos.push(x, y, z); nor.push(nx, ny, nz); col.push(color.r, color.g, color.b); };
  const E = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, p = pts[i];
    E.push([nx, nz, p]);
  }
  for (const s of [1, -1]) for (let i = 0; i < n - 1; i++) {
    const row = (k) => {
      const [nx, nz, p] = E[k], ex = p[0] + s * nx * hw, ez = p[1] + s * nz * hw;
      const drop = Math.max(0, ys[k] - gy(ex, ez)), ox = ex + s * nx * drop * 1.5, oz = ez + s * nz * drop * 1.5;
      return [ex, ys[k], ez, ox, gy(ox, oz) - 0.05, oz, s * nx * 0.55, s * nz * 0.55];
    };
    const r0 = row(i), r1 = row(i + 1);
    // Trianglar med framsidan uppåt-utåt (annars ritas de som baksidor, mörka)
    const tri = (A, B, C) => {
      const cy = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
      if (cy < 0) [B, C] = [C, B];
      for (const P of [A, B, C]) push(P[0], P[1], P[2], r0[6], 0.83, r0[7]);
    };
    const e0 = r0.slice(0, 3), e1 = r1.slice(0, 3), o0 = r0.slice(3, 6), o1 = r1.slice(3, 6);
    tri(e0, e1, o1); tri(e0, o1, o0);
  }
}

function buildLines(data) {
  const ground = { pos: [], nor: [], col: [] };
  const railG = { pos: [], nor: [], col: [] };
  const marks = { pos: [], nor: [], col: [] };
  const bridge = { pos: [], nor: [], col: [] };
  const asphalt = new THREE.Color('#4a4d52');
  const minor = new THREE.Color('#5e6064');
  const path = new THREE.Color('#8d877c');
  const stone = new THREE.Color('#98938a');
  const rail = new THREE.Color('#5f5a54');
  const white = new THREE.Color('#e8e8e2');
  const pillars = [];

  // Ordning inom meshen = ritordning: gångvägar först, stora vägar sist (överst)
  const rank = (r) => (r.k === 'pedestrian' ? 1 : r.w <= 3 ? 0 : r.w < 8 ? 2 : 3);
  const roads = data.roads.slice().sort((a, b) => rank(a) - rank(b));
  const drape = (lift) => (t, p) => gy(p[0], p[1]) + lift;
  for (const r of roads) {
    const c = r.k === 'pedestrian' ? stone : r.w >= 8 ? asphalt : r.w >= 4 ? minor : path;
    if (r.b || r.hid) continue; // broar: se nedan; hid: syns redan i rampernas markbild (stationstunneln)
    {
      const pts = densify(r.p, 10);
      pushRibbon(ground, pts, r.w, drape(r.w <= 3 ? Y.path : Y.road), c);
      if (r.w >= 8 && r.k !== 'pedestrian') dashed(marks, pts, white);
    }
  }
  // Övergångsställen: zebrarandor i vägens riktning, 0,5 m breda och 3 m långa med 0,5 m mellanrum,
  // kritvita så att de syns på håll. Vid signalreglerade dessutom en stopplinje före på var sida.
  const zebra = new THREE.Color('#ffffff');
  const xs = data.crossings || [];
  for (let i = 0; i < xs.length; i += 5) {
    const x = xs[i], z = xs[i + 1], a = xs[i + 3] / 100, w = xs[i + 4] / 10;
    const dx = Math.cos(a), dz = Math.sin(a), nx = -dz, nz = dx;
    for (let k = -w / 2 + 0.45; k <= w / 2 - 0.4; k += 1.0) {
      const px = x + nx * k, pz = z + nz * k;
      pushRibbon(marks, [[px - dx * 1.5, pz - dz * 1.5], [px + dx * 1.5, pz + dz * 1.5]], 0.5, (t, p) => gy(p[0], p[1]) + Y.road, zebra);
    }
    if (xs[i + 2]) for (const sd of [1, -1]) {
      const cx = x + dx * sd * 2.2, cz = z + dz * sd * 2.2;
      pushRibbon(marks, [[cx - nx * w / 2, cz - nz * w / 2], [cx + nx * w / 2, cz + nz * w / 2]], 0.3, (t, p) => gy(p[0], p[1]) + Y.road, zebra);
    }
  }
  for (const r of data.rail) {
    if (!r.b) pushRibbon(railG, densify(r.p, 10), 3.5, drape(Y.rail), rail);
  }

  // Broar och påfartsbankar ur höjdprofilerna (bridges.js). Banken ritas där vägen ligger mer än
  // 0,4 m över marken; lägre än så syns vägen på marken under.
  const bank = new THREE.Color('#4b5438');
  for (const pr of profiles(data).list) {
    const c = pr.rail ? rail : pr.k === 'pedestrian' ? stone : pr.w >= 8 ? asphalt : pr.w >= 4 ? minor : path;
    const n = pr.x.length, show = (q) => pr.br[q] || pr.y[q] - pr.g[q] > 0.42;
    for (let q = 0; q < n; q++) {
      if (!show(q)) continue;
      let e = q;
      while (e + 1 < n && show(e + 1)) e++;
      const a = Math.max(0, q - 1), b = Math.min(n - 1, e + 1);
      // Dela i bro- och bankdelar (med en gemensam punkt i skarven)
      for (let i = a; i < b;) {
        const isB = pr.br[i + 1] && pr.br[i] ? 1 : 0;
        let j = i + 1;
        while (j < b && (pr.br[j + 1] && pr.br[j] ? 1 : 0) === isB) j++;
        const pts = [], ys = [];
        for (let k = i; k <= j; k++) { pts.push([pr.x[k], pr.z[k]]); ys.push(pr.y[k]); }
        if (isB) pushRibbon(bridge, pts, pr.rail ? 5 : pr.w + 1, ys, c, 1.2);
        else { pushRibbon(bridge, pts, pr.rail ? 3.5 : pr.w, ys, c); pushBank(bridge, pts, pr.rail ? 3.5 : pr.w, ys, bank); }
        i = j;
      }
      q = e;
    }
    // Pelare var 35:e meter under brobanan, inte mitt i vägar och järnvägar under
    const under = pr.req.filter((r) => !r.water);
    for (let q = 0, next = 17; q < n; q++) {
      if (!pr.br[q] || pr.s[q] < next) continue;
      next = pr.s[q] + 35;
      const h = pr.y[q] - 1.2 - pr.g[q];
      if (h > 2 && !under.some((r) => Math.abs(r.s - pr.s[q]) < 7)) pillars.push([pr.x[q], pr.z[q], h, pr.g[q]]);
    }
  }

  const mk = (o, side) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side }));
  };
  const flat = (o, order) => { const m = mk(o, THREE.FrontSide); return flatMat(m.material, order, m); };
  const meshes = [flat(railG, LAYER.rail), flat(ground, LAYER.road), flat(marks, LAYER.marking), mk(bridge, THREE.DoubleSide)];

  if (pillars.length) {
    const geo = new THREE.BoxGeometry(1.4, 1, 1.4).translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#8d8a84' }), pillars.length);
    const m = new THREE.Matrix4();
    pillars.forEach((p, i) => inst.setMatrixAt(i, m.makeScale(1, p[2], 1).setPosition(p[0], p[3] || 0, p[1])));
    meshes.push(inst);
  }
  return meshes;
}

// Streckad mittlinje: 3 m streck, 6 m mellanrum
function dashed(out, pts, color) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.1) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    for (let s = Math.ceil(acc / 9) * 9 - acc; s < L; s += 9) {
      const e = Math.min(L, s + 3);
      pushRibbon(out, [[a[0] + dx * s, a[1] + dz * s], [a[0] + dx * e, a[1] + dz * e]], 0.18, (t, p) => gy(p[0], p[1]) + Y.road, color);
    }
    acc += L;
  }
}

export async function loadCity(renderer, url, version = '') {
  const res = await fetch(url + version);
  const data = await res.json();
  // Satellitbild som mark (Sentinel-2 cloudless 2016, EOX, CC BY 4.0)
  // eller Lantmäteriets ortofoto (data/ortho, se scripts/lm-ortho.mjs) om det finns
  let groundTex = null, photo = false;
  if (data.ortho2) {
    groundTex = await new THREE.TextureLoader().loadAsync(new URL('ortho/base.webp', url).href + version).catch(() => null);
    photo = !!groundTex;
  }
  if (data.ortho) {
    groundTex ||= await new THREE.TextureLoader().loadAsync(new URL('ground.jpg', url).href + version).catch(() => null);
    if (groundTex) {
      groundTex.colorSpace = THREE.SRGBColorSpace;
      groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      groundTex.wrapS = groundTex.wrapT = THREE.ClampToEdgeWrapping;
    }
  }
  const group = new THREE.Group();

  const b = data.bounds;
  const mkGround = (side) => (photo ? orthoMaterial(groundTex, renderer, { side }) : groundMaterial(groundTex, data, renderer, side));
  let sharp = null;
  setTerrain(data.terrain); setDig(data.dig);
  if (hasTerrain()) {
    // Stadsmark i datans område, omgiven av en sluttande kant ut mot horisonten
    const t = terrainGeometry();
    const groundMat = groundTex ? mkGround(THREE.FrontSide) : new THREE.MeshLambertMaterial({ color: '#8a8b7d' });
    const terrain = new THREE.Mesh(t, groundMat);
    if (data.dig) cutHole(groundMat);
    terrain.renderOrder = LAYER.ground; terrain.userData.keep = true; terrain.userData.noCast = true; terrain.userData.flat = photo;
    group.add(terrain);
    group.add(apron(data.terrain, groundTex, groundTex && mkGround(THREE.DoubleSide)));
    if (photo) {
      sharp = orthoTiles(data.ortho2, new URL('ortho/', url), version, renderer, terrainPatch, (m) => { if (data.dig && touchesDig(m)) cutHole(m.material); snowAll(m); return flatMat(m.material, LAYER.ground + 0.5, m); });
      group.add(sharp.group);
    }
  } else {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#6d7a5a' }));
    ground.renderOrder = LAYER.ground;
    group.add(ground);
  }

  // Med satellitbild syns gräs och skog redan i marken; då ritas bara idrottsplaner
  // Gräsytor och parker ritas alltid med grästextur (satellitbilden är för suddig i staden);
  // skog syns i satellitbilden
  const greenPolys = photo ? [] : groundTex ? data.green.filter((p) => p.k !== 'wood') : data.green;
  const greenGeo = buildFlat(greenPolys, 0.08, (p, i) => (p.k === 'wood' ? '#3f5e37' : p.p ? '#9cc27f' : ['#d8ddd0', '#e2e5da', '#d0d6c8'][i % 3]), true, () => (v) => [v[0] / 6, v[1] / 6]);
  const green = new THREE.Mesh(greenGeo, new THREE.MeshLambertMaterial({ vertexColors: true, map: tex(grassCanvas(), renderer) }));
  group.add(flatMat(green.material, LAYER.green, green));

  // Parkeringar: asfalt med vita rutor i två rader längs ytans längsta kant.
  // Torg: gatsten i rader med ljusare stråk.
  const paved = data.paved || [];
  const parkUv = (p, ring) => {
    let best = 0, ux = 1, uz = 0;
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L > best) { best = L; ux = (b[0] - a[0]) / L; uz = (b[1] - a[1]) / L; }
    }
    const o = ring[0];
    return (v) => { const dx = v[0] - o[0], dz = v[1] - o[1]; return [(dx * ux + dz * uz) / 2.5, (-dx * uz + dz * ux) / 16]; };
  };
  const squareUv = () => (v) => [v[0] / 4, v[1] / 4];
  if (data.urban?.length && !photo) {
    const u = buildUrban(data.urban, renderer);
    u.userData.noExport = true; // ritas helt i shader (masker); i exporten syns marktexturen i stället
    group.add(flatMat(u.material, LAYER.urban, u));
  }
  const parkMesh = new THREE.Mesh(buildFlat(paved.filter((p) => p.k !== 'sq'), 0.1, () => '#ffffff', true, parkUv),
    new THREE.MeshLambertMaterial({ vertexColors: true, map: tex(parkingCanvas(), renderer) }));
  group.add(flatMat(parkMesh.material, LAYER.paved, parkMesh));
  const sqMesh = new THREE.Mesh(buildFlat(paved.filter((p) => p.k === 'sq'), 0.11, () => '#ffffff', true, squareUv),
    new THREE.MeshLambertMaterial({ vertexColors: true, map: tex(settsCanvas(), renderer) }));
  group.add(flatMat(sqMesh.material, LAYER.paved + 0.5, sqMesh));

  // Rabatter (blommor i fläckar) och fontänbassänger
  const beds = data.beds || [];
  if (beds.length) {
    const bedMesh = new THREE.Mesh(buildFlat(beds.filter((p) => p.k === 'b'), 0.12, () => '#ffffff', true, () => (v) => [v[0] / 3, v[1] / 3]),
      new THREE.MeshLambertMaterial({ vertexColors: true, map: tex(flowerCanvas(), renderer) }));
    group.add(flatMat(bedMesh.material, LAYER.paved + 0.7, bedMesh));
    const pool = new THREE.Mesh(buildFlat(beds.filter((p) => p.k === 'f'), 0.15, () => '#ffffff', true),
      new THREE.MeshPhongMaterial({ color: '#4f88a8', specular: '#cfe6f2', shininess: 80 }));
    pool.material.userData.snowMode = 'flat'; pool.material.userData.snowAmount = 0.85;
    group.add(flatMat(pool.material, LAYER.water + 0.5, pool));
  }
  const waterGeo = buildFlat(data.water, Y.water, () => '#ffffff', false);
  const water = new THREE.Mesh(waterGeo, new THREE.MeshPhongMaterial({ color: '#22404d', specular: '#8fa9b8', shininess: 90 }));
  // Krusningar och himlen speglad efter blickvinkeln
  const waterTime = { value: 0 };
  water.material.onBeforeCompile = (sh) => {
    sh.uniforms.uT = waterTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWp; uniform float uT;
float wh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }
float wave(vec2 p) { return wn(p * 0.9 + uT * vec2(0.5, 0.25)) * 0.5 + wn(p * 0.31 - uT * vec2(0.12, 0.2)) * 0.9 + wn(p * 0.07 + uT * 0.05) * 1.4; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  vec3 toC = cameraPosition - vWp; float wd = length(toC);
  float wk = 0.16 / (1.0 + wd / 180.0);
  float w0 = wave(vWp.xz); vec3 wNor = normalize(vec3((w0 - wave(vWp.xz + vec2(0.35, 0.0))) * wk * 3.0, 1.0, (w0 - wave(vWp.xz + vec2(0.0, 0.35))) * wk * 3.0));
  normal = normalize((viewMatrix * vec4(wNor, 0.0)).xyz);`)
      .replace('#include <opaque_fragment>', `
  float wf = 0.03 + 0.97 * pow(1.0 - clamp(dot(normalize(toC), wNor), 0.0, 1.0), 5.0);
  vec3 wr = reflect(-normalize(toC), wNor);
  outgoingLight = mix(outgoingLight * (0.85 + 0.3 * wn(vWp.xz * 0.012)), mix(vec3(0.52, 0.64, 0.76), vec3(0.16, 0.31, 0.55), clamp(wr.y * 1.6, 0.0, 1.0)), clamp(wf + 0.10, 0.0, 0.85));
  #include <opaque_fragment>`);
  };
  water.material.customProgramCacheKey = () => 'vatten';
  // Vinter: älven isbelagd
  water.material.userData.snowMode = 'flat'; water.material.userData.snowAmount = 0.82;
  group.add(flatMat(water.material, LAYER.water, water));

  // Vinter: vägar, räls och markeringar plogade (lite snö)
  for (const m of buildLines(data)) { if (m.renderOrder === LAYER.road || m.renderOrder === LAYER.marking || m.renderOrder === LAYER.rail) m.material.userData.snowAmount = 0.3; group.add(m); }

  // Hus, träd, lyktor och bilar byggs i rutor om TILE × TILE m. Rutor bortom
  // siktavståndet ritas inte alls (setView), och dimman döljer kanten.
  const TILE = 800, TILE_FLAT = 1600, tiles = new Map();
  const tileAt = (x, z, size = TILE) => {
    const gx = Math.floor(x / size), gz = Math.floor(z / size), k = size + ':' + gx + ',' + gz;
    let t = tiles.get(k);
    if (!t) { t = { group: new THREE.Group(), x0: gx * size, z0: gz * size, size, b: [], trees: [], lamps: [], cars: [], furn: [] }; tiles.set(k, t); t.group.name = `ruta_${size}_${gx}_${gz}`; group.add(t.group); }
    return t;
  };
  if (data.buildings.some((b) => b.own)) prepCentrum(data); // husen vid Rådhustorget ritas för hand
  data.buildings.forEach((b, i) => { b.__i = i; tileAt(b.r[0][0], b.r[0][1]).b.push(b); });
  const split = (flat, stride, key) => { for (let i = 0; i < flat.length; i += stride) tileAt(flat[i], flat[i + 1])[key].push(...flat.slice(i, i + stride)); };
  split(data.trees || [], 4, 'trees');
  split(data.lamps || [], 3, 'lamps');
  split(data.cars || [], 4, 'cars');
  { const f = data.furn || []; for (let i = 0; i < f.length; i += 4) tileAt(f[i + 1], f[i + 2]).furn.push(...f.slice(i, i + 4)); } // [typ, x, z, vinkel]
  const colliders = [];
  let tris = 0;
  const trees = { count: 0, tris: 0 }, lamps = { count: 0, tris: 0 }, cars = { count: 0, tris: 0 }, furn = { count: 0, tris: 0 };
  for (const t of tiles.values()) {
    const bb = buildBuildings(t.b);
    for (const m of bb.meshes) { m.name ||= 'byggnader'; t.group.add(m); }
    t.detail = bb.meshes.filter((m) => m.userData.detail); for (const m of t.detail) m.computeBoundingSphere();
    colliders.push(...bb.colliders); tris += bb.tris;
    for (const [res, acc, nm] of [[buildTrees(t.trees), trees, 'träd'], [buildLamps(t.lamps), lamps, 'lyktor'], [buildCars(t.cars), cars, 'bilar'], [buildFurniture(t.furn), furn, 'möbler']]) {
      for (const m of res.meshes) { m.name ||= nm; t.group.add(m); }
      acc.count += res.count; acc.tris += res.tris;
    }
    delete t.b; delete t.trees; delete t.lamps; delete t.cars; delete t.furn;
  }
  // Stora marklager (vägar, torg, gräs) delas också upp i rutorna; terrängen själv
  // ligger kvar hel så att horisonten aldrig blir tom.
  for (const m of group.children.slice()) {
    if (!m.isMesh || m.isInstancedMesh || m.userData.keep) continue;
    const g0 = m.geometry, g = g0.index ? g0.toNonIndexed() : g0, P = g.attributes.position;
    if (P.count / 3 < 8000) continue;
    const byTile = new Map();
    for (let t = 0; t < P.count / 3; t++) {
      const cx = (P.getX(t * 3) + P.getX(t * 3 + 1) + P.getX(t * 3 + 2)) / 3, cz = (P.getZ(t * 3) + P.getZ(t * 3 + 1) + P.getZ(t * 3 + 2)) / 3;
      const tile = tileAt(cx, cz, TILE_FLAT);
      let list = byTile.get(tile); if (!list) byTile.set(tile, (list = [])); list.push(t);
    }
    for (const [tile, list] of byTile) {
      const ng = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(g.attributes)) {
        const n = attr.itemSize, src = attr.array, dst = new src.constructor(list.length * 3 * n);
        list.forEach((t, k) => dst.set(src.subarray(t * 3 * n, t * 3 * n + 3 * n), k * 3 * n));
        ng.setAttribute(name, new THREE.BufferAttribute(dst, n, attr.normalized));
      }
      const part = new THREE.Mesh(ng, m.material);
      part.renderOrder = m.renderOrder; part.userData.noCast = m.userData.noCast;
      tile.group.add(part);
    }
    group.remove(m); g0.dispose(); if (g !== g0) g.dispose();
  }
  // Stationstunneln: hål i marklagren och modellen i schaktet
  if (data.dig) {
    const cut = new Map();
    group.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || m.renderOrder > LAYER.marking || m.renderOrder <= LAYER.ground || !touchesDig(m)) return;
      if (!cut.has(m.material)) { const c = m.material.clone(); c.onBeforeCompile = m.material.onBeforeCompile; c.customProgramCacheKey = m.material.customProgramCacheKey; cut.set(m.material, cutHole(c)); }
      m.material = cut.get(m.material);
    });
    group.add(buildStation(data, url, version, renderer));
  }
  const torget = data.buildings.some((b) => b.own) ? [buildTorget(), buildUmeaC(), buildResecentrum(), buildCentrum()] : [];
  for (const g of torget) { group.add(g); for (const m of g.children) tris += m.geometry.attributes.position.count / 3; } // husen runt Järnvägstorget, ritade för hand
  const nearTrees = buildNearTrees(data.trees || []);
  nearTrees.group.userData.noExport = true; // närbilds-träden finns redan som vanliga träd
  group.add(nearTrees.group);
  const setView = (pos, dist, treeR) => {
    nearTrees.update(pos, treeR);
    art.setView(pos);
    for (const g of torget) { const c = g.name === 'rådhustorget'; g.visible = Math.hypot(pos.x - (c ? 10 : 150), pos.z + (c ? -10 : 420)) - (c ? 210 : 200) < dist; }
    sharp?.update(pos, Math.min(dist, dist > 1200 ? 650 : 350));
    for (const t of tiles.values()) {
      const dx = Math.max(t.x0 - pos.x, 0, pos.x - t.x0 - t.size), dz = Math.max(t.z0 - pos.z, 0, pos.z - t.z0 - t.size);
      t.group.visible = Math.hypot(dx, dz) < dist;
      // Balkonger och entréer bara nära kameran
      for (const m of t.detail || []) { const s = m.boundingSphere; m.visible = pos.distanceTo(s.center) - s.radius < Math.min(dist * 0.6, DETAIL_DIST); }
    }
  };

  const boats = buildBoats(data.boats || [], data.piers || []);
  for (const m of boats.meshes) group.add(m);
  const hedges = buildHedges(data.hedges, data.art);
  for (const m of hedges.meshes) group.add(m);
  const portals = buildPortals(data.portals);
  for (const m of portals.meshes) group.add(m);
  const cabs = buildCabs(data.cabs), mills = buildMills(data.mills);
  for (const m of [...cabs.meshes, ...mills.meshes]) group.add(m);
  const art = buildArt(data.art || [], data.buildings);
  group.add(art.group);
  const bus = buildBus(data);
  const traffic = buildTraffic(data);
  group.add(traffic.group);
  bus.obstacleGap = traffic.gapAhead; // bussarna bromsar för bilar framför
  group.add(bus.group);
  const update = (t) => { waterTime.value = t % 3600; boats.update(t); mills.update(t); };
  // Trafiken (rullande och parkerade bilar, bussar, gående) av/på. Åker man buss syns bussarna ändå.
  const parked = [];
  group.traverse((o) => { if (o.name === 'bilar') parked.push(o); });
  const setTraffic = (on, riding) => {
    for (const m of parked) m.visible = on;
    traffic.setVisible(on);
    bus.setVisible?.(on || riding);
    bus.obstacleGap = on ? traffic.gapAhead : null;
  };
  const decks = new Decks(data);
  bus.ceiling = (x, y, z) => decks.ceiling(x, y, z);
  snowAll(group);
  const minimap = createMinimap(data, bus);

  return {
    group, grid: Object.assign(new BuildingGrid(colliders), { ground: (x, z, y) => Math.max(0, groundUnder(x, z, y ?? 1e9)), surface: gy, decks }), bounds: b, update, setTraffic, setView, tiles: tiles.size, art: data.art || [],
    nearTrees, bus, traffic, minimap, meta: { origin: data.origin, bounds: data.bounds, terrain: { level: data.terrain?.level } }, stats: { buildings: colliders.length, trees: trees.count, lamps: lamps.count, cars: cars.count, boats: boats.count, tris: Math.round(tris + trees.tris + lamps.tris + cars.tris + boats.tris + furn.tris + hedges.tris), furniture: furn.count },
  };
}

// Mark utanför datans område: från terrängens kant ut mot horisonten
function apron(t, tex, gmat) {
  const { nx, nz, x0, z0, step, h } = t;
  const loop = [];
  for (let i = 0; i < nx; i++) loop.push([i, 0]);
  for (let j = 1; j < nz; j++) loop.push([nx - 1, j]);
  for (let i = nx - 2; i >= 0; i--) loop.push([i, nz - 1]);
  for (let j = nz - 2; j > 0; j--) loop.push([0, j]);
  const edge = loop.map(([i, j]) => Math.max(0, h[j * nx + i] / 10));
  const avg = edge.reduce((s, v) => s + v, 0) / edge.length;
  const cx = x0 + (nx - 1) * step / 2, cz = z0 + (nz - 1) * step / 2;
  const pos = [], col = [], uvs = [];
  const inner = new THREE.Color('#8a8b7d'), outer = new THREE.Color('#6d7a5a');
  const P = loop.map(([i, j], k) => {
    const x = x0 + i * step, z = z0 + j * step;
    return { a: [x, edge[k], z], b: [cx + (x - cx) * 4, avg * 0.6, cz + (z - cz) * 4] };
  });
  for (let k = 0; k < P.length; k++) {
    const p = P[k], q = P[(k + 1) % P.length];
    for (const [v, c, src] of [[p.a, inner, p.a], [p.b, outer, p.a], [q.a, inner, q.a], [q.a, inner, q.a], [p.b, outer, p.a], [q.b, outer, q.a]]) {
      pos.push(...v); col.push(c.r, c.g, c.b); uvs.push(...groundUv(src[0], src[2]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  // Med satellitbild: kantpixlarna dras ut mot horisonten (sömlöst)
  const m = new THREE.Mesh(g, tex ? gmat : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  m.renderOrder = LAYER.ground;
  return m;
}
