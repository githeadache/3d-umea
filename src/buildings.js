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
      .replace('#include <common>', '#include <common>\nvarying vec2 vWallUv;\nvarying float vWin;\nvarying float vFm;\nfloat hsh0(vec2 p) { return step(0.5, fract(dot(floor(p / 40.0), vec2(0.37, 0.71)))); }')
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
          // Glas: mörkt rum, ibland gardin, och himlen/omgivningen speglad efter blickvinkeln
          vec2 wid = floor(vWallUv); float wr = fract(sin(dot(wid, vec2(41.3, 289.1))) * 43758.5453);
          vec3 glass = vec3(0.07, 0.08, 0.09) + (wr > 0.6 ? vec3(0.22, 0.21, 0.19) * (wr - 0.6) * step(abs(c.x - 0.5), 0.5) * smoothstep(0.2, 0.9, c.y + wr - 0.5) : vec3(0.0));
          {
            vec3 V = normalize(vViewPosition), Nn = normalize(vNormal), R = reflect(-V, Nn);
            float fr = pow(1.0 - abs(dot(V, Nn)), 3.0), up = dot(R, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
            glass = mix(glass, mix(vec3(0.10, 0.11, 0.10), vec3(0.42, 0.55, 0.70), smoothstep(-0.05, 0.2, up)), 0.38 + 0.5 * fr);
          }
          glass = mix(glass, base, 0.2);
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
            float kf = smoothstep(0.225, 0.235, c.x) * (1.0 - smoothstep(0.765, 0.775, c.x)) * smoothstep(0.235, 0.245, c.y) * (1.0 - smoothstep(0.805, 0.815, c.y));
            float post = 1.0 - smoothstep(0.010, 0.018, abs(c.x - 0.5));
            float lum = dot(base, vec3(0.333));
            vec3 karm = lum > 0.35 ? vec3(0.20, 0.19, 0.18) + 0.25 * hsh0(wid) * vec3(1.0) : vec3(0.62, 0.61, 0.58);
            col = mix(mix(base, karm, kf), mix(glass, karm, post), w) + sill * 0.08;
            col *= 1.0 - 0.35 * kf * smoothstep(0.765, 0.80, c.y); // skugga under överkanten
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

// Takmaterial nära: pannrader, plåtfalsar eller pappvåder. Tonas ut på avstånd.
function roofMaterial() {
  if (_roofMat) return _roofMat;
  const m = (_roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aWallUv;\nattribute float aWin;\nvarying vec2 vR;\nvarying float vK;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = aWallUv; vK = aWin;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vR; varying float vK;
float rH(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float rN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rH(i), rH(i + vec2(1, 0)), f.x), mix(rH(i + vec2(0, 1)), rH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `
        if (vK > 0.5) {
          vec2 w = fwidth(vR); float px = max(w.x, w.y), s = 1.0;
          float wear = rN(vR * 0.35) * 0.6 + rN(vR * 1.3) * 0.4; // smuts och mossa
          if (vK < 1.5) {
            float row = vR.y / 0.35, colu = vR.x / 0.3;
            float k = 1.0 - smoothstep(0.06, 0.2, px);
            float t = 0.80 + 0.26 * sin(6.2832 * colu) * 0.5 + 0.13 - 0.34 * smoothstep(0.82, 1.0, 1.0 - fract(row));
            s = mix(1.0, t + (rH(vec2(floor(row), floor(colu))) - 0.5) * 0.14, k);
          } else if (vK < 2.5) {
            float k = 1.0 - smoothstep(0.08, 0.3, px), f = abs(fract(vR.x / 0.6) - 0.5);
            s = mix(1.0, 1.03 - 0.38 * smoothstep(0.45, 0.48, f) + 0.2 * smoothstep(0.40, 0.44, f) * (1.0 - smoothstep(0.44, 0.46, f)), k);
          } else {
            float k = 1.0 - smoothstep(0.05, 0.25, px);
            s = mix(1.0, 1.02 - 0.18 * smoothstep(0.47, 0.5, abs(fract(vR.x) - 0.5)) + (rH(floor(vR * 12.0)) - 0.5) * 0.12, k);
          }
          diffuseColor.rgb *= s * (0.86 + 0.28 * wear);
        }
      `);
  };
  return m;
}

// ---------- Fasadfoton ----------
// Väggarna ritas en gång till med foton ur kommunens snedbilder (scripts/facades.mjs), i samma plan
// men med djupförskjutning. Fotot bär sitt eget ljus, så ytan ljussätts som marken (normal uppåt).
// strips: [hus, ring, sida, x, y, w, h, y0, y1, px/m, mask]
export function facadeGeometries(buildings, meta) {
  const pages = meta.sz.map(() => ({ pos: [], uv: [] }));
  for (const [bi, ri, pg, X, Y, W, H, y0, y1, res, mask] of meta.s) {
    const b = buildings[bi]; if (!b) continue;
    const wt0 = b.wt ?? 1, P0 = wt0 === 0 ? 0.2 : wt0 === 5 ? 0.15 : wt0 === 2 ? 0.3 : 0.65, g = (b.g || 0) + Math.max(P0, (b.gx || 0) + 0.2);
    const parts = partsOf(b, b.r, g), base = b.b ? b.b + g : Math.min(b.g || 0, b.gm ?? b.g ?? 0) - 0.4;
    let r = ri ? b.ho[ri - 1] : b.r; if ((signedArea(r) > 0) === (ri === 0)) r = r.slice().reverse();
    const [pw, ph] = meta.sz[pg], { pos, uv } = pages[pg], para = parapetOf(b, g, base); let u = 0;
    const put = (p, y, s) => { pos.push(p[0], y, p[1]); uv.push((X + Math.min(W, s * res)) / pw, 1 - (Y + Math.max(0, Math.min(H, (y1 - y) * res))) / ph); };
    for (let i = 0; i < r.length; i++) {
      if (mask[i] !== '1') continue;
      const a = r[i], c = r[(i + 1) % r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]), ts = breaks(parts, a, c);
      for (let k = 0; k < ts.length - 1; k++) {
        const p0 = lerp2(a, c, ts[k]), p1 = lerp2(a, c, ts[k + 1]), mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2, P = partAt(parts, mx, mz) || nearestPart(parts, mx, mz), up = para && !P.pitched ? para : 0;
        const h0 = Math.max(base + 0.5, minPlane(P.planes, p0[0], p0[1])) + up, h1 = Math.max(base + 0.5, minPlane(P.planes, p1[0], p1[1])) + up, u0 = u + len * ts[k], u1 = u + len * ts[k + 1];
        put(p0, base, u0); put(p1, base, u1); put(p1, h1, u1); put(p0, base, u0); put(p1, h1, u1); put(p0, h0, u0);
      }
      u += len;
    }
  }
  return pages.map(({ pos, uv }) => {
    const g = new THREE.BufferGeometry(), n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  });
}
// Laddar rutorna nära kameran, en i taget, och släpper dem som hamnat långt bort
export function facadeTiles(buildings, data, dir, version, renderer) {
  const m = data.ortho2, w = m.sx / m.nx, h = m.sz / m.nz, group = new THREE.Group(); group.name = 'fasadfoton'; group.userData.noExport = true;
  const tiles = data.facades.t.map((k) => { const [i, j] = k.split('_').map(Number); return { k, x: m.x0 + i * w, z: m.z0 + j * h, meshes: null, busy: false }; }), loader = new THREE.TextureLoader();
  let busy = false;
  const drop = (t) => { for (const q of t.meshes) { group.remove(q); q.geometry.dispose(); q.material.map.dispose(); q.material.dispose(); } t.meshes = null; };
  return {
    group, tiles,
    update(pos, radius) {
      let next = null;
      for (const t of tiles) {
        t.d = Math.hypot(Math.max(t.x - pos.x, 0, pos.x - t.x - w), Math.max(t.z - pos.z, 0, pos.z - t.z - h));
        if (t.meshes) { if (t.d > radius + 200) drop(t); } else if (t.d < radius && !t.busy && !t.failed && (!next || t.d < next.d)) next = t;
      }
      if (busy || !next) return;
      busy = next.busy = true;
      (async () => {
        const meta = await (await fetch(new URL(`f_${next.k}.json`, dir).href + version)).json(), geo = facadeGeometries(buildings, meta), out = [];
        for (let p = 0; p < geo.length; p++) {
          const tex = await loader.loadAsync(new URL(`f_${next.k}_${p}.webp`, dir).href + version);
          tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
          const q = new THREE.Mesh(geo[p], new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
          q.userData.noCast = true; q.castShadow = false; q.receiveShadow = false; out.push(q);
        }
        next.meshes = out; for (const q of out) group.add(q);
      })().catch(() => { next.failed = true; }).finally(() => { busy = next.busy = false; });
    },
  };
}

const tmpC = new THREE.Color();
const lin = (hex) => tmpC.set(hex).clone();

// Väderbitna kulörer: paletten är lite för mättad
const weathered = (c) => { const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return c.lerp(tmpC.setRGB(l, l, l), 0.34).multiplyScalar(0.88); };

// Våningsmönstret räknas från husets markplan (husen står på terrängen)
let floorBase = 0, curFm = 0;
function addWall(buf, a, b, y0, ya, yb, c, u0, len, uScale, fh, win, nx, nz) {
  // Fyrhörning från y0 upp till ya (vid a) och yb (vid b)
  const u1 = u0 + len / uScale, v0 = (y0 - floorBase) / fh, va = (ya - floorBase) / fh, vb = (yb - floorBase) / fh;
  buf.v(a[0], y0, a[1], nx, 0, nz, c, u0, v0, win); buf.v(b[0], y0, b[1], nx, 0, nz, c, u1, v0, win); buf.v(b[0], yb, b[1], nx, 0, nz, c, u1, vb, win);
  buf.v(a[0], y0, a[1], nx, 0, nz, c, u0, v0, win); buf.v(b[0], yb, b[1], nx, 0, nz, c, u1, vb, win); buf.v(a[0], ya, a[1], nx, 0, nz, c, u0, va, win);
}

// ---------- Takdelar ----------
// Ett hus består av en eller flera delar: { poly: konvex polygon, planes }, höjden i en punkt är
// det lägsta av delens plan, och den högsta delen vinner. Delarna kommer ur laserdata (b.rp,
// se scripts/lm-roofs.mjs) eller, för hus utan mätning, ur takformen (roofPlanes).
const minPlane = (planes, x, z) => { let m = Infinity; for (const p of planes) m = Math.min(m, evalPlane(p, x, z)); return m; };
const GOLV = { A: 0, B: 0, C: 0 };
function makePart(poly, planes) {
  if (signedArea(poly) < 0) poly = poly.slice().reverse();
  // Halvplan: n·p <= o, n utåt
  const edges = poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (b[1] - a[1]) / L, nz = -(b[0] - a[0]) / L;
    return { a, b, L, nx, nz, o: nx * a[0] + nz * a[1], ext: false };
  }).filter((e) => e.L > 0.02);
  const slope = Math.max(...planes.map((p) => Math.hypot(p.A, p.B)));
  return { poly, planes, edges, pitched: slope > 0.12 };
}
const inPart = (p, x, z, eps = 0.03) => { for (const e of p.edges) if (e.nx * x + e.nz * z - e.o > eps) return false; return true; };
function partAt(parts, x, z, skip) {
  let best = null, h = -Infinity;
  for (const p of parts) { if (p === skip || !inPart(p, x, z)) continue; const v = minPlane(p.planes, x, z); if (v > h) { h = v; best = p; } }
  return best;
}
function nearestPart(parts, x, z) {
  let best = parts[0], d = Infinity;
  for (const p of parts) { let m = 0; for (const e of p.edges) m = Math.max(m, e.nx * x + e.nz * z - e.o); if (m < d) { d = m; best = p; } }
  return best;
}
export const topOf = (parts, x, z) => minPlane((partAt(parts, x, z) || nearestPart(parts, x, z)).planes, x, z);

// Parametrar (0..1) längs a–b där taket byter del eller plan
function breaks(parts, a, b, ring = null) {
  const ts = [0, 1], at = (fa, fb) => { if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) ts.push(fa / (fa - fb)); };
  for (const p of parts) {
    if (parts.length > 1) for (const e of p.edges) at(e.nx * a[0] + e.nz * a[1] - e.o, e.nx * b[0] + e.nz * b[1] - e.o);
    for (let i = 0; i < p.planes.length; i++) for (let j = i + 1; j < p.planes.length; j++)
      at(evalPlane(p.planes[i], a[0], a[1]) - evalPlane(p.planes[j], a[0], a[1]), evalPlane(p.planes[i], b[0], b[1]) - evalPlane(p.planes[j], b[0], b[1]));
  }
  if (ring) for (const r of ring) for (let i = 0; i < r.length; i++) {
    const c = r[i], d = r[(i + 1) % r.length], nx = d[1] - c[1], nz = c[0] - d[0], o = nx * c[0] + nz * c[1];
    at(nx * a[0] + nz * a[1] - o, nx * b[0] + nz * b[1] - o);
  }
  ts.sort((x, y) => x - y);
  const out = [0];
  for (const t of ts) if (t - out[out.length - 1] > 2e-3) out.push(t);
  if (out[out.length - 1] < 1) { if (1 - out[out.length - 1] < 2e-3 && out.length > 1) out[out.length - 1] = 1; else out.push(1); }
  return out;
}
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// Ytterväggar längs en ring, upp till taket. Fönster till takfoten, gavelspetsen utan.
// parapet > 0: takbrädd där taket är platt.
function emitWalls(buf, ring, outward, base, parts, c, win, fh, parapet = 0, inner = c) {
  let r = ring;
  if ((signedArea(r) > 0) === outward) r = r.slice().reverse();
  const uScale = win === 3 ? 4.6 : win === 2 ? 1.8 : 3.4;
  let u = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = -dz / len, nz = dx / len, ts = breaks(parts, a, b);
    for (let k = 0; k < ts.length - 1; k++) {
      const p0 = lerp2(a, b, ts[k]), p1 = lerp2(a, b, ts[k + 1]), sl = len * (ts[k + 1] - ts[k]);
      const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2, P = partAt(parts, mx, mz) || nearestPart(parts, mx, mz);
      const h0 = Math.max(base + 0.5, minPlane(P.planes, p0[0], p0[1])), h1 = Math.max(base + 0.5, minPlane(P.planes, p1[0], p1[1])), lo = Math.min(h0, h1);
      addWall(buf, p0, p1, base, lo, lo, c, u / uScale, sl, uScale, fh, win, nx, nz);
      if (Math.abs(h0 - h1) > 0.02) addWall(buf, p0, p1, lo, h0, h1, c, u / uScale, sl, uScale, fh, 0, nx, nz);
      if (parapet && !P.pitched) {
        const t = 0.3, up = parapet, q0 = [p0[0] - nx * t, p0[1] - nz * t], q1 = [p1[0] - nx * t, p1[1] - nz * t];
        addWall(buf, p0, p1, lo, h0 + up, h1 + up, c, 0, sl, 1, 100, 0, nx, nz);
        addWall(buf, q1, q0, lo, h1 + up, h0 + up, inner, 0, sl, 1, 100, 0, -nx, -nz);
        for (const [v, y] of [[p0, h0], [p1, h1], [q1, h1], [p0, h0], [q1, h1], [q0, h0]]) buf.v(v[0], y + up, v[1], 0, 1, 0, c);
      }
      u += sl;
    }
  }
}

// Väggar mellan delarna: där en del är högre än grannen (trappade höjder, gavlar mot lägre tak)
// base: glipa mellan delarna (b.km) – väggen går då ned till marken
function emitSteps(buf, rings, parts, c, win, fh, base = null) {
  const inside = (x, z) => inRing(x, z, rings[0]) && !rings.slice(1).some((h) => inRing(x, z, h));
  const uScale = win === 3 ? 4.6 : win === 2 ? 1.8 : 3.4;
  for (const p of parts) for (const e of p.edges) {
    if (e.ext && base == null) continue;
    const a = e.b, b = e.a, ts = breaks(parts, a, b, rings); // omvänd ordning: utåtnormal = (nx, nz)
    for (let k = 0; k < ts.length - 1; k++) {
      const p0 = lerp2(a, b, ts[k]), p1 = lerp2(a, b, ts[k + 1]), mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
      if (!inside(mx, mz)) continue;
      let n = partAt(parts, mx + e.nx * 0.08, mz + e.nz * 0.08, p);
      if (!n && base != null) { if (partAt(parts, mx - e.nx * 0.08, mz - e.nz * 0.08) !== p) continue; n = partAt(parts, mx + e.nx * 0.5, mz + e.nz * 0.5, p) || { planes: [{ A: 0, B: 0, C: base }] }; }
      if (!n) continue;
      const h0 = minPlane(p.planes, p0[0], p0[1]), h1 = minPlane(p.planes, p1[0], p1[1]), g0 = minPlane(n.planes, p0[0], p0[1]), g1 = minPlane(n.planes, p1[0], p1[1]);
      if (h0 <= g0 + 0.03 && h1 <= g1 + 0.03) continue;
      const y0 = Math.min(g0, g1, h0, h1) - 0.15, lo = Math.min(h0, h1), L = e.L * (ts[k + 1] - ts[k]);
      const w = lo - Math.max(g0, g1) > 2.6 ? win : 0;
      addWall(buf, p0, p1, y0, lo, lo, c, 0, L, uScale, fh, w, e.nx, e.nz);
      if (Math.abs(h0 - h1) > 0.02) addWall(buf, p0, p1, lo, h0, h1, c, 0, L, uScale, fh, 0, e.nx, e.nz);
    }
  }
}

// Ringen utvidgad med d meter (takfotens utsprång)
function grow(ring, d) {
  const r = signedArea(ring) < 0 ? ring.slice().reverse() : ring, out = [], n = r.length;
  for (let i = 0; i < n; i++) {
    const a = r[(i + n - 1) % n], p = r[i], b = r[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const n1 = [(p[1] - a[1]) / l1, -(p[0] - a[0]) / l1], n2 = [(b[1] - p[1]) / l2, -(b[0] - p[0]) / l2];
    const k = Math.max(0.45, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    out.push([p[0] + ((n1[0] + n2[0]) / k) * d, p[1] + ((n1[1] + n2[1]) / k) * d]);
  }
  return out;
}

// Taktyp (shadern): 1 takpannor, 2 falsad plåt, 3 papp/grus (platt)
function emitRoof(buf, ring, holes, parts, over, c, kind, edge) {
  const tri = (r) => {
    const v2 = (q) => q.map((p) => new THREE.Vector2(p[0], p[1])), all = r.concat(...holes);
    try { return THREE.ShapeUtils.triangulateShape(v2(r), holes.map(v2)).map((t) => t.map((i) => all[i])); } catch { return []; }
  };
  const flatT = parts.some((p) => !p.pitched) ? tri(ring) : [];
  const big = over && parts.some((p) => p.pitched) ? grow(ring, over) : ring, bigT = parts.some((p) => p.pitched) ? tri(big) : [];
  for (const p of parts) for (const t0 of p.pitched ? bigT : flatT) {
    let t = t0;
    for (const e of p.edges) { t = clipHalf(t, e.nx, e.nz, -e.o - (e.ext ? 1.5 : 0)); if (t.length < 3) break; }
    if (t.length < 3) continue;
    for (let i = 0; i < p.planes.length; i++) {
      const P = p.planes[i]; let q = t;
      for (let j = 0; j < p.planes.length && q.length >= 3; j++) if (j !== i) { const O = p.planes[j]; q = clipHalf(q, P.A - O.A, P.B - O.B, P.C - O.C); }
      if (q.length < 3 || Math.abs(signedArea(q)) < 0.01) continue;
      const g = Math.hypot(P.A, P.B), L = Math.hypot(g, 1), gx = g > 0.02 ? P.A / g : 1, gz = g > 0.02 ? P.B / g : 0;
      const k = p.pitched ? kind : 3;
      if (signedArea(q) > 0) q = q.slice().reverse(); // framsidan uppåt
      const put = (v) => buf.v(v[0], evalPlane(P, v[0], v[1]), v[1], -P.A / L, 1 / L, -P.B / L, c, -v[0] * gz + v[1] * gx, (v[0] * gx + v[1] * gz) * L, k);
      for (let i2 = 1; i2 < q.length - 1; i2++) { put(q[0]); put(q[i2]); put(q[i2 + 1]); }
    }
  }
  // Vindskivor och takfotsbräda runt utsprånget
  if (big !== ring) {
    const r = signedArea(big) > 0 ? big.slice().reverse() : big;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.1) continue;
      const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len, ts = breaks(parts, a, b);
      for (let k = 0; k < ts.length - 1; k++) {
        const p0 = lerp2(a, b, ts[k]), p1 = lerp2(a, b, ts[k + 1]), mx = (p0[0] + p1[0]) / 2 - nx * (over + 0.1), mz = (p0[1] + p1[1]) / 2 - nz * (over + 0.1);
        const P = partAt(parts, mx, mz) || nearestPart(parts, mx, mz);
        if (!P.pitched) continue;
        const h0 = minPlane(P.planes, p0[0], p0[1]), h1 = minPlane(P.planes, p1[0], p1[1]), d = 0.2;
        for (const [v, y] of [[p0, h0 - d], [p1, h1 - d], [p1, h1], [p0, h0 - d], [p1, h1], [p0, h0]]) buf.v(v[0], y, v[1], nx, 0, nz, edge, 0, 0, 0);
      }
    }
  }
}

// Delarna för ett hus i världskoordinater
function partsOf(b, ring, g) {
  let parts;
  if (b.rp) {
    const [ox, oz] = b.r[0], y = b.g || 0;
    parts = b.rp.map((p) => {
      const poly = []; for (let i = 0; i < p.c.length; i += 2) poly.push([p.c[i], p.c[i + 1]]);
      return makePart(poly, p.q.map(([A, B, C]) => ({ A, B, C: C + y - A * ox - B * oz })));
    });
  } else {
    const eave = Math.max(g + (b.b || 0) + 1, b.e + g), rh = b.t + g - eave;
    const planes = (b.s && rh > 0.3 ? roofPlanes(ring, b.s, rh, b.o) : null) || [GOLV];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    parts = [makePart([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], planes.map((p) => ({ A: p.A, B: p.B, C: p.C + eave })))];
  }
  // Delkanter utan granne på andra sidan är husets ytterkant
  for (const p of parts) for (const e of p.edges) {
    e.ext = ![0.15, 0.5, 0.85].some((t) => { const q = lerp2(e.a, e.b, t); return parts.some((o) => o !== p && inPart(o, q[0] + e.nx * 0.3, q[1] + e.nz * 0.3)); });
  }
  return parts;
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

// Takbräddens höjd på platta tak
function parapetOf(b, g, base) {
  const eave = Math.max(g + (b.b || 0) + 1, b.e + (b.rp ? b.g || 0 : g));
  return !b.dt && (b.c || eave - base > 7) && Math.abs(signedArea(b.r)) > 60 ? (b.c ? 0.6 : 0.4) : 0;
}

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
    const base = b.b ? b.b + g : Math.min(b.g || 0, b.gm ?? b.g ?? 0) - 0.4;
    // Mätta höjder (b.rp) räknas från marken, uppskattade från golvet
    const g1 = b.rp ? b.g || 0 : g, eave = Math.max(g + (b.b || 0) + 1, b.e + g1), top = Math.max(eave, b.t + g1);
    // Hög sockel (hus i slänt): fönsterraderna börjar nedifrån, som suterrängvåningar
    if (!b.b && g - base > 1.6) floorBase = base + 0.4;
    const parts = partsOf(b, ring, g), planes = parts.some((p) => p.pitched);
    const heightAt = (x, z) => topOf(parts, x, z);
    // Liten nyansvariation så att lika hus inte ser kopierade ut
    const shade = 0.92 + ((i * 2654435761) % 1000) / 1000 * 0.14;
    const wc = b.wm ? lin(b.wc).multiplyScalar(0.9) : weathered(lin(b.wc)).multiplyScalar(shade); // wm = färgen uppmätt i foto
    // Takfärgen är mätt i flygfoto i solsken
    const rc = lin(b.rc); { const l = rc.r * 0.3 + rc.g * 0.59 + rc.b * 0.11; rc.lerp(tmpC.setRGB(l, l, l), 0.35).multiplyScalar(0.78 + ((i * 40503) % 100) / 1000); rc.r += 0.028; rc.g += 0.027; rc.b += 0.026; }
    const win = b.or && (b.wt ?? 1) === 1 ? 6 : b.wt ?? 1;
    // Fasadmaterial: data (OSM/landmärke), annars tegel för röda/bruna hus, träpanel på villor, puts i centrum
    { const w = lin(b.wc), red = w.r > w.g * 1.6 && w.r > w.b * 1.8;
      curFm = b.fm ?? (win === 3 ? (red ? 7 : 7) : win === 0 ? 0 : red && (win === 1 || win === 5) ? 1 : b.c ? 2 : eave - base > 13 ? 6 : 2); }
    let fh = b.fh || (win === 3 ? 2.8 : 3.1);
    // Hela våningar upp till den uppmätta takfoten
    if (b.rp && !b.b) fh = Math.min(4.6, Math.max(2.4, (eave - floorBase) / Math.max(1, Math.round((eave - floorBase) / fh))));
    const A = Math.abs(signedArea(ring));
    const rnd = (k) => (((i + 1) * 2654435761 + k * 40503) >>> 0) % 1000 / 1000;
    const parapet = parapetOf(b, g, base);
    emitWalls(walls, ring, true, base, parts, wc, win, fh, parapet, rc);
    for (const h of holes) emitWalls(walls, h, false, base, parts, wc, win, fh, parapet, rc);
    if (parts.length > 1) emitSteps(walls, [ring, ...holes], parts, wc, win, fh, b.km ? base : null);
    {
      // Röda och bruna tak: pannor. Grå: plåt på stora hus, pannor på de flesta villor.
      const red = rc.r > rc.b * 1.35, kind = red || (win === 3 && rnd(7) < 0.7) ? 1 : 2, fm0 = curFm; curFm = 0;
      const edge = win === 3 ? lin('#e9e6de') : rc.clone().multiplyScalar(0.6);
      emitRoof(roofs, ring, holes, parts, b.dt || b.or ? 0 : b.c ? 0.25 : win === 0 ? 0.2 : 0.45, rc, kind, edge);
      curFm = fm0;
    }

    // Kulturhus/landmärken: takfotslist, sockel och våningsband
    if (b.dt && parts.length === 1 && !b.wm) {
      const trim = lin(b.tc || '#efeae0');
      const plinth = wc.clone().multiplyScalar(0.55).lerp(lin('#6f6c66'), 0.5);
      addBand(walls, ring, eave - (planes ? 0.45 : 0.6), eave + (planes ? 0.02 : 0.25), planes ? 0.35 : 0.25, trim);
      addBand(walls, ring, base, g + 0.15, 0.07, plinth, false);
      if (win !== 2 && eave - base > 7) addBand(walls, ring, base + fh - 0.12, base + fh + 0.1, 0.08, trim);
    }
    // Officiella/historiska hus: hörnkedjor och entréportal mot gatan
    if (b.or && !b.wm) {
      const fm0 = curFm; curFm = 0;
      const trim = lin(b.tc || '#efeae0');
      addQuoins(walls, ring, g + 0.1, eave - 0.6, trim);
      const f = b.fd != null ? facadeToward(ring, b.fd) : null;
      if (f && eave - g > 5) addPortal(walls, f, base, g, trim);
      curFm = fm0;
    }
    if (b.sg && !b.wm) {
      const fc = facade(ring, b.sg.d);
      const h = Math.min(1.6, Math.max(0.8, (eave - base) * 0.1));
      if (fc) extras.push({ kind: 'sign', f: fc, t: b.sg.t, bg: b.sg.bg, fg: b.sg.fg, h, y: eave - h * 0.5 - (b.dt ? 0.9 : 0.4) });
    }
    if (b.fl) { const fc = facade(ring, b.fl.d); if (fc) extras.push({ kind: 'flags', f: fc, n: b.fl.n || 3 }); }
    if (b.hp) { const o = obb(ring); extras.push({ kind: 'helipad', x: o.cx, z: o.cz, y: heightAt(o.cx, o.cz) + 0.08, size: Math.min(18, o.hw * 1.6, o.hl * 1.6), ux: o.ux, uz: o.uz }); }

    // Detaljer: takbrädd + aggregat på platta tak, skorstenar på branta
    if (parapet && parts.some((p) => !p.pitched)) {
      if (A > 250 && !b.km && (b.c || rnd(1) < 0.4)) {
        const o = obb(ring);
        const n = 1 + Math.floor(rnd(2) * 3);
        for (let k = 0; k < n; k++) {
          const du = (rnd(10 + k) - 0.5) * o.hl * 1.1, dv = (rnd(20 + k) - 0.5) * o.hw * 0.9;
          const x = o.cx + o.ux * du - o.uz * dv, z = o.cz + o.uz * du + o.ux * dv;
          const w = 1.6 + rnd(30 + k) * 3, d = 1.4 + rnd(40 + k) * 2.4, h = 1 + rnd(50 + k) * 1.8;
          const P = partAt(parts, x, z), y = P && minPlane(P.planes, x, z);
          if (P && !P.pitched && inRing(x, z, ring) && w < o.hw * 1.4) addBox(walls, x, z, w, d, y, y + h, o.ux, o.uz, k % 2 ? UNIT : UNIT2);
        }
      }
    } else if (planes && (b.s === 'gabled' || b.s === 'hipped') && (win === 3 || b.c) && A > 50 && rnd(3) < 0.75) {
      const o = obb(ring);
      const du = (rnd(4) - 0.5) * o.hl * 0.9, x = o.cx + o.ux * du, z = o.cz + o.uz * du;
      if (inRing(x, z, ring)) {
        const hRoof = heightAt(x, z);
        addBox(walls, x + o.uz * 0.5, z - o.ux * 0.5, 0.65, 0.65, hRoof - 1.2, hRoof + 0.9, o.ux, o.uz, rnd(5) < 0.6 ? BRICK : SOOT);
      }
    }

    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    colliders.push({ ring, base, eave, top: Math.max(top, ...(b.rp ? [eave] : [])), parts, minX: x0, maxX: x1, minZ: z0, maxZ: z1, name: b.n });
  });
  const wallMesh = new THREE.Mesh(walls.geometry(true), wallMaterial());
  const roofMesh = new THREE.Mesh(roofs.geometry(true), roofMaterial());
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
      const top = topOf(c.parts, x, z);
      if (y <= top + r) return { top, base: c.base, name: c.name };
    }
    return null;
  }
}
