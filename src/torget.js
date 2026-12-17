import * as THREE from 'three';
import { HOUSES, ST, stXZ, EAVE, RIDGE, DECK, sections, smooth, len, along } from './torget-plan.js';
import { surfaceAt } from './terrain.js';
import { Build } from './station.js';

// De två svängda husen med butikslänga mot Järnvägstorget, ritade för hand efter foton och mätdata
// (måtten finns i torget-plan.js). Fönstren är riktiga öppningar med karm och smyg. Stationshuset: umea-c.js.

// ---------- Byggklossar ----------
const rnd = (() => { let s = 4711; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
export const GLASS = ['#33414a', '#3c4b54', '#424c50', '#2d3a42', '#4d5a60'];
const BLIND = '#b9bcb8';
// En vägg mellan a och b; utsidan är n = (-dz, dx). P(s, y, d): s meter längs väggen, d meter utåt
export function plane(a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  return { L, P: (s, y, d = 0) => [a[0] + ux * s - uz * d, y, a[1] + uz * s + ux * d], a, b };
}
export const rect = (B, w, s0, s1, y0, y1, c, d = 0) => { if (s1 - s0 > 0.01 && y1 - y0 > 0.01) B.quad(w.P(s0, y0, d), w.P(s1, y0, d), w.P(s1, y1, d), w.P(s0, y1, d), c); };
// Låda på väggen: s0–s1, y0–y1, djup d0–d1
export function box(B, w, s0, s1, y0, y1, d0, d1, c, back = false) {
  rect(B, w, s0, s1, y0, y1, c, d1);
  const p = w.P;
  B.quad(p(s0, y0, d0), p(s0, y0, d1), p(s0, y1, d1), p(s0, y1, d0), c); B.quad(p(s1, y0, d1), p(s1, y0, d0), p(s1, y1, d0), p(s1, y1, d1), c);
  B.quad(p(s0, y1, d1), p(s1, y1, d1), p(s1, y1, d0), p(s0, y1, d0), c); B.quad(p(s0, y0, d0), p(s1, y0, d0), p(s1, y0, d1), p(s0, y0, d1), c);
  if (back) B.quad(p(s1, y0, d0), p(s0, y0, d0), p(s0, y1, d0), p(s1, y1, d0), c);
}
// Fönster i öppningen s0–s1, y0–y1: smygar, karm och rutor i samma plan (inget som kan flimra). cols/rows = spröjsar
export function pane(B, w, s0, s1, y0, y1, o = {}) {
  const { d = 0, deep = 0.14, frame = '#e4e1d8', t = 0.07, cols = [], rows = [], rev = '#c9c1b2', sill = '#8d9290', blind = 0.16 } = o, p = w.P, i = d - deep;
  B.quad(p(s0, y0, d), p(s0, y0, i), p(s0, y1, i), p(s0, y1, d), rev); B.quad(p(s1, y0, i), p(s1, y0, d), p(s1, y1, d), p(s1, y1, i), rev);
  B.quad(p(s0, y1, i), p(s1, y1, i), p(s1, y1, d), p(s0, y1, d), rev); B.quad(p(s0, y0, d), p(s1, y0, d), p(s1, y0, i), p(s0, y0, i), rev);
  const X = [s0, ...cols.map((q) => s0 + (s1 - s0) * q), s1], Y = [y0, ...rows.map((q) => y0 + (y1 - y0) * q), y1], g = GLASS[Math.floor(rnd() * GLASS.length)], low = rnd() < blind ? 0.2 + rnd() * 0.7 : 0;
  for (let a = 1; a < X.length; a++) for (let b = 1; b < Y.length; b++) {
    const x0 = X[a - 1], x1 = X[a], v0 = Y[b - 1], v1 = Y[b], k = t * (a === 1 ? 1 : 0.5), l = t * (a === X.length - 1 ? 1 : 0.5), m = t * (b === 1 ? 1 : 0.5), n = t * (b === Y.length - 1 ? 1 : 0.5);
    rect(B, w, x0, x1, v0, v0 + m, frame, i); rect(B, w, x0, x1, v1 - n, v1, frame, i); rect(B, w, x0, x0 + k, v0 + m, v1 - n, frame, i); rect(B, w, x1 - l, x1, v0 + m, v1 - n, frame, i);
    const cut = low ? Math.max(v0 + m, Math.min(v1 - n, y1 - (y1 - y0) * low)) : v1 - n; // nerdragen gardin
    rect(B, w, x0 + k, x1 - l, v0 + m, cut, g, i); rect(B, w, x0 + k, x1 - l, cut, v1 - n, BLIND, i);
  }
  if (sill) box(B, w, s0 - 0.05, s1 + 0.05, y0 - 0.06, y0, d, d + 0.07, sill);
}

// Takytor: trianglarna vänds så att normalen pekar åt out. u = meter längs takfoten (falsar), 0 = släta
export class Roof {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.col = new THREE.Color(); }
  tri(a, b, c, out, hex, ua = 0, ub = 0, uc = 0) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n); if (L < 1e-4) return;
    const f = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? -1 : 1; this.col.set(hex);
    for (const [q, s] of f > 0 ? [[a, ua], [b, ub], [c, uc]] : [[a, ua], [c, uc], [b, ub]]) { this.p.push(...q); this.n.push((f * n[0]) / L, (f * n[1]) / L, (f * n[2]) / L); this.c.push(this.col.r, this.col.g, this.col.b); this.uv.push(s, q[1]); }
  }
  quad(a, b, c, d, out, hex, u0 = 0, u1 = 0) { this.tri(a, b, c, out, hex, u0, u1, u1); this.tri(a, c, d, out, hex, u0, u1, u0); }
}
export const geo = (o) => { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', o.p, 3], ['normal', o.n, 3], ['color', o.c, 3], ['uv', o.uv, 2]]) if (a) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); return g; };

// tak = kopparplåt med stående falsar varje 0,6 m och ärgskiftningar, tegel = skift och fogar, puts = slät.
// Mönstren tonas ut på avstånd så att de inte flimrar
const NOISE = 'float th(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }\nfloat tn(vec2 p) { vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(th(p), th(p + vec2(1, 0)), f.x), mix(th(p + vec2(0, 1)), th(p + vec2(1, 1)), f.x), f.y); }\n';
const PATTERN = {
  tak: `{ float w = fwidth(vTu / 0.6), q = abs(fract(vTu / 0.6) - 0.5), k = clamp(1.0 - w * 2.0, 0.0, 1.0) * step(0.001, abs(vTu));
    diffuseColor.rgb *= 1.0 - 0.28 * smoothstep(0.42 - w, 0.47, q) * k;
    diffuseColor.rgb *= 0.9 + 0.2 * tn(vec2(vTu * 0.7, vTp.y * 0.5)); }`,
  tegel: `{ float red = step(diffuseColor.g * 1.5, diffuseColor.r) * step(diffuseColor.r, diffuseColor.g * 3.6) * step(0.08, diffuseColor.r);
    vec2 b = vec2(dot(vTp.xz, vec2(vTn.z, -vTn.x)) / 0.25, vTp.y / 0.077); float row = floor(b.y); b.x += mod(row, 2.0) * 0.5;
    vec2 w = fwidth(b), f = fract(b); float k = clamp(1.4 - max(w.x, w.y) * 2.0, 0.0, 1.0) * red;
    float fog = max(1.0 - smoothstep(0.0, 0.06 + w.x, f.x), 1.0 - smoothstep(0.0, 0.16 + w.y, f.y));
    diffuseColor.rgb *= mix(1.0, 0.82 + 0.36 * th(vec2(floor(b.x), row)), k); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.31), fog * k * 0.5);
    diffuseColor.rgb *= 0.94 + 0.12 * tn(vTp.xz * 0.6 + vTp.y * 0.8); }`,
};
export function material(kind) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: kind === 'tak' ? THREE.DoubleSide : THREE.FrontSide });
  if (!PATTERN[kind]) return m;
  const V = 'varying vec3 vTp; varying vec3 vTn; varying float vTu;\n';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = V + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvTp = position; vTn = normal; vTu = ${kind === 'tak' ? 'uv.x' : '0.0'};`);
    sh.fragmentShader = V + NOISE + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + PATTERN[kind]);
  };
  m.customProgramCacheKey = () => 'torget-' + kind;
  return m;
}

// ---------- De svängda husen ----------
const WALL = '#cbbfb1', BAND = '#b29589', LIST = '#d6d0c5', COPPER = '#66877a', COPPER2 = '#749385', DARK = '#23282a', TAR = '#3d4145';
const B0 = DECK + 0.95, FH = 2.85; // golv i första bostadsvåningen ovanför butikerna, våningshöjd
// Fasadfält ur snedbilderna, kolumner: [bredd, typ, fönsterbredd]. f = fönster, v = fönster med vädringslucka,
// d = fransk balkong, b = balkong. Versaler = gatan, gemener = gården. R/r har rosa band, P/p skjuter ut 35 cm
const FIELD = {
  E: [[2.6, 'f', 1.25], [2.6, 'f', 1.25]],
  P: [[3.2, 'v', 1.8], [2.3, 'f', 0.95], [2.3, 'f', 0.95]],
  R: [[2.2, 'f', 1.3], [2.0, 'd', 1.3], [2.3, 'v', 1.6], [2.3, 'v', 1.6], [2.0, 'd', 1.3], [2.2, 'f', 1.3]],
  p: [[2.4, 'f', 1.3], [3.5, 'b', 2.8], [2.4, 'f', 1.3], [2.4, 'f', 1.3]],
  r: [[3.2, 'b', 2.8], [2.5, 'f', 1.3], [2.5, 'f', 1.3], [2.5, 'f', 1.3], [3.2, 'b', 2.8]],
  e: [[3, '', 0], [2.4, 'f', 1], [3, '', 0]],
  k: [[3.2, 'f', 1.3], [3.4, 'b', 2.8], [3, 'f', 1.3]],
};
const widthOf = (f) => FIELD[f].reduce((s, c) => s + c[0], 0);
const sequence = (L, first, pair) => { const o = [...first]; let s = first.reduce((a, f) => a + widthOf(f), 0); for (let i = 0; s < L - 4; i++) { o.push(pair[i % 2]); s += widthOf(pair[i % 2]); } return o; };

// Fasad längs en linje. Kolumnbredderna skalas så att fälten fyller linjen exakt
function facade(B, line, names, { y0, f0, back = false }) {
  const cols = names.flatMap((f) => FIELD[f].map((c, i) => [...c, f, i, FIELD[f].length])), L = len(line), k = L / cols.reduce((s, c) => s + c[0], 0), top = EAVE - 0.1, base = B0 + FH * f0;
  let s = 0;
  for (const [cw, type, ww, f, i, n] of cols) {
    const w = plane(along(line, s), along(line, s + cw * k)), W = w.L, m = W / 2, P = /p/i.test(f), R = /r/i.test(f), out = P ? 0.35 : 0; s += cw * k;
    // Vägg y a–b med ett fönster u0–u1 i mitten
    const row = (a, b, hw, u0, u1, d, c, o) => {
      if (!hw) { rect(B, w, 0, W, a, b, c, d); return; }
      rect(B, w, 0, m - hw, a, b, c, d); rect(B, w, m + hw, W, a, b, c, d); rect(B, w, m - hw, m + hw, a, u0, c, d); rect(B, w, m - hw, m + hw, u1, b, c, d); pane(B, w, m - hw, m + hw, u0, u1, { d, ...o });
    };
    // Nederst: en låg fönsterrad strax över butikstaket, eller sockel med källarfönster mot gården
    if (!back) row(y0, base, 0.7, base - 0.82, base - 0.14, 0, WALL, { sill: null }); else row(y0, base, type && type !== 'b' ? 0.6 : 0, base - 1.15, base - 0.5, 0, '#b3a797', { sill: null });
    for (let q = f0; q <= 3; q++) {
      const b = B0 + FH * q, first = f0 + (back ? 0 : 1), d = q >= first ? out : 0, e = q === 3 ? top : b + FH, hw = Math.min(ww / 2, m - 0.15), bal = type === 'b' && q > f0, full = type === 'd' && q > 0;
      const band = R && q > f0, y = full || bal ? b + 0.12 : b + 0.82, cut = b + 0.74, y2 = b + 2.24;
      if (d && q === first) B.quad(w.P(0, b, 0), w.P(W, b, 0), w.P(W, b, d), w.P(0, b, d), WALL); // undersidan av utskjutande fält
      if (d && i === 0) B.quad(w.P(0, b, 0), w.P(0, b, d), w.P(0, e, d), w.P(0, e, 0), WALL);
      if (d && i === n - 1) B.quad(w.P(W, b, d), w.P(W, b, 0), w.P(W, e, 0), w.P(W, e, d), WALL);
      const opt = type === 'v' ? { cols: [0.28] } : full || bal ? { cols: [0.5], rows: full ? [0.5] : [], sill: null } : {};
      if (!band) row(b, e, hw > 0 ? hw : 0, y, y2, d, WALL, opt);
      else if (!full && !bal) { rect(B, w, 0, W, b, cut, BAND, d); row(cut, e, hw, y, y2, d, WALL, opt); }
      else { for (const [u, v] of [[0, m - hw], [m + hw, W]]) { rect(B, w, u, v, b, cut, BAND, d); rect(B, w, u, v, cut, e, WALL, d); } rect(B, w, m - hw, m + hw, b, y, BAND, d); rect(B, w, m - hw, m + hw, y2, e, WALL, d); pane(B, w, m - hw, m + hw, y, y2, { d, ...opt }); }
      if (full) { box(B, w, m - hw - 0.04, m + hw + 0.04, b + 1.02, b + 1.07, d, d + 0.13, DARK); for (let z = 0; z <= 9; z++) { const x = m - hw + (z * 2 * hw) / 9; rect(B, w, x - 0.016, x + 0.016, b + 0.14, b + 1.02, DARK, d + 0.1); } }
      if (bal) { const c = rnd() < 0.5 ? '#d6d3cb' : '#3a3f41', h = Math.min(m - 0.05, 1.5); box(B, w, m - h, m + h, b - 0.12, b + 0.04, d, d + 1.45, '#aaa69c'); box(B, w, m - h, m + h, b + 0.04, b + 1.02, d + 1.4, d + 1.45, c, true); for (const x of [m - h, m + h - 0.05]) box(B, w, x, x + 0.05, b + 0.04, b + 1.02, d, d + 1.4, c, true); }
    }
    if (P && !back) box(B, w, 0, W, top - 0.5, top, out, out + 0.05, COPPER); // plåtlist överst på de utskjutande fälten
  }
}

// Butiker: mörk sockel, skyltfönster, dörrar och ett mörkt skyltband med takplåt
const signs = [];
function shops(B, line, list, awning = null) {
  const L = len(line), n = Math.round(L / 3.1), step = Math.max(2, Math.floor(n / Math.max(1, list.length))); let k = 0;
  for (let i = 0; i < n; i++) {
    const w = plane(along(line, (L * i) / n), along(line, (L * (i + 1)) / n)), W = w.L, ga = surfaceAt(...w.a), gb = surfaceAt(...w.b), g = Math.min(ga, gb), t = Math.max(ga, gb) + 0.05, door = i % 4 === 2, y = door ? t + 0.04 : t + 0.45, top = DECK - 1.75, p = w.P;
    rect(B, w, 0, W, g - 0.5, y, '#4a5053'); rect(B, w, 0, 0.16, y, top, '#454b4e'); rect(B, w, W - 0.16, W, y, top, '#454b4e');
    pane(B, w, 0.16, W - 0.16, y, top, { deep: 0.1, frame: '#7b8284', t: 0.05, cols: door ? [0.3, 0.7] : [0.5], rows: door ? [0.74] : [], sill: null, rev: '#454b4e', blind: 0.12 });
    rect(B, w, 0, W, top, DECK - 0.15, '#383f42'); box(B, w, 0, W, DECK - 0.17, DECK + 0.05, 0, 0.55, '#4b5052');
    if (awning && i % 3) {
      B.quad(p(0.1, top - 0.55, 1.5), p(W - 0.1, top - 0.55, 1.5), p(W - 0.1, top + 0.05, 0.02), p(0.1, top + 0.05, 0.02), awning); rect(B, w, 0.1, W - 0.1, top - 0.8, top - 0.55, awning, 1.5);
      B.quad(p(W - 0.1, top - 0.57, 1.5), p(0.1, top - 0.57, 1.5), p(0.1, top + 0.03, 0.02), p(W - 0.1, top + 0.03, 0.02), awning);
    }
    if (i % step === step >> 1 && k < list.length) { const q = list[k++]; signs.push({ w, s: W / 2, sw: Math.min(W * 1.9, q[0] ? 1.3 + q[0].length * 0.36 : 3.6), y: DECK - 1.5, h: 0.95, t: q }); }
  }
}

function house(h, B, R) {
  const rev = (l, on) => (on ? l.slice().reverse() : l), F = smooth(h.front), K = smooth(h.back), wF = [h.wingF, h.C], wB = [h.wingB, h.I], fl = h.flip, g0 = 10, UP = [0, 1, 0];
  const front = h.tail ? [...F, h.tail[0]] : F, last = (l) => l[l.length - 1], gard = { y0: g0, f0: -1, back: true };
  facade(B, rev(front, fl), rev(sequence(len(front), ['E'], ['P', 'R']), fl), { y0: DECK - 0.3, f0: 0 });
  facade(B, rev(wF, fl), rev(sequence(len(wF), ['E'], ['R', 'P']), !fl), { y0: DECK - 0.2, f0: 0 });
  facade(B, rev(K, !fl), sequence(len(K), [], ['p', 'r']), gard);
  facade(B, rev(wB, !fl), sequence(len(wB), [], ['r', 'p']), gard);
  const ends = fl ? [[[h.wingF, h.wingB], 'e'], [[last(h.back), h.tail[1]], 'k'], [[h.tail[1], h.tail[0]], 'e']] : [[[last(h.front), last(h.back)], 'e'], [[h.wingB, h.wingF], 'e']];
  for (const [l, f] of ends) facade(B, l, [f], gard);
  // Butikslängan och flygelns butiker
  shops(B, rev([h.C, ...h.deck, h.tail ? h.tail[0] : last(h.front)], fl), h.signs); shops(B, rev(wF, fl), [], fl ? null : '#a3343a');
  const ring = [...h.deck, ...rev(front, true)];
  for (const t of THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), [])) R.tri(...t.map((i) => [ring[i][0], DECK + 0.03, ring[i][1]]), UP, TAR);
  if (h.low) { const y = 13.9; R.quad(...h.low.map((p) => [p[0], y, p[1]]), UP, TAR); rev(h.low, true).forEach((p, i, o) => { const w = plane(p, o[(i + 1) % 4]); rect(B, w, 0, w.L, 9.8, y + 0.2, '#8f8677'); }); }

  // Koppartaket: brant fall mot gatan, terrass och kupor mot gården
  const prof = sections(h).map(([f, b, m]) => {
    const W = Math.hypot(b[0] - f[0], b[1] - f[1]), dx = (b[0] - f[0]) / W, dz = (b[1] - f[1]) / W;
    return { m, dx, dz, p: [[-0.4, 28], [0.6, 28.3], [2.6, 30.7], [5, 32.6], [W / 2 + 0.3, RIDGE], [W - 3.6, 32.2], [W - 1.95, 30.4], [W - 1.9, 28.2], [W + 0.25, 28.05]].map(([d, y]) => [f[0] + dx * d, m ? y : Math.min(y, 28.25), f[1] + dz * d]) };
  });
  for (let i = 1, u = 0.01; i < prof.length; i++) {
    const a = prof[i - 1], b = prof[i], L = Math.hypot(b.p[4][0] - a.p[4][0], b.p[4][2] - a.p[4][2]), hip = a.m !== b.m, flat = !a.m && !b.m;
    for (let k = 1; k < 9; k++) { const q = (k > 5 ? 1 : -1) * 0.6; R.quad(a.p[k - 1], b.p[k - 1], b.p[k], a.p[k], [q * a.dx, 1, q * a.dz], flat ? '#5d5750' : k === 8 ? '#4a4d4c' : k === 1 ? '#5c786d' : k > 4 ? COPPER2 : COPPER, hip || flat ? 0 : u, hip || flat ? 0 : u + L); }
    u += L;
  }
  for (const [l, on] of [[front, fl], [wF, fl], [K, !fl], [wB, !fl]]) { const o = rev(l, on); for (let i = 1; i < o.length; i++) { const w = plane(o[i - 1], o[i]); if (w.L > 0.05) box(B, w, 0, w.L, EAVE - 0.32, EAVE + 0.02, 0, 0.4, LIST); } }
  for (const [l] of ends) { const w = plane(...l); box(B, w, 0, w.L, EAVE - 0.32, EAVE + 0.3, 0, 0.25, LIST); }
  // Vindskupor mot gatan, var 3,4 m
  for (const [l, on, s0, s1] of [[front, fl, 2.5, h.tail ? 8 : 6], [wF, fl, h.flat + 5.5, 2.5]]) {
    const L = len(l), n = Math.floor((L - s0 - s1) / 3.4);
    for (let i = 0; i <= n; i++) {
      const c = s0 + (i * (L - s0 - s1)) / n, hw = (i * 7) % 5 < 2 ? 1.05 : 0.75, p0 = along(l, c - hw), p1 = along(l, c + hw), w = on ? plane(p1, p0) : plane(p0, p1), W = w.L, p = w.P, side = p(1, 0), o = p(0, 0), sx = side[0] - o[0], sz = side[2] - o[2];
      rect(B, w, 0, W, 28.35, 28.55, '#58756a', -0.75); pane(B, w, 0, W, 28.55, 29.95, { d: -0.75, deep: 0.04, cols: W > 1.8 ? [0.5] : [], sill: null, t: 0.1 });
      for (const [x, q] of [[-0.1, -1], [W + 0.1, 1]]) R.tri(p(x, 28.35, -0.7), p(x, 30.05, -0.7), p(x, 30.55, -2.5), [q * sx, 0, q * sz], '#58756a');
      R.quad(p(-0.14, 30.05, -0.55), p(W + 0.14, 30.05, -0.55), p(W + 0.14, 30.62, -2.6), p(-0.14, 30.62, -2.6), UP, '#8fac9e'); rect(B, w, -0.14, W + 0.14, 29.95, 30.05, '#88a597', -0.55);
    }
  }
  // Breda kupor och skorstenar på gårdssidan
  for (const [l, on, s0, s1] of [[K, !fl, 5, 8], [wB, !fl, h.flat + 8, 5]]) {
    const L = len(l), n = Math.max(1, Math.round((L - s0 - s1) / 8));
    for (let i = 0; i <= n; i++) {
      const c = s0 + (i * (L - s0 - s1)) / n, p0 = along(l, c - 2.2), p1 = along(l, c + 2.2), w = on ? plane(p1, p0) : plane(p0, p1), W = w.L, p = w.P, side = p(1, 0), o = p(0, 0), sx = side[0] - o[0], sz = side[2] - o[2], G = '#8ba799';
      rect(B, w, 0, W, 28.1, 28.35, WALL, -1.2); for (const [a, b] of [[0, 0.5], [W / 2 - 0.6, W / 2 + 0.6], [W - 0.5, W]]) rect(B, w, a, b, 28.35, 30.3, WALL, -1.2);
      pane(B, w, 0.5, W / 2 - 0.6, 28.35, 30.3, { d: -1.2, deep: 0.08, sill: null }); pane(B, w, W / 2 + 0.6, W - 0.5, 28.35, 30.3, { d: -1.2, deep: 0.08, sill: null });
      for (const [x, q] of [[0, -1], [W, 1]]) R.quad(p(x, 28.1, -1.2), p(x, 30.4, -1.2), p(x, 31.2, -2.9), p(x, 28.1, -2.9), [q * sx, 0, q * sz], WALL);
      R.quad(p(-0.15, 30.3, -1), p(W / 2, 30.75, -1), p(W / 2, 31.7, -3.4), p(-0.15, 31.1, -3.2), UP, G); R.quad(p(W / 2, 30.75, -1), p(W + 0.15, 30.3, -1), p(W + 0.15, 31.1, -3.2), p(W / 2, 31.7, -3.4), UP, G);
      B.quad(p(-0.15, 30.3, -1.05), p(W + 0.15, 30.3, -1.05), p(W / 2, 30.75, -1.05), p(W / 2, 30.75, -1.05), '#88a597');
      if (i < n) { const a = along(l, c + 3.5), b = along(l, c + 4.6), w2 = on ? plane(b, a) : plane(a, b); box(B, w2, 0, w2.L, 31, 34.1, -6, -5.1, i % 3 === 1 ? '#2f3234' : '#6b4a3c', true); }
    }
  }
  // Ljuskupoler och fläktar på butikstaket
  const mid = (s) => { const a = along(h.deck, len(h.deck) * s), b = along(front, len(front) * s); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  if (fl) for (let i = 1; i < 12; i++) { const [x, z] = mid(i / 12); for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, b = a + Math.PI / 4; R.tri([x, DECK + 0.45, z], [x + Math.cos(a) * 0.65, DECK + 0.12, z + Math.sin(a) * 0.65], [x + Math.cos(b) * 0.65, DECK + 0.12, z + Math.sin(b) * 0.65], UP, '#cfd6d8'); } }
  for (const s of fl ? [0.05, 0.94] : [0.25, 0.32, 0.62, 0.8]) { const [x, z] = mid(s), [x2, z2] = mid(s + 0.03); B.beam([x, DECK, z], [x2, DECK, z2], 1.5, 1.2, '#2c3032'); }
}

// Skyltarna: en gemensam ritad bild
function signMesh() {
  const n = signs.length, cv = document.createElement('canvas'); cv.width = 1024; cv.height = n * 96; const g = cv.getContext('2d'), p = [], uv = [], nn = [];
  signs.forEach(({ w, s, sw, y, h, t: [text, bg, fg] }, i) => {
    g.fillStyle = bg; g.fillRect(0, i * 96, 1024, 96); g.fillStyle = fg; g.font = 'bold 66px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(text).width || 1, asp = sw / h; g.save(); g.translate(512, i * 96 + 50); g.scale(Math.min(1024 / (asp * 96), 940 / tw), 1); g.fillText(text, 0, 0); g.restore();
    const a = w.P(s - sw / 2, y, 0.3), b = w.P(s + sw / 2, y, 0.3), v0 = 1 - (i + 0.98) / n, v1 = 1 - (i + 0.02) / n, c = [b[0], y + h, b[2]], d = [a[0], y + h, a[2]], N = [-(b[2] - a[2]) / sw, 0, (b[0] - a[0]) / sw];
    for (const [q, u, v] of [[a, 0, v0], [b, 1, v0], [c, 1, v1], [a, 0, v0], [c, 1, v1], [d, 0, v1]]) { p.push(...q); uv.push(u, v); nn.push(...N); }
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return new THREE.Mesh(geo({ p, n: nn, uv }), new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12 }));
}

export function buildTorget() {
  const out = new THREE.Group(); out.name = 'järnvägstorget'; signs.length = 0;
  const add = (o, mat, name) => { const m = new THREE.Mesh(geo(o), mat); m.name = name; out.add(m); };
  const tak = material('tak'), puts = material('puts');
  for (const h of HOUSES) { const B = new Build(), R = new Roof(); house(h, B, R); add(B, puts, 'svängda huset ' + h.id); add(R, tak, 'koppartak ' + h.id); }
  { const m = signMesh(); m.name = 'butiksskyltar'; out.add(m); }
  return out;
}
