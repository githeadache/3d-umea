import { groundAt } from './terrain.js';

// Höjdprofiler för broar och deras påfarter.
//  - Bro-delar som möts ände mot ände slås ihop till en bro (annars dyker brobanan ned till marken i skarven).
//  - Brobanan ligger rakt mellan landfästena, med en svag överhöjning (högst 0,5 m, 5 %).
//  - Det som korsar under bron kräver fri höjd: bilväg 4,6 m, gång-/cykelväg 2,6 m, järnväg 5,9 m
//    (plus ca 1 m konstruktion). Över älven: 9 m (breda broar) eller 6 m.
//  - Räcker inte höjden höjs vägen redan före bron, på en bank med begränsad lutning (bil 5 %,
//    gång 7 %, järnväg 3 %). Banken följer vägen bort från bron fram till närmaste korsning.
// Höjderna är modellerade, inte uppmätta: OSM saknar höjder och markmodellen (20 m rutor) är för grov
// för att visa bankar och broar.

const gy = (x, z) => Math.max(0, groundAt(x, z));
const PATHK = new Set(['footway', 'cycleway', 'path', 'pedestrian', 'steps', 'track', 'bridleway']);
const cls = (r) => (r.rail ? 'rail' : r.w >= 4 && !PATHK.has(r.k) ? 'car' : 'path');
const CLEAR = { car: 5.6, path: 3.6, rail: 6.9 };
const GRADE = { car: 0.05, path: 0.07, rail: 0.03 };
// Brantast tillåtna påfart när korsningen ligger nära bron: då blir den fria höjden lägre än önskat
const GMAX = { car: 0.1, path: 0.12, rail: 0.05 };
const EXT = { car: 200, path: 80, rail: 220 };
const STEP = 2;
const K = (p) => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);

const memo = new WeakMap();
export function profiles(data) {
  if (memo.has(data)) return memo.get(data);
  const ways = [
    ...data.roads.map((r) => ({ p: r.p, w: r.w, k: r.k, b: !!r.b, rail: false })),
    ...(data.rail || []).map((r) => ({ p: r.p, w: 3.5, k: 'rail', b: !!r.b, rail: true })),
  ].filter((r) => r.p.length > 1);
  for (const r of ways) { r.c = cls(r); r.keys = r.p.map(K); }
  // Armar per hörn och grupp (en väg genom hörnet = 2 armar, en vägände = 1). 3+ armar = korsning.
  const arms = { car: new Map(), path: new Map(), rail: new Map() };
  const at = new Map(); // hörn → [väg, index]
  for (const r of ways) r.keys.forEach((k, i) => {
    const a = i === 0 || i === r.p.length - 1 ? 1 : 2;
    const groups = r.c === 'car' ? ['car', 'path'] : [r.c];
    for (const g of groups) arms[g].set(k, (arms[g].get(k) || 0) + a);
    if (!at.has(k)) at.set(k, []);
    at.get(k).push([r, i]);
  });
  const dirAt = (p, q) => { const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; };

  // 1) Broar: kedjor av brodelar
  const used = new Set(), chains = [];
  for (const r0 of ways) {
    if (!r0.b || used.has(r0)) continue;
    used.add(r0);
    let pts = r0.p.slice(), members = [r0];
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const n = pts.length, end = pts[n - 1], d = dirAt(pts[n - 2], end);
        let best = null, bc = 0.7;
        for (const [r, i] of at.get(K(end)) || []) {
          if (!r.b || used.has(r) || r.c !== r0.c || (i !== 0 && i !== r.p.length - 1)) continue;
          const nxt = i === 0 ? r.p[1] : r.p[r.p.length - 2], c = d[0] * (nxt[0] - end[0]) + d[1] * (nxt[1] - end[1]);
          const cc = c / (Math.hypot(nxt[0] - end[0], nxt[1] - end[1]) || 1);
          if (cc > bc) { bc = cc; best = [r, i]; }
        }
        if (!best) break;
        const [r, i] = best;
        used.add(r); members.push(r);
        pts = pts.concat((i === 0 ? r.p : r.p.slice().reverse()).slice(1));
      }
      pts.reverse();
    }
    chains.push({ pts, members, c: r0.c, w: Math.max(...members.map((m) => m.w)), k: r0.k, rail: r0.rail });
  }
  const bridgeKeys = new Set();
  for (const ch of chains) for (const m of ch.members) for (const k of m.keys) bridgeKeys.add(k);

  // 2) Påfarter: följ vägen bort från brons ände till närmaste korsning (högst EXT meter)
  function extend(ch, end, prev) {
    const out = [], g = ch.c;
    let cur = end, d = dirAt(prev, end), len = 0, curWay = null;
    const seen = new Set();
    while (len < EXT[g]) {
      let best = null, bc = 0.5;
      for (const [r, i] of at.get(K(cur)) || []) {
        if (r.b || r.c !== g || r === curWay || seen.has(r)) continue;
        for (const s of [1, -1]) {
          const j = i + s;
          if (j < 0 || j >= r.p.length) continue;
          const dd = dirAt(cur, r.p[j]), c = dd[0] * d[0] + dd[1] * d[1];
          if (c > bc) { bc = c; best = [r, i, s]; }
        }
      }
      if (!best) break;
      const [r, i, s] = best;
      seen.add(r); curWay = r;
      let j = i, stop = false;
      while (j + s >= 0 && j + s < r.p.length) {
        const a = r.p[j], b = r.p[j + s];
        len += Math.hypot(b[0] - a[0], b[1] - a[1]);
        out.push(b); d = dirAt(a, b); cur = b; j += s;
        const kb = r.keys[j];
        if ((arms[g].get(kb) || 0) >= 3 || bridgeKeys.has(kb) || len >= EXT[g]) { stop = true; break; }
      }
      if (stop) break;
    }
    return out;
  }

  // Det som korsar under bron
  const feats = ways.filter((r) => !r.b);
  const segX = (a, b, c, e) => {
    const d1x = b[0] - a[0], d1z = b[1] - a[1], d2x = e[0] - c[0], d2z = e[1] - c[1], den = d1x * d2z - d1z * d2x;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * d2z - (c[1] - a[1]) * d2x) / den, u = ((c[0] - a[0]) * d1z - (c[1] - a[1]) * d1x) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
  };

  const list = [];
  for (const ch of chains) {
    const n = ch.pts.length;
    const pre = extend(ch, ch.pts[0], ch.pts[1]).reverse(), post = extend(ch, ch.pts[n - 1], ch.pts[n - 2]);
    const line = [...pre, ...ch.pts, ...post];
    // Sträcka längs linjen; brons början och slut
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const sA = cum[pre.length], sB = cum[pre.length + n - 1], S = cum[cum.length - 1];
    if (S < 0.5) continue;
    // Krav på höjd under bron
    const req = [];
    const own = new Set(ch.members.flatMap((m) => m.keys));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of ch.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (const f of feats) {
      if (f.keys.some((k) => own.has(k)) || sB - sA < (f.rail ? 3.5 : f.w) + 3) continue; // för kort bro för att spänna över den
      let fx0 = Infinity, fx1 = -Infinity, fz0 = Infinity, fz1 = -Infinity;
      for (const [x, z] of f.p) { fx0 = Math.min(fx0, x); fx1 = Math.max(fx1, x); fz0 = Math.min(fz0, z); fz1 = Math.max(fz1, z); }
      if (fx1 < x0 || fx0 > x1 || fz1 < z0 || fz0 > z1) continue;
      for (let i = pre.length + 1; i < pre.length + n; i++) {
        const a = line[i - 1], b = line[i];
        for (let j = 1; j < f.p.length; j++) {
          const t = segX(a, b, f.p[j - 1], f.p[j]);
          if (t == null) continue;
          const s = cum[i - 1] + (cum[i] - cum[i - 1]) * t;
          if (s - sA < 2 || sB - s < 2) continue; // vid landfästet: anslutande väg, inte under bron
          const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
          req.push({ s, h: gy(x, z) + 0.12 + CLEAR[f.c] + (ch.rail ? 0.4 : 0), x, z });
        }
      }
    }
    // Resampla var 2:a meter
    const P = Math.max(2, Math.ceil(S / STEP) + 1);
    const X = new Float32Array(P), Z = new Float32Array(P), Yv = new Float32Array(P), G = new Float32Array(P), BR = new Uint8Array(P), SS = new Float32Array(P);
    let seg = 1;
    for (let q = 0; q < P; q++) {
      const s = Math.min(S, (q * S) / (P - 1));
      while (seg < line.length - 1 && cum[seg] < s) seg++;
      const f = (s - cum[seg - 1]) / ((cum[seg] - cum[seg - 1]) || 1);
      X[q] = line[seg - 1][0] + (line[seg][0] - line[seg - 1][0]) * f; Z[q] = line[seg - 1][1] + (line[seg][1] - line[seg - 1][1]) * f;
      G[q] = gy(X[q], Z[q]); SS[q] = s; BR[q] = s >= sA - 0.01 && s <= sB + 0.01 ? 1 : 0;
    }
    // Vatten under bron (markmodellen under älvens yta)
    let water = 0;
    for (let q = 0; q < P; q++) if (BR[q] && groundAt(X[q], Z[q]) < -0.3) water += S / (P - 1);
    if (water > 0) {
      const hw = water > 40 ? (ch.rail || ch.w >= 6 ? 9 : 6) : 1.5;
      for (let q = 0; q < P; q++) if (BR[q] && groundAt(X[q], Z[q]) < -0.3) req.push({ s: SS[q], h: hw, water: true });
    }
    // En bro som slutar mitt över vattnet (ofullständig i OSM) hålls på brohöjd i änden
    const wet = (p) => groundAt(p[0], p[1]) < -0.3, hW = Math.max(0, ...req.filter((r) => r.water).map((r) => r.h));
    const gA = wet(ch.pts[0]) ? hW : gy(...ch.pts[0]) + 0.12, gB = wet(ch.pts[n - 1]) ? hW : gy(...ch.pts[n - 1]) + 0.12;
    const y0 = pre.length ? G[0] + 0.12 : gA, y1 = post.length ? G[P - 1] + 0.12 : gB, gc = GRADE[ch.c], gm = GMAX[ch.c];
    for (const r of req) { r.want = r.h; r.h = Math.min(r.h, y0 + gm * r.s, y1 + gm * (S - r.s)); }
    for (let q = 0; q < P; q++) {
      const s = SS[q];
      let y = G[q] + 0.12;
      if (BR[q]) {
        const t = (s - sA) / ((sB - sA) || 1);
        y = Math.max(y, gA + (gB - gA) * t + Math.min(0.5, 0.05 * Math.min(s - sA, sB - s)));
      }
      for (const r of req) {
        if (r.h <= 0) continue;
        const left = s < r.s;
        const g = Math.max(gc, left ? (r.h - y0) / (r.s || 1) : (r.h - y1) / ((S - r.s) || 1));
        y = Math.max(y, r.h - g * Math.abs(s - r.s));
      }
      Yv[q] = y;
    }
    // Mjuka övergångar (vertikalkurvor)
    for (let pass = 0; pass < 2; pass++) {
      const src = Yv.slice();
      for (let q = 1; q < P - 1; q++) {
        let a = 0, c = 0;
        const m = Math.min(3, q, P - 1 - q);
        for (let o = -m; o <= m; o++) { a += src[q + o]; c++; }
        Yv[q] = a / c;
      }
    }
    for (let q = 0; q < P; q++) Yv[q] = Math.max(Yv[q], G[q] + 0.12);
    Yv[0] = y0; Yv[P - 1] = y1;
    let peak = 0;
    for (let q = 0; q < P; q++) peak = Math.max(peak, Yv[q] - G[q]);
    list.push({ x: X, z: Z, y: Yv, g: G, br: BR, s: SS, w: ch.w, c: ch.c, k: ch.k, rail: ch.rail, req, len: sB - sA, ramp: S - (sB - sA), peak });
  }

  // Rumsligt index över profilernas segment
  const CELL = 32, grid = new Map();
  for (const pr of list) for (let q = 1; q < pr.x.length; q++) {
    const a = Math.floor(Math.min(pr.x[q - 1], pr.x[q]) / CELL), b = Math.floor(Math.max(pr.x[q - 1], pr.x[q]) / CELL);
    const c = Math.floor(Math.min(pr.z[q - 1], pr.z[q]) / CELL), d = Math.floor(Math.max(pr.z[q - 1], pr.z[q]) / CELL);
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) {
      const k = i * 100003 + j;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(pr, q);
    }
  }
  // Höjd för ett fordon/en punkt: brobana eller bank om punkten ligger på en (och går åt samma håll), annars marken
  function elevAt(x, z, tx = 0, tz = 0) {
    let best = Infinity, y = null;
    const cell = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
    if (cell) for (let i = 0; i < cell.length; i += 2) {
      const pr = cell[i], q = cell[i + 1];
      if (pr.rail) continue;
      const ax = pr.x[q - 1], az = pr.z[q - 1], dx = pr.x[q] - ax, dz = pr.z[q] - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      const tol = pr.w / 2 + (pr.br[q] || pr.br[q - 1] ? 2.5 : 1.2);
      if (d > tol || d >= best) continue;
      if ((tx || tz) && Math.abs(tx * dx + tz * dz) / Math.sqrt(L2) < 0.8) continue;
      best = d; y = pr.y[q - 1] + (pr.y[q] - pr.y[q - 1]) * t;
    }
    return y ?? gy(x, z) + 0.12;
  }
  const res = { list, elevAt };
  memo.set(data, res);
  return res;
}
