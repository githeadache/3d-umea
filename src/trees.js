import * as THREE from 'three';
import { groundAt } from './terrain.js';
import { seasonU } from './season.js';

// Sju trädtyper: 0 gran, 1 björk, 2 lövträd (lönn/lind), 3 poppel, 4 tall, 5 litet träd (rönn/apel),
// 6 flerstammig trädgårdsbjörk.
// data.trees är en platt lista [x, z, typ, skala*100, ...].
//
// Två detaljnivåer. Den enkla (LO) ritas per 800 m-ruta för alla träd. Den detaljerade (HI)
// är en gemensam uppsättning som fylls med träden inom NEAR_R meter från kameran och fylls
// om när kameran flyttat sig en bit. LO-träden inom samma radie göms i vertexshadern, så
// att varje träd bara ritas i en version.
// Kronorna får mjuka "sfäriska" normaler och mörkare färg nedtill och inåt, så att de ser
// runda och lummiga ut i stället för kantiga trots få polygoner.

const NEAR_R = 230, REFILL = 30;

// ---------- Geometrihjälp ----------
const noise = (x, y, z) =>
  (Math.sin(x * 1.9 + y * 0.7) * Math.cos(z * 1.6 - y * 1.1) + Math.sin(x * 3.7 - z * 2.9 + y * 2.3) * 0.5) / 1.5;
const C = (hex) => new THREE.Color(hex);

// leaf: 0 stam/gren, 1 lövkrona, 2 barr (årstiderna färgar efter den)
function finish(g, colors, keepUV = false, leaf = 0) {
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aLeaf', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(leaf), 1));
  if (!keepUV) g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
function merge(geos) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color', 'uv', 'aLeaf']) {
    if (!geos.every((g) => g.attributes[name])) continue;
    const arrs = geos.map((g) => g.attributes[name].array);
    const merged = new Float32Array(arrs.reduce((s, a) => s + a.length, 0));
    let o = 0;
    for (const a of arrs) { merged.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(merged, name === 'uv' ? 2 : name === 'aLeaf' ? 1 : 3));
  }
  out.computeBoundingSphere();
  return out;
}

// En lövklump i kronan. crown = { c: [x,y,z], y0, y1, rad, top, bot } för skuggning och normaler.
function clump(crown, cx, cy, cz, r, sx, sy, sz, detail, seed, bump = 0.2, uvs = false) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const col = new Float32Array(p.count * 3);
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Color();
  const [kx, ky, kz] = crown.c;
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i));
    if (uvs) uv.setXY(i, (Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5) * Math.max(1, Math.round(r * 1.2)) + seed * 0.37, (Math.acos(THREE.MathUtils.clamp(v.y, -1, 1)) / Math.PI) * 0.55 * r * sy);
    const d = 1 + bump * noise(v.x * 2.3 + seed, v.y * 2.3 - seed * 0.7, v.z * 2.3 + seed * 1.3);
    const x = cx + v.x * r * sx * d, y = cy + v.y * r * sy * d, z = cz + v.z * r * sz * d;
    p.setXYZ(i, x, y, z);
    a.set(v.x / sx, v.y / sy, v.z / sz).normalize();
    b.set(x - kx, (y - ky) * 0.8, z - kz).normalize();
    a.multiplyScalar(0.55).addScaledVector(b, 0.45);
    a.y += 0.22;
    a.normalize();
    n.setXYZ(i, a.x, a.y, a.z);
    // Mörkare nedtill och inne i kronan, ljusare spetsar ut mot ljuset
    const h = THREE.MathUtils.clamp((y - crown.y0) / (crown.y1 - crown.y0), 0, 1);
    const out = THREE.MathUtils.clamp(Math.hypot(x - kx, z - kz) / (crown.rad || 3), 0, 1);
    const sh = (uvs ? 0.72 : 0.55) + 0.35 * h + 0.2 * out + 0.08 * noise(x * 1.3, y * 1.3, z * 1.3);
    c.copy(crown.bot).lerp(crown.top, h).multiplyScalar(sh);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  return finish(g, col, uvs, crown.ever ? 2 : 1);
}

// Kronklump: i den enkla modellen en slät klump, i den detaljerade en tät inre klump plus ett
// yttre skal med genomsläppande lövtextur (alphaTest) som ger fransig kontur.
let LEAVES = null;
function leafy(parts, cr, x, y, z, r, sx, sy, sz, detail, seed, bump) {
  if (!LEAVES) { parts.push(clump(cr, x, y, z, r, sx, sy, sz, 0, seed, bump * 0.5)); return; }
  parts.push(clump(cr, x, y, z, r * (cr.core || 0.78), sx, sy, sz, 1, seed, bump * 0.6));
  LEAVES.push(clump(cr, x, y, z, r * 1.08, sx, sy, sz, 1, seed + 5, bump * 0.8, true));
}
function leafTexture() {
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Lövklasar: täta i mitten, glesnar utåt, med luckor mellan klasarna
  const leaves = [];
  for (let c = 0; c < 46; c++) {
    const cx = rnd() * S, cy = rnd() * S, cr = 14 + rnd() * 16, tone = 0.75 + rnd() * 0.25;
    for (let i = 0; i < 38; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * cr;
      leaves.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, tone * (0.7 + 0.3 * (1 - d / cr))]);
    }
  }
  for (const [x, y, tn] of leaves) {
    const l = 7 + rnd() * 6, w = l * (0.42 + rnd() * 0.2), a = rnd() * Math.PI;
    const v = Math.round(255 * Math.min(1, tn + rnd() * 0.12));
    g.fillStyle = `rgb(${v},${Math.min(255, v + 8)},${Math.round(v * 0.9)})`;
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      g.beginPath(); g.ellipse(x + dx, y + dy, l / 2, w / 2, a, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Stam eller gren mellan två punkter; colorAt(t, vinkel) ger färgen längs stammen
// bend = { a, f, s }: krökning (meter i sidled), rotansvällning och fröt för krökens riktning
function limb(x0, y0, z0, x1, y1, z1, r0, r1, seg, hseg, colorAt, bend = null) {
  const L = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const g = new THREE.CylinderGeometry(r1, r0, L, seg, hseg, true);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / L + 0.5, ang = Math.atan2(p.getZ(i), p.getX(i));
    if (bend) {
      const fl = 1 + bend.f * Math.max(0, 1 - t / 0.07) ** 2 + 0.06 * noise(ang * 1.5, t * 9, bend.s);
      const ox = bend.a * (Math.sin(t * Math.PI * 1.2 + bend.s) - Math.sin(bend.s)) , oz = bend.a * 0.6 * (Math.sin(t * Math.PI * 2.1 + bend.s * 2) - Math.sin(bend.s * 2));
      p.setXYZ(i, p.getX(i) * fl + ox, p.getY(i), p.getZ(i) * fl + oz);
    }
    c.copy(colorAt(t, ang));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  if (bend) g.computeVertexNormals();
  const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return finish(g, col);
}
const solid = (hex, dark = 0.75) => { const a = C(hex).multiplyScalar(0.6), b = a.clone().multiplyScalar(dark), c = new THREE.Color(); return (t) => c.copy(b).lerp(a, t); };
// Björkbark: krithvit med vågräta svarta streck (lenticeller), mörk skrovlig bas som ger
// sig upp i svarta fläckar, och svarta "ögon" där grenar suttit
const birchBark = (seed = 0) => {
  const w = C('#ece9e0'), cream = C('#d9d1bf'), d = C('#23201e'), base = C('#3c3833'), c = new THREE.Color();
  return (t, ang) => {
    const n = noise(t * 20 + seed, ang * 1.3, 1.7 + seed);
    const rough = 0.07 + 0.04 * n; // den mörka basen når olika högt runt stammen
    if (t < rough) return c.copy(base).lerp(d, 0.4 + 0.4 * noise(t * 60, ang * 3, seed)).multiplyScalar(0.9 + 0.2 * n);
    if (t < rough + 0.07 && noise(t * 40, ang * 2.5, seed + 2) > 0.15) return c.copy(d).lerp(base, 0.5);
    if (noise(t * 70 + seed, ang * 0.9, 5.1) > 0.5) return c.copy(d).lerp(w, 0.1); // streck, breda runt om och smala på höjden
    if (noise(t * 13, ang * 2.2, seed + 8) > 0.72) return c.copy(d).lerp(w, 0.15); // grenärr
    return c.copy(w).lerp(cream, 0.5 + 0.5 * noise(t * 9, ang, seed + 4)).multiplyScalar(0.9 + 0.1 * Math.sin(t * 50));
  };
};

// Granvåning: kon med taggig, nedhängande kant
function tier(y, h, r, seg, seed, top, bot, hseg = 2) {
  const g = new THREE.ConeGeometry(r, h, seg, hseg, true);
  g.translate(0, y + h / 2, 0);
  const p = g.attributes.position, n = g.attributes.normal, col = new Float32Array(p.count * 3);
  const v = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
    const rr = Math.hypot(x, z), ang = Math.atan2(z, x);
    if (rr > 0.01) {
      const k = Math.round((ang / (Math.PI * 2)) * seg);
      const jag = k % 2 ? 0.78 : 1.06 + 0.08 * noise(seed, k, 1);
      const isBase = yy < y + 0.01;
      x *= isBase ? jag : 0.95 + 0.1 * jag; z *= isBase ? jag : 0.95 + 0.1 * jag;
      if (isBase) yy -= 0.35 * h * (k % 2 ? 0.4 : 1);
    }
    p.setXYZ(i, x, yy, z);
    v.set(x, 0, z).normalize().multiplyScalar(0.75);
    v.y = 0.65;
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    const t = THREE.MathUtils.clamp((yy - y + 0.35 * h) / (h * 1.35), 0, 1);
    c.copy(bot).lerp(top, t).multiplyScalar(0.55 + 0.5 * t);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  return finish(g, col, false, 2);
}

// ---------- Modeller ----------
// Verkliga lövkronor är mörka och dova (albedo runt 5–10 %)
const LEAF = (hex) => { const c = C(hex), l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return c.lerp(new THREE.Color(l, l, l), 0.18).multiplyScalar(0.46); };
function crownOf(c, y0, y1, rad, top, bot) { return { c, y0, y1, rad, top: LEAF(top), bot: LEAF(bot) }; }

function spruce(hi) {
  const parts = [limb(0, 0, 0, 0, 3, 0, 0.3, 0.2, hi ? 6 : 4, 1, solid('#66503c'))];
  const top = LEAF('#55764f'), bot = LEAF('#2f4a34');
  const N = hi ? 6 : 3;
  for (let i = 0; i < N; i++) {
    const t = i / N, y = 1.6 + t * 10.5, r = 3.1 * (1 - t * 0.82), h = (12.5 / N) * 1.55;
    parts.push(tier(y, h, r, hi ? 10 : 6, i * 3.1, top, bot, hi ? 2 : 1));
  }
  return merge(parts);
}
function pine(hi) {
  const bark = (t) => C('#4a3a30').lerp(C('#8a5a3e'), t);
  const parts = [limb(0, 0, 0, 0.3, 11.5, 0.1, 0.32, 0.16, hi ? 6 : 4, hi ? 3 : 1, bark)];
  const cr = crownOf([0.2, 11.3, 0], 9.6, 13, 3.4, '#4e6e3a', '#22381f');
  cr.ever = true;
  const cl = hi
    ? [[0.2, 11.6, 0, 2.2], [-1.8, 10.9, 0.8, 1.6], [1.9, 10.6, -0.9, 1.5], [0.6, 12.6, 1.4, 1.4], [-0.6, 10.4, -1.7, 1.3]]
    : [[0, 11.2, 0.2, 3.0]];
  if (hi) for (const [x, y, z] of cl.slice(1)) parts.push(limb(0.2, y - 1.2, 0, x * 0.8, y - 0.3, z * 0.8, 0.09, 0.05, 4, 1, bark));
  cl.forEach(([x, y, z, r], i) => leafy(parts, cr, x, y, z, r, 1, 0.55, 1, hi ? 1 : 0, i * 2.7, 0.25));
  return merge(parts);
}
// Björk ("Björkarnas stad"): smal vit stam med svarta fläckar, luftig krona med hängande
// grenverk (långsträckta klumpar längst ut och nederst), ljust gulgrönt löv.
function birchCrown(parts, hi, cr, cl, seed) {
  cl.forEach(([x, y, z, r, sy], i) => leafy(parts, cr, x, y, z, r, 1, sy, 1, hi ? 1 : 0, i * 1.9 + seed, 0.24));
}
function birch(hi) {
  const bark = birchBark();
  const parts = [hi ? limb(0, 0, 0, 0.15, 10, 0, 0.22, 0.05, 10, 16, bark, { a: 0.22, f: 0.6, s: 0.7 }) : limb(0, 0, 0, 0.15, 10, 0, 0.21, 0.06, 4, 1, bark)];
  const cr = crownOf([0, 8.4, 0], 4.0, 12.6, 2.7, '#a6cc62', '#46742c');
  cr.core = 0.62;
  const cl = hi
    ? [[0, 10.2, 0, 1.75, 1.45], [-1.3, 8.2, 0.6, 1.5, 1.4], [1.2, 7.8, -0.7, 1.45, 1.45], [0.5, 6.8, 1.3, 1.25, 1.5], [-0.6, 6.6, -1.2, 1.2, 1.5],
       [0.2, 11.6, 0.2, 1.0, 1.3], [-2.0, 6.2, -0.2, 0.8, 2.1], [2.0, 6.0, 0.4, 0.8, 2.2]]
    : [[0.1, 8.4, 0.1, 2.3, 2.0]];
  if (hi) {
    // Grenar: vita med mörka partier, uppåtriktade och sedan hängande ut mot klumparna
    const twig = birchBark(3);
    for (const [x, y, z] of cl.slice(1, 5)) parts.push(limb(0.05, y - 1.9, 0, x * 0.85, y + 0.3, z * 0.85, 0.075, 0.03, 5, 2, twig));
    for (const [x, y, z] of cl.slice(6)) parts.push(limb(0.08, y + 0.6, 0, x * 0.9, y + 0.9, z * 0.9, 0.06, 0.025, 4, 1, twig));
    // Nedersta döda kvistar (typiska för björk)
    for (const [a, y] of [[0.6, 3.6], [2.9, 4.3], [4.6, 3.1]]) parts.push(limb(0.03, y, 0, Math.cos(a) * 0.7, y + 0.25, Math.sin(a) * 0.7, 0.025, 0.008, 3, 1, () => C('#3a332d')));
  }
  birchCrown(parts, hi, cr, cl, 4);
  return merge(parts);
}
// Flerstammig trädgårdsbjörk: tre stammar som delar sig från roten
function clumpBirch(hi) {
  const stems = [[1.1, 0.5], [-0.9, 0.8], [0.1, -1.1]];
  const parts = (hi ? stems : stems.slice(0, 2)).map(([dx, dz], i) => hi
    ? limb(0, 0, 0, dx, 8.2, dz, 0.16, 0.045, 8, 13, birchBark(i * 5), { a: 0.15, f: 0.45, s: i * 2.1 })
    : limb(0, 0, 0, dx, 8.2, dz, 0.15, 0.05, 3, 1, birchBark()));
  const cr = crownOf([0, 7.4, 0], 3.4, 11, 3.2, '#a6cc62', '#46742c');
  cr.core = 0.62;
  const cl = hi
    ? [[1.2, 8.6, 0.6, 1.5, 1.4], [-1.0, 8.9, 0.9, 1.5, 1.4], [0.1, 8.4, -1.3, 1.45, 1.45], [0, 10.2, 0, 1.3, 1.3],
       [2.2, 6.4, 0.6, 0.85, 2.0], [-2.1, 6.6, 1.0, 0.85, 2.0]]
    : [[0.1, 8.0, 0.1, 2.6, 1.7]];
  birchCrown(parts, hi, cr, cl, 31);
  return merge(parts);
}
function broad(hi) {
  const bark = solid('#7a604a', 0.75);
  const parts = [limb(0, 0, 0, 0, 3.6, 0, 0.36, 0.26, hi ? 7 : 4, 1, bark)];
  const cr = crownOf([0, 6.2, 0], 3.2, 9.4, 3.6, '#6f9e47', '#2c4d22');
  const cl = hi
    ? [[0, 7.4, 0, 2.5], [-2.0, 6.0, 0.9, 2.0], [1.9, 5.8, -1.0, 2.0], [0.6, 5.4, 2.0, 1.8], [-0.9, 5.2, -1.9, 1.8], [0.4, 8.4, -0.6, 1.6]]
    : [[0, 6.8, 0, 3.0], [-0.9, 5.4, 0.6, 2.3]];
  if (hi) for (const [x, y, z] of cl.slice(1, 5)) parts.push(limb(0, 3.2, 0, x * 0.75, y - 0.2, z * 0.75, 0.16, 0.07, 5, 1, bark));
  cl.forEach(([x, y, z, r], i) => leafy(parts, cr, x, y, z, r, 1, 0.82, 1, hi ? 1 : 0, i * 3.3 + 9, 0.2));
  return merge(parts);
}
function poplar(hi) {
  const parts = [limb(0, 0, 0, 0, 4, 0, 0.32, 0.22, hi ? 6 : 4, 1, solid('#7a6e60'))];
  const cr = crownOf([0, 9, 0], 2.8, 15.5, 2.1, '#6c9a48', '#2f5126');
  const cl = hi
    ? [[0, 6.0, 0, 1.9, 1.7], [0.3, 9.4, 0.2, 1.8, 1.8], [-0.2, 12.6, -0.1, 1.4, 1.8], [0.6, 7.6, -0.7, 1.3, 1.6]]
    : [[0, 9.0, 0, 2.0, 3.2]];
  cl.forEach(([x, y, z, r, sy], i) => leafy(parts, cr, x, y, z, r, 1, sy, 1, hi ? 1 : 0, i * 2.1 + 15, 0.18));
  return merge(parts);
}
function small(hi) {
  const bark = solid('#76634f', 0.75);
  const parts = [limb(0, 0, 0, 0.2, 2.2, 0, 0.17, 0.11, hi ? 6 : 4, 1, bark)];
  const cr = crownOf([0.1, 3.6, 0], 1.7, 5.6, 2.2, '#8bb453', '#3d6328');
  const cl = hi
    ? [[0.1, 4.0, 0, 1.5], [-1.0, 3.3, 0.5, 1.2], [1.0, 3.2, -0.4, 1.2], [0.2, 3.0, 1.1, 1.1]]
    : [[0.1, 3.7, 0, 1.9]];
  if (hi) for (const [x, y, z] of cl.slice(1)) parts.push(limb(0.15, 2.0, 0, x * 0.8, y, z * 0.8, 0.07, 0.04, 4, 1, bark));
  cl.forEach(([x, y, z, r], i) => leafy(parts, cr, x, y, z, r, 1, 0.8, 1, hi ? 1 : 0, i * 2.9 + 21, 0.22));
  return merge(parts);
}
const BUILDERS = [spruce, birch, broad, poplar, pine, small, clumpBirch];
const NT = BUILDERS.length;

// ---------- Material ----------
// Årstider i shadern: vår = kala kvistar, sommar = som modellen, höst = gult/orange/rött,
// vinter = rimfrost på lövträden och snö på barrträden. I den detaljerade modellen göms den
// täta inre kronan vår och vinter, och lövskalet glesas ut så att grenverket syns.
function seasonShader(sh, kind) {
  sh.uniforms.uSeason = seasonU;
  sh.uniforms.uNear = nearU;
  const bare = '(uSeason < 0.5 || uSeason > 2.5)';
  sh.vertexShader = 'uniform vec4 uNear;\nuniform float uSeason;\nattribute float aLeaf;\nvarying float vLeaf;\nvarying vec3 vTreeO;\n' +
    sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' +
      '  vLeaf = aLeaf;\n' +
      '  vTreeO = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;\n' +
      (kind === 'lo' ? '  if (distance(vTreeO, uNear.xyz) < uNear.w) transformed = vec3(0.0);\n' : '') +
      (kind === 'hi' ? '  if (' + bare + ' && aLeaf > 0.5 && aLeaf < 1.5) transformed = vec3(0.0);\n' : ''));
  let fs = 'uniform float uSeason;\nvarying float vLeaf;\nvarying vec3 vTreeO;\n' + sh.fragmentShader;
  if (kind === 'leaf') fs = fs.replace('#include <map_fragment>', '#include <map_fragment>\n' +
    '  if (' + bare + ' && vLeaf > 0.5 && vLeaf < 1.5 && fract(sampledDiffuseColor.r * 13.0) < 0.62) discard;\n');
  fs = fs.replace('#include <color_fragment>', `#include <color_fragment>
    if (vLeaf > 0.5 && vLeaf < 1.5) {
      float tl = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      float th = fract(sin(dot(vTreeO.xz, vec2(12.9898, 78.233))) * 43758.5453);
      if (uSeason < 0.5) diffuseColor.rgb = mix(vec3(0.15, 0.12, 0.10), vec3(0.24, 0.32, 0.12), step(0.75, th) * 0.7) * (0.8 + tl * 3.0);
      else if (uSeason > 1.5 && uSeason < 2.5) {
        vec3 au = th < 0.55 ? vec3(0.80, 0.55, 0.06) : th < 0.8 ? vec3(0.85, 0.36, 0.05) : th < 0.92 ? vec3(0.50, 0.58, 0.12) : vec3(0.55, 0.12, 0.04);
        diffuseColor.rgb = au * (0.45 + tl * 3.5);
      } else if (uSeason > 2.5) diffuseColor.rgb = vec3(0.78, 0.82, 0.88) * (0.75 + tl * 2.0);
    } else if (vLeaf > 1.5 && uSeason > 2.5) {
      vec3 sUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.88, 0.92), smoothstep(0.3, 0.7, dot(normalize(vNormal), sUpV)) * 0.75);
    }`);
  sh.fragmentShader = fs;
}
const nearU = { value: new THREE.Vector4(0, -1e6, 0, NEAR_R) };
let _lo = null, _hi = null, _leaf = null, _geoLo = null, _geoHi = null, _geoLeaf = null;
function materials() {
  if (_lo) return;
  _hi = new THREE.MeshLambertMaterial({ vertexColors: true });
  _leaf = new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide });
  _lo = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const [m, kind] of [[_lo, 'lo'], [_hi, 'hi'], [_leaf, 'leaf']]) {
    m.userData.season = true;
    m.onBeforeCompile = (sh) => seasonShader(sh, kind);
    m.customProgramCacheKey = () => 'tree-' + kind;
  }
  _geoLo = BUILDERS.map((f) => f(false));
  _geoHi = []; _geoLeaf = [];
  for (const f of BUILDERS) {
    LEAVES = [];
    _geoHi.push(f(true));
    _geoLeaf.push(LEAVES.length ? merge(LEAVES) : null);
    LEAVES = null;
  }
}

// Gemensam placering så att LO och HI hamnar exakt lika
const _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const footY = (x, z) => Math.max(0, groundAt(x, z)) - 0.15;
function place(x, z, t, k, m, col, y = footY(x, z)) {
  const r = ((x * 73856093) ^ (z * 19349663)) >>> 0;
  const rnd = (r % 1000) / 1000;
  _q.setFromAxisAngle(_up, rnd * Math.PI * 2);
  m.compose(_p.set(x, y, z), _q, _s.set(k, k * (0.88 + rnd * 0.25), k));
  // Nyansvariation; en del björkar och lövträd lite gulare
  const v = 0.86 + (((r >> 10) % 100) / 100) * 0.28;
  const yellow = (t === 1 || t === 2 || t === 6) && ((r >> 17) % 100) > 82;
  col.setRGB(v * (yellow ? 1.06 : 1), v, v * (yellow ? 0.78 : 1));
}

export function buildTrees(flat) {
  materials();
  const n = flat.length / 4;
  const counts = new Array(NT).fill(0);
  for (let i = 0; i < n; i++) counts[flat[i * 4 + 2]]++;
  const meshes = _geoLo.map((g, t) => (counts[t] ? new THREE.InstancedMesh(g, _lo, counts[t]) : null));
  const used = new Array(NT).fill(0);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = flat[i * 4 + 2];
    place(flat[i * 4], flat[i * 4 + 1], t, flat[i * 4 + 3] / 100, m, col);
    meshes[t].setMatrixAt(used[t], m);
    meshes[t].setColorAt(used[t], col);
    used[t]++;
  }
  for (const me of meshes) if (me) me.computeBoundingSphere();
  return { meshes: meshes.filter(Boolean), count: n, tris: _geoLo.reduce((s, g, t) => s + (g.attributes.position.count / 3) * counts[t], 0) };
}

// Detaljerade träd nära kameran. update(pos) anropas varje bildruta men fyller bara om
// när kameran flyttat sig mer än REFILL meter.
export function buildNearTrees(flat) {
  materials();
  const CELL = 50, grid = new Map();
  for (let i = 0; i < flat.length; i += 4) {
    const k = Math.floor(flat[i] / CELL) + ',' + Math.floor(flat[i + 1] / CELL);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  const gy = new Float32Array(flat.length / 4);
  for (let i = 0; i < flat.length; i += 4) gy[i / 4] = footY(flat[i], flat[i + 1]);
  const cap = new Array(NT).fill(0), meshes = [], leaves = [];
  const group = new THREE.Group();
  const make = (geo, mat, c) => {
    const me = new THREE.InstancedMesh(geo, mat, c);
    me.frustumCulled = false; me.count = 0;
    me.setColorAt(0, new THREE.Color(1, 1, 1));
    group.add(me);
    return me;
  };
  const alloc = (t, c) => {
    for (const arr of [meshes, leaves]) if (arr[t]) { group.remove(arr[t]); arr[t].dispose(); }
    cap[t] = c;
    meshes[t] = make(_geoHi[t], _hi, c);
    leaves[t] = _geoLeaf[t] ? make(_geoLeaf[t], _leaf, c) : null;
  };
  for (let t = 0; t < NT; t++) alloc(t, 256);
  const last = new THREE.Vector3(1e9, 0, 0), m = new THREE.Matrix4(), col = new THREE.Color();
  const lists = Array.from({ length: NT }, () => []);
  let shown = 0;
  let R = 0; // radien följer grafiknivån (settings.js)
  function update(pos, radius = NEAR_R) {
    if (R === radius && last.distanceTo(pos) < REFILL) return;
    R = radius;
    last.copy(pos);
    nearU.value.set(pos.x, pos.y, pos.z, R);
    for (const l of lists) l.length = 0;
    // Lite mindre radie än i shadern, så att avrundning aldrig gör att ett träd saknas helt
    const R2 = (R + 0.5) ** 2;
    const c0x = Math.floor((pos.x - R) / CELL), c1x = Math.floor((pos.x + R) / CELL);
    const c0z = Math.floor((pos.z - R) / CELL), c1z = Math.floor((pos.z + R) / CELL);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      for (const i of grid.get(cx + ',' + cz) || []) {
        const dx = flat[i] - pos.x, dy = gy[i / 4] - pos.y, dz = flat[i + 1] - pos.z;
        if (dx * dx + dy * dy + dz * dz < R2) lists[flat[i + 2]].push(i);
      }
    }
    shown = 0;
    for (let t = 0; t < NT; t++) {
      const l = lists[t];
      if (l.length > cap[t]) alloc(t, Math.ceil(l.length * 1.5));
      const ms = [meshes[t], leaves[t]].filter(Boolean);
      for (let j = 0; j < l.length; j++) {
        const i = l[j];
        place(flat[i], flat[i + 1], t, flat[i + 3] / 100, m, col, gy[i / 4]);
        for (const me of ms) { me.setMatrixAt(j, m); me.setColorAt(j, col); }
      }
      for (const me of ms) {
        me.count = l.length;
        me.instanceMatrix.needsUpdate = true;
        if (me.instanceColor) me.instanceColor.needsUpdate = true;
      }
      shown += l.length;
    }
  }
  const tris = () => lists.reduce((s, l, t) => s + l.length * ((_geoHi[t].attributes.position.count + (_geoLeaf[t]?.attributes.position.count || 0)) / 3), 0);
  return { group, update, get shown() { return shown; }, get tris() { return tris(); } };
}
