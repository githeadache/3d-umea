// Byggnadsdetaljer ur Lantmäteriets öppna data:
//  - takfärger ur ortofoto (Ortofoto 2024, 0,16 m, CC BY 4.0)
//  - hushöjder och takform ur laserdata (Laserdata Skog, punktmoln COPC, CC0)
// Kräver ett konto på Geotorget: LM_USER=... LM_PASS=... npm run fetch-osm
// Resultaten cachas per byggnad i scripts/.cache/lm/ så att data bara hämtas en gång.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fromUrl } from 'geotiff';
import { localToSweref } from '../src/geo.js';

const STAC_BILD = 'https://api.lantmateriet.se/stac-bild/v1';
const STAC_HOJD = 'https://api.lantmateriet.se/stac-hojd/v1';

export const auth = () => {
  const user = process.env.LM_USER, pass = process.env.LM_PASS;
  return user && pass ? { Authorization: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64') } : null;
};

// Affin avbildning lokala koordinater ↔ SWEREF 99 TM, anpassad över området (fel < några cm)
export function swerefAffine(ORIGIN, LIM) {
  const pts = [];
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const x = LIM.x0 + ((LIM.x1 - LIM.x0) * i) / 8, z = LIM.z0 + ((LIM.z1 - LIM.z0) * j) / 8;
    pts.push([x, z, ...localToSweref(ORIGIN, x, z)]);
  }
  const fit = (k) => {
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0];
    for (const p of pts) { const r = [1, p[0], p[1]]; for (let a = 0; a < 3; a++) { y[a] += r[a] * p[k]; for (let b = 0; b < 3; b++) A[a][b] += r[a] * r[b]; } }
    for (let c = 0; c < 3; c++) for (let r = c + 1; r < 3; r++) { const f = A[r][c] / A[c][c]; for (let q = c; q < 3; q++) A[r][q] -= f * A[c][q]; y[r] -= f * y[c]; }
    const s = [0, 0, 0];
    for (let r = 2; r >= 0; r--) { let t = y[r]; for (let q = r + 1; q < 3; q++) t -= A[r][q] * s[q]; s[r] = t / A[r][r]; }
    return s;
  };
  const [e0, ex, ez] = fit(2), [n0, nx, nz] = fit(3);
  const det = ex * nz - ez * nx;
  return {
    toSw: (x, z) => [e0 + ex * x + ez * z, n0 + nx * x + nz * z],
    toLocal: (E, N) => { const de = E - e0, dn = N - n0; return [(nz * de - ez * dn) / det, (-nx * de + ex * dn) / det]; },
  };
}

export async function stacSearch(base, body) {
  const out = [];
  let req = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ limit: 200, ...body }) };
  let url = `${base}/search`;
  while (url) {
    const j = await (await fetch(url, req)).json();
    out.push(...(j.features || []));
    const next = j.links?.find((l) => l.rel === 'next');
    url = next?.href; req = next?.body ? { ...req, body: JSON.stringify(next.body) } : next ? { method: 'GET' } : null;
  }
  return out;
}

export function llBox(ORIGIN, LIM) {
  const R = 6378137, kx = (Math.PI / 180) * R * Math.cos((ORIGIN.lat * Math.PI) / 180), kz = (Math.PI / 180) * R;
  return [ORIGIN.lon + LIM.x0 / kx, ORIGIN.lat - LIM.z1 / kz, ORIGIN.lon + LIM.x1 / kx, ORIGIN.lat - LIM.z0 / kz];
}

export const pip = (x, z, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};
export const edgeDist = (x, z, r) => {
  let d = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[j], b = r[i], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L));
    d = Math.min(d, Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z));
  }
  return d;
};
export const bboxOf = (r) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1 };
};
// Nyckeln bygger på läget i OSM: hus som flyttats mot laserdata (lm-align.mjs) bär sin ursprungliga nyckel
export const keyOf = (b) => { if (b.k0) return b.k0; const c = bboxOf(b.r); return `${Math.round((c.x0 + c.x1) * 5)},${Math.round((c.z0 + c.z1) * 5)}`; };
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

async function loadCache(file) { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } }

// Takform ur laserhöjderna: sadeltak om höjden faller tydligt från en nocklinje,
// annars platt (ev. med takhus/installationer). Gränserna är prövade mot byggnader
// vars takform är taggad i OSM (se laser_eval.json i cachen).
// Prövat på 1 200 taggade byggnader: villor (< 250 m²) rätt i 85 % av sadeltaken och 65 % av de
// platta, större hus 82 % resp. 67 % (de tidigare gränserna 1,2 m / 0,45 missade 39 % av sadeltaken).
export function roofFromLaser(L, area = 0) {
  if (!L) return null;
  const d = L.tp - L.lo, spread = area < 250 ? 0.7 : 1.2;
  if (d > spread && L.c > 0.3) return { s: 'gabled', e: L.lo, t: L.tp };
  if (d > 1.2) return { s: null, e: L.p6, t: L.p6 };
  return { s: null, e: L.md, t: L.md };
}

// ---------- Takfärger ur ortofoto ----------
// Sätter b.rc för byggnader utan egen färg i OSM (b._own). Returnerar antal färgsatta tak.
export async function roofsFromOrtho({ ORIGIN, LIM, buildings, cacheDir, res = 0.5 }) {
  await mkdir(cacheDir, { recursive: true });
  const file = new URL('roofs_ortho_v1.json', cacheDir);
  let cache = await loadCache(file);
  const headers = auth();
  if (!cache) {
    if (!headers) { console.log('Ortofoto: ingen cache och ingen inloggning (LM_USER/LM_PASS) – takfärger från OSM'); return 0; }
    const aff = swerefAffine(ORIGIN, LIM);
    const feats = await stacSearch(STAC_BILD, { bbox: llBox(ORIGIN, LIM) });
    // Nyaste färgortofotot med öppen licens (ortofoto-v2-ÅÅÅÅ eller tätortsortofoto), inte de historiska
    const cand = feats.filter((f) => /^orto-(v2|umea|[a-z]\d?)-\d{4}$/.test(f.collection) && !/historisk/.test(f.collection) && !/_i[a-z]\d\d$/.test(f.id) && !/_im\d\d$/.test(f.id));
    const year = (f) => +f.collection.slice(-4);
    const newest = Math.max(...cand.map(year));
    const items = cand.filter((f) => year(f) === newest);
    if (!items.length) { console.log('Ortofoto: inga bilder hittades över området'); return 0; }
    console.log(`Ortofoto ${items[0].collection}: ${items.length} rutor`);
    // Byggnadernas samplingspunkter i SWEREF (inre delen av taket, minst 1 m från kanten)
    const todo = buildings.map((b, i) => {
      const bb = bboxOf(b.r), small = (bb.x1 - bb.x0) * (bb.z1 - bb.z0) < 120, m = small ? 0.5 : 1.0, pts = [];
      for (let x = bb.x0 + 0.25; x < bb.x1; x += res) for (let z = bb.z0 + 0.25; z < bb.z1; z += res)
        if (pip(x, z, b.r) && edgeDist(x, z, b.r) > m) pts.push(aff.toSw(x, z));
      return { i, pts, col: [] };
    }).filter((t) => t.pts.length >= 4);
    cache = {};
    for (const it of items) {
      const [bx0, by0, bx1, by1] = it.assets.data['proj:bbox'] || it.properties['proj:bbox'];
      const mine = todo.filter((t) => { const [E, N] = t.pts[0]; return E >= bx0 && E < bx1 && N >= by0 && N < by1; });
      if (!mine.length) continue;
      let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
      for (const t of mine) for (const [E, N] of t.pts) { e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); }
      e0 = Math.max(bx0, Math.floor(e0) - 2); e1 = Math.min(bx1, Math.ceil(e1) + 2); n0 = Math.max(by0, Math.floor(n0) - 2); n1 = Math.min(by1, Math.ceil(n1) + 2);
      const chk = await fetch(it.assets.data.href, { headers: { ...headers, Range: 'bytes=0-15' } });
      if (chk.status === 401 || chk.status === 403) throw new Error(`Lantmäteriet svarade ${chk.status} för ortofoto: kontrollera LM_USER/LM_PASS och att Ortofoto Nedladdning är beställt på Geotorget`);
      const tiff = await fromUrl(it.assets.data.href, { headers, allowFullFile: false });
      const W = Math.round((e1 - e0) / res), H = Math.round((n1 - n0) / res);
      const ras = await tiff.readRasters({ bbox: [e0, n0, e1, n1], width: W, height: H, samples: [0, 1, 2], interleave: true, resampleMethod: 'bilinear' });
      for (const t of mine) for (const [E, N] of t.pts) {
        const c = Math.floor((E - e0) / res), r = Math.floor((n1 - N) / res);
        if (c < 0 || r < 0 || c >= W || r >= H) continue;
        const q = (r * W + c) * 3;
        if (ras[q] + ras[q + 1] + ras[q + 2] > 0) t.col.push([ras[q], ras[q + 1], ras[q + 2]]);
      }
      process.stdout.write(`  ${it.id}: ${mine.length} tak\n`);
    }
    for (const t of todo) {
      if (t.col.length < 4) continue;
      // Mittersta halvan i ljushet: bort med skuggor, skorstenar och blänk
      const s = t.col.map((c) => [c, c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11]).sort((a, b) => a[1] - b[1]);
      const mid = s.slice(Math.floor(s.length * 0.25), Math.max(Math.floor(s.length * 0.25) + 1, Math.ceil(s.length * 0.75)));
      const m = [0, 1, 2].map((k) => mid.reduce((a, c) => a + c[0][k], 0) / mid.length);
      // Flygbilder är disiga: lite mer mättnad och kontrast
      const L = (m[0] + m[1] + m[2]) / 3;
      const out = m.map((v) => (L + (v - L) * 1.25 - 128) * 1.08 + 128);
      cache[keyOf(buildings[t.i])] = hex(...out);
    }
    await writeFile(file, JSON.stringify(cache));
  } else console.log(`Ortofoto: takfärger ur cache (${Object.keys(cache).length})`);
  let n = 0;
  for (const b of buildings) {
    const c = cache[keyOf(b)];
    if (c && !b._own) { b.rc = c; n++; }
  }
  console.log(`Takfärger ur ortofoto: ${n} byggnader`);
  return n;
}

// ---------- Höjder och takform ur laserdata ----------
// Sätter e (takfot), t (nock) och s (takform) för byggnader med tillräckligt många laserpunkter.
export async function heightsFromLaser({ ORIGIN, LIM, buildings, cacheDir }) {
  await mkdir(cacheDir, { recursive: true });
  const file = new URL('laser_buildings_v2.json', cacheDir);
  let cache = await loadCache(file);
  const headers = auth();
  if (!cache) {
    if (!headers) { console.log('Laserdata: ingen cache och ingen inloggning (LM_USER/LM_PASS) – höjder från OSM'); return 0; }
    let Copc;
    try { ({ Copc } = await import('copc')); } catch { console.log('Laserdata: paketet copc saknas (npm install --save-dev copc) – höjder från OSM'); return 0; }
    const aff = swerefAffine(ORIGIN, LIM);
    const feats = await stacSearch(STAC_HOJD, { collections: ['dsm-skoglig-copc'], bbox: llBox(ORIGIN, LIM) });
    // Nyaste skanningen per ruta
    const byTile = new Map();
    for (const f of feats) {
      const k = f.properties['proj:bbox'].join(','), d = f.properties.datetime;
      if (!byTile.has(k) || byTile.get(k).properties.datetime < d) byTile.set(k, f);
    }
    console.log(`Laserdata Skog: ${byTile.size} rutor`);
    // Rutnät över byggnaderna (lokala koordinater, 25 m)
    const C = 25, grid = new Map();
    const B = buildings.map((b, i) => {
      const bb = bboxOf(b.r);
      const o = { i, bb, pts: [], ring: [], ringAll: [] };
      for (let gx = Math.floor((bb.x0 - 8) / C); gx <= Math.floor((bb.x1 + 8) / C); gx++)
        for (let gz = Math.floor((bb.z0 - 8) / C); gz <= Math.floor((bb.z1 + 8) / C); gz++) {
          const k = gx + ',' + gz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o);
        }
      return o;
    });
    const [E0, N0] = aff.toSw(LIM.x0, LIM.z1), [E1, N1] = aff.toSw(LIM.x1, LIM.z0);
    const swBox = [Math.min(E0, aff.toSw(LIM.x0, LIM.z0)[0]) - 50, Math.min(N0, N1) - 50, Math.max(E1, aff.toSw(LIM.x1, LIM.z1)[0]) + 50, Math.max(N0, N1) + 50];
    let total = 0;
    for (const f of byTile.values()) {
      const href = f.assets.data.href;
      const getter = async (begin, end) => {
        for (let tries = 0; ; tries++) {
          const r = await fetch(href, { headers: { ...headers, Range: `bytes=${begin}-${end - 1}` } });
          if (r.status === 401 || r.status === 403) throw new Error(`Lantmäteriet svarade ${r.status} för laserdata: kontrollera LM_USER/LM_PASS och att Laserdata Nedladdning, skog är beställt på Geotorget`);
          if (r.ok) return new Uint8Array(await r.arrayBuffer());
          if (tries > 3) throw new Error(`Laserdata: HTTP ${r.status}`);
          await new Promise((s) => setTimeout(s, 1000 * (tries + 1)));
        }
      };
      const copc = await Copc.create(getter);
      const cube = copc.info.cube;
      // Hela hierarkin (med undersidor)
      const nodes = {};
      const pages = [copc.info.rootHierarchyPage];
      while (pages.length) {
        const h = await Copc.loadHierarchyPage(getter, pages.pop());
        Object.assign(nodes, h.nodes);
        for (const p of Object.values(h.pages || {})) if (p) pages.push(p);
      }
      let n = 0;
      for (const [key, node] of Object.entries(nodes)) {
        if (!node || !node.pointCount) continue;
        const [D, X, Y] = key.split('-').map(Number), size = (cube[3] - cube[0]) / 2 ** D;
        const nx0 = cube[0] + X * size, ny0 = cube[1] + Y * size;
        if (nx0 > swBox[2] || nx0 + size < swBox[0] || ny0 > swBox[3] || ny0 + size < swBox[1]) continue;
        const view = await Copc.loadPointDataView(getter, copc, node);
        const gx = view.getter('X'), gy = view.getter('Y'), gz = view.getter('Z');
        const gc = view.dimensions.Classification ? view.getter('Classification') : null;
        for (let k = 0; k < view.pointCount; k++) {
          const [x, z] = aff.toLocal(gx(k), gy(k));
          const cell = grid.get(Math.floor(x / C) + ',' + Math.floor(z / C));
          if (!cell) continue;
          const Z = gz(k), cls = gc ? gc(k) : 0;
          for (const o of cell) {
            const bb = o.bb;
            if (x < bb.x0 - 8 || x > bb.x1 + 8 || z < bb.z0 - 8 || z > bb.z1 + 8) continue;
            const r = buildings[o.i].r;
            if (pip(x, z, r)) o.pts.push(x, z, Z);
            else if (cls === 2) o.ring.push(Z);
            else o.ringAll.push(Z);
          }
          n++;
        }
      }
      total += n;
      console.log(`  ${f.id}: ${n} punkter i området`);
    }
    console.log(`Laserdata: ${total} punkter`);
    cache = {};
    const pct = (a, p) => a[Math.min(a.length - 1, Math.max(0, Math.floor(a.length * p)))];
    for (const o of B) {
      const b = buildings[o.i];
      const ground = o.ring.length >= 3 ? o.ring.sort((a, c) => a - c)[o.ring.length >> 1] : o.ringAll.length >= 5 ? pct(o.ringAll.sort((a, c) => a - c), 0.05) : null;
      if (ground == null) continue;
      const H = [], P = [];
      for (let k = 0; k < o.pts.length; k += 3) { const h = o.pts[k + 2] - ground; if (h > 1.5) { H.push(h); P.push([o.pts[k], o.pts[k + 1], h]); } }
      if (H.length < 10) continue;
      H.sort((a, c) => a - c);
      const top = pct(H, 0.95), low = pct(H, 0.15), med = pct(H, 0.5);
      if (top > 150) continue;
      // Takform: platt om höjdspridningen är liten, annars sadeltak med nock längs den axel
      // där höjden faller tydligast ut mot kanterna
      let best = 0;
      if (top - low > 0.4) {
        const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cz = P.reduce((a, p) => a + p[1], 0) / P.length;
        for (let a = 0; a < Math.PI; a += Math.PI / 12) {
          const ux = Math.cos(a), uz = Math.sin(a);
          // korrelation mellan höjd och avstånd från nocklinjen (riktning u genom mitten)
          let sd = 0, sh = 0, sdd = 0, shh = 0, sdh = 0;
          for (const [x, z, h] of P) { const d = Math.abs(-(x - cx) * uz + (z - cz) * ux); sd += d; sh += h; sdd += d * d; shh += h * h; sdh += d * h; }
          const n = P.length, cov = sdh / n - (sd / n) * (sh / n), vd = sdd / n - (sd / n) ** 2, vh = shh / n - (sh / n) ** 2;
          const corr = vd > 0 && vh > 0 ? -cov / Math.sqrt(vd * vh) : 0;
          if (corr > best) best = corr;
        }
      }
      const r1 = (v) => Math.round(v * 10) / 10;
      // Mätvärdena sparas; takformen bestäms av roofFromLaser när de används
      cache[keyOf(b)] = { lo: r1(low), md: r1(med), p6: r1(pct(H, 0.6)), tp: r1(top), c: Math.round(best * 100) / 100, n: H.length };
    }
    await writeFile(file, JSON.stringify(cache));
  } else console.log(`Laserdata: höjder ur cache (${Object.keys(cache).length})`);
  let n = 0;
  for (const b of buildings) {
    if (b.b > 0 || /\(torn\)/.test(b.n || '')) continue; // upphöjda delar och torn behåller sina mått
    const L = roofFromLaser(cache[keyOf(b)], Math.abs(b.r.reduce((a, p, i) => { const q = b.r[(i + 1) % b.r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2));
    if (!L || L.t < 2) continue;
    b.e = L.e; b.t = Math.max(L.t, L.e);
    if (!b._rs) b.s = L.s || undefined; // takform taggad i OSM vinner
    else if (b.s && L.s == null) b.t = b.e + Math.max(1, b.t - b.e);
    n++;
  }
  const ev = buildings.filter((b) => b._rs && cache[keyOf(b)]).map((b) => [b.s || 'flat', cache[keyOf(b)], Math.round(Math.abs(b.r.reduce((a, p, i) => { const q = b.r[(i + 1) % b.r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2))]);
  await writeFile(new URL('laser_eval.json', cacheDir), JSON.stringify(ev));
  console.log(`Höjder ur laserdata: ${n} byggnader`);
  return n;
}
