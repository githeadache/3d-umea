import * as THREE from 'three';

// Terrängens yta: satellitbilden (Sentinel-2, 10 m/pixel) färgkorrigeras och
// används mest på avstånd. Nära ritas marken med egna texturer efter kartans
// marktäcke (skog, åker, villaområde, industri, myr); överallt annars läggs en
// fin detaljtextur ovanpå så att marken inte blir en suddig färgfläck.

const rnd = Math.random;
function canvas(S = 256) {
  const cv = Object.assign(document.createElement('canvas'), { width: S, height: S });
  return [cv, cv.getContext('2d')];
}
// Prickar/fläckar som går runt kanten så att texturen blir sömlös
function blob(g, S, x, y, r, style) {
  g.fillStyle = style;
  for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
    if (x + dx + r < 0 || x + dx - r > S || y + dy + r < 0 || y + dy - r > S) continue;
    g.beginPath(); g.arc(x + dx, y + dy, r, 0, 7); g.fill();
  }
}
function specks(g, S, n, cols, w = 1, h = 1) {
  for (let i = 0; i < n; i++) { g.fillStyle = cols[(rnd() * cols.length) | 0]; g.fillRect(rnd() * S, rnd() * S, w, h + rnd() * h); }
}

// Skogsbotten: mossa, ris och barr (en ruta = 9 m)
function forestCanvas() {
  const S = 256, [cv, g] = canvas(S);
  g.fillStyle = '#3d4a2f'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 60; i++) blob(g, S, rnd() * S, rnd() * S, 6 + rnd() * 22, rnd() < 0.5 ? 'rgba(30,38,22,0.25)' : 'rgba(92,98,58,0.2)');
  for (let i = 0; i < 25; i++) blob(g, S, rnd() * S, rnd() * S, 3 + rnd() * 6, 'rgba(110,90,60,0.2)');
  specks(g, S, 4000, ['rgba(20,28,16,0.5)', 'rgba(120,120,80,0.35)', 'rgba(70,52,34,0.4)'], 1, 1);
  return cv;
}
// Åker: plogfåror/grödrader och lite fläckighet (en ruta = 12 m)
function fieldCanvas() {
  const S = 256, [cv, g] = canvas(S);
  g.fillStyle = '#8b9258'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 30; i++) blob(g, S, rnd() * S, rnd() * S, 15 + rnd() * 40, rnd() < 0.5 ? 'rgba(100,110,50,0.1)' : 'rgba(170,160,100,0.1)');
  for (let y = 0; y < S; y += 8) { g.fillStyle = 'rgba(60,62,30,0.4)'; g.fillRect(0, y, S, 3); g.fillStyle = 'rgba(200,195,140,0.12)'; g.fillRect(0, y + 4, S, 2); }
  specks(g, S, 2500, ['rgba(60,70,30,0.35)', 'rgba(190,180,120,0.3)'], 1, 2);
  return cv;
}
// Villaområde: gräsmattor, buskar, grusgångar (en ruta = 10 m)
function lawnCanvas() {
  const S = 256, [cv, g] = canvas(S);
  g.fillStyle = '#66804f'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) blob(g, S, rnd() * S, rnd() * S, 10 + rnd() * 26, rnd() < 0.5 ? 'rgba(84,104,62,0.3)' : 'rgba(128,140,96,0.25)');
  for (let i = 0; i < 14; i++) blob(g, S, rnd() * S, rnd() * S, 4 + rnd() * 8, 'rgba(36,52,28,0.55)');
  for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(150,140,120,0.45)'; const x = rnd() * S, y = rnd() * S; g.fillRect(x, y, rnd() < 0.5 ? 50 : 6, rnd() < 0.5 ? 6 : 50); }
  specks(g, S, 4000, ['rgba(48,66,36,0.35)', 'rgba(150,165,110,0.3)'], 1, 2);
  return cv;
}
// Industri / hårdgjort: grus och asfaltsfläckar (en ruta = 8 m)
function gravelCanvas() {
  const S = 256, [cv, g] = canvas(S);
  g.fillStyle = '#7f7d77'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 25; i++) blob(g, S, rnd() * S, rnd() * S, 15 + rnd() * 40, rnd() < 0.5 ? 'rgba(60,60,58,0.25)' : 'rgba(150,146,136,0.2)');
  specks(g, S, 7000, ['rgba(40,40,40,0.35)', 'rgba(200,196,186,0.35)', 'rgba(110,100,85,0.3)'], 1, 1);
  return cv;
}
// Myr/hed: blekt starr, mossa och vattengölar (en ruta = 14 m)
function bogCanvas() {
  const S = 256, [cv, g] = canvas(S);
  g.fillStyle = '#7d7a55'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) blob(g, S, rnd() * S, rnd() * S, 8 + rnd() * 28, rnd() < 0.5 ? 'rgba(150,130,80,0.3)' : 'rgba(80,92,52,0.35)');
  for (let i = 0; i < 8; i++) blob(g, S, rnd() * S, rnd() * S, 3 + rnd() * 7, 'rgba(40,52,58,0.6)');
  specks(g, S, 3500, ['rgba(60,60,36,0.35)', 'rgba(190,175,120,0.3)'], 1, 2);
  return cv;
}
// Generell detalj (gråskala runt 50 %) för mark utan klass
function detailCanvas() {
  const S = 256, [cv, g] = canvas(S);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 50; i++) blob(g, S, rnd() * S, rnd() * S, 8 + rnd() * 30, rnd() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)');
  specks(g, S, 9000, ['rgba(0,0,0,0.22)', 'rgba(255,255,255,0.2)'], 1, 1);
  return cv;
}
// Medelfärg (linjär) – används för att låta satellitbilden styra ljushet/ton lite
function meanLinear(cv) {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let r = 0, gg = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  return new THREE.Color(r / n / 255, gg / n / 255, b / n / 255).convertSRGBToLinear();
}

// Maskerna ritas i samma upplösning och läge som satellitbilden (samma UV)
function coverMasks(cover, ortho) {
  const W = ortho.w, H = ortho.h, sx = W / ortho.sx, sz = H / ortho.sz;
  const mk = () => { const c = Object.assign(document.createElement('canvas'), { width: W, height: H }); const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'; return [c, g]; };
  const [c1, g1] = mk(), [c2, g2] = mk();
  // kanal per klass: mask 1 = skog / åker / villa, mask 2 = industri / myr
  const ch = { 1: [g1, '#f00'], 2: [g1, '#0f0'], 3: [g1, '#00f'], 4: [g2, '#f00'], 5: [g2, '#0f0'] };
  const seen = new Set();
  for (const p of cover) {
    const [g, col] = ch[p[0]];
    const key = p[0] + ':' + p.slice(1, 5).join(',');
    if (seen.has(key)) continue; seen.add(key);
    g.beginPath();
    for (let i = 1; i < p.length; i += 2) {
      const x = (p[i] - ortho.x0) * sx, y = (p[i + 1] - ortho.z0) * sz;
      i === 1 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.closePath(); g.fillStyle = col; g.fill();
  }
  const soft = (c) => {
    const o = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = o.getContext('2d');
    g.filter = 'blur(1.5px)'; g.drawImage(c, 0, 0);
    const t = new THREE.CanvasTexture(o);
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };
  return [soft(c1), soft(c2)];
}

export function groundMaterial(groundTex, data, renderer, side = THREE.FrontSide) {
  const texOf = (cv) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return t;
  };
  if (!groundMaterial._shared) {
    const cvs = { F: forestCanvas(), A: fieldCanvas(), R: lawnCanvas(), I: gravelCanvas(), B: bogCanvas() };
    const [m1, m2] = data.cover?.length && data.ortho ? coverMasks(data.cover, data.ortho) : [null, null];
    const u = {
      uCov1: { value: m1 }, uCov2: { value: m2 }, uDetail: { value: texOf(detailCanvas()) },
      uSatGain: { value: new THREE.Vector3(1.18, 1.16, 1.1) },
    };
    for (const k in cvs) { u['u' + k] = { value: texOf(cvs[k]) }; u['uM' + k] = { value: meanLinear(cvs[k]) }; }
    groundMaterial._shared = u;
  }
  const uni = groundMaterial._shared, hasCover = !!uni.uCov1.value;
  const mat = new THREE.MeshLambertMaterial({ map: groundTex, side });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vW;
uniform sampler2D uCov1, uCov2, uDetail, uF, uA, uR, uI, uB;
uniform vec3 uMF, uMA, uMR, uMI, uMB, uSatGain;
// Klassfärg: egen textur, men ljushet och (lite) ton från satellitbilden
float gMacro;
vec3 cls(sampler2D t, vec2 uv, vec3 mean, vec3 sat, float k) {
  // två avläsningar (olika skala och vridning) blandas efter ett stort brusmönster,
  // så att rutmönstret inte syns
  vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * uv * 0.61 + 0.37;
  vec3 c = mix(texture2D(t, uv).rgb, texture2D(t, uv2).rgb, smoothstep(0.35, 0.65, gMacro));
  c *= 0.86 + 0.28 * gMacro;
  vec3 ratio = clamp(sat / max(mean, vec3(0.002)), vec3(0.45), vec3(1.9));
  return c * mix(vec3(1.0), ratio, k);
}`)
      .replace('#include <map_fragment>', `
  vec3 sat = texture2D(map, vMapUv).rgb * uSatGain;
  // --- Färgkorrigering av satellitbilden ---
  float L = max(dot(sat, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  vec3 n = sat / L;
  float beige = smoothstep(1.05, 1.35, n.r) * smoothstep(0.85, 0.6, n.b);   // brun/beige stadston
  float veg = smoothstep(1.0, 1.12, n.g);
  vec3 cs = mix(sat, vec3(L) * vec3(0.97, 1.0, 1.04), 0.6 * beige);         // beige -> neutralt grå
  cs = mix(cs, cs * vec3(0.9, 1.0, 0.86), 0.5 * veg);                       // mindre gulgrönt
  cs = mix(vec3(dot(cs, vec3(0.2126, 0.7152, 0.0722))), cs, 0.82);           // något mattare överlag
  // --- Detalj nära ---
  float dist = length(vW - cameraPosition.xz);
  float near = 1.0 - smoothstep(350.0, 2600.0, dist);
  float d = texture2D(uDetail, vW / 7.0).r * 0.6 + texture2D(uDetail, vW / 31.0 + 0.37).r * 0.4;
  vec3 col = cs * mix(1.0, 0.7 + 0.6 * d, near);
  ${hasCover ? `
  gMacro = texture2D(uDetail, vW / 97.0 + 0.11).r * 0.5 + texture2D(uDetail, vW / 263.0).r * 0.5;
  gMacro = clamp((gMacro - 0.5) * 4.0 + 0.5, 0.0, 1.0);
  vec4 m1 = texture2D(uCov1, vMapUv), m2 = texture2D(uCov2, vMapUv);
  float rem = 1.0;
  float wF = smoothstep(0.25, 0.65, m1.r) * rem; rem -= wF;
  float wB = smoothstep(0.25, 0.65, m2.g) * rem; rem -= wB;
  float wA = smoothstep(0.25, 0.65, m1.g) * rem; rem -= wA;
  float wI = smoothstep(0.25, 0.65, m2.r) * rem; rem -= wI;
  float wR = smoothstep(0.25, 0.65, m1.b) * rem; rem -= wR;
  float wsum = 1.0 - rem;
  if (wsum > 0.001) {
    vec3 c = vec3(0.0);
    if (wF > 0.0) c += wF * cls(uF, vW / 9.0, uMF, cs, 0.45);
    if (wB > 0.0) c += wB * cls(uB, vW / 14.0, uMB, cs, 0.5);
    if (wA > 0.0) c += wA * cls(uA, vW / 12.0, uMA, cs, 0.65);
    if (wI > 0.0) c += wI * cls(uI, vW / 8.0, uMI, cs, 0.35);
    if (wR > 0.0) c += wR * cls(uR, vW / 10.0, uMR, cs, 0.45);
    c /= wsum;
    col = mix(col, c, wsum * mix(0.45, 0.9, near));
  }` : ''}
  diffuseColor.rgb *= col;
`);
  };
  return mat;
}
