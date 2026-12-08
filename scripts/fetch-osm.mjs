// Hämtar OpenStreetMap-data för Umeå via Overpass och skriver en kompakt
// JSON (data/umea.json) med koordinater i meter (x = öster, z = söder).
//   node scripts/fetch-osm.mjs            hämtar (cachas i scripts/.cache)
//   node scripts/fetch-osm.mjs --refresh  hämtar om från Overpass
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { LANDMARKS } from './landmarks.mjs';

const BBOX = { s: 63.808, w: 20.215, n: 63.842, e: 20.330 };
const ORIGIN = { lat: 63.8258, lon: 20.2630 };
const CACHE = new URL('./.cache/osm-raw.json', import.meta.url);

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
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
  return b;
}

function towerFor(b, spec) {
  const ring = b.r;
  const box = obb(ring);
  const [cx, cz] = centroid(ring);
  let px = cx, pz = cz;
  const dirs = { west: [-1, 0], east: [1, 0], north: [0, -1], south: [0, 1] };
  if (spec.at !== 'center') {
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
async function fetchOverpass() {
  for (let attempt = 0; attempt < ENDPOINTS.length * 3; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      console.log('Frågar', url);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'umea-drone-vr/0.3' },
        body: 'data=' + encodeURIComponent(query),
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
};

const out = { origin: ORIGIN, bounds: LIM, buildings: [], roads: [], water: [], green: [], rail: [], trees: [], paved: [], lamps: [], cars: [], boats: [], piers: [] };
const outlines = [], parts = [], treeNodes = [], treeRows = [], parks = [], noTree = [];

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
    out.roads.push({ p: el.geometry.map(proj), w, k: t.highway, b: t.bridge === 'yes' ? 1 : undefined, l: parseInt(t.layer) || undefined });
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
  const lm = parent?.lm ? { ...parent.lm, h: undefined, e: undefined, s: p.el.tags['roof:shape'] ? undefined : parent.lm.s, tower: undefined, rh: undefined } : null;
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

// ---------- Träd ----------
// Typ: 0 gran/tall, 1 björk, 2 lövträd, 3 poppel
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
  const t = n.tags, g = (t.genus || t.species || '').toLowerCase();
  let type = 2;
  if (/betula/.test(g)) type = 1;
  else if (/populus/.test(g)) type = 3;
  else if (/picea|pinus|abies|juniperus|larix/.test(g) || t.leaf_type === 'needleleaved') type = 0;
  else if (!g && t.leaf_type !== 'broadleaved') type = hash(n.id) < 0.55 ? 1 : 2;
  const [x, z] = proj(n);
  addTree(x, z, type, 0.8 + hash(n.id + 1) * 0.5);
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
const rows = out.trees.length / 4 - mapped;
// 3. Parker, trädgårdar och kyrkogårdar
let seedN = 1;
for (const p of parks) {
  const r = p.r, bx = bboxOf(r), A = Math.abs(area(r));
  const n = Math.min(1500, Math.floor(A / (p.cem ? 120 : 150)));
  for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) {
    const x = bx.x0 + hash(seedN++) * (bx.x1 - bx.x0), z = bx.z0 + hash(seedN++) * (bx.z1 - bx.z0);
    if (!pip(x, z, r) || near(x, z, 5.5) || blocked(x, z)) continue;
    const q = hash(seedN++);
    addTree(x, z, q < 0.55 ? 1 : q < 0.9 ? 2 : q < 0.95 ? 3 : 0, 0.8 + hash(seedN++) * 0.6);
    i++;
  }
}
const parkTrees = out.trees.length / 4 - mapped - rows;
// 4. Skog
for (const g of out.green) {
  if (g.k !== 'wood') continue;
  const r = g.r, bx = bboxOf(r), A = Math.abs(area(r));
  const n = Math.min(2500, Math.floor(A / 320));
  for (let i = 0, tries = 0; i < n && tries < n * 3; tries++) {
    const x = bx.x0 + hash(seedN++) * (bx.x1 - bx.x0), z = bx.z0 + hash(seedN++) * (bx.z1 - bx.z0);
    if (!pip(x, z, r) || near(x, z, 4.5) || blocked(x, z)) continue;
    const q = hash(seedN++);
    addTree(x, z, q < 0.6 ? 0 : q < 0.9 ? 1 : 2, 0.75 + hash(seedN++) * 0.6);
    i++;
  }
}
console.log(`Träd ${out.trees.length / 4}: karterade ${mapped}, alléer ${rows}, parker ${parkTrees}, skog ${out.trees.length / 4 - mapped - rows - parkTrees}`);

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

// ---------- Båtar förtöjda längs älven ----------
// Båtar längs stränderna i stadsdelen kring centrum, plus bryggor med båtar
// på båda sidor. Typer: 0 motorbåt, 1 segelbåt, 2 större båt (ångbåt/husbåt).
{
  const river = out.water.reduce((a, b) => (Math.abs(area(b.r)) > Math.abs(area(a.r)) ? b : a));
  const wet = (x, z) => pip(x, z, river.r) && !(river.holes || []).some((h) => pip(x, z, h));
  const bridgeSegs = [];
  for (const rd of out.roads) if (rd.b) for (let i = 1; i < rd.p.length; i++) bridgeSegs.push([rd.p[i - 1], rd.p[i]]);
  for (const r of out.rail) if (r.b) for (let i = 1; i < r.p.length; i++) bridgeSegs.push([r.p[i - 1], r.p[i]]);
  const nearBridge = (x, z, d) => bridgeSegs.some(([a, b]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < d;
  });
  const placed = [];
  const free = (x, z, d) => placed.every((p) => Math.hypot(p[0] - x, p[1] - z) > d);
  const LEN = [6, 9.5, 15];
  const addBoat = (x, z, ang, type) => {
    placed.push([x, z]);
    out.boats.push(r1(x), r1(z), Math.round(ang * 100), type, Math.floor(hash(sn++) * 8));
  };
  const ring = open(river.r);
  let since = 0, sincePier = 60;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    for (let t = 0; t < L; t += 4) {
      since += 4; sincePier += 4;
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      // Bara stadsnära stränder, inte vid bbox-kanten och inte vid broar
      if (px < -850 || px > 900 || Math.abs(px - LIM.x0) < 30 || Math.abs(px - LIM.x1) < 30) continue;
      let nx = -dz, nz = dx;
      if (!wet(px + nx * 6, pz + nz * 6)) { nx = -nx; nz = -nz; }
      if (!wet(px + nx * 6, pz + nz * 6) || nearBridge(px, pz, 30)) continue;
      const along = Math.atan2(dx, dz);
      // Brygga ut från stranden med båtar på båda sidor
      if (sincePier > 260 && hash(sn++) < 0.2) {
        const plen = 18 + Math.floor(hash(sn++) * 3) * 6;
        const ex = px + nx * plen, ez = pz + nz * plen;
        if (wet(ex, ez) && wet(px + nx * (plen + 6), pz + nz * (plen + 6)) && !nearBridge(ex, ez, 30)) {
          const pang = Math.atan2(nx, nz);
          out.piers.push(r1(px + nx * plen / 2), r1(pz + nz * plen / 2), Math.round(pang * 100), plen);
          for (let d = 5; d < plen - 2; d += 4.2) for (const sd of [1, -1]) {
            if (hash(sn++) > 0.5) continue;
            const off = 3.2 * sd, x = px + nx * d + dx * off, z = pz + nz * d + dz * off;
            if (wet(x, z) && free(x, z, 3)) addBoat(x, z, pang, hash(sn++) < 0.3 ? 1 : 0);
          }
          sincePier = 0; since = 0;
          continue;
        }
      }
      // Båt längs kajen
      if (since > 14 && hash(sn++) < 0.07) {
        const type = hash(sn++) < 0.12 ? 2 : hash(sn++) < 0.35 ? 1 : 0;
        const off = type === 2 ? 4.5 : 3;
        const x = px + nx * off, z = pz + nz * off;
        if (wet(x, z) && free(x, z, LEN[type] * 0.75)) { addBoat(x, z, along, type); since = -LEN[type]; }
      }
    }
  }
  console.log(`Båtar ${out.boats.length / 5}, bryggor ${out.piers.length / 4}`);
}

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(new URL('../data/umea.json', import.meta.url), JSON.stringify(out));
console.log(`Vägar ${out.roads.length}, vatten ${out.water.length}, grönt ${out.green.length}, räls ${out.rail.length}`);
