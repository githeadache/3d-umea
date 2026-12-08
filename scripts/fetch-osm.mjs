// Hämtar OpenStreetMap-data för Umeå via Overpass och skriver en kompakt
// JSON med koordinater i meter (x = öster, z = söder) kring stadens centrum.
//   node scripts/fetch-osm.mjs
import { writeFile, mkdir } from 'node:fs/promises';

// Centrala Umeå: Rådhustorget ungefär i mitten, älven i söder, campus i nordost.
const BBOX = { s: 63.808, w: 20.215, n: 63.842, e: 20.330 };
const ORIGIN = { lat: 63.8258, lon: 20.2630 };

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const bb = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const query = `
[out:json][timeout:180];
(
  way["building"](${bb});
  relation["building"](${bb});
  way["highway"](${bb});
  way["natural"="water"](${bb});
  relation["natural"="water"](${bb});
  way["waterway"="riverbank"](${bb});
  relation["waterway"="riverbank"](${bb});
  way["leisure"~"park|pitch|golf_course"](${bb});
  way["landuse"~"grass|forest|meadow|recreation_ground|cemetery"](${bb});
  way["natural"~"wood|scrub|grassland"](${bb});
  relation["landuse"~"forest|grass"](${bb});
  relation["natural"~"wood"](${bb});
  way["railway"="rail"](${bb});
  way["bridge"="yes"]["highway"](${bb});
);
out geom;
`;

const R = 6378137;
const kx = (Math.PI / 180) * R * Math.cos((ORIGIN.lat * Math.PI) / 180);
const kz = (Math.PI / 180) * R;
const proj = (p) => [
  Math.round((p.lon - ORIGIN.lon) * kx * 10) / 10,
  Math.round(-(p.lat - ORIGIN.lat) * kz * 10) / 10,
];
const LIM = {
  x0: (BBOX.w - ORIGIN.lon) * kx, x1: (BBOX.e - ORIGIN.lon) * kx,
  z0: -(BBOX.n - ORIGIN.lat) * kz, z1: -(BBOX.s - ORIGIN.lat) * kz,
};

// Sutherland–Hodgman mot bbox-rektangeln (stora polygoner som älven).
function clipRing(ring) {
  const edges = [
    (p) => p[0] >= LIM.x0, (p) => p[0] <= LIM.x1,
    (p) => p[1] >= LIM.z0, (p) => p[1] <= LIM.z1,
  ];
  const inter = [
    (a, b) => lerpAt(a, b, 0, LIM.x0), (a, b) => lerpAt(a, b, 0, LIM.x1),
    (a, b) => lerpAt(a, b, 1, LIM.z0), (a, b) => lerpAt(a, b, 1, LIM.z1),
  ];
  let out = ring;
  for (let i = 0; i < 4 && out.length; i++) {
    const inp = out; out = [];
    for (let j = 0; j < inp.length; j++) {
      const cur = inp[j], prev = inp[(j + inp.length - 1) % inp.length];
      const ci = edges[i](cur), pi = edges[i](prev);
      if (ci) { if (!pi) out.push(inter[i](prev, cur)); out.push(cur); }
      else if (pi) out.push(inter[i](prev, cur));
    }
  }
  return out;
}
function lerpAt(a, b, axis, v) {
  const t = (v - a[axis]) / (b[axis] - a[axis]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t].map((n) => Math.round(n * 10) / 10);
}

// Sätter ihop multipolygon-medlemmar (ways) till slutna ringar.
function assembleRings(ways) {
  const segs = ways.map((w) => w.slice());
  const rings = [];
  const key = (p) => `${p[0]},${p[1]}`;
  while (segs.length) {
    let ring = segs.shift();
    let guard = 0;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 10000) {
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

function parseHeight(tags) {
  const h = parseFloat(tags.height || tags['building:height']);
  if (!isNaN(h)) return h;
  const lv = parseFloat(tags['building:levels']);
  if (!isNaN(lv)) return lv * 3.2 + (tags['roof:levels'] ? parseFloat(tags['roof:levels']) * 2 : 0);
  const t = tags.building;
  if (['house', 'detached', 'garage', 'shed', 'garages', 'cabin', 'hut'].includes(t)) return t.startsWith('gara') || t === 'shed' ? 3 : 7;
  if (['apartments', 'residential'].includes(t)) return 15;
  if (['church', 'cathedral'].includes(t)) return 25;
  if (['commercial', 'retail', 'office', 'university', 'hospital'].includes(t)) return 16;
  if (['industrial', 'warehouse'].includes(t)) return 9;
  return 9;
}

const roadWidth = {
  motorway: 14, trunk: 12, primary: 11, secondary: 9, tertiary: 8,
  residential: 6, unclassified: 6, living_street: 5, service: 4,
  pedestrian: 5, footway: 2.5, cycleway: 2.5, path: 2, steps: 2, track: 3,
};

async function fetchOverpass() {
  for (const url of [...ENDPOINTS, ...ENDPOINTS]) {
    try {
      console.log('Frågar', url);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'umea-drone-vr/0.1' },
        body: 'data=' + encodeURIComponent(query),
      });
      const text = await res.text();
      if (!res.ok || !text.startsWith('{')) throw new Error(`${res.status} ${text.slice(0, 200).replace(/\s+/g, ' ')}`);
      return JSON.parse(text);
    } catch (e) {
      console.warn('  misslyckades:', e.message);
    }
  }
  throw new Error('Ingen Overpass-server svarade');
}

const data = await fetchOverpass();
console.log('Element:', data.elements.length);

const out = { origin: ORIGIN, bounds: LIM, buildings: [], roads: [], water: [], green: [], rail: [] };

const ringsOf = (el) => {
  if (el.type === 'way') return el.geometry ? [el.geometry.map(proj)] : [];
  const outer = el.members.filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry.map(proj));
  return assembleRings(outer);
};
const holesOf = (el) => el.type === 'relation'
  ? assembleRings(el.members.filter((m) => m.role === 'inner' && m.geometry).map((m) => m.geometry.map(proj)))
  : [];

for (const el of data.elements) {
  const t = el.tags || {};
  if (t.building && t.building !== 'no') {
    const h = parseHeight(t);
    const minH = parseFloat(t.min_height) || (parseFloat(t['building:min_level']) * 3.2) || 0;
    for (const r of ringsOf(el)) out.buildings.push({ r, h: Math.round(h * 10) / 10, m: minH || undefined, k: t.building === 'yes' ? undefined : t.building });
  } else if (t.highway && el.type === 'way' && el.geometry) {
    const w = roadWidth[t.highway];
    if (!w) continue;
    out.roads.push({ p: el.geometry.map(proj), w, b: t.bridge === 'yes' ? 1 : undefined, l: parseInt(t.layer) || undefined });
  } else if (t.railway === 'rail' && el.geometry) {
    out.rail.push({ p: el.geometry.map(proj), b: t.bridge === 'yes' ? 1 : undefined });
  } else if (t.natural === 'water' || t.waterway === 'riverbank') {
    for (const r of ringsOf(el)) { const c = clipRing(r); if (c.length >= 3) out.water.push({ r: c, holes: holesOf(el).map(clipRing).filter((h) => h.length >= 3) }); }
  } else {
    const kind = ['forest', 'wood', 'scrub'].includes(t.landuse || t.natural) ? 'wood' : 'grass';
    for (const r of ringsOf(el)) { const c = clipRing(r); if (c.length >= 3) out.green.push({ r: c, k: kind }); }
  }
}

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
const file = new URL('../data/umea.json', import.meta.url);
await writeFile(file, JSON.stringify(out));
console.log(`Byggnader ${out.buildings.length}, vägar ${out.roads.length}, vatten ${out.water.length}, grönt ${out.green.length}, räls ${out.rail.length}`);
