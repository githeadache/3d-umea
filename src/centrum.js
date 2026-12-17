import * as THREE from 'three';
import { Build } from './station.js';
import { surfaceAt } from './terrain.js';
import { plane, rect, box, Roof, geo, material } from './torget.js';
import { utopia, prepUtopia } from './utopia.js';
import { Wall, lathe, stepGable, frame, slope, hipRoof, cross, block, chimney, at, label } from './centrum-delar.js';

// Husen runt Rådhustorget, ritade för hand efter kommunens snedbilder (2019), laserdata och foton på Wikimedia Commons:
// Rådhuset, Stora Hotellet, tegelhusen väster om torget, gavelhuset, gröna trähuset och gula mansardhuset på torgets
// norra sida samt paviljongen på torget. Höjder i meter över b.g, plan i kvarterens egna axlar (u, v).
const A = 0.9345, S = 0.356;
const YELLOW = [[-46.8, -12.55], [-8.4, -12.55], [-6.2, -14.8], [-6.2, -54.3], [-17.7, -54.3], [-17.7, -24.4], [-46.8, -24.4]].map(([u, v]) => [A * u - S * v, S * u + A * v]);
const PARK = [[-24, -14], [24, -14], [28, 41], [-28, 41]].map(([u, v]) => [A * (u + 11.1) - S * (v + 53.5), S * (u + 11.1) + A * (v + 53.5)]); // Rådhuset och gräsytorna söder om det (laserträffar på gavlarna hade tolkats som träd)
// Punkter inne i husen som ritas här
const OWN = [[-25, 58], [-100, 121], [-64, 30], [-50, 0], [-67, -45], [-48, -37], [34, 35]], NAME = 'Gula huset vid torget';
const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

// Körs innan husen byggs: märker husen som egna och lägger till det gula huset, som saknas i kartdatan
export function prepCentrum(data) {
  if (data.buildings.some((b) => b.n === NAME)) return;
  for (const b of data.buildings) if (OWN.some(([x, z]) => Math.abs(b.r[0][0] - x) < 80 && inRing(x, z, b.r))) b.own = 1;
  // Den enkla tornkonen på Rådhuset ersätts av lanterninen
  for (const b of data.buildings) if (b.n === 'Rådhuset (torn)') b.own = 1;
  prepUtopia(data);
  // Husen på torgets östra sida: tegel och rött tegeltak enligt snedbilderna, inte grått
  for (const b of data.buildings) if (b.n === 'Åhlénshuset' && (b.k0 === '711,484' || b.k0 === '435,887')) Object.assign(b, { wc: b.k0 === '711,484' ? '#9a8074' : '#957d72', rc: '#b5624a', wm: 1 });
  // Takfallen på de två längorna, lutning 0,57 mot nocken (räknat från husets första hörn)
  const k = 0.57, c = (q) => q.flatMap(([u, v]) => [A * u - S * v, S * u + A * v]), rp = [
    { c: c([[-46.8, -24.4], [-12, -24.4], [-12, -12.55], [-46.8, -12.55]]), q: [[S * k, -A * k, 10], [-S * k, A * k, 16.8]] },
    { c: c([[-17.7, -54.3], [-6.2, -54.3], [-6.2, -12.55], [-17.7, -12.55]]), q: [[-A * k, -S * k, 33.2], [A * k, S * k, -6.4]] }];
  data.buildings.push({ rp, r: YELLOW, b: 0, e: 10.4, t: 13.4, g: 10, wc: '#e2cfa4', rc: '#b9c0c6', c: 1, own: 1, n: NAME });
  const t = data.trees || [], out = [];
  for (let i = 0; i < t.length; i += 4) if (!inRing(t[i], t[i + 1], YELLOW) && !inRing(t[i], t[i + 1], PARK)) out.push(t[i], t[i + 1], t[i + 2], t[i + 3]);
  data.trees = out;
}

// ---------- Rådhuset (1890-talet): rött tegel, trappgavlar, koppartorn och lanternin ----------
const BALL = [[0.35, 0], [0.42, 0.3], [0.3, 0.6], [0.4, 0.9], [0.02, 1.25]];
function radhuset(B, R, K, T) {
  const F = frame(10.5, 11.1, 53.5), g = F.g, BR = '#a5553d', SO = '#b7b4ac', TR = '#d9d2c0', RF = '#2c3034', CU = '#6d9484', CU2 = '#5c8475', DK = '#2b3532', GL = '#38464e', E = 10.1;
  const zones = [[g + 1.8, SO], [999, BR]], wall = (a, b, top = g + E) => new Wall(B, F.p(...a), F.p(...b), g - 0.6, top, zones);
  const W = { trim: TR, frame: '#4b4a44', t: 0.08, tw: 0.2 };
  const two = (w, s, ww = 1.75) => { w.win(s, g + 2.35, ww, 2.3, W); w.win(s, g + 6.35, ww, 2.75, W); w.win(s, g + 0.45, 1.1, 0.8, { frame: '#3b3d3e', rows: [], sill: null }); };
  const belt = (w) => { w.band(g + 1.7, 0.16, 0.08, '#c6c3ba'); w.band(g + 5.45, 0.26, 0.09, TR); w.band(g + E - 0.45, 0.2, 0.1, '#8f4733'); w.band(g + E - 0.25, 0.25, 0.22, TR); };
  // Flyglarnas gavlar mot torget och sidorna in mot förgården
  for (const [a, b] of [[[20.6, -12], [9.4, -12]], [[-10.4, -12], [-20.6, -12]]]) { const w = wall(a, b); two(w, w.L * 0.24); two(w, w.L * 0.76); belt(w); w.done(); }
  for (const [a, b] of [[[9.4, -12], [9.4, -5.2]], [[-10.4, -5.2], [-10.4, -12]]]) { const w = wall(a, b), s = a[1] < b[1] ? 2 : 4.8; w.win(s, g + 6.35, 1.2, 2.6, W); w.win(s, g + 2.35, 1.2, 2.2, W); belt(w); w.done(); }
  // Mittpartiet mot torget med trappgavel, klocka och portal
  {
    const w = wall([9.4, -5.2], [-10.4, -5.2]), c = 9.9, P = w.w.P;
    for (const s of [c - 4.6, c + 4.6]) { w.win(s, g + 2.5, 1.8, 2.3, W); w.win(s, g + 6.3, 1.9, 2.5, W); }
    w.win(c, g + 6.3, 2.9, 2.5, { ...W, cols: [0.33, 0.67] });
    w.win(c, g + 1.5, 1.7, 3.0, { arch: 0.85, trim: TR, frame: '#7a4f2a', cols: [0.5], rows: [0.66], tw: 0.5, sill: null });
    box(B, w.w, c - 1.7, c + 1.7, g + 4.9, g + 5.25, 0, 0.5, TR); B.quad(P(c - 1.7, g + 5.25, 0.4), P(c + 1.7, g + 5.25, 0.4), P(c, g + 6.05, 0.4), P(c, g + 6.05, 0.4), TR);
    for (const k of [-1, 1]) box(B, w.w, c + k * 1.45 - 0.22, c + k * 1.45 + 0.22, g + 1.5, g + 4.9, 0, 0.4, TR);
    for (let i = 0; i < 5; i++) box(B, w.w, c - 1.9 - i * 0.12, c + 1.9 + i * 0.12, g - 0.4, g + 1.5 - i * 0.3, 0, 0.9 + i * 0.4, '#c9c6bf');
    belt(w); w.done();
    stepGable(B, w.w, c, g + E, [[2.7, g + 11.6], [2.1, g + 12.9], [1.45, g + 14.2], [0.75, g + 15.4]], BR, TR); lathe(B, ...at(w.w, c, -0.25), g + 15.6, BALL, TR, 8);
    T.push({ w: w.w, s: c, y: g + 12.6, r: 0.85 }); box(B, w.w, c - 0.55, c + 0.55, g + 10.5, g + 11.5, 0.03, 0.1, TR); rect(B, w.w, c - 0.42, c + 0.42, g + 10.6, g + 11.4, '#33414a', 0.11);
    cross(R, F, 'v', -0.5, 2.6, -5.2, 2, E, 14.2, RF);
  }
  // Runda torn i innerhörnen med gröna kupoler
  for (const u of [-9.2, 8.2]) {
    const [x, , z] = F(u, -5.9), r = 2.15;
    lathe(B, x, z, g, [[r + 0.08, -0.6], [r + 0.08, 1.8], [r, 1.85], [r, 5.45], [r + 0.1, 5.5], [r + 0.1, 5.7], [r, 5.75], [r, 10.4], [r + 0.15, 10.5], [r + 0.15, 11.2], [r + 0.35, 11.35]], [SO, SO, BR, BR, TR, BR, BR, BR, TR, TR], 18);
    lathe(K, x, z, g + 11.3, [[r + 0.4, 0], [r + 0.2, 0.5], [r + 0.15, 1.1], [r - 0.2, 1.9], [r - 0.8, 2.6], [0.5, 3.1], [0.25, 3.4], [0.35, 3.7], [0.12, 4.0], [0.03, 6.2]], CU, 18);
    for (const [k, y, h] of [[0, 2.4, 1.5], [0, 6.4, 1.7], [1, 6.4, 1.7], [-1, 6.4, 1.7]]) { const t = Math.PI - 0.364 + k * 0.8, n = [Math.sin(t), Math.cos(t)], q = [x + n[0] * r, z + n[1] * r], w = plane([q[0] - n[1] * 0.42, q[1] + n[0] * 0.42], [q[0] + n[1] * 0.42, q[1] - n[0] * 0.42]); box(B, w, 0, 0.84, g + y - 0.12, g + y + h + 0.15, -0.3, 0.03, TR); rect(B, w, 0.12, 0.72, g + y, g + y + h, GL, 0.05); }
  }
  // Västra långsidan med trappgavel, östra utan
  {
    const w = wall([-20.6, -12], [-20.6, 10]), c = 11.2; two(w, 3.5, 1.9); two(w, 18, 1.9); for (const s of [c - 2.2, c + 2.2]) w.win(s, g + 6.2, 2.3, 2.9, W); for (const s of [c - 2.4, c, c + 2.4]) w.win(s, g + 2.35, 2, 2.3, W);
    belt(w); w.done(); stepGable(B, w.w, c, g + E, [[4.1, g + 11.3], [3.2, g + 12.5], [2.3, g + 13.7], [1.4, g + 14.8], [0.6, g + 15.5]], BR, TR); lathe(B, ...at(w.w, c, -0.25), g + 15.7, BALL, TR, 8);
    box(B, w.w, c - 3.4, c + 3.4, g + 10.9, g + 11.05, 0, 0.08, TR); box(B, w.w, c - 0.8, c + 0.8, g + 11, g + 13, 0.03, 0.09, TR); rect(B, w.w, c - 0.62, c + 0.62, g + 10.95, g + 12.85, BR, 0.1); box(B, w.w, c - 0.4, c + 0.4, g + 6.6, g + 9.2, 0, 0.35, TR);
    cross(R, F, 'u', -0.8, 4, -20.6, -15.5, E, 14.6, RF);
  }
  { const w = wall([20.6, 10], [20.6, -12]); for (const s of [3.4, 7.6, 11, 14.4, 18.6]) two(w, s, 1.8); belt(w); w.done(); }
  // Parksidan: flyglar, framskjutande mittparti med klockgavel och stenbalkong
  for (const k of [-1, 1]) {
    const w = k < 0 ? wall([-18.6, 11.8], [-8.4, 11.8]) : wall([8.4, 11.8], [18.6, 11.8]), q = (s) => (k < 0 ? s : w.L - s);
    two(w, q(1.6), 0.95); two(w, q(4.6), 1.9); two(w, q(7.6), 1.9); belt(w); w.done();
    (k < 0 ? wall([-8.4, 11.8], [-8.4, 14.1], g + 12.3) : wall([8.4, 14.1], [8.4, 11.8], g + 12.3)).done();
  }
  {
    const w = wall([-8.4, 14.1], [8.4, 14.1], g + 12.3), c = 8.4, b = w.w.P;
    for (const s of [c - 5.4, c + 5.4]) { w.win(s, g + 2.4, 2.4, 2.2, W); w.win(s, g + 6.3, 2.7, 3.3, { ...W, rows: [0.6] }); lathe(B, ...at(w.w, s, 0.05), g + 10.1, [[0.2, 0], [0.22, 0.2], [0.1, 0.5], [0.02, 0.7]], TR, 6); }
    w.win(c, g + 6, 4, 3.6, { ...W, cols: [0.33, 0.67], rows: [0.58], tw: 0.26 }); w.hole(c - 1.1, c + 1.1, g + 1.5, g + 4.6); rect(B, w.w, c - 1.1, c + 1.1, g + 1.5, g + 4.6, '#2a2f30', -0.3);
    w.band(g + 1.7, 0.16, 0.08, '#c6c3ba'); w.band(g + 5.45, 0.26, 0.09, TR);
    for (const [p, q] of [[0, c - 4.1], [c + 4.1, w.L]]) { w.band(g + 11.5, 0.5, 0.14, TR, p, q); w.band(g + 12, 0.35, 0.4, TR, p, q); }
    w.done();
    stepGable(B, w.w, c, g + 12.3, [[4.1, g + 13.8], [3.4, g + 15], [2.6, g + 16.2], [1.8, g + 17.4], [1, g + 18.4], [0.45, g + 19.2]], BR, TR); lathe(B, ...at(w.w, c, -0.25), g + 19.4, [[0.35, 0], [0.5, 0.4], [0.02, 0.95]], TR, 8);
    box(B, w.w, c - 1.35, c + 1.35, g + 12.2, g + 15, 0.03, 0.2, TR); B.quad(b(c - 1.6, g + 15, 0.22), b(c + 1.6, g + 15, 0.22), b(c, g + 16.1, 0.22), b(c, g + 16.1, 0.22), TR); T.push({ w: w.w, s: c, y: g + 13.6, r: 1.0, d: 0.23 });
    for (const k of [-1, 1]) box(B, w.w, c + k * 2.6 - 0.12, c + k * 2.6 + 0.12, g + 10.6, g + 11.7, 0.02, 0.08, '#2e3030');
    // Balkongen: stenpelare med valv på tre sidor, balustrad och trappa
    const ring = [[c - 3, 0], [c - 2, 3.1], [c + 2, 3.1], [c + 3, 0]], y1 = g + 5.5;
    for (let i = 0; i < 3; i++) {
      const v = plane(at(w.w, ...ring[i]), at(w.w, ...ring[i + 1])), L = v.L, r = L / 2 - 0.3, ah = Math.min(1.5, r), N = 8, t = (n) => 0.3 + ((L - 0.6) * n) / N, h = (n) => g + 3.2 + ah * Math.sqrt(Math.max(0, 1 - ((t(n) - L / 2) / r) ** 2));
      for (const s of [0, L - 0.3]) box(B, v, s, s + 0.3, g - 0.4, y1, -0.5, 0, SO, true);
      for (let j = 0; j < N; j++) { const p = t(j), q = t(j + 1); B.quad(v.P(p, h(j), 0), v.P(q, h(j + 1), 0), v.P(q, y1, 0), v.P(p, y1, 0), SO); B.quad(v.P(q, h(j + 1), -0.4), v.P(p, h(j), -0.4), v.P(p, y1, -0.4), v.P(q, y1, -0.4), SO); B.quad(v.P(p, h(j), -0.4), v.P(q, h(j + 1), -0.4), v.P(q, h(j + 1), 0), v.P(p, h(j), 0), '#9d9a92'); }
      box(B, v, -0.1, L + 0.1, y1, y1 + 0.3, -0.6, 0.2, TR, true); for (let s = 0.2; s < L; s += 0.42) box(B, v, s - 0.07, s + 0.07, y1 + 0.3, y1 + 1, -0.25, -0.1, SO, true); box(B, v, -0.05, L + 0.05, y1 + 1, y1 + 1.18, -0.35, 0.05, TR, true);
    }
    B.quad(b(c - 3, y1 + 0.3, 0), b(c - 2, y1 + 0.3, 3.1), b(c + 2, y1 + 0.3, 3.1), b(c + 3, y1 + 0.3, 0), '#a7a59e'); B.quad(b(c + 3, y1, 0), b(c + 2, y1, 3.1), b(c - 2, y1, 3.1), b(c - 3, y1, 0), '#8f8d86');
    for (let i = 0; i < 6; i++) box(B, w.w, c - 1.6, c + 1.6, g - 0.5, g + 1.2 - i * 0.2, 0, 3 + i * 0.32, '#bdbab2');
    // Småtornen på mittpartiets hörn
    for (const s of [0, w.L]) { const [x, z] = at(w.w, s, 0); lathe(B, x, z, g, [[0.05, 9.4], [0.45, 10.2], [0.75, 10.8], [0.75, 11.1], [0.6, 11.15], [0.6, 14.1], [0.8, 14.3], [0.8, 14.6]], [TR, TR, TR, BR, BR, TR, TR], 10); lathe(K, x, z, g + 14.6, [[0.85, 0], [0.5, 0.5], [0.3, 1.8], [0.12, 3.2], [0.2, 3.4], [0.04, 3.6], [0.03, 5]], CU2, 10); }
  }
  // Hörntornen mot parken: grön lökkupol i väster, mörk spetsig huv i öster
  for (const k of [-1, 1]) {
    const [x, , z] = F(k * 19.7, 10.9), r = 2.05, t = Math.PI / 8 - 0.364, ap = r * Math.cos(Math.PI / 8);
    lathe(B, x, z, g, [[r + 0.1, -0.6], [r + 0.1, 1.8], [r, 1.85], [r, 5.4], [r + 0.2, 5.5], [r + 0.2, 5.8], [r, 5.9], [r, 9.9], [r + 0.3, 10.1], [r + 0.3, 10.5]], [SO, SO, BR, TR, TR, TR, BR, TR, TR], 8, t);
    for (let i = 0; i < 8; i++) {
      const q = t + (Math.PI * (2 * i + 1)) / 8, n = [Math.sin(q), Math.cos(q)]; if ((n[0] * A + n[1] * S) * k < -0.3 || -n[0] * S + n[1] * A < -0.5) continue;
      const m = [x + n[0] * ap, z + n[1] * ap], w = plane([m[0] - n[1] * 0.5, m[1] + n[0] * 0.5], [m[0] + n[1] * 0.5, m[1] - n[0] * 0.5]);
      for (const [y, h] of [[6.3, 2.9], [2.4, 2.3]]) { box(B, w, 0.02, 0.98, g + y - 0.15, g + y + h + 0.2, 0, 0.07, TR); rect(B, w, 0.16, 0.84, g + y, g + y + h, GL, 0.08); box(B, w, 0.47, 0.53, g + y, g + y + h, 0.07, 0.1, '#4b4a44'); }
    }
    if (k < 0) lathe(K, x, z, g + 10.5, [[r + 0.45, 0], [r + 0.25, 0.5], [r + 0.2, 1.2], [r - 0.3, 2.2], [r - 1, 3], [0.75, 3.4], [0.6, 3.6], [0.6, 4.8], [0.8, 4.95], [0.35, 5.7], [0.15, 6.3], [0.04, 6.5], [0.03, 8.6]], CU, 8, t);
    else lathe(K, x, z, g + 10.5, [[r + 0.5, 0], [r - 0.2, 0.6], [1.2, 1.7], [0.75, 3], [0.5, 4.6], [0.6, 4.8], [0.15, 5.6], [0.03, 7.4]], DK, 8, t);
  }
  // Taken: två flyglar, ett lägre mellantak och den branta mittpyramiden med plattform
  for (const [a, b] of [[-20.6, -10.4], [9.4, 20.6]]) hipRoof(R, F, a, b, -12, 11.8, E, 15.1, 'v', 5.3, 5.3, RF);
  slope(R, F, [-15.5, -5.5, E], [15, -5.5, E], [15, 3.4, 14.9], [-15.5, 3.4, 14.9], [0, 1, -1], RF); slope(R, F, [-15.5, 12.1, E], [15, 12.1, E], [15, 7.6, 14.9], [-15.5, 7.6, 14.9], [0, 1, 1], RF); slope(R, F, [-15.5, 3.4, 14.9], [15, 3.4, 14.9], [15, 7.6, 14.9], [-15.5, 7.6, 14.9], [0, 1, 0], RF);
  {
    const r = [[[-2.6, 3.4], [2.6, 3.4], [2.6, 8.6], [-2.6, 8.6], 21], [[-5.6, 0], [5.6, 0], [5.6, 11.6], [-5.6, 11.6], 15.6], [[-8.6, -3], [8.6, -3], [8.6, 14.3], [-8.6, 14.3], 12.4]], N = [[0, 0.6, -1], [1, 0.6, 0], [0, 0.6, 1], [-1, 0.6, 0]];
    for (let i = 1; i < 3; i++) for (let k = 0; k < 4; k++) { const n = (k + 1) % 4, o = r[i], q = r[i - 1]; slope(R, F, [...o[k], o[4]], [...o[n], o[4]], [...q[n], q[4]], [...q[k], q[4]], N[k], RF); }
    cross(R, F, 'v', 0, 3.6, 14.1, 8, 12.8, 17.6, RF); block(B, F, -2.8, 2.8, 3.2, 8.8, 20.9, 21.25, '#7d5f4c');
    for (const [a, b] of [[[-2.7, 8.7], [2.7, 8.7]], [[2.7, 8.7], [2.7, 3.3]], [[2.7, 3.3], [-2.7, 3.3]], [[-2.7, 3.3], [-2.7, 8.7]]]) { const w = plane(F.p(...a), F.p(...b)); for (const y of [21.7, 22.2]) box(K, w, 0, w.L, g + y, g + y + 0.07, -0.03, 0.03, DK, true); for (let s = 0; s <= w.L; s += 0.9) box(K, w, s - 0.03, s + 0.03, g + 21.2, g + 22.25, -0.03, 0.03, DK, true); }
    const [x, , z] = F(0, 6); for (let i = 0; i < 8; i++) { const q = (Math.PI * i) / 4; lathe(K, x + Math.sin(q) * 1.15, z + Math.cos(q) * 1.15, g + 21.2, [[0.2, 0], [0.13, 0.4], [0.13, 2.6], [0.22, 2.8]], DK, 6); }
    lathe(K, x, z, g + 24, [[0.2, -0.05], [1.6, -0.05], [1.6, 0.25], [1.35, 0.4], [1.45, 1], [1.1, 1.6], [0.7, 1.9], [0.6, 2.1], [0.6, 2.8], [0.85, 2.9], [0.55, 3.4], [0.3, 3.8], [0.35, 4.2], [0.1, 4.7], [0.04, 5], [0.03, 8]], DK, 8); block(K, F, -0.45, 0.45, 5.98, 6.02, 31.2, 31.6, DK);
  }
  for (const [u, v, h] of [[-15.5, -5.6, 17.2], [-15.5, 4.8, 17], [14.8, -5.6, 17.2], [14.8, 4.8, 17], [-9.6, 2.2, 17.4], [9, 2.2, 17.4]]) chimney(B, F, u, v, 13.5, h, BR, TR, 0.85, 0.6);
}

// De klotklippta lindarna i Rådhusparken
function lindar(B, R, K) {
  const F = frame(0, 11.1, 53.5);
  for (const v of [23.5, 34.5]) for (const u of [-20, -4.6, 4.6, 20]) {
    const [x, , z] = F(u, v), y = surfaceAt(x, z), n = 9, r = 2.6;
    lathe(K, x, z, y, [[0.2, -0.2], [0.15, 1.2]], '#5b4a39', 6);
    lathe(K, x, z, y + 3.2, Array.from({ length: n + 1 }, (_, i) => { const t = (Math.PI * i) / n; return [Math.sin(t) * r * (1 + 0.03 * Math.sin(i * 5 + u)) + 0.0005, -Math.cos(t) * r * 0.95]; }), Array.from({ length: n }, (_, i) => ['#2f4a20', '#3a5a26', '#43662b', '#4b7030'][Math.min(3, Math.floor((i * 4) / n))]), 14, u);
  }
}

// ---------- Stora Hotellet (1895): gul puts, röda tegelband, gavlar med spiror ----------
function storaHotellet(B, R, K, T) {
  const F = frame(8.2, -60, 125, 0.936, 0.352), g = F.g, BR = '#9a4f3a', PU = '#dcc48c', RF = '#4c6a58', DK = '#2a2f2e', FR = '#5d4034', E = 14;
  const zones = [[g + 5.2, BR], [999, PU]], win = { trim: BR, frame: FR, tw: 0.2, rows: [0.66] };
  const spire = (x, z, y) => { lathe(B, x, z, y, [[0.55, -1.2], [0.45, 0], [0.7, 0.15], [0.7, 0.5]], [BR, BR, '#c9c3b4'], 4, 0.4); lathe(K, x, z, y + 0.5, [[0.4, 0], [0.1, 0.5], [0.16, 0.9], [0.05, 1.1], [0.14, 1.6], [0.03, 1.9], [0.02, 3.4]], DK, 6); };
  // cols = [[s, 1 = enkelt fönster / 2 = brett under rundbåge]], gables = [[mitt, halvbredd, topp]], pil = tegelpilastrar, door = portar
  const facade = (a, b, cols, gables, pil, door = []) => {
    const G = (s) => gables.find((q) => Math.abs(s - q[0]) <= q[1]), top = (s) => { const q = G(s); return q ? Math.max(g + E, g + q[2] - ((q[2] - E + 0.8) * Math.abs(s - q[0])) / q[1]) : g + E; };
    const w = new Wall(B, F.p(...a), F.p(...b), g - 2, top, zones, gables.flatMap((q) => { const k = (q[1] * (q[2] - E)) / (q[2] - E + 0.8); return [q[0] - k, q[0], q[0] + k]; }));
    for (const [s, t] of cols) {
      const x = t === 2 ? 1.9 : 1.25, dr = door.includes(s), q = G(s);
      w.win(s, g + (dr ? 1.3 : 2.6), dr ? 1.7 : x * 0.95, dr ? 3.3 : 1.9, { arch: dr ? 0.85 : 0.3, trim: dr ? '#b98a76' : '#7d3b2b', frame: dr ? '#6b4a30' : '#3d4a44', rows: dr ? [0.7] : [], tw: dr ? 0.4 : 0.14 });
      w.win(s, g + 6.1, x, 2.35, { ...win, arch: 0.6 }); w.win(s, g + 9.7, x, 2.1, { ...win, arch: t === 2 ? 0.9 : 0.22 });
      if (q && Math.abs(q[0] - s) < 0.3) w.win(s, g + (q[2] > 20 ? 14.6 : 13.6), q[2] > 20 ? 2.6 : 1.4, 1.6, { ...win, cols: q[2] > 20 ? [0.33, 0.67] : [0.5], arch: 0.25 });
    }
    for (const [y, h, d] of [[5, 0.28, 0.12], [5.6, 0.14, 0.07], [8, 0.14, 0.05], [9.1, 0.24, 0.09]]) w.band(g + y, h, d, BR);
    for (const y of [3.3, 4.4]) w.band(g + y, 0.1, 0.03, '#4b3530');
    for (const s of pil) w.pil(s, 0.85, g - 2, g + E + 0.2, 0.16, BR);
    // Tegelkornisch med tänder mellan gavlarna
    for (let s = 0.3; s < w.L; s += 0.6) if (!G(s)) box(B, w.w, s - 0.13, s + 0.13, g + 12.5, g + 13.2, 0, 0.16, '#86412f');
    let p = 0; for (const q of [...gables, [w.L + 1, 1]]) { if (q[0] - q[1] > p) { const e = Math.min(w.L, q[0] - q[1]); w.band(g + 13.2, 0.8, 0.3, BR, p, e); w.band(g + 12.2, 0.3, 0.1, BR, p, e); } p = q[0] + q[1]; }
    for (const [c, hw, t] of gables) {
      const y0 = g + E - 0.8, P = w.w.P;
      for (const k of [-1, 1]) { const u = [P(c + k * hw, y0 - 0.7, 0.22), P(c, g + t - 0.7, 0.22), P(c, g + t + 0.1, 0.22), P(c + k * hw, y0 + 0.1, 0.22)]; B.quad(...(k < 0 ? u : [u[1], u[0], u[3], u[2]]), BR); }
      spire(...at(w.w, c, -0.1), g + t + 0.1);
    }
    w.done();
  };
  // Norra fasaden (Storgatan), östra fasaden (parken) och det avskurna hörnet med entrén
  const c = 2.5, u1 = 17, v0 = -20.1, v1 = 27;
  facade([u1 - c, v0], [-22.2, v0], [[2.2, 2], [6.2, 1], [8.5, 1], [10.7, 1], [13.0, 1], [15.3, 1], [17.6, 1], [21.8, 2], [26.6, 1], [30.2, 1], [34.1, 1]], [[2.2, 2.4, 19.3], [21.8, 2.8, 19.3]], [0.35, 4.6, 19.0, 24.6, 28.4, 36.3]);
  facade([u1, v1], [u1, v0 + c], [[2.6, 2], [7.3, 1], [10.4, 1], [13.6, 1], [18.9, 1], [23, 2], [27.2, 1], [30.6, 1], [33.6, 1], [36.8, 1], [42.2, 2]], [[2.6, 2.4, 19.3], [23, 5.7, 22], [42.2, 2.4, 19.3]], [0.35, 5.1, 16.9, 20.7, 25.4, 29.0, 39.6, 44.2], [10.4, 33.6]);
  {
    const w = new Wall(B, F.p(u1, v0 + c), F.p(u1 - c, v0), g - 1, g + 15.6, zones), s = w.L / 2;
    w.win(s, g + 1.4, 1.9, 3.4, { arch: 0.5, trim: '#7d3b2b', frame: '#2b2f2d', rows: [0.75] }); w.win(s, g + 6.1, 1.6, 2.6, { ...win, arch: 0.5 }); w.win(s, g + 9.8, 1.6, 2.3, { ...win, arch: 0.25 }); w.win(s, g + 13.9, 1.9, 1.1, { frame: FR, rows: [] });
    w.band(g + 5, 0.3, 0.25, BR); w.band(g + 9.1, 0.24, 0.1, BR); w.band(g + 12.6, 0.9, 0.3, BR); w.done(); box(K, w.w, s - 1.6, s + 1.6, g + 4.95, g + 5.1, 0, 1, DK);
    slope(R, F, [u1 + 0.3, v0 + c, 15.6], [u1 - c, v0 - 0.3, 15.6], [u1 - 5.5, v0 + 5.5, 17.6], [u1 - 5.5, v0 + 5.5, 17.6], [1, 1, -1], RF);
    T.push({ text: 'Stora Hotellet', w: w.w, s, y: g + 5.6, W: 3.1, H: 0.8, d: 1.02, col: '#23282a' });
  }
  // Övriga sidor: putsade med enkla fönster
  const plain = (a, b, n) => { const w = new Wall(B, F.p(...a), F.p(...b), g - 2.2, g + E, zones); for (let i = 0; i < n; i++) for (const y of [2.4, 6.1, 9.7]) w.win((w.L * (i + 0.5)) / n, g + y, 1.15, 2, { ...win, arch: 0.2 }); w.band(g + 5, 0.25, 0.08, BR); w.band(g + 13.2, 0.8, 0.2, BR); w.done(); };
  for (const q of [[[-22.2, v0], [-22.2, -6.5], 0], [[-22.2, -6.5], [2, -6.5], 7], [[2, -6.5], [2, 1], 2], [[0, 1], [0, 8], 2], [[2, 8], [2, 18.5], 3], [[2, 18.5], [-16, 18.5], 5], [[-16, 18.5], [-16, v1], 2], [[-16, v1], [u1, v1], 9]]) plain(...q);
  hipRoof(R, F, -22.2, 13.5, v0, -6.5, E, 17.4, 'u', 0, 0, RF); hipRoof(R, F, 2, u1, v0 + 2.5, v1, E, 17.6, 'v', 0, 0, RF); hipRoof(R, F, -16, 13, 18.5, v1, E, 17.6, 'u', 4, 0, RF);
  for (const s of [2.2, 21.8]) cross(R, F, 'v', u1 - c - s, s < 5 ? 2.6 : 3, v0, v0 + 7, 13.1, 19.2, RF, 0.35);
  cross(R, F, 'u', v1 - 2.6, 2.6, u1, u1 - 8, 13.1, 19.2, RF, 0.35); cross(R, F, 'u', v1 - 42.2, 2.6, u1, u1 - 7, 13.1, 19.2, RF, 0.35); cross(R, F, 'u', v1 - 23, 5.9, u1, 0, 13.1, 21.9, RF, 0.35);
  { const w = new Wall(B, F.p(0, 1), F.p(0, 8), g + E, (s) => g + 21.9 - Math.abs(s - 3) * 1.5, PU, [3]); w.win(3, g + 15, 1.6, 2, { ...win, arch: 0.4 }); w.done(); }
  for (const [a, b, h, m] of [[[-22.2, v0], [-22.2, -6.5], 3.4, 6.8], [[2, v1], [u1, v1], 3.6, 7.5]]) new Wall(B, F.p(...a), F.p(...b), g + E, (s) => g + E + h * (1 - Math.abs(s - m) / m), PU, [m]).done();
  // Takkupor med rundade tak, skorstenar och gårdstornet
  const kupa = (p, q) => {
    const w = plane(F.p(...p), F.p(...q)), P = w.P, N = 8, h = (i) => [1.5 - 1.6 * Math.cos((Math.PI * i) / N), g + 15.6 + 0.8 * Math.sin((Math.PI * i) / N)];
    box(K, w, 0, 3, g + 14.2, g + 15.6, -3, 0, '#3f5a4b'); for (const s of [0.9, 2.1]) rect(K, w, s - 0.42, s + 0.42, g + 14.5, g + 15.6, '#3a474d', 0.03);
    for (let i = 0; i < N; i++) { const [s0, y0] = h(i), [s1, y1] = h(i + 1); K.quad(P(s0, y0, 0.12), P(s1, y1, 0.12), P(s1, y1, -3), P(s0, y0, -3), RF); K.quad(P(s0, g + 15.6, 0.02), P(s1, g + 15.6, 0.02), P(s1, y1, 0.02), P(s0, y0, 0.02), '#3f5a4b'); }
  };
  for (const u of [u1 - c - 8.6, u1 - c - 30.5]) kupa([u + 1.5, v0 + 1.2], [u - 1.5, v0 + 1.2]); for (const v of [v1 - 9, v1 - 13.4, v1 - 31.2, v1 - 35.4]) kupa([u1 - 1.2, v + 1.5], [u1 - 1.2, v - 1.5]);
  for (const [u, v] of [[0, -13.3], [-11, -13.3], [9.5, -4], [9.5, 11.5], [4, 13], [-6, 22.8]]) chimney(B, F, u, v, 15.8, 19, BR, '#4a5a50', 0.7, 0.5);
  { const [x, , z] = F(-8.3, 15.4); lathe(B, x, z, g, [[2.9, -1], [2.9, 5.2], [2.9, 13.6], [3.1, 13.8], [3.1, 14.4]], [BR, PU, BR, BR], 14); lathe(K, x, z, g + 14.4, [[3.4, 0], [2.4, 1.3], [0.4, 4.6], [0.2, 4.9], [0.25, 5.2], [0.03, 5.5], [0.02, 7]], RF, 14); }
}

// ---------- Tegelhusen väster om torget ----------
function tegelhuset(B, R, K) { // högt skiffertak, pilastrar och valv i bottenvåningen
  const F = frame(9.7), g = F.g, BR = '#8a5140', D = '#6f4032', RF = '#4a5054', CU = '#6f9583', E = 14, W = { frame: '#e8e6df', t: 0.07, rows: [0.35, 0.68], rev: '#7a4536', sill: CU };
  const f = (a, b, n, front, door = -1) => {
    const w = new Wall(B, F.p(...a), F.p(...b), g - 0.8, g + E, [[g + 0.7, '#8f8b84'], [999, BR]]), p = w.L / n;
    for (let i = 0; i < n; i++) {
      const s = p * (i + 0.5);
      if (door === i) w.win(s, g + 0.3, 1.9, 3.6, { arch: 0.5, trim: D, frame: '#5f3d28', rows: [0.72], tw: 0.3, sill: null }); else if (front) w.win(s, g + 1.2, 2.1, 2.7, { arch: 0.7, trim: D, frame: '#3a3c3c', cols: [0.33, 0.67], rows: [0.7], tw: 0.2 }); else w.win(s, g + 1.4, 1.3, 1.9, W);
      w.win(s, g + 5.4, 1.35, 2.35, W); w.win(s, g + 9.6, 1.35, 2.0, W); if (front) { box(K, w.w, s - 0.8, s + 0.8, g + 5.9, g + 5.96, 0.02, 0.22, '#2d3231'); for (let q = -0.75; q <= 0.8; q += 0.25) box(K, w.w, s + q - 0.02, s + q + 0.02, g + 5.3, g + 5.9, 0.17, 0.21, '#2d3231'); }
    }
    if (front) for (let i = 0; i <= n; i++) w.pil(Math.min(w.L - 0.4, Math.max(0.4, p * i)), 0.8, g - 0.8, g + E - 0.8, 0.3, BR);
    w.band(g + 4.6, 0.2, 0.08, D); w.band(g + E - 0.8, 0.5, 0.36, D); w.band(g + E - 0.3, 0.3, 0.5, CU); w.done(); return w;
  };
  const e = f([-42.4, 84], [-42.4, 45.8], 9, true, 4);
  f([-46.4, 88], [-42.4, 84], 1); f([-70.8, 88], [-46.4, 88], 6, true); f([-70.8, 72.1], [-70.8, 88], 4); f([-58, 72.1], [-70.8, 72.1], 3); f([-58, 45.8], [-58, 72.1], 6); f([-42.4, 45.8], [-58, 45.8], 0);
  hipRoof(R, F, -58, -42.4, 45.8, 88, E, 21.3, 'v', 5, 7, RF, 0.6); hipRoof(R, F, -70.8, -48, 72.1, 88, E, 21.3, 'u', 6, 0, RF, 0.6);
  // Små spetsiga takkupor i koppar
  for (let i = 1; i < 8; i++) { const s = (e.L / 9) * (i + 0.5), w = plane(at(e.w, s - 0.65, -1.3), at(e.w, s + 0.65, -1.3)), P = w.P, y = g + 16.4, t = g + 17.5; box(K, w, 0, 1.3, g + 14.9, y, -2, 0, CU); rect(K, w, 0.25, 1.05, g + 15.1, g + 16.3, '#2f393d', 0.02); K.quad(P(-0.15, y, 0.1), P(1.45, y, 0.1), P(0.65, t, 0.1), P(0.65, t, 0.1), CU); K.quad(P(1.45, y, 0.1), P(1.45, y, -3), P(0.65, t, -3), P(0.65, t, 0.1), '#7da592'); K.quad(P(-0.15, y, -3), P(-0.15, y, 0.1), P(0.65, t, 0.1), P(0.65, t, -3), '#628878'); }
  for (const v of [52, 63, 74]) chimney(B, F, -50.2, v, 19.5, 22.3, '#5f7d70', CU, 1, 0.7);
}
function galleriahuset(B, R, K, T) { // rött tegel i fack med vita pelare och fönsterband, koppartak
  const F = frame(9.6), g = F.g, BR = '#a04f3b', WH = '#dcdad3', GY = '#565b60', RF = '#7fa491', E = 15.4, SM = { frame: '#6e6a62', cols: [], rows: [0.35] };
  const shop = { frame: '#33383b', cols: [0.25, 0.5, 0.75], rows: [0.78], sill: null, blind: 0 };
  const ribbon = (w, a, b, y, h) => { const n = Math.max(2, Math.round((b - a) / 1.05)); w.win((a + b) / 2, y, b - a, h, { frame: WH, t: 0.1, cols: Array.from({ length: n - 1 }, (_, i) => (i + 1) / n), rows: [], sill: null, rev: WH, deep: 0.1, blind: 0.5 }); };
  // Fack: S = grå skylttavla, M = MVG-tavlan, R = fönsterband en trappa upp, P = putsad bottenvåning
  const f = (a, b, n, kinds) => {
    const w = new Wall(B, F.p(...a), F.p(...b), g - 0.6, g + E, BR), p = w.L / n;
    for (let i = 0; i < n; i++) {
      const s0 = p * i + 0.35, s1 = p * (i + 1) - 0.35, c = (s0 + s1) / 2, k = kinds[i];
      ribbon(w, s0, s1, g + 13.6, 1.25); w.band(g + 13.1, 0.4, 0.1, WH, s0, s1);
      if (k === 'S' || k === 'M') {
        box(K, w.w, s0, s1, g + 4.2, g + 12.9, 0, 0.35, GY);
        if (k === 'M') T.push({ text: 'MVG', w: w.w, s: c, y: g + 9.2, W: p * 0.78, H: 2.9, d: 0.38 });
        else for (let y = 0; y < 8; y++) for (const q of [0.3, 0.7]) box(K, w.w, s0 + (s1 - s0) * q - 0.95, s0 + (s1 - s0) * q + 0.95, g + 6 + y * 0.75, g + 6.5 + y * 0.75, 0.35, 0.4, (y * 7 + q * 10) % 5 < 1 ? '#a8443a' : '#e6e6e2');
      } else {
        w.win(c, g + 10.2, 1.3, 1.9, SM); w.band(g + 9.1, 0.32, 0.1, WH, s0, s1);
        if (k === 'R') { ribbon(w, s0, s1, g + 5.6, 1.9); w.band(g + 7.6, 0.5, 0.14, '#c8c9c8', s0, s1); } else w.win(c, g + 6.4, 1.3, 1.9, SM);
      }
      if (k === 'P') { box(B, w.w, s0, c - 1.3, g - 0.6, g + 3.9, 0, 0.05, '#d6d3ca'); box(B, w.w, c + 1.3, s1, g - 0.6, g + 3.9, 0, 0.05, '#d6d3ca'); w.win(c, g + 1.2, 2.4, 1.5, { frame: '#6f7172', rows: [] }); } else w.win(c, g + 0.15, s1 - s0, 3.6, shop);
      w.band(g + 3.9, 0.35, 0.12, WH, s0, s1);
    }
    for (let i = 0; i <= n; i++) w.pil(Math.min(w.L - 0.3, Math.max(0.3, p * i)), 0.6, g - 0.6, g + E, 0.32, WH);
    w.band(g + E - 0.3, 0.35, 0.7, '#6b8a7b'); w.done(); return w;
  };
  const e = f([-42.5, 39.8], [-42.5, 3.2], 5, 'PRRRS'), n = f([-42.5, 3.2], [-86, 3.2], 7, 'S..M...');
  // Glastak över gångbanan mot Kungsgatan, markiser mot torget
  for (const [w, a, b, c] of [[n, 6.4, n.L - 1, '#7fa79b'], [e, 7.6, 29, '#5d6f60']]) { const P = w.w.P; K.quad(P(a, g + 3.7, 2.6), P(b, g + 3.7, 2.6), P(b, g + 4.5, 0.3), P(a, g + 4.5, 0.3), c); }
  // Den smala länken till tegelhuset
  { const w = new Wall(B, F.p(-44, 45.8), F.p(-44, 39.8), g - 0.6, g + 14.6, BR); for (const y of [12.4, 8.4]) ribbon(w, 0.4, 5.6, g + y, 1.5); for (const y of [11.8, 7.8]) w.band(g + y, 0.4, 0.08, WH); w.win(3, g + 0.2, 5, 3.6, { ...shop, frame: '#c8c9c8' }); w.done(); box(K, w.w, 0.3, 5.7, g + 4.1, g + 4.3, 0, 1.8, '#8fb0a6'); }
  for (const [a, b, m] of [[[-60, 18], [-60, 45.8], 5], [[-86, 18], [-60, 18], 5], [[-86, 3.2], [-86, 18], 2], [[-60, 45.8], [-44, 45.8], 0], [[-44, 39.8], [-42.5, 39.8], 0]]) { const w = new Wall(B, F.p(...a), F.p(...b), g - 0.6, g + E, BR); for (let i = 0; i < m; i++) for (const y of [6.4, 10.2]) w.win((w.L * (i + 0.5)) / m, g + y, 1.4, 1.6, { frame: '#c8c9c8' }); w.done(); }
  hipRoof(R, F, -60, -42.5, 3.2, 45.8, E, 19.4, 'v', 7, 5, RF, 0.5); hipRoof(R, F, -86, -51, 3.2, 18, E, 19.4, 'u', 6, 0, RF, 0.5);
  block(B, F, -59.6, -52, 33, 40.5, 16, 21.5, '#8d4a39'); block(K, F, -59.9, -51.7, 32.7, 40.8, 21.5, 21.8, '#6b8a7b'); for (const [u, v] of [[-50.5, 22], [-50.5, 27], [-63, 10]]) block(K, F, u - 1, u + 1, v - 1, v + 1, 18, 20.6, '#94b5a3');
}

// ---------- Kungsgatan, torgets norra sida ----------
function gavelhuset(B, R, K) { // orange tegel med två gavelrisaliter och grönt plåttak
  const F = frame(9.2), g = F.g, BR = '#b87a58', WH = '#ece6d8', RF = '#7c8f63', E = 8.1, hw = 2.65, LN = 21.5, top = (s) => { const d = Math.abs(s - (s < 10 ? hw : LN - hw)); return g + (d < hw ? Math.max(E, 12.1 - d * 1.5) : E); };
  const w = new Wall(B, F.p(-87.4, -13.2), F.p(-65.9, -13.2), g - 0.5, top, BR, [hw, 2 * hw, LN - 2 * hw, LN - hw]), P = w.w.P, o = { trim: WH, frame: '#f2efe6', rows: [0.65], tw: 0.18 };
  for (const c of [hw, LN - hw]) {
    w.win(c, g + 5, 1.7, 2, o); w.win(c, g + 8.5, 1.25, 1.6, o);
    for (const k of [-1, 1]) { w.pil(c + k * (hw - 0.22), 0.4, g, g + E + 0.6, 0.18, WH); const u = [P(c + k * hw, g + 7.95, 0.3), P(c, g + 11.9, 0.3), P(c, g + 12.35, 0.3), P(c + k * hw, g + 8.4, 0.3)]; B.quad(...(k < 0 ? u : [u[1], u[0], u[3], u[2]]), WH); }
  }
  for (let i = 0; i < 5; i++) { const s = 2 * hw + 1.15 + i * ((LN - 4 * hw - 2.3) / 4), a = s - 0.85, b = s + 0.85; w.win(s, g + 5, 1.45, 2, o); K.quad(P(a, g + 6.1, 0.75), P(b, g + 6.1, 0.75), P(b, g + 7.2, 0.1), P(a, g + 7.2, 0.1), '#77787a'); }
  for (let i = 0; i < 6; i++) w.win((LN * (i + 0.5)) / 6, g + 0.3, 3, 2.9, { trim: WH, frame: '#e7e2d6', rows: [0.8], blind: 0, sill: null });
  w.band(g + 3.6, 0.55, 0.16, WH); w.band(g + 4.6, 0.14, 0.08, WH); w.band(g + E - 0.45, 0.35, 0.2, WH, 2 * hw, LN - 2 * hw); w.done();
  for (const [a, b, n] of [[[-65.9, -13.2], [-65.9, -28.8], 0], [[-65.9, -28.8], [-87.4, -28.8], 6], [[-87.4, -28.8], [-87.4, -13.2], 0]]) { const q = new Wall(B, F.p(...a), F.p(...b), g - 0.5, n ? g + E : (t) => g + E + 4.5 * (1 - Math.abs(t - 7.8) / 7.8), BR, n ? [] : [7.8]); for (let i = 0; i < n; i++) for (const y of [1, 5]) q.win((q.L * (i + 0.5)) / n, g + y, 1.2, 1.7, o); q.done(); }
  hipRoof(R, F, -87.4, -65.9, -28.8, -13.2, E, 12.6, 'u', 0, 0, RF, 0.35); for (const u of [-87.4 + hw, -65.9 - hw]) cross(R, F, 'v', u, hw, -13.2, -20.5, E + 0.05, 12.2, RF, 0.4);
  for (const u of [-83, -77]) chimney(B, F, u, -22, 11, 13.6, '#a86c4c', RF, 0.5, 0.4);
}
function trahuset(B, R, K) { // mörkgrön panel, rött mansardtak, hörnburspråk med spetsig huv
  const F = frame(9.5), g = F.g, GR = '#2f4636', WH = '#ece9df', RF = '#a3383a', CR = '#e6dcc3', GL = '#3a474d', E = 7, u0 = -65.8, u1 = -46.9, vf = -12.9, vb = -25.5;
  const o = { trim: WH, frame: '#f4f2ea', rows: [0.6], tw: 0.17 }, sh = { trim: WH, frame: '#3a3f3b', rows: [0.8], blind: 0, sill: null }, w = new Wall(B, F.p(u0, vf), F.p(u1, vf), g - 0.4, g + E, GR);
  for (const s of [2.3, 4.7, 7, 11.4, 13.7]) w.win(s, g + 4.5, 1.35, 1.75, o); w.win(9.4, g + 4.5, 0.75, 1.75, { ...o, cols: [] });
  for (const [a, b] of [[0.6, 4.4], [6, 8.4], [9, 12.6], [13, 16]]) w.win((a + b) / 2, g + 0.5, b - a, 2.4, sh); w.win(5.2, g + 0.1, 0.9, 2.8, { ...sh, trim: null, cols: [] });
  w.band(g + 3.1, 0.7, 0.2, '#22332a'); w.band(g + 3.85, 0.12, 0.3, WH); w.band(g + E - 0.25, 0.25, 0.35, WH); for (const s of [0.12, 16.2]) w.pil(s, 0.24, g, g + E, 0.08, WH); w.done();
  const prof = (d) => g + (d < 2.2 ? E + (2.9 * d) / 2.2 : 9.9 + ((d - 2.2) * 2.9) / 4.1), sym = (t) => prof(Math.min(t, 12.6 - t));
  for (const [a, b, n] of [[[u1, vf], [u1, vb], 0], [[u0, vb], [u0, vf], 0], [[u1, vb], [u0, vb], 5]]) { const q = new Wall(B, F.p(...a), F.p(...b), g - 0.4, n ? g + E : sym, GR, n ? [] : [2.2, 6.3, 10.4]); for (let i = 0; i < n; i++) for (const y of [1, 4.5]) q.win((q.L * (i + 0.5)) / n, g + y, 1.2, 1.5, o); q.done(); }
  for (const [p, h0, q, h1, d] of [[vf + 0.35, E - 0.1, vf - 2.2, 9.9, 1], [vf - 2.2, 9.9, vf - 6.3, 12.8, 1], [vb - 0.35, E - 0.1, vb + 2.2, 9.9, -1], [vb + 2.2, 9.9, vb + 6.3, 12.8, -1]]) slope(R, F, [u0, p, h0], [u1, p, h0], [u1, q, h1], [u0, q, h1], [0, 1, d], RF);
  // Frontespis, välvda takkupor och burspråk
  { const a = u0 + 7, q = new Wall(B, F.p(a - 1.7, vf + 0.05), F.p(a + 1.7, vf + 0.05), g + E - 0.3, (s) => { const d = Math.min(s, 3.4 - s); return g + (d < 0.5 ? 8.2 + d * 2.6 : 9.5 + (d - 0.5) * 1.1); }, GR, [0.5, 1.7, 2.9]); q.win(1.7, g + 7.5, 1.5, 1.6, o); q.done(); cross(R, F, 'v', a, 1.9, vf + 0.05, vf - 5, 8.9, 11, RF, 0.4); }
  for (const s of [3.4, 10.7, 14]) {
    const a = u0 + s, q = plane(F.p(a - 0.75, vf - 0.5), F.p(a + 0.75, vf - 0.5)), P = q.P, t = (j) => [-0.15 + 0.3 * j, g + 9.2 + 0.4 * Math.sin((Math.PI * j) / 6)];
    box(K, q, 0, 1.5, g + 7.5, g + 9.2, -1.6, 0, RF); box(K, q, 0.2, 1.3, g + 7.8, g + 9, 0, 0.04, WH); rect(K, q, 0.32, 1.18, g + 7.9, g + 8.9, GL, 0.06);
    for (let i = 0; i < 6; i++) { const [m, y] = t(i), [n, z] = t(i + 1); K.quad(P(m, y, 0.25), P(n, z, 0.25), P(n, z, -2.4), P(m, y, -2.4), '#b04446'); K.quad(P(m, g + 9.1, 0.02), P(n, g + 9.1, 0.02), P(n, z, 0.02), P(m, y, 0.02), RF); }
  }
  {
    const [x, , z] = F(u1 - 1.4, vf + 0.2); lathe(B, x, z, g, [[1.1, 3.1], [1.45, 3.7], [1.45, 4.4], [1.45, 6.3], [1.6, 6.5], [1.6, 7.2]], [WH, CR, CR, WH, WH], 8, 0.02); lathe(K, x, z, g + 7.2, [[1.9, 0], [0.15, 3.2], [0.05, 3.4], [0.03, 4.4]], RF, 8, 0.02);
    for (let i = 0; i < 8; i++) { const t = 0.02 + (Math.PI * (2 * i + 1)) / 8, n = [Math.sin(t), Math.cos(t)]; if (-n[0] * S + n[1] * A < 0) continue; const m = [x + n[0] * 1.35, z + n[1] * 1.35], q = plane([m[0] - n[1] * 0.4, m[1] + n[0] * 0.4], [m[0] + n[1] * 0.4, m[1] - n[0] * 0.4]); rect(B, q, 0, 0.8, g + 4.5, g + 6.2, GL, 0.02); box(B, q, 0.37, 0.43, g + 4.5, g + 6.2, 0.02, 0.05, WH); }
  }
  for (const u of [u0 + 4.5, u1 - 4]) chimney(B, F, u, -20.2, 11.8, 14, '#8e3a34', '#777777', 0.5, 0.5);
}
function gulaHuset(B, R, K) { // gul puts, butiker i bottenvåningen och brant plåtmansard med takfönster
  const F = frame(10), g = F.g, YE = '#e2cd9c', WH = '#efece2', PI = '#b59a68', M = '#6f7b87', TK = '#b4bbc1', DM = '#8b96a0', E = 7.5, W = { trim: WH, frame: '#f3f1ea', rows: [0.6], tw: 0.1 };
  const f = (a, b, X, pil, front = true) => {
    const w = new Wall(B, F.p(...a), F.p(...b), g - 0.4, g + E, YE), q = w.w, P = q.P;
    for (const s of X) {
      const y = g + 7.9; w.win(s, g + 4.9, 1.3, 1.65, W);
      box(K, q, s - 0.75, s + 0.75, y, y + 1.85, -1, 0.02, DM); box(K, q, s - 0.6, s + 0.6, y + 0.15, y + 1.6, 0.02, 0.06, WH); for (const k of [-1, 1]) rect(K, q, s + k * 0.28 - 0.22, s + k * 0.28 + 0.22, y + 0.25, y + 1.5, '#3a474d', 0.07); K.quad(P(s - 0.85, y + 1.85, 0.15), P(s + 0.85, y + 1.85, 0.15), P(s + 0.85, y + 2.3, -1), P(s - 0.85, y + 2.3, -1), DM);
    }
    if (front) {
      const e = [0, ...pil, w.L];
      for (let i = 1; i < e.length; i++) {
        const a0 = e[i - 1] + 0.5, b0 = e[i] - 0.5, n = b0 - a0 > 5 ? 2 : 1, l = (b0 - a0) / n; if (b0 - a0 < 1) continue;
        for (let k = 0; k < n; k++) {
          const c = a0 + l * (k + 0.5), p = c - l / 2 + 0.1, r = c + l / 2 - 0.1; w.win(c, g + 0.35, l - 0.35, 2.75, { frame: '#3b3f41', rows: [0.8], sill: null, blind: 0 });
          if ((i + k) % 2) { K.quad(P(p, g + 2.5, 1.5), P(r, g + 2.5, 1.5), P(r, g + 3.4, 0.1), P(p, g + 3.4, 0.1), (i * 3 + k) % 4 === 1 ? '#8e3434' : '#2c2f31'); K.quad(P(p, g + 2.2, 1.5), P(r, g + 2.2, 1.5), P(r, g + 2.5, 1.5), P(p, g + 2.5, 1.5), '#2c2f31'); }
        }
      }
      w.band(g + 3.5, 0.5, 0.1, '#cdb883');
    }
    for (const s of pil) w.pil(s, 0.5, g - 0.4, g + E, 0.1, PI); w.band(g + E - 0.3, 0.32, 0.35, WH); w.done();
  };
  f([-46.8, -12.55], [-8.4, -12.55], [2.3, 6, 10, 13.9, 17.8, 21.6, 25.4, 29.2, 33, 36.6], [4.2, 11.9, 19.7, 27.3, 34.8]); f([-8.4, -12.55], [-6.2, -14.8], [1.57], []); f([-6.2, -14.8], [-6.2, -54.3], [2.4, 6.2, 10.1, 14.2, 18.2, 21.9, 25.9, 29.8, 34, 37.6], [8.2, 16.2, 24, 31.9]);
  f([-17.7, -54.3], [-17.7, -24.4], [3, 8, 13, 18, 23], [], false); f([-17.7, -24.4], [-46.8, -24.4], [4, 9, 14, 19, 24], [], false); f([-6.2, -54.3], [-17.7, -54.3], [], [], false); f([-46.8, -24.4], [-46.8, -12.55], [], [], false);
  // Mansarden: brant nederdel runt om, flackt överdel mot nocken
  const o = [[-46.8, -12.3], [-8.3, -12.3], [-5.95, -14.7], [-5.95, -54.3], [-17.95, -54.3], [-17.95, -24.65], [-46.8, -24.65]], i = [[-46.8, -13.4], [-8.9, -13.4], [-7.05, -15.2], [-7.05, -54.3], [-16.8, -54.3], [-16.8, -23.5], [-46.8, -23.5]], r = [[-46.8, -18.5], [-12, -18.5], [-12, -18.5], [-12, -54.3], [-12, -54.3], [-12, -18.5], [-46.8, -18.5]];
  [[0, 1], [0.7, 0.7], [1, 0], null, [-1, 0], [0, -1]].forEach((d, k) => { if (!d) return; slope(R, F, [...o[k], E], [...o[k + 1], E], [...i[k + 1], 10.5], [...i[k], 10.5], [d[0], 0.3, d[1]], M); slope(R, F, [...i[k], 10.5], [...i[k + 1], 10.5], [...r[k + 1], 13.4], [...r[k], 13.4], [d[0], 1.5, d[1]], TK); });
  for (const [a, b] of [[[-6.2, -54.3], [-17.7, -54.3]], [[-46.8, -24.4], [-46.8, -12.55]]]) new Wall(B, F.p(...a), F.p(...b), g + E, (s) => { const d = Math.min(s, 11.6 - s); return g + (d < 0.9 ? E + (d / 0.9) * 3 : 10.5 + ((d - 0.9) / 4.9) * 2.9); }, YE, [0.9, 5.8, 10.7]).done();
  for (const [u, v] of [[-43, -19], [-33, -19], [-25, -19], [-14.5, -19.5], [-12.5, -29], [-12.5, -38], [-12.5, -47]]) chimney(K, F, u, v, 12.2, 14.4, DM, '#5f6973', 0.45, 0.45);
}

// ---------- Paviljongen på torget: glasväggar under ett brett, platt tak med rund lanternin ----------
function paviljongen(B, R, K) {
  const F = frame(10.2), g = F.g, c = [[42.2, 7.4], [42.2, 33.2], [32.2, 33.2], [32.2, 7.4]].map((p) => F.p(...p));
  for (let i = 0; i < 4; i++) { const w = new Wall(B, c[(i + 1) % 4], c[i], g - 0.3, g + 3.7, '#4a4440'), n = Math.round(w.L / 3.2); for (let k = 0; k < n; k++) w.win((w.L * (k + 0.5)) / n, g + 0.15, w.L / n - 0.2, 3.1, { frame: '#2d3133', rows: [0.82], sill: null, blind: 0, deep: 0.08 }); w.done(); box(K, w.w, -1, w.L + 1, g + 3.7, g + 4.4, -0.2, 1, '#6d5d52', true); }
  block(K, F, 31.2, 43.2, 6.4, 34.2, 4.3, 4.45, '#7c6656'); K.quad(F(31.2, 6.4, 3.7), F(43.2, 6.4, 3.7), F(43.2, 34.2, 3.7), F(31.2, 34.2, 3.7), '#8d7a6a');
  const [x, , z] = F(37.4, 17); lathe(K, x, z, g + 4.4, [[1.9, 0], [1.9, 1.7], [1.6, 1.7], [1.6, 0.9], [0.01, 1.1]], ['#8f8a82', '#a5a099', '#6f7b80', '#46555c'], 20);
}

export function buildCentrum() {
  const out = new THREE.Group(), B = new Build(), R = new Roof(), K = new Build(), T = []; out.name = 'rådhustorget';
  for (const f of [radhuset, lindar, storaHotellet, tegelhuset, galleriahuset, gavelhuset, trahuset, gulaHuset, paviljongen, utopia]) f(B, R, K, T);
  for (const o of [B, R, K]) for (let i = 0; i < o.c.length; i += 3) { const l = o.c[i] * 0.3 + o.c[i + 1] * 0.59 + o.c[i + 2] * 0.11; for (let k = 0; k < 3; k++) o.c[i + k] = (o.c[i + k] + (l - o.c[i + k]) * 0.3) * 0.95 + 0.012; } // starkt solljus gör annars teglet knallrött
  for (const [o, kind, name] of [[B, 'tegel', 'husen vid Rådhustorget'], [R, 'tak', 'taken vid Rådhustorget'], [K, 'puts', 'plåt och detaljer vid Rådhustorget']]) { const m = new THREE.Mesh(geo(o), material(kind)); m.name = name; if (kind === 'puts') m.material.side = THREE.DoubleSide; out.add(m); }
  for (const t of T) out.add(label(t));
  return out;
}
