import * as THREE from 'three';
import { TOWER, TERMINAL, HALLEN, PLATFORMS, GANTRY, len, along } from './torget-plan.js';
import { surfaceAt } from './terrain.js';
import { Build } from './station.js';
import { plane, rect, box, pane, Roof, geo, material } from './torget.js';

// Området runt Umeå C: det vita bostadshuset vid torget, bussterminalen med sina hållplatstak, den öppna stationshallen,
// plattformstaken med undersida av trä, kontaktledningsbryggor, bullerskärm och cykeltak på Hagasidan.
// Ritat för hand efter kommunens snedbilder, laserdata och foton på plats (mått i torget-plan.js).
const UP = [0, 1, 0], last = (l) => l[l.length - 1], lerp = (a, b, t) => a + (b - a) * t;
const PUTS = '#d9d5cc', PUTS2 = '#c9c4b9', GRON = '#4d7a66', GRON2 = '#9fb6aa', PLAT = '#8b9297', PLAT2 = '#a5abaf', STAL = '#7e868a', VIT = '#dcdcd8', TRA = '#b08a5c', GLAS = '#7f9a98', BETONG = '#a9a69f';

// ---------- Bostadshuset ----------
const F0 = 15.3, FH = 3.05, TAK = 30.7;
function towerSide(B, line, cols, g0, ground) {
  const L = len(line), k = L / cols.reduce((s, c) => s + c[0], 0); let s = 0;
  for (const [cw, type, band] of cols) {
    const w = plane(along(line, s), along(line, s + cw * k)), W = w.L, m = W / 2; s += cw * k;
    if (ground) ground(w, W, m, type); else rect(B, w, 0, W, g0, F0, PUTS2);
    for (let f = 0; f < 5; f++) {
      const b = F0 + FH * f, e = f === 4 ? TAK : b + FH, hw = type === 'g' ? 1.1 : 0.78, y0 = type === 'g' ? b + 0.1 : b + 0.95, y1 = b + 2.3;
      rect(B, w, 0, m - hw, b, e, PUTS); rect(B, w, m + hw, W, b, e, PUTS); rect(B, w, m - hw, m + hw, b, y0, PUTS); rect(B, w, m - hw, m + hw, y1, e, PUTS);
      pane(B, w, m - hw, m + hw, y0, y1, { cols: [0.5], frame: '#eceae4', sill: type === 'g' ? null : '#b9b6ae' });
      if (band) box(B, w, 0, W, b - 0.06, b + 0.06, 0, 0.05, '#bdb8ad');
      if (type === 'g') { // inglasad balkong: vit front, gröna glaspartier
        const h = 1.45, d = 1.6; box(B, w, m - h, m + h, b - 0.1, b + 1, 0, d, '#e2e0da');
        rect(B, w, m - h, m + h, b + 2.75, b + 2.95, GRON, d); for (let i = 0; i < 3; i++) { const a = m - h + (i * 2 * h) / 3, c = a + (2 * h) / 3; rect(B, w, a, a + 0.07, b + 1, b + 2.75, GRON, d); rect(B, w, c - 0.07, c, b + 1, b + 2.75, GRON, d); rect(B, w, a + 0.07, c - 0.07, b + 1, b + 2.75, i % 2 ? '#51686a' : '#465c60', d); }
        const p = w.P; for (const [x, a, c] of [[m - h, 0, d], [m + h, d, 0]]) { B.quad(p(x, b + 1, a), p(x, b + 1, c), p(x, b + 2.95, c), p(x, b + 2.95, a), '#4b6265'); }
      }
    }
    if (type === 'g') { const p = w.P, h = 1.6; B.quad(p(m - h, TAK - 0.55, 1.75), p(m + h, TAK - 0.55, 1.75), p(m + h, TAK - 0.1, 0), p(m - h, TAK - 0.1, 0), PLAT); rect(B, w, m - h, m + h, TAK - 0.7, TAK - 0.55, PLAT, 1.75); }
  }
}
function tower(B, R, signs) {
  const { E, W } = TOWER, g = 10.9, doors = (w, WW, m) => { rect(B, w, 0, WW, g, F0, PUTS2); box(B, w, m - 0.9, m + 0.9, g, 13.9, 0, 0.06, '#e6e4dd'); rect(B, w, m - 0.75, m + 0.75, g, 13.75, GRON, 0.08); };
  const north = [];
  towerSide(B, E, [[4.1, 'w', 1], [4.1, 'w', 1], [4.1, 'w', 1], [4, 'w'], [4, 'g'], [4, 'w'], [4.1, 'w', 1], [4.1, 'w', 1], [4.1, 'w', 1]], g, (w, WW, m) => {
    const i = north.length; north.push(w);
    if (i < 3) return doors(w, WW, m);
    if (i < 6) { rect(B, w, 0, WW, g, F0, PUTS2); box(B, w, 0, WW, g, 14.9, 0, 2.6, '#bab6ac'); box(B, w, 0, WW, 14.9, 15.05, 0, 2.7, '#6f6a60'); box(B, w, 0, WW, 15.9, 15.95, 2.55, 2.6, STAL, true); for (let x = 0.1; x < WW; x += 1.3) box(B, w, x, x + 0.05, 15.05, 15.95, 2.55, 2.6, STAL, true); rect(B, w, 0.5, WW - 0.5, 12.2, 14, '#3e4a4e', 2.62); return undefined; }
    rect(B, w, 0, WW, g, 11.7, PUTS2); rect(B, w, 0, 0.3, 11.7, 13.8, PUTS2); rect(B, w, WW - 0.3, WW, 11.7, 13.8, PUTS2); rect(B, w, 0, WW, 13.8, F0, PUTS2); pane(B, w, 0.3, WW - 0.3, 11.7, 13.8, { cols: [0.5], frame: '#d9d7d0', sill: null, blind: 0 });
    box(B, w, 0, WW, 14.05, 14.65, 0, 0.18, '#a8343a'); if (i === 7) signs.push([w, m]); return undefined;
  });
  towerSide(B, [last(E), W[0]], [[4, 'g'], [4, 'w'], [4, 'w']], g); towerSide(B, W, [[3.6, 'w'], [4, 'g'], [4.2, 'w'], [4, 'g'], [4.2, 'w'], [4.2, 'w'], [4, 'g'], [4, 'w'], [4, 'g'], [3.6, 'w']], g); towerSide(B, [last(W), E[0]], [[4.2, 'w'], [4.2, 'w'], [4.6, 'g']], g);
  // Plåttak: brutet, valmat åt båda hållen
  const Wr = W.slice().reverse(), lw = len(Wr), le = len(E), st = [[-0.6, 0], [0.5, 0.05], [2.4, 1], [6, 2]]; for (let s = 10; s < 29; s += 4) st.push([s, 2]); st.push([lw - 6, 2], [lw - 2.4, 1], [lw - 0.5, 0.05], [lw + 0.6, 0]);
  const at = (l, s, L) => { const t = Math.max(0, Math.min(L, s)), p = along(l, t); if (s >= 0 && s <= L) return p; const q = along(l, s < 0 ? 1 : L - 1), d = Math.abs(t - s); return [p[0] + (p[0] - q[0]) * d, p[1] + (p[1] - q[1]) * d]; };
  const prof = st.map(([s, lv]) => { const a = at(Wr, s, lw), b = at(E, (s * le) / lw, le), D = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / D, dz = (b[1] - a[1]) / D, cap = lv >= 2 ? 99 : TAK + 0.1 + lv * 1.95; return [[-0.6, TAK], [0.5, TAK + 0.12], [2.4, 32.75], [D / 2, 33.9], [D - 2.4, 32.75], [D - 0.5, TAK + 0.12], [D + 0.6, TAK]].map(([d, y]) => [a[0] + dx * d, Math.min(y, cap), a[1] + dz * d]); });
  for (let i = 1; i < prof.length; i++) for (let k = 1; k < 7; k++) { const a = prof[i - 1], b = prof[i], edge = k === 1 || k === 6 || i === 1 || i === prof.length - 1; R.quad(a[k - 1], b[k - 1], b[k], a[k], UP, edge ? '#7d7264' : k === 2 || k === 5 ? '#8fa99c' : GRON2, edge || i < 4 || i > prof.length - 4 ? 0 : st[i - 1][0] + 1, edge || i < 4 || i > prof.length - 4 ? 0 : st[i][0] + 1); }
  for (const l of [E, [last(E), W[0]], W, [last(W), E[0]]]) for (let i = 1; i < l.length; i++) { const w = plane(l[i - 1], l[i]); box(B, w, -0.1, w.L + 0.1, TAK - 0.28, TAK + 0.02, 0, 0.62, '#cfcac0'); }
  { const q = along(Wr, lw / 2), r = along(E, le / 2), c = [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2], w = plane([c[0], c[1] + 1.8], [c[0] + 0.5, c[1] - 1.8]); box(B, w, 0, 3.6, 33, 35.1, -1.2, 1.2, GRON2, true); }
}

// ---------- Bussterminalen ----------
function terminal(B, R) {
  const { street, yard } = TERMINAL, g = 10.9, hs = 16.5, hy = 15, ring = [...street, ...yard.slice().reverse()], ns = street.length, p = ring.map((q, i) => [q[0], i < ns ? hs : hy, q[1]]);
  for (const t of THREE.ShapeUtils.triangulateShape(ring.map((q) => new THREE.Vector2(...q)), [])) R.tri(...t.map((i) => p[i]), UP, PLAT2, ...t.map((i) => (ring[i][0] * 0.81 + ring[i][1] * 0.59) + 900));
  // Mot Järnvägsallén: ljus plåt med ett lågt fönsterband. Gatan ligger norr om huset
  for (let i = ns - 1; i > 0; i--) { const l = plane(street[i], street[i - 1]), n = Math.max(1, Math.round(l.L / 3)); for (let k = 0; k < n; k++) { const a = (k * l.L) / n, b = ((k + 1) * l.L) / n; rect(B, l, a, b, g, 13.6, '#b9bab6'); rect(B, l, a, a + 0.15, 13.6, 15, '#b9bab6'); rect(B, l, b - 0.15, b, 13.6, 15, '#b9bab6'); pane(B, l, a + 0.15, b - 0.15, 13.6, 15, { deep: 0.08, frame: '#8d9496', sill: null, blind: 0 }); rect(B, l, a, b, 15, hs, '#aeb1b0'); } box(B, l, 0, l.L, hs - 0.25, hs + 0.1, 0, 0.5, PLAT); }
  // Mot bussarna: glas i sicksack och ett smalt skärmtak vid varje hållplats
  for (let i = 1; i < yard.length; i++) {
    const w = plane(yard[i - 1], yard[i]), W = w.L, bay = i % 2 === 1;
    if (W < 0.3) continue;
    rect(B, w, 0, W, g, 11.8, '#8b5a4a'); if (W > 1.2) { const n = Math.max(1, Math.round(W / 1.5)); for (let k = 0; k < n; k++) { const a = (k * W) / n, b = ((k + 1) * W) / n; pane(B, w, a, b, 11.8, 14.5, { deep: 0.05, frame: '#5d666a', t: 0.05, rows: [0.75], sill: null, rev: '#5d666a', blind: 0 }); } } else rect(B, w, 0, W, 11.8, 14.5, '#5d666a');
    rect(B, w, 0, W, 14.5, hy, PLAT); box(B, w, 0, W, hy - 0.22, hy + 0.06, 0, 0.4, '#70777b');
    if (!bay || W < 4) continue;
    const c = W * 0.72, q = w.P, h = 1.15, D = 7.2; // skärmtaket
    R.quad(q(c - h, 14.85, 0.2), q(c + h, 14.85, 0.2), q(c + h, 14.5, D), q(c - h, 14.5, D), UP, PLAT2, 0, 0); B.quad(q(c - h, 14.25, D), q(c + h, 14.25, D), q(c + h, 14.5, D), q(c - h, 14.5, D), '#676e72');
    B.quad(q(c - h, 14.6, 0.2), q(c - h, 14.25, D), q(c - h, 14.5, D), q(c - h, 14.85, 0.2), '#676e72'); B.quad(q(c + h, 14.25, D), q(c + h, 14.6, 0.2), q(c + h, 14.85, 0.2), q(c + h, 14.5, D), '#676e72'); B.quad(q(c - h, 14.6, 0.2), q(c + h, 14.6, 0.2), q(c + h, 14.25, D), q(c - h, 14.25, D), '#8a9093');
    for (const x of [-0.8, 0.8]) { const a = q(c + x, 11, D - 0.6); B.beam([a[0], surfaceAt(a[0], a[2]) - 0.1, a[2]], [a[0] + 0.1, surfaceAt(a[0], a[2]) - 0.1, a[2]], 0.1, 14.35 - surfaceAt(a[0], a[2]), '#4c5356'); }
    { const a = q(c - 0.9, 0, 3), b = q(c + 0.9, 0, 3), y = surfaceAt(a[0], a[2]); B.beam([a[0], y + 0.42, a[2]], [b[0], y + 0.42, b[2]], 0.4, 0.07, '#8a6a48'); for (const z of [a, b]) B.beam([z[0], y, z[2]], [z[0] + 0.06, y, z[2]], 0.35, 0.42, '#4c5356'); }
  }
}

// ---------- Stationshallen: ett svävande vitt tak på smala pelare, glasväggar runt trappan ----------
function hall(B, R, G) {
  const c = HALLEN, m = [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2], inn = (p, t) => [lerp(p[0], m[0], t), lerp(p[1], m[1], t)], y0 = 15.85, y1 = 16.15, top = 17.25;
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], w = plane(b, a), q = (p, y) => [p[0], y, p[1]], ia = inn(a, 0.82), ib = inn(b, 0.82);
    rect(B, w, 0, w.L, y0, y1, VIT); R.quad(q(a, y1), q(b, y1), q(ib, top), q(ia, top), UP, '#b4babd', 1 + i * 20, 1 + i * 20 + w.L); R.quad(q(a, y0), q(b, y0), q(ib, y0 + 0.75), q(ia, y0 + 0.75), [0, -1, 0], '#cfd0cc');
    const pa = inn(a, 0.22), pb = inn(b, 0.22), n = 4; for (let k = 0; k < n; k++) { const x = lerp(pa[0], pb[0], k / n), z = lerp(pa[1], pb[1], k / n), g = surfaceAt(x, z); B.beam([x, g - 0.1, z], [x + 0.12, g - 0.1, z], 0.12, y0 - g + 0.35, '#b7bbbb'); const x2 = lerp(pa[0], pb[0], (k + 1) / n), z2 = lerp(pa[1], pb[1], (k + 1) / n); const g2 = plane([x2, z2], [x, z]); rect(G, g2, 0.06, g2.L - 0.06, Math.max(g, surfaceAt(x2, z2)) + 0.1, y0 + 0.1, GLAS); }
  }
  R.quad(...c.map((p) => { const q = inn(p, 0.82); return [q[0], top, q[1]]; }), UP, '#b4babd'); R.quad(...c.map((p) => { const q = inn(p, 0.82); return [q[0], y0 + 0.75, q[1]]; }), [0, -1, 0], '#cfd0cc');
  for (let k = 1; k < 5; k++) { const t = k / 5, a = [lerp(c[0][0], c[3][0], t), lerp(c[0][1], c[3][1], t)], b = [lerp(c[1][0], c[2][0], t), lerp(c[1][1], c[2][1], t)], s = (p, o, u) => [lerp(p[0], o[0], u), lerp(p[1], o[1], u)], p = s(a, b, 0.08), q = s(a, b, 0.92); B.beam([p[0], y0 - 0.12, p[1]], [q[0], y0 - 0.12, q[1]], 0.2, 0.34, VIT); }
}

// ---------- Plattformstaken: välvd plåtrygg på betongpelare, undersida av träribbor, vita gavlar ----------
function platform({ a, b, deep }, B, R, W) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), w = plane(a, b), g = 12, k = deep / 3.8; // utåt (d) = mot spåret
  const out = [[0.1, 2.9], [0, 3.6], [0.22, 4.2], [0.7, 4.6], [1.5, 4.85], [2.6, 5], [3.8, 5.15]].map(([d, y]) => [(d - 1.9) * k, g + y]), inr = [[0.32, 2.9], [0.3, 3.5], [0.55, 4], [1, 4.3], [1.7, 4.52], [2.7, 4.75], [3.8, 5.02]].map(([d, y]) => [(d - 1.9) * k, g + y]);
  const q = (s, p) => w.P(s, p[1], p[0]), o0 = w.P(0, 0, 0), n = w.P(0, 0, 1), nx = n[0] - o0[0], nz = n[2] - o0[2];
  for (let i = 1; i < out.length; i++) {
    const back = i < 4 ? -1 : 0; R.quad(q(0, out[i - 1]), q(L, out[i - 1]), q(L, out[i]), q(0, out[i]), [back * nx, 0.6, back * nz], i < 4 ? '#b3b8ba' : '#4f5357', 1, 1 + L);
    for (let s = 0; s < L; s += 12) { const e = Math.min(L, s + 12); W.quad(q(s, inr[i - 1]), q(e, inr[i - 1]), q(e, inr[i]), q(s, inr[i]), [-back * nx, back ? -0.2 : -1, -back * nz], TRA, s + 1, e + 1); }
  }
  B.quad(q(0, last(inr)), q(L, last(inr)), q(L, last(out)), q(0, last(out)), VIT); B.quad(q(L, inr[0]), q(0, inr[0]), q(0, out[0]), q(L, out[0]), VIT); B.quad(q(0, inr[0]), q(L, inr[0]), q(L, out[0]), q(0, out[0]), VIT);
  for (const [s, f] of [[0, -1], [L, 1]]) for (let i = 1; i < out.length; i++) { const t = (z) => { const o = []; for (let j = 0; j < 4; j++) o.push(q(s + f * z, [out[i - 1], out[i], inr[i], inr[i - 1]][j])); return o; }, A = t(0.25); R.quad(...A, [f * (w.P(1, 0)[0] - w.P(0, 0)[0]), 0, f * (w.P(1, 0)[2] - w.P(0, 0)[2])], VIT); for (const pr of [out, inr]) R.quad(q(s, pr[i - 1]), q(s + f * 0.25, pr[i - 1]), q(s + f * 0.25, pr[i]), q(s, pr[i]), UP, VIT); }
  const m = Math.round(L / 6.6); for (let i = 0; i <= m; i++) {
    const s = 0.5 + (i * (L - 1)) / m, p = w.P(s, 0, -1.55 * k), y = surfaceAt(p[0], p[2]); box(B, w, s - 0.35, s + 0.35, y - 0.1, g + 3.5, -1.85 * k, -1.35 * k, BETONG, true); // pelare
    if (i % 3 === 1 && i < m) { box(B, w, s + 1.4, s + 3.2, y + 0.42, y + 0.5, -1.1, -0.65, '#8a6a48', true); for (const x of [1.5, 3]) box(B, w, s + x, s + x + 0.07, y, y + 0.42, -1.05, -0.7, '#4c5356', true); }
    if (i % 4 === 2) { box(B, w, s - 1, s + 1, g + 3.6, g + 4.1, 0.3, 0.4, '#23282a', true); for (const x of [-0.9, 0.9]) box(B, w, s + x, s + x + 0.04, g + 4.1, g + 4.7, 0.33, 0.37, STAL, true); }
  }
}

// ---------- Kontaktledning, bullerskärm, cykeltak och flaggor ----------
function gantries(B) {
  const H = 18.6, beams = GANTRY.map(([a, b]) => {
    for (const p of [a, b]) { const y = surfaceAt(...p); for (const s of [-0.2, 0.2]) B.beam([p[0] + s, y, p[1]], [p[0] + s + 0.09, y, p[1]], 0.09, H + 1.4 - y, '#8f979a'); for (let h = y + 0.6; h < H; h += 1.3) B.beam([p[0] - 0.2, h, p[1]], [p[0] + 0.28, h + 0.9, p[1]], 0.05, 0.05, '#8f979a'); }
    for (const [dy, t] of [[0, 0.1], [0.7, 0.1]]) B.beam([a[0], H + dy, a[1]], [b[0], H + dy, b[1]], t, t, '#8f979a');
    for (let i = 0; i < 12; i++) { const p = (t, y) => [lerp(a[0], b[0], t), H + y, lerp(a[1], b[1], t)]; B.beam(p(i / 12, i % 2 ? 0.7 : 0), p((i + 1) / 12, i % 2 ? 0 : 0.7), 0.05, 0.05, '#8f979a'); }
    return [0.28, 0.48, 0.68].map((t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
  });
  beams.forEach((r) => r.forEach(([x, z]) => B.beam([x, H - 1.1, z], [x + 0.06, H - 1.1, z], 0.06, 1.1, '#6c7376')));
  for (let i = 1; i < beams.length; i++) for (let k = 0; k < 3; k++) { const a = beams[i - 1][k], b = beams[i][k], n = 6; for (let j = 0; j < n; j++) { const p = (t, sag) => [lerp(a[0], b[0], t), H - (sag ? 0.15 + 3.2 * t * (1 - t) * 0.9 : 1.1), lerp(a[1], b[1], t)], t0 = j / n, t1 = (j + 1) / n; B.beam(p(t0, 1), p(t1, 1), 0.03, 0.03, '#3c4143'); B.beam(p(t0, 1).map((v, q) => (q === 1 ? v : v)), p(t0, 0), 0.015, 0.015, '#3c4143'); if (!j) B.beam(p(0, 0), p(1, 0), 0.03, 0.03, '#3c4143'); } }
}
function surroundings(B, R, G) {
  // Bullerskärm norr om spåren: betong nedtill, glas i stålram
  const a = [177, -510], b = [262, -448.4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = 34;
  for (let i = 0; i < n; i++) { const p = (k) => [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)], s = p(i), e = p(i + 1), y = 11.9; for (const w of [plane(s, e), plane(e, s)]) { rect(B, w, 0, w.L, y - 0.6, y + 0.9, '#b5b3ac', 0.1); rect(G, w, 0.05, w.L - 0.05, y + 0.95, y + 2.4, GLAS); } B.beam([s[0], y, s[1]], [s[0] + 0.1, y, s[1]], 0.1, 2.5, STAL); B.beam([s[0], y + 2.4, s[1]], [e[0], y + 2.4, e[1]], 0.1, 0.08, STAL); B.beam([s[0], y + 0.9, s[1]], [e[0], y + 0.9, e[1]], 0.26, 0.06, '#97958e'); } void L;
  // Femton cykeltak med växter på, mot Haga
  for (let i = 0; i < 15; i++) {
    const t = i / 14, x = lerp(68, 147.5, t), z = lerp(-603.8, -545.8, t), ux = 0.59, uz = -0.81, vx = 0.81, vz = 0.59, g = surfaceAt(x, z), P = (u, v, y) => [x + ux * u + vx * v, g + y, z + uz * u + vz * v];
    for (let k = 0; k < 6; k++) { const q = (j) => { const c = (j / 6) * Math.PI; return [Math.cos(c) * 1.5, 1.2 + Math.sin(c) * 1.1]; }, [v0, y0] = q(k), [v1, y1] = q(k + 1); R.quad(P(-2.4, v0, y0), P(2.4, v0, y0), P(2.4, v1, y1), P(-2.4, v1, y1), [vx * (v0 + v1), 1, vz * (v0 + v1)], k > 3 ? '#5c7a3c' : '#8fa5a3'); }
    for (const u of [-2.3, 0, 2.3]) for (const v of [-1.5, 1.5]) { const p = P(u, v, 0); B.beam(p, [p[0] + 0.06, p[1], p[2]], 0.06, 1.25, STAL); } for (let k = 0; k < 5; k++) { const p = P(-2 + k, -0.5, 0), q = P(-2 + k, 0.5, 0); B.beam([p[0], p[1] + 0.7, p[2]], [q[0], q[1] + 0.7, q[2]], 0.05, 0.05, STAL); }
  }
  for (const [x, z, c] of [[122.9, -484.9, '#e9e9e4'], [125.5, -483.2, '#d9b23a'], [128.2, -481.6, '#e9e9e4']]) { const g = surfaceAt(x, z); B.beam([x, g, z], [x + 0.08, g, z], 0.08, 7.5, '#d5d7d6'); for (const w of [plane([x + 0.1, z], [x + 1, z + 0.6]), plane([x + 1, z + 0.6], [x + 0.1, z])]) rect(B, w, 0, w.L, g + 4.2, g + 7.3, c); }
}

export function buildResecentrum() {
  const out = new THREE.Group(), B = new Build(), R = new Roof(), G = new Build(), W = new Roof(), signs = []; out.name = 'resecentrum';
  tower(B, R, signs); terminal(B, R); hall(B, R, G); for (const p of PLATFORMS) platform(p, B, R, W); gantries(B); surroundings(B, R, G);
  const add = (o, mat, name) => { const m = new THREE.Mesh(geo(o), mat); m.name = name; out.add(m); return m; };
  add(B, material('puts'), 'resecentrum'); add(R, material('tak'), 'resecentrum, tak');
  const trä = material('tak'); trä.emissive = new THREE.Color('#5a3d22'); trä.emissiveIntensity = 0.5; add(W, trä, 'plattformstak, träundersida');
  const glas = material('puts'); Object.assign(glas, { transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }); add(G, glas, 'glasväggar').userData.noCast = true;
  for (const [w, m] of signs) { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const g = cv.getContext('2d'); g.fillStyle = '#a8343a'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#fff'; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SIBYLLA', 128, 34); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const a = w.P(m - 1.6, 13.95, 0.24), b = w.P(m + 1.6, 14.75, 0.24), s = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshLambertMaterial({ map: t })); s.position.set((a[0] + b[0]) / 2, 14.35, (a[2] + b[2]) / 2); const n = w.P(m, 0, 1), o = w.P(m, 0, 0); s.rotation.y = Math.atan2(n[0] - o[0], n[2] - o[2]); s.name = 'skylt'; out.add(s); }
  return out;
}
