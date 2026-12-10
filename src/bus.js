import * as THREE from 'three';
import { groundAt } from './terrain.js';

// Busslinjer (Ultra): färgade linjeband på gatorna, hållplatsskyltar med väderskydd och
// bussar som kör linjerna och stannar vid hållplatserna. Man kan åka med (BusSystem.ride).
// data.bus = [{ ref, col, d: [{ p: [x,z,...], s: [[avstånd, namn], ...], to }, ...] }]
// data.busStops = [[x, z, [linjer], vinkel*100], ...]

const STEP = 2, LANE = 1.7, BUS_LEN = 12, VMAX = 11, PER_LINE = 2;
const gy = (x, z) => Math.max(0, groundAt(x, z));

// ---------- Banor ----------
export function resample(flat, step) {
  const raw = [];
  for (let i = 0; i < flat.length; i += 2) raw.push([flat[i], flat[i + 1]]);
  const pts = [raw[0]];
  let carry = 0;
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1], b = raw[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-3) continue;
    let s = step - carry;
    for (; s <= L; s += step) pts.push([a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L]);
    carry = L - (s - step);
  }
  const last = raw[raw.length - 1];
  if (Math.hypot(last[0] - pts[pts.length - 1][0], last[1] - pts[pts.length - 1][1]) > 0.3) pts.push(last);
  return pts;
}
// Normaler (höger om färdriktningen), utjämnade så att hörn inte blir hackiga
export function normals(pts) {
  const n = pts.length, N = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 2)], b = pts[Math.min(n - 1, i + 2)];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    N.push([-dz / L, dx / L]);
  }
  return N;
}
// Höjd: brobana om punkten ligger på en bro, annars marken
export function heightFn(roads, bridgeHeight) {
  const bridges = roads.filter((r) => r.b && r.p.length > 1).map((r) => {
    let total = 0; const acc = [0];
    for (let i = 1; i < r.p.length; i++) { total += Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]); acc.push(total); }
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of r.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { p: r.p, acc, total, w: r.w, h: bridgeHeight(r.p, r.w >= 6 ? 9 : 6), x0: x0 - 10, x1: x1 + 10, z0: z0 - 10, z1: z1 + 10 };
  });
  // tx, tz = bussens färdriktning: en bro följs bara om den går åt samma håll som bussen,
  // annars kör bussen under den (korsande bro)
  return (x, z, tx = 0, tz = 0) => {
    let best = null;
    for (const b of bridges) {
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      for (let i = 1; i < b.p.length; i++) {
        const a = b.p[i - 1], c = b.p[i], dx = c[0] - a[0], dz = c[1] - a[1], L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
        const d = Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
        if ((tx || tz) && Math.abs(tx * dx + tz * dz) / Math.sqrt(L2) < 0.8) continue;
        if (d < b.w / 2 + 2.5 && (!best || d < best.d)) best = { d, y: b.h((b.acc[i - 1] + Math.sqrt(L2) * t) / b.total) };
      }
    }
    return best && Number.isFinite(best.y) ? best.y : gy(x, z) + 0.12;
  };
}

class Track {
  constructor(dir, hAt) {
    const pts = resample(dir.p, STEP), N = normals(pts);
    // Körfältet: 1,7 m till höger om vägens mitt
    this.x = new Float32Array(pts.length); this.z = new Float32Array(pts.length); this.y = new Float32Array(pts.length);
    this.cum = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      this.x[i] = pts[i][0] + N[i][0] * LANE; this.z[i] = pts[i][1] + N[i][1] * LANE;
      const pa = pts[Math.max(0, i - 1)], pb = pts[Math.min(pts.length - 1, i + 1)], tl = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1;
      this.y[i] = hAt(pts[i][0], pts[i][1], (pb[0] - pa[0]) / tl, (pb[1] - pa[1]) / tl);
      if (i) this.cum[i] = this.cum[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    }
    this.len = this.cum[pts.length - 1];
    this.center = pts; this.N = N;
    // Hållplatser: avståndet räknat längs körfältet (ungefär detsamma som längs mitten)
    const k = this.len / Math.max(1, (pts.length - 1) * STEP);
    this.stops = dir.s.map(([s, name]) => ({ s: Math.min(this.len - 1, s * k), name })).filter((s) => s.s > 15);
    this.to = dir.to;
  }
  at(s, out) {
    s = Math.max(0, Math.min(this.len, s));
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const L = this.cum[hi] - this.cum[lo] || 1, t = (s - this.cum[lo]) / L;
    out.x = this.x[lo] + (this.x[hi] - this.x[lo]) * t;
    out.y = this.y[lo] + (this.y[hi] - this.y[lo]) * t;
    out.z = this.z[lo] + (this.z[hi] - this.z[lo]) * t;
    return out;
  }
  heading(s) {
    const a = this.at(s - 2, {}), b = this.at(s + 2, {});
    return Math.atan2(b.x - a.x, b.z - a.z);
  }
}

// ---------- Modeller ----------
function paint(g, hex) {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  g = g.index ? g.toNonIndexed() : g;
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
function merge(geos, keepUV = false) {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) {
    if (!geos.every((g) => g.attributes[name])) continue;
    if (name === 'uv' && !keepUV) continue;
    const arrs = geos.map((g) => g.attributes[name].array);
    const m = new Float32Array(arrs.reduce((s, a) => s + a.length, 0));
    let o = 0; for (const a of arrs) { m.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(m, size));
  }
  return out;
}
// Ledad stadsbuss, 12 m, fronten mot +z
function busBody() {
  const W = 2.55, H = 3.0, L = BUS_LEN, z0 = -L / 2;
  const parts = [
    paint(new THREE.BoxGeometry(W, H - 0.55, L).translate(0, 0.35 + (H - 0.55) / 2, 0), '#eef0ee'),
    paint(new THREE.BoxGeometry(W + 0.02, 1.05, L - 1.4).translate(0, 2.0, -0.4), '#1c242c'), // sidorutor
    paint(new THREE.BoxGeometry(W - 0.2, 1.55, 0.06).translate(0, 1.85, L / 2 + 0.01), '#1c242c'), // vindruta
    paint(new THREE.BoxGeometry(W - 0.5, 0.9, 0.06).translate(0, 2.15, z0 - 0.01), '#1c242c'), // bakruta
    paint(new THREE.BoxGeometry(1.9, 0.26, 0.08).translate(0, 2.82, L / 2 + 0.02), '#ffae1a'), // destinationsskylt
    paint(new THREE.BoxGeometry(1.0, 0.24, 0.08).translate(0, 2.8, z0 - 0.02), '#ffae1a'),
    paint(new THREE.BoxGeometry(2.0, 0.32, 5.0).translate(0, H + 0.12, -1.5), '#9aa0a4'), // batterier på taket
    paint(new THREE.BoxGeometry(W + 0.03, 1.6, 1.1).translate(W / 2 - W / 2, 1.4, L / 2 - 1.6), '#1c242c'), // framdörr (båda sidor)
    paint(new THREE.BoxGeometry(W + 0.03, 1.6, 1.1).translate(0, 1.4, 0.3), '#1c242c'), // mittdörr
  ];
  for (const z of [L / 2 - 2.6, -L / 2 + 3.2]) for (const x of [-1.12, 1.12])
    parts.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 0.32, 10).rotateZ(Math.PI / 2).translate(x, 0.5, z), '#1a1a1a'));
  return merge(parts);
}
function busBand() {
  const W = 2.55, L = BUS_LEN;
  return merge([
    paint(new THREE.BoxGeometry(W + 0.04, 0.42, L - 0.2).translate(0, 0.75, 0), '#ffffff'),
    paint(new THREE.BoxGeometry(W - 0.1, 0.3, 0.06).translate(0, 0.75, L / 2 + 0.02), '#ffffff'),
  ]);
}

// Skyltar i en atlas: buss-symbol och linjenumren i sina färger
function stopAtlas(stops, colors) {
  const C = 8, S = 128, cv = document.createElement('canvas');
  const rows = Math.ceil(stops.length / C) || 1;
  cv.width = C * S; cv.height = rows * S;
  const g = cv.getContext('2d');
  stops.forEach((st, i) => {
    const x = (i % C) * S, y = Math.floor(i / C) * S;
    g.fillStyle = '#f4f4ef'; g.fillRect(x, y, S, S);
    g.fillStyle = '#1b4f9c'; g.fillRect(x, y, S, 8); g.fillRect(x, y + S - 8, S, 8); g.fillRect(x, y, 8, S); g.fillRect(x + S - 8, y, 8, S);
    // Buss-symbol
    g.fillStyle = '#1b4f9c';
    g.beginPath(); g.roundRect(x + 26, y + 16, 76, 46, 8); g.fill();
    g.fillStyle = '#f4f4ef';
    for (let k = 0; k < 3; k++) g.fillRect(x + 32 + k * 23, y + 22, 18, 16);
    g.fillStyle = '#1b4f9c';
    g.beginPath(); g.arc(x + 42, y + 64, 7, 0, Math.PI * 2); g.arc(x + 86, y + 64, 7, 0, Math.PI * 2); g.fill();
    // Linjenummer
    const refs = st[2];
    const w = Math.min(36, 104 / refs.length);
    refs.forEach((r, k) => {
      const bx = x + 64 - (refs.length * w) / 2 + k * w;
      g.fillStyle = colors[r] || '#333'; g.fillRect(bx + 1, y + 80, w - 2, 34);
      g.fillStyle = r === '9' ? '#222' : '#fff';
      g.font = `bold ${r.length > 1 ? 20 : 24}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(r, bx + w / 2, y + 98);
    });
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { tex: t, uv: (i) => [((i % C) * S) / cv.width, 1 - (Math.floor(i / C) * S + S) / cv.height, S / cv.width, S / cv.height] };
}
function buildStops(stops, colors) {
  const solid = [], glass = [], signs = [];
  const atlas = stopAtlas(stops, colors);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  stops.forEach((st, i) => {
    const [x, z, , a100] = st, ang = a100 / 100, y = gy(x, z);
    m.compose(p.set(x, y, z), q.setFromAxisAngle(up, ang), one);
    const add = (arr, g) => arr.push(g.applyMatrix4(m));
    // Stolpe och skylt (lokal +z mot gatan)
    add(solid, paint(new THREE.CylinderGeometry(0.045, 0.045, 2.9, 6).translate(0.9, 1.45, 0.4), '#8c9196'));
    const sg = new THREE.PlaneGeometry(0.62, 0.62);
    const [u0, v0, du, dv] = atlas.uv(i), uv = sg.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * du, v0 + uv.getY(k) * dv);
    // Skylten vinkelrätt mot gatan, synlig från båda håll
    const s1 = sg.clone().rotateY(Math.PI / 2).translate(0.93, 2.6, 0.4), s2 = sg.clone().rotateY(-Math.PI / 2).translate(0.87, 2.6, 0.4);
    for (const s of [s1, s2]) { const g = paint(s, '#ffffff'); g.setAttribute('uv', s.toNonIndexed().attributes.uv); signs.push(g.applyMatrix4(m)); }
    // Väderskydd bakom skylten, öppet mot gatan
    add(solid, paint(new THREE.BoxGeometry(3.6, 0.12, 1.7).translate(-0.8, 2.35, -0.95), '#3b4248'));
    for (const xx of [-2.5, 0.9]) add(solid, paint(new THREE.BoxGeometry(0.08, 2.3, 0.08).translate(xx, 1.15, -1.7), '#3b4248'));
    add(solid, paint(new THREE.BoxGeometry(2.4, 0.08, 0.4).translate(-0.8, 0.48, -1.45), '#6b5a48'));
    add(glass, paint(new THREE.BoxGeometry(3.4, 2.0, 0.04).translate(-0.8, 1.25, -1.75), '#cfe3ee'));
    for (const xx of [-2.5, 0.9]) add(glass, paint(new THREE.BoxGeometry(0.04, 2.0, 1.4).translate(xx, 1.25, -1.05), '#cfe3ee'));
  });
  if (!stops.length) return [];
  const signGeo = merge(signs, true);
  return [
    new THREE.Mesh(merge(solid), new THREE.MeshLambertMaterial({ vertexColors: true })),
    new THREE.Mesh(merge(glass), new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false })),
    new THREE.Mesh(signGeo, new THREE.MeshLambertMaterial({ map: atlas.tex, side: THREE.DoubleSide })),
  ];
}

// Linjeband på gatan. Där flera linjer delar gata läggs banden bredvid varandra.
function buildRibbons(lines) {
  const CELL = 10, cells = new Map();
  const key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  lines.forEach((ln, li) => ln.tracks.forEach((tr) => {
    for (const p of tr.center) { const k = key(p[0], p[1]); if (!cells.has(k)) cells.set(k, new Set()); cells.get(k).add(li); }
  }));
  const pos = [], col = [], lat = [], lid = [];
  const W = 0.7;
  lines.forEach((ln, li) => {
    const c = new THREE.Color(ln.col).convertSRGBToLinear();
    for (const tr of ln.tracks) {
      const n = tr.center.length;
      const raw = tr.center.map((p) => { const s = [...cells.get(key(p[0], p[1]))].sort((a, b) => a - b); return (s.indexOf(li) - (s.length - 1) / 2) * (W + 0.15); });
      // Glidande medelvärde över ±24 m så att banden byter plats mjukt
      const off = raw.map((_, i) => { let s = 0, c2 = 0; for (let k = Math.max(0, i - 12); k <= Math.min(n - 1, i + 12); k++) { s += raw[k]; c2++; } return s / c2; });
      for (let i = 0; i < n - 1; i++) {
        // Varje hörn: vägmitten + sidoförskjutning (nx, nz, meter); shadern skalar förskjutningen
        // med avståndet så att linjerna syns som en linjekarta från luften
        const v = (j, side) => {
          const [x, z] = tr.center[j], [nx, nz] = tr.N[j];
          pos.push(x, tr.y[j] + 0.06, z); lat.push(nx, nz, LANE * 0.55 + off[j] + side * W / 2);
          col.push(c.r, c.g, c.b); lid.push(li);
        };
        v(i, -1); v(i + 1, -1); v(i, 1); v(i, 1); v(i + 1, -1); v(i + 1, 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aLat', new THREE.Float32BufferAttribute(lat, 3));
  g.setAttribute('aLine', new THREE.Float32BufferAttribute(lid, 1));
  const only = { value: -1 };
  // Genomskinlig (fast helt täckande) så att den ritas efter det halvgenomskinliga stadsmarkskiktet
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOnly = only;
    sh.vertexShader = 'attribute vec3 aLat;\nattribute float aLine;\nuniform float uOnly;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n' +
      '  vec3 ribW = (modelMatrix * vec4(position, 1.0)).xyz;\n' +
      '  float ribK = clamp(distance(ribW, cameraPosition) / 90.0, 1.0, 9.0);\n' +
      '  transformed.xz += aLat.xy * aLat.z * ribK;\n' +
      '  transformed.y += (ribK - 1.0) * 0.4;\n' +
      '  if (uOnly >= 0.0 && abs(aLine - uOnly) > 0.5) transformed = vec3(0.0);\n');
  };
  mat.customProgramCacheKey = () => 'busRibbon';
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.userData.only = only;
  mesh.renderOrder = -1;
  return mesh;
}

// ---------- Systemet ----------
export function buildBus(data, { bridgeHeight }) {
  const hAt = heightFn(data.roads, bridgeHeight);
  const lines = (data.bus || []).map((l) => ({ ref: l.ref, col: l.col, tracks: l.d.map((d) => new Track(d, hAt)).filter((t) => t.len > 50) })).filter((l) => l.tracks.length);
  const group = new THREE.Group();
  if (!lines.length) return { group, lines, update() {}, ride() {}, stopRide() {}, riding: false };
  const colors = Object.fromEntries(lines.map((l) => [l.ref, l.col]));
  const ribbons = buildRibbons(lines);
  group.add(ribbons);
  const stopMeshes = buildStops(data.busStops || [], colors);
  for (const m of stopMeshes) group.add(m);

  // Bussarna: PER_LINE per linje, jämnt fördelade
  const buses = [];
  lines.forEach((ln, li) => {
    const total = ln.tracks.reduce((s, t) => s + t.len, 0);
    for (let k = 0; k < PER_LINE; k++) {
      // Utspridda startlägen (olika linjer börjar ofta vid samma ändhållplats)
      let s = ((total * k) / PER_LINE + li * 173) % total, ti = 0;
      while (ti < ln.tracks.length - 1 && s > ln.tracks[ti].len) { s -= ln.tracks[ti].len; ti++; }
      const tr = ln.tracks[ti];
      const next = tr.stops.findIndex((st) => st.s > s + 5);
      buses.push({ li, ti, s, v: 0, dwell: 0, next: next < 0 ? tr.stops.length : next, yaw: 0, pos: new THREE.Vector3(), pitch: 0 });
    }
  });
  const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const body = new THREE.InstancedMesh(busBody(), bodyMat, buses.length);
  const band = new THREE.InstancedMesh(busBand(), bodyMat, buses.length);
  buses.forEach((b, i) => band.setColorAt(i, new THREE.Color(lines[b.li].col)));
  for (const m of [body, band]) { m.frustumCulled = false; group.add(m); }

  // Förarplatsen: instrumentbräda, ratt, stolpar och tak (lokalt, fronten mot +z, föraren på +x)
  const cockpit = new THREE.Mesh(merge([
    paint(new THREE.BoxGeometry(2.45, 0.5, 0.75).translate(0, 1.3, BUS_LEN / 2 - 0.42), '#2a2e33'),
    paint(new THREE.BoxGeometry(0.7, 0.3, 0.5).translate(0.65, 1.62, BUS_LEN / 2 - 0.75), '#1d2024'),
    paint(new THREE.TorusGeometry(0.25, 0.03, 6, 18).rotateX(-1.0).translate(0.65, 1.78, BUS_LEN / 2 - 1.05), '#111'),
    paint(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5).rotateX(-1.0).translate(0.65, 1.6, BUS_LEN / 2 - 0.88), '#111'),
    paint(new THREE.BoxGeometry(0.14, 1.7, 0.14).translate(1.2, 1.95, BUS_LEN / 2 - 0.08), '#dcdedc'),
    paint(new THREE.BoxGeometry(0.14, 1.7, 0.14).translate(-1.2, 1.95, BUS_LEN / 2 - 0.08), '#dcdedc'),
    paint(new THREE.BoxGeometry(2.5, 0.4, 0.2).translate(0, 2.85, BUS_LEN / 2 - 0.1), '#dcdedc'),
    paint(new THREE.BoxGeometry(2.5, 0.05, 4).translate(0, 3.0, BUS_LEN / 2 - 2), '#c9ccc9'),
    paint(new THREE.BoxGeometry(0.06, 0.75, 3).translate(1.24, 0.95, BUS_LEN / 2 - 1.7), '#dcdedc'),
    paint(new THREE.BoxGeometry(0.06, 0.75, 3).translate(-1.24, 0.95, BUS_LEN / 2 - 1.7), '#dcdedc'),
    paint(new THREE.BoxGeometry(0.06, 2.2, 0.08).translate(-0.2, 1.5, BUS_LEN / 2 - 1.6), '#f2c200'), // stång
    paint(new THREE.BoxGeometry(0.55, 0.12, 0.55).translate(0.65, 1.05, BUS_LEN / 2 - 1.75), '#2b3d5c'), // förarstol
    paint(new THREE.BoxGeometry(0.55, 0.7, 0.1).translate(0.65, 1.45, BUS_LEN / 2 - 2.0), '#2b3d5c'),
  ]), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  cockpit.visible = false; cockpit.matrixAutoUpdate = false; cockpit.frustumCulled = false;
  group.add(cockpit);

  const A = {}, F = {}, R = {}, P = {};
  // Avstånd (mitt till mitt) till närmaste buss framför på min egen väg, åt samma håll
  function gapAhead(b, tr, bi) {
    let best = Infinity;
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    buses.forEach((o, oi) => {
      if (o === b) return;
      const dx = o.pos.x - b.pos.x, dz = o.pos.z - b.pos.z;
      if (Math.abs(dx) > 70 || Math.abs(dz) > 70) return;
      if (Math.cos(o.yaw - b.yaw) < 0.3) return; // mötande eller korsande
      const ahead = dx * fx + dz * fz;
      if (ahead < 0 || (ahead < 0.5 && oi > bi)) return;
      tr.at(b.s + ahead, P);
      if (Math.hypot(P.x - o.pos.x, P.z - o.pos.z) > 3.2) return;
      best = Math.min(best, ahead);
    });
    return best;
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
  function speedLimit(tr, s) {
    // Kurvor: sänk farten efter hur mycket riktningen ändras de närmaste 8–24 m
    let v = VMAX;
    const h0 = tr.heading(s);
    for (const d of [8, 16, 24]) {
      if (s + d > tr.len) break;
      let dh = Math.abs(tr.heading(s + d) - h0); if (dh > Math.PI) dh = 2 * Math.PI - dh;
      const k = dh / d;
      if (k > 1e-4) v = Math.min(v, Math.sqrt(1.5 / k) + d * 0.08);
    }
    return Math.max(2.5, v);
  }
  function step(b, dt, bi) {
    const ln = lines[b.li], tr = ln.tracks[b.ti];
    if (b.dwell > 0) { b.dwell -= dt; b.v = 0; return null; }
    const st = tr.stops[b.next];
    const dStop = st ? st.s - b.s : tr.len - b.s + 30;
    let target = Math.min(speedLimit(tr, b.s), Math.sqrt(2 * 1.1 * Math.max(0, dStop - 0.5)));
    // Kö: håll 4 m lucka till bussen framför
    // Bussar framför på samma bana, och bilar (trafiken) framför i körfältet
    const gap = Math.min(gapAhead(b, tr, bi), sys.obstacleGap ? sys.obstacleGap(b.pos, Math.sin(b.yaw), Math.cos(b.yaw), b) : Infinity);
    if (gap < 80) target = Math.min(target, Math.sqrt(2 * 2.0 * Math.max(0, gap - BUS_LEN - 4)));
    b.v = b.v < target ? Math.min(target, b.v + 1.2 * dt) : Math.max(target, b.v - 2.2 * dt);
    if (st && dStop < 1.2 && b.v < 0.6) { b.dwell = 9; b.next++; b.v = 0; return st.name; }
    b.s += (target > 0.05 ? Math.max(b.v, st ? 0 : 1) : b.v) * dt;
    if (b.s >= tr.len) {
      // Slutet av linjen (eller kartan): fortsätt i motsatt riktning
      b.ti = (b.ti + 1) % ln.tracks.length;
      b.s = 0; b.next = 0; b.v = 0; b.dwell = 6;
      if (ln.tracks.length === 1) b.ti = 0;
    }
    return null;
  }
  const sys = {
    group, lines, buses, riding: null, linesVisible: true, view: 'chase', cam: new THREE.Vector3(), camYaw: 0, camFresh: true,
    events: [],
    update(dt) {
      this.events.length = 0;
      buses.forEach((b, i) => {
        const arrived = step(b, dt, i);
        if (arrived && this.riding === b) this.events.push(arrived);
        const tr = lines[b.li].tracks[b.ti];
        tr.at(b.s + BUS_LEN * 0.3, F); tr.at(b.s - BUS_LEN * 0.3, R); tr.at(b.s, A);
        b.yaw = Math.atan2(F.x - R.x, F.z - R.z);
        b.pitch = Math.atan2(F.y - R.y, Math.hypot(F.x - R.x, F.z - R.z));
        b.pos.set((F.x + R.x) / 2, (F.y + R.y) / 2, (F.z + R.z) / 2);
        e.set(-b.pitch, b.yaw, 0);
        m4.compose(b.pos, q.setFromEuler(e), this.riding === b && this.view === 'driver' ? zero : one);
        body.setMatrixAt(i, m4); band.setMatrixAt(i, m4);
        if (this.riding === b) { cockpit.matrix.compose(b.pos, q, one); cockpit.matrixWorldNeedsUpdate = true; }
      });
      body.instanceMatrix.needsUpdate = true; band.instanceMatrix.needsUpdate = true;
      if (band.instanceColor) band.instanceColor.needsUpdate = true;
    },
    setLinesVisible(v) { this.linesVisible = v; ribbons.visible = v; },
    // Åk med: välj linje (index), åker med den buss på linjen som är närmast punkten p
    ride(li, p) {
      const cand = buses.filter((b) => b.li === li);
      cand.sort((a, b) => a.pos.distanceToSquared(p || a.pos) - b.pos.distanceToSquared(p || b.pos));
      this.riding = cand[0]; this.camFresh = true;
      cockpit.visible = this.view === 'driver';
      ribbons.userData.only.value = li;
      return lines[li];
    },
    stopRide() { this.riding = null; ribbons.userData.only.value = -1; cockpit.visible = false; },
    toggleView() { this.view = this.view === 'chase' ? 'driver' : 'chase'; cockpit.visible = !!this.riding && this.view === 'driver'; this.camFresh = true; return this.view; },
    // Kameran: 'chase' = snett bakom och ovanför bussen (mjukt följande), 'driver' = förarplatsen
    seat(drone, dt = 0.016) {
      const b = this.riding;
      const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
      if (this.view === 'driver') {
        // Lokalt (0.65, 2.05, L/2 - 1.3): föraren sitter till vänster (lokal +x = vänster om färdriktningen)
        const f = BUS_LEN / 2 - 1.3;
        drone.pos.set(b.pos.x + fx * f + fz * 0.65, b.pos.y + 2.05 + Math.sin(b.pitch) * f, b.pos.z + fz * f - fx * 0.65);
        drone.yaw = b.yaw + Math.PI;
      } else {
        let d = b.yaw - this.camYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.camYaw = this.camFresh ? b.yaw : this.camYaw + d * (1 - Math.exp(-dt * 2.2));
        const cx = Math.sin(this.camYaw), cz = Math.cos(this.camYaw);
        const tx = b.pos.x - cx * 19 + cz * 2.5, tz = b.pos.z - cz * 19 - cx * 2.5;
        const ty = Math.max(b.pos.y, groundAt(tx, tz)) + 7.5;
        if (this.camFresh) this.cam.set(tx, ty, tz);
        else this.cam.lerp({ x: tx, y: ty, z: tz }, 1 - Math.exp(-dt * 5));
        drone.pos.copy(this.cam);
        drone.yaw = this.camYaw + Math.PI;
      }
      this.camFresh = false;
      drone.vel.set(fx * b.v, 0, fz * b.v);
      drone.pitch = drone.roll = 0;
    },
    rideText() {
      const b = this.riding; if (!b) return '';
      const ln = lines[b.li], tr = ln.tracks[b.ti], st = tr.stops[b.next];
      const kmh = Math.round(b.v * 3.6);
      return `Linje ${ln.ref} → ${tr.to} · ${b.dwell > 0 ? 'Hållplats' : 'Nästa: ' + (st?.name || 'ändhållplats')} · ${kmh} km/h`;
    },
  };
  sys.update(0);
  return sys;
}
