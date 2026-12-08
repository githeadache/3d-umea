import * as THREE from 'three';
import { groundAt } from './terrain.js';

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
const STEEL = M('#d9dee3'), BRONZE = M('#6b4a2e'), GRANITE = M('#8d8a84'), CONCRETE = M('#b3afa6'), WOOD = M('#a07a4f'), ROCK = M('#7f7b74');
function part(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m;
}
// Mänsklig figur, höjd h (enkla volymer), färger: [byxor, tröja, hud]
function figure(g, h, cols, x = 0, z = 0, ry = 0, sit = false) {
  const f = new THREE.Group(); f.position.set(x, 0, z); f.rotation.y = ry; g.add(f);
  const k = h / 1.8, [legs, body, skin] = cols.map((c) => (c instanceof THREE.Material ? c : M(c)));
  if (sit) {
    part(f, new THREE.BoxGeometry(0.36 * k, 0.16 * k, 0.5 * k), legs, 0, 0.45 * k, 0.15 * k);
    part(f, new THREE.BoxGeometry(0.34 * k, 0.45 * k, 0.14 * k), legs, 0, 0.22 * k, 0.38 * k);
    part(f, new THREE.BoxGeometry(0.42 * k, 0.6 * k, 0.24 * k), body, 0, 0.85 * k, -0.05 * k);
    part(f, new THREE.SphereGeometry(0.12 * k, 10, 8), skin, 0, 1.28 * k, -0.02 * k);
  } else {
    part(f, new THREE.BoxGeometry(0.15 * k, 0.85 * k, 0.18 * k), legs, -0.1 * k, 0.43 * k, 0);
    part(f, new THREE.BoxGeometry(0.15 * k, 0.85 * k, 0.18 * k), legs, 0.1 * k, 0.43 * k, 0);
    part(f, new THREE.BoxGeometry(0.44 * k, 0.62 * k, 0.24 * k), body, 0, 1.16 * k, 0);
    part(f, new THREE.BoxGeometry(0.1 * k, 0.6 * k, 0.12 * k), body, -0.28 * k, 1.15 * k, 0);
    part(f, new THREE.BoxGeometry(0.1 * k, 0.6 * k, 0.12 * k), body, 0.28 * k, 1.15 * k, 0);
    part(f, new THREE.SphereGeometry(0.12 * k, 10, 8), skin, 0, 1.62 * k, 0);
  }
  return f;
}
const pedestal = (g, w, h, mat = GRANITE) => part(g, new THREE.BoxGeometry(w, h, w), mat, 0, h / 2, 0);

const MODELS = {
  // Sean Henry: målad bronsman i naturlig storlek på sockel (Rådhustorget)
  'Standing man': (g) => { pedestal(g, 0.9, 0.5); figure(g, 2.0, ['#3a3d44', '#c9d4dc', '#d6a98a']).position.y = 0.5; },
  // Camilla Akraka: röd puma (polyesterkomposit, gyllene gap) på burliknande stålställning ~3 m, totalt 4,3 m
  Listen: (g) => {
    for (const [x, z] of [[-0.9, -1.2], [0.9, -1.2], [-0.9, 1.2], [0.9, 1.2]]) part(g, new THREE.BoxGeometry(0.1, 3, 0.1), STEEL, x, 1.5, z);
    for (const y of [1, 2, 3]) { part(g, new THREE.BoxGeometry(1.9, 0.08, 0.08), STEEL, 0, y, -1.2); part(g, new THREE.BoxGeometry(1.9, 0.08, 0.08), STEEL, 0, y, 1.2); part(g, new THREE.BoxGeometry(0.08, 0.08, 2.5), STEEL, -0.9, y, 0); part(g, new THREE.BoxGeometry(0.08, 0.08, 2.5), STEEL, 0.9, y, 0); }
    const red = M('#b0141c'), gold = M('#d4a62a');
    const cat = new THREE.Group(); cat.position.y = 3.05; g.add(cat);
    part(cat, new THREE.SphereGeometry(0.5, 12, 8).scale(1, 0.75, 1.9), red, 0, 0.45, 0.1, 0.25);
    part(cat, new THREE.SphereGeometry(0.34, 12, 8), red, 0, 0.95, -0.85);
    part(cat, new THREE.ConeGeometry(0.2, 0.35, 8).rotateX(-Math.PI / 2), gold, 0, 0.88, -1.15); // gapet
    for (const [x, z] of [[-0.25, -0.6], [0.25, -0.6], [-0.25, 0.7], [0.25, 0.7]]) part(cat, new THREE.CylinderGeometry(0.09, 0.07, 0.5, 6), red, x, 0.2, z);
    part(cat, new THREE.CylinderGeometry(0.05, 0.03, 1.1, 6), red, 0, 0.55, 1.4, 0.9);
  },
  // Vicke Lindstrand: 9 m hög glasskulptur av gröna "lågor" (Järnvägstorget)
  'Grön eld': (g) => {
    const glass = M('#3fae78', { transparent: true, opacity: 0.78, emissive: '#0d3b24' });
    part(g, new THREE.CylinderGeometry(1.6, 1.8, 0.4, 12), CONCRETE, 0, 0.2, 0);
    [[0, 9, 0, 0.9], [0.8, 6.5, 0.3, 0.7], [-0.7, 7, -0.4, 0.75], [0.3, 5, -0.9, 0.6], [-0.4, 5.5, 0.9, 0.6]].forEach(([x, h, z, r], i) =>
      part(g, new THREE.ConeGeometry(r, h - 0.4, 5), glass, x, 0.4 + (h - 0.4) / 2, z, 0, i, (i % 2 ? 0.06 : -0.05)));
  },
  // Mehmet Ali Uysal: 9 m hög klädnypa i trä som nyper i gräsmattan (Öbackaparken)
  'Skin 4': (g) => {
    const tilt = 0.12;
    part(g, new THREE.BoxGeometry(0.9, 9, 0.5), WOOD, -0.32, 4.2, 0, 0, 0, tilt);
    part(g, new THREE.BoxGeometry(0.9, 9, 0.5), WOOD, 0.32, 4.2, 0, 0, 0, -tilt);
    part(g, new THREE.TorusGeometry(0.45, 0.09, 6, 16), STEEL, 0, 4.8, 0, 0, Math.PI / 2, 0); // fjädern
  },
  // Ernst Nordin: polerade fyrkantsrör i rostfritt stål, diagonal komposition med fyra ben (norrsken)
  'Norra skenet': (g) => {
    for (let i = 0; i < 14; i++) {
      const L = 5 + ((i * 37) % 9) * 0.55, x = (i - 7) * 0.42;
      part(g, new THREE.BoxGeometry(0.22, L, 0.22), M('#e6eaee', { emissive: '#30363c' }), x, L * 0.42, (i % 3) * 0.3 - 0.3, 0, 0, -0.55 + (i % 4) * 0.04);
    }
    for (const [x, z] of [[-2.6, -0.8], [-2.2, 0.8], [2.2, -0.8], [2.6, 0.8]]) part(g, new THREE.BoxGeometry(0.2, 1.6, 0.2), STEEL, x, 0.8, z);
  },
  // Jaume Plensa: tre människofigurer av bokstäver i brons, kring träd (Umedalen/Öbacka)
  'Heart of trees': (g) => {
    const lattice = M('#4a3a2a', { wireframe: true });
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2, x = Math.sin(a) * 3.2, z = Math.cos(a) * 3.2;
      part(g, new THREE.CylinderGeometry(0.18, 0.25, 6, 6), M('#5b4331'), x, 3, z);
      part(g, new THREE.IcosahedronGeometry(1.6, 0), M('#4f8a45'), x, 6.2, z);
      const f = figure(g, 1.8, [lattice, lattice, lattice], x + Math.sin(a) * 0.55, z + Math.cos(a) * 0.55, a + Math.PI, true);
    }
  },
  // Florian Kynman: DNA-spiral, 4,4 m
  DNA: (g) => {
    for (let i = 0; i < 22; i++) {
      const y = 0.3 + i * 0.19, a = i * 0.5;
      part(g, new THREE.SphereGeometry(0.11, 8, 6), STEEL, Math.cos(a) * 0.55, y, Math.sin(a) * 0.55);
      part(g, new THREE.SphereGeometry(0.11, 8, 6), STEEL, -Math.cos(a) * 0.55, y, -Math.sin(a) * 0.55);
      if (i % 2 === 0) part(g, new THREE.BoxGeometry(1.1, 0.04, 0.04), M('#c9a227'), 0, y, 0, 0, -a, 0);
    }
  },
  // Mikael Åberg: pojke med cyklop, gröna stövlar och blå-röd mössa
  Hoppare: (g) => {
    const f = figure(g, 2.2, ['#2f7a3a', '#3b5b8f', '#e0b896']);
    part(f, new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M('#c0282d'), 0, 2.02, 0);
    part(f, new THREE.BoxGeometry(0.26, 0.1, 0.1), M('#7fc4e0'), 0, 1.98, -0.13);
  },
  // Cristos Gianakos: två kubiska stålfåtöljer vända mot varandra
  '2 x 3² Cube': (g) => {
    for (const s of [1, -1]) {
      const c = new THREE.Group(); c.position.z = s * 1.3; c.rotation.y = s > 0 ? 0 : Math.PI; g.add(c);
      part(c, new THREE.BoxGeometry(1.2, 0.5, 1.2), STEEL, 0, 0.25, 0);
      part(c, new THREE.BoxGeometry(1.2, 1.2, 0.15), STEEL, 0, 0.6, 0.53);
      part(c, new THREE.BoxGeometry(0.15, 0.8, 1.2), STEEL, -0.53, 0.4, 0); part(c, new THREE.BoxGeometry(0.15, 0.8, 1.2), STEEL, 0.53, 0.4, 0);
    }
  },
  // Takashi Naraha: stenar i block (granit)
  Mandala: (g) => { for (let i = 0; i < 9; i++) part(g, new THREE.BoxGeometry(0.9, 0.9, 0.9), GRANITE, ((i % 3) - 1) * 1.05, 0.45 + (i === 4 ? 0.9 : 0), (Math.floor(i / 3) - 1) * 1.05); },
  // Eva Marklund: världsdelarnas högsta bergstoppar
  Snökontinenter: (g) => { [[0, 2.6], [1.2, 1.9], [-1.1, 2.1], [0.4, 1.5], [-0.4, 1.7], [1.5, 1.2], [-1.6, 1.4]].forEach(([x, h], i) => { part(g, new THREE.ConeGeometry(0.55, h, 5), ROCK, x, h / 2, (i % 2) * 0.6 - 0.3); part(g, new THREE.ConeGeometry(0.2, h * 0.3, 5), M('#f2f2ee'), x, h * 0.85, (i % 2) * 0.6 - 0.3); }); },
  // Hiroshi Koyama: dörr i sten
  Door: (g) => { part(g, new THREE.BoxGeometry(0.5, 3, 0.6), ROCK, -0.9, 1.5, 0); part(g, new THREE.BoxGeometry(0.5, 3, 0.6), ROCK, 0.9, 1.5, 0); part(g, new THREE.BoxGeometry(2.3, 0.5, 0.6), ROCK, 0, 3.2, 0); },
  // Sigurður Guðmundsson: pil i sten
  Arrow: (g) => { part(g, new THREE.BoxGeometry(0.6, 0.5, 3), ROCK, 0, 0.25, 0.5); part(g, new THREE.ConeGeometry(0.8, 1.4, 3).rotateX(-Math.PI / 2), ROCK, 0, 0.3, -1.6, 0, 0, Math.PI / 6); },
  // Mikael Richter: uppvärmda betongsoffor
  'Laddningsplats för ljushuvuden': (g) => { for (const x of [-1.8, 0, 1.8]) { part(g, new THREE.BoxGeometry(1.5, 0.45, 0.7), CONCRETE, x, 0.22, 0); part(g, new THREE.BoxGeometry(1.5, 0.5, 0.2), CONCRETE, x, 0.7, 0.3); } },
  // Mariel Rosendahl: soffa i betong
  'Taket i mitt rum är stjärnorna': (g) => { part(g, new THREE.BoxGeometry(2.4, 0.45, 0.9), CONCRETE, 0, 0.22, 0); part(g, new THREE.BoxGeometry(2.4, 0.6, 0.25), CONCRETE, 0, 0.75, 0.33); part(g, new THREE.BoxGeometry(0.25, 0.7, 0.9), CONCRETE, -1.2, 0.35, 0); part(g, new THREE.BoxGeometry(0.25, 0.7, 0.9), CONCRETE, 1.2, 0.35, 0); },
  // Einar Höste: betongvägg 4 m hög, 34 m lång, med utbrytande plan
  'Utbrytande plan': (g) => { for (let i = 0; i < 9; i++) part(g, new THREE.BoxGeometry(3.6, 4 - (i % 3) * 0.6, 0.4 + (i % 2) * 0.4), CONCRETE, -15 + i * 3.8, 2 - (i % 3) * 0.3, (i % 2) * 0.3, 0, (i % 3 - 1) * 0.12, 0); },
  // Busshållplats som konstverk
  'Station of Being': (g) => { part(g, new THREE.BoxGeometry(4, 0.15, 1.8), M('#e8e2d2'), 0, 2.6, 0); part(g, new THREE.BoxGeometry(4, 2.5, 0.08), M('#a9c6d4', { transparent: true, opacity: 0.5 }), 0, 1.3, 0.85); part(g, new THREE.BoxGeometry(2.4, 0.45, 0.45), WOOD, 0, 0.45, 0.5); },
};

function marker(a) {
  const g = new THREE.Group();
  const special = MODELS[a.n];
  if (special) { special(g); g.position.set(a.x, gy(a.x, a.z), a.z); return g; }
  const col = new THREE.MeshLambertMaterial({ color: colorFor(a.m) });
  const stone = new THREE.MeshLambertMaterial({ color: '#9a978f' });
  const h = Math.min(6, a.h || 2.6);
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; g.add(m); return m; };
  if (/väggmålning|mosaik|kakelverk|relief/.test(a.t)) {
    add(new THREE.BoxGeometry(3.2, 2.2, 0.25), col, 1.6);
  } else if (/staty|byst/.test(a.t)) {
    add(new THREE.BoxGeometry(1.1, 1.0, 1.1), stone, 0.5);
    if (a.k === 'bust') add(new THREE.SphereGeometry(0.42, 10, 8), col, 1.55);
    else { add(new THREE.CylinderGeometry(0.28, 0.36, h * 0.6, 8), col, 1 + h * 0.3); add(new THREE.SphereGeometry(0.24, 10, 8), col, 1.15 + h * 0.62); }
  } else if (/minnesmärke|monument/.test(a.t)) {
    add(new THREE.BoxGeometry(1.4, 0.4, 1.4), stone, 0.2);
    add(new THREE.CylinderGeometry(0.35, 0.55, 3.6, 4), stone, 2.2).rotation.y = Math.PI / 4;
  } else {
    add(new THREE.CylinderGeometry(0.7, 0.8, 0.5, 10), stone, 0.25);
    const k = add(new THREE.TorusKnotGeometry(0.55 * (h / 2.6), 0.16 * (h / 2.6), 48, 6), col, 0.5 + h * 0.45);
    k.rotation.set(0.4, a.x % 3, 0.2);
  }
  g.position.set(a.x, gy(a.x, a.z), a.z);
  return g;
}

export function buildArt(list = []) {
  const group = new THREE.Group();
  for (const a of list) group.add(marker(a));
  return { group, count: list.length };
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
  }

  start(fromPos) {
    if (!this.list.length) return;
    // Börja vid verket närmast drönaren
    let best = Infinity;
    this.list.forEach((a, k) => { const d = Math.hypot(a.x - fromPos.x, a.z - fromPos.z); if (d < best) { best = d; this.i = k; } });
    this.on = true; this.phase = 'climb'; this.view = null;
    this._show();
  }
  stop() { this.on = false; if (this.panel) this.panel.hidden = true; }
  next(step = 1) { if (!this.on) return; this.i = (this.i + step + this.list.length) % this.list.length; this.phase = 'climb'; this.view = null; this._show(); }

  get current() { return this.on ? this.list[this.i] : null; }

  // Fri utsiktspunkt 16 m från verket, helst från hållet vi kommer ifrån
  _viewpoint(a, from) {
    const g = gy(a.x, a.z), r = 16;
    const pref = Math.atan2(from.x - a.x, from.z - a.z);
    let best = null;
    for (let k = 0; k < 16; k++) {
      const ang = pref + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
      const x = a.x + Math.sin(ang) * r, z = a.z + Math.cos(ang) * r, y = Math.max(gy(x, z), g) + 7;
      let free = true;
      for (let h = 0; h <= 60 && free; h += 6) if (this.grid.hit(x, y + h, z, 2.5)) free = false;
      for (let s = 0.2; s < 0.9 && free; s += 0.2) if (this.grid.hit(x + (a.x - x) * s, y + (g + 2 - y) * s, z + (a.z - z) * s, 0.5)) free = false;
      if (free) { best = { x, y, z, ang }; break; }
    }
    return best || { x: a.x + Math.sin(pref) * r, y: g + 25, z: a.z + Math.cos(pref) * r, ang: pref };
  }

  _cruise(x0, z0, x1, z1) {
    let g = 0;
    for (let s = 0; s <= 1; s += 0.05) g = Math.max(g, gy(x0 + (x1 - x0) * s, z0 + (z1 - z0) * s));
    return g + 62;
  }

  // Returnerar önskad kameralutning (radianer) eller null
  fly(dt, drone) {
    const a = this.list[this.i], p = drone.pos;
    if (!this.view) this.view = this._viewpoint(a, p);
    const v = this.view;
    let lookAt = null;
    if (this.phase === 'climb') {
      const cy = this._cruise(p.x, p.z, v.x, v.z);
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (d < 40) this.phase = 'descend';
      else if (steer(drone, p.x, cy, p.z, 8, dt) < 2) this.phase = 'travel';
    } else if (this.phase === 'travel') {
      const cy = this._cruise(p.x, p.z, v.x, v.z);
      if (steer(drone, v.x, cy, v.z, 20, dt) < 6) this.phase = 'descend';
    } else if (this.phase === 'descend') {
      if (steer(drone, v.x, v.y, v.z, 7, dt) < 1) { this.phase = 'view'; this.t = 0; this.orbit = v.ang; }
      lookAt = a;
    } else {
      // Kretsa sakta runt verket i 14 s, sedan nästa
      this.t += dt;
      this.orbit += dt * 0.12;
      const r = 16, x = a.x + Math.sin(this.orbit) * r, z = a.z + Math.cos(this.orbit) * r;
      if (this.grid.hit(x, v.y, z, 2.5)) this.orbit -= dt * 0.12; // stanna hellre än att flyga in i ett hus
      else steer(drone, x, v.y, z, 4, dt);
      lookAt = a;
      if (this.t > 14) this.next();
    }
    // Nosen: mot verket nära, annars i färdriktningen
    let yaw;
    if (lookAt) yaw = Math.atan2(-(lookAt.x - p.x), -(lookAt.z - p.z));
    else if (Math.hypot(drone.vel.x, drone.vel.z) > 1) yaw = Math.atan2(-drone.vel.x, -drone.vel.z);
    if (yaw != null) drone.yaw += wrap(yaw - drone.yaw) * Math.min(1, dt * 2.5);
    drone.pitch += (0.05 - drone.pitch) * Math.min(1, dt * 3);
    drone.roll += (0 - drone.roll) * Math.min(1, dt * 3);
    drone.throttle = 0;
    if (lookAt) { const d = Math.hypot(lookAt.x - p.x, lookAt.z - p.z) || 1; return Math.atan2(gy(lookAt.x, lookAt.z) + 1.8 - p.y, d); }
    return -0.15;
  }

  _show() {
    const a = this.list[this.i];
    if (!this.panel || !a) return;
    const meta = [a.a, a.y].filter(Boolean).join(', ');
    const kind = [a.t, a.m].filter(Boolean).join(' i ');
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    this.panel.innerHTML = `<div class="art-n">${esc(a.n)}${a.alt ? ` <span>(${esc(a.alt)})</span>` : ''}</div>` +
      (meta ? `<div class="art-m">${esc(meta)}</div>` : '') + (kind ? `<div class="art-k">${esc(kind.charAt(0).toUpperCase() + kind.slice(1))}</div>` : '') +
      (a.d ? `<div class="art-d">${esc(a.d)}</div>` : '') +
      `<div class="art-f">Konstrundan · verk ${this.i + 1} av ${this.list.length} · N nästa, B förra, K avsluta · Källa: OpenStreetMap</div>`;
    this.panel.hidden = false;
  }

  // Kort text för HUD i VR
  hudText() {
    const a = this.current;
    if (!a) return null;
    return `KONST ${this.i + 1}/${this.list.length}: ${a.n}${a.a ? ' – ' + a.a : ''}${a.y ? ' (' + a.y + ')' : ''}`;
  }
}
