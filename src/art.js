import * as THREE from 'three';
import { clear, wayOut } from './airspace.js';
import { groundAt } from './terrain.js';
import { SCULPT, ONWALL, bake } from './art-models.js';

// Offentlig konst i Umeå (OSM: tourism=artwork, historic=memorial/monument).
// Kända verk har förenklade modeller (MODELS), övriga en markör efter typ och material – inte
// som kopior av konstverken. Konstrundan ("Art lovers flight") flyger mellan dem
// i den ordning datafilen anger, stannar och kretsar runt varje verk och visar
// fakta ur OSM: namn, konstnär, år, material och beskrivning.

const gy = (x, z) => Math.max(0, groundAt(x, z));
const MATERIAL_COLOR = [
  [/brons|koppar/, '#8a5a32'], [/rostfritt|stål|aluminium|järn/, '#b9bec4'], [/granit|sten/, '#8d8a84'],
  [/glas/, '#5fae8c'], [/trä/, '#8a6440'], [/betong/, '#b0aca4'], [/plast|polyester/, '#e7e4dc'],
];
const colorFor = (m) => (MATERIAL_COLOR.find(([re]) => re.test(m || '')) || [0, '#c9a227'])[1];

// ---- Förenklade modeller av kända verk (efter beskrivningar; mått där de är kända) ----
const M = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const GRANITE = M('#8d8a84');
function part(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m;
}
// Verk som är ritade efter foto ligger i art-models.js
const MODELS = { ...SCULPT, 'Lev!': (g) => { part(g, new THREE.BoxGeometry(0.25, 0.5, 0.1), GRANITE, 0, 0.25, 0); return 3.6; } }; // Lev! är glasväggen i station.js

// ---- Mer detaljerade allmänna former för verk utan egen modell ----
// (efter typ, material och namn – stiliserade, inte kopior av verken)
const hashStr = (t) => { let h = 2166136261; for (const ch of t || '') h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const cap = (r, l, mat) => new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 4, 10), mat);
// Profilerad sockel: fot, skaft och täckplatta (h = total höjd)
function plinth(g, w, h, mat = GRANITE) {
  part(g, new THREE.BoxGeometry(w + 0.3, 0.18, w + 0.3), mat, 0, 0.09, 0);
  part(g, new THREE.BoxGeometry(w + 0.14, 0.1, w + 0.14), mat, 0, 0.23, 0);
  part(g, new THREE.BoxGeometry(w, h - 0.48, w), mat, 0, 0.28 + (h - 0.48) / 2, 0);
  part(g, new THREE.BoxGeometry(w + 0.16, 0.08, w + 0.16), mat, 0, h - 0.16, 0);
  part(g, new THREE.BoxGeometry(w + 0.24, 0.12, w + 0.24), mat, 0, h - 0.06, 0);
  return h;
}
// Figur av rundade volymer. pose: 'stand' | 'stride' | 'arms' (armarna uppåt) | 'lean' (mot vinden)
function body(g, h, mat, y0 = 0, pose = 'stand', x = 0, z = 0, ry = 0) {
  const f = new THREE.Group(); f.position.set(x, y0, z); f.rotation.y = ry; g.add(f);
  const k = h / 1.8, add = (m, px, py, pz, rx = 0, rz = 0) => { m.position.set(px * k, py * k, pz * k); m.rotation.set(rx, 0, rz); m.scale.setScalar(k); f.add(m); return m; };
  const st = pose === 'stride' ? 0.25 : 0;
  for (const sd of [-1, 1]) {
    add(cap(0.075, 0.36, mat), sd * 0.1, 0.72, sd * st * 0.12, sd * st);        // lår
    add(cap(0.06, 0.36, mat), sd * 0.1, 0.3, sd * st * 0.2, sd * st * 0.6);     // underben
    add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.24), mat), sd * 0.1, 0.04, 0.05 + sd * st * 0.25);
    const up = pose === 'arms';
    add(cap(0.05, 0.27, mat), sd * (up ? 0.27 : 0.25), up ? 1.58 : 1.28, 0, 0, sd * (up ? 2.6 : 0.12));
    add(cap(0.045, 0.25, mat), sd * (up ? 0.36 : 0.28), up ? 1.86 : 1.0, up ? 0 : 0.03, up ? 0 : -0.15, sd * (up ? 2.9 : 0.05));
  }
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.62, 12), mat), 0, 1.2, 0);   // bål
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.18, 12), mat), 0, 0.88, 0);  // höft
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), mat), 0, 1.55, 0);  // hals
  add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), mat), 0, 1.68, 0.01).scale.set(0.9 * k, 1.12 * k, k);
  if (pose === 'lean') f.rotation.x = -0.22;
  return f;
}
function bust(g, mat, y0) {
  const f = new THREE.Group(); f.position.y = y0; g.add(f);
  part(f, new THREE.CylinderGeometry(0.16, 0.2, 0.14, 14), GRANITE, 0, 0.07, 0);
  const sh = part(f, new THREE.SphereGeometry(0.34, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat, 0, 0.16, 0); sh.scale.set(1.15, 0.75, 0.6);
  part(f, new THREE.CylinderGeometry(0.33, 0.3, 0.16, 18), mat, 0, 0.18, 0).scale.set(1.15, 1, 0.6);
  part(f, new THREE.CylinderGeometry(0.075, 0.09, 0.16, 10), mat, 0, 0.42, 0);
  part(f, new THREE.SphereGeometry(0.15, 20, 16), mat, 0, 0.6, 0.01).scale.set(0.86, 1.15, 0.98);
  part(f, new THREE.ConeGeometry(0.03, 0.07, 6), mat, 0, 0.6, 0.16, Math.PI / 2);          // näsa
  part(f, new THREE.SphereGeometry(0.155, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2.2), mat, 0, 0.63, -0.01).scale.set(0.9, 0.8, 1.02); // hår
  return y0 + 0.78;
}
// Plakett med namn och konstnär (canvas), på ett lågt stativ framför verket
function plaque(a) {
  const cv = Object.assign(document.createElement('canvas'), { width: 512, height: 256 }), c = cv.getContext('2d');
  c.fillStyle = '#2b2a27'; c.fillRect(0, 0, 512, 256);
  c.strokeStyle = '#a8946a'; c.lineWidth = 6; c.strokeRect(10, 10, 492, 236);
  c.fillStyle = '#efe6cf'; c.textAlign = 'center';
  let fs = 54; c.font = `700 ${fs}px Georgia, serif`;
  while (c.measureText(a.n).width > 460 && fs > 22) { fs -= 2; c.font = `700 ${fs}px Georgia, serif`; }
  c.fillText(a.n, 256, 110);
  c.font = '400 34px Georgia, serif'; c.fillStyle = '#cbbd9a';
  c.fillText([a.a, a.y].filter(Boolean).join(', ').slice(0, 40), 256, 175);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const p = new THREE.Group();
  part(p, new THREE.CylinderGeometry(0.03, 0.03, 0.75, 6), M('#2b2d2f'), 0, 0.37, 0);
  part(p, new THREE.PlaneGeometry(0.6, 0.3), new THREE.MeshLambertMaterial({ map: t }), 0, 0.82, 0.01, -0.6);
  part(p, new THREE.BoxGeometry(0.64, 0.34, 0.02), M('#2b2d2f'), 0, 0.82, -0.005, -0.6);
  return p;
}
// Väggverk: procedurell bild efter typ (mosaik, kakel, väggmålning, relief i brons)
function wallArt(a) {
  const W = 512, H = 352, cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), c = cv.getContext('2d');
  const r0 = hashStr(a.n), pal = [['#d9a441', '#2f6f8f', '#c8452f', '#e9e2cf', '#3b8a5a'], ['#e7c04a', '#1f4e79', '#8f3b6b', '#f2efe6', '#4aa39a'], ['#b84a2e', '#e8d7b0', '#3b5f3f', '#2b3d5c', '#d98a3a']][Math.floor(r0 * 3)];
  let rs = r0 * 1000; const R = () => { rs = (rs * 9301 + 49297) % 233280; return rs / 233280; };
  if (/relief/.test(a.t)) {
    c.fillStyle = '#6b4a2e'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) { const x = R() * W, y = R() * H, w = 20 + R() * 90, h = 20 + R() * 90; c.fillStyle = 'rgba(255,220,170,0.18)'; c.fillRect(x, y, w, 4); c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x, y + h, w, 5); c.fillStyle = 'rgba(140,100,60,0.5)'; c.fillRect(x, y + 4, w, h - 4); }
  } else if (/mosaik|kakel/.test(a.t)) {
    const n = /kakel/.test(a.t) ? 16 : 6;
    for (let y = 0; y < H; y += n) for (let x = 0; x < W; x += n) {
      const fx = x / W, fy = y / H, band = Math.floor((Math.sin(fx * 6 + r0 * 9) + Math.cos(fy * 5 + fx * 3)) * 1.3 + 2.6);
      c.fillStyle = pal[Math.abs(band + (R() < 0.12 ? 1 : 0)) % pal.length]; c.fillRect(x, y, n - 1, n - 1);
    }
  } else {
    c.fillStyle = pal[3]; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 14; i++) { c.fillStyle = pal[i % 5]; c.globalAlpha = 0.85; c.beginPath(); c.ellipse(R() * W, R() * H, 30 + R() * 140, 20 + R() * 90, R() * 3, 0, 7); c.fill(); }
    c.globalAlpha = 1; c.strokeStyle = '#1d1d1d'; c.lineWidth = 6;
    for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(R() * W, R() * H); c.bezierCurveTo(R() * W, R() * H, R() * W, R() * H, R() * W, R() * H); c.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const g = new THREE.Group();
  part(g, new THREE.BoxGeometry(3.6, 2.6, 0.3), M('#b9b3a8'), 0, 1.6, -0.12);
  part(g, new THREE.PlaneGeometry(3.3, 2.27), new THREE.MeshLambertMaterial({ map: t }), 0, 1.6, 0.035);
  part(g, new THREE.BoxGeometry(3.7, 0.12, 0.4), M('#8f8a80'), 0, 2.96, -0.1);
  return g;
}
const MATS = { bronze: M('#6b4a2e'), patina: M('#5f8a76'), steel: M('#c9ced3'), alu: M('#d7dadd'), iron: M('#4b4643'), stone: M('#8d8a84'), wood: M('#9a7148'), glass: M('#8fc9b8', { transparent: true, opacity: 0.55 }), concrete: M('#b3afa6'), white: M('#ecebe6') };
function matFor(m) {
  m = m || '';
  if (/koppar/.test(m)) return MATS.patina;
  if (/brons/.test(m)) return MATS.bronze;
  if (/aluminium/.test(m)) return MATS.alu;
  if (/rostfritt|stål/.test(m)) return MATS.steel;
  if (/järn/.test(m)) return MATS.iron;
  if (/granit|sten/.test(m)) return MATS.stone;
  if (/trä/.test(m)) return MATS.wood;
  if (/glas/.test(m)) return MATS.glass;
  if (/betong/.test(m)) return MATS.concrete;
  return MATS.white;
}
// Abstrakt skulptur efter material: brons/sten = mjuka former, metall = geometri, glas = skivor
function abstract(g, a, mat, y0, h) {
  const v = hashStr(a.n);
  if (mat === MATS.glass) {
    for (let i = 0; i < 7; i++) part(g, new THREE.BoxGeometry(0.9 - i * 0.06, h * (0.5 + 0.5 * Math.sin(i * 0.9 + v * 6) ** 2), 0.05), mat, 0, y0 + h * 0.35, (i - 3) * 0.18, 0, (i - 3) * 0.1, 0);
  } else if (mat === MATS.steel || mat === MATS.alu || mat === MATS.iron) {
    if (v < 0.5) { for (let i = 0; i < 3; i++) part(g, new THREE.TorusGeometry(h * 0.3, 0.05 * h / 2.6 + 0.03, 10, 48), mat, 0, y0 + h * 0.45, 0, i * 1.05, i * 0.7, 0); }
    else { const n = 9; for (let i = 0; i < n; i++) part(g, new THREE.BoxGeometry(0.16, h / n * 1.05, 1.0), mat, 0, y0 + (i + 0.5) * h / n, 0, 0, i * 0.2, 0); }
  } else if (mat === MATS.stone || mat === MATS.concrete) {
    const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector2(0.05 + 0.55 * Math.sin(Math.PI * t) * (0.75 + 0.25 * Math.sin(t * 7 + v * 9)), t * h)); }
    part(g, new THREE.LatheGeometry(pts, 24), mat, 0, y0, 0).scale.set(1, 1, 0.7);
    part(g, new THREE.TorusGeometry(0.18, 0.06, 8, 20), M('#3f3d3a'), 0, y0 + h * 0.6, 0.38 * 0.7, 0, 0, 0);
  } else {
    const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(new THREE.Vector2(0.06 + 0.4 * Math.sin(Math.PI * t * 0.9 + 0.2) * (1 + 0.35 * Math.sin(t * 11 + v * 7)), t * h)); }
    const m = part(g, new THREE.LatheGeometry(pts, 28), mat, 0, y0, 0); m.rotation.z = 0.08; m.scale.set(1, 1, 0.6);
  }
  return y0 + h;
}
// Namngivna verk som saknar egen modell men där motivet är känt till typen
const NAMED = {
  'Ask och Embla': (g) => { plinth(g, 1.6, 0.4); body(g, 2.0, MATS.wood, 0.4, 'stand', -0.3, 0, 0.3); body(g, 1.9, MATS.wood, 0.4, 'arms', 0.3, 0, -0.3); return 2.6; },

  'Flower': (g) => { part(g, new THREE.CylinderGeometry(0.12, 0.2, 1.2, 10), MATS.stone, 0, 0.6, 0); for (let i = 0; i < 6; i++) part(g, new THREE.SphereGeometry(0.45, 14, 10), MATS.stone, Math.sin(i) * 0.4, 1.35, Math.cos(i) * 0.4, 0, i, 0).scale.set(0.5, 0.18, 1); part(g, new THREE.SphereGeometry(0.2, 14, 10), M('#a59f93'), 0, 1.4, 0); return 1.6; },
  'Measurement of Time': (g) => { plinth(g, 1.4, 0.35); for (let i = 0; i < 9; i++) part(g, new THREE.BoxGeometry(1.1, 0.4 + i * 0.22, 0.04), MATS.glass, 0, 0.35 + (0.4 + i * 0.22) / 2, -0.6 + i * 0.15); return 2.6; },
  'Goja': (g) => { plinth(g, 0.9, 0.6); body(g, 1.7, MATS.bronze, 0.6, 'stand'); return 2.3; },
};

function marker(a) {
  const g = new THREE.Group();
  const special = MODELS[a.n];
  if (special) {
    a.mh = special(g) || 3; bake(g);
    const b = new THREE.Box3().setFromObject(g); // verkets utbredning, så att drönaren inte ställer sig i det
    a.mr = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z);
    const p = plaque(a); p.position.set(Math.min(a.mr + 0.6, 6), 0, Math.min(a.mr * 0.5 + 0.8, 4)); g.add(p);
    g.position.set(a.x, gy(a.x, a.z), a.z); return g;
  }
  if (NAMED[a.n]) {
    a.mh = NAMED[a.n](g);
  } else if (/väggmålning|mosaik|kakelverk|relief/.test(a.t)) {
    g.add(wallArt(a)); a.mh = 2.8;
  } else if (a.k === 'bust' || /byst/.test(a.t)) {
    plinth(g, 0.75, 1.6); a.mh = bust(g, matFor(a.m || 'brons'), 1.6);
  } else if (/staty/.test(a.t)) {
    plinth(g, 1.0, 1.2); body(g, Math.min(3, a.h || 2.1), matFor(a.m || 'brons'), 1.2, hashStr(a.n) < 0.5 ? 'stand' : 'stride'); a.mh = 1.2 + Math.min(3, a.h || 2.1);
  } else if (/minnes|monument/.test(a.t)) {
    const st = matFor(/brons/.test(a.m) ? 'granit' : a.m || 'granit');
    part(g, new THREE.BoxGeometry(2.2, 0.25, 1.4), GRANITE, 0, 0.12, 0);
    part(g, new THREE.BoxGeometry(1.3, 1.8, 0.4), st, 0, 1.15, 0);
    part(g, new THREE.CylinderGeometry(0.65, 0.65, 0.4, 24), st, 0, 2.05, 0, Math.PI / 2);
    part(g, new THREE.BoxGeometry(0.8, 0.5, 0.03), MATS.bronze, 0, 1.3, 0.215);
    a.mh = 2.5;
  } else {
    const h0 = Math.min(5, a.h || 2.4), base = h0 > 3 ? 0.3 : 0.6;
    part(g, new THREE.CylinderGeometry(0.75, 0.8, base, 24), GRANITE, 0, base / 2, 0);
    a.mh = abstract(g, a, matFor(a.m), base, h0);
  }
  { const b = new THREE.Box3().setFromObject(g); a.mr = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z); }
  if (!(/väggmålning|mosaik|kakelverk/.test(a.t))) { const p = plaque(a); p.position.set(Math.min(a.mr + 0.5, 4), 0, Math.min(a.mr * 0.5 + 0.8, 3)); g.add(p); }
  g.position.set(a.x, gy(a.x, a.z), a.z);
  return g;
}

// Vyn i varje foto, avläst ur bilden och kartan:
//   b    kompassriktning från verket till fotografen (skuggor, hus och älv i bakgrunden, ev. GPS)
//   fov  fotots lodräta bildvinkel (ur brännvidden i EXIF)
//   t, f verkets över- och underkant i bilden (0 = överst, 1 = nederst), u = mitten i sidled
//   h    horisontens höjd i bilden
//   d    avstånd i meter när det inte kan räknas ur storleken; r = extra vridning av modellen
//   wall = sitter på husväggen (b räknas ur väggen); y0, hh = verkets höjd över marken och storlek
const PHOTO_VIEW = {
  'Standing man': { b: 20, fov: 57, t: 0.085, f: 0.91, u: 0.48, h: 0.33 },
  'TIllvarons former': { wall: true, y0: 5.4, hh: 1.3, fov: 53, t: 0.36, f: 0.47, u: 0.5, h: 0.98 },
  'Fontänskulptur': { b: 215, fov: 27.7, t: 0.08, f: 0.8, u: 0.52, h: 0.74 },
  'Apollon 350': { b: 110, fov: 63.4, t: 0.19, f: 0.97, u: 0.53, h: 0.3 },
  'Gustav Rosén': { b: 200, fov: 11.2, t: 0.06, f: 2.15, u: 0.4, h: 0.6 },
  'Grön eld': { b: 50, fov: 48.9, t: 0.08, f: 0.93, u: 0.5, h: 0.83 },
  'Lev!': { b: 29, d: 15.4, hh: 3.5, fov: 55, t: 0.3, f: 0.58, u: 0.75, h: 0.48 },
  'Najad': { b: 265, fov: 15.3, t: 0.29, f: 0.73, u: 0.54, h: 0.4 },
  'Laddningsplats för ljushuvuden': { b: 140, fov: 53, t: 0.22, f: 0.8, u: 0.5, h: 0.33, d: 5.5 },
  'Väsen': { wall: true, y0: 0.4, hh: 3, fov: 63.4, t: 0.17, f: 0.92, u: 0.55, h: 0.6 },
  'Döbelnmonumentet': { b: 90, fov: 37.8, t: 0.42, f: 0.655, u: 0.33, h: 0.64 },
  'Wilhelm Peterson-Berger': { b: 215, fov: 63, t: 0.115, f: 1.25, u: 0.5, h: 0.62 },
  'Listen': { b: 225, fov: 66, t: 0.215, f: 0.96, u: 0.5, h: 0.72 },
  'Gustav II Adolf': { b: 201, fov: 63.3, t: 0.24, f: 0.95, u: 0.5, h: 0.62 },
  'Hoppare': { b: 200, fov: 63.5, t: 0.01, f: 0.99, u: 0.36, h: 0.42 },
  'Tellus': { b: 180, fov: 44.7, t: 0.2, f: 0.7, u: 0.53, h: 0.42 },
  'Julia': { b: 282, fov: 54, t: 0.095, f: 0.94, u: 0.43, h: 0.95 },
  'Gestalt i storm': { b: 215, fov: 44.7, t: 0.055, f: 0.955, u: 0.53, h: 0.45 },
  'Jägmästaren': { b: 200, fov: 37.2, t: 0.12, f: 0.93, u: 0.55, h: 0.05 },
  'Eoner': { b: 90, fov: 44.7, t: 0.3, f: 0.74, u: 0.5, h: 0 },
  '3D π': { wall: true, off: 1, y0: 0, hh: 1.67, fov: 44.7, t: 0.285, f: 1.4, u: 0.52, h: 0.35 },
  'Snökontinenter': { b: 215, d: 24, fov: 21, t: 0.4, f: 0.57, u: 0.3, h: 0.52, r: 72 },
  'Odelman': { b: 240, fov: 44.7, t: 0.205, f: 0.87, u: 0.53, h: 0.5 },
  'Arrow': { b: 315, fov: 63.3, t: 0.19, f: 0.94, u: 0.5, h: 0.45 },
  'Solglädje': { b: 300, fov: 44.7, t: 0.09, f: 0.93, u: 0.5, h: 0.47 },
  'Door': { b: 200, fov: 43.5, t: 0.04, f: 0.97, u: 0.48, h: 0.4 },
  'Utbrytande plan': { wall: true, y0: 4.2, hh: 4.6, fov: 25.3, t: 0.26, f: 0.59, u: 0.59, h: 0.8 },
  'Taket i mitt rum är stjärnorna': { b: 200, fov: 27.7, t: 0.2, f: 0.64, u: 0.5, h: 0.42 },
  'Rhysome II': { b: 180, fov: 17.2, t: 0.365, f: 0.6, u: 0.505, h: 0.5 },
  'Nobody puts Baby in a corner': { wall: true, y0: 10.5, hh: 1.5 }, // neontext, inget fritt foto
  '(136199) Eris': { wall: true, off: 1.8, y0: 0.7, hh: 0.85, fov: 40, t: 0.07, f: 0.97, u: 0.5, h: 0.25 }, // står inomhus: visas utanför entrén
  'Skin 4': { b: 280, fov: 27, t: 0.1, f: 0.73, u: 0.545, h: 0.68 },
  '2 x 3² Cube': { b: 25, fov: 45, t: 0.38, f: 0.62, u: 0.5, h: 0.27, r: -58 },
  'Heart of trees': { b: 20, fov: 50, t: 0.42, f: 0.85, u: 0.6, h: 0.55, d: 7.5 },
  'Delad kontinuitet': { b: 95, fov: 36, t: 0.04, f: 0.97, u: 0.5, h: 0.12 },
  'Delarna och helheten': { b: 120, fov: 17.3, t: 0.375, f: 0.69, u: 0.5, h: 0.65 },
  'Norra skenet': { b: 90, fov: 48, t: 0.085, f: 0.93, u: 0.42, h: 0.78 },
};
const RAD = Math.PI / 180;

const insideAny = (x, z, buildings) => buildings.some(({ r, b }) => { if (b || Math.abs(r[0][0] - x) > 420 || Math.abs(r[0][1] - z) > 420) return false; let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; });
// Närmaste husvägg: punkt på väggen och utåtriktning
function nearestWall(x, z, buildings) {
  let best = null;
  const near = buildings.filter((b) => Math.abs(b.r[0][0] - x) < 420 && Math.abs(b.r[0][1] - z) < 420);
  const inside = (X, Z) => near.some((b) => { let c = false; for (let i = 0, j = b.r.length - 1; i < b.r.length; j = i++) { const p = b.r[i], q = b.r[j]; if ((p[1] > Z) !== (q[1] > Z) && X < ((q[0] - p[0]) * (Z - p[1])) / (q[1] - p[1]) + p[0]) c = !c; } return c; });
  for (const b of near) {
    if (b.b || Math.abs(b.r[0][0] - x) > 420 || Math.abs(b.r[0][1] - z) > 420) continue;
    let A = 0; b.r.forEach((p, i) => { const q = b.r[(i + 1) % b.r.length]; A += p[0] * q[1] - q[0] * p[1]; });
    b.r.forEach((p, i) => {
      const q = b.r[(i + 1) % b.r.length], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz); if (L < 1.2) return;
      const s = Math.max(0.05, Math.min(0.95, ((x - p[0]) * dx + (z - p[1]) * dz) / (L * L))), X = p[0] + dx * s, Z = p[1] + dz * s, d = Math.hypot(X - x, Z - z), k = A > 0 ? 1 : -1;
      const nx = (k * dz) / L, nz = (-k * dx) / L;
      if ((!best || d < best.d) && ![0.5, 3, 6].some((o) => inside(X + nx * o, Z + nz * o))) best = { d, x: X, z: Z, nx, nz }; // bara väggar med fri plats utanför
    });
  }
  return best && best.d < 45 ? best : null;
}

export function buildArt(list = [], buildings = []) {
  const group = new THREE.Group();
  for (const a of list) {
    const v = (a.ph || PHOTO_VIEW[a.n]?.wall) && PHOTO_VIEW[a.n]; let ang = null;
    const inne = insideAny(a.x, a.z, buildings) && !/väggmålning|mosaik|relief/.test(a.t);
    if (inne && PHOTO_VIEW[a.n]?.wall && !(PHOTO_VIEW[a.n].y0 > 3)) a.inne = true;
    if (v) {
      a.pv = { ...v };
      if (v.wall) { const w = nearestWall(a.x, a.z, buildings); if (w) { const o = v.off || 0.2; a.x = w.x + w.nx * o; a.z = w.z + w.nz * o; a.pv.b = Math.atan2(w.nx, -w.nz) / RAD; } else delete a.pv; }
      if (a.pv) ang = Math.atan2(Math.sin(a.pv.b * RAD), -Math.cos(a.pv.b * RAD)) + (v.r || 0) * RAD; // framsidan mot fotografen
    }
    if (a.pv?.y0 > 3) { a.mh = a.pv.y0 + a.pv.hh; a.mr = 1; const g = (ONWALL[a.n] || ONWALL['TIllvarons former'])(a); g.position.set(a.x, gy(a.x, a.z), a.z); g.rotation.y = ang; group.add(g); continue; } // högt på en fasad
    // Verk som enligt kartan står i eller tätt intill en vägg flyttas ut så att de syns; målningar och reliefer läggs mot väggen
    if (!a.pv) { const w = nearestWall(a.x, a.z, buildings), flat = /väggmålning|mosaik|relief/.test(a.t); if (w && (flat ? w.d < 12 : w.d < 1.6 || insideAny(a.x, a.z, buildings))) { const o = flat ? 0.3 : 1.9; a.x = w.x + w.nx * o; a.z = w.z + w.nz * o; a.nb = Math.atan2(w.nx, w.nz); ang = a.nb; } }
    if (a.nb != null && inne) a.inne = true;
    const g = marker(a); if (ang != null) g.rotation.y = ang;
    group.add(g);
  }
  // Små verk ritas bara när man är i närheten
  const setView = (pos) => { for (const g of group.children) g.visible = (g.position.x - pos.x) ** 2 + (g.position.z - pos.z) ** 2 < (g.userData.big ? 900 : 350) ** 2; };
  list.forEach((a, i) => { if (group.children[i]) group.children[i].userData.big = (a.mh || 0) > 4.5; });
  return { group, count: list.length, setView };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Styr drönaren mot en punkt med given fart (mjuk acceleration)
function steer(drone, tx, ty, tz, speed, dt) {
  const p = drone.pos, dx = tx - p.x, dy = ty - p.y, dz = tz - p.z, d = Math.hypot(dx, dy, dz);
  const v = Math.min(speed, d * 0.9);
  const k = Math.min(1, dt * 1.6);
  const s = d > 0.01 ? v / d : 0;
  drone.vel.x += (dx * s - drone.vel.x) * k;
  drone.vel.y += (dy * s - drone.vel.y) * k;
  drone.vel.z += (dz * s - drone.vel.z) * k;
  p.addScaledVector(drone.vel, dt);
  return d;
}

export class ArtTour {
  constructor(list, grid) {
    this.list = list; this.grid = grid;
    this.on = false; this.i = 0; this.phase = 'climb'; this.t = 0;
    this.panel = document.getElementById('art');
    this.photoEl = document.getElementById('artphoto');
    this.photoAlpha = 0; this.shownAlpha = 0;
    this.loader = new THREE.TextureLoader(); this.loader.setCrossOrigin('anonymous');
  }

  // Fotot visas som ett plan framför kameran (syns även i VR) och, på skärm, även
  // som en HTML-bild med fotograf och licens.
  attach(camera) {
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.plane.renderOrder = 999; this.plane.visible = false; this.plane.position.set(0, 0, -1.2);
    (camera.parent || camera).add(this.plane); // i riggen: står still när man vrider på huvudet i VR
  }
  // Bildvinkel för kameran så att fotot på skärmen täcker exakt det modellen visar (grader), annars null
  fov() {
    const v = this.on && this.phase === 'view' && this.view; if (!v?.fov) return null;
    const a = this.list[this.i], ar = a.ph.ar || 1.33, H = Math.min(innerHeight * 0.78, (innerWidth * 0.86) / ar);
    return (2 * Math.atan(Math.tan((v.fov * RAD) / 2) / (H / innerHeight))) / RAD;
  }
  _loadPhoto(a) {
    if (!a?.ph || !this.plane) return;
    if (this.photoFor === a) return;
    this.photoFor = a;
    this.loader.load(a.ph.u, (tex) => { if (this.photoFor !== a) return; tex.colorSpace = THREE.SRGBColorSpace; const m = this.plane.material; m.map?.dispose(); m.map = tex; m.needsUpdate = true; }, undefined, () => {});
    if (this.photoEl) {
      const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      this.photoEl.style.setProperty('--ar', a.ph.ar || 1.33);
      this.photoEl.innerHTML = `<img src="${esc(a.ph.u)}" alt="" crossorigin="anonymous"><div>Foto: ${esc(a.ph.by || 'okänd')} · ${esc(a.ph.lic)} · Wikimedia Commons</div>`;
    }
  }
  _photo(dt) {
    const a = this.on ? this.list[this.i] : null;
    const want = this.photoAlpha || 0;
    this.shownAlpha = want;
    const ok = !!(a?.ph && this.plane?.material.map);
    if (ok && this.xr) {
      const v = this.view, ar = a.ph.ar || 1.33, D = 3, H = v?.fov ? 2 * D * Math.tan((v.fov * RAD) / 2) : 2.2, e = v?.pitch ?? 0;
      this.plane.scale.set(H * ar, H, 1); this.plane.position.set(0, Math.sin(e) * D, -Math.cos(e) * D); this.plane.rotation.set(e, 0, 0);
    }
    if (this.plane) { this.plane.visible = ok && want > 0.01 && !!this.xr; this.plane.material.opacity = want; }
    if (this.photoEl) { this.photoEl.style.opacity = a?.ph && !this.xr ? want : 0; this.photoEl.hidden = !(a?.ph) || want <= 0.01; }
  }

  start(fromPos) {
    if (!this.list.length) return;
    // Börja vid verket närmast drönaren
    let best = Infinity;
    this.list.forEach((a, k) => { const d = Math.hypot(a.x - fromPos.x, a.z - fromPos.z); if (d < best) { best = d; this.i = k; } });
    this.on = true; this.phase = 'climb'; this.view = null; this.path = null;
    this._show();
  }
  stop() { this.on = false; this.path = null; this.photoAlpha = 0; this._photo(0); if (this.panel) this.panel.hidden = true; }
  next(step = 1) { if (!this.on) return; this.i = (this.i + step + this.list.length) % this.list.length; this.phase = 'climb'; this.view = null; this.path = null; this.photoAlpha = 0; this._show(); }

  get current() { return this.on ? this.list[this.i] : null; }

  // Utsiktspunkt: där fotografen stod om fotot har kameraposition, annars på ett
  // avstånd och en höjd som ger hela verket i bild (som ett vanligt foto), helst
  // från hållet vi kommer ifrån. Punkten och siktlinjen ska vara fria från hus.
  // Samma kameraläge som i fotot: avståndet ur verkets storlek i bilden, ögonhöjden ur horisonten
  _photoView(a) {
    const v = a.pv; if (!v || !a.ph) return null;
    const T = Math.tan((v.fov * RAD) / 2), ar = a.ph.ar || 1.33, tilt = Math.atan((v.h - 0.5) * 2 * T), el = (y) => tilt + Math.atan((0.5 - y) * 2 * T);
    const base = gy(a.x, a.z) + (v.y0 || 0), h = v.hh || a.mh || 3, d = v.d || Math.max(1.1, Math.min(90, h / Math.max(0.02, Math.tan(el(v.t)) - Math.tan(el(v.f)))));
    const ux = Math.sin(v.b * RAD), uz = -Math.cos(v.b * RAD);
    // Står något i vägen flyttas kameran lite åt sidan eller närmare
    for (const k of [1, 0.88, 0.76, 0.62, 0.5]) for (const s of [0, 8, -8, 16, -16, 26, -26]) {
      const c = Math.cos(s * RAD), q = Math.sin(s * RAD), dx = ux * c - uz * q, dz = ux * q + uz * c, r = d * k, x = a.x + dx * r, z = a.z + dz * r;
      const y = Math.max(gy(x, z) + 0.8, base - d * Math.tan(el(v.f)) * k);
      let free = !this.grid.hit(x, y, z, 0.4);
      for (let i = 0.1; i < 0.9 && free; i += 0.1) if (this.grid.hit(x + (a.x - x) * i, y + (base + h * 0.5 - y) * i, z + (a.z - z) * i, 0.1)) free = false;
      if (!free) continue;
      const pitch = v.d ? tilt : Math.atan2(base + h - y, r) - Math.atan((0.5 - v.t) * 2 * T); // överkanten på samma höjd som i fotot
      const yaw = Math.atan2(-(a.x - x), -(a.z - z)) + Math.atan((v.u - 0.5) * 2 * T * ar);
      return { x, y: y - 0.15, z, ang: Math.atan2(dx, dz), r, pitch, yaw, fov: v.fov };
    }
    return null;
  }

  _viewpoint(a, from) {
    const pv = this._photoView(a); if (pv) return pv;
    if (a.pv?.wall) { const ux = Math.sin(a.pv.b * RAD), uz = -Math.cos(a.pv.b * RAD), y = gy(a.x, a.z) + a.pv.y0 + a.pv.hh / 2; for (const r of [16, 12, 9, 6]) { const x = a.x + ux * r, z = a.z + uz * r; if (!this.grid.hit(x, y, z, 0.6) || r === 6) return { x, y, z, ang: Math.atan2(ux, uz), r, pitch: 0, yaw: Math.atan2(ux, uz) }; } } // skylt högt på en fasad: rakt framifrån
    if (a.nb != null) from = { x: a.x + Math.sin(a.nb) * 9, z: a.z + Math.cos(a.nb) * 9 };
    const g = gy(a.x, a.z), h = a.mh || 3;
    // som ett foto: verket fyller ungefär två tredjedelar av bildhöjden, ögonhöjd 1,7 m
    let r = Math.min(20, Math.max(3.5, h * 1.15 + 1.5));
    const eye = h > 6 ? 2.2 : 1.7;
    let pref = Math.atan2(from.x - a.x, from.z - a.z);
    r = Math.max(r, (a.mr || 1) + 2.5);
    const cam = a.ph?.cam;
    if (cam) { pref = Math.atan2(cam[0] - a.x, cam[1] - a.z); r = Math.min(r * 1.6, Math.max(r * 0.8, Math.hypot(cam[0] - a.x, cam[1] - a.z))); }
    for (const rr of [r, r * 1.3, r * 1.7]) for (let k = 0; k < 16; k++) {
      const ang = pref + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
      const x = a.x + Math.sin(ang) * rr, z = a.z + Math.cos(ang) * rr, y = gy(x, z) + eye;
      let free = !this.grid.hit(x, y, z, 0.8);
      for (let s = 0.15; s < 0.9 && free; s += 0.15) if (this.grid.hit(x + (a.x - x) * s, y + (g + h * 0.5 - y) * s, z + (a.z - z) * s, 0.4)) free = false;
      if (free) return { x, y, z, ang, r: rr };
    }
    return { x: a.x + Math.sin(pref) * r, y: g + h + 12, z: a.z + Math.cos(pref) * r, ang: pref, r };
  }

  _cruise(x0, z0, x1, z1) {
    let g = 0;
    for (let s = 0; s <= 1; s += 0.05) g = Math.max(g, gy(x0 + (x1 - x0) * s, z0 + (z1 - z0) * s));
    return g + 62;
  }

  // Färdvägen från p till utsiktspunkten v. Ligger någon av dem under en bro eller ett tak tas vägen ut i det fria först.
  _plan(p, v) {
    const g = this.grid, P = (q, v, near, look) => ({ x: q.x, y: q.y, z: q.z, v, near, look });
    if (Math.hypot(v.x - p.x, v.z - p.z) < 60 && clear(g, p, v, 0.9)) return [P(v, 7, 1, true)];
    const out = wayOut(g, p) || [p], inn = wayOut(g, v) || [v], a = out[out.length - 1], b = inn[inn.length - 1], cy = this._cruise(a.x, a.z, b.x, b.z);
    const path = out.slice(1).map((q) => P(q, 5, 0.6));
    path.push(P({ x: a.x, y: cy, z: a.z }, 8, 2), P({ x: b.x, y: cy, z: b.z }, 20, 3));
    inn.reverse().forEach((q, i) => path.push(P(q, i ? 4 : 7, 0.6, true)));
    return path;
  }

  // Returnerar önskad kameralutning (radianer) eller null
  fly(dt, drone) {
    const a = this.list[this.i], p = drone.pos;
    if (!this.view) { this.view = this._viewpoint(a, p); this.path = null; }
    const v = this.view;
    if (!this.path) this.path = this._plan(p, v);
    let lookAt = null;
    if (this.phase === 'climb' || this.phase === 'travel' || this.phase === 'descend') {
      // Följ den planerade vägen punkt för punkt: ut i det fria, upp, över stan, ned och in under tak eller bro
      const q = this.path[0], last = this.path.length === 1;
      const d = steer(drone, q.x, q.y, q.z, q.v, dt);
      if (q.look) lookAt = a;
      if (d < (last ? 1 : q.near)) { if (last) { this.phase = 'view'; this.t = 0; this.orbit = v.ang; this.dir = 1; } else this.path.shift(); }
    } else if (a.ph) {
      // Står still där fotot togs; fotot glimmar till över vyn, sedan nästa verk
      this.t += dt;
      steer(drone, v.x, v.y, v.z, 2, dt);
      lookAt = a;
      const t = this.t - 2.5;
      this.photoAlpha = t < 0 ? 0 : t < 0.8 ? t / 0.8 * 0.92 : t < 4.2 ? 0.92 : t < 5.2 ? (1 - (t - 4.2)) * 0.92 : 0;
      if (this.t > 10) this.next();
    } else {
      // Inget foto: kretsa sakta runt verket i 12 s
      this.t += dt;
      const pos = (o) => { const x = a.x + Math.sin(o) * v.r, z = a.z + Math.cos(o) * v.r; return { x, y: gy(x, z) + (v.y - gy(v.x, v.z)), z }; };
      const o = this.orbit + this.dir * dt * 0.12, c = pos(o), ahead = pos(o + this.dir * 0.1);
      // Hus eller bro i vägen: vänd och kretsa åt andra hållet
      if (!clear(this.grid, c, ahead, 0.9)) { this.dir = -this.dir; steer(drone, p.x, p.y, p.z, 4, dt); } else { this.orbit = o; steer(drone, c.x, c.y, c.z, 4, dt); }
      lookAt = a;
      if (this.t > 12) this.next();
    }
    this._photo(dt);
    // Nosen: mot verket nära, annars i färdriktningen
    let yaw;
    if (lookAt && v.fov && Math.hypot(v.x - p.x, v.z - p.z) < 25) yaw = v.yaw;
    else if (lookAt) yaw = Math.atan2(-(lookAt.x - p.x), -(lookAt.z - p.z));
    else if (Math.hypot(drone.vel.x, drone.vel.z) > 1) yaw = Math.atan2(-drone.vel.x, -drone.vel.z);
    if (yaw != null) drone.yaw += wrap(yaw - drone.yaw) * Math.min(1, dt * 2.5);
    drone.pitch += (0.05 - drone.pitch) * Math.min(1, dt * 3);
    drone.roll += (0 - drone.roll) * Math.min(1, dt * 3);
    drone.throttle = 0;
    if (lookAt && v.fov && this.phase === 'view') return v.pitch;
    if (lookAt) { const d = Math.hypot(lookAt.x - p.x, lookAt.z - p.z) || 1; return Math.atan2(gy(lookAt.x, lookAt.z) + (lookAt.mh || 3) * 0.5 - p.y, d); }
    return -0.15;
  }

  _show() {
    const a = this.list[this.i];
    this._loadPhoto(a);
    if (!this.panel || !a) return;
    const meta = [a.a, a.y].filter(Boolean).join(', ');
    const kind = [a.t, a.m].filter(Boolean).join(' i ');
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    this.panel.innerHTML = `<div class="art-n">${esc(a.n)}${a.alt ? ` <span>(${esc(a.alt)})</span>` : ''}</div>` +
      (meta ? `<div class="art-m">${esc(meta)}</div>` : '') + (kind ? `<div class="art-k">${esc(kind.charAt(0).toUpperCase() + kind.slice(1))}</div>` : '') +
      (a.d ? `<div class="art-d">${esc(a.d)}</div>` : '') + (a.inne ? '<div class="art-d">Står inomhus enligt kartan. Här visas det utanför huset.</div>' : '') +
      `<div class="art-f">Konstrundan · verk ${this.i + 1} av ${this.list.length}<span class="art-keys"> · N nästa, B förra, K avsluta</span> · Källa: OpenStreetMap${a.ph ? ' · foto: Wikimedia Commons' : ''}</div>`;
    this.panel.hidden = false;
  }

  // Kort text för HUD i VR
  hudText() {
    const a = this.current;
    if (!a) return null;
    return `KONST ${this.i + 1}/${this.list.length}: ${a.n}${a.a ? ' – ' + a.a : ''}${a.y ? ' (' + a.y + ')' : ''}`;
  }
}
