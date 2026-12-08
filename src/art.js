import * as THREE from 'three';
import { groundAt } from './terrain.js';

// Offentlig konst i Umeå (OSM: tourism=artwork, historic=memorial/monument).
// Verken visas som enkla markörer (sockel + form efter typ och material) – inte
// som kopior av konstverken. Konstrundan ("Art lovers flight") flyger mellan dem
// i den ordning datafilen anger, stannar och kretsar runt varje verk och visar
// fakta ur OSM: namn, konstnär, år, material och beskrivning.

const gy = (x, z) => Math.max(0, groundAt(x, z));
const MATERIAL_COLOR = [
  [/brons|koppar/, '#8a5a32'], [/rostfritt|stål|aluminium|järn/, '#b9bec4'], [/granit|sten/, '#8d8a84'],
  [/glas/, '#5fae8c'], [/trä/, '#8a6440'], [/betong/, '#b0aca4'], [/plast|polyester/, '#e7e4dc'],
];
const colorFor = (m) => (MATERIAL_COLOR.find(([re]) => re.test(m || '')) || [0, '#c9a227'])[1];

function marker(a) {
  const g = new THREE.Group();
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
