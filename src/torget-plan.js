// Planmått för husen runt Järnvägstorget, ur Lantmäteriets laserdata, kommunens snedbilder och foton på plats.
// Delas av src/torget.js (ritar) och scripts/torget.mjs (kollision och fotavtryck). x = öster, z = söder, höjder i meter.

// De två svängda husen: en bågformad huskropp mot torget och en rak flygel längs Rådhusesplanaden, på en låg butikslänga.
// Alla linjer går från hörnet mot esplanaden (C utåt, I inåt gården). flip = huset ligger spegelvänt.
export const EAVE = 28, RIDGE = 33.5, DECK = 15.6;
export const HOUSES = [
  {
    id: 'vast', C: [135, -367.7], I: [118.06, -364.8], wingF: [112.34, -311.88], wingB: [100.02, -316.92], flat: 4, flip: false, // skyltar: texter som syns i kommunens foton från 2019, tomma skivor där texten inte går att läsa
    front: [[135, -367.7], [127.5, -373.6], [120, -380.6], [111, -390.3], [104, -400], [98.9, -410], [95.2, -420], [92.2, -432.2]],
    back: [[118.06, -364.8], [110.9, -369.31], [103.41, -375.07], [98.93, -382.42], [92.81, -390.5], [87.96, -398.34], [83.7, -406.64], [79.23, -419.66], [77.59, -429.92]],
    deck: [[140.56, -381.27], [130.26, -389.3], [123.76, -396.1], [118.26, -403], [114.56, -408.76], [110.64, -416.82], [107.72, -424.91], [105.18, -434.27]],
    low: [[109.06, -356.4], [113.96, -354.9], [101.06, -319.6], [92.96, -323.8]],
    signs: [['', '#3b4144', '#fff'], ['TEXAS LONGHORN', '#4a342a', '#f1e3c4'], ['', '#5f7f4a', '#fff'], ['', '#dcdad2', '#fff'], ['', '#8fa3ad', '#fff'], ['SUBWAY', '#2b6a42', '#e8cf5a'], ['', '#dcdad2', '#fff']],
  },
  {
    id: 'ost', C: [167.3, -356.3], I: [176.4, -340.62], wingF: [136.61, -274.02], wingB: [149.7, -267.7], flat: 17, flip: true,
    front: [[167.3, -356.3], [175, -355.7], [185, -355.3], [195, -355.8], [205, -357.5], [215, -360.6], [225, -365], [233, -369.4], [241.5, -374.9]],
    back: [[176.4, -340.62], [181.71, -340.12], [188.91, -340.32], [196.41, -341.12], [204.51, -342.22], [212.91, -344.22], [220.71, -346.22], [228.61, -349.02], [235.61, -352.32], [241.71, -355.82], [249.21, -357.32]],
    tail: [[246.4, -377.9], [254.4, -371.6]],
    deck: [[172.11, -369.32], [179.01, -368.52], [187.11, -368.42], [196.31, -369.02], [205.01, -370.82], [214.31, -373.92], [224.31, -378.22], [230.11, -381.42], [236.11, -386.02]],
    signs: [['', '#3b4144', '#fff'], ['FRISÖR', '#1c1f21', '#fff'], ['', '#dcdad2', '#fff'], ['', '#5a2f2b', '#fff'], ['UMEÅ ORIENTHUSET', '#dcdad2', '#2b3a66'], ['', '#7f98b0', '#fff'], ['ICA', '#e4e1da', '#b3202a']],
  },
];

// Umeå C (1896): lokalt system, u längs gatufasaden från väster, v ut mot gatan
export const ST = { O: [172.27, -468.39], U: [0.8071, 0.5904], N: [-0.5904, 0.8071], L: 36.92, D: 13.7, m0: 8.5, m1: 28.1, front: 1.64, up: -0.35, ground: 11.5, wing: 17.5, wingR: 22.3, eave: 21.9, ridge: 26.5, cross: [13.2, 23.4], crossR: 27.7 };
export const stXZ = (u, v) => [ST.O[0] + ST.U[0] * u + ST.N[0] * v, ST.O[1] + ST.U[1] * u + ST.N[1] * v];

// Bostadshuset vid torget (sex våningar): östra sidan från söder till norr, västra från norr till söder
export const TOWER = { E: [[90.5, -445.5], [90.7, -455.4], [91.4, -462.6], [93.2, -469.8], [94.8, -482.4]], W: [[84, -488.5], [80.4, -477.3], [78.1, -467.1], [76.9, -452.4], [76.6, -444.6]] };
// Bussterminalen: gatulinjen från väster till öster och sicksacklinjen mot bussarna, varannan sida är en hållplats
export const TERMINAL = {
  street: [[25.5, -526.5], [28.5, -528.7], [73.5, -497.3], [83.2, -490.8]],
  yard: [[27.03, -519.2], [32.73, -518], [32.33, -515.6], [38.23, -514.2], [37.63, -511.7], [43.73, -510], [43.23, -507.5], [49.23, -506], [48.53, -503.8], [54.23, -501.3], [53.03, -499.1], [58.53, -495.9], [57.13, -493.8], [62.53, -490.2], [60.63, -487.9], [65.33, -484.1], [63.43, -481.7], [68.13, -477.4], [65.63, -474.9], [70.23, -470.4], [67.33, -467.8], [71.73, -463], [68.23, -460.4], [71.73, -455.5], [71.73, -452.5], [76.8, -450.5]],
};
export const HALLEN = [[139, -493.9], [145.5, -504.5], [160.4, -493.2], [153.7, -483.3]];
// Plattformstak (mittlinje, spårsidan till höger om a→b: n = (-dz, dx)) och kontaktledningsbryggor (södra och norra stolpen)
export const PLATFORMS = [{ a: [221.6, -453.2], b: [143.2, -509.8], deep: 3.8 }, { a: [33, -614.9], b: [173.3, -509.4], deep: 4.8 }];
export const GANTRY = [[[28.1, -597.2], [40.5, -614]], [[73, -559.3], [85.6, -578.6]], [[118.5, -525.9], [131.4, -544.9]], [[143.4, -511.6], [155.9, -529]], [[164.5, -497.2], [175.6, -513.5]], [[192, -477], [203.2, -490.5]], [[221, -455.6], [231.5, -470]]];

export const len = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return s; };
export function along(l, s) {
  for (let i = 1; i < l.length; i++) { const L = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); if (s <= L || i === l.length - 1) { const t = s / L; return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t]; } s -= L; }
  return l[0];
}
// Mjuk kurva genom punkterna (Catmull–Rom)
export function smooth(l, n = 8) {
  const o = []; for (let i = 0; i < l.length - 1; i++) { const p0 = l[i - 1] || [2 * l[0][0] - l[1][0], 2 * l[0][1] - l[1][1]], p1 = l[i], p2 = l[i + 1], p3 = l[i + 2] || [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
    for (let k = 0; k < n; k++) { const t = k / n; o.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t * t + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t * t * t))); } }
  o.push(l[l.length - 1]); return o;
}

// Tvärsnitt genom huset: [framkant, bakkant, m] från flygelns gavel till bågens ände; m = 0 vid valmen, 1 på full takhöjd
export function sections(h) {
  const o = [], lw = Math.hypot(h.C[0] - h.wingF[0], h.C[1] - h.wingF[1]), F = smooth(h.front), B = smooth(h.back), lf = len(F), lb = len(B), q = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const wing = [0, h.flat, h.flat + 5]; for (let s = h.flat + 10; s < lw - 3; s += 5) wing.push(s);
  for (const s of wing) o.push([q(h.wingF, h.C, s / lw), q(h.wingB, h.I, s / lw), s <= h.flat ? 0 : 1]);
  const n = Math.round(lf / 4), end = h.tail ? 1 : (lf - 5) / lf, ts = []; for (let i = 0; i <= n; i++) ts.push((i / n) * end); if (!h.tail) ts.push(1);
  for (const t of ts) o.push([along(F, t * lf), along(B, t * lb), !h.tail && t === 1 ? 0 : 1]);
  if (h.tail) o.push([h.tail[0], h.tail[1], 0]);
  return o;
}
