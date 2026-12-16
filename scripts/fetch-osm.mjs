// Hämtar OpenStreetMap-data för Umeå via Overpass och skriver en kompakt
// JSON (data/umea.json) med koordinater i meter (x = öster, z = söder).
//   node scripts/fetch-osm.mjs            hämtar (cachas i scripts/.cache)
//   node scripts/fetch-osm.mjs --refresh  hämtar om från Overpass
import './lm-login.mjs';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { LANDMARKS, AREAS } from './landmarks.mjs';
import { buildTerrain, sampler } from './terrain.mjs';
import { loadDTM } from './lm-dtm.mjs';
import { artPhotos } from './art-photos.mjs';
import { buildOrtho } from './ortho.mjs';
import { roofsFromOrtho, heightsFromLaser } from './lm-buildings.mjs';
import { roofsFromKommun } from './kommun-3d.mjs';
import { roofsFromLaser } from './lm-roofs.mjs';
import { alignBuildings } from './lm-align.mjs';
import { buildLmOrtho } from './lm-ortho.mjs';
import { treesFromLaser } from './lm-trees.mjs';

// Lantmäteriets steg får inte stoppa hela körningen: vid fel används OSM/AWS-data i stället
async function lmTry(name, fn, fallback = 0) {
  try { return await fn(); }
  catch (e) {
    const code = /svarade (\d+)/.exec(e.message)?.[1];
    if (code === '403') console.log(`${name}: inloggningen godkänd men kontot har ingen åtkomst till produkten (403) – beställ den på Geotorget. Fortsätter utan.`);
    else if (code === '401') console.log(`${name}: fel användarnamn eller lösenord (401). Fortsätter utan.`);
    else console.log(`${name}: ${e.message}${e.cause ? ` (${e.cause.code || ""} ${e.cause.message || e.cause})` : ""}. Fortsätter utan.`);
    return fallback;
  }
}

// Söderut till och med Ön (Vakin, Öbacka), västerut till Volvos fabrik på Böleäng
const BBOX = { s: 63.796, w: 20.193, n: 63.842, e: 20.330 };
const ORIGIN = { lat: 63.8258, lon: 20.2630 };
const CACHE = new URL('./.cache/osm-raw.json', import.meta.url);

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const bb = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const query = `
[out:json][timeout:240];
(
  way["building"](${bb}); relation["building"](${bb});
  way["building:part"](${bb}); relation["building:part"](${bb});
  way["highway"](${bb});
  way["natural"="water"](${bb}); relation["natural"="water"](${bb});
  way["waterway"="riverbank"](${bb}); relation["waterway"="riverbank"](${bb});
  way["leisure"~"park|garden|pitch|playground|golf_course"](${bb}); relation["leisure"~"park|garden"](${bb});
  way["landuse"~"grass|forest|meadow|recreation_ground|cemetery|village_green"](${bb});
  way["natural"~"wood|scrub|grassland"](${bb});
  relation["landuse"~"forest|grass"](${bb}); relation["natural"~"wood"](${bb});
  way["railway"="rail"](${bb});
  way["place"="square"](${bb}); way["amenity"="parking"](${bb});
  way["man_made"="pier"](${bb}); way["leisure"="marina"](${bb});
  way["man_made"~"storage_tank|silo|wastewater_tank"](${bb}); way["man_made"="wastewater_plant"](${bb});
  way["landuse"="basin"](${bb}); way["natural"="water"]["water"~"basin|wastewater|reservoir"](${bb});
  node["name"="Sjöbris"](${bb});
  way["amenity"~"university|hospital"](${bb}); relation["name"="Gammlia"](${bb}); way["landuse"="industrial"]["name"](${bb});
  node["man_made"="windmill"](${bb}); node["name"="Gammlias väderkvarn"](${bb});
  nwr["tourism"="artwork"](${bb}); nwr["historic"~"memorial|monument"](${bb});
  node["natural"="tree"](${bb}); way["natural"="tree_row"](${bb});
);
out geom;
`;

// ---------- Geometrihjälp ----------
const R = 6378137;
const kx = (Math.PI / 180) * R * Math.cos((ORIGIN.lat * Math.PI) / 180);
const kz = (Math.PI / 180) * R;
const r1 = (n) => Math.round(n * 10) / 10;
const proj = (p) => [r1((p.lon - ORIGIN.lon) * kx), r1(-(p.lat - ORIGIN.lat) * kz)];
const LIM = {
  x0: (BBOX.w - ORIGIN.lon) * kx, x1: (BBOX.e - ORIGIN.lon) * kx,
  z0: -(BBOX.n - ORIGIN.lat) * kz, z1: -(BBOX.s - ORIGIN.lat) * kz,
};

const inCore = (x, z) => (x / 1050) ** 2 + ((z + 180) / 560) ** 2 < 1;

function hash(n) {
  n = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const centroid = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const open = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
function pip(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function bboxOf(r) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  return { x0, z0, x1, z1 };
}
// Minsta omslutande rektangel: { hw (halv bredd), hl (halv längd), ux, uz (längdriktning) }
function obb(r) {
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    let ux = b[0] - a[0], uz = b[1] - a[1];
    const L = Math.hypot(ux, uz); if (L < 0.5) continue;
    ux /= L; uz /= L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of r) { const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) best = { A, u0, u1, v0, v1, ux, uz };
  }
  if (!best) return null;
  let { u0, u1, v0, v1, ux, uz } = best;
  if (v1 - v0 > u1 - u0) { [ux, uz] = [-uz, ux]; [u0, u1, v0, v1] = [v0, v1, -u1, -u0]; }
  return { hl: (u1 - u0) / 2, hw: (v1 - v0) / 2, ux, uz, A: best.A };
}

function clipRing(ring) {
  const inside = [(p) => p[0] >= LIM.x0, (p) => p[0] <= LIM.x1, (p) => p[1] >= LIM.z0, (p) => p[1] <= LIM.z1];
  const at = (a, b, ax, v) => { const t = (v - a[ax]) / (b[ax] - a[ax]); return [r1(a[0] + (b[0] - a[0]) * t), r1(a[1] + (b[1] - a[1]) * t)]; };
  const cut = [(a, b) => at(a, b, 0, LIM.x0), (a, b) => at(a, b, 0, LIM.x1), (a, b) => at(a, b, 1, LIM.z0), (a, b) => at(a, b, 1, LIM.z1)];
  let out = ring;
  for (let i = 0; i < 4 && out.length; i++) {
    const inp = out; out = [];
    for (let j = 0; j < inp.length; j++) {
      const cur = inp[j], prev = inp[(j + inp.length - 1) % inp.length];
      if (inside[i](cur)) { if (!inside[i](prev)) out.push(cut[i](prev, cur)); out.push(cur); }
      else if (inside[i](prev)) out.push(cut[i](prev, cur));
    }
  }
  return out;
}
function assembleRings(ways) {
  const segs = ways.map((w) => w.slice());
  const rings = [];
  const key = (p) => `${p[0]},${p[1]}`;
  while (segs.length) {
    let ring = segs.shift();
    for (let guard = 0; key(ring[0]) !== key(ring[ring.length - 1]) && guard < 10000; guard++) {
      const end = key(ring[ring.length - 1]);
      const i = segs.findIndex((s) => key(s[0]) === end || key(s[s.length - 1]) === end);
      if (i < 0) break;
      let s = segs.splice(i, 1)[0];
      if (key(s[0]) !== end) s = s.reverse();
      ring = ring.concat(s.slice(1));
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

// ---------- Färger ----------
const NAMED = {
  white: '#eeeae2', black: '#2b2b2d', grey: '#8f9296', gray: '#8f9296', darkgrey: '#5a5d61', darkgray: '#5a5d61', lightgrey: '#c2c4c6', lightgray: '#c2c4c6', silver: '#b8bcc0',
  red: '#9a3528', darkred: '#6e2a26', maroon: '#6e2a26', brown: '#6d4c3a', tan: '#c9ad85', beige: '#ddd0b0', cream: '#ece3c8', ivory: '#efe9d8',
  yellow: '#e2c76a', gold: '#d6b25a', orange: '#d4874a', pink: '#d9a7a0', salmon: '#e09a86',
  green: '#5f7f55', darkgreen: '#35503a', olive: '#7d7a4a', blue: '#5d7a99', lightblue: '#a8c2d6', navy: '#2f3d55', teal: '#4f8a87', turquoise: '#5fa8a2', purple: '#7a5a85',
};
function colour(v) {
  if (!v) return null;
  v = v.trim().toLowerCase().replace(/[\s_-]/g, '');
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return '#' + [...v.slice(1)].map((c) => c + c).join('');
  return NAMED[v] || null;
}
const pick = (arr, seed) => arr[Math.floor(hash(seed) * arr.length) % arr.length];
const WALL = {
  house: ['#8f2e23', '#8f2e23', '#a8362a', '#ece2c8', '#f0e8d4', '#e2c76a', '#d9c27a', '#c9d3d6', '#b9c9b0', '#7d5a45'],
  apartments: ['#d8c9a8', '#c4a27a', '#b8735a', '#e3d8c2', '#cfc6b6', '#a9533f', '#e0cf9a', '#e8dcc6', '#c97f5f', '#d6cdb9'],
  commercial: ['#c9ccd0', '#aeb6bd', '#d6d2c8', '#8f9aa3', '#b9a48a', '#cfc8bb'],
  industrial: ['#9aa0a4', '#b0aca2', '#7f8a8f', '#a39b8b', '#8a6e5a', '#6f7f8a'],
  church: ['#efe9dc', '#e9e4da', '#9e4b36'],
  shed: ['#8f2e23', '#8f2e23', '#7d5a45', '#c9c2b4'],
};
const ROOF = {
  pitchedHouse: ['#2f2f31', '#3a3a3c', '#8b3a2b', '#7a3326', '#5a3a2a', '#6e2a26', '#45474a'],
  pitchedBig: ['#3b3b3d', '#6e2a26', '#4a4a4c', '#2f3a44', '#5a5d61', '#7a3326'],
  flat: ['#6b6b6d', '#77777a', '#5f6062', '#808083'],
};
const MAT_WALL = { brick: ['#9e4b36', '#a34b36', '#b0583d', '#8e4231', '#c9a26a'], wood: null, concrete: ['#bdb8ae', '#c4c0b6', '#aeaaa2'], glass: ['#9fb6c4', '#a8bfcc'], plaster: null, metal: ['#9aa3aa', '#8a949b'], stone: ['#b8b2a6'] };
const MAT_ROOF = { roof_tiles: '#8b3a2b', tile: '#8b3a2b', metal: '#3a3a3c', tin: '#45474a', copper: '#5f8f7b', tar_paper: '#3d3d3f', asphalt: '#3d3d3f', glass: '#a8c2d6', concrete: '#7a7a7c', slate: '#3e4247', eternit: '#5f6062', grass: '#5f7f45' };

// ---------- Byggnader ----------
const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'cabin', 'hut', 'farm', 'bungalow', 'villa']);
const SHED = new Set(['shed', 'garage', 'garages', 'carport', 'barn', 'farm_auxiliary', 'stable', 'greenhouse', 'roof', 'hut', 'service', 'kiosk', 'boathouse']);
const APART = new Set(['apartments', 'residential', 'dormitory']);
const CHURCH = new Set(['church', 'cathedral', 'chapel']);
const BIG = new Set(['commercial', 'retail', 'office', 'university', 'hospital', 'school', 'public', 'civic', 'hotel', 'industrial', 'warehouse', 'sports_hall', 'train_station', 'transportation', 'government', 'kindergarten', 'college', 'sports_centre', 'stadium', 'parking']);
const SHAPES = {
  flat: 'flat', gabled: 'gabled', saltbox: 'gabled', double_saltbox: 'gabled', side_hipped: 'hipped', hipped: 'hipped',
  'half-hipped': 'hipped', quadruple_saltbox: 'hipped', many: 'hipped', pyramidal: 'pyramidal', skillion: 'skillion', lean_to: 'skillion',
  gambrel: 'gambrel', mansard: 'mansard', dome: 'dome', round: 'dome', onion: 'dome', cone: 'pyramidal',
};
const num = (v) => { const n = parseFloat(v); return isNaN(n) ? null : n; };

function makeBuilding(el, ring, holes, idx, lm) {
  const t = el.tags;
  const kind = t.building && t.building !== 'yes' ? t.building : (t['building:part'] && t['building:part'] !== 'yes' ? t['building:part'] : 'yes');
  const A = Math.abs(area(ring));
  const box = obb(ring);
  if (!box) return null;
  const rect = A / (box.A || 1);
  const seed = el.id;

  // Takform
  let shape = SHAPES[t['roof:shape']] || null;
  const levels = num(t['building:levels']);
  const isHouse = HOUSE.has(kind) || (kind === 'yes' && A < 180 && (levels ?? 2) <= 2);
  const isShed = SHED.has(kind) || (kind === 'yes' && A < 40);
  if (!shape) {
    if (CHURCH.has(kind)) shape = 'gabled';
    else if (isShed) shape = A < 15 ? 'flat' : 'gabled';
    else if (isHouse) shape = hash(seed + 5) < 0.85 ? 'gabled' : 'hipped';
    else if (APART.has(kind) && (levels ?? 4) <= 6 && rect > 0.78 && box.hw < 11) {
      const r = hash(seed + 9);
      shape = r < 0.6 ? 'gabled' : r < 0.72 ? 'hipped' : 'flat';
    } else shape = 'flat';
  }
  if (lm?.s) shape = lm.s;
  if (holes.length && shape !== 'flat') shape = 'flat';
  if (shape !== 'flat' && rect < 0.55 && !t['roof:shape'] && !lm?.s) shape = 'flat';

  let pitch = { gabled: 32, hipped: 26, pyramidal: 30, skillion: 10, gambrel: 0, mansard: 0, dome: 0 }[shape] ?? 0;
  if (APART.has(kind) || BIG.has(kind)) pitch = Math.min(pitch, 24);
  if (CHURCH.has(kind)) pitch = 45;
  if (isShed) pitch = Math.min(pitch, 22);
  if (lm?.pitch) pitch = lm.pitch;

  let rh = 0;
  if (shape !== 'flat') {
    rh = num(t['roof:height']) ?? (num(t['roof:levels']) != null ? num(t['roof:levels']) * 2.6 : null);
    if (rh == null) {
      if (shape === 'gambrel' || shape === 'mansard') rh = Math.min(box.hw * 1.1, 6);
      else if (shape === 'dome') rh = Math.max(box.hw, box.hl) * 0.6;
      else if (shape === 'skillion') rh = Math.min(box.hw * 2 * Math.tan((pitch * Math.PI) / 180), 4);
      else rh = box.hw * Math.tan((pitch * Math.PI) / 180);
    }
    rh = Math.min(rh, lm ? 40 : 10);
    if (rh < 0.6) { shape = 'flat'; rh = 0; }
  }
  if (lm?.rh != null) rh = lm.rh;

  // Höjder
  const base = num(t.min_height) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * 3 : 0);
  const floorH = isHouse ? 2.8 : 3.1;
  let eave, top;
  const H = lm?.h ?? num(t.height ?? t['building:height']);
  if (lm?.e != null) { eave = lm.e; top = eave + rh; }
  else if (H != null) { top = H; eave = Math.max(base + 2, H - rh); }
  else if (levels != null) { eave = base + Math.max(1, levels) * floorH; top = eave + rh; }
  else {
    let e = 7;
    if (isShed) e = 2.6;
    else if (isHouse) e = A < 70 ? 3 : 5.2;
    else if (APART.has(kind)) e = 12;
    else if (CHURCH.has(kind)) e = 10;
    else if (['industrial', 'warehouse'].includes(kind)) e = 8;
    else if (BIG.has(kind)) e = 11;
    eave = base + e; top = eave + rh;
  }
  if (lm?.h != null && lm?.e == null) { top = lm.h; eave = Math.max(base + 2, top - rh); }

  // Färger
  const mat = (t['building:material'] || '').toLowerCase();
  const fam = CHURCH.has(kind) ? 'church' : isShed ? 'shed' : isHouse ? 'house' : APART.has(kind) ? 'apartments' : ['industrial', 'warehouse'].includes(kind) ? 'industrial' : BIG.has(kind) ? 'commercial' : (eave < 8 ? 'house' : 'apartments');
  let wc = colour(t['building:colour']) || (MAT_WALL[mat] ? pick(MAT_WALL[mat], seed) : null) || pick(WALL[fam], seed);
  if (mat === 'wood' && !t['building:colour']) wc = pick(WALL.house, seed);
  let rc = colour(t['roof:colour']) || MAT_ROOF[(t['roof:material'] || '').toLowerCase()] ||
    (shape === 'flat' ? pick(ROOF.flat, seed + 1) : pick(fam === 'house' || fam === 'shed' ? ROOF.pitchedHouse : ROOF.pitchedBig, seed + 1));
  if (lm?.wc) wc = lm.wc;
  if (lm?.rc) rc = lm.rc;

  let wt = mat === 'glass' ? 2 : isShed ? 0 : isHouse ? 3 : 1;
  const [ccx, ccz] = centroid(ring);
  const core = inCore(ccx, ccz);
  if (wt === 1 && core && !isHouse && (levels ?? 3) >= 2 && ['yes', 'apartments', 'commercial', 'retail', 'office', 'hotel', 'residential', 'mixed_use'].includes(kind) && hash(seed + 21) < 0.8) wt = 5;
  if (lm?.wt != null) wt = lm.wt;

  const b = { r: ring, b: r1(base), e: r1(eave), t: r1(top), s: shape === 'flat' ? undefined : shape, wc, rc, wt: wt === 1 ? undefined : wt };
  if (holes.length) b.ho = holes;
  if (t['roof:orientation'] === 'across') b.o = 1;
  if (levels && eave - base > 0) b.fh = r1((eave - base) / levels);
  if (lm) b.n = t.name || lm.match;
  if (core) b.c = 1;
  if (lm?.det) { b.dt = 1; if (lm.trim) b.tc = lm.trim; }
  if (lm?.orn) b.or = 1;
  if (lm?.sign) b.sg = lm.sign;
  // Fasadmaterial (mönster i väggshadern): landmärke, annars OSM building:material
  const FMAT = { brick: 1, plaster: 2, render: 2, stucco: 2, cement_block: 6, stone: 3, granite: 3, sandstone: 3, limestone: 3, concrete: 6, metal: 5, steel: 5, aluminium: 5, metal_plates: 5 };
  const fm = lm?.fm ?? FMAT[mat];
  if (fm) b.fm = fm;
  if (lm?.flags) b.fl = lm.flags;
  if (t['building:colour'] || t['building:material'] || t['roof:colour']) b._own = 1;
  if (t['roof:shape']) b._rs = 1;
  return b;
}

function towerFor(b, spec) {
  const ring = b.r;
  const box = obb(ring);
  const [cx, cz] = centroid(ring);
  let px = cx, pz = cz;
  const dirs = { west: [-1, 0], east: [1, 0], north: [0, -1], south: [0, 1] };
  if (spec.pos) [px, pz] = spec.pos; // uppmätt läge ur laserdatan
  else if (spec.at !== 'center') {
    // Ytterpunkt i önskad riktning, längs byggnadens längdaxel
    const d = dirs[spec.at];
    const s = Math.sign(box.ux * d[0] + box.uz * d[1]) || 1;
    const off = box.hl - spec.w / 2;
    if (Math.abs(box.ux * d[0] + box.uz * d[1]) > 0.5) { px = cx + box.ux * off * s; pz = cz + box.uz * off * s; }
    else { const vs = Math.sign(-box.uz * d[0] + box.ux * d[1]) || 1; const o2 = box.hw - spec.w / 2; px = cx - box.uz * o2 * vs; pz = cz + box.ux * o2 * vs; }
  }
  const h = spec.w / 2, ux = box.ux * h, uz = box.uz * h, vx = -box.uz * h, vz = box.ux * h;
  const sq = [[px - ux - vx, pz - uz - vz], [px + ux - vx, pz + uz - vz], [px + ux + vx, pz + uz + vz], [px - ux + vx, pz - uz + vz]].map((p) => p.map(r1));
  return { r: sq, b: 0, e: spec.h, t: spec.h + spec.spire, s: 'pyramidal', wc: spec.wc, rc: spec.rc, wt: 0, n: (b.n || '') + ' (torn)' };
}

// ---------- Hämtning ----------
async function fetchOverpass(q = query) {
  for (let attempt = 0; attempt < ENDPOINTS.length * 3; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      console.log('Frågar', url);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'umea-drone-vr/0.3' },
        body: 'data=' + encodeURIComponent(q),
      });
      const text = await res.text();
      if (!res.ok || !text.startsWith('{')) throw new Error(`${res.status} ${text.slice(0, 160).replace(/\s+/g, ' ')}`);
      return text;
    } catch (e) {
      console.warn('  misslyckades:', e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  throw new Error('Ingen Overpass-server svarade');
}

let raw;
if (!process.argv.includes('--refresh')) raw = await readFile(CACHE, 'utf8').catch(() => null);
if (!raw) {
  raw = await fetchOverpass();
  await mkdir(new URL('./.cache/', import.meta.url), { recursive: true });
  await writeFile(CACHE, raw);
}
const data = JSON.parse(raw);
// Hotell (namnskyltar på husen), egen liten fråga med egen cache
const HCACHE = new URL('./.cache/hotels.json', import.meta.url);
let hraw = process.argv.includes('--refresh') ? null : await readFile(HCACHE, 'utf8').catch(() => null);
if (!hraw) { hraw = await fetchOverpass(`[out:json][timeout:60];nwr["tourism"="hotel"](${bb});out center tags;`); await writeFile(HCACHE, hraw); }
const hotels = JSON.parse(hraw).elements.filter((e) => e.tags?.name);
// Marktäcke (åker, villaområden, industri, myr) – egen fråga, cachad separat
const CCACHE = new URL('./.cache/cover.json', import.meta.url);
let craw = process.argv.includes('--refresh') ? null : await readFile(CCACHE, 'utf8').catch(() => null);
if (!craw) {
  craw = await fetchOverpass(`[out:json][timeout:180];(
    nwr["landuse"~"^(farmland|meadow|farmyard|residential|allotments|industrial|commercial|retail|railway|construction|brownfield|quarry|forest)$"](${bb});
    nwr["natural"~"^(wetland|heath|wood|scrub|grassland|bare_rock|sand)$"](${bb});
  );out geom;`);
  await writeFile(CCACHE, craw);
}
const coverEls = JSON.parse(craw).elements;
// Parkmöbler: bänkar, papperskorgar, fontäner, lekredskap, häckar, rabatter
const FCACHE = new URL('./.cache/furniture.json', import.meta.url);
let fraw = process.argv.includes('--refresh') ? null : await readFile(FCACHE, 'utf8').catch(() => null);
if (!fraw) {
  fraw = await fetchOverpass(`[out:json][timeout:120];(
    node["amenity"~"^(bench|waste_basket|fountain|picnic_table|drinking_water)$"](${bb}); way["amenity"="fountain"](${bb});
    node["leisure"="picnic_table"](${bb}); node["playground"](${bb}); way["playground"](${bb});
    way["landuse"="flowerbed"](${bb}); way["barrier"="hedge"](${bb});
  );out geom;`);
  await writeFile(FCACHE, fraw);
}
const furnEls = JSON.parse(fraw).elements;
// Trafiksignaler: signalreglerade korsningar och övergångsställen med signal
const SCACHE = new URL('./.cache/signals.json', import.meta.url);
let sraw = process.argv.includes('--refresh') ? null : await readFile(SCACHE, 'utf8').catch(() => null);
if (!sraw) {
  sraw = await fetchOverpass(`[out:json][timeout:60];(node["highway"="traffic_signals"](${bb}); node["crossing"="traffic_signals"](${bb}); node["crossing:signals"="yes"](${bb}););out;`);
  await writeFile(SCACHE, sraw);
}
const signalEls = JSON.parse(sraw).elements;
// Övergångsställen (noder på vägarna)
const XCACHE = new URL('./.cache/crossings.json', import.meta.url);
let xraw = process.argv.includes('--refresh') ? null : await readFile(XCACHE, 'utf8').catch(() => null);
if (!xraw) {
  xraw = await fetchOverpass(`[out:json][timeout:60];node["highway"="crossing"](${bb});out;`);
  await writeFile(XCACHE, xraw);
}
const crossEls = JSON.parse(xraw).elements;
console.log('Element:', data.elements.length);

const ringsOf = (el) => {
  if (el.type === 'way') return el.geometry ? [open(el.geometry.map(proj))] : [];
  return assembleRings(el.members.filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry.map(proj))).map(open);
};
const holesOf = (el) => el.type === 'relation'
  ? assembleRings(el.members.filter((m) => m.role === 'inner' && m.geometry).map((m) => m.geometry.map(proj))).map(open)
  : [];

const roadWidth = {
  motorway: 14, trunk: 12, primary: 11, secondary: 9, tertiary: 8, residential: 6, unclassified: 6, living_street: 5,
  service: 4, pedestrian: 5, footway: 2.5, cycleway: 2.5, path: 2, steps: 2, track: 3,
  // Av- och påfarter (busslinjerna går ofta här, t.ex. ramperna vid Hagaesplanaden) och bussgator
  motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6.5, tertiary_link: 6, busway: 7, road: 6,
};

const out = { origin: ORIGIN, bounds: LIM, buildings: [], roads: [], water: [], green: [], rail: [], trees: [], paved: [], lamps: [], cars: [], boats: [], piers: [] };
const outlines = [], parts = [], treeNodes = [], treeRows = [], parks = [], noTree = [], avenues = [];

for (const el of data.elements) {
  const t = el.tags || {};
  if (el.type === 'node') { if (t.natural === 'tree') treeNodes.push(el); continue; }
  if (t['building:part'] && t['building:part'] !== 'no') { parts.push(el); continue; }
  if (t.building && t.building !== 'no') { outlines.push(el); continue; }
  if (t.natural === 'tree_row' && el.geometry) { treeRows.push(el.geometry.map(proj)); continue; }
  if (t.highway && el.type === 'way' && el.geometry) {
    if (t.area === 'yes' && t.highway === 'pedestrian') { for (const r of ringsOf(el)) out.paved.push({ r: clipRing(r), k: 'sq' }); continue; }
    const w = roadWidth[t.highway];
    if (!w) continue;
    // Tunnlar (t.ex. gångtunnlarna under spåren vid stationen) ritas inte på marken;
    // mynningarna läggs ut efteråt. Passager genom hus (building_passage) ritas som vanligt.
    if (t.tunnel && t.tunnel !== 'building_passage' && t.tunnel !== 'no') {
      (out._tunnels ||= []).push({ p: el.geometry.map(proj), w: Math.max(3, w) });
      // Biltunnlar (t.ex. Ålidhemstunneln) ritas inte men behövs i trafikens vägnät
      if (w >= 4) {
        const o = t.oneway === '-1' ? -1 : ['yes', 'true', '1'].includes(t.oneway) ? 1 : undefined;
        (out.tunnels ||= []).push({ p: el.geometry.map(proj), w, k: t.highway, o });
      }
      continue;
    }
    // o = enkelriktad (1 med ritriktningen, -1 mot), ra = rondell (alltid enkelriktad)
    const ra = t.junction === 'roundabout' || t.junction === 'circular';
    const o = t.oneway === '-1' ? -1 : ra || ['yes', 'true', '1'].includes(t.oneway) || (t.highway === 'motorway' && t.oneway !== 'no') ? 1 : undefined;
    out.roads.push({ p: el.geometry.map(proj), w, k: t.highway, b: t.bridge === 'yes' ? 1 : undefined, l: parseInt(t.layer) || undefined, o, ra: ra ? 1 : undefined, _id: el.id });
    if (/esplanad|allé/i.test(t.name || '') && t.bridge !== 'yes') avenues.push({ p: el.geometry.map(proj), w, name: t.name });
  } else if (t.railway === 'rail' && el.geometry) {
    out.rail.push({ p: el.geometry.map(proj), b: t.bridge === 'yes' ? 1 : undefined });
  } else if (t.place === 'square' || t.amenity === 'parking') {
    if (t.amenity === 'parking' && t.parking && t.parking !== 'surface') continue;
    for (const r of ringsOf(el)) { const c = clipRing(r); if (c.length >= 3) out.paved.push({ r: c, k: t.place === 'square' ? 'sq' : 'pk' }); }
  } else if (t.natural === 'water' || t.waterway === 'riverbank') {
    for (const r of ringsOf(el)) { const c = clipRing(r); if (c.length >= 3) out.water.push({ r: c, holes: holesOf(el).map(clipRing).filter((h) => h.length >= 3) }); }
  } else {
    const lu = t.landuse || t.natural || t.leisure;
    const kind = ['forest', 'wood', 'scrub'].includes(lu) ? 'wood' : 'grass';
    for (const r of ringsOf(el)) {
      if (['pitch', 'playground', 'golf_course'].includes(t.leisure)) noTree.push(r);
      if (['park', 'garden', 'village_green', 'cemetery', 'recreation_ground'].includes(lu)) parks.push({ r, cem: lu === 'cemetery' });
      const c = clipRing(r);
      if (c.length >= 3) out.green.push({ r: c, k: kind, p: t.leisure === 'pitch' ? 1 : undefined });
    }
  }
}

// Stora ytor delas i 40 m-bitar så att de kan draperas över terrängen
function splitPoly(p) {
  const ring = open(p.r);
  const bx = bboxOf(ring), A = Math.abs(area(ring));
  if (A < 1600 || ring.length < 3) return [p];
  const out = [], S = 40;
  for (let gx = Math.floor(bx.x0 / S); gx <= Math.floor(bx.x1 / S); gx++)
    for (let gz = Math.floor(bx.z0 / S); gz <= Math.floor(bx.z1 / S); gz++) {
      const x0 = gx * S, x1 = x0 + S, z0 = gz * S, z1 = z0 + S;
      let r = ring;
      const clip = (keep, cut) => { const o = []; for (let i = 0; i < r.length; i++) { const c = r[i], q = r[(i + r.length - 1) % r.length]; if (keep(c)) { if (!keep(q)) o.push(cut(q, c)); o.push(c); } else if (keep(q)) o.push(cut(q, c)); } r = o; };
      const at = (a, b, ax, v) => { const t = (v - a[ax]) / (b[ax] - a[ax]); return [r1(a[0] + (b[0] - a[0]) * t), r1(a[1] + (b[1] - a[1]) * t)]; };
      clip((c) => c[0] >= x0, (a, b) => at(a, b, 0, x0)); if (r.length < 3) continue;
      clip((c) => c[0] <= x1, (a, b) => at(a, b, 0, x1)); if (r.length < 3) continue;
      clip((c) => c[1] >= z0, (a, b) => at(a, b, 1, z0)); if (r.length < 3) continue;
      clip((c) => c[1] <= z1, (a, b) => at(a, b, 1, z1)); if (r.length < 3) continue;
      if (Math.abs(area(r)) > 0.5) out.push({ ...p, r });
    }
  return out;
}

// Landmärken
const lmByKey = new Map();
for (const l of LANDMARKS) lmByKey.set(l.match, l);
const lmFor = (el) => lmByKey.get(el.type[0] + el.id) || (el.tags.name && lmByKey.get(el.tags.name)) || null;
const usedLm = new Set();

// Byggnadsdelar (Simple 3D Buildings): konturen göms om delar täcker den
const partRecs = parts.flatMap((el) => ringsOf(el).filter((r) => r.length >= 3).map((r) => ({ el, r, c: centroid(r), A: Math.abs(area(r)) })));
const partGrid = new Map();
const gk = (x, z) => `${Math.floor(x / 50)},${Math.floor(z / 50)}`;
for (const p of partRecs) { const k = gk(p.c[0], p.c[1]); if (!partGrid.has(k)) partGrid.set(k, []); partGrid.get(k).push(p); }

let idx = 0, hidden = 0, dupes = 0, skippedParts = 0;
const outlineOf = new Map();
const builtGrid = new Map();
function isDuplicate(r) {
  const [cx, cz] = centroid(r), A = Math.abs(area(r));
  for (const o of builtGrid.get(gk(cx, cz)) || []) {
    if (Math.abs(o.A - A) < A * 0.15 && Math.hypot(o.c[0] - cx, o.c[1] - cz) < 2) return true;
  }
  return false;
}
function remember(r) {
  const c = centroid(r), k = gk(c[0], c[1]);
  if (!builtGrid.has(k)) builtGrid.set(k, []);
  builtGrid.get(k).push({ c, A: Math.abs(area(r)) });
}
for (const el of outlines) {
  const holes = holesOf(el);
  for (const r of ringsOf(el)) {
    if (r.length < 3) continue;
    const bx = bboxOf(r), A = Math.abs(area(r));
    let covered = 0;
    const inside = [];
    for (let gx = Math.floor(bx.x0 / 50); gx <= Math.floor(bx.x1 / 50); gx++)
      for (let gz = Math.floor(bx.z0 / 50); gz <= Math.floor(bx.z1 / 50); gz++)
        for (const p of partGrid.get(`${gx},${gz}`) || []) if (pip(p.c[0], p.c[1], r)) { covered += p.A; inside.push(p); }
    const lm = lmFor(el);
    if (lm) usedLm.add(lm.match);
    const rec = { el, lm, b: null };
    for (const p of inside) outlineOf.set(p, rec);
    if (covered > A * 0.4) { hidden++; continue; }
    if (isDuplicate(r)) { dupes++; continue; }
    const b = makeBuilding(el, r, holes.filter((h) => h.length >= 3), idx++, lm);
    if (b) {
      rec.b = b;
      remember(r);
      out.buildings.push(b);
      if (lm?.tower) out.buildings.push(towerFor(b, lm.tower));
    }
  }
}
for (const p of partRecs) {
  const parent = outlineOf.get(p);
  // Delar ärver färger/material från huvudbyggnaden om de saknar egna
  const tags = { ...(parent?.el.tags || {}), ...p.el.tags };
  delete tags.height; delete tags['roof:shape']; delete tags.min_height;
  for (const k of ['height', 'roof:shape', 'min_height', 'roof:height']) if (p.el.tags[k]) tags[k] = p.el.tags[k];
  if (!p.el.tags['building:levels']) delete tags['building:levels'];
  if (p.el.tags['building:levels']) tags['building:levels'] = p.el.tags['building:levels'];
  const own = lmFor(p.el);
  if (own) usedLm.add(own.match);
  const lm = own || (parent?.lm ? { ...parent.lm, h: undefined, e: undefined, s: p.el.tags['roof:shape'] ? undefined : parent.lm.s, tower: undefined, rh: undefined, sign: undefined, flags: undefined } : null);
  const b = makeBuilding({ ...p.el, tags }, p.r, [], idx++, lm);
  // Konturen finns kvar och delen sticker inte upp ovanför den → dela samma väggar = flimmer
  if (b && parent?.b && b.t <= parent.b.t + 0.3) { skippedParts++; continue; }
  if (b && isDuplicate(p.r)) { skippedParts++; continue; }
  if (b) { remember(p.r); out.buildings.push(b); }
}
console.log(`  dubbletter borttagna ${dupes}, överlappande delar borttagna ${skippedParts}`);
console.log(`Byggnader ${out.buildings.length} (dolda konturer ${hidden}, delar ${partRecs.length}), landmärken ${usedLm.size}/${LANDMARKS.length}`);
const missing = LANDMARKS.filter((l) => !usedLm.has(l.match)).map((l) => l.match);
if (missing.length) console.log('  ej hittade:', missing.join(', '));

// ---------- Områdesstilar (Gammlia, Volvo, NUS, Universitetet) ----------
{
  const polys = AREAS.map((a) => {
    const el = data.elements.find((e) => e.type[0] + e.id === a.area);
    return { a, rings: el ? ringsOf(el) : [] };
  });
  const count = {};
  for (const b of out.buildings) {
    const c = centroid(b.r), A = Math.abs(area(b.r));
    const hit = polys.find((p) => p.rings.some((r) => pip(c[0], c[1], r)));
    if (!hit) continue;
    const a = hit.a;
    b.ar = a.name;
    if (b.n || (a.maxA && A > a.maxA)) continue;
    const seed = Math.round(c[0] * 7 + c[1] * 13);
    if (!b._own) { b.wc = pick(a.wcs, seed); if (a.rcs) b.rc = pick(a.rcs, seed + 5); }
    if (a.s && !b._rs && !(b.b > 0)) {
      const big = a.big && A > a.big.minA ? a.big : null;
      const e = big?.e ?? a.e;
      if (e != null) { const rh = a.s === 'flat' ? 0 : Math.min(6, Math.sqrt(A) * 0.25 * Math.tan(((a.pitch || 30) * Math.PI) / 180)); b.e = e; b.t = r1(e + rh); }
      b.s = a.s === 'flat' ? undefined : a.s;
    }
    if (a.wt != null && !(b.wt === 2)) b.wt = a.wt === 1 ? undefined : a.wt;
    if (a.det) { b.dt = 1; if (a.trim) b.tc = a.trim; }
    count[a.name] = (count[a.name] || 0) + 1;
  }
  // Lantmäteriet: takfärger ur ortofoto, höjder och takform ur laserdata (om inloggning/cache finns)
  const lmCache = new URL('./.cache/lm/', import.meta.url);
  await lmTry('Ortofoto', () => roofsFromOrtho({ ORIGIN, LIM, buildings: out.buildings, cacheDir: lmCache }));
  await lmTry('Laserdata', () => heightsFromLaser({ ORIGIN, LIM, buildings: out.buildings, cacheDir: lmCache }));
  await lmTry('Takytor', () => roofsFromLaser({ ORIGIN, LIM, buildings: out.buildings, cacheDir: lmCache }));
  // Rätta husens läge och bredd mot laserpunkterna, och räkna om taken på de rättade husen
  if (await lmTry('Lägen', () => alignBuildings({ ORIGIN, LIM, buildings: out.buildings, cacheDir: lmCache }))) await lmTry('Takytor', () => roofsFromLaser({ ORIGIN, LIM, buildings: out.buildings, cacheDir: lmCache }));
  // Umeå kommuns 3D-modell (centrum): riktiga huskroppar, torn och takvinklar där den stämmer med laserdatan
  await lmTry('Kommunens 3D-modell', () => roofsFromKommun({ ORIGIN, LIM, buildings: out.buildings, cacheDir: lmCache }));
  for (const b of out.buildings) { delete b._own; delete b._rs; }
  // Största hallen på Volvo får skylt, högsta huset på NUS helikopterplatta och skylt
  const inArea = (n) => out.buildings.filter((b) => b.ar === n);
  const volvo = inArea('Volvo').sort((p, q) => Math.abs(area(q.r)) - Math.abs(area(p.r)))[0];
  if (volvo) volvo.sg = { t: 'VOLVO', d: 'north', bg: '#1f3f75', fg: '#ffffff' };
  const nus = inArea('NUS').sort((p, q) => q.t - p.t)[0];
  if (nus) { nus.hp = 1; nus.s = undefined; nus.sg = { t: 'NUS', d: 'west', bg: '#1d5c8c', fg: '#ffffff' }; }
  for (const b of out.buildings) delete b.ar;
  console.log('Områdesstilar', JSON.stringify(count));
}

// ---------- Träd ----------
// Typ: 0 gran, 1 björk, 2 lövträd (lönn/lind), 3 poppel, 4 tall, 5 litet träd (rönn/apel/körsbär), 6 flerstammig björk
const occupied = new Map(); // rutnät för avståndskontroll
const okey = (x, z) => `${Math.floor(x / 6)},${Math.floor(z / 6)}`;
function near(x, z, d) {
  const gx = Math.floor(x / 6), gz = Math.floor(z / 6);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
    for (const p of occupied.get(`${gx + i},${gz + j}`) || []) if (Math.hypot(p[0] - x, p[1] - z) < d) return true;
  return false;
}
function addTree(x, z, type, scale) {
  if (x < LIM.x0 || x > LIM.x1 || z < LIM.z0 || z > LIM.z1) return;
  const k = okey(x, z);
  if (!occupied.has(k)) occupied.set(k, []);
  occupied.get(k).push([x, z]);
  out.trees.push(Math.round(x), Math.round(z), type, Math.round(scale * 100));
}
// Hinder: byggnader, vägar, planer, vatten
const blockGrid = new Map();
const bk = (x, z) => `${Math.floor(x / 25)},${Math.floor(z / 25)}`;
const addBlock = (item, bx) => {
  for (let gx = Math.floor(bx.x0 / 25); gx <= Math.floor(bx.x1 / 25); gx++)
    for (let gz = Math.floor(bx.z0 / 25); gz <= Math.floor(bx.z1 / 25); gz++) {
      const k = `${gx},${gz}`; if (!blockGrid.has(k)) blockGrid.set(k, []); blockGrid.get(k).push(item);
    }
};
for (const b of out.buildings) addBlock({ poly: b.r, pad: 2 }, bboxOf(b.r));
for (const r of noTree) addBlock({ poly: r, pad: 1 }, bboxOf(r));
for (const w of out.water) addBlock({ poly: w.r, pad: 1 }, bboxOf(w.r));
for (const rd of out.roads) for (let i = 1; i < rd.p.length; i++) {
  const a = rd.p[i - 1], b = rd.p[i];
  addBlock({ seg: [a, b], pad: rd.w / 2 + 1.5 }, { x0: Math.min(a[0], b[0]) - 8, x1: Math.max(a[0], b[0]) + 8, z0: Math.min(a[1], b[1]) - 8, z1: Math.max(a[1], b[1]) + 8 });
}
function blocked(x, z) {
  for (const it of blockGrid.get(bk(x, z)) || []) {
    if (it.poly) { if (pip(x, z, it.poly)) return true; }
    else {
      const [a, b] = it.seg, dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
      if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < it.pad) return true;
    }
  }
  return false;
}

// 1. Karterade enskilda träd
for (const n of treeNodes) {
  const t = n.tags, g = (t.genus || t.species || t.taxon || '').toLowerCase();
  let type = 2;
  if (/betula/.test(g)) type = 1;
  else if (/populus/.test(g)) type = 3;
  else if (/pinus/.test(g)) type = 4;
  else if (/sorbus|malus|prunus|crataegus|syringa/.test(g)) type = 5;
  else if (/picea|abies|juniperus|larix|thuja/.test(g)) type = 0;
  else if (t.leaf_type === 'needleleaved') type = hash(n.id) < 0.5 ? 0 : 4;
  else if (!g && t.leaf_type !== 'broadleaved') type = hash(n.id) < 0.55 ? 1 : 2;
  else if (!g) type = hash(n.id) < 0.5 ? 1 : hash(n.id + 7) < 0.7 ? 2 : 5;
  const h = parseFloat(t.height || t.est_height);
  const [x, z] = proj(n);
  addTree(x, z, type, h > 2 && h < 40 ? Math.min(1.6, Math.max(0.5, h / (type === 5 ? 6 : type === 1 ? 11 : 10))) : 0.8 + hash(n.id + 1) * 0.5);
}
const mapped = out.trees.length / 4;
// 2. Trädrader (alléer) – björk var 8:e meter
for (const row of treeRows) for (let i = 1; i < row.length; i++) {
  const a = row[i - 1], b = row[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (let s = 0; s < L; s += 8) {
    const x = a[0] + ((b[0] - a[0]) * s) / L, z = a[1] + ((b[1] - a[1]) * s) / L;
    if (!near(x, z, 4)) addTree(x, z, 1, 0.85 + hash(Math.round(x * 7 + z)) * 0.3);
  }
}
// 2b. Esplanaderna (Umeås björkplanterade brandgator efter branden 1888) och andra alléer.
// Har gatan två körbanor med samma namn planteras mittremsan, annars båda trottoarkanterna.
function nearestOn(p, x, z) {
  let best = null;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    const qx = a[0] + dx * t, qz = a[1] + dz * t, d = Math.hypot(qx - x, qz - z);
    if (!best || d < best.d) best = { x: qx, z: qz, d };
  }
  return best;
}
const avStart = out.trees.length / 4;
let medians = 0;
avenues.forEach((av, ai) => {
  const mates = avenues.map((o, oi) => [o, oi]).filter(([o, oi]) => oi !== ai && o.name === av.name);
  for (let i = 1; i < av.p.length; i++) {
    const a = av.p[i - 1], b = av.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    for (let s = 4; s < L; s += 9) {
      const x = a[0] + ux * s, z = a[1] + uz * s;
      let q = null;
      for (const [o, oi] of mates) { const c = nearestOn(o.p, x, z); if (c && (!q || c.d < q.d)) q = { ...c, w: o.w, oi }; }
      const spots = [];
      if (q && q.d > 9 && q.d < 55 && Math.abs((-(q.x - x) * uz + (q.z - z) * ux) / q.d) > 0.85) {
        if (q.oi < ai) continue; // mittremsan planteras en gång
        const m0 = av.w / 2 + 2, m1 = q.d - q.w / 2 - 2;
        if (m1 < m0) continue;
        const rowsF = m1 - m0 > 10 ? [m0 + 1.5, m1 - 1.5] : [(m0 + m1) / 2];
        for (const f of rowsF) spots.push([x + ((q.x - x) * f) / q.d, z + ((q.z - z) * f) / q.d]);
        medians++;
      } else {
        const off = av.w / 2 + 3;
        spots.push([x - uz * off, z + ux * off], [x + uz * off, z - ux * off]);
      }
      for (const [tx, tz] of spots)
        if (!near(tx, tz, 5) && !blocked(tx, tz)) addTree(tx, tz, 1, 0.95 + hash(Math.round(tx * 13 + tz * 7)) * 0.3);
    }
  }
});
const rows = out.trees.length / 4 - mapped;
console.log(`Esplanader/alléer: ${avenues.length} vägstycken, ${out.trees.length / 4 - avStart} träd (${medians} punkter med mittremsa)`);
// 3. Parker, trädgårdar och kyrkogårdar: rader längs gångvägarna (i ~60 m långa sträckor,
// inte överallt) och grupper av träd i övrigt, så att öppna gräsmattor blir kvar.
let seedN = 1;
const parkPaths = out.roads.filter((r) => ['footway', 'path', 'cycleway', 'pedestrian'].includes(r.k));
let pathTrees = 0;
for (const p of parks) {
  const r = p.r, bx = bboxOf(r), A = Math.abs(area(r));
  if (A < 600) continue;
  for (const rd of parkPaths) {
    if (!rd.p.some(([x, z]) => x > bx.x0 - 20 && x < bx.x1 + 20 && z > bx.z0 - 20 && z < bx.z1 + 20)) continue;
    let run = 0;
    for (let i = 1; i < rd.p.length; i++) {
      const a = rd.p[i - 1], b = rd.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.5) continue;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, off = rd.w / 2 + 3.2;
      for (let s = 3; s < L; s += 10, run += 10) {
        const seg = Math.floor(run / 60), key = Math.round(rd.p[0][0] * 3 + rd.p[0][1] * 5) + seg * 977;
        if (hash(key) > (p.cem ? 0.75 : 0.55)) continue;
        const x = a[0] + ux * s, z = a[1] + uz * s;
        const sp = hash(key + 1) < 0.55 ? 1 : 2; // björk- eller lönnallé
        for (const sg of [-1, 1]) {
          const tx = x - uz * off * sg, tz = z + ux * off * sg;
          if (!pip(tx, tz, r) || near(tx, tz, 5) || blocked(tx, tz)) continue;
          addTree(tx, tz, sp, 0.9 + hash(seedN++) * 0.3); pathTrees++;
        }
      }
    }
  }
  // Trädgrupper
  const groups = Math.min(400, Math.floor(A / (p.cem ? 900 : 1400)));
  for (let gI = 0, tries = 0; gI < groups && tries < groups * 8; tries++) {
    const cx = bx.x0 + hash(seedN++) * (bx.x1 - bx.x0), cz = bx.z0 + hash(seedN++) * (bx.z1 - bx.z0);
    if (!pip(cx, cz, r) || blocked(cx, cz)) continue;
    gI++;
    const q = hash(seedN++), type = q < 0.55 ? 1 : q < 0.65 ? 6 : q < 0.82 ? 2 : q < 0.9 ? 5 : q < 0.96 ? 0 : 3;
    const k = 2 + Math.floor(hash(seedN++) * 5);
    for (let j = 0, placed = 0; placed < k && j < k * 3; j++) {
      const an = hash(seedN++) * 6.283, d = j ? 4 + hash(seedN++) * 11 : 0, x = cx + Math.cos(an) * d, z = cz + Math.sin(an) * d;
      if (!pip(x, z, r) || near(x, z, 5) || blocked(x, z)) continue;
      addTree(x, z, hash(seedN++) < 0.8 ? type : 2, 0.8 + hash(seedN++) * 0.55); placed++;
    }
  }
}
const parkTrees = out.trees.length / 4 - mapped - rows;
console.log(`Parkträd ${parkTrees}, varav längs gångvägar ${pathTrees}`);
// 3b. Bostadsområden – "Björkarnas stad": björkar (ofta flerstammiga) i trädgårdar och på
// gårdar, plus några fruktträd, lönnar och granar. Hus, vägar och planer hålls fria.
{
  let n0 = out.trees.length / 4;
  for (const el of coverEls) {
    if ((el.tags || {}).landuse !== 'residential') continue;
    for (const r0 of ringsOf(el)) {
      const r = open(r0), bx = bboxOf(r), A = Math.abs(area(r));
      if (A < 800) continue;
      const n = Math.min(700, Math.floor(A / 1000));
      for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) {
        const x = bx.x0 + hash(seedN++) * (bx.x1 - bx.x0), z = bx.z0 + hash(seedN++) * (bx.z1 - bx.z0);
        if (!pip(x, z, r) || near(x, z, 6) || blocked(x, z)) continue;
        const q = hash(seedN++);
        addTree(x, z, q < 0.45 ? 1 : q < 0.72 ? 6 : q < 0.84 ? 5 : q < 0.94 ? 2 : 0, 0.7 + hash(seedN++) * 0.5);
        i++;
      }
    }
  }
  console.log(`Trädgårdsträd i bostadsområden: ${out.trees.length / 4 - n0}`);
}
// 4. Skog
for (const g of out.green) {
  if (g.k !== 'wood') continue;
  const r = g.r, bx = bboxOf(r), A = Math.abs(area(r));
  const n = Math.min(2500, Math.floor(A / 320));
  for (let i = 0, tries = 0; i < n && tries < n * 3; tries++) {
    const x = bx.x0 + hash(seedN++) * (bx.x1 - bx.x0), z = bx.z0 + hash(seedN++) * (bx.z1 - bx.z0);
    if (!pip(x, z, r) || near(x, z, 4.5) || blocked(x, z)) continue;
    const q = hash(seedN++);
    addTree(x, z, q < 0.3 ? 0 : q < 0.55 ? 4 : q < 0.92 ? 1 : 2, 0.75 + hash(seedN++) * 0.6);
    i++;
  }
}
console.log(`Träd ${out.trees.length / 4}: karterade ${mapped}, alléer ${rows}, parker ${parkTrees}, skog ${out.trees.length / 4 - mapped - rows - parkTrees}`);

// ---------- Terräng ----------
const dtm = await lmTry('Markhöjdmodell', () => loadDTM({ ORIGIN, LIM, cacheDir: new URL('./.cache/lm/', import.meta.url) }), null);
out.terrain = await buildTerrain({ ORIGIN, LIM, pip, dtm, cacheDir: new URL('./.cache/dem/', import.meta.url),
  buildings: out.buildings.map((b) => b.r), woods: out.green.filter((g) => g.k === 'wood').map((g) => open(g.r)),
  water: out.water.map((w) => ({ r: open(w.r), holes: (w.holes || []).map(open), A: Math.abs(area(open(w.r))) })) });
const groundAt = sampler(out.terrain);
out.ortho = await buildOrtho({ ORIGIN, terrain: out.terrain, cacheDir: new URL('./.cache/s2/', import.meta.url), outFile: new URL('../data/ground.jpg', import.meta.url) });
// Små vattenytor (bassänger, dammar) ligger på markens nivå, inte älvens
for (const w of out.water) {
  const A = Math.abs(area(open(w.r)));
  if (A > 50000) continue;
  const r = open(w.r); let lo = Infinity;
  for (const p of r) lo = Math.min(lo, groundAt(p[0], p[1]));
  if (lo > 1) w.y = Math.round((lo - 0.3) * 10) / 10;
}
// Husen ställs på marken: medelhöjden i fotavtrycket (golvnivå, b.g) och lägsta
// punkten (b.gm, dit sockeln går ned i sluttningar). Höjderna lagras relativt marken;
// klienten lägger på b.g så att gammal kod + ny data aldrig ger svävande hus.
for (const b of out.buildings) {
  const pts = b.r.slice();
  const bx = bboxOf(b.r);
  for (let x = bx.x0 + 4; x < bx.x1; x += 8) for (let z = bx.z0 + 4; z < bx.z1; z += 8) if (pip(x, z, b.r)) pts.push([x, z]);
  let lo = Infinity, sum = 0;
  for (const p of pts) { const h = Math.max(0, groundAt(p[0], p[1])); lo = Math.min(lo, h); sum += h; }
  const avg = sum / pts.length;
  b._hi = Math.max(...pts.map((p) => Math.max(0, groundAt(p[0], p[1])))) - avg;
  if (avg > 0.05) b.g = r1(avg);
  if (avg - lo > 0.15) b.gm = r1(lo);
  if (b._hi > 0.3) b.gx = r1(Math.min(6, b._hi)); // marken når så här högt över medelnivån
}
{ const hi = out.buildings.map((b) => b._hi); hi.sort((a, b) => a - b);
  console.log(`  mark över golvets medelnivå i fotavtryck efter: median ${hi[hi.length >> 1].toFixed(2)} m, 99 % ${hi[Math.floor(hi.length * 0.99)].toFixed(2)} m, max ${hi[hi.length - 1].toFixed(2)} m`);
  for (const b of out.buildings) delete b._hi; }
// ---------- Tunnelmynningar ----------
{
  out.portals = [];
  const tun = out._tunnels || [];
  const ends = new Map();
  const key = (p) => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
  for (const r of out.roads) for (const p of r.p) ends.set(key(p), true);
  for (const t of tun) {
    for (const [i, j] of [[0, 1], [t.p.length - 1, t.p.length - 2]]) {
      const p = t.p[i], q = t.p[j];
      if (!ends.has(key(p))) continue;                 // inre ände (tunnel möter tunnel)
      const ang = Math.atan2(q[0] - p[0], q[1] - p[1]); // riktning in i tunneln
      if (out.portals.some((o) => Math.hypot(o[0] - p[0], o[1] - p[1]) < 8)) continue; // flera tunnlar möts: en mynning
      out.portals.push([r1(p[0]), r1(p[1]), Math.round(ang * 100), Math.round(t.w * 10)]);
    }
  }
  delete out._tunnels;
  console.log(`Tunnlar: ${tun.length}, mynningar: ${out.portals.length}`);
}
// ---------- Entrésida för ornamenterade hus: fasaden mot närmaste större gata ----------
{
  const big = new Set(['primary', 'secondary', 'tertiary', 'residential', 'pedestrian', 'unclassified', 'living_street', 'trunk', 'service']);
  // bara den största delen av varje namngiven byggnad får en entré
  const area = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const biggest = new Map();
  for (const b of out.buildings) if (b.or) { const k = b.n || b; if (!biggest.has(k) || area(b.r) > area(biggest.get(k).r)) biggest.set(k, b); }
  for (const b of biggest.values()) {
    const [cx, cz] = centroid(b.r);
    let best = Infinity, dx = 0, dz = 1;
    for (const r of out.roads) { if (!big.has(r.k)) continue; for (const q of r.p) { const d = Math.hypot(q[0] - cx, q[1] - cz); if (d < best) { best = d; dx = q[0] - cx; dz = q[1] - cz; } } }
    b.fd = Math.round(Math.atan2(dx, dz) * 100) / 100;
  }
}
// ---------- Parkmöbler ----------
// furn: [typ, x, z, vinkel*100]; 1 bänk, 2 papperskorg, 3 picknickbord, 4 fontän, 5 dricksvatten,
// 6 gunga, 7 rutschkana, 8 klätterställning, 9 sandlåda, 10 gungdjur
{
  const PG = { swing: 6, basketswing: 6, slide: 7, sandpit: 9, springy: 10, seesaw: 10, rocker: 10 };
  const paths = out.roads.filter((r) => ['footway', 'path', 'cycleway', 'pedestrian', 'track', 'service', 'residential', 'living_street'].includes(r.k));
  const grid = new Map(), G = 40, key = (x, z) => Math.floor(x / G) + ',' + Math.floor(z / G);
  for (const r of paths) for (let i = 1; i < r.p.length; i++) {
    const a = r.p[i - 1], b = r.p[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / G) + 1;
    for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n, kk = key(x, z); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push([a, b]); }
  }
  // Riktning mot närmaste gångväg (bänken vänds så att man sitter med ansiktet mot vägen)
  const face = (x, z) => {
    let best = 12, ang = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const [a, b] of grid.get((Math.floor(x / G) + dx) + ',' + (Math.floor(z / G) + dz)) || []) {
      const vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / L2));
      const px = a[0] + vx * t - x, pz = a[1] + vz * t - z, d = Math.hypot(px, pz);
      if (d < best && d > 0.01) { best = d; ang = Math.atan2(px, pz); }
    }
    return ang;
  };
  const inB = (x, z) => x > LIM.x0 && x < LIM.x1 && z > LIM.z0 && z < LIM.z1;
  out.furn = []; out.hedges = []; out.beds = [];
  for (const e of furnEls) {
    const t = e.tags || {};
    if (e.type === 'node') {
      const [x, z] = proj(e); if (!inB(x, z)) continue;
      const ty = t.amenity === 'bench' ? 1 : t.amenity === 'waste_basket' ? 2 : t.amenity === 'picnic_table' || t.leisure === 'picnic_table' ? 3
        : t.amenity === 'fountain' ? 4 : t.amenity === 'drinking_water' ? 5 : t.playground ? (PG[t.playground] || 8) : 0;
      if (ty) out.furn.push([ty, r1(x), r1(z), Math.round((ty === 1 || ty === 3 ? face(x, z) : (e.id % 628) / 100) * 100)]);
    } else if (e.geometry) {
      const p = e.geometry.map(proj);
      if (t.barrier === 'hedge') out.hedges.push(p.flatMap((q) => [r1(q[0]), r1(q[1])]));
      else if (t.landuse === 'flowerbed' || t.amenity === 'fountain') out.beds.push({ r: open(p).map((q) => [r1(q[0]), r1(q[1])]), k: t.amenity === 'fountain' ? 'f' : 'b' });
      else if (t.playground) { const [x, z] = centroid(open(p)); out.furn.push([PG[t.playground] || 8, r1(x), r1(z), (e.id % 628)]); }
    }
  }
  // Extra bänkar och papperskorgar längs gångvägar i parker där OSM saknar dem
  const have = out.furn.filter((f) => f[0] === 1).map((f) => [f[1], f[2]]);
  let gen = 0;
  for (const pk of parks) {
    if (pk.cem) continue;
    const bx = bboxOf(pk.r);
    for (const r of paths) {
      if (!['footway', 'path', 'cycleway', 'pedestrian'].includes(r.k)) continue;
      let acc = 17;
      for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], b = r.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.1) continue;
        const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
        for (let d = 0; d < L; d += 1) {
          if (++acc < 45) continue;
          const side = (gen % 2 ? 1 : -1) * (r.w / 2 + 1.3);
          const x = a[0] + ux * d - uz * side, z = a[1] + uz * d + ux * side;
          if (x < bx.x0 || x > bx.x1 || z < bx.z0 || z > bx.z1 || !pip(x, z, pk.r)) continue;
          acc = 0;
          if (have.some((h) => Math.hypot(h[0] - x, h[1] - z) < 25)) continue;
          have.push([x, z]); gen++;
          out.furn.push([1, r1(x), r1(z), Math.round(Math.atan2(uz * side, -ux * side) * 100)]);
          if (gen % 3 === 0) out.furn.push([2, r1(x + ux * 1.4), r1(z + uz * 1.4), 0]);
        }
      }
    }
  }
  out.furn = out.furn.flat(); // platt: [typ, x, z, vinkel*100, …]
  console.log(`Parkmöbler: ${out.furn.length / 4} (varav ${gen} genererade bänkar), häckar ${out.hedges.length}, rabatter/fontäner ${out.beds.length}`);
}
// ---------- Hotellskyltar ----------
{
  let n = 0;
  const big = new Set(['primary', 'secondary', 'tertiary', 'residential', 'pedestrian', 'unclassified', 'living_street', 'trunk']);
  for (const h of hotels) {
    const p = h.type === 'node' ? proj(h) : h.center ? proj(h.center) : null;
    if (!p) continue;
    const b = out.buildings.find((q) => { const bx = bboxOf(q.r); return p[0] >= bx.x0 && p[0] <= bx.x1 && p[1] >= bx.z0 && p[1] <= bx.z1 && pip(p[0], p[1], q.r); });
    if (!b || b.sg) continue;
    const [cx, cz] = centroid(b.r);
    let best = Infinity, dx = 0, dz = 1;
    for (const r of out.roads) {
      if (!big.has(r.k)) continue;
      for (const q of r.p) { const d = Math.hypot(q[0] - cx, q[1] - cz); if (d < best) { best = d; dx = q[0] - cx; dz = q[1] - cz; } }
    }
    const d = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : dz > 0 ? 'south' : 'north';
    b.sg = { t: h.tags.name.toUpperCase(), d, bg: '#26292e', fg: '#f3dfa6' };
    b.n = b.n || h.tags.name;
    if (!b.fm && !b._own) b.fm = 2;
    n++;
  }
  console.log(`Hotell med skylt: ${n} av ${hotels.length}`);
}
// ---------- Stadsmark i centrum ----------
// Trottoarer (≤ 6 m från fasaderna) och Rådhustorget (finns bara som gångvägar i OSM:
// den öppna ytan inom 75 m från torgets mitt). Rutnät 2 m, sparas som rader [x0, z, x1, typ].
{
  const C = 2, RAD = 950, n = Math.ceil((RAD * 2) / C), occ = new Uint8Array(n * n); // 1 hus, 2 grönt/vatten
  const cell = (x, z) => [Math.floor((x + RAD) / C), Math.floor((z + RAD) / C)];
  const fill = (ring, v) => {
    const bx = bboxOf(ring);
    const [i0, j0] = cell(bx.x0, bx.z0), [i1, j1] = cell(bx.x1, bx.z1);
    for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
      const x = -RAD + (i + 0.5) * C, z = -RAD + (j + 0.5) * C;
      if (!occ[j * n + i] && pip(x, z, ring)) occ[j * n + i] = v;
    }
  };
  for (const b of out.buildings) if (Math.hypot(b.r[0][0], b.r[0][1]) < RAD + 100) fill(b.r, 1);
  for (const g of out.green) if (g.r.some((p) => Math.abs(p[0]) < RAD && Math.abs(p[1]) < RAD)) fill(open(g.r), 2);
  for (const w of out.water) if (w.r.some((p) => Math.abs(p[0]) < RAD && Math.abs(p[1]) < RAD)) fill(open(w.r), 2);
  for (const p of out.paved) if (p.r.some((q) => Math.abs(q[0]) < RAD && Math.abs(q[1]) < RAD)) fill(open(p.r), 2);
  // Körbanor: ingen stenläggning ovanpå vägen (skiktet ritas efter vägarna)
  for (const r of out.roads) {
    if (r.b || r.w < 4 || ['pedestrian', 'footway', 'path', 'cycleway', 'steps', 'track'].includes(r.k)) continue;
    const h = r.w / 2;
    for (let s = 1; s < r.p.length; s++) {
      const a = r.p[s - 1], b = r.p[s];
      if (Math.abs(a[0]) > RAD + 20 && Math.abs(b[0]) > RAD + 20) continue;
      const [i0, j0] = cell(Math.min(a[0], b[0]) - h, Math.min(a[1], b[1]) - h), [i1, j1] = cell(Math.max(a[0], b[0]) + h, Math.max(a[1], b[1]) + h);
      const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
      for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
        const x = -RAD + (i + 0.5) * C, z = -RAD + (j + 0.5) * C, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
        if (!occ[j * n + i] && Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < h - 0.3) occ[j * n + i] = 3;
      }
    }
  }
  // avstånd (i celler) till närmaste hus i stadskärnan, upp till 15 (30 m)
  const dist = new Uint8Array(n * n).fill(99);
  // bara hus i stadskärnan får trottoar runt sig
  const core = new Uint8Array(n * n);
  for (const b of out.buildings) if (b.c && Math.hypot(b.r[0][0], b.r[0][1]) < RAD) { const bx = bboxOf(b.r); const [i0, j0] = cell(bx.x0, bx.z0), [i1, j1] = cell(bx.x1, bx.z1); for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) if (occ[j * n + i] === 1) core[j * n + i] = 1; }
  for (let k = 0; k < n * n; k++) if (core[k]) dist[k] = 0;
  for (let pass = 1; pass <= 15; pass++) for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = j * n + i; if (dist[k] < 99) continue;
    if (dist[k - 1] === pass - 1 || dist[k + 1] === pass - 1 || dist[k - n] === pass - 1 || dist[k + n] === pass - 1) dist[k] = pass;
  }
  const kind = new Uint8Array(n * n); // 1 trottoar, 2 torg, 3 hårdgjord gård/öppen stadsmark
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i; if (occ[k]) continue;
    const x = -RAD + (i + 0.5) * C, z = -RAD + (j + 0.5) * C;
    if (Math.hypot(x, z) < 75) kind[k] = 2;
    else if (dist[k] <= 3 && Math.hypot(x, z) < RAD - 20) kind[k] = 1;
    else if (dist[k] <= 15 && Math.hypot(x, z) < RAD - 20) kind[k] = 3;
  }
  out.urban = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; ) {
    const t = kind[j * n + i]; if (!t) { i++; continue; }
    let e = i; while (e < n && kind[j * n + e] === t) e++;
    out.urban.push(-RAD + i * C, -RAD + j * C, -RAD + e * C, t); i = e;
  }
  console.log(`Stadsmark i centrum: ${out.urban.length / 4} rader (trottoarer och Rådhustorget)`);
}
// ---------- Marktäcke för terrängens texturer ----------
// 1 skog, 2 åker/äng, 3 bostäder/trädgård, 4 industri/hårdgjort, 5 myr/hed
{
  const CL = { forest: 1, wood: 1, scrub: 1, farmland: 2, meadow: 2, grassland: 2, farmyard: 3, residential: 3, allotments: 3,
    industrial: 4, commercial: 4, retail: 4, railway: 4, construction: 4, brownfield: 4, quarry: 4, bare_rock: 4, sand: 4, wetland: 5, heath: 5 };
  const simp = (r) => { const o = []; for (const p of r) { const q = o[o.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 4) o.push(p); } return o; };
  out.cover = [];
  for (const el of coverEls) {
    const t = el.tags || {}, c = CL[t.landuse] || CL[t.natural];
    if (!c || (el.type === 'way' && !el.geometry) || (el.type === 'relation' && !el.members)) continue;
    for (const r of ringsOf(el)) {
      const k = simp(clipRing(r));
      if (k.length >= 3 && Math.abs(k.reduce((s, p, i) => { const q = k[(i + 1) % k.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) > 400)
        out.cover.push([c, ...k.flatMap((p) => [Math.round(p[0]), Math.round(p[1])])]);
    }
  }
  out.cover.sort((a, b) => a[0] - b[0]);
  console.log(`Marktäcke: ${out.cover.length} ytor`);
}
const pieces = (arr) => arr.flatMap(splitPoly);
const nG = out.green.length, nP = out.paved.length;
out.green = pieces(out.green);
out.paved = pieces(out.paved);
console.log(`Ytor uppdelade för terräng: grönt ${nG} → ${out.green.length}, torg/parkering ${nP} → ${out.paved.length}`);

// ---------- Väderkvarnar och Volvos lastbilshytter ----------
out.mills = data.elements.filter((e) => e.type === 'node' && e.tags?.man_made === 'windmill').flatMap((e) => proj(e));
{
  // Färdiga hytter i rader på fria ytor intill Volvos största hall
  const el = data.elements.find((e) => e.type === 'way' && e.id === 24288602);
  out.cabs = [];
  if (el) {
    const r = ringsOf(el)[0];
    const halls = out.buildings.filter((b) => { const c = centroid(b.r); return pip(c[0], c[1], r); }).sort((p, q) => Math.abs(area(q.r)) - Math.abs(area(p.r)));
    if (halls.length) {
      const [hx, hz] = centroid(halls[0].r), box = obb(halls[0].r), ang = Math.atan2(box.ux, box.uz);
      const cand = [];
      for (let u = -260; u <= 260; u += 3.4) for (let v = -200; v <= 200; v += 7) {
        const x = hx + box.ux * u - box.uz * v, z = hz + box.uz * u + box.ux * v;
        if (pip(x, z, r) && !blocked(x, z)) cand.push([x, z, Math.hypot(u, v)]);
      }
      cand.sort((a, b) => a[2] - b[2]);
      for (const [x, z] of cand.slice(0, 180)) out.cabs.push(r1(x), r1(z), Math.round(ang * 100), Math.floor(hash(Math.round(x * 31 + z * 17)) * 6));
    }
  }
  console.log(`Väderkvarnar ${out.mills.length / 2}, lastbilshytter ${out.cabs.length / 4}`);
}

// ---------- Konstverk (offentlig konst ur OSM) och konstrundans ordning ----------
{
  const MAT = { bronze: 'brons', 'stainless steel': 'rostfritt stål', steel: 'stål', granite: 'granit', glass: 'glas', wood: 'trä', rock: 'sten', stone: 'sten',
    concrete: 'betong', aluminium: 'aluminium', copper: 'koppar', iron: 'järn', 'granite, copper': 'granit och koppar', 'concrete;steel': 'betong och stål', Polyester_composit: 'polyesterkomposit', plastic: 'plast' };
  const TYPE = { sculpture: 'skulptur', statue: 'staty', mural: 'väggmålning', relief: 'relief', mosaic: 'mosaik', tilework: 'kakelverk', installation: 'installation', stone: 'sten', bus_stop: 'busshållplats (konstverk)', bust: 'byst', memorial: 'minnesmärke', monument: 'monument' };
  const art = [];
  for (const e of data.elements) {
    const t = e.tags || {};
    if (!(t.tourism === 'artwork' || /memorial|monument/.test(t.historic || '')) || !t.name || t.artwork_type === 'graffiti' || t.artwork_type === 'land_art') continue;
    const p = e.type === 'node' ? proj(e) : e.geometry ? centroid(e.geometry.map(proj)) : null;
    if (!p || p[0] < LIM.x0 + 20 || p[0] > LIM.x1 - 20 || p[1] < LIM.z0 + 20 || p[1] > LIM.z1 - 20) continue;
    const year = t.start_date || t.year_of_construction || t.year || '';
    const type = t.memorial === 'bust' ? 'bust' : t.artwork_type || (t.historic ? t.historic : 'sculpture');
    const d = (t['description:sv'] || t.description || (t.historic && t.inscription ? 'Inskription: ' + t.inscription.replace(/\s*\n\s*/g, ' · ') : '') || '').slice(0, 260);
    art.push({ x: r1(p[0]), z: r1(p[1]), n: t.name, a: t.artist_name || '', y: String(year).slice(0, 4), m: MAT[t.material] || t.material || '',
      t: TYPE[type] || type, k: type, h: num(t.height) || undefined, alt: t.alt_name || undefined, d: d || undefined,
      _wc: t.wikimedia_commons || undefined, _wd: t.wikidata || undefined });
  }
  // Konstrundan: närmaste granne från Rådhustorget
  const left = art.slice(), tour = [];
  let cur = [0, 0];
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((a, i) => { const dd = Math.hypot(a.x - cur[0], a.z - cur[1]); if (dd < bd) { bd = dd; bi = i; } });
    const a = left.splice(bi, 1)[0]; tour.push(a); cur = [a.x, a.z];
  }
  // 2-opt: vänd delsträckor som korsar varandra (kortare runda)
  const D = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  for (let pass = 0, better = true; better && pass < 50; pass++) {
    better = false;
    for (let i = 0; i < tour.length - 2; i++) for (let j = i + 2; j < tour.length - 1; j++) {
      if (D(tour[i], tour[j]) + D(tour[i + 1], tour[j + 1]) < D(tour[i], tour[i + 1]) + D(tour[j], tour[j + 1]) - 0.1) {
        const seg = tour.slice(i + 1, j + 1).reverse(); tour.splice(i + 1, seg.length, ...seg); better = true;
      }
    }
  }
  out.art = tour;
  const nPh = await artPhotos(tour, { cacheDir: new URL('./.cache/', import.meta.url), proj });
  console.log(`  foton från Wikimedia Commons: ${nPh}`);
  // Verkliga träd ur laserdata ersätter de karterade och gissade
  out.ortho2 = (await lmTry('Markfoto', () => buildLmOrtho({ ORIGIN, ortho: out.ortho, outDir: new URL('../data/ortho/', import.meta.url) }), null)) || undefined;
  await lmTry('Träd', () => treesFromLaser({ ORIGIN, LIM, data: out, cacheDir: new URL('./.cache/lm/', import.meta.url) }));
  // Fri sikt: inga träd inom 9 m från ett konstverk (Heart of trees har egna träd i modellen)
  const kept = [];
  let removed = 0;
  for (let i = 0; i < out.trees.length; i += 4) {
    const x = out.trees[i], z = out.trees[i + 1];
    if (tour.some((t) => Math.hypot(t.x - x, t.z - z) < (t.n === 'Heart of trees' ? 6 : 9))) { removed++; continue; }
    kept.push(out.trees[i], out.trees[i + 1], out.trees[i + 2], out.trees[i + 3]);
  }
  out.trees = kept;
  console.log(`  träd borttagna vid konstverk: ${removed}`);
  let L = 0; for (let i = 1; i < tour.length; i++) L += Math.hypot(tour[i].x - tour[i - 1].x, tour[i].z - tour[i - 1].z);
  console.log(`Konstverk ${tour.length}, konstrunda ${(L / 1000).toFixed(1)} km`);
}

// ---------- Gatlyktor och bilar i centrum ----------
function inBuildingOrWater(x, z) {
  for (const it of blockGrid.get(bk(x, z)) || []) if (it.poly && pip(x, z, it.poly)) return true;
  return false;
}
const lampGrid = new Map();
const lampNear = (x, z, d) => {
  const gx = Math.floor(x / 20), gz = Math.floor(z / 20);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of lampGrid.get(`${gx + i},${gz + j}`) || []) if (Math.hypot(p[0] - x, p[1] - z) < d) return true;
  return false;
};
const LAMP_ROADS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'pedestrian', 'trunk']);
const CAR_ROADS = new Set(['secondary', 'tertiary', 'residential', 'unclassified', 'living_street']);
const CAR_COLORS = 9;
let sn = 7;
for (const rd of out.roads) {
  if (rd.b) continue;
  const lamps = LAMP_ROADS.has(rd.k), cars = CAR_ROADS.has(rd.k);
  if (!lamps && !cars) continue;
  let total = 0;
  for (let i = 1; i < rd.p.length; i++) total += Math.hypot(rd.p[i][0] - rd.p[i - 1][0], rd.p[i][1] - rd.p[i - 1][1]);
  let acc = 0, nextLamp = 8 + hash(sn++) * 10, nextCar = 12, side = 1;
  for (let i = 1; i < rd.p.length; i++) {
    const a = rd.p[i - 1], b = rd.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.1) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, nx = -dz, nz = dx;
    const ang = Math.atan2(dx, dz);
    if (lamps) while (nextLamp < acc + L) {
      const t = nextLamp - acc, off = (rd.w / 2 + 1.8) * side;
      const x = a[0] + dx * t + nx * off, z = a[1] + dz * t + nz * off;
      if (inCore(x, z) && !lampNear(x, z, 14) && !blocked(x, z)) {
        out.lamps.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(((ang + (side > 0 ? Math.PI / 2 : -Math.PI / 2)) * 180) / Math.PI));
        const k = `${Math.floor(x / 20)},${Math.floor(z / 20)}`; if (!lampGrid.has(k)) lampGrid.set(k, []); lampGrid.get(k).push([x, z]);
      }
      nextLamp += 28; side = -side;
    }
    if (cars) while (nextCar < acc + L) {
      const t = nextCar - acc;
      if (nextCar < total - 12) for (const sd of [1, -1]) {
        if (hash(sn++) > 0.17) continue;
        const off = (rd.w / 2 - 1.1) * sd;
        const x = a[0] + dx * t + nx * off, z = a[1] + dz * t + nz * off;
        if (inCore(x, z) && !inBuildingOrWater(x, z)) out.cars.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(ang * 100), Math.floor(hash(sn++) * CAR_COLORS));
      }
      nextCar += 5.6 + hash(sn++) * 1.5;
    }
    acc += L;
  }
}
console.log(`  bilar längs gator ${out.cars.length / 4}`);
// Parkeringsplatser: rader med bilar
for (const pk of out.paved) {
  if (pk.k !== 'pk') continue;
  const r = pk.r, box = obb(r);
  if (!box) continue;
  const [cx, cz] = centroid(r);
  if (!inCore(cx, cz)) continue;
  const ang = Math.atan2(box.ux, box.uz);
  for (let u = -box.hl + 1.3; u < box.hl - 1.3; u += 2.6)
    for (let v = -box.hw + 2.6; v < box.hw - 2.6; v += 11) for (const dv of [0, 5.4]) {
      const vv = v + dv;
      if (vv > box.hw - 2.6) continue;
      const x = cx + box.ux * u - box.uz * vv, z = cz + box.uz * u + box.ux * vv;
      if (hash(sn++) > 0.27 || !inCore(x, z) || !pip(x, z, r) || inBuildingOrWater(x, z)) continue;
      out.cars.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round((ang + Math.PI / 2) * 100), Math.floor(hash(sn++) * CAR_COLORS));
    }
}
console.log(`Gatlyktor ${out.lamps.length / 3}, bilar ${out.cars.length / 4}, torg/parkeringar ${out.paved.length}`);

// ---------- Båtar i gästhamnar och småbåtshamnar ----------
// Bara vid bryggor som finns i OSM (man_made=pier): gästbryggan vid Kajen,
// Öbacka småbåtshamn, Lundåkern m.fl. Restaurangbåten Sjöbris ligger vid sin brygga.
// Typer: 0 motorbåt, 1 segelbåt, 2 större båt, 3 Sjöbris (ångbåt från 1915).
{
  const rivers = out.water.filter((w) => Math.abs(area(open(w.r))) > 50000 && w.y == null);
  const wet = (x, z) => rivers.some((w) => pip(x, z, open(w.r)) && !(w.holes || []).some((h) => pip(x, z, open(h))));
  const placed = [];
  const free = (x, z, d) => placed.every((p) => Math.hypot(p[0] - x, p[1] - z) > d);
  const addBoat = (x, z, ang, type) => {
    placed.push([x, z]);
    out.boats.push(r1(x), r1(z), Math.round(ang * 100), type, Math.floor(hash(sn++) * 8));
  };
  const sjobris = data.elements.find((e) => e.type === 'node' && e.tags?.name === 'Sjöbris');
  const sjoP = sjobris ? proj(sjobris) : null;
  let nPiers = 0;
  for (const el of data.elements) {
    if (el.tags?.man_made !== 'pier' || el.type !== 'way' || !el.geometry) continue;
    const pts = el.geometry.map(proj);
    const closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
    let deck, box, c;
    if (closed) {
      deck = open(pts); box = obb(deck); c = centroid(deck);
      if (!box) continue;
    } else {
      // Linjebrygga: rektangel 2,4 m bred längs linjen (raka flytbryggor)
      const a = pts[0], b = pts[pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 6) continue;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, w = 1.2;
      deck = [[a[0] - uz * w, a[1] + ux * w], [b[0] - uz * w, b[1] + ux * w], [b[0] + uz * w, b[1] - ux * w], [a[0] + uz * w, a[1] - ux * w]].map((p) => p.map(r1));
      box = { hl: L / 2, hw: w, ux, uz }; c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    }
    out.piers.push({ r: deck });
    nPiers++;
    const ang = Math.atan2(box.ux, box.uz);
    const at = (u, v) => [c[0] + box.ux * u - box.uz * v, c[1] + box.uz * u + box.ux * v];
    // Sjöbris: ångbåten längs brygghuvudets vattensida, inglasad paviljong på bryggan
    if (sjoP && Math.hypot(sjoP[0] - c[0], sjoP[1] - c[1]) < 40) {
      for (const sd of [1, -1]) {
        const [x, z] = at(0, sd * (box.hw + 3.6));
        if (wet(x, z)) { addBoat(x, z, ang, 3); break; }
      }
      const pav = [at(-box.hl + 1, -box.hw + 0.8), at(box.hl * 0.35, -box.hw + 0.8), at(box.hl * 0.35, box.hw - 0.8), at(-box.hl + 1, box.hw - 0.8)].map((p) => p.map(r1));
      // Paviljongen hamnar på landsidan av bryggan
      const landEnd = wet(...at(box.hl, 0)) ? 1 : -1;
      const pv = landEnd > 0 ? pav : pav.map(([x, z]) => [r1(2 * c[0] - x), r1(2 * c[1] - z)]);
      out.buildings.push({ r: pv, b: 0.8, e: 4.6, t: 4.9, wc: '#e9ecef', rc: '#3a3a3c', wt: 2, n: 'Sjöbris (paviljong)' });
      continue;
    }
    if (closed && box.hw > 2.2) {
      // Kajbrygga (t.ex. gästbryggan vid Kajen): båtar längs med, på vattensidan
      for (const sd of [1, -1]) {
        if (!wet(...at(0, sd * (box.hw + 4)))) continue;
        for (let u = -box.hl + 5; u < box.hl - 4; u += 0) {
          const type = hash(sn++) < 0.3 ? 1 : hash(sn++) < 0.1 ? 2 : 0, len = [6, 9.5, 15][type];
          u += len / 2;
          if (u > box.hl - 3) break;
          const [x, z] = at(u, sd * (box.hw + (type === 2 ? 2.6 : 1.8)));
          if (hash(sn++) < 0.75 && wet(x, z) && free(x, z, 3)) addBoat(x, z, ang, type);
          u += len / 2 + 1.5;
        }
      }
    } else {
      // Flytbrygga: båtar med fören mot bryggan på båda sidor
      for (let u = -box.hl + 2.5; u < box.hl - 1; u += 3.4) for (const sd of [1, -1]) {
        if (hash(sn++) > 0.7) continue;
        const type = hash(sn++) < 0.25 ? 1 : 0, half = type ? 4.75 : 3;
        const [x, z] = at(u, sd * (box.hw + 0.4 + half));
        if (wet(x, z) && free(x, z, 2.8)) addBoat(x, z, ang + Math.PI / 2 * sd, type);
      }
    }
  }
  console.log(`Båtar ${out.boats.length / 5} vid ${nPiers} bryggor`);
}

// ---------- Busslinjer (Ultra, Umeås stadstrafik) ----------
// Rutterna är OSM-relationer (route=bus) med vägarna i ordning och hållplatserna som noder.
// Vägarna kedjas ihop till en linje per riktning, och den längsta sammanhängande biten inom
// kartan behålls. Hållplatserna läggs ut som avstånd längs linjen. Linjefärgerna kommer från OSM
// där de finns; övriga är egna val.
{
  const BCACHE = new URL('./.cache/bus.json', import.meta.url);
  let braw = process.argv.includes('--refresh') ? null : await readFile(BCACHE, 'utf8').catch(() => null);
  if (!braw) {
    braw = await fetchOverpass(`[out:json][timeout:180];rel["route"="bus"]["network"="Ultra"](${bb})->.r;.r out geom;node(r.r);out;`);
    await writeFile(BCACHE, braw);
  }
  const els = JSON.parse(braw).elements;
  const nodeTags = new Map(els.filter((e) => e.type === 'node').map((e) => [e.id, e.tags || {}]));
  const rels = els.filter((e) => e.type === 'relation' && e.tags?.ref);
  // Bussgator som i OSM är gång- eller cykelbanor (där bussar får köra) ritas som gata
  const busWays = new Set(rels.flatMap((r) => r.members.filter((m) => m.type === 'way' && !/platform/.test(m.role)).map((m) => m.ref)));
  let widened = 0;
  for (const r of out.roads) if (busWays.has(r._id) && ['footway', 'cycleway', 'path', 'service', 'pedestrian'].includes(r.k) && r.w < 6) { r.w = 6.5; r.k = 'service'; widened++; }
  console.log(`  bussgator breddade: ${widened}`);
  const COLOR = { 1: '#de2126', 2: '#1f6fc5', 3: '#8e44ad', 5: '#f68712', 7: '#13a89e', 8: '#96bf33', 9: '#f7c832', 80: '#6c7a89' };
  const IN = 40;
  const inside = ([x, z]) => x > LIM.x0 + IN && x < LIM.x1 - IN && z > LIM.z0 + IN && z < LIM.z1 - IN;
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;
  function chain(rel) {
    const ways = rel.members.filter((m) => m.type === 'way' && m.geometry && !/platform/.test(m.role)).map((m) => m.geometry.filter(Boolean).map(proj));
    const out = [];
    for (let i = 0; i < ways.length; i++) {
      let w = ways[i];
      if (!out.length) {
        const nx = ways[i + 1];
        if (nx && (same(w[0], nx[0]) || same(w[0], nx[nx.length - 1]))) w = w.slice().reverse();
        out.push(...w);
        continue;
      }
      const last = out[out.length - 1];
      if (same(last, w[w.length - 1]) || (!same(last, w[0]) && Math.hypot(last[0] - w[w.length - 1][0], last[1] - w[w.length - 1][1]) < Math.hypot(last[0] - w[0][0], last[1] - w[0][1]))) w = w.slice().reverse();
      out.push(...(same(last, w[0]) ? w.slice(1) : w));
    }
    // Längsta sammanhängande bit inom kartan
    let best = [], cur = [];
    for (const p of out) {
      if (inside(p)) cur.push(p);
      else { if (cur.length > best.length) best = cur; cur = []; }
    }
    if (cur.length > best.length) best = cur;
    return best;
  }
  function along(path, x, z) {
    let best = null, acc = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (L * L)));
      const d = Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
      if (!best || d < best.d) best = { d, s: acc + L * t };
      acc += L;
    }
    return best;
  }
  function direction(rel) {
    const path = chain(rel);
    if (path.length < 2) return null;
    const stops = [];
    for (const m of rel.members) {
      if (m.type !== 'node' || !/^stop/.test(m.role) || m.lat == null) continue;
      const [x, z] = proj(m);
      const q = along(path, x, z);
      if (!q || q.d > 25) continue;
      if (stops.length && q.s <= stops[stops.length - 1][0] + 20) continue;
      stops.push([Math.round(q.s), nodeTags.get(m.ref)?.name || '']);
    }
    const platforms = rel.members.filter((m) => m.type === 'node' && /^platform/.test(m.role) && m.lat != null).map((m) => proj(m));
    const to = (rel.tags.to || rel.tags.name.split('=>').pop() || '').trim();
    return { p: path.flat().map(r1), s: stops, to, platforms };
  }
  out.bus = [];
  const allPlatforms = [];
  for (const ref of [...new Set(rels.map((r) => r.tags.ref))].sort((a, b) => a - b)) {
    // Huvudvarianterna (inte "via Kungsgatan"), helst de med färg i OSM
    const cand = rels.filter((r) => r.tags.ref === ref && !/via/i.test(r.tags.name || '')).sort((a, b) => (b.tags.colour ? 1 : 0) - (a.tags.colour ? 1 : 0));
    if (!cand.length) continue;
    const A = cand[0];
    const B = cand.find((r) => r !== A && (r.tags.from || r.tags.name.split('=>')[1] || '').trim().startsWith((A.tags.to || A.tags.name.split('=>').pop()).trim().slice(0, 6)))
      || cand.find((r) => r !== A);
    const dirs = [A, B].filter(Boolean).map(direction).filter(Boolean);
    if (!dirs.length) continue;
    for (const d of dirs) { allPlatforms.push(...d.platforms.filter(inside).map((p) => [...p, ref])); delete d.platforms; }
    out.bus.push({ ref, col: A.tags.colour?.toLowerCase() || COLOR[ref] || '#3060a0', d: dirs });
    console.log(`  linje ${ref}: ${dirs.map((d) => `→ ${d.to} ${(d.p.length / 2) | 0} punkter, ${d.s.length} hållplatser`).join('; ')}`);
  }
  // Hållplatsskyltar: en per plats (plattformar inom 12 m slås ihop), med linjerna som stannar där
  out.busStops = [];
  for (const [x, z, ref] of allPlatforms) {
    const hit = out.busStops.find((s) => Math.hypot(s[0] - x, s[1] - z) < 12);
    if (hit) { if (!hit[2].includes(ref)) hit[2].push(ref); continue; }
    // Skylten vänds mot närmaste väg
    let best = null;
    for (const r of out.roads) {
      if (r.w < 5 || r.b) continue;
      for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], b = r.p[i], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
        if (Math.abs(a[0] - x) > 200 || Math.abs(a[1] - z) > 200) continue;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
        const qx = a[0] + dx * t, qz = a[1] + dz * t, d = Math.hypot(qx - x, qz - z);
        if (!best || d < best.d) best = { d, qx, qz };
      }
    }
    const ang = best ? Math.atan2(best.qx - x, best.qz - z) : 0;
    out.busStops.push([r1(x), r1(z), [ref], Math.round(ang * 100)]);
  }
  console.log(`Busslinjer ${out.bus.length}, hållplatsskyltar ${out.busStops.length}`);
}

for (const r of out.roads) delete r._id;
// Trafiksignaler: [x, z, typ] platt; typ 0 = korsningens signal, 1 = övergångsställe med signal
out.signals = [];
for (const e of signalEls) {
  if (e.type !== 'node') continue;
  const [x, z] = proj(e);
  if (x < LIM.x0 || x > LIM.x1 || z < LIM.z0 || z > LIM.z1) continue;
  out.signals.push(x, z, e.tags?.highway === 'traffic_signals' ? 0 : 1);
}
// Övergångsställen på bilvägar: [x, z, typ, vägens riktning*100, vägbredd*10] platt;
// typ 0 = obevakat (zebra), 1 = med signal. Omarkerade tas inte med.
{
  const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
    'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
  const at = new Map();
  for (const r of out.roads) if (CAR.has(r.k) && !r.b) r.p.forEach((p, i) => at.set(p[0] + ',' + p[1], { r, i }));
  out.crossings = [];
  const seen = new Set();
  const els = [...crossEls, ...signalEls.filter((e) => e.tags?.crossing)];
  for (const e of els) {
    if (e.type !== 'node' || seen.has(e.id)) continue;
    seen.add(e.id);
    const t = e.tags || {};
    if (t.crossing === 'unmarked' || t.crossing === 'no' || t['crossing:markings'] === 'no') continue;
    const [x, z] = proj(e), hit = at.get(x + ',' + z);
    if (!hit) continue;
    const { r, i } = hit, a = r.p[Math.max(0, i - 1)], b = r.p[Math.min(r.p.length - 1, i + 1)];
    const sig = t.crossing === 'traffic_signals' || t['crossing:signals'] === 'yes' || t.highway === 'traffic_signals' ? 1 : 0;
    out.crossings.push(x, z, sig, Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) * 100), Math.round(r.w * 10));
  }
  console.log(`Övergångsställen på bilvägar: ${out.crossings.length / 5} (med signal ${out.crossings.filter((v, i) => i % 5 === 2 && v === 1).length})`);
}
console.log(`Trafiksignaler: ${out.signals.length / 3} (varav övergångsställen ${out.signals.filter((v, i) => i % 3 === 2 && v === 1).length})`);
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(new URL('../data/umea.json', import.meta.url), JSON.stringify(out));
console.log(`Vägar ${out.roads.length}, vatten ${out.water.length}, grönt ${out.green.length}, räls ${out.rail.length}`);
