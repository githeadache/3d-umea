import * as THREE from 'three';
import { resample, normals, heightFn } from './bus.js';
import { carGeometry, CAR_COLORS } from './props.js';
import { groundAt } from './terrain.js';

// Biltrafik på OSM:s vägnät.
//  - Vägarna delas i kanter mellan korsningar; varje kant har ett körfält per tillåten riktning
//    (enkelriktat och rondeller följs). Bilarna håller höger.
//  - Bilföljning: avstånd till närmaste fordon (bil eller buss) framför i körfältet.
//  - Korsningar: en bil kör bara in när korsningen är tom (eller bara upptagen av bilar från
//    samma körfält). Företräde: större väg före mindre (huvudled), trafiken i en rondell före
//    infarterna, och mellan likvärdiga vägar högerregeln: väj för den som kommer från höger.

const RANK = {
  motorway: 5, trunk: 5, motorway_link: 4, trunk_link: 4, primary: 4, primary_link: 4, secondary: 4,
  secondary_link: 3, tertiary: 3, tertiary_link: 3, unclassified: 2, residential: 2, living_street: 1,
};
const VLIM = [0, 2.8, 8.3, 11.1, 13.9, 19.4]; // m/s per rang: gångfart, 30, 40, 50, 70 km/h
const STEP = 2, HALF = 2.15, ACC = 2.2, DEC = 4.5;

export function buildTraffic(data, { density = 1 / 280, max = 325 } = {}) {
  const hAt = heightFn(data);
  const CELL = 16, hash = new Map(); // rumsligt index över fordonen (fylls varje bildruta)
  // Vägar på marken och i tunnel (tunnlarna ritas inte; bilarna kör där under marken)
  const roads = [...data.roads, ...(data.tunnels || []).map((t) => ({ ...t, tu: 1 }))].filter((r) => RANK[r.k] && r.p.length > 1);
  const K = (p) => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
  // Hörn som delas av flera vägar (eller är vägändar) blir noder
  const deg = new Map();
  for (const r of roads) r.p.forEach((p, i) => { const k = K(p); deg.set(k, (deg.get(k) || 0) + (i === 0 || i === r.p.length - 1 ? 2 : 1)); });
  const nodes = new Map();
  const nodeAt = (p) => {
    const k = K(p);
    let n = nodes.get(k);
    if (!n) { n = { x: p[0], z: p[1], out: [], in: [], edges: new Set(), occ: new Set(), app: [], clear: 0, junction: false }; nodes.set(k, n); }
    return n;
  };
  // 1) Vägbitar mellan delade hörn
  let segs = [];
  for (const r of roads) {
    let start = 0;
    for (let i = 1; i < r.p.length; i++) {
      if (i < r.p.length - 1 && deg.get(K(r.p[i])) < 2) continue;
      const seg = r.p.slice(start, i + 1);
      start = i;
      segs.push({ p: seg, rA: RANK[r.k], rB: RANK[r.k], w: r.w, ra: !!r.ra, tu: !!r.tu, o: r.o || 0 });
    }
  }
  // 2) Slå ihop bitar genom punkter där bara två bitar möts (OSM delar vägar även utan korsning),
  //    så att korsningarna ligger i körfältens ändar och inte mitt i en kort stump
  {
    const ends = new Map();
    const addEnd = (k, sg) => { if (!ends.has(k)) ends.set(k, new Set()); ends.get(k).add(sg); };
    for (const sg of segs) { addEnd(K(sg.p[0]), sg); addEnd(K(sg.p[sg.p.length - 1]), sg); }
    const rev = (sg) => { sg.p.reverse(); sg.o = -sg.o; [sg.rA, sg.rB] = [sg.rB, sg.rA]; };
    for (const [k, set] of ends) {
      if (set.size !== 2) continue;
      let [a, b] = [...set];
      if (a === b || a.dead || b.dead) continue;
      // a ska sluta i k, b börja i k
      if (K(a.p[a.p.length - 1]) !== k) rev(a);
      if (K(b.p[0]) !== k) rev(b);
      if (K(a.p[a.p.length - 1]) !== k || K(b.p[0]) !== k) continue;
      if (a.o !== b.o || a.ra !== b.ra || a.tu !== b.tu) continue;
      if (K(a.p[0]) === K(b.p[b.p.length - 1])) continue; // skulle bli en slinga
      a.p = a.p.concat(b.p.slice(1)); a.rB = b.rB; a.w = Math.min(a.w, b.w);
      b.dead = true;
      const kb = K(b.p[b.p.length - 1]);
      ends.get(kb).delete(b); ends.get(kb).add(a);
      set.clear();
    }
    segs = segs.filter((sg) => !sg.dead);
  }
  // 3) Kanter och körfält (lane.rank = vägens klass där körfältet möter nästa korsning)
  const edges = [], lanes = [];
  for (const sg of segs) {
    const seg = sg.p;
    let L = 0;
    for (let k = 1; k < seg.length; k++) L += Math.hypot(seg[k][0] - seg[k - 1][0], seg[k][1] - seg[k - 1][1]);
    if (L < 0.5) continue;
    const pts = resample(seg.flat(), STEP), N = normals(pts), cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const e = { pts, N, cum, len: cum[cum.length - 1], rank: Math.max(sg.rA, sg.rB), w: sg.w, ra: sg.ra, tu: sg.tu, o: sg.o, y: null, a: nodeAt(seg[0]), b: nodeAt(seg[seg.length - 1]) };
    // Körfältets förskjutning åt höger: halva körbanan på dubbelriktade vägar, mitten på enkelriktade
    e.off = e.o ? 0 : Math.max(1.4, Math.min(2.4, e.w / 4));
    edges.push(e);
    e.a.edges.add(e); e.b.edges.add(e);
    if (e.o !== -1) { const l = { e, dir: 1, from: e.a, to: e.b, rank: sg.rB }; lanes.push(l); e.a.out.push(l); e.b.in.push(l); }
    if (e.o !== 1) { const l = { e, dir: -1, from: e.b, to: e.a, rank: sg.rA }; lanes.push(l); e.b.out.push(l); e.a.in.push(l); }
  }
  for (const n of nodes.values()) {
    // Korsning: tre eller fler vägar, eller en slinga som börjar och slutar i samma punkt
    n.junction = n.edges.size >= 3 || [...n.edges].some((e) => e.a === e.b);
    let w = 0;
    for (const e of n.edges) w = Math.max(w, e.w);
    n.clear = n.junction ? w / 2 + 1.5 : 0;
  }
  // Korsningarna i ett grovt rutnät (för bussarna)
  const jgrid = new Map();
  for (const n of nodes.values()) if (n.junction) { const k = Math.floor(n.x / 40) * 100003 + Math.floor(n.z / 40); if (!jgrid.has(k)) jgrid.set(k, []); jgrid.get(k).push(n); }
  const edgeY = (e) => {
    if (e.y) return e.y;
    e.y = new Float32Array(e.pts.length);
    if (e.tu) {
      // Tunnel: från mynningarna ned (högst 8 % lutning) till minst 6,5 m under markytan,
      // så att bilarna inte syns ovan jord mitt i tunneln
      const y0 = hAt(e.pts[0][0], e.pts[0][1]), y1 = hAt(e.pts[e.pts.length - 1][0], e.pts[e.pts.length - 1][1]);
      for (let i = 0; i < e.pts.length; i++) {
        const lin = y0 + ((y1 - y0) * e.cum[i]) / (e.len || 1), dEnd = Math.min(e.cum[i], e.len - e.cum[i]);
        const g = Math.max(0, groundAt(e.pts[i][0], e.pts[i][1]));
        e.y[i] = Math.max(lin - 0.08 * dEnd, Math.min(lin, g - 6.5));
      }
      return e.y;
    }
    for (let i = 0; i < e.pts.length; i++) {
      const a = e.pts[Math.max(0, i - 1)], b = e.pts[Math.min(e.pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      e.y[i] = hAt(e.pts[i][0], e.pts[i][1], (b[0] - a[0]) / L, (b[1] - a[1]) / L);
    }
    return e.y;
  };
  // ---------- Trafikljus ----------
  // OSM:s signalpunkter knyts till närmaste korsning (korsningens signal inom 30 m, övergångsställe
  // med signal inom 14 m). Korsningar närmare än 35 m varandra (t.ex. esplanadernas dubbla
  // korsningar) delar samma styrning. Två faser: huvudvägens riktning och den korsande.
  const nearJ = (x, z, r) => {
    const res = [], gx = Math.floor(x / 40), gz = Math.floor(z / 40);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of jgrid.get((gx + i) * 100003 + gz + j) || []) if (Math.hypot(n.x - x, n.z - z) < r) res.push(n);
    return res;
  };
  const sigNodes = new Set(), sg = data.signals || [];
  for (let i = 0; i < sg.length; i += 3) {
    let best = null, bd = sg[i + 2] ? 14 : 30;
    for (const n of nearJ(sg[i], sg[i + 1], bd)) {
      if ([...n.edges].some((e) => e.ra)) continue; // rondeller har inga ljus
      const d = Math.hypot(n.x - sg[i], n.z - sg[i + 1]);
      if (d < bd) { bd = d; best = n; }
    }
    if (best) sigNodes.add(best);
  }
  const G0 = 20, G1 = 14, YEL = 3, ALLRED = 2, CYC = G0 + G1 + 2 * (YEL + ALLRED);
  const ctrls = [];
  for (const n0 of sigNodes) {
    if (n0.ctrl) continue;
    const c = { nodes: [], off: 0, ax: 1, az: 0 };
    const stack = [n0];
    n0.ctrl = c;
    while (stack.length) {
      const n = stack.pop();
      c.nodes.push(n);
      for (const m of nearJ(n.x, n.z, 35)) if (sigNodes.has(m) && !m.ctrl) { m.ctrl = c; stack.push(m); }
    }
    // Huvudriktning: den största vägen genom korsningen
    let br = -1;
    for (const n of c.nodes) for (const e of n.edges) {
      if (e.rank <= br) continue;
      const p0 = e.a === n ? e.pts[0] : e.pts[e.pts.length - 1], p1 = e.a === n ? e.pts[Math.min(3, e.pts.length - 1)] : e.pts[Math.max(0, e.pts.length - 4)];
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (L < 0.1) continue;
      br = e.rank; c.ax = (p1[0] - p0[0]) / L; c.az = (p1[1] - p0[1]) / L;
    }
    c.off = (ctrls.length * 7.3) % CYC;
    ctrls.push(c);
  }
  let T = 0;
  // Fas för en färdriktning: 0 = längs huvudvägen, 1 = tvärs
  const phaseOf = (c, fx, fz) => (Math.abs(fx * c.ax + fz * c.az) > 0.707 ? 0 : 1);
  // Ljuset: 0 grönt, 1 gult, 2 rött
  // Övergångsställe med egen signal mitt på en sträcka: bilarna 24 s grönt, 3 s gult, sedan rött;
  // de gående har grönt 29–37 s
  const MID = 42, MID_WALK = [29, 37];
  const light = (c, ph, ahead = 0) => {
    if (c.mid) { const t = (T + ahead + c.off) % MID; return t < 24 ? 0 : t < 27 ? 1 : 2; }
    const t = (T + ahead + c.off) % CYC, s = ph ? G0 + YEL + ALLRED : 0, g = ph ? G1 : G0;
    return t >= s && t < s + g ? 0 : t >= s + g && t < s + g + YEL ? 1 : 2;
  };
  // Läge i ett körfält: s = meter från körfältets början (i färdriktningen)
  const at = (lane, s, o) => {
    const e = lane.e, u = Math.max(0, Math.min(e.len, lane.dir > 0 ? s : e.len - s));
    let lo = 0, hi = e.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (e.cum[m] <= u) lo = m; else hi = m; }
    const t = (u - e.cum[lo]) / ((e.cum[hi] - e.cum[lo]) || 1), a = e.pts[lo], b = e.pts[hi], na = e.N[lo], nb = e.N[hi], y = edgeY(e);
    const nx = na[0] + (nb[0] - na[0]) * t, nz = na[1] + (nb[1] - na[1]) * t, off = e.off * lane.dir;
    o.x = a[0] + (b[0] - a[0]) * t + nx * off;
    o.z = a[1] + (b[1] - a[1]) * t + nz * off;
    o.y = y[lo] + (y[hi] - y[lo]) * t;
    const dx = (b[0] - a[0]) * lane.dir, dz = (b[1] - a[1]) * lane.dir, L = Math.hypot(dx, dz) || 1;
    o.fx = dx / L; o.fz = dz / L;
    return o;
  };
  // Stopplinjen: bilens front en bit före den korsande vägen
  const stopAt = (lane) => (lane.to.junction ? Math.max(0, lane.e.len - lane.to.clear - HALF) : lane.e.len);
  // Riktning in i och ut ur en nod
  const endDir = (lane) => at(lane, lane.e.len - 0.5, {}), startDir = (lane) => at(lane, 0.5, {});
  for (const l of lanes) { const d = endDir(l); l.dx = d.fx; l.dz = d.fz; if (l.to.ctrl) l.phase = phaseOf(l.to.ctrl, d.fx, d.fz); }
  // Vänstersväng (x = öster, z = söder: vänster om (fx, fz) är (fz, -fx))
  const isLeft = (lane, next) => { if (!next) return false; const s = startDir(next); return lane.dx * s.fz - lane.dz * s.fx < -0.35 && lane.dx * s.fx + lane.dz * s.fz > -0.8; };
  // Mötande trafik i samma fas som inte korsar varandras väg (båda rakt fram/höger)
  const opposite = (a, b) => a.dx * b.dx + a.dz * b.dz < -0.5;

  // ---------- Övergångsställen ----------
  // Läge på en kant: u = meter längs kanten, lat = meter åt höger (i kantens riktning)
  const ep = (e, u, lat, o) => {
    u = Math.max(0, Math.min(e.len, u));
    let lo = 0, hi = e.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (e.cum[m] <= u) lo = m; else hi = m; }
    const t = (u - e.cum[lo]) / ((e.cum[hi] - e.cum[lo]) || 1), a = e.pts[lo], b = e.pts[hi], na = e.N[lo], nb = e.N[hi], y = edgeY(e);
    o.x = a[0] + (b[0] - a[0]) * t + (na[0] + (nb[0] - na[0]) * t) * lat;
    o.z = a[1] + (b[1] - a[1]) * t + (na[1] + (nb[1] - na[1]) * t) * lat;
    o.y = y[lo] + (y[hi] - y[lo]) * t;
    return o;
  };
  const egrid = new Map();
  for (const e of edges) {
    if (e.tu) continue;
    e.pts.forEach((p, i) => { const k = Math.floor(p[0] / 8) * 100003 + Math.floor(p[1] / 8); if (!egrid.has(k)) egrid.set(k, []); egrid.get(k).push([e, i]); });
  }
  for (const l of lanes) (l.e.lanes ||= []).push(l);
  const crossings = [], xgrid = new Map(), xd = data.crossings || [];
  for (let i = 0; i < xd.length; i += 5) {
    const x = xd[i], z = xd[i + 1];
    let best = null, bd = 2.5;
    const gx = Math.floor(x / 8), gz = Math.floor(z / 8);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [e, k] of egrid.get((gx + a) * 100003 + gz + b) || []) {
      const d = Math.hypot(e.pts[k][0] - x, e.pts[k][1] - z);
      if (d < bd) { bd = d; best = [e, k]; }
    }
    if (!best) continue;
    const [e, k] = best, u = e.cum[k];
    // Inte mitt i en korsning, och inte två på samma ställe
    if (u < 2 || u > e.len - 2) continue;
    if (crossings.some((c) => c.e === e && Math.abs(c.u - u) < 6)) continue;
    const c = { e, u, x: e.pts[k][0], z: e.pts[k][1], hw: 1.5, rw: e.w / 2, sig: xd[i + 2] === 1, ctrl: null, ph: 0, on: 0, waiting: 0, next: 0 };
    if (c.sig) {
      // Signal i en ljusreglerad korsning intill (kanten börjar eller slutar där), annars en egen signal
      const n = [e.a, e.b].find((m) => m.ctrl && Math.hypot(m.x - c.x, m.z - c.z) < 30);
      if (n) { c.ctrl = n.ctrl; const a = e.pts[Math.max(0, k - 1)], b = e.pts[Math.min(e.pts.length - 1, k + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; c.ph = phaseOf(n.ctrl, (b[0] - a[0]) / L, (b[1] - a[1]) / L); }
      else c.ctrl = { mid: true, off: (crossings.length * 11.7) % MID };
    }
    crossings.push(c);
    for (const l of e.lanes || []) (l.cross ||= []).push({ c, s: l.dir > 0 ? u : e.len - u });
    const key = Math.floor(c.x / 40) * 100003 + Math.floor(c.z / 40);
    if (!xgrid.has(key)) xgrid.set(key, []);
    xgrid.get(key).push(c);
  }
  for (const l of lanes) if (l.cross) l.cross.sort((a, b) => a.s - b.s);
  // Får de gående gå? Egen signal: gångfasen. I en ljuskorsning: när vägen de korsar har rött och den
  // korsande riktningen har grönt minst 4 s till.
  const walk = (c) => {
    if (!c.ctrl) return true;
    if (c.ctrl.mid) { const t = (T + c.ctrl.off) % MID; return t >= MID_WALK[0] && t < MID_WALK[1] - 3; }
    return light(c.ctrl, c.ph) === 2 && light(c.ctrl, 1 - c.ph) === 0 && light(c.ctrl, 1 - c.ph, 4) === 0;
  };
  // Måste bilen stanna vid övergångsstället? (dist = avstånd från bilens front till stopplinjen)
  const crossBlocked = (c, v, dist) => {
    if (c.on > 0) return true;
    if (c.ctrl?.mid) { const st = light(c.ctrl, 0); if (st === 2 || (st === 1 && (v * v) / (2 * DEC) < dist + 0.5)) return true; }
    // Obevakat: väj för den som står och ska gå över, om bilen hinner stanna mjukt
    // (inte om ett fordon står på övergångsstället: då kan ingen gå ändå)
    if (!c.ctrl && c.waiting > 0 && T - (c.occVeh || -9) > 0.5 && (v * v) / (2 * 2.5) < dist + 0.5) return true;
    return false;
  };

  const rnd = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();
  function chooseNext(lane) {
    const n = lane.to;
    let opts = n.out.filter((l) => l.e !== lane.e);
    if (!opts.length) opts = n.out; // vändning vid återvändsgränd eller kartans kant
    if (!opts.length) return null;
    const d = endDir(lane);
    let sum = 0;
    const w = opts.map((l) => { const s = startDir(l), c = d.fx * s.fx + d.fz * s.fz; const v = (l.e.rank + 1) * (1.3 + c) * (l.e === lane.e ? 0.05 : 1); sum += v; return v; });
    let r = rnd() * sum;
    for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return opts[i]; }
    return opts[opts.length - 1];
  }

  // ---------- Bilar ----------
  const total = lanes.reduce((s, l) => s + l.e.len, 0);
  const count = Math.min(max, Math.round(total * density));
  const cars = [];
  const placed = new Map();
  let camPos = null;
  const release = (car) => { for (const m of car.held) m.occ.delete(car); car.held.length = 0; };
  // ring = [r0, r1]: placera bilen i en ring runt kameran (trafiken följer med dit man är)
  const spawn = (car, ring) => {
    for (let tries = 0; tries < (ring ? 120 : 50); tries++) {
      let r = rnd() * total, lane = lanes[0];
      for (const l of lanes) { r -= l.e.len; if (r <= 0) { lane = l; break; } }
      if (ring && camPos) { const m = lane.e.pts[lane.e.pts.length >> 1], d = Math.hypot(m[0] - camPos.x, m[1] - camPos.z); if (d < ring[0] || d > ring[1]) continue; }
      if (lane.e.len < 12) continue;
      const s = 3 + rnd() * (stopAt(lane) - 6);
      const list = placed.get(lane) || [];
      if (list.some((o) => Math.abs(o - s) < 14)) continue;
      const p0 = at(lane, s, {});
      if (hash.size && !free(p0.x, p0.z, 14, car)) continue;
      if (camPos && tries < 40 && Math.hypot(p0.x - camPos.x, p0.z - camPos.z) < 350) continue;
      list.push(s); placed.set(lane, list);
      if (car.held) release(car);
      Object.assign(car, { lane, s, v: 0, next: chooseNext(lane), plan: [], held: [], wait: 0, bx: 0, bz: 0 });
      const p = at(lane, s, {});
      car.pos.set(p.x, p.y, p.z); car.yaw = Math.atan2(p.fx, p.fz); car.fx = p.fx; car.fz = p.fz;
      return true;
    }
    return false;
  };
  for (let i = 0; i < count; i++) {
    const car = { id: i, pos: new THREE.Vector3(), fx: 0, fz: 1, yaw: 0, half: HALF, lead: Infinity };
    if (spawn(car)) cars.push(car);
  }
  placed.clear();

  const mesh = new THREE.InstancedMesh(carGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), cars.length);
  mesh.frustumCulled = false;
  mesh.name = 'trafik';
  const col = new THREE.Color();
  cars.forEach((c, i) => mesh.setColorAt(i, col.set(CAR_COLORS[(i * 7 + 3) % CAR_COLORS.length])));
  let act = cars; // aktiva bilar (färre i VR)
  const group = new THREE.Group();
  group.name = 'trafik';
  group.userData.noExport = true; // rörliga bilar hör inte till den statiska modellen
  group.add(mesh);

  // Trafikljusen: en stolpe med signal vid stopplinjen, till höger om varje infart
  const heads = [];
  for (const c of ctrls) for (const n of c.nodes) for (const l of n.in) {
    if (l.e.len < 6 || l.e.tu) continue;
    const p = at(l, stopAt(l), {}), sh = l.e.w / 2 + 0.7 - (l.e.o ? 0 : l.e.off);
    heads.push({ c, ph: l.phase, x: p.x - p.fz * sh, y: p.y, z: p.z + p.fx * sh, yaw: Math.atan2(-p.fx, -p.fz), st: -1 });
  }
  // Övergångsställen med egen signal: en stolpe per körriktning före övergångsstället
  for (const c of crossings) if (c.ctrl?.mid) for (const l of c.e.lanes || []) {
    const x = l.cross.find((q) => q.c === c);
    const p = at(l, Math.max(0, x.s - c.hw - 0.8), {}), sh = c.e.w / 2 + 0.7 - (c.e.o ? 0 : c.e.off);
    heads.push({ c: c.ctrl, ph: 0, x: p.x - p.fz * sh, y: p.y, z: p.z + p.fx * sh, yaw: Math.atan2(-p.fx, -p.fz), st: -1 });
  }
  const sigGroup = new THREE.Group();
  sigGroup.name = 'trafikljus';
  group.add(sigGroup);
  const lampMeshes = [];
  if (heads.length) {
    const dark = new THREE.MeshLambertMaterial({ color: 0x2a2d30 });
    const pole = new THREE.CylinderGeometry(0.06, 0.07, 3.6, 6).translate(0, 1.8, 0);
    const box = new THREE.BoxGeometry(0.34, 1.0, 0.24).translate(0, 3.05, 0);
    const lamp = new THREE.CircleGeometry(0.11, 10);
    const parts = [new THREE.InstancedMesh(pole, dark, heads.length), new THREE.InstancedMesh(box, dark, heads.length)];
    for (let k = 0; k < 3; k++) {
      const lm = new THREE.InstancedMesh(lamp.clone().translate(0, 3.37 - k * 0.32, 0.125), new THREE.MeshBasicMaterial({ toneMapped: false }), heads.length);
      lampMeshes.push(lm); parts.push(lm);
    }
    const mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), vp = new THREE.Vector3(), one0 = new THREE.Vector3(1, 1, 1);
    heads.forEach((h, i) => { mm.compose(vp.set(h.x, h.y, h.z), qq.setFromAxisAngle(up, h.yaw), one0); for (const m of parts) m.setMatrixAt(i, mm); });
    for (const m of parts) { m.frustumCulled = false; sigGroup.add(m); }
  }
  // ---------- Gångsignaler och skyltar vid övergångsställen ----------
  // Signalreglerade: en stolpe på var sida (vid övergångsställets kant) med röd stående och grön gående
  // gubbe som vetter mot andra sidan, och en gul tryckknappslåda. Obevakade: skylten "Övergångsställe"
  // (blå med vit triangel) på båda sidor, dubbelsidig.
  const icon = (draw, S = 64) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d'); draw(g, S);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  };
  const man = (g, S, walking, color) => {
    g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, S, S);
    g.fillStyle = color; g.strokeStyle = color; g.lineCap = 'round';
    const u = S / 64;
    g.beginPath(); g.arc(32 * u, 12 * u, 5.5 * u, 0, 7); g.fill();
    g.lineWidth = 8 * u; g.beginPath(); g.moveTo(32 * u, 22 * u); g.lineTo(32 * u, 38 * u); g.stroke();
    g.lineWidth = 5.5 * u; g.beginPath();
    if (walking) { g.moveTo(31 * u, 37 * u); g.lineTo(22 * u, 56 * u); g.moveTo(33 * u, 37 * u); g.lineTo(43 * u, 55 * u); g.moveTo(31 * u, 24 * u); g.lineTo(21 * u, 36 * u); g.moveTo(33 * u, 24 * u); g.lineTo(43 * u, 33 * u); }
    else { g.moveTo(29 * u, 37 * u); g.lineTo(28 * u, 57 * u); g.moveTo(35 * u, 37 * u); g.lineTo(36 * u, 57 * u); g.moveTo(28 * u, 24 * u); g.lineTo(25 * u, 40 * u); g.moveTo(36 * u, 24 * u); g.lineTo(39 * u, 40 * u); }
    g.stroke();
  };
  const signTex = icon((g, S) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#1f4fa8'; g.fillRect(S * 0.04, S * 0.04, S * 0.92, S * 0.92);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(S * 0.5, S * 0.12); g.lineTo(S * 0.9, S * 0.86); g.lineTo(S * 0.1, S * 0.86); g.closePath(); g.fill();
    g.fillStyle = '#111'; // zebra och gående i triangeln
    for (let k = 0; k < 4; k++) g.fillRect(S * (0.25 + k * 0.14), S * 0.76, S * 0.08, S * 0.06);
    g.save(); g.translate(S * 0.17, S * 0.22); g.scale(0.66, 0.66);
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = S; const t2 = tmp.getContext('2d');
    man(t2, S, true, '#111'); const d = t2.getImageData(0, 0, S, S);
    for (let i = 0; i < d.data.length; i += 4) if (d.data[i] === 11 && d.data[i + 1] === 11) d.data[i + 3] = 0; // bakgrunden genomskinlig
    t2.putImageData(d, 0, 0); g.drawImage(tmp, 0, 0); g.restore();
  }, 128);
  const pedHeads = [], signs = [];
  for (const c of crossings) {
    const nrm = ep(c.e, c.u, 1, {}), cen = ep(c.e, c.u, 0, {}), nx = nrm.x - cen.x, nz = nrm.z - cen.z;
    const along = (k) => { const a = ep(c.e, c.u + k, 0, {}); return [a.x - cen.x, a.z - cen.z]; };
    for (const sd of [1, -1]) {
      if (c.ctrl) {
        const p = ep(c.e, c.u - (c.hw + 0.5) * sd, sd * (c.rw + 0.5), {});
        pedHeads.push({ c, x: p.x, y: p.y, z: p.z, yaw: Math.atan2(-sd * nx, -sd * nz), st: -1 });
      } else {
        const p = ep(c.e, c.u + (c.hw + 0.9) * sd, sd * (c.rw + 0.6), {}), [ax, az] = along(1);
        signs.push({ x: p.x, y: p.y, z: p.z, yaw: Math.atan2(ax, az) });
      }
    }
  }
  const pedLamps = [];
  {
    const dark = new THREE.MeshLambertMaterial({ color: 0x2a2d30 });
    const mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), vp = new THREE.Vector3(), one0 = new THREE.Vector3(1, 1, 1);
    const place = (list, parts) => { list.forEach((h, i) => { mm.compose(vp.set(h.x, h.y, h.z), qq.setFromAxisAngle(up, h.yaw), one0); for (const m of parts) m.setMatrixAt(i, mm); }); for (const m of parts) { m.frustumCulled = false; sigGroup.add(m); } };
    if (pedHeads.length) {
      const N = pedHeads.length;
      const parts = [
        new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.06, 2.7, 6).translate(0, 1.35, 0), dark, N),
        new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.62, 0.2).translate(0, 2.35, 0), dark, N),
        new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.2, 0.1).translate(0, 1.0, 0.09), new THREE.MeshLambertMaterial({ color: 0xe2b416 }), N), // tryckknapp
      ];
      for (const [tex, yy] of [[icon((g, S) => man(g, S, false, '#ff3322')), 2.5], [icon((g, S) => man(g, S, true, '#33ff66')), 2.2]]) {
        const lm = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 0.24).translate(0, yy, 0.101), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), N);
        for (let i = 0; i < N; i++) lm.setColorAt(i, col.setScalar(0.2));
        pedLamps.push(lm); parts.push(lm);
      }
      place(pedHeads, parts);
    }
    if (signs.length) {
      const N = signs.length, face = new THREE.MeshLambertMaterial({ map: signTex });
      const plate = new THREE.PlaneGeometry(0.6, 0.6).translate(0, 2.05, 0.035);
      const parts = [
        new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6).translate(0, 1.2, 0), new THREE.MeshLambertMaterial({ color: 0x9a9da0 }), N),
        new THREE.InstancedMesh(plate, face, N),
        new THREE.InstancedMesh(plate.clone().rotateY(Math.PI), face, N),
      ];
      place(signs, parts);
    }
  }
  function updatePedLights() {
    let dirty = false;
    pedHeads.forEach((h, i) => {
      const st = walk(h.c) ? 1 : 0;
      if (st === h.st) return;
      h.st = st; dirty = true;
      pedLamps[0].setColorAt(i, col.setScalar(st ? 0.18 : 1)); pedLamps[1].setColorAt(i, col.setScalar(st ? 1 : 0.18));
    });
    if (dirty) for (const m of pedLamps) m.instanceColor.needsUpdate = true;
  }

  // ---------- Gångtrafikanter ----------
  // Går längs trottoaren fram till kantstenen, väntar tills det är grönt eller fritt, går över och vidare.
  const PMAX = 220, XMAX = 140; // alla gående; högst XMAX vid övergångsställena
  let pedMax = XMAX, sideMax = 60, sideN = 0;
  const freeSlots = [];
  for (let i = PMAX - 1; i >= 0; i--) freeSlots.push(i);
  const peds = [];
  const pedGroup = new THREE.Group();
  pedGroup.name = 'gående';
  group.add(pedGroup);
  const lambertV = () => new THREE.MeshLambertMaterial();
  const PART = {
    torso: new THREE.BoxGeometry(0.38, 0.6, 0.22).translate(0, 1.18, 0),
    head: new THREE.SphereGeometry(0.115, 10, 7).translate(0, 1.63, 0),
    leg: new THREE.BoxGeometry(0.14, 0.86, 0.16).translate(0, -0.43, 0),
    arm: new THREE.BoxGeometry(0.09, 0.58, 0.1).translate(0, -0.29, 0),
  };
  const pm = {};
  for (const [k, geo, n] of [['torso', PART.torso], ['head', PART.head], ['legL', PART.leg], ['legR', PART.leg], ['armL', PART.arm], ['armR', PART.arm]]) {
    const m = new THREE.InstancedMesh(geo, lambertV(), PMAX);
    m.frustumCulled = false;
    for (let i = 0; i < PMAX; i++) m.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    pm[k] = m; pedGroup.add(m);
  }
  const JACKET = ['#2b3a55', '#7a1f2b', '#2f4f3a', '#3b3b3f', '#b8862b', '#5a6a7e', '#1d1d22', '#8c3c1c', '#c9c2b4', '#4d2d5a', '#2e6f8e', '#a13d3d'];
  const TROUSERS = ['#1f2533', '#2a2a2e', '#3a3f4a', '#4a3b2d', '#23324a'];
  const SKIN = ['#f1c9a5', '#e0ac85', '#c68b62', '#8d5a3c', '#5e3a26'];
  for (let i = 0; i < PMAX; i++) {
    const j = col.set(JACKET[(i * 7) % JACKET.length]);
    pm.torso.setColorAt(i, j); pm.armL.setColorAt(i, j); pm.armR.setColorAt(i, j);
    const tr = col.set(TROUSERS[(i * 3) % TROUSERS.length]);
    pm.legL.setColorAt(i, tr); pm.legR.setColorAt(i, tr);
    pm.head.setColorAt(i, col.set(SKIN[(i * 5) % SKIN.length]));
  }
  // Är det säkert att kliva ut? Inget fordon på övergångsstället och inget som inte hinner stanna.
  const PP = {}, PQ = {};
  function safeToStep(c) {
    const a = ep(c.e, c.u - 1, 0, PP), b = ep(c.e, c.u + 1, 0, PQ), L = Math.hypot(b.x - a.x, b.z - a.z) || 1, rx = (b.x - a.x) / L, rz = (b.z - a.z) / L;
    const gx = Math.floor(c.x / CELL), gz = Math.floor(c.z / CELL);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const o of hash.get((gx + i) * 100003 + gz + j) || []) {
      const dx = o.pos.x - c.x, dz = o.pos.z - c.z, da = dx * rx + dz * rz, dl = dz * rx - dx * rz;
      if (Math.abs(dl) > c.rw + 1.5 && Math.abs(da) > c.hw + o.half) continue;
      if (Math.abs(da) < c.hw + o.half + 0.5 && Math.abs(dl) < c.rw + 2) { c.occVeh = T; return false; } // står eller kör på övergångsstället
      const toward = (o.fx * rx + o.fz * rz) * -Math.sign(da);
      if (toward < 0.3 || o.v < 0.5) continue;
      const d = Math.abs(da) - c.hw - o.half;
      if ((o.v * o.v) / (2 * 3) + 1.5 > d) return false;
    }
    return true;
  }
  // Vägen bredvid: ligger punkten på en annan bilväg? (t.ex. andra körbanan på en esplanad)
  const onOtherRoad = (x, z, e0) => {
    const gx = Math.floor(x / 8), gz = Math.floor(z / 8);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [e, k] of egrid.get((gx + a) * 100003 + gz + b) || []) {
      if (e === e0) continue;
      if (Math.hypot(e.pts[k][0] - x, e.pts[k][1] - z) < e.w / 2 + 0.9) return e;
    }
    return null;
  };
  // Varje sida av ett övergångsställe: fri trottoar, eller länk till övergångsstället över vägen bredvid
  for (const c of crossings) {
    c.side = {};
    for (const s of [1, -1]) {
      const m = ep(c.e, c.u, s * (c.rw + 0.8), {}), e2 = onOtherRoad(m.x, m.z, c.e);
      if (!e2) { c.side[s] = { ok: true }; continue; }
      const b = crossings.find((o) => o.e === e2 && Math.hypot(o.x - m.x, o.z - m.z) < 12);
      c.side[s] = b ? { link: b } : null;
    }
    c.peds = !!(c.side[1] && c.side[-1] && (c.side[1].ok || c.side[-1].ok));
  }
  // Trottoaren från kantstenen och bort från närmaste korsning (punkter var 3:e meter, slutar före andra vägar)
  function sidewalk(c, s, len) {
    const dirA = c.u < c.e.len / 2 ? 1 : -1, room = (dirA > 0 ? c.e.len - c.u : c.u) - 8, lat = s * (c.rw + 1.5 + rnd() * 0.7);
    const L = Math.max(2, Math.min(len, room)), pts = [];
    for (let l = 0; l <= L; l += 3) {
      const p = ep(c.e, c.u + dirA * Math.max(l, 1.2), lat, {});
      if (l > 0 && onOtherRoad(p.x, p.z, c.e)) break;
      pts.push({ x: p.x, y: p.y + 0.1, z: p.z, cross: null });
    }
    return pts;
  }
  // Över ett övergångsställe från sida s: kantsten, kantsten
  const curbs = (c, s, j) => {
    const a = ep(c.e, c.u + j, s * (c.rw + 0.4), {}), b = ep(c.e, c.u + j, -s * (c.rw + 0.4), {});
    return [{ x: a.x, y: a.y + 0.1, z: a.z, cross: c }, { x: b.x, y: b.y + 0.1, z: b.z, cross: null }];
  };
  // ---------- Gående på trottoarer och gångvägar ----------
  // Gångnätet: OSM:s gång- och cykelvägar och gågator. Ett hörn som delas med en bilväg är där
  // gångvägen korsar gatan: där vänder man (gatan korsas bara vid övergångsställena ovan).
  // Längs gator utan inritad gångväg bredvid läggs en trottoar på var sida.
  const wn = new Map(); // hörn → { x, z, nb: Set, bar }
  const carKeys = new Set();
  for (const r of roads) for (const p of r.p) carKeys.add(K(p));
  const wnode = (k, x, z) => { let n = wn.get(k); if (!n) { n = { k, x, z, nb: new Set(), bar: carKeys.has(k) }; wn.set(k, n); } return n; };
  const WALK = new Set(['footway', 'path', 'pedestrian', 'cycleway']);
  const fgrid = new Set(); // var gångvägarna går (4 m rutor)
  for (const r of data.roads) {
    if (!WALK.has(r.k) || r.p.length < 2) continue;
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.3) continue;
      const na = wnode(K(a), a[0], a[1]), nb = wnode(K(b), b[0], b[1]);
      na.nb.add(nb); nb.nb.add(na);
      for (let t = 0; t <= L; t += 3) fgrid.add(Math.floor((a[0] + (b[0] - a[0]) * t / L) / 4) * 100003 + Math.floor((a[1] + (b[1] - a[1]) * t / L) / 4));
    }
  }
  const nearFoot = (x, z) => {
    const gx = Math.floor(x / 4), gz = Math.floor(z / 4);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (fgrid.has((gx + i) * 100003 + gz + j)) return true;
    return false;
  };
  let vs = 0;
  for (const e of edges) {
    if (e.tu || e.ra || e.rank < 2 || e.rank > 4 || e.len < 30) continue;
    for (const sd of [1, -1]) {
      const lat = sd * (e.w / 2 + 1.6 - (e.o ? 0 : 0));
      let prev = null;
      for (let u = 8; u <= e.len - 8; u += 4) {
        const p = ep(e, u, lat, {});
        if (nearFoot(p.x, p.z) || onOtherRoad(p.x, p.z, e)) { prev = null; continue; }
        const n = wnode('v' + vs++, p.x, p.z);
        if (prev) { prev.nb.add(n); n.nb.add(prev); }
        prev = n;
      }
    }
  }
  // Rumsligt index över gångnätets sträckor (64 m rutor)
  const wgrid = new Map();
  for (const n of wn.values()) for (const m of n.nb) {
    if (n.k > m.k) continue;
    const k = Math.floor((n.x + m.x) / 128) * 100003 + Math.floor((n.z + m.z) / 128);
    if (!wgrid.has(k)) wgrid.set(k, []);
    wgrid.get(k).push(n, m);
  }
  // Nästa punkter för en gående i nätet: nästa hörn (inte tillbaka om det går), vänd vid gata eller återvändsgränd
  function extendWalker(p) {
    const w = p.walker;
    let opts = [...w.cur.nb].filter((m) => m !== w.prev && !m.bar);
    let next;
    if (opts.length) next = opts[Math.floor(rnd() * opts.length)];
    else next = w.prev && !w.prev.bar ? w.prev : [...w.cur.nb].find((m) => !m.bar);
    if (!next) return false;
    const a = w.cur, L = Math.hypot(next.x - a.x, next.z - a.z) || 1, dx = (next.x - a.x) / L, dz = (next.z - a.z) / L;
    const ox = -dz * w.off, oz = dx * w.off; // håll höger
    const steps = Math.max(1, Math.ceil(L / 5));
    for (let i = 1; i <= steps; i++) {
      const x = a.x + (next.x - a.x) * i / steps + ox, z = a.z + (next.z - a.z) * i / steps + oz;
      p.path.push({ x, y: hAt(x, z, dx, dz) + 0.05, z, cross: null });
    }
    w.prev = a; w.cur = next;
    return true;
  }
  function spawnWalker(cam) {
    if (!freeSlots.length) return;
    const r = 30 + Math.sqrt(rnd()) * 330, a = rnd() * Math.PI * 2, x = cam.x + Math.cos(a) * r, z = cam.z + Math.sin(a) * r;
    const cell = wgrid.get(Math.floor(x / 64) * 100003 + Math.floor(z / 64));
    if (!cell) return;
    const i = Math.floor(rnd() * (cell.length / 2)) * 2;
    let A = cell[i], B = cell[i + 1];
    if (rnd() < 0.5) [A, B] = [B, A];
    const t = rnd(), sx = A.x + (B.x - A.x) * t, sz = A.z + (B.z - A.z) * t;
    if (Math.hypot(sx - cam.x, sz - cam.z) < 25) return;
    const L = Math.hypot(B.x - A.x, B.z - A.z) || 1, dx = (B.x - A.x) / L, dz = (B.z - A.z) / L, off = 0.4 + rnd() * 0.6;
    const p = { slot: freeSlots.pop(), path: [{ x: sx - dz * off, y: hAt(sx, sz, dx, dz) + 0.05, z: sz + dx * off, cross: null }], seg: 0, t: 0, v: 1.1 + rnd() * 0.5, st: 0, wait: 0, ph: rnd() * 6, sc: 0.93 + rnd() * 0.12, x: sx, y: 0, z: sz, yaw: Math.atan2(dx, dz), on: null, walker: { prev: A, cur: A, off }, life: 60 + rnd() * 120 };
    // Första biten: från startpunkten till B
    p.walker.prev = A; p.walker.cur = B;
    p.path.push({ x: B.x - dz * off, y: hAt(B.x, B.z, dx, dz) + 0.05, z: B.z + dx * off, cross: null });
    if (B.bar) { p.walker.cur = A; p.walker.prev = B; p.path.pop(); p.path.push({ x: A.x + dz * off, y: hAt(A.x, A.z, dx, dz) + 0.05, z: A.z - dx * off, cross: null }); }
    peds.push(p); sideN++;
  }
  function spawnPed(c) {
    if (!c.peds || !freeSlots.length) return;
    let s = rnd() < 0.5 ? 1 : -1;
    if (!c.side[s].ok) s = -s;
    const j = (rnd() - 0.5) * 0.9;
    const path = sidewalk(c, s, 6 + rnd() * 10).reverse();
    path.push(...curbs(c, s, j));
    let last = c, ls = -s;
    const lk = c.side[-s].link;
    if (lk) {
      // Vidare över nästa körbana: den sida av den som vetter mot oss
      const sb = lk.side[1]?.link === c ? 1 : lk.side[-1]?.link === c ? -1 : null;
      if (sb == null || !lk.side[-sb]?.ok) return;
      path.push(...curbs(lk, sb, (rnd() - 0.5) * 0.9));
      last = lk; ls = -sb;
    }
    path.push(...sidewalk(last, ls, 6 + rnd() * 10));
    peds.push({ slot: freeSlots.pop(), path, seg: 0, t: 0, v: 1.15 + rnd() * 0.45, st: 0, wait: 0, ph: rnd() * 6, sc: 0.93 + rnd() * 0.12, x: path[0].x, y: path[0].y, z: path[0].z, yaw: 0, on: null });
  }
  const VS = new THREE.Vector3(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), MB = new THREE.Matrix4(), ML = new THREE.Matrix4(), MT = new THREE.Matrix4(), MR = new THREE.Matrix4(), MS = new THREE.Matrix4();
  function removePed(i) {
    const p = peds[i];
    if (p.walker) sideN--;
    if (p.on) p.on.on--;
    for (const m of Object.values(pm)) m.setMatrixAt(p.slot, ZERO);
    freeSlots.push(p.slot);
    peds.splice(i, 1);
  }
  const pgrid = new Map();
  // Väj för andra gående: kliv åt sidan (helst åt höger) för mötande och korsande, sakta in bakom
  // långsammare i samma riktning, och knuffa isär om två ändå hamnar för nära (t.ex. vid kantstenen).
  function avoid(p, dt) {
    p.dg ??= 0; p.hx ??= Math.sin(p.yaw); p.hz ??= Math.cos(p.yaw);
    const rx = -p.hz, rz = p.hx; // höger
    let want = 0, slow = 1, push = 0;
    const gx = Math.floor(p.x / 3), gz = Math.floor(p.z / 3);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of pgrid.get((gx + a) * 100003 + gz + b) || []) {
      if (o === p) continue;
      const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
      if (d > 3 || Math.abs(o.y - p.y) > 2) continue;
      const al = dx * p.hx + dz * p.hz, lat = dx * rx + dz * rz;
      if (d < 0.6) push += (Math.abs(lat) < 0.05 ? (p.slot < o.slot ? 1 : -1) : lat > 0 ? -1 : 1) * (0.6 - d);
      // Exakt sida vid sida i samma riktning: den ena släpper efter
      if (d < 0.6 && Math.abs(al) < 0.3 && (o.hx ?? 0) * p.hx + (o.hz ?? 0) * p.hz > 0.7 && p.slot < o.slot) slow = Math.min(slow, 0.4);
      if (d < 0.6 && al > 0 && Math.abs(lat) < 0.5) slow = Math.min(slow, 0.3); // nästan krock: sakta in
      if (al <= 0 || al > 2.6 || Math.abs(lat) > 0.75) continue;
      const same = (o.hx ?? 0) * p.hx + (o.hz ?? 0) * p.hz;
      if (same > 0.7) { if (al < 1.4) slow = Math.min(slow, Math.max(0, (al - 0.6) / 0.8)); } // i samma riktning: gå bakom
      else {
        want = lat > 0.15 ? -0.75 : 0.75; // mötande/korsande: kliv åt sidan, helst höger
        if (same > -0.7 && lat > 0 && al < 1.6) slow = Math.min(slow, 0.15); // korsande från höger: vänta in
      }
    }
    const lim = p.walker ? 0.5 : 0.9; // på trottoaren: inte ut i gatan
    const target = Math.max(-lim, Math.min(lim, want + push * 2));
    const rate = want || push ? 1.1 : 0.4;
    p.dg += Math.max(-rate * dt, Math.min(rate * dt, target - p.dg));
    p.slow = slow;
  }
  function updatePeds(dt, cam) {
    for (const c of crossings) c.waiting = 0;
    // Nya gående vid övergångsställen nära kameran (tätare i centrum)
    if (cam) for (const c of crossings) {
      if (!c.peds) continue;
      const d = Math.hypot(c.x - cam.x, c.z - cam.z);
      if (d > 450) { c.next = 0; continue; }
      const iv = Math.hypot(c.x, c.z) < 1500 ? 9 : 18;
      if (!c.next) c.next = T + rnd() * iv;
      if (T >= c.next) { c.next = T + iv * (0.5 + rnd()); if (peds.length - sideN < pedMax) spawnPed(c); }
    }
    if (cam) for (let k = 0; k < 3 && sideN < sideMax; k++) spawnWalker(cam);
    for (const p of peds) if (p.st === 1) p.path[p.seg].cross.waiting++;
    // Gående väjer för varandra: rumsligt index (3 m rutor) över förra bildrutans positioner
    pgrid.clear();
    for (const p of peds) { const k = Math.floor(p.x / 3) * 100003 + Math.floor(p.z / 3); let l = pgrid.get(k); if (!l) pgrid.set(k, (l = [])); l.push(p); }
    for (let i = peds.length - 1; i >= 0; i--) {
      const p = peds[i];
      avoid(p, dt);
      if (p.walker) {
        // Trottoargående: förläng vägen i förväg; försvinner när livet är slut och ingen ser på nära håll
        p.life -= dt;
        if (p.life < 0 && cam && Math.hypot(p.x - cam.x, p.z - cam.z) > 70) { removePed(i); continue; }
        if (p.seg > 30) { p.path.splice(0, p.seg); p.seg = 0; }
        while (p.seg >= p.path.length - 3) if (!extendWalker(p)) break;
      }
      let A = p.path[p.seg], B = p.path[p.seg + 1];
      if (!B) { removePed(i); continue; }
      let moving = true;
      if (A.cross && p.st !== 2) {
        // Vid kantstenen: vänta på grönt (eller lucka), titta en stund
        if (p.st !== 1) { p.st = 1; p.wait = 0; }
        p.wait += dt;
        moving = false;
        if (p.wait > 0.8 && walk(A.cross) && safeToStep(A.cross)) { p.st = 2; p.on = A.cross; A.cross.on++; moving = true; }
      }
      if (moving) {
        p.t += p.v * p.slow * dt * (p.on && p.on.ctrl && !walk(p.on) ? 1.35 : 1); // skyndar sig när det slår om
        const segL = Math.hypot(B.x - A.x, B.z - A.z) || 0.01;
        if (p.t >= segL) {
          p.t -= segL; p.seg++;
          if (p.on) { p.on.on--; p.on = null; }
          p.st = 0;
          A = p.path[p.seg]; B = p.path[p.seg + 1];
          if (!B) { removePed(i); continue; }
          if (A.cross) p.t = 0;
        }
      }
      const segL = Math.hypot(B.x - A.x, B.z - A.z) || 0.01, f = Math.min(1, p.t / segL);
      const hx = B.x - A.x, hz = B.z - A.z, hl = Math.hypot(hx, hz) || 1;
      if (hl > 0.1) { p.hx = hx / hl; p.hz = hz / hl; }
      // Sidosteg: förskjutning åt höger om gångriktningen (negativt = vänster)
      p.x = A.x + hx * f - p.hz * p.dg; p.y = A.y + (B.y - A.y) * f - (p.st === 2 ? 0.08 : 0); p.z = A.z + hz * f + p.hx * p.dg;
      if (hx * hx + hz * hz > 0.01) { const yw = Math.atan2(hx, hz); let d = yw - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); p.yaw += d * Math.min(1, dt * 8); }
      if (cam && Math.hypot(p.x - cam.x, p.z - cam.z) > 650) { removePed(i); continue; }
      if (moving) p.ph += dt * p.v * 4.4;
      const sw = moving ? Math.sin(p.ph) * 0.42 : 0, bob = moving ? Math.abs(Math.cos(p.ph)) * 0.03 : 0;
      MB.makeRotationY(p.yaw).scale(VS.set(p.sc, p.sc, p.sc)).setPosition(p.x, p.y + bob, p.z);
      const k = p.slot;
      pm.torso.setMatrixAt(k, MB); pm.head.setMatrixAt(k, MB);
      const limb = (mesh, x, y, ang) => { MT.makeTranslation(x, y, 0); MR.makeRotationX(ang); MS.multiplyMatrices(MT, MR); ML.multiplyMatrices(MB, MS); mesh.setMatrixAt(k, ML); };
      limb(pm.legL, -0.1, 0.88, sw); limb(pm.legR, 0.1, 0.88, -sw);
      limb(pm.armL, -0.24, 1.46, -sw * 0.8); limb(pm.armR, 0.24, 1.46, sw * 0.8);
    }
    for (const m of Object.values(pm)) m.instanceMatrix.needsUpdate = true;
  }
  // Färg per lampa: [röd, gul, grön] tänd/släckt
  const LAMP = [[0xff2a1a, 0x3a0d0a], [0xffb000, 0x3a2a08], [0x30ff60, 0x0a3014]];
  function updateLights() {
    let dirty = false;
    heads.forEach((h, i) => {
      const st = light(h.c, h.ph);
      if (st === h.st) return;
      h.st = st; dirty = true;
      // st 0 grönt → lampa 2, 1 gult → lampa 1, 2 rött → lampa 0
      for (let k = 0; k < 3; k++) lampMeshes[k].setColorAt(i, col.set(LAMP[k][k === 2 - st ? 0 : 1]));
    });
    if (dirty) for (const m of lampMeshes) m.instanceColor.needsUpdate = true;
  }

  // ---------- Rumsligt index över alla fordon (bilar + bussar) ----------
  const hkey = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
  let busList = [];
  const used = new Set();
  function rebuild(buses) {
    hash.clear();
    for (const l of used) l.cars.length = 0;
    used.clear();
    for (const c of act) { (c.lane.cars ||= []).push(c); used.add(c.lane); }
    busList = buses || [];
    const add = (v) => { const k = hkey(v.pos.x, v.pos.z); let a = hash.get(k); if (!a) hash.set(k, (a = [])); a.push(v); };
    for (const c of act) add(c);
    for (const b of buses || []) { b.half = 6; b.fx = Math.sin(b.yaw); b.fz = Math.cos(b.yaw); add(b); }
  }
  // Fritt avstånd till närmaste fordon framför (i körfältet, inom 40 m)
  function gapAhead(pos, fx, fz, self, halfSelf, range = 40) {
    let best = Infinity;
    // Bara rutorna som täcker sträckan framför (plus marginal för bussar och tvärställda bilar)
    const ex = pos.x + fx * range, ez = pos.z + fz * range, M = 8;
    const i0 = Math.floor((Math.min(pos.x, ex) - M) / CELL), i1 = Math.floor((Math.max(pos.x, ex) + M) / CELL);
    const j0 = Math.floor((Math.min(pos.z, ez) - M) / CELL), j1 = Math.floor((Math.max(pos.z, ez) + M) / CELL);
    for (let gi = i0; gi <= i1; gi++) for (let gj = j0; gj <= j1; gj++) {
      const a = hash.get(gi * 100003 + gj);
      if (!a) continue;
      for (const o of a) {
        if (o === self) continue;
        const dx = o.pos.x - pos.x, dz = o.pos.z - pos.z, along = dx * fx + dz * fz;
        if (along <= 0 || along > range) continue;
        if (o.fx * fx + o.fz * fz < -0.4) continue; // mötande: i andra körfältet
        // Den andras rektangel projicerad på min längs- och tvärsaxel (en tvärställd bil är lång åt sidan)
        const sn = Math.abs(o.fx * fz - o.fz * fx), cs = Math.abs(o.fx * fx + o.fz * fz), wO = o.half > 3 ? 1.3 : 0.95, wS = halfSelf > 3 ? 1.3 : 0.95;
        if (Math.abs(dz * fx - dx * fz) > wS + o.half * sn + wO * cs + 0.35) continue;
        if (Math.abs(o.pos.y - pos.y) > 4) continue; // på en bro ovanför/under
        const g = along - halfSelf - (o.half * cs + wO * sn);
        // Överlappar redan (t.ex. där bussens rutt inte följer bilvägens mittlinje): den ena får köra ut
        if (g < 0 && (o.half > 3 || halfSelf > 3 || (self && self.id < o.id))) continue;
        best = Math.min(best, g);
      }
    }
    return best;
  }
  // Ligger punkten fri (ingen bil inom r meter)?
  function free(x, z, r, self) {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const o of hash.get((gx + i) * 100003 + gz + j) || []) if (o !== self && Math.hypot(o.pos.x - x, o.pos.z - z) < r) return false;
    }
    return true;
  }

  const exitFree = (car) => { if (!car.next) return true; const n = car.lane.to, p = at(car.next, Math.min(car.next.e.len, n.clear + HALF + 2), {}); return free(p.x, p.z, 3.2, car); };
  // Får bilen köra in i korsningen?
  // Korsningar som måste tas i ett svep: noden framför, och nästa nod om vägstumpen dit är kort
  // (t.ex. mellan körbanorna på en esplanad)
  const chain = (car) => {
    // Flera korta stumpar i rad (esplanader): hela kedjan reserveras, och vägen genom den väljs nu
    const list = [car.lane.to];
    let l = car.next, i = 0;
    while (l && l.to.junction && l.e.len < l.to.clear + 2 * HALF + 5 && list.length < 4 && !list.includes(l.to)) {
      list.push(l.to);
      if (i >= car.plan.length) car.plan.push(chooseNext(l));
      l = car.plan[i++];
    }
    return list;
  };
  function mayEnter(car) {
    const n = car.lane.to, me = car.lane, c = n.ctrl, left = isLeft(me, car.next);
    for (const m of chain(car)) for (const o of m.occ) {
      if (o === car || o.inLane === me) continue;
      // Grönt åt båda hållen: mötande som kör rakt fram eller svänger höger går samtidigt
      if (c && o.inLane.to === n && o.inLane.phase === me.phase && opposite(o.inLane, me) && !left && !o.left) continue;
      return false;
    }
    // Plats på andra sidan (annars blir bilen stående mitt i korsningen)
    if (!exitFree(car)) return false;
    // Bussar i eller på väg in i korsningen har företräde (de följer sina linjer; vid ljus bara på grönt)
    for (const b of busList) {
      const dx = n.x - b.pos.x, dz = n.z - b.pos.z, dist = Math.hypot(dx, dz);
      if (dist < n.clear + 7 && (b.v > 0.3 || b.dwell > 0)) return false;
      if (dist < 28 && (dx * b.fx + dz * b.fz) / dist > 0.5 && b.v > 0.5 && Math.abs(b.pos.y - car.pos.y) < 4 && (!c || light(c, phaseOf(c, b.fx, b.fz)) === 0)) return false;
    }
    const d = endDir(me), rx = -d.fz, rz = d.fx;
    const patient = car.wait > 4 + (car.id % 9) * 0.4; // någon vinkar fram: bryter dödläge
    for (const o of n.app) {
      if (o === car || o.lane === me) continue;
      if (o.lead < 12) continue; // inte först i sin kö
      const a = o.lane.e, b = me.e;
      let yieldTo = false;
      if (c) {
        // Trafikljus: bara de som har grönt samtidigt; den som svänger vänster väjer för mötande
        if (o.lane.phase !== me.phase) continue;
        yieldTo = left && opposite(o.lane, me) && !isLeft(o.lane, o.next);
      } else if (a.ra !== b.ra) yieldTo = a.ra; // rondellens trafik har företräde
      else if (o.lane.rank !== me.rank) yieldTo = o.lane.rank > me.rank; // huvudled
      else {
        // Högerregeln: kommer den andra från höger?
        const dx = o.pos.x - n.x, dz = o.pos.z - n.z, L = Math.hypot(dx, dz) || 1;
        yieldTo = (dx * rx + dz * rz) / L > 0.35;
      }
      if (yieldTo && !(patient && o.wait > 0.5)) return false;
    }
    return true;
  }

  const P = {}, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1);
  function step(car, dt) {
    const lane = car.lane, e = lane.e, n = lane.to;
    let target = VLIM[e.rank];
    car.redStop = false; car.jwait = false;
    const sStop = stopAt(lane);
    // Sväng i noden: sakta in
    if (car.next) {
      const d = endDir(lane), s2 = startDir(car.next), c = d.fx * s2.fx + d.fz * s2.fz;
      if (c < 0.8) { const vt = c < -0.5 ? 2.5 : 5.5, dist = Math.max(0, e.len - car.s - 2); target = Math.min(target, Math.sqrt(vt * vt + 2 * 2 * dist)); }
    } else target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, e.len - car.s - 1)));
    // Reserverat men inte framme, och utfarten har blivit blockerad: släpp reservationen
    if (car.held.length && car.lane === car.inLane && car.s < sStop - 0.5 && !exitFree(car)) release(car);
    // Korsning: stanna vid stopplinjen tills det är fritt
    if (n.junction && !car.held.includes(n)) {
      const dist = sStop - car.s;
      // Rött, eller gult och bilen hinner stanna
      let stop = false;
      if (n.ctrl) { const st = light(n.ctrl, lane.phase); stop = st === 2 || (st === 1 && (car.v * car.v) / (2 * DEC) < dist + 0.5); }
      if (stop && dist < (car.v * car.v) / (2 * 2.5) + 6) { target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, dist - 0.3))); car.redStop = true; if (car.v < 0.3) car.wait = 0; }
      else if (dist < Math.max(4, (car.v * car.v) / (2 * 3) + 3)) {
        if (mayEnter(car)) { for (const m of chain(car)) { m.occ.add(car); car.held.push(m); } car.inLane = lane; car.left = isLeft(lane, car.next); car.wait = 0; }
        else { target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, dist - 0.3))); car.jwait = true; if (car.v < 0.3) car.wait += dt; }
      }
    }
    // Övergångsställen framför (i körfältet och nästa): stanna för gående och för rött
    car.xstop = false;
    const crossCheck = (list, base) => {
      for (const x of list || []) {
        const dist = base + x.s - x.c.hw - HALF - 1.0 - car.s;
        if (dist < -0.2) continue;
        if (dist > 40) return true;
        // Kön på andra sidan räcker inte fram: stanna före i stället för på övergångsstället
        let full = false;
        if (!base) for (const o of lane.cars || []) if (o !== car && o.s > car.s && o.v < 1.5 && o.s - HALF < x.s + x.c.hw + 2 * HALF + 0.8) { full = true; break; }
        if (full || crossBlocked(x.c, car.v, dist)) { target = Math.min(target, Math.sqrt(2 * DEC * Math.max(0, dist - 0.3))); car.xstop = true; if (car.v < 0.3) car.wait = 0; }
        return true;
      }
      return false;
    };
    if (!crossCheck(lane.cross, 0) && car.next) crossCheck(car.next.cross, e.len);
    // Fordon framför: i samma körfält och nästa (efter sträcka), och allt annat i en kon framåt
    let gap = gapAhead(car.pos, car.fx, car.fz, car, HALF);
    for (const o of lane.cars || []) if (o !== car && o.s > car.s - 0.01 && !(o.s === car.s && o.id < car.id)) gap = Math.min(gap, o.s - car.s - 2 * HALF);
    if (car.next) for (const o of car.next.cars || []) if (o !== car) gap = Math.min(gap, e.len - car.s + o.s - 2 * HALF);
    car.lead = gap;
    if (gap < 40) target = Math.min(target, Math.sqrt(2 * 3.5 * Math.max(0, gap - 2.6)));
    if (gap < 1.2) target = 0;
    // Stått still mer än 10 s utan rött, gående eller väntan vid korsning: kryp fram i kön
    else if (car.still > 10 && gap > 1.6 && !car.redStop && !car.xstop && !car.jwait && !car.held.length && sStop - car.s > 3) target = Math.max(target, 0.8);
    car.v = car.v < target ? Math.min(target, car.v + ACC * dt) : Math.max(target, car.v - DEC * 2 * dt);
    const ds = car.v * dt;
    car.s += ds;
    const kb = Math.max(0, 1 - ds / 7) * Math.exp(-dt * 1.5);
    car.bx *= kb; car.bz *= kb;
    if (!car.next && car.s > e.len - 2.5) { spawn(car); return; }
    if (car.s >= e.len) {
      if (!car.next) { spawn(car); return; }
      const old = at(lane, e.len, {});
      car.s -= e.len;
      car.prev = lane;
      car.lane = car.next;
      car.next = car.plan.length ? car.plan.shift() : chooseNext(car.lane);
      const nw = at(car.lane, 0, {});
      car.bx += old.x - nw.x; car.bz += old.z - nw.z; // mjuk övergång mellan körfälten
    }
    // Lämnat korsningarna?
    for (let i = car.held.length - 1; i >= 0; i--) {
      const m = car.held[i];
      if (car.lane.to === m || (car.lane.from === m && car.s <= m.clear + HALF)) continue;
      m.occ.delete(car); car.held.splice(i, 1);
    }
  }

  const sys = {
    group, cars, lanes: lanes.length, nodes: nodes.size, tunnelLanes: lanes.filter((l) => l.e.tu).length, signals: ctrls.length, signalNodes: sigNodes.size, signalHeads: heads.length, pedSignals: pedHeads.length, crossingSigns: signs.length, crossings, peds,
    light: (c, ph) => light(c, ph), ctrls,
    // För bussarna: fritt avstånd + 12 (bussen räknar mitt-till-mitt som mellan två bussar)
    gapAhead: (pos, fx, fz, self) => {
      const gv = gapAhead(pos, fx, fz, self, 6, 45), v = self?.v || 0;
      // Stått still mer än 10 s (inte vid hållplats): kör inte efter bilar som själva väntar i korsningar
      if (self) { if (v > 0.2 || self.dwell > 0) self._st = null; else self._st ??= T; }
      const stuck = self && self._st != null && T - self._st > 10;
      let g = Infinity, gr = Infinity;
      // Övergångsställen framför: gående på väg över, rött eller någon som väntar vid zebran
      {
        const gx = Math.floor(pos.x / 40), gz = Math.floor(pos.z / 40);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of xgrid.get((gx + i) * 100003 + gz + j) || []) {
          const dx = c.x - pos.x, dz = c.z - pos.z, along = dx * fx + dz * fz;
          if (along < c.hw + 5 || along > 50 || Math.abs(dz * fx - dx * fz) > 5) continue;
          if (crossBlocked(c, v, along - c.hw - 7)) gr = Math.min(gr, along - c.hw - 7);
        }
      }
      // Korsningar framför där bilar är på väg igenom: vänta vid kanten
      const gx = Math.floor(pos.x / 40), gz = Math.floor(pos.z / 40);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of jgrid.get((gx + i) * 100003 + gz + j) || []) {
        if (n.ctrl) {
          // Trafikljus: stanna på rött (och på gult om bussen hinner)
          const dx = n.x - pos.x, dz = n.z - pos.z, along = dx * fx + dz * fz;
          if (along > n.clear + 4 && along < 60 && Math.abs(dz * fx - dx * fz) < 6 && Math.abs((n.y ??= hAt(n.x, n.z)) - pos.y) < 6) {
            const dn = Math.hypot(dx, dz) || 1, st = light(n.ctrl, phaseOf(n.ctrl, dx / dn, dz / dn)), dist = along - n.clear - 7;
            if (st === 2 || (st === 1 && (v * v) / (2 * 3) < dist)) gr = Math.min(gr, dist);
          }
        }
        if (!n.occ.size || stuck) continue;
        let moving = false;
        for (const o of n.occ) if (o.v > 0.8) { moving = true; break; }
        if (!moving) continue; // stillastående bilar i korsningen väntar själva (t.ex. på bussen)
        const dx = n.x - pos.x, dz = n.z - pos.z, along = dx * fx + dz * fz;
        if (along < n.clear + 2 || along > 40 || Math.abs(dz * fx - dx * fz) > 5) continue;
        g = Math.min(g, along - n.clear - 6 - 1);
      }
      const res = Math.min(gv, g, gr) + 12;
      // Kryp sakta framåt (ca 1 m/s) om det finns lite plats framför och inget rött eller gående
      if (stuck && gv > 1.5 && gr > 3) return Math.max(res, Math.min(gv, gr) + 12, 16.4);
      return res;
    },
    // Antal aktiva bilar (Quest orkar färre)
    setActive(n) {
      n = Math.max(0, Math.min(cars.length, n));
      for (const c of cars.slice(n)) release(c);
      act = cars.slice(0, n); mesh.count = n;
      const vr = n < cars.length;
      pedMax = vr ? 70 : XMAX; sideMax = vr ? 30 : 60;
    },
    get active() { return act.length; },
    // Trafiken av: bilar och gående döljs, trafikljusen står kvar
    setVisible(v) { mesh.visible = v; pedGroup.visible = v; },
    update(dt, buses, cam) {
      camPos = cam || null;
      T += dt;
      updateLights(); updatePedLights();
      placed.clear();
      rebuild(buses);
      // två halvsteg vid stora tidssteg
      const steps = dt > 0.034 ? 2 : 1;
      for (let k = 0; k < steps; k++) {
        // Bilar som närmar sig en korsning (för företrädet)
        for (const n of nodes.values()) if (n.app.length) n.app.length = 0;
        for (const c of act) if (!c.held.includes(c.lane.to) && c.lane.to.junction && stopAt(c.lane) - c.s < 30) c.lane.to.app.push(c);
        for (const c of act) step(c, dt / steps);
      }
      updatePeds(dt, cam);
      // Vakthund: bil som stått still länge långt från kameran flyttas (sista utvägen vid dödläge)
      let moved = 0;
      for (const c of act) {
        c.still = c.v < 0.2 ? (c.still || 0) + dt : 0;
        const dc = cam ? Math.hypot(c.pos.x - cam.x, c.pos.z - cam.z) : 0;
        if (c.still > 45 && (!cam || dc > 300)) { c.still = 0; spawn(c, cam && [300, 1000]); sys.rescued = (sys.rescued || 0) + 1; }
        // Långt bort från kameran: flytta närmare (men utom synhåll), några per bildruta
        else if (cam && dc > 1400 && moved < 6) { spawn(c, [250, 1000]); moved++; }
      }
      act.forEach((c, i) => {
        at(c.lane, c.s, P);
        c.pos.set(P.x + c.bx, P.y, P.z + c.bz);
        const yaw = Math.atan2(P.fx, P.fz);
        let d = yaw - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        c.yaw += d * Math.min(1, dt * 10);
        c.fx = Math.sin(c.yaw); c.fz = Math.cos(c.yaw);
        e3.set(0, c.yaw, 0);
        m4.compose(c.pos, q.setFromEuler(e3), one);
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
  return sys;
}
