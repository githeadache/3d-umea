// Stationstunneln (Sara Lidmans tunnel) vid Umeå C: marken är uppskuren i öppna ramper, och mellan dem går en
// gång under väg och spår. Konturerna är inmätta i laserdata och ortofoto. Nivåerna (data.dig) kommer ur
// scripts/station-tunnel.mjs. Här finns bara geometri och höjder; modellen ritas i station.js.
export const FLOOR = 7.47, CEIL = 10.6;
// Södra rampens glasvägg, från Järnvägstorget in mot tunneln
export const GLASS = [[144.5, -394], [141.5, -396.6], [136.5, -400.8], [131, -406], [126.5, -412], [122.5, -419], [119.6, -426.5], [118, -434], [117.4, -442], [117.8, -452], [119.5, -460.5]];
export const MOUTH_S = [[119.5, -460.5], [151.5, -442]];
export const WEST = [[119.5, -460.5], [124.5, -463.5], [135, -478.5], [145, -494], [151, -501.5], [158.5, -512.5], [161.5, -517], [163.5, -521.5]];
// Östra väggen, delad av trappan upp till plattformen
export const EAST1 = [[132, -453.3], [142, -469.5], [152.3, -485.3], [155.06, -488.28]], EAST2 = [[157.34, -491.32], [157.6, -494.2], [163, -503], [168, -509.5], [174, -513.7]];
export const SIDE = [[155.06, -488.28], [157.34, -491.32], [167.2, -484], [164.9, -481]];
export const NORTH_IN = [[153, -531], [163.5, -521.5]], NORTH_SW = [[174, -513.7], [183, -508], [193, -501.3], [203, -494.5], [213, -487.6], [225, -480], [244.5, -465]];
export const NORTH_NE = [[159, -540.5], [172, -533], [180, -525.5], [196, -513], [214, -499.5], [231, -486.8], [249.5, -471.5]];
export const OPEN_S = [...GLASS, [151.5, -442], [151, -436], [154, -428], [158, -420], [162, -412], [160, -404], [152, -396.5]];
export const OPEN_N = [...NORTH_IN, ...NORTH_SW, ...NORTH_NE.slice().reverse()];
export const TUNNEL = [...WEST, ...EAST2.slice().reverse(), ...EAST1.slice().reverse()];
// Trappor: [bottenmitt, toppmitt, halv bredd, nivå nere]
export const STAIRS = [
  { a: [156.2, -489.8], b: [166.05, -482.5], w: 1.9, y: FLOOR },           // till plattformen
  { a: [168.5, -527.3], b: [156, -535.75], w: 5.6, y: 7.5 },               // till Haga
  { a: [131.6, -451.7], b: [149.2, -441.5], w: 1.6, y: 7.95 },             // längs väggen upp mot torget
];
export const BOX = { x0: 112, z0: -545, x1: 254, z1: -390 };

export const inPoly = (x, z, r) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) k = !k; } return k; };
let G = null;
export function setDig(d) { G = d || null; }
export const hasDig = () => !!G;
const inBox = (x, z) => x > BOX.x0 && x < BOX.x1 && z > BOX.z0 && z < BOX.z1;
export const isOpen = (x, z) => !!G && inBox(x, z) && (inPoly(x, z, OPEN_S) || inPoly(x, z, OPEN_N) || inPoly(x, z, SIDE));
export const isTunnel = (x, z) => !!G && inBox(x, z) && inPoly(x, z, TUNNEL);
export function rasterAt(x, z) {
  const u = Math.max(0, Math.min(G.nx - 1.001, (x - G.x0) / G.step)), v = Math.max(0, Math.min(G.nz - 1.001, (z - G.z0) / G.step)), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * G.nx + i, h = G.h;
  return ((h[k] * (1 - f) + h[k + 1] * f) * (1 - g) + (h[k + G.nx] * (1 - f) + h[k + G.nx + 1] * f) * g) / 100;
}
// Trappans lutning i punkten, eller null. top(s) = marknivån vid krönet
export function stairAt(x, z, pad = 0) {
  for (const [i, s] of STAIRS.entries()) {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L = Math.hypot(dx, dz), t = ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / L, o = ((x - s.a[0]) * -dz + (z - s.a[1]) * dx) / L;
    if (t > -pad && t < L + pad && Math.abs(o) < s.w + pad) return { i, y: s.y + (G.top[i] / 100 - s.y) * Math.max(0, Math.min(1, t / L)) };
  }
  return null;
}
// Golvet i de öppna schakten, annars null
export function digFloor(x, z) {
  if (!isOpen(x, z)) return null;
  return stairAt(x, z)?.y ?? rasterAt(x, z);
}
// Rörelse under jord: väggar och tak. surf(x, z) = markytan. Returnerar true om något tog emot.
export function digMove(prev, pos, r, surf) {
  if (!G || !inBox(prev.x, prev.z)) return false;
  const was = isTunnel(prev.x, prev.z), under = prev.y < surf(prev.x, prev.z) - 0.2;
  if (!under || !(was || isOpen(prev.x, prev.z))) return false;
  const d = Math.hypot(pos.x - prev.x, pos.z - prev.z) || 1, x = pos.x + ((pos.x - prev.x) / d) * r, z = pos.z + ((pos.z - prev.z) / d) * r, t = isTunnel(x, z);
  if (t && !was && pos.y > CEIL - r * 0.5 && pos.y < surf(x, z) + r) { pos.x = prev.x; pos.z = prev.z; return true; } // balken över mynningen
  if (!t && !isOpen(x, z) && pos.y < surf(x, z) + r * 0.5) { pos.x = prev.x; pos.z = prev.z; return true; }            // sidovägg
  if ((t || was) && pos.y > CEIL - r) { pos.y = CEIL - r; return true; }
  return false;
}
