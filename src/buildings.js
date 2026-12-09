import * as THREE from 'three';
import { groundAt } from './terrain.js';

// Byggnader med riktiga takformer. Varje tak beskrivs som "minimum av plan":
// sadeltak = 2 plan, valmat = 4, mansard = 8 osv. Fotavtrycket klipps i en bit
// per plan och trianguleras, så att takfall, åsar och gavlar blir exakta och
// väggarna når precis upp till taket (gavelspetsar utan fönster).

const signedArea = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

function obb(r) {
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    let ux = b[0] - a[0], uz = b[1] - a[1];
    const L = Math.hypot(ux, uz); if (L < 0.3) continue;
    ux /= L; uz /= L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of r) { const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) best = { A, u0, u1, v0, v1, ux, uz };
  }
  let { u0, u1, v0, v1, ux, uz } = best;
  if (v1 - v0 > u1 - u0) { [ux, uz] = [-uz, ux]; [u0, u1, v0, v1] = [v0, v1, -u1, -u0]; }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  return { cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, ux, uz, hl: (u1 - u0) / 2, hw: (v1 - v0) / 2 };
}

// Plan i lokala koordinater (u längs åsen, v tvärs): h = a*u + b*v + c → världsplan {A,B,C}
function roofPlanes(ring, shape, rh, across) {
  const o = obb(ring);
  let { ux, uz, hl, hw } = o;
  if (across) { [ux, uz] = [-uz, ux]; [hl, hw] = [hw, hl]; }
  const local = [];
  const k = rh / Math.max(hw, 0.5);
  const ends = Math.max(0, hl - hw);
  switch (shape) {
    case 'gabled':
      local.push([0, -k, rh], [0, k, rh]); break;
    case 'hipped':
      local.push([0, -k, rh], [0, k, rh], [-k, 0, rh + k * ends], [k, 0, rh + k * ends]); break;
    case 'pyramidal': {
      const k2 = rh / Math.max(hl, 0.5);
      local.push([0, -k, rh], [0, k, rh], [-k2, 0, rh], [k2, 0, rh]); break;
    }
    case 'skillion':
      local.push([0, rh / (2 * hw), rh / 2]); break;
    case 'gambrel': case 'mansard': {
      // Brant nedre takfall upp till 65 % av höjden, flackt övre
      const kl = (0.65 * rh) / (0.4 * hw), ku = (0.35 * rh) / (0.6 * hw);
      local.push([0, -kl, kl * hw], [0, kl, kl * hw], [0, -ku, rh], [0, ku, rh]);
      if (shape === 'mansard') local.push([-kl, 0, kl * hl], [kl, 0, kl * hl], [-ku, 0, rh + ku * ends], [ku, 0, rh + ku * ends]);
      break;
    }
    case 'dome': {
      const Rr = Math.max(hl, hw);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, cu = Math.cos(a), cv = Math.sin(a);
        local.push([-cu * 1.7 * rh / Rr, -cv * 1.7 * rh / Rr, 1.7 * rh], [-cu * 0.5 * rh / Rr, -cv * 0.5 * rh / Rr, rh]);
      }
      break;
    }
    default: return null;
  }
  // u = (x-cx)*ux + (z-cz)*uz ; v = -(x-cx)*uz + (z-cz)*ux
  return local.map(([a, b, c]) => {
    const A = a * ux - b * uz, B = a * uz + b * ux;
    return { A, B, C: c - A * o.cx - B * o.cz };
  });
}
const evalPlane = (p, x, z) => p.A * x + p.B * z + p.C;
const roofAt = (planes, x, z) => { let m = Infinity; for (const p of planes) m = Math.min(m, evalPlane(p, x, z)); return Math.max(0, m); };

// Sutherland–Hodgman mot halvplanet f(x,z) <= 0, f linjär
function clipHalf(poly, fa, fb, fc) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const dp = fa * p[0] + fb * p[1] + fc, dq = fa * q[0] + fb * q[1] + fc;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}

class Buf {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; this.win = []; }
  v(x, y, z, nx, ny, nz, c, u = 0, w = 0, win = 0) {
    // aWin = fönstertyp + 10 × fasadmaterial (ett attribut räcker för båda)
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.col.push(c.r, c.g, c.b); this.uv.push(u, w); this.win.push(win + 10 * curFm);
  }
  geometry(withWin) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (withWin) {
      g.setAttribute('aWallUv', new THREE.Float32BufferAttribute(this.uv, 2));
      g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.win, 1));
    }
    return g;
  }
}

// Ett gemensamt material för alla rutor (staden byggs i rutor för siktavståndet)
let _wallMat = null, _roofMat = null;
function wallMaterial() {
  if (_wallMat) return _wallMat;
  const m = (_wallMat = new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aWallUv;\nattribute float aWin;\nvarying vec2 vWallUv;\nvarying float vWin;\nvarying float vFm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWallUv = aWallUv; vFm = floor((aWin + 0.5) / 10.0); vWin = aWin - vFm * 10.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWallUv;\nvarying float vWin;\nvarying float vFm;')
      .replace('#include <map_fragment>', `
        {
          float fmat = vFm;
          vec2 c = fract(vWallUv);
          vec2 fw = fwidth(vWallUv);
          // Tona ut mönstret innan fönstren blir mindre än en pixel (annars moaré/flimmer)
          float fwm = max(fw.x, fw.y) * ((vWin > 3.5 && vWin < 4.5) ? 9.0 : 1.0);
          float blur = clamp((fwm - 0.06) / 0.22, 0.0, 1.0);
          vec3 base = diffuseColor.rgb;
          // Fasadmaterial i meter (ungefärlig skala: fönsterruta 3,4 m, våning 3,1 m)
          if (fmat > 0.5 && vWallUv.y >= 0.0) {
            float us = (vWin > 2.5 && vWin < 3.5) ? 4.6 : (vWin > 1.5 && vWin < 2.5) ? 1.8 : 3.4;
            vec2 m = vec2(vWallUv.x * us, vWallUv.y * 3.1);
            vec2 fm2 = fwidth(m);
            float px = max(fm2.x, fm2.y);
            float hsh = 0.0; vec3 pat = base;
            if (fmat < 1.5) {
              // Tegel: 25 × 7,5 cm, förband med halv förskjutning, ljusa fogar
              float y = m.y / 0.075, row = floor(y), x = m.x / 0.25 + mod(row, 2.0) * 0.5;
              hsh = fract(sin(dot(vec2(floor(x), row), vec2(12.9898, 78.233))) * 43758.5453);
              float mort = max(1.0 - smoothstep(0.0, 0.16, fract(y)), 1.0 - smoothstep(0.0, 0.05, fract(x)));
              pat = mix(base * (0.86 + 0.28 * hsh), vec3(0.42, 0.4, 0.37), mort * 0.8);
              pat = mix(pat, base * 0.97 + vec3(0.03), clamp((px - 0.02) / 0.05, 0.0, 1.0));
            } else if (fmat < 2.5) {
              // Puts: svag struktur, kvaderrustik i bottenvåningen
              hsh = fract(sin(dot(floor(m * 6.0), vec2(12.9898, 78.233))) * 43758.5453);
              pat = base * (0.97 + 0.05 * hsh);
              if (vWallUv.y < 1.0) pat *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.05, fract(m.y / 0.45))) * (1.0 - clamp((px - 0.02) / 0.06, 0.0, 1.0));
            } else if (fmat < 3.5) {
              // Huggen sten: block 90 × 45 cm
              float y = m.y / 0.45, row = floor(y), x = m.x / 0.9 + mod(row, 2.0) * 0.5;
              hsh = fract(sin(dot(vec2(floor(x), row), vec2(12.9898, 78.233))) * 43758.5453);
              float j = max(1.0 - smoothstep(0.0, 0.05, fract(y)), 1.0 - smoothstep(0.0, 0.025, fract(x)));
              pat = mix(base * (0.9 + 0.18 * hsh), base * 0.6, j * (1.0 - clamp((px - 0.04) / 0.1, 0.0, 1.0)));
            } else if (fmat < 5.5) {
              // Plåt/lameller: stående falsar var 50:e cm
              float s2 = fract(m.x / 0.5);
              pat = base * (0.9 + 0.14 * smoothstep(0.0, 0.1, s2) * (1.0 - smoothstep(0.85, 1.0, s2)));
              pat = mix(pat, base * 0.97, clamp((px - 0.03) / 0.08, 0.0, 1.0));
            } else if (fmat < 6.5) {
              // Betongelement: ett element per fönsterruta och våning, mörka fogar
              hsh = fract(sin(dot(floor(vWallUv), vec2(12.9898, 78.233))) * 43758.5453);
              float j = max(1.0 - smoothstep(0.0, 0.012, c.x), 1.0 - smoothstep(0.0, 0.01, c.y));
              pat = mix(base * (0.94 + 0.1 * hsh), base * 0.62, j * (1.0 - clamp((px - 0.05) / 0.15, 0.0, 1.0)));
            } else {
              // Liggande träpanel, 15 cm
              float s2 = fract(m.y / 0.15);
              pat = base * (0.86 + 0.16 * smoothstep(0.0, 0.25, s2));
              pat = mix(pat, base * 0.94, clamp((px - 0.02) / 0.05, 0.0, 1.0));
            }
            base = pat;
          }
          vec3 col = base, avg = base;
          vec3 glass = vec3(0.07, 0.09, 0.12) + vec3(0.06, 0.08, 0.1) * c.y;
          if (vWallUv.y < 0.0) {
            // Sockel under golvnivån (hus i sluttning)
            col = mix(vec3(0.2, 0.195, 0.185), base * 0.5, 0.25); avg = col;
          } else if (vWin > 4.5 && vWallUv.y < 1.0) {
            // Skyltfönster i bottenvåningen med skyltband ovanför
            float w = smoothstep(0.05, 0.08, c.x) * (1.0 - smoothstep(0.92, 0.95, c.x)) * smoothstep(0.08, 0.11, c.y) * (1.0 - smoothstep(0.74, 0.77, c.y));
            float sign = smoothstep(0.80, 0.82, c.y) * (1.0 - smoothstep(0.94, 0.96, c.y));
            vec3 shop = vec3(0.16, 0.15, 0.13) + vec3(0.12, 0.1, 0.06) * (1.0 - c.y);
            col = mix(mix(base * 0.85, vec3(0.08, 0.09, 0.1), sign), shop, w);
            avg = mix(base, shop, 0.5);
          } else if (vWin > 5.5 && vWin < 6.5) {
            // Ornamenterad fasad: höga spröjsade fönster med ljus stenomfattning,
            // fönsterbänk, överstycke och våningsband
            vec3 trim = vec3(0.78, 0.74, 0.66);
            float gf = step(vWallUv.y, 1.0);
            float x0 = 0.32, x1 = 0.68, y0 = 0.24 + 0.04 * gf, y1 = 0.80;
            float w = smoothstep(x0, x0 + 0.02, c.x) * (1.0 - smoothstep(x1 - 0.02, x1, c.x)) * smoothstep(y0, y0 + 0.02, c.y) * (1.0 - smoothstep(y1 - 0.02, y1, c.y));
            float fr = smoothstep(x0 - 0.05, x0 - 0.03, c.x) * (1.0 - smoothstep(x1 + 0.03, x1 + 0.05, c.x)) * smoothstep(y0 - 0.04, y0 - 0.02, c.y) * (1.0 - smoothstep(y1 + 0.03, y1 + 0.05, c.y));
            float lintel = smoothstep(x0 - 0.08, x0 - 0.06, c.x) * (1.0 - smoothstep(x1 + 0.06, x1 + 0.08, c.x)) * smoothstep(y1 + 0.05, y1 + 0.06, c.y) * (1.0 - smoothstep(y1 + 0.11, y1 + 0.12, c.y));
            float sill = smoothstep(x0 - 0.07, x0 - 0.05, c.x) * (1.0 - smoothstep(x1 + 0.05, x1 + 0.07, c.x)) * smoothstep(y0 - 0.08, y0 - 0.07, c.y) * (1.0 - smoothstep(y0 - 0.04, y0 - 0.03, c.y));
            float band = 1.0 - smoothstep(0.025, 0.04, c.y);
            float bars = max(1.0 - smoothstep(0.006, 0.014, abs(c.x - 0.5)), 1.0 - smoothstep(0.006, 0.014, abs(c.y - (y0 + (y1 - y0) * 0.68))));
            vec3 g3 = mix(glass, vec3(0.82, 0.8, 0.76), bars);
            col = mix(base, trim * (0.95 + 0.05 * c.y), max(max(fr, lintel * 1.0), max(sill, band * (1.0 - gf * 0.0))));
            col = mix(col, g3, w);
            col *= 1.0 - 0.18 * lintel * (1.0 - smoothstep(y1 + 0.11, y1 + 0.13, c.y)) * step(y1 + 0.115, c.y);
            avg = mix(base, trim, 0.25) * 0.85 + glass * 0.15;
          } else if (vWin > 0.5 && vWin < 1.5 || vWin > 4.5) {
            // Vanliga fönster i rader per våning
            float w = smoothstep(0.24, 0.27, c.x) * (1.0 - smoothstep(0.73, 0.76, c.x)) * smoothstep(0.26, 0.29, c.y) * (1.0 - smoothstep(0.76, 0.79, c.y));
            float sill = smoothstep(0.22, 0.24, c.y) * (1.0 - smoothstep(0.26, 0.27, c.y)) * step(0.24, c.x) * step(c.x, 0.76);
            col = mix(base, glass, w) + sill * 0.08;
            avg = mix(base, glass, 0.24);
          } else if (vWin > 1.5 && vWin < 2.5) {
            // Glasfasad: stora rutor med smala profiler
            float f = max(1.0 - smoothstep(0.03, 0.06, c.x), 1.0 - smoothstep(0.04, 0.08, c.y));
            vec3 g2 = mix(base * 0.45, vec3(0.32, 0.42, 0.5), 0.45 + 0.2 * c.y);
            col = mix(g2, base * 1.05, f);
            avg = mix(g2, base, 0.12);
          } else if (vWin > 2.5 && vWin < 3.5) {
            // Villa/trähus: liten spröjsad ruta med vit karm
            float frame = smoothstep(0.30, 0.32, c.x) * (1.0 - smoothstep(0.68, 0.70, c.x)) * smoothstep(0.30, 0.32, c.y) * (1.0 - smoothstep(0.80, 0.82, c.y));
            float w = smoothstep(0.34, 0.36, c.x) * (1.0 - smoothstep(0.64, 0.66, c.x)) * smoothstep(0.34, 0.36, c.y) * (1.0 - smoothstep(0.76, 0.78, c.y));
            float bar = 1.0 - smoothstep(0.0, 0.015, abs(c.x - 0.5)) * 0.0;
            bar = step(0.012, abs(c.x - 0.5));
            col = mix(mix(base, vec3(0.85), frame), glass, w * bar);
            avg = mix(base, vec3(0.5), 0.15);
          } else if (vWin > 3.5 && vWin < 4.5) {
            // Lärkpanel: tätt stående lister i olika nyans
            float s = fract(vWallUv.x * 9.0);
            float k = 0.82 + 0.18 * smoothstep(0.1, 0.3, s) * (1.0 - smoothstep(0.7, 0.9, s));
            col = base * k; avg = base * 0.92;
          }
          diffuseColor.rgb = mix(col, avg, blur);
        }`);
  };
  return m;
}

const tmpC = new THREE.Color();
const ROOF_LIFT = new THREE.Color(0.32, 0.33, 0.35);
const lin = (hex) => tmpC.set(hex).convertSRGBToLinear().clone();

// Våningsmönstret räknas från husets markplan (husen står på terrängen)
let floorBase = 0, curFm = 0;
function addWall(buf, a, b, y0, ya, yb, c, u0, len, uScale, fh, win, nx, nz) {
  // Fyrhörning från y0 upp till ya (vid a) och yb (vid b)
  const u1 = u0 + len / uScale, v0 = (y0 - floorBase) / fh, va = (ya - floorBase) / fh, vb = (yb - floorBase) / fh;
  buf.v(a[0], y0, a[1], nx, 0, nz, c, u0, v0, win); buf.v(b[0], y0, b[1], nx, 0, nz, c, u1, v0, win); buf.v(b[0], yb, b[1], nx, 0, nz, c, u1, vb, win);
  buf.v(a[0], y0, a[1], nx, 0, nz, c, u0, v0, win); buf.v(b[0], yb, b[1], nx, 0, nz, c, u1, vb, win); buf.v(a[0], ya, a[1], nx, 0, nz, c, u0, va, win);
}

function emitWalls(buf, ring, outward, base, eave, planes, c, win, fh) {
  // outward: ringen orienteras så att normalen pekar ut från byggnaden
  let r = ring;
  if ((signedArea(r) > 0) === outward) r = r.slice().reverse();
  const uScale = win === 3 ? 4.6 : win === 2 ? 1.8 : 3.4;
  let u = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = -dz / len, nz = dx / len;
    // Dela väggen där takets "vinnande" plan byter (gavelspetsar)
    const ts = [0, 1];
    if (planes && planes.length > 1) {
      for (let p = 0; p < planes.length; p++) for (let q = p + 1; q < planes.length; q++) {
        const fa = evalPlane(planes[p], a[0], a[1]) - evalPlane(planes[q], a[0], a[1]);
        const fb = evalPlane(planes[p], b[0], b[1]) - evalPlane(planes[q], b[0], b[1]);
        if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) ts.push(fa / (fa - fb));
      }
      ts.sort((x, y) => x - y);
    }
    for (let k = 0; k < ts.length - 1; k++) {
      const t0 = ts[k], t1 = ts[k + 1];
      if (t1 - t0 < 1e-4) continue;
      const p0 = [a[0] + dx * t0, a[1] + dz * t0], p1 = [a[0] + dx * t1, a[1] + dz * t1];
      const sl = len * (t1 - t0);
      addWall(buf, p0, p1, base, eave, eave, c, u / uScale, sl, uScale, fh, win, nx, nz);
      if (planes) {
        const h0 = roofAt(planes, p0[0], p0[1]), h1 = roofAt(planes, p1[0], p1[1]);
        if (h0 > 0.02 || h1 > 0.02) addWall(buf, p0, p1, eave, eave + h0, eave + h1, c, u / uScale, sl, uScale, fh, 0, nx, nz);
      }
      u += sl;
    }
  }
}

function emitRoof(buf, ring, holes, eave, planes, c) {
  const tri = (poly, hls, hOf, nrm) => {
    if (poly.length < 3 || Math.abs(signedArea(poly)) < 0.05) return;
    let idx;
    try {
      idx = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), hls.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
    } catch { return; }
    const all = poly.concat(...hls);
    for (const t of idx) {
      let [p, q, s] = t.map((i) => all[i]);
      const cy = (q[1] - p[1]) * (s[0] - p[0]) - (q[0] - p[0]) * (s[1] - p[1]);
      if (cy < 0) [q, s] = [s, q];
      for (const v of [p, q, s]) buf.v(v[0], hOf(v), v[1], nrm[0], nrm[1], nrm[2], c);
    }
  };
  if (!planes) { tri(ring, holes, () => eave, [0, 1, 0]); return; }
  for (let i = 0; i < planes.length; i++) {
    let poly = ring;
    for (let j = 0; j < planes.length && poly.length >= 3; j++) {
      if (j === i) continue;
      const pi = planes[i], pj = planes[j];
      poly = clipHalf(poly, pi.A - pj.A, pi.B - pj.B, pi.C - pj.C);
    }
    const P = planes[i];
    const n = new THREE.Vector3(-P.A, 1, -P.B).normalize();
    tri(poly, [], (v) => eave + Math.max(0, evalPlane(P, v[0], v[1])), [n.x, n.y, n.z]);
  }
}

// Låda (utan botten) i väggbufferten, roterad kring y
function addBox(buf, cx, cz, w, d, y0, y1, ux, uz, c) {
  const hw = w / 2, hd = d / 2, vx = -uz, vz = ux;
  const P = (a, b) => [cx + ux * a + vx * b, cz + uz * a + vz * b];
  const q = [P(-hw, -hd), P(hw, -hd), P(hw, hd), P(-hw, hd)];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1;
    // Ringen q är motsols i (x,z) → utåtnormal = (ez, -ex)
    const nx = ez / L, nz = -ex / L;
    buf.v(a[0], y0, a[1], nx, 0, nz, c); buf.v(b[0], y1, b[1], nx, 0, nz, c); buf.v(b[0], y0, b[1], nx, 0, nz, c);
    buf.v(a[0], y0, a[1], nx, 0, nz, c); buf.v(a[0], y1, a[1], nx, 0, nz, c); buf.v(b[0], y1, b[1], nx, 0, nz, c);
  }
  buf.v(q[0][0], y1, q[0][1], 0, 1, 0, c); buf.v(q[2][0], y1, q[2][1], 0, 1, 0, c); buf.v(q[1][0], y1, q[1][1], 0, 1, 0, c);
  buf.v(q[0][0], y1, q[0][1], 0, 1, 0, c); buf.v(q[3][0], y1, q[3][1], 0, 1, 0, c); buf.v(q[2][0], y1, q[2][1], 0, 1, 0, c);
}

// Takbrädd runt platta tak: yttervägg uppåt, insida och krön
function addParapet(buf, ring, eave, h, c, inner) {
  let r = ring;
  if (signedArea(r) > 0) r = r.slice().reverse();
  const t = 0.3, top = eave + h;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 0.3) continue;
    const nx = -dz / len, nz = dx / len; // utåt
    addWall(buf, a, b, eave, top, top, c, 0, len, 1, 100, 0, nx, nz);
    const ai = [a[0] - nx * t, a[1] - nz * t], bi = [b[0] - nx * t, b[1] - nz * t];
    addWall(buf, bi, ai, eave, top, top, inner, 0, len, 1, 100, 0, -nx, -nz);
    buf.v(a[0], top, a[1], 0, 1, 0, c); buf.v(b[0], top, b[1], 0, 1, 0, c); buf.v(bi[0], top, bi[1], 0, 1, 0, c);
    buf.v(a[0], top, a[1], 0, 1, 0, c); buf.v(bi[0], top, bi[1], 0, 1, 0, c); buf.v(ai[0], top, ai[1], 0, 1, 0, c);
  }
}

function inRing(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

// Utskjutande band runt fasaden (takfotslist, sockel, våningsband)
function addBand(buf, ring, y0, y1, out, c, under = true) {
  let r = ring;
  if (signedArea(r) > 0) r = r.slice().reverse();
  const n = r.length, N = [];
  for (let i = 0; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    N.push([-(b[1] - a[1]) / L, (b[0] - a[0]) / L]);
  }
  const O = r.map((p, i) => {
    const n1 = N[(i + n - 1) % n], n2 = N[i];
    let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const k = out / Math.max(0.35, mx * n2[0] + mz * n2[1]);
    return [p[0] + mx * k, p[1] + mz * k];
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = r[i], b = r[j], ao = O[i], bo = O[j];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.2) continue;
    addWall(buf, ao, bo, y0, y1, y1, c, 0, 1, 1, 100, 0, N[i][0], N[i][1]);
    buf.v(a[0], y1, a[1], 0, 1, 0, c); buf.v(bo[0], y1, bo[1], 0, 1, 0, c); buf.v(b[0], y1, b[1], 0, 1, 0, c);
    buf.v(a[0], y1, a[1], 0, 1, 0, c); buf.v(ao[0], y1, ao[1], 0, 1, 0, c); buf.v(bo[0], y1, bo[1], 0, 1, 0, c);
    if (under) {
      buf.v(a[0], y0, a[1], 0, -1, 0, c); buf.v(b[0], y0, b[1], 0, -1, 0, c); buf.v(bo[0], y0, bo[1], 0, -1, 0, c);
      buf.v(a[0], y0, a[1], 0, -1, 0, c); buf.v(bo[0], y0, bo[1], 0, -1, 0, c); buf.v(ao[0], y0, ao[1], 0, -1, 0, c);
    }
  }
}

// Hörnkedjor (kvaderstenar i växelvis längd) i varje utåtgående hörn
function addQuoins(buf, ring, y0, y1, c) {
  let r = ring;
  if (signedArea(r) > 0) r = r.slice().reverse();
  const n = r.length;
  if (n > 40) return;
  const H = 0.62, gap = 0.08;
  for (let i = 0; i < n; i++) {
    const p = r[i], a = r[(i + n - 1) % n], b = r[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]), l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
    if (l1 < 4 || l2 < 4) continue;
    const e1 = [(p[0] - a[0]) / l1, (p[1] - a[1]) / l1], e2 = [(b[0] - p[0]) / l2, (b[1] - p[1]) / l2];
    const cross = e1[0] * e2[1] - e1[1] * e2[0], dot = e1[0] * e2[0] + e1[1] * e2[1];
    if (dot > 0.7 || cross > 0) continue; // bara tydliga, utåtgående hörn
    let k = 0;
    for (let y = y0; y + H <= y1; y += H, k++) {
      const L2 = k % 2 ? 0.55 : 0.95, L1 = k % 2 ? 0.95 : 0.55;
      const n2 = [-e2[1], e2[0]], n1 = [-e1[1], e1[0]];
      addBox(buf, p[0] + e2[0] * L2 / 2 + n2[0] * 0.02, p[1] + e2[1] * L2 / 2 + n2[1] * 0.02, L2, 0.16, y, y + H - gap, e2[0], e2[1], c);
      addBox(buf, p[0] - e1[0] * L1 / 2 + n1[0] * 0.02, p[1] - e1[1] * L1 / 2 + n1[1] * 0.02, L1, 0.16, y, y + H - gap, e1[0], e1[1], c);
    }
  }
}
// Fasad närmast en riktning (vinkel atan2(x, z))
function facadeToward(ring, ang) {
  let r = ring;
  if (signedArea(r) > 0) r = r.slice().reverse();
  const wx = Math.sin(ang), wz = Math.cos(ang);
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 6) continue;
    const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    const score = (nx * wx + nz * wz) * Math.min(len, 25);
    if (!best || score > best.score) best = { a, b, nx, nz, len, score };
  }
  return best;
}
// Entréportal: trappa, pardörr, pilastrar, överstycke med fronton och två lyktor
const DOOR = lin('#3b2a1e'), DOOR2 = lin('#5a3f2a'), STEP = lin('#8d8a83'), LANT = lin('#1f2224'), GLOW = lin('#ffe9b0').multiplyScalar(1.6);
function addPortal(buf, f, base, g, trim) {
  const ux = (f.b[0] - f.a[0]) / f.len, uz = (f.b[1] - f.a[1]) / f.len, nx = f.nx, nz = f.nz;
  const mx = (f.a[0] + f.b[0]) / 2, mz = (f.a[1] + f.b[1]) / 2;
  const at = (u, v) => [mx + ux * u + nx * v, mz + uz * u + nz * v];
  // trappsteg ned till marken framför (bredare längst ned)
  const ground = Math.min(g, base + 0.4), steps = Math.max(1, Math.min(4, Math.round((g - ground) / 0.17)));
  for (let k = 0; k < steps; k++) {
    const y1 = g - k * (g - ground) / steps, d = 0.5 + k * 0.4, [x, z] = at(0, d / 2);
    addBox(buf, x, z, 3.6 + k * 0.5, d, base, y1, ux, uz, STEP);
  }
  const H = 3.0, W = 1.9;
  let [x, z] = at(0, 0.06); addBox(buf, x, z, W, 0.12, g, g + H, ux, uz, DOOR);
  for (const s of [-0.48, 0.48]) { [x, z] = at(s, 0.1); addBox(buf, x, z, 0.8, 0.06, g + 0.2, g + H - 0.3, ux, uz, DOOR2); }
  for (const s of [-1, 1]) { [x, z] = at(s * (W / 2 + 0.28), 0.14); addBox(buf, x, z, 0.42, 0.28, g, g + H + 0.35, ux, uz, trim); }
  [x, z] = at(0, 0.18); addBox(buf, x, z, W + 1.4, 0.36, g + H + 0.35, g + H + 0.75, ux, uz, trim);
  // fronton: trappstegad triangel
  for (let k = 0; k < 4; k++) { [x, z] = at(0, 0.16); addBox(buf, x, z, (W + 1.2) * (1 - k / 4.2), 0.3, g + H + 0.75 + k * 0.16, g + H + 0.91 + k * 0.16, ux, uz, trim); }
  for (const s of [-1, 1]) {
    [x, z] = at(s * (W / 2 + 1.0), 0.18); addBox(buf, x, z, 0.08, 0.3, g + 2.2, g + 2.3, ux, uz, LANT);
    [x, z] = at(s * (W / 2 + 1.0), 0.3); addBox(buf, x, z, 0.26, 0.26, g + 1.9, g + 2.35, ux, uz, GLOW);
    addBox(buf, x, z, 0.32, 0.32, g + 2.35, g + 2.45, ux, uz, LANT);
  }
}

// Fasaden som bäst vetter åt ett väderstreck: { a, b, nx, nz, len }
const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
function facade(ring, d) {
  let r = ring;
  if (signedArea(r) > 0) r = r.slice().reverse();
  const want = DIRS[d] || DIRS.south;
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 2) continue;
    const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    const score = (nx * want[0] + nz * want[1]) * Math.min(len, 30);
    if (!best || score > best.score) best = { a, b, nx, nz, len, score };
  }
  return best;
}

function textTexture(text, bg, fg, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${Math.round(h * 0.62)}px system-ui, Arial, sans-serif`;
  g.fillText(text, w / 2, h / 2 + h * 0.04);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
let flagTex = null;
function swedishFlag() {
  if (flagTex) return flagTex;
  const cv = document.createElement('canvas');
  cv.width = 160; cv.height = 100;
  const g = cv.getContext('2d');
  g.fillStyle = '#006aa7'; g.fillRect(0, 0, 160, 100);
  g.fillStyle = '#fecc00'; g.fillRect(50, 0, 20, 100); g.fillRect(0, 40, 160, 20);
  flagTex = new THREE.CanvasTexture(cv);
  flagTex.colorSpace = THREE.SRGBColorSpace;
  return flagTex;
}

// Skyltar och flaggstänger (få, egna meshar)
function buildExtras(extras) {
  const meshes = [];
  for (const e of extras) {
    if (e.kind === 'sign') {
      const { a, b, nx, nz, len } = e.f;
      const h = e.h, w = Math.min(len * 0.7, h * 0.62 * e.t.length * 0.72 + h);
      const tex = textTexture(e.t, e.bg || '#1d3d5c', e.fg || '#ffffff', Math.round(256 * w / h), 256);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
      m.position.set((a[0] + b[0]) / 2 + nx * 0.12, e.y, (a[1] + b[1]) / 2 + nz * 0.12);
      m.rotation.y = Math.atan2(nx, nz);
      meshes.push(m);
    } else if (e.kind === 'helipad') {
      // Helikopterplatta: grön ruta med vit ring och H
      const cv = document.createElement('canvas'); cv.width = cv.height = 256;
      const g = cv.getContext('2d');
      g.fillStyle = '#3d6b4a'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#f2f2ee'; g.lineWidth = 12; g.beginPath(); g.arc(128, 128, 100, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#f2f2ee'; g.font = '700 150px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', 128, 136);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(e.size, e.size).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex }));
      m.position.set(e.x, e.y, e.z); m.rotation.y = Math.atan2(e.ux, e.uz);
      meshes.push(m);
    } else if (e.kind === 'flags') {
      const { a, b, nx, nz } = e.f;
      const ux = (b[0] - a[0]) / e.f.len, uz = (b[1] - a[1]) / e.f.len;
      const cx = (a[0] + b[0]) / 2 + nx * 9, cz = (a[1] + b[1]) / 2 + nz * 9;
      const poleMat = new THREE.MeshLambertMaterial({ color: '#f2f2f2' });
      const flagMat = new THREE.MeshLambertMaterial({ map: swedishFlag(), side: THREE.DoubleSide });
      for (let k = 0; k < e.n; k++) {
        const off = (k - (e.n - 1) / 2) * 5, x = cx + ux * off, z = cz + uz * off;
        const g0 = Math.max(0, groundAt(x, z));
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 12, 6), poleMat);
        pole.position.set(x, g0 + 6, z);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), flagMat);
        flag.position.set(x + ux * 1.25, g0 + 11.1, z + uz * 1.25);
        flag.rotation.y = Math.atan2(ux, uz) - Math.PI / 2;
        meshes.push(pole, flag);
      }
    }
  }
  return meshes;
}

const UNIT = lin('#8e9196'), UNIT2 = lin('#a7aaae'), BRICK = lin('#8e4231'), SOOT = lin('#4a4b4d');

export function buildBuildings(list) {
  const walls = new Buf(), roofs = new Buf();
  const colliders = [], extras = [];
  list.forEach((b, idx) => {
    const i = b.__i ?? idx; // stabilt frö oavsett vilken ruta huset hamnar i
    // Golvet ligger en sockel ovanför markens medelhöjd (b.g): ~0,65 m på bostäder och
    // kontor, lägre på butiker (gatuplan), glashus och bodar. Sockeln går ned till
    // lägsta marken i sluttningar.
    const wt0 = b.wt ?? 1;
    const P = wt0 === 0 ? 0.2 : wt0 === 5 ? 0.15 : wt0 === 2 ? 0.3 : 0.65;
    // I sluttningar läggs golvet över markens högsta punkt i fotavtrycket (b.gx)
    const g = (b.g || 0) + Math.max(P, (b.gx || 0) + 0.2);
    floorBase = g;
    const ring = b.r;
    if (ring.length < 3) return;
    const holes = b.ho || [];
    const base = b.b ? b.b + g : Math.min(b.g || 0, b.gm ?? b.g ?? 0) - 0.4, eave = Math.max(g + (b.b || 0) + 1, b.e + g), top = b.t + g;
    // Hög sockel (hus i slänt): fönsterraderna börjar nedifrån, som suterrängvåningar
    if (!b.b && g - base > 1.6) floorBase = base + 0.4;
    const rh = top - eave;
    const planes = b.s && rh > 0.3 ? roofPlanes(ring, b.s, rh, b.o) : null;
    // Liten nyansvariation så att lika hus inte ser kopierade ut
    const shade = 0.92 + ((i * 2654435761) % 1000) / 1000 * 0.14;
    const wc = lin(b.wc).multiplyScalar(shade);
    // Taken ljusas upp lite: mörka tak blir annars svarta i skuggsidan
    const rc = lin(b.rc).lerp(ROOF_LIFT, 0.18).multiplyScalar(1.15 + ((i * 40503) % 100) / 1000);
    const win = b.or && (b.wt ?? 1) === 1 ? 6 : b.wt ?? 1;
    // Fasadmaterial: data (OSM/landmärke), annars tegel för röda/bruna hus, träpanel på villor, puts i centrum
    { const w = lin(b.wc), red = w.r > w.g * 1.6 && w.r > w.b * 1.8;
      curFm = b.fm ?? (win === 3 ? (red ? 7 : 7) : win === 0 ? 0 : red && (win === 1 || win === 5) ? 1 : b.c ? 2 : eave - base > 13 ? 6 : 2); }
    const fh = b.fh || (win === 3 ? 2.8 : 3.1);
    emitWalls(walls, ring, true, base, eave, planes, wc, win, fh);
    for (const h of holes) emitWalls(walls, h, false, base, eave, null, wc, win, fh);
    emitRoof(roofs, ring, holes, eave, planes, rc);

    // Kulturhus/landmärken: takfotslist, sockel och våningsband
    if (b.dt) {
      const trim = lin(b.tc || '#efeae0');
      const plinth = wc.clone().multiplyScalar(0.55).lerp(lin('#6f6c66'), 0.5);
      addBand(walls, ring, eave - (planes ? 0.45 : 0.6), eave + (planes ? 0.02 : 0.25), planes ? 0.35 : 0.25, trim);
      addBand(walls, ring, base, g + 0.15, 0.07, plinth, false);
      if (win !== 2 && eave - base > 7) addBand(walls, ring, base + fh - 0.12, base + fh + 0.1, 0.08, trim);
    }
    // Officiella/historiska hus: hörnkedjor och entréportal mot gatan
    if (b.or) {
      const fm0 = curFm; curFm = 0;
      const trim = lin(b.tc || '#efeae0');
      addQuoins(walls, ring, g + 0.1, eave - 0.6, trim);
      const f = b.fd != null ? facadeToward(ring, b.fd) : null;
      if (f && eave - g > 5) addPortal(walls, f, base, g, trim);
      curFm = fm0;
    }
    if (b.sg) {
      const fc = facade(ring, b.sg.d);
      const h = Math.min(1.6, Math.max(0.8, (eave - base) * 0.1));
      if (fc) extras.push({ kind: 'sign', f: fc, t: b.sg.t, bg: b.sg.bg, fg: b.sg.fg, h, y: eave - h * 0.5 - (b.dt ? 0.9 : 0.4) });
    }
    if (b.fl) { const fc = facade(ring, b.fl.d); if (fc) extras.push({ kind: 'flags', f: fc, n: b.fl.n || 3 }); }
    if (b.hp) { const o = obb(ring); extras.push({ kind: 'helipad', x: o.cx, z: o.cz, y: eave + 0.08, size: Math.min(18, o.hw * 1.6, o.hl * 1.6), ux: o.ux, uz: o.uz }); }

    // Detaljer: takbrädd + aggregat på platta tak, skorstenar på branta
    const A = Math.abs(signedArea(ring));
    const rnd = (k) => (((i + 1) * 2654435761 + k * 40503) >>> 0) % 1000 / 1000;
    if (!planes && !b.dt && (b.c || eave - base > 7) && A > 60 && ring.length <= 60) {
      addParapet(walls, ring, eave, b.c ? 0.8 : 0.5, wc, rc);
      if (A > 250 && (b.c || rnd(1) < 0.4)) {
        const o = obb(ring);
        const n = 1 + Math.floor(rnd(2) * 3);
        for (let k = 0; k < n; k++) {
          const du = (rnd(10 + k) - 0.5) * o.hl * 1.1, dv = (rnd(20 + k) - 0.5) * o.hw * 0.9;
          const x = o.cx + o.ux * du - o.uz * dv, z = o.cz + o.uz * du + o.ux * dv;
          const w = 1.6 + rnd(30 + k) * 3, d = 1.4 + rnd(40 + k) * 2.4, h = 1 + rnd(50 + k) * 1.8;
          if (inRing(x, z, ring) && w < o.hw * 1.4) addBox(walls, x, z, w, d, eave, eave + h, o.ux, o.uz, k % 2 ? UNIT : UNIT2);
        }
      }
    } else if (planes && (b.s === 'gabled' || b.s === 'hipped') && (win === 3 || b.c) && A > 50 && rnd(3) < 0.75) {
      const o = obb(ring);
      const du = (rnd(4) - 0.5) * o.hl * 0.9, x = o.cx + o.ux * du, z = o.cz + o.uz * du;
      if (inRing(x, z, ring)) {
        const hRoof = eave + roofAt(planes, x, z);
        addBox(walls, x + o.uz * 0.5, z - o.ux * 0.5, 0.65, 0.65, hRoof - 1.2, hRoof + 0.9, o.ux, o.uz, rnd(5) < 0.6 ? BRICK : SOOT);
      }
    }

    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    colliders.push({ ring, base, eave, top, planes, minX: x0, maxX: x1, minZ: z0, maxZ: z1, name: b.n });
  });
  const wallMesh = new THREE.Mesh(walls.geometry(true), wallMaterial());
  const roofMesh = new THREE.Mesh(roofs.geometry(false), (_roofMat ||= new THREE.MeshLambertMaterial({ vertexColors: true })));
  floorBase = 0; curFm = 0;
  return { meshes: [wallMesh, roofMesh, ...buildExtras(extras)], colliders, tris: (walls.pos.length + roofs.pos.length) / 9 };
}

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

// Rutnät för kollision. hit() returnerar { top } = takets höjd just där, eller null.
export class BuildingGrid {
  constructor(colliders, cell = 40) {
    this.cell = cell;
    this.map = new Map();
    for (const c of colliders)
      for (let gx = Math.floor(c.minX / cell); gx <= Math.floor(c.maxX / cell); gx++)
        for (let gz = Math.floor(c.minZ / cell); gz <= Math.floor(c.maxZ / cell); gz++) {
          const k = gx * 100003 + gz;
          if (!this.map.has(k)) this.map.set(k, []);
          this.map.get(k).push(c);
        }
  }
  hit(x, y, z, r = 0.4) {
    const list = this.map.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    if (!list) return null;
    for (const c of list) {
      if (x < c.minX - r || x > c.maxX + r || z < c.minZ - r || z > c.maxZ + r) continue;
      if (y < c.base - r || y > c.top + r) continue;
      if (!pointInRing(x, z, c.ring)) continue;
      const top = c.planes ? c.eave + roofAt(c.planes, x, z) : c.eave;
      if (y <= top + r) return { top, base: c.base, name: c.name };
    }
    return null;
  }
}
