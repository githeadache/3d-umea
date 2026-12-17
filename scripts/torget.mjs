// Husen runt Järnvägstorget: de två svängda husen och stationshuset ritas av src/torget.js. Här får data/umea.json
// rätt fotavtryck och takytor för kollision och karta (b.own = ritas för hand). Måtten finns i src/torget-plan.js.
// Kan köras flera gånger. Husen hittas på nyckeln b.k0; nya delar läggs sist.
import { readFile, writeFile } from 'node:fs/promises';
import * as T from '../src/torget-plan.js';

const FD = new URL('../data/umea.json', import.meta.url), data = JSON.parse(await readFile(FD, 'utf8'));
data.buildings = data.buildings.filter((b) => !/^torget-/.test(b.k0 || ''));
const by = (k) => { const b = data.buildings.find((q) => q.k0 === k); if (!b) throw new Error('Saknar hus ' + k); return b; }, r2 = (v) => Math.round(v * 100) / 100, rr = (l) => l.map((p) => p.map(r2));
const area = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
// Takyta: planet genom tre punkter [x, z, y], relativt husets första hörn och marknivå (som i lm-roofs.mjs)
const part = (b, poly, p3) => {
  const [a, c, d] = p3, e = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], D = e[0] * f[1] - e[1] * f[0], A = (e[2] * f[1] - e[1] * f[2]) / D, B = (e[0] * f[2] - e[2] * f[0]) / D;
  return { c: poly.flat().map(r2), q: [[+A.toFixed(4), +B.toFixed(4), r2(a[2] - b.g + A * (b.r[0][0] - a[0]) + B * (b.r[0][1] - a[1]))]] };
};
const flat = (b, poly, y) => ({ c: poly.flat().map(r2), q: [[0, 0, r2(y - b.g)]] }), mid = (p, q, t = 0.5) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const houseParts = (b, h) => {
  const S = T.sections(h), o = [];
  for (let i = 1; i < S.length; i++) {
    const [f0, b0, m0] = S[i - 1], [f1, b1, m1] = S[i], c0 = mid(f0, b0), c1 = mid(f1, b1), y = (m) => T.EAVE + (T.RIDGE - T.EAVE) * m;
    if (!m0 && !m1) { o.push(flat(b, [f0, f1, b1, b0], T.EAVE)); continue; }
    o.push(part(b, [f0, f1, c1, c0], m0 === m1 ? [[...f0, T.EAVE + 0.8], [...f1, T.EAVE + 0.8], [...c0, y(m0)]] : [[...c0, y(m0)], [...c1, y(m1)], [...f1, T.EAVE]]), part(b, [b0, b1, c1, c0], m0 === m1 ? [[...b0, T.EAVE + 0.8], [...b1, T.EAVE + 0.8], [...c0, y(m0)]] : [[...c0, y(m0)], [...c1, y(m1)], [...b1, T.EAVE]]));
  }
  // Butikslängan, i bitar mellan bågen och huset
  const F = T.smooth(h.front), end = h.tail ? h.tail[0] : F[F.length - 1], fl = h.tail ? [...F, end] : F, D = h.flip ? h.deck : h.deck, lf = T.len(fl), ld = T.len(D), n = 10;
  for (let i = 0; i < n; i++) o.push(flat(b, [T.along(D, (ld * i) / n), T.along(D, (ld * (i + 1)) / n), T.along(fl, (lf * (i + 1)) / n), T.along(fl, (lf * i) / n)], T.DECK));
  if (h.low) o.push(flat(b, h.low, 13.9));
  return o;
};
const outline = (h) => rr([h.wingF, h.C, ...h.deck, ...(h.tail ? [h.tail[0], h.tail[1]] : [h.front.at(-1)]), ...h.back.slice().reverse(), ...(h.low ? [h.low[1], h.low[0], h.low[3], h.low[2]] : []), h.wingB]);

// Västra huset: hela byggnaden ritas om
{ const b = by('1094,-3738'), h = T.HOUSES[0]; b.r = outline(h); b.own = 1; b.e = 4.6; b.t = r2(T.RIDGE - b.g); b.rp = houseParts(b, h); for (const k of ['wx', 'us', 'u', 'w2', 'fw']) delete b[k]; }
// Östra kvarteret: huset mot torget bryts ut, hotellet och huset i öster blir kvar som egna byggnader
{ const b = by('2415,-2976'), h = T.HOUSES[1];
  if (!b.tg) {
    const R = b.r, key = (p, q) => p.join() + '|' + q.join(), or = (r) => (area(r) > 0 ? r.slice().reverse() : r), O = or(R), dig = new Map(); O.forEach((p, i) => dig.set(key(p, O[(i + 1) % O.length]), [b.wx?.[i] || '0', b.us?.[i] || '0']));
    const sides = (r, k, miss) => { const o = or(r); return o.map((p, i) => (dig.get(key(p, o[(i + 1) % o.length])) || miss)[k]).join(''); };
    const west = [...R.slice(26, 50), h.wingB.map(r2)], east = [[254.3, -369.2], ...R.slice(67), ...R.slice(0, 13)], miss = ['1', '0'], cen = (p) => { let x = 0, z = 0; const n = p.c.length / 2; for (let i = 0; i < n; i++) { x += p.c[2 * i] / n; z += p.c[2 * i + 1] / n; } return [x, z]; };
    const inside = (x, z, r) => { let s = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) s = !s; return s; };
    // Takytan räknas från första hörnet: flytta med den när hörnet byts
    const pick = (r) => b.rp.filter((p) => { const [x, z] = cen(p); const n = p.c.length / 2; return inside(x, z, r) || [...Array(n)].some((_, i) => inside(p.c[2 * i] * 0.9 + x * 0.1, p.c[2 * i + 1] * 0.9 + z * 0.1, r)) || r.some((_, i) => { const a = r[i], c = r[(i + 1) % r.length]; return inside((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, [...Array(n)].map((_, j) => [p.c[2 * j], p.c[2 * j + 1]])); }); })
      // …men inte det gamla taket på huset mot torget
      .filter((p) => { const [x, z] = cen(p), q = p.q[0], y = q[0] * (x - R[0][0]) + q[1] * (z - R[0][1]) + q[2]; return y < 14.5; })
      .map((p) => ({ c: p.c, q: p.q.map(([A, B, C]) => [A, B, r2(C + A * (r[0][0] - R[0][0]) + B * (r[0][1] - R[0][1]))]) }));
    // Längan närmast torget: flackt sadeltak enligt lasern (takfot 22,6, nock 24,0) i stället för de hopblandade bitarna
    const wing = [east[0], R[68], R[9], R[12]], e1 = mid(east[0], R[12]), e2 = mid(R[68], R[9]), at = { g: b.g, r: east };
    const epart = [...pick(east).filter((p) => { const [x, z] = cen(p); return inside(x, z, east) && !inside(x, z, wing); }), part(at, [wing[0], wing[1], e2, e1], [[...wing[0], 22.6], [...wing[1], 22.6], [...e1, 24]]), part(at, [wing[3], wing[2], e2, e1], [[...wing[3], 22.6], [...wing[2], 22.6], [...e1, 24]])];
    data._east = { ...b, n: undefined, sg: undefined, r: east, rp: epart, wx: sides(east, 0, miss), us: sides(east, 1, miss), k0: 'torget-kv-ost' };
    Object.assign(b, { wx: sides(west, 0, miss), us: sides(west, 1, miss), rp: pick(west), r: west, tg: JSON.parse(JSON.stringify(data._east)) }); delete data._east;
  }
  data.buildings.push({ ...b.tg });
  const n = { r: outline(h), b: 0, e: 4.6, t: 23, s: 'mansard', wc: '#ddd8d2', rc: '#73818b', wt: 5, fh: 3.1, c: 1, g: 10.5, own: 1, k0: 'torget-ost' }; n.rp = houseParts(n, h); data.buildings.push(n); }
// Stationshuset: mittkroppen fanns inte i kartdatan, bara flyglarna och en smal remsa
{ const X = T.stXZ, S = T.ST, w = by('1786,-4705'), e = by('2014,-4539'), b = by('1856,-4563'); for (const q of [w, e, b]) q.own = 1;
  b.r = rr([X(S.m0, S.front), X(S.m1, S.front), X(S.m1, -S.D), X(S.m0, -S.D)]); b.g = 11.6; b.e = 6; b.t = r2(S.crossR - b.g);
  const V = (S.up - S.D) / 2, [c0, c1] = S.cross, cm = (c0 + c1) / 2, P = (u, v, y) => [...X(u, v), y];
  b.rp = [flat(b, b.r.map((p) => p), 17.7), part(b, [X(S.m0, S.up), X(S.m1, S.up), X(S.m1, V), X(S.m0, V)], [P(S.m0, S.up, S.eave), P(S.m1, S.up, S.eave), P(S.m0, V, S.ridge)]), part(b, [X(S.m0, -S.D), X(S.m1, -S.D), X(S.m1, V), X(S.m0, V)], [P(S.m0, -S.D, S.eave), P(S.m1, -S.D, S.eave), P(S.m0, V, S.ridge)]),
    part(b, [X(c0, S.up), X(cm, S.up), X(cm, -S.D), X(c0, -S.D)], [P(c0, S.up, S.eave), P(c0, -S.D, S.eave), P(cm, S.up, S.crossR)]), part(b, [X(c1, S.up), X(cm, S.up), X(cm, -S.D), X(c1, -S.D)], [P(c1, S.up, S.eave), P(c1, -S.D, S.eave), P(cm, S.up, S.crossR)])]; }
// Bostadshuset, bussterminalen och stationshallen (src/resecentrum.js)
{ const t = data.buildings.find((b) => b.n === 'Umeå Busstation' && b.k0 === '861,-4676') || by('861,-4676'), s = by('599,-4865'), h = by('stationshall'), W = T.TOWER.W.slice().reverse(), E = T.TOWER.E; for (const q of [t, s, h]) q.own = 1;
  t.r = rr([...E, ...T.TOWER.W]); t.e = 19; t.t = 22.3; t.rp = E.slice(1).map((p, i) => flat(t, [E[i], p, W[i + 1], W[i]], 33)); t.n = 'Bostadshuset vid Järnvägstorget';
  const { street: st, yard: y } = T.TERMINAL, A = st[1], B2 = st[2], on = (p) => { const dx = B2[0] - A[0], dz = B2[1] - A[1], u = Math.max(-0.05, Math.min(1.2, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dz) / (dx * dx + dz * dz))); return [A[0] + dx * u, A[1] + dz * u]; };
  s.r = rr([...st, ...y.slice().reverse()]); s.e = 3.6; s.t = 5; s.rp = y.slice(1).map((p, i) => flat(s, [y[i], p, on(p), on(y[i])], 15.9));
  h.r = rr(T.HALLEN); h.b = 4.1; h.e = 4.6; h.t = 5.5; h.rp = [flat(h, T.HALLEN, 16.9)];
  const a = data.art.find((q) => q.n === 'Man- häst- vagn'); if (a) { a.x = 100; a.z = -455; a.d = 'Står i verkligheten inne i bussterminalen. Här visas den på torget utanför.'; } } // stod inne i terminalen på kartan: ställs på torget utanför
// Inga träd i butikslängorna eller huskropparna
{ const own = data.buildings.filter((b) => b.own), hit = (x, z) => own.some(({ r }) => { let s = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) s = !s; return s; }), o = []; for (let i = 0; i < data.trees.length; i += 4) if (!hit(data.trees[i], data.trees[i + 1]) && !hit(data.trees[i] - 3.2, data.trees[i + 1])) o.push(...data.trees.slice(i, i + 4)); console.log('Träd borttagna:', (data.trees.length - o.length) / 4); data.trees = o; }
// Björkarna på Rådhusesplanaden (två rader) och de små träden på torget hade blivit barrträd i flygbildstolkningen
{ const H = [13.8,12.8,10,15.8,13,5.2,11.3], t = data.trees; let n = 0; for (let i = 0; i < t.length; i += 4) {
  if (t[i + 2] !== 0 && t[i + 2] !== 4) continue; const dx = t[i] - 151.5, dz = t[i + 1] + 366, s = -0.349 * dx + 0.937 * dz, v = -0.937 * dx - 0.349 * dz, row = s > -12 && s < 310 && Math.abs(v) < 9.5, torg = t[i] > 160 && t[i] < 235 && t[i + 1] > -440 && t[i + 1] < -368;
  if (!row && !torg) continue; const k = torg ? 5 : 1; t[i + 3] = Math.round((t[i + 3] * H[t[i + 2]]) / H[k] * (torg ? 0.7 : 1)); t[i + 2] = k; n++; } console.log('Träd till björk och lövträd:', n); }
await writeFile(FD, JSON.stringify(data));
console.log('Torget: klart,', data.buildings.length, 'hus');
