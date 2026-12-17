import { plane, rect, box } from './torget.js';
import { Wall, frame, block, lathe, hipRoof, at } from './centrum-delar.js';

// Kvarteret Utopia norr om Rådhustorget: tegelsockeln med radhusen på taket, Comfort Hotel Winn med sitt kantiga torn,
// glasgallerian, de mörka trähusen, det runda trähuset och glaskupolen på däcket. Plan och höjder ur laserdata,
// fasaderna ur kommunens snedbilder (2019, när östra delen fortfarande byggdes). Axlar (u, v) som i centrum.js.
const F = frame(10.4), g = F.g, DECK = 14;
const TOWER = [[39.4, -74.8], [59.7, -53.3], [64.7, -58.1], [65.5, -90.2], [60.8, -95.1]]; // moturs från väster
const R = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
// Volymerna, också till kollisionen: [polygon, höjd]
const MASS = [
  [TOWER, 40.8], [R(33.5, 65.5, -91.5, -52.5), 23.8], [R(28.8, 65.5, -95.7, -52.5), 15], [R(66, 117, -91, -82), 26], [R(65.5, 117, -95.7, -82), 23],
  [R(100.5, 113, -66, -14.5), 27], [R(113, 148.5, -67, -54.5), 27], [R(137, 148.5, -54.5, -37), 24], [R(113, 148.5, -30.5, -16), 21],
  [R(30.8, 43.5, -52, -13.8), 21.2], [R(43.5, 88, -25, -13.8), 21.2], [R(49, 91, -49, -33), 19.6], [R(121, 149, -95, -72), 12.5], [R(117, 150.5, -95.7, -67), 8.5], [R(28.8, 117, -82, -10.5), DECK], [R(117, 150.7, -67, -10.5), DECK],
];

// Ger huskropparna i datan samma volymer som ritas här
export function prepUtopia(data) {
  const xz = (p) => p.flatMap(([u, v]) => F.p(u, v)), block = data.buildings.find((b) => b.n === 'Comfort Hotel Winn' && b.r.length > 8), tower = data.buildings.find((b) => b.e === 40.8 && b.k0 === '767,-450');
  if (!block || !tower) return;
  block.own = tower.own = 1; block.rp = MASS.map(([p, h]) => ({ c: xz(p), q: [[0, 0, h]] }));
  tower.r = TOWER.map(([u, v]) => F.p(u, v)); tower.rp = [{ c: xz(TOWER), q: [[0, 0, 40.8]] }];
}

const BR = '#93503d', WH = '#d9dcda', GL = '#3d5057', GL2 = '#4c6468', DK = '#2e3132', SED = '#75693f', TAK = '#55585a', TRA = '#6d5a48';
const seed = (i, k = 1) => { const q = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return q - Math.floor(q); };
const P = (p) => F.p(...p);
// Fönsterband runt en fasad: glas längst in, ljusa band utanpå och smala poster
function ribbons(K, a, b, y0, y1, pitch, band, col = WH, post = 3, out = 0.18) {
  const w = plane(P(a), P(b)); rect(K, w, 0, w.L, g + y0, g + y1, GL);
  const n = Math.round(w.L / post); for (let i = 1; i < n; i++) box(K, w, (w.L * i) / n - 0.05, (w.L * i) / n + 0.05, g + y0, g + y1, 0, 0.06, '#aeb5b5');
  for (let i = 0; i * pitch < y1 - y0; i++) for (let k = 0; k < n; k++) if (seed(i * 31 + k, w.L) < 0.22) rect(K, w, (w.L * k) / n + 0.06, (w.L * (k + 1)) / n - 0.06, g + y0 + i * pitch, Math.min(g + y1, g + y0 + (i + 1) * pitch), GL2, 0.02);
  for (let y = y0; y < y1 - 0.2; y += pitch) box(K, w, -out * 0.7, w.L + out * 0.7, g + y, Math.min(g + y1, g + y + band), 0, out, col);
  box(K, w, -out * 0.7, w.L + out * 0.7, g + y1 - 0.3, g + y1 + 0.5, -0.4, out, col, true); return w;
}
const poly = (K, pts, h, c) => { for (let i = 1; i < pts.length - 1; i++) K.quad(F(...pts[0], h), F(...pts[i], h), F(...pts[i + 1], h), F(...pts[i + 1], h), c); };
const flat = (K, u0, u1, v0, v1, h, c) => K.quad(F(u0, v1, h), F(u1, v1, h), F(u1, v0, h), F(u0, v0, h), c);

function hotell(K, T) {
  // Sockelbyggnaden: vita lameller i oregelbunden takt ovanför skyltfönstren, rundat hörn i nordväst
  const N = 6, arc = Array.from({ length: N + 1 }, (_, i) => { const t = (Math.PI / 2) * (i / N); return [32.8 - 4 * Math.sin(t), -91.7 - 4 * Math.cos(t)]; });
  const run = [[65.5, -95.7], ...arc, [28.8, -52.5]]; let k = 0;
  for (let i = 1; i < run.length; i++) {
    const w = plane(P(run[i - 1]), P(run[i])); rect(K, w, 0, w.L, g - 1, g + 4.4, '#2b363a'); rect(K, w, 0, w.L, g + 4.4, g + 15, GL);
    for (let s = 0; s < w.L - 0.2; s += 3.1) box(K, w, s, s + 0.12, g - 1, g + 4.4, 0, 0.1, '#1f2527');
    box(K, w, 0, w.L, g + 4.2, g + 4.8, 0, 0.3, WH);
    // Tre våningar lameller, förskjutna i sidled
    for (let f = 0; f < 3; f++) for (let s = 0; s < w.L - 0.1;) { const x = 0.35 + seed(++k) * 0.95, e = Math.min(w.L, s + x); box(K, w, s, e, g + 4.8 + f * 3.35, g + 4.8 + (f + 1) * 3.35, 0, 0.2, seed(k, 3) < 0.15 ? '#bfc6c6' : '#e2e4e1'); s = e + 0.5 + seed(k, 2) * 0.75; }
    for (const y of [8.1, 11.45, 14.7]) box(K, w, 0, w.L, g + y, g + y + 0.14, 0, 0.23, '#c4c9c8');
  }
  // Sluttande plåt upp till de två indragna våningarna
  const inn = [[65.5, -91.5], [33.5, -91.5], [33.5, -52.5]], o = [[65.5, -95.7], [28.8, -95.7], [28.8, -52.5]], i0 = arc.map(() => [33.5, -91.5]);
  K.quad(F(...o[0], 15), F(32.8, -95.7, 15), F(33.5, -91.5, 17), F(...inn[0], 17), '#a9b4b9'); K.quad(F(28.8, -91.7, 15), F(...o[2], 15), F(...inn[2], 17), F(33.5, -91.5, 17), '#a9b4b9');
  for (let i = 1; i < arc.length; i++) K.quad(F(...arc[i - 1], 15), F(...arc[i], 15), F(...i0[i], 17), F(...i0[i], 17), '#a9b4b9');
  ribbons(K, inn[0], inn[1], 17, 23.8, 3.4, 1.5); ribbons(K, inn[1], inn[2], 17, 23.8, 3.4, 1.5); ribbons(K, [33.5, -52.5], [65.5, -52.5], 14, 23.8, 3.3, 1.5); ribbons(K, [65.5, -52.5], [65.5, -91.5], 14, 23.8, 3.3, 1.5);
  rect(K, plane(P([28.8, -52.5]), P([33.5, -52.5])), 0, 4.7, g + 14, g + 15.6, WH);
  flat(K, 33.5, 65.5, -91.5, -52.5, 23.85, '#8e9090'); flat(K, 36, 64.5, -89, -55, 23.95, '#4a4c4d');
  // Tornet: femkantigt, vita band mellan glasrader, sista fältet med hotellets namn
  for (let i = 0; i < 5; i++) {
    const a = TOWER[i], b = TOWER[(i + 1) % 5], w = ribbons(K, a, b, 23.8, 40.8, 2.83, 1.2, '#e3e5e3', 3, 0.22); box(K, w, -0.15, w.L + 0.15, g + 39.6, g + 41.6, -0.8, 0.24, '#e3e5e3', true);
    if (i === 0 || i === 4) T.push({ text: 'COMFORT HOTEL WINN', w, s: w.L * (i ? 0.45 : 0.55), y: g + 40.6, W: 15, H: 1.3, d: 0.3, col: '#6b7073' });
  }
  poly(K, TOWER, 40.95, '#a3a29c'); const c = [58.8, -74.5], in1 = TOWER.map(([u, v]) => [c[0] + (u - c[0]) * 0.8, c[1] + (v - c[1]) * 0.82]); poly(K, in1, 41.05, '#6e685a'); block(K, F, 56, 60.5, -79, -75, 41, 43.2, '#3c3f41'); block(K, F, 60.8, 62.3, -78, -75.5, 41, 42.6, WH);
}

function tegeldelen(B, K, T) {
  const gr = (a, b) => new Wall(B, P(a), P(b), g - 0.8, g + DECK, [[g + 4.6, '#3a3f41'], [999, BR]]), o = { frame: '#2f3436', rev: '#6f3b2d', sill: '#54595a' };
  const shop = (w, n, s0 = 0, s1 = w.L) => { for (let i = 0; i < n; i++) { const p = (s1 - s0) / n; w.win(s0 + p * (i + 0.5), g + 0.05, p - 0.35, 3.5, { frame: '#8f9697', cols: p > 3 ? [0.33, 0.67] : [0.5], rows: [0.78], sill: null, blind: 0, rev: '#3a3f41' }); } };
  // Mot väster (Rådhusesplanaden): två rader små, täta fönster
  const w = gr([28.8, -52.5], [28.8, -12.6]); for (let i = 0; i < 24; i++) for (const y of [6.7, 10.1]) w.win(1.6 + i * 1.6, g + y, 0.8, 1.7, { ...o, cols: [], rows: [0.3] }); shop(w, 12); w.band(g + DECK - 0.25, 0.3, 0.12, '#6f3b2d'); w.done();
  // Mot torget: små fönster närmast hörnet, sedan fönsterband
  const s = gr([28.8, -12.6], [82, -12.6]); for (let i = 0; i < 6; i++) for (const y of [6.7, 10.1]) s.win(1.7 + i * 1.75 + (i > 1 ? 0.7 : 0), g + y, 0.85, 1.7, { ...o, cols: [], rows: [0.3] });
  for (let i = 0; i < 14; i++) { const q = 16.2 + i * 2.6; s.win(q, g + 10.7, 2, 1.25, { ...o, cols: [0.5], rows: [] }); s.win(q, g + 6.5, 2.2, 2, { ...o, cols: [0.33, 0.67], rows: [0.3] }); }
  shop(s, 13); s.band(g + 8.7, 1, 0.05, '#35393b', 14.8, 51.5); s.band(g + DECK - 0.25, 0.3, 0.12, '#6f3b2d'); s.done();
  // Skärmtaket runt hörnet, vit kant och mörk ovansida
  box(K, w.w, 4, w.L + 2.4, g + 4.7, g + 5.1, 0, 2.4, '#e4e6e3', true); box(K, s.w, -2.4, s.L, g + 4.7, g + 5.1, 0, 2.4, '#e4e6e3', true);
  flat(K, 26.5, 28.8, -48, -10.3, 5.13, '#4d5153'); flat(K, 26.5, 82, -12.6, -10.3, 5.14, '#4d5153');
  T.push({ text: 'UTOPIA', w: s.w, s: 5.2, y: g + 5.75, W: 5.2, H: 1.05, d: 2.2, col: '#2b2f31' });
  // Radhusen på taket: vita tvåvåningshus i sicksack med takterrasser och pergolor
  const hus = (a, b, n, deep) => {
    const q = plane(P(a), P(b)), p = q.L / n;
    for (let i = 0; i < n; i++) {
      const s0 = i * p, m = s0 + p * 0.56, e = s0 + p;
      box(K, q, s0, m, g + DECK, g + 20.4, -deep, 0, '#e6e8e5', true); box(K, q, m, e, g + DECK, g + 19.8, -deep, -2, '#dfe2df', true);
      for (const y of [14.4, 17.4]) { rect(K, q, s0 + 0.35, m - 0.35, g + y, g + y + 2.2, GL, 0.02); box(K, q, (s0 + m) / 2 - 0.05, (s0 + m) / 2 + 0.05, g + y, g + y + 2.2, 0, 0.05, WH); rect(K, q, m + 0.3, e - 0.3, g + y, g + y + 2.2, GL2, -1.98); }
      box(K, q, m, e + 0.4, g + 17.0, g + 17.2, -2, 0.5, '#eceeeb', true); box(K, q, s0 - 0.2, m + 0.2, g + 20.2, g + 20.6, -1, 0.6, '#eceeeb', true); box(K, q, m, e, g + 17.2, g + 18.1, 0.42, 0.46, '#b9c9c8', true);
      box(K, q, s0 + 0.6, m - 0.4, g + 20.4, g + 23, -6.6, -3.4, '#e6e8e5', true); rect(K, q, s0 + 1, m - 0.8, g + 20.7, g + 22.5, GL, -3.38); K.quad(q.P(s0 + 0.1, g + 20.43, -0.2), q.P(m, g + 20.43, -0.2), q.P(m, g + 20.43, -3.4), q.P(s0 + 0.1, g + 20.43, -3.4), '#54585a'); K.quad(q.P(s0, g + 20.43, -6.7), q.P(m, g + 20.43, -6.7), q.P(m, g + 20.43, -deep), q.P(s0, g + 20.43, -deep), '#8f8c86'); K.quad(q.P(m, g + 19.83, -2), q.P(e, g + 19.83, -2), q.P(e, g + 19.83, -deep), q.P(m, g + 19.83, -deep), '#8f8c86');
      for (const x of [s0 + 0.6, m - 0.5]) for (const d of [-9.2]) box(K, q, x, x + 0.1, g + 20.4, g + 22.8, d - 0.1, d, '#eceeeb', true); box(K, q, s0 + 0.6, m - 0.4, g + 22.7, g + 22.85, -9.2, -9.05, '#eceeeb', true); for (const x of [s0 + 0.6, (s0 + m) / 2, m - 0.5]) box(K, q, x, x + 0.1, g + 22.7, g + 22.85, -9.2, -6.6, '#eceeeb', true);
      const f = at(q, e, -deep), f2 = at(q, s0, -deep), v = plane(f, f2); for (const y of [14.6, 17.6]) for (const [x0, x1] of [[0.4, p * 0.4], [p * 0.52, p - 0.4]]) rect(K, v, x0, x1, g + y, g + y + 2, '#5f7f78', 0.03);
    }
    for (const d of [1.2]) { box(K, q, 0, q.L, g + DECK, g + DECK + 1, d, d + 0.04, '#a9bcbb', true); }
  };
  hus([30.8, -51.5], [30.8, -13.6], 5, 12); hus([44.5, -13.6], [88, -13.6], 6, 11);
}

function gallerian(B, K, T) {
  // Mot torget: glasfasaden, det mörkröda fönsterbandshuset och hörnet i öster
  const a = plane(P([82, -12.6]), P([106.5, -12.0])); rect(K, a, 0, a.L, g - 0.8, g + DECK, GL);
  for (let i = 0; i <= 9; i++) box(K, a, (a.L * i) / 9 - 0.06, (a.L * i) / 9 + 0.06, g - 0.8, g + DECK, 0, 0.2, '#c8cecd'); for (const y of [4.4, 9, 13.4]) box(K, a, 0, a.L, g + y, g + y + 0.5, 0, 0.3, '#e3e6e4');
  for (let i = 0; i < 9; i++) for (let f = 0; f < 3; f++) if (seed(i + f * 9, 5) < 0.45) box(K, a, (a.L * i) / 9 + 0.1, (a.L * (i + 1)) / 9 - 0.1, g + [0, 5, 9.6][f], g + [4.3, 8.9, 13.3][f], 0, seed(i, f) < 0.4 ? 0.9 : 0.04, GL2);
  T.push({ text: 'Gallerian', w: a, s: a.L * 0.8, y: g + 11.5, W: 5, H: 1.1, d: 1.0, col: '#eef1ef' });
  const RD = '#7d3a33', band = (p, q, y1, pitch, b, c, deep = 3) => ribbons(K, p, q, 4.4, y1, pitch, b, c, deep);
  const bot = (p, q) => { const w = plane(P(p), P(q)); rect(K, w, 0, w.L, g - 0.8, g + 4.4, '#2b363a'); const n = Math.round(w.L / 3.4); for (let i = 0; i <= n; i++) box(K, w, (w.L * i) / n - 0.08, (w.L * i) / n + 0.08, g - 0.8, g + 4.4, 0, 0.12, '#a9b0b0'); box(K, w, 0, w.L, g + 4.1, g + 4.6, 0, 0.5, '#d9dcda'); return w; };
  band([106.5, -12], [146.5, -11.1], DECK, 3.2, 1.7, RD); bot([106.5, -12], [146.5, -11.1]); band([146.5, -11.1], [150.7, -10.5], DECK, 3.2, 0.4, WH); bot([146.5, -11.1], [150.7, -10.5]);
  // Östra sidan: glasband, butiksskylt och rosa puts
  ribbons(K, [150.7, -10.5], [150.1, -46], 4.4, DECK, 4.8, 1.4, '#e1e3e0'); bot([150.7, -10.5], [150.1, -46]);
  { const w = new Wall(B, P([150.1, -46]), P([149.5, -67]), g - 0.8, g + DECK, '#c9aea3'); for (const [s, y] of [[4, 7.5], [13, 9.6]]) w.win(s, g + y, 2, 1.2, { frame: '#4b5052', cols: [0.5], rows: [] }); w.band(g + DECK - 0.2, 0.4, 0.2, WH); w.done(); }
  // Däcket
  flat(K, 28.8, 117, -82, -12, DECK, '#77766f'); flat(K, 117, 150, -67, -12, DECK, '#77766f'); for (const [p, q] of [[[117, -67], [117, -82]], [[149.6, -67], [117, -67]]]) { const w = plane(P(p), P(q)); box(K, w, 0, w.L, g - 0.8, g + DECK + 1, -0.3, 0, '#c9c4ba', true); } for (const [v, u0, u1] of [[-29.5, 47, 88], [-50.5, 46, 64]]) block(K, F, u0, u1, v - 1, v + 1, DECK, DECK + 0.9, '#3f5a2b');
  // De mörka trähusen med sedumtak: två längor i vinkel, den södra svävar ut över däcket
  const mork = (u0, u1, v0, v1, h0, h1, sides, c = DK) => {
    const q = [[[u0, v0], [u0, v1]], [[u0, v1], [u1, v1]], [[u1, v1], [u1, v0]], [[u1, v0], [u0, v0]]];
    q.forEach(([a, b], i) => { const w = plane(P(a), P(b)); rect(K, w, 0, w.L, g + h0, g + h1, c); if (!sides[i]) return; const n = Math.max(1, Math.floor(w.L / 4.2)); for (let k = 0; k < n; k++) for (let y = h0 + 0.7; y + 2 < h1; y += 3.2) { const s = (w.L * (k + 0.5)) / n + (seed(k, y + i) - 0.5) * 1.2; box(K, w, s - 1.1, s + 1.1, g + y, g + y + 1.9, 0, 0.05, '#a98c66'); rect(K, w, s - 1, s - 0.04, g + y + 0.1, g + y + 1.8, GL, 0.06); rect(K, w, s + 0.04, s + 1, g + y + 0.1, g + y + 1.8, GL, 0.06); } box(K, w, 0, w.L, g + h1 - 0.1, g + h1 + 0.35, -0.3, 0.1, '#25282a', true); });
    flat(K, u0, u1, v0, v1, h1, SED); K.quad(F(u0, v0, h0), F(u1, v0, h0), F(u1, v1, h0), F(u0, v1, h0), '#8b7558'); for (let i = 0; i < 4; i++) { const u = u0 + (u1 - u0) * (u1 - u0 > v1 - v0 ? (i + 0.5) / 4 : 0.5), v = v0 + (v1 - v0) * (u1 - u0 > v1 - v0 ? 0.5 : (i + 0.5) / 4); block(K, F, u - 0.6, u + 0.6, v - 1.1, v + 1.1, h1, h1 + 0.9, '#2a2d2f'); }
  };
  mork(100.5, 113, -66, -14.5, 18.4, 27, [1, 1, 1, 0]); mork(113, 148.5, -67, -54.5, DECK, 27, [0, 1, 1, 1]); mork(137, 148.5, -54.5, -37, DECK, 24, [1, 1, 1, 0], TRA); mork(113, 148.5, -30.5, -16, DECK, 21, [0, 1, 1, 1], TRA);
  for (let v = -62; v <= -17; v += 7.5) for (const u of [101.2, 112.3]) block(K, F, u - 0.2, u + 0.2, v - 0.2, v + 0.2, DECK, 18.4, '#3a3d3f'); block(K, F, 103, 110.5, -60, -28, DECK, 18.4, '#59605f');
  flat(K, 113.2, 136.8, -54.3, -30.7, DECK + 0.1, '#a07e55');
  // Runda trähuset: åttformad fasad av stående brädor
  const form = Array.from({ length: 48 }, (_, i) => { const t = (Math.PI * 2 * i) / 48, c = Math.cos(t), u = 70 + 21 * c, r = 4.4 + 4 * c * c; return [u, -41 + Math.sign(Math.sin(t) || 1) * Math.min(1, Math.sqrt(Math.abs(Math.sin(t))) * 1.02) * r]; });
  form.forEach((a, i) => { const b = form[(i + 1) % 48], w = plane(P(b), P(a)); if (w.L < 0.01) return; rect(K, w, 0, w.L, g + DECK, g + 19.8, i % 2 ? '#6b5442' : '#78604b'); for (let s = 0.2; s < w.L; s += 0.6) box(K, w, s, s + 0.1, g + DECK, g + 20.1, 0, 0.08, '#57442f'); });
  for (let i = 0; i < 48; i++) { const a = form[i], b = form[(i + 1) % 48]; K.quad(F(70, -41, 19.5), F(...b, 19.5), F(...a, 19.5), F(...a, 19.5), '#5f6263'); } block(K, F, 62.5, 66.5, -43, -39.5, 19.5, 23.6, WH); block(K, F, 62.4, 66.6, -43.1, -39.4, 23.6, 24.6, '#2c2f31');
  // Glaskupolen
  { const [x, , z] = F(89, -63), pr = [[6.2, 0], [5.9, 2.2], [5.2, 4.4], [4.9, 5], [3, 5.7], [0.01, 5.9]]; lathe(K, x, z, g + DECK, pr, ['#7c979b', '#8ba4a7', '#dfe3e1', '#5a7378', '#536b70'], 24); for (let i = 0; i < 24; i++) { const t = (Math.PI * 2 * i) / 24, q = ([r, h]) => [x + Math.sin(t) * (r + 0.03), g + DECK + h, z + Math.cos(t) * (r + 0.03)]; for (let k = 1; k < pr.length; k++) K.beam(q(pr[k - 1]), q(pr[k]), 0.12, 0.08, '#e3e6e4'); } }
}

function norra(B, R, K, T) {
  // Mot norr: mörkröda band, skyltfönster i gatuplan, vitt teknikhus på taket
  const RD = '#74332d'; ribbons(K, [117, -95.7], [65.5, -95.7], 4.4, 23, 3.7, 1.5, RD, 2.4, 0.3); ribbons(K, [117, -82], [117, -95.7], 4.4, 23, 3.7, 1.5, RD, 2.4, 0.3);
  const w = plane(P([117, -95.7]), P([65.5, -95.7])); rect(K, w, 0, w.L, g - 1, g + 4.4, '#2b363a'); for (let i = 0; i <= 15; i++) box(K, w, (w.L * i) / 15 - 0.08, (w.L * i) / 15 + 0.08, g - 1, g + 4.4, 0, 0.12, '#a9b0b0'); box(K, w, 0, w.L, g + 12.2, g + 12.7, 0, 0.9, '#b06a42');
  rect(K, plane(P([117, -82]), P([117, -95.7])), 0, 13.7, g - 1, g + 4.4, '#8f8d88');
  // Baksidan mot däcket, vita plåtkassetter med små fönster
  const b = new Wall(B, P([65.5, -82]), P([117, -82]), g + DECK, g + 23, WH); for (let i = 0; i < 24; i++) for (const y of [15.6, 19.4]) b.win(1.6 + i * 2.1, g + y, 1.2, 1.2, { frame: '#5a6063', cols: [0.5], rows: [], rev: WH }); b.done();
  flat(K, 65.5, 117, -95.7, -82, 23.2, TAK); block(K, F, 68, 97, -90.5, -84.5, 23.2, 28.2, '#e1e4e2'); flat(K, 68.3, 96.7, -90.2, -84.8, 28.25, '#4b4e50'); block(K, F, 98, 112, -90, -84.5, 23.2, 26, '#e1e4e2'); flat(K, 98.2, 111.8, -89.8, -84.7, 26.05, '#4b4e50');
  // Stenhuset i nordöstra hörnet med svart skiffertak, och den låga delen bakom
  const E = 8.6, o = { trim: '#cfcabd', frame: '#4d4f4c', rows: [0.65], tw: 0.2 };
  for (const [a, c] of [[[149.2, -72], [149.2, -95]], [[149.2, -95], [121, -95]], [[121, -95], [121, -72]], [[121, -72], [149.2, -72]]]) { const q = new Wall(B, P(a), P(c), g - 0.8, g + E, [[g + 1, '#8d8a84'], [999, '#c8c1b1']]), n = Math.round(q.L / 3.1); for (let i = 0; i < n; i++) { const s = (q.L * (i + 0.5)) / n; q.win(s, g + 1.4, 1.3, 2.2, { ...o, arch: 0.35 }); q.win(s, g + 5.2, 1.2, 1.9, o); } q.band(g + 4.5, 0.2, 0.08, '#b3ac9c'); q.band(g + E - 0.35, 0.35, 0.3, '#b3ac9c'); q.done(); }
  hipRoof(R, F, 121, 149.2, -95, -72, E, 13.6, 'u', 9, 9, '#33373a', 0.4);
  { const q = plane(P([150, -67]), P([150, -72])); rect(K, q, 0, q.L, g - 0.8, g + 4, GL); block(K, F, 117, 149.9, -71.9, -67, -0.6, 4.1, '#b9b6ae'); block(K, F, 117, 121, -95, -67, -0.6, 8, '#b9b6ae'); }
  void T;
}

export function utopia(B, R, K, T) { hotell(K, T); tegeldelen(B, K, T); gallerian(B, K, T); norra(B, R, K, T); }
