import * as THREE from 'three';
import { groundAt } from './terrain.js';

// Offentlig konst i Umeå (OSM: tourism=artwork, historic=memorial/monument).
// Kända verk har förenklade modeller (MODELS), övriga en markör efter typ och material – inte
// som kopior av konstverken. Konstrundan ("Art lovers flight") flyger mellan dem
// i den ordning datafilen anger, stannar och kretsar runt varje verk och visar
// fakta ur OSM: namn, konstnär, år, material och beskrivning.

const gy = (x, z) => Math.max(0, groundAt(x, z));
const MATERIAL_COLOR = [
  [/brons|koppar/, '#8a5a32'], [/rostfritt|stål|aluminium|järn/, '#b9bec4'], [/granit|sten/, '#8d8a84'],
  [/glas/, '#5fae8c'], [/trä/, '#8a6440'], [/betong/, '#b0aca4'], [/plast|polyester/, '#e7e4dc'],
];
const colorFor = (m) => (MATERIAL_COLOR.find(([re]) => re.test(m || '')) || [0, '#c9a227'])[1];

// ---- Förenklade modeller av kända verk (efter beskrivningar; mått där de är kända) ----
const M = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const STEEL = M('#d9dee3'), BRONZE = M('#6b4a2e'), GRANITE = M('#8d8a84'), CONCRETE = M('#b3afa6'), WOOD = M('#a07a4f'), ROCK = M('#7f7b74');
function part(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m;
}
// Mänsklig figur, höjd h (enkla volymer), färger: [byxor, tröja, hud]
function figure(g, h, cols, x = 0, z = 0, ry = 0, sit = false) {
  const f = new THREE.Group(); f.position.set(x, 0, z); f.rotation.y = ry; g.add(f);
  const k = h / 1.8, [legs, body, skin] = cols.map((c) => (c instanceof THREE.Material ? c : M(c)));
  if (sit) {
    part(f, new THREE.BoxGeometry(0.36 * k, 0.16 * k, 0.5 * k), legs, 0, 0.45 * k, 0.15 * k);
    part(f, new THREE.BoxGeometry(0.34 * k, 0.45 * k, 0.14 * k), legs, 0, 0.22 * k, 0.38 * k);
    part(f, new THREE.BoxGeometry(0.42 * k, 0.6 * k, 0.24 * k), body, 0, 0.85 * k, -0.05 * k);
    part(f, new THREE.SphereGeometry(0.12 * k, 10, 8), skin, 0, 1.28 * k, -0.02 * k);
  } else {
    part(f, new THREE.BoxGeometry(0.15 * k, 0.85 * k, 0.18 * k), legs, -0.1 * k, 0.43 * k, 0);
    part(f, new THREE.BoxGeometry(0.15 * k, 0.85 * k, 0.18 * k), legs, 0.1 * k, 0.43 * k, 0);
    part(f, new THREE.BoxGeometry(0.44 * k, 0.62 * k, 0.24 * k), body, 0, 1.16 * k, 0);
    part(f, new THREE.BoxGeometry(0.1 * k, 0.6 * k, 0.12 * k), body, -0.28 * k, 1.15 * k, 0);
    part(f, new THREE.BoxGeometry(0.1 * k, 0.6 * k, 0.12 * k), body, 0.28 * k, 1.15 * k, 0);
    part(f, new THREE.SphereGeometry(0.12 * k, 10, 8), skin, 0, 1.62 * k, 0);
  }
  return f;
}
const pedestal = (g, w, h, mat = GRANITE) => part(g, new THREE.BoxGeometry(w, h, w), mat, 0, h / 2, 0);

const MODELS = {
  // Sean Henry: målad bronsman i naturlig storlek på sockel (Rådhustorget)
  'Standing man': (g) => { pedestal(g, 0.9, 0.5); figure(g, 2.0, ['#3a3d44', '#c9d4dc', '#d6a98a']).position.y = 0.5; },
  // Camilla Akraka: röd puma (polyesterkomposit, gyllene gap) på burliknande stålställning ~3 m, totalt 4,3 m
  Listen: (g) => {
    for (const [x, z] of [[-0.9, -1.2], [0.9, -1.2], [-0.9, 1.2], [0.9, 1.2]]) part(g, new THREE.BoxGeometry(0.1, 3, 0.1), STEEL, x, 1.5, z);
    for (const y of [1, 2, 3]) { part(g, new THREE.BoxGeometry(1.9, 0.08, 0.08), STEEL, 0, y, -1.2); part(g, new THREE.BoxGeometry(1.9, 0.08, 0.08), STEEL, 0, y, 1.2); part(g, new THREE.BoxGeometry(0.08, 0.08, 2.5), STEEL, -0.9, y, 0); part(g, new THREE.BoxGeometry(0.08, 0.08, 2.5), STEEL, 0.9, y, 0); }
    const red = M('#b0141c'), gold = M('#d4a62a');
    const cat = new THREE.Group(); cat.position.y = 3.05; g.add(cat);
    part(cat, new THREE.SphereGeometry(0.5, 12, 8).scale(1, 0.75, 1.9), red, 0, 0.45, 0.1, 0.25);
    part(cat, new THREE.SphereGeometry(0.34, 12, 8), red, 0, 0.95, -0.85);
    part(cat, new THREE.ConeGeometry(0.2, 0.35, 8).rotateX(-Math.PI / 2), gold, 0, 0.88, -1.15); // gapet
    for (const [x, z] of [[-0.25, -0.6], [0.25, -0.6], [-0.25, 0.7], [0.25, 0.7]]) part(cat, new THREE.CylinderGeometry(0.09, 0.07, 0.5, 6), red, x, 0.2, z);
    part(cat, new THREE.CylinderGeometry(0.05, 0.03, 1.1, 6), red, 0, 0.55, 1.4, 0.9);
  },
  // Vicke Lindstrand: 9 m hög glasskulptur av gröna "lågor" (Järnvägstorget)
  'Grön eld': (g) => {
    const glass = M('#3fae78', { transparent: true, opacity: 0.78, emissive: '#0d3b24' });
    part(g, new THREE.CylinderGeometry(1.6, 1.8, 0.4, 12), CONCRETE, 0, 0.2, 0);
    [[0, 9, 0, 0.9], [0.8, 6.5, 0.3, 0.7], [-0.7, 7, -0.4, 0.75], [0.3, 5, -0.9, 0.6], [-0.4, 5.5, 0.9, 0.6]].forEach(([x, h, z, r], i) =>
      part(g, new THREE.ConeGeometry(r, h - 0.4, 5), glass, x, 0.4 + (h - 0.4) / 2, z, 0, i, (i % 2 ? 0.06 : -0.05)));
  },
  // Mehmet Ali Uysal: 9 m hög klädnypa i trä som nyper i gräsmattan (Öbackaparken)
  'Skin 4': (g) => {
    const tilt = 0.12;
    part(g, new THREE.BoxGeometry(0.9, 9, 0.5), WOOD, -0.32, 4.2, 0, 0, 0, tilt);
    part(g, new THREE.BoxGeometry(0.9, 9, 0.5), WOOD, 0.32, 4.2, 0, 0, 0, -tilt);
    part(g, new THREE.TorusGeometry(0.45, 0.09, 6, 16), STEEL, 0, 4.8, 0, 0, Math.PI / 2, 0); // fjädern
  },
  // Ernst Nordin: polerade fyrkantsrör i rostfritt stål, diagonal komposition med fyra ben (norrsken)
  'Norra skenet': (g) => {
    for (let i = 0; i < 14; i++) {
      const L = 5 + ((i * 37) % 9) * 0.55, x = (i - 7) * 0.42;
      part(g, new THREE.BoxGeometry(0.22, L, 0.22), M('#e6eaee', { emissive: '#30363c' }), x, L * 0.42, (i % 3) * 0.3 - 0.3, 0, 0, -0.55 + (i % 4) * 0.04);
    }
    for (const [x, z] of [[-2.6, -0.8], [-2.2, 0.8], [2.2, -0.8], [2.6, 0.8]]) part(g, new THREE.BoxGeometry(0.2, 1.6, 0.2), STEEL, x, 0.8, z);
  },
  // Jaume Plensa: tre människofigurer av bokstäver i brons, kring träd (Umedalen/Öbacka)
  'Heart of trees': (g) => {
    const lattice = M('#4a3a2a', { wireframe: true });
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2, x = Math.sin(a) * 3.2, z = Math.cos(a) * 3.2;
      part(g, new THREE.CylinderGeometry(0.18, 0.25, 6, 6), M('#5b4331'), x, 3, z);
      part(g, new THREE.IcosahedronGeometry(1.6, 0), M('#4f8a45'), x, 6.2, z);
      const f = figure(g, 1.8, [lattice, lattice, lattice], x + Math.sin(a) * 0.55, z + Math.cos(a) * 0.55, a + Math.PI, true);
    }
  },
  // Florian Kynman: DNA-spiral, 4,4 m
  DNA: (g) => {
    for (let i = 0; i < 22; i++) {
      const y = 0.3 + i * 0.19, a = i * 0.5;
      part(g, new THREE.SphereGeometry(0.11, 8, 6), STEEL, Math.cos(a) * 0.55, y, Math.sin(a) * 0.55);
      part(g, new THREE.SphereGeometry(0.11, 8, 6), STEEL, -Math.cos(a) * 0.55, y, -Math.sin(a) * 0.55);
      if (i % 2 === 0) part(g, new THREE.BoxGeometry(1.1, 0.04, 0.04), M('#c9a227'), 0, y, 0, 0, -a, 0);
    }
  },
  // Mikael Åberg: pojke med cyklop, gröna stövlar och blå-röd mössa
  Hoppare: (g) => {
    const f = figure(g, 2.2, ['#2f7a3a', '#3b5b8f', '#e0b896']);
    part(f, new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M('#c0282d'), 0, 2.02, 0);
    part(f, new THREE.BoxGeometry(0.26, 0.1, 0.1), M('#7fc4e0'), 0, 1.98, -0.13);
  },
  // Cristos Gianakos: två kubiska stålfåtöljer vända mot varandra
  '2 x 3² Cube': (g) => {
    for (const s of [1, -1]) {
      const c = new THREE.Group(); c.position.z = s * 1.3; c.rotation.y = s > 0 ? 0 : Math.PI; g.add(c);
      part(c, new THREE.BoxGeometry(1.2, 0.5, 1.2), STEEL, 0, 0.25, 0);
      part(c, new THREE.BoxGeometry(1.2, 1.2, 0.15), STEEL, 0, 0.6, 0.53);
      part(c, new THREE.BoxGeometry(0.15, 0.8, 1.2), STEEL, -0.53, 0.4, 0); part(c, new THREE.BoxGeometry(0.15, 0.8, 1.2), STEEL, 0.53, 0.4, 0);
    }
  },
  // Takashi Naraha: stenar i block (granit)
  Mandala: (g) => { for (let i = 0; i < 9; i++) part(g, new THREE.BoxGeometry(0.9, 0.9, 0.9), GRANITE, ((i % 3) - 1) * 1.05, 0.45 + (i === 4 ? 0.9 : 0), (Math.floor(i / 3) - 1) * 1.05); },
  // Eva Marklund: världsdelarnas högsta bergstoppar
  Snökontinenter: (g) => { [[0, 2.6], [1.2, 1.9], [-1.1, 2.1], [0.4, 1.5], [-0.4, 1.7], [1.5, 1.2], [-1.6, 1.4]].forEach(([x, h], i) => { part(g, new THREE.ConeGeometry(0.55, h, 5), ROCK, x, h / 2, (i % 2) * 0.6 - 0.3); part(g, new THREE.ConeGeometry(0.2, h * 0.3, 5), M('#f2f2ee'), x, h * 0.85, (i % 2) * 0.6 - 0.3); }); },
  // Hiroshi Koyama: dörr i sten
  Door: (g) => { part(g, new THREE.BoxGeometry(0.5, 3, 0.6), ROCK, -0.9, 1.5, 0); part(g, new THREE.BoxGeometry(0.5, 3, 0.6), ROCK, 0.9, 1.5, 0); part(g, new THREE.BoxGeometry(2.3, 0.5, 0.6), ROCK, 0, 3.2, 0); },
  // Sigurður Guðmundsson: pil i sten
  Arrow: (g) => { part(g, new THREE.BoxGeometry(0.6, 0.5, 3), ROCK, 0, 0.25, 0.5); part(g, new THREE.ConeGeometry(0.8, 1.4, 3).rotateX(-Math.PI / 2), ROCK, 0, 0.3, -1.6, 0, 0, Math.PI / 6); },
  // Mikael Richter: uppvärmda betongsoffor
  'Laddningsplats för ljushuvuden': (g) => { for (const x of [-1.8, 0, 1.8]) { part(g, new THREE.BoxGeometry(1.5, 0.45, 0.7), CONCRETE, x, 0.22, 0); part(g, new THREE.BoxGeometry(1.5, 0.5, 0.2), CONCRETE, x, 0.7, 0.3); } },
  // Mariel Rosendahl: soffa i betong
  'Taket i mitt rum är stjärnorna': (g) => { part(g, new THREE.BoxGeometry(2.4, 0.45, 0.9), CONCRETE, 0, 0.22, 0); part(g, new THREE.BoxGeometry(2.4, 0.6, 0.25), CONCRETE, 0, 0.75, 0.33); part(g, new THREE.BoxGeometry(0.25, 0.7, 0.9), CONCRETE, -1.2, 0.35, 0); part(g, new THREE.BoxGeometry(0.25, 0.7, 0.9), CONCRETE, 1.2, 0.35, 0); },
  // Einar Höste: betongvägg 4 m hög, 34 m lång, med utbrytande plan
  'Utbrytande plan': (g) => { for (let i = 0; i < 9; i++) part(g, new THREE.BoxGeometry(3.6, 4 - (i % 3) * 0.6, 0.4 + (i % 2) * 0.4), CONCRETE, -15 + i * 3.8, 2 - (i % 3) * 0.3, (i % 2) * 0.3, 0, (i % 3 - 1) * 0.12, 0); },
  // Busshållplats som konstverk
  'Station of Being': (g) => { part(g, new THREE.BoxGeometry(4, 0.15, 1.8), M('#e8e2d2'), 0, 2.6, 0); part(g, new THREE.BoxGeometry(4, 2.5, 0.08), M('#a9c6d4', { transparent: true, opacity: 0.5 }), 0, 1.3, 0.85); part(g, new THREE.BoxGeometry(2.4, 0.45, 0.45), WOOD, 0, 0.45, 0.5); },
};

// ---- Detaljerade modeller, formade och färgsatta efter foton på Wikimedia Commons ----
// Varje modell returnerar verkets höjd (m), som styr var drönaren ställer sig.
const rnd = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// Vriden, tillspetsad "låga" eller "blad" (Grön eld)
function blade(h, w, twist, lean = 0) {
  const N = 28, S = 14, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, wt = w * (0.55 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.08))) * (1 - t * t * t) + 0.02;
    const a = twist * t, ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j < S; j++) {
      const u = (j / S) * Math.PI * 2, x = Math.cos(u) * wt, z = Math.sin(u) * wt * 0.28 * (1 + 0.6 * Math.cos(u * 2) * 0.2);
      pos.push(x * ca - z * sa + lean * t * t * h, t * h, x * sa + z * ca);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) {
    const a = i * S + j, b = i * S + ((j + 1) % S), c = a + S, d = b + S;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Sittande figur som kramar knäna (Heart of trees)
function seated(g, mat, x, z, ry) {
  const f = new THREE.Group(); f.position.set(x, 0, z); f.rotation.y = ry; g.add(f);
  part(f, new THREE.CylinderGeometry(0.26, 0.3, 0.75, 10), mat, 0, 0.55, 0.1, -0.35, 0, 0);     // rygg/bål, lutar fram
  part(f, new THREE.SphereGeometry(0.17, 12, 10), mat, 0, 1.02, -0.06);                          // huvud
  for (const s of [-1, 1]) {
    part(f, new THREE.CylinderGeometry(0.09, 0.1, 0.5, 8), mat, s * 0.13, 0.38, -0.2, -1.0, 0, 0);  // lår upp mot knät
    part(f, new THREE.CylinderGeometry(0.08, 0.07, 0.48, 8), mat, s * 0.13, 0.27, -0.42, 0.25, 0, 0); // underben ned
    part(f, new THREE.CylinderGeometry(0.055, 0.05, 0.5, 8), mat, s * 0.2, 0.62, -0.22, -1.25, 0, s * 0.25); // armar runt knäna
  }
  part(f, new THREE.BoxGeometry(0.42, 0.1, 0.3), mat, 0, 0.06, 0.05); // sittyta
  return f;
}
const TREE_BARK = M('#7a6a58'), TREE_LEAF = M('#86b04a');
function slimTree(g, x, z, h, r) {
  part(g, new THREE.CylinderGeometry(0.07, 0.12, h, 7), TREE_BARK, x, h / 2, z);
  for (let k = 0; k < 4; k++) part(g, new THREE.IcosahedronGeometry(r * (0.8 + rnd(x + k) * 0.4), 1), TREE_LEAF,
    x + (rnd(k + z) - 0.5) * r, h + (rnd(k * 3 + x) - 0.3) * r * 0.9, z + (rnd(k * 7 + z) - 0.5) * r);
}

Object.assign(MODELS, {
  // Sean Henry: naturalistisk, målad brons – mörkgrå jacka och byxor, bruna skor, står direkt på stenläggningen
  'Standing man': (g) => {
    const jacket = M('#3d4045'), pants = M('#33363b'), shoe = M('#5a4636'), skin = M('#b98b6e'), hair = M('#2a2420');
    for (const s of [-1, 1]) {
      part(g, new THREE.BoxGeometry(0.17, 0.1, 0.3), shoe, s * 0.12, 0.05, -0.04);
      part(g, new THREE.CylinderGeometry(0.1, 0.09, 0.9, 10), pants, s * 0.12, 0.55, 0);
      part(g, new THREE.CylinderGeometry(0.075, 0.07, 0.62, 8), jacket, s * 0.3, 1.32, 0, 0, 0, s * 0.06);
      part(g, new THREE.SphereGeometry(0.06, 8, 6), skin, s * 0.32, 0.98, 0);
    }
    part(g, new THREE.CylinderGeometry(0.24, 0.21, 0.72, 12).scale(1, 1, 0.62), jacket, 0, 1.33, 0);   // jacka, bål
    part(g, new THREE.CylinderGeometry(0.11, 0.13, 0.14, 10), jacket, 0, 1.73, 0);                       // uppfälld krage
    part(g, new THREE.SphereGeometry(0.12, 14, 12).scale(0.88, 1.1, 0.95), skin, 0, 1.87, 0);
    part(g, new THREE.SphereGeometry(0.123, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), hair, 0, 1.9, 0.01);
    return 2;
  },
  // Vicke Lindstrand 1970: två vridna, 9 m höga lågor av grönt glas i en planteringsbädd
  'Grön eld': (g) => {
    const glass = M('#2f9a3e', { transparent: true, opacity: 0.86, emissive: '#0f4a16' });
    part(g, new THREE.CylinderGeometry(2.6, 2.8, 0.35, 20), M('#5d7a3a'), 0, 0.17, 0); // planteringen
    part(g, blade(8.4, 0.75, 1.1, -0.04), glass, -0.55, 0.35, 0);
    part(g, blade(9.2, 0.7, -1.3, 0.05), glass, 0.55, 0.35, 0.1);
    return 9.3;
  },
  // Mehmet Ali Uysal: 9 m hög klädnypa i ljust trä som nyper i en gräskulle
  'Skin 4': (g) => {
    const wood = M('#d9c49b'), grass = M('#5f8f3a');
    part(g, new THREE.SphereGeometry(6, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 0.75), grass, 0, -0.1, 0); // kullen
    for (const s of [-1, 1]) {
      // skänklar: smala i toppen, breda i mitten, spetsiga ned i kullen
      part(g, new THREE.BoxGeometry(0.75, 4.2, 0.62), wood, s * 0.42, 6.6, 0, 0, 0, s * -0.05);
      part(g, new THREE.BoxGeometry(0.9, 4.4, 0.62), wood, s * 0.52, 2.6, 0, 0, 0, s * 0.11);
    }
    part(g, new THREE.CylinderGeometry(0.42, 0.42, 0.7, 20).rotateX(Math.PI / 2), wood, 0, 4.6, 0);
    part(g, new THREE.CylinderGeometry(0.2, 0.2, 0.72, 16).rotateX(Math.PI / 2), M('#2a2a2a'), 0, 4.6, 0); // fjäderhålet
    return 9;
  },
  // Ernst Nordin 1969: ett "moln" av polerade fyrkantsrör i rostfritt stål på fyra långa sneda ben
  'Norra skenet': (g) => {
    const steel = M('#e3e7ea', { emissive: '#3a4046' }), shade = M('#b8bec4');
    const cl = new THREE.Group(); cl.position.set(0, 6.2, 0); cl.rotation.z = -0.12; g.add(cl);
    for (let i = 0; i < 420; i++) {
      const u = rnd(i) * 2 - 1, v = rnd(i + 500) * 2 - 1, w = rnd(i + 900) * 2 - 1;
      if (u * u + v * v + w * w > 1) continue;
      const L = 0.6 + rnd(i + 77) * 1.6;
      part(cl, new THREE.BoxGeometry(0.3, L, 0.3), i % 4 ? steel : shade, u * 3.0, v * 2.3 + u * 0.5, w * 2.2);
    }
    for (const [x, z, rz, rx] of [[-1.6, -0.7, 0.18, 0.1], [-0.4, 0.8, 0.05, -0.12], [0.9, -0.6, -0.08, 0.1], [1.8, 0.6, -0.2, -0.1]])
      part(g, new THREE.BoxGeometry(0.3, 6, 0.3), steel, x, 3, z, rx, 0, rz);
    for (const [x, z] of [[-2.1, -1], [-0.6, 1.2], [1.3, -0.9], [2.3, 0.9]]) part(g, new THREE.BoxGeometry(0.9, 0.08, 0.9), CONCRETE, x * 0.85, 0.04, z * 0.75);
    return 9;
  },
  // Jaume Plensa 2007: tre sittande bronsfigurer som kramar knäna, var och en vid foten av ett ungt träd
  'Heart of trees': (g) => {
    const br = M('#4b4540');
    [[0, 0, 0.3], [-6.5, 3.5, 1.9], [5.5, 4, -2.2]].forEach(([x, z, ry], k) => {
      seated(g, br, x, z, ry);
      slimTree(g, x - Math.sin(ry) * 0.45, z - Math.cos(ry) * 0.45, 5.5 + k * 0.6, 1.1);
    });
    return 2.5;
  },
  // Cristos Gianakos: två rostiga cortenstålkuber med urtag för sits, vända mot varandra
  '2 x 3² Cube': (g) => {
    const cor = M('#7e4128');
    for (const s of [1, -1]) {
      const c = new THREE.Group(); c.position.set(s * 2.4, 0, s * 0.6); c.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2; g.add(c);
      part(c, new THREE.BoxGeometry(1.3, 0.55, 1.3), cor, 0, 0.275, 0);
      part(c, new THREE.BoxGeometry(1.3, 0.75, 0.42), cor, 0, 0.925, 0.44);
      part(c, new THREE.BoxGeometry(0.28, 0.75, 0.9), cor, -0.51, 0.925, -0.2); part(c, new THREE.BoxGeometry(0.28, 0.75, 0.9), cor, 0.51, 0.925, -0.2);
    }
    return 1.3;
  },
  // Döbelnmonumentet 1867: grå sten – sockel, smalare postament med medaljong och spetsgavel
  Döbelnmonumentet: (g) => {
    const st = M('#8f979c'), dk = M('#6c7479');
    part(g, new THREE.BoxGeometry(2.2, 1.4, 2.2), st, 0, 0.7, 0);
    part(g, new THREE.BoxGeometry(2.4, 0.15, 2.4), dk, 0, 1.45, 0);
    part(g, new THREE.BoxGeometry(1.4, 2.2, 1.4), st, 0, 2.6, 0);
    part(g, new THREE.BoxGeometry(1.6, 0.18, 1.6), dk, 0, 3.75, 0);
    part(g, new THREE.ConeGeometry(1.05, 0.7, 4).rotateY(Math.PI / 4), st, 0, 4.2, 0);
    for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const m = part(g, new THREE.CylinderGeometry(0.42, 0.42, 0.08, 20).rotateX(Math.PI / 2), M('#5e7a86'), Math.sin(r) * 0.72, 2.95, Math.cos(r) * 0.72);
      m.rotation.y = r;
    }
    return 4.6;
  },
  // Stig Lindberg: grönpatinerad fontän – pelare med blad och skålar, en fågel överst, i en bassäng
  Fontänskulptur: (g) => {
    const pat = M('#5f8b72'), water = M('#6fa8c4', { transparent: true, opacity: 0.8 });
    part(g, new THREE.CylinderGeometry(4, 4.1, 0.5, 28), M('#9b9890'), 0, 0.25, 0);
    part(g, new THREE.CylinderGeometry(3.7, 3.7, 0.08, 28), water, 0, 0.48, 0);
    [[0, 0, 4.4], [-1.5, 0.3, 3.2], [1.5, -0.2, 3.5], [-0.6, 1.3, 2.6], [0.9, 1.1, 2.4], [0.3, -1.3, 2.8]].forEach(([x, z, h], i) => {
      part(g, new THREE.BoxGeometry(0.5, h, 0.5), pat, x, 0.5 + h / 2, z, 0, i, 0);
      part(g, new THREE.CylinderGeometry(0.7, 0.25, 0.5, 6), pat, x, 0.5 + h + 0.1, z, 0, i, 0);            // skål
      part(g, new THREE.BoxGeometry(0.9, 0.06, 0.45), pat, x + 0.35, 0.5 + h * 0.6, z, 0, i * 0.7, 0.5);    // blad
    });
    const bird = new THREE.Group(); bird.position.set(0, 5.6, 0); g.add(bird);
    part(bird, new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), pat, 0, -0.3, 0);
    part(bird, new THREE.SphereGeometry(0.22, 10, 8).scale(1.4, 0.8, 0.7), pat, 0, 0.1, 0);
    part(bird, new THREE.ConeGeometry(0.15, 0.5, 6).rotateZ(-1.2), pat, 0.3, 0.35, 0);
    part(bird, new THREE.BoxGeometry(0.4, 0.05, 0.3), pat, -0.35, 0.2, 0, 0, 0, 0.6);
    return 6;
  },
  // Lev!: lång, svängd vägg av grönskimrande glas längs uppfarten mot Järnvägstorget
  'Lev!': (g) => {
    const glass = M('#8fc7b3', { transparent: true, opacity: 0.72, emissive: '#183a30', side: THREE.DoubleSide });
    const geo = new THREE.CylinderGeometry(22, 22, 3.6, 40, 1, true, -0.7, 1.4);
    part(g, geo, glass, 0, 1.8, -22);
    part(g, new THREE.CylinderGeometry(22.1, 22.1, 0.3, 40, 1, true, -0.7, 1.4), M('#5a5f63', { side: THREE.DoubleSide }), 0, 0.15, -22);
    return 3.6;
  },
  // Väsen: bronsrelief, en fjäderlik, spretig gestalt på en husvägg
  Väsen: (g) => {
    const br = M('#5a4532');
    part(g, new THREE.BoxGeometry(2.6, 3.4, 0.06), M('#cbbfae'), 0, 1.7, -0.12);
    for (let i = 0; i < 11; i++) {
      const a = -1.2 + i * 0.26 + (rnd(i) - 0.5) * 0.3, L = 0.8 + rnd(i + 9) * 1.1;
      part(g, new THREE.CylinderGeometry(0.03, 0.09, L, 6), br, Math.sin(a) * L * 0.4, 1.8 + Math.cos(a) * L * 0.4 * (i % 2 ? 1 : -1), 0.03, 0, 0, -a + (i % 2 ? 0 : Math.PI));
    }
    part(g, new THREE.SphereGeometry(0.35, 10, 8).scale(1.4, 1, 0.4), br, 0.1, 2, 0.05);
    return 3.4;
  },
  // Apollon (350-årsjubileet): rödbrun bronsfigur med kikare och fågel på granitsockel
  'Apollon 350': (g) => {
    const br = M('#6e4b38'), skin = br;
    part(g, new THREE.BoxGeometry(1.2, 0.35, 1.2), M('#5b5552'), 0, 0.17, 0);
    part(g, new THREE.BoxGeometry(0.8, 0.15, 0.6), br, 0, 0.42, 0);
    const f = figure(g, 1.85, [br, br, skin]); f.position.y = 0.5;
    part(g, new THREE.CylinderGeometry(0.07, 0.09, 1.6, 8), br, -0.42, 1.25, -0.1, 0, 0, -0.18);          // kikaren
    part(g, new THREE.ConeGeometry(0.4, 0.9, 8), br, 0.05, 1.05, 0.02);                                  // draperi
    part(g, new THREE.SphereGeometry(0.09, 8, 6).scale(1.5, 1, 1), br, 0.3, 1.82, 0);                    // fågeln
    return 2.4;
  },
  // Delad kontinuitet: böjda, sammanflätade band i aluminium på smala ben
  'Delad kontinuitet': (g) => {
    const al = M('#c3c8cc', { side: THREE.DoubleSide });
    part(g, new THREE.TorusGeometry(0.75, 0.2, 4, 40).scale(1.3, 1, 0.12), al, -0.8, 1.35, 0, 0, 0.2, 0.25);
    part(g, new THREE.TorusGeometry(0.62, 0.17, 4, 40).scale(1.1, 1, 0.12), al, 0.7, 1.45, 0.1, 0, -0.35, -0.3);
    part(g, new THREE.TorusGeometry(0.4, 0.12, 4, 32).scale(1, 1, 0.12), al, 0.05, 1.2, 0.05, 1.2, 0, 0);
    for (const x of [-1, 0.4, 1.2]) part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), al, x, 0.45, 0);
    return 2.2;
  },
  // Delarna och helheten: sex smala, rostbruna stålskivor med vita, sneda toppar på en gräskulle
  'Delarna och helheten': (g) => {
    const cor = M('#7a3020'), white = M('#eeeeea');
    part(g, new THREE.SphereGeometry(5, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.18, 0.7), M('#6b9440'), 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const h = 3.2 + (i % 3) * 0.5 + (i > 2 ? 0.3 : 0), x = -1 + i * 0.42, z = (i % 2) * 0.35;
      part(g, new THREE.BoxGeometry(0.34, h, 0.6), cor, x, 0.6 + h / 2, z);
      part(g, new THREE.BoxGeometry(0.36, 0.14, 0.75), white, x, 0.6 + h + 0.05, z, 0.45, 0, 0);
    }
    return 4.8;
  },
  // Laddningsplats för ljushuvuden: svängda betongbänkar med lysande ringar ("glorior") på stänger
  'Laddningsplats för ljushuvuden': (g) => {
    const halo = M('#fff3cf', { emissive: '#ffe9a8' });
    [[-1.3, 0.8, Math.PI + 0.5], [2.2, -5, Math.PI - 0.3], [4.6, -6.5, Math.PI - 0.3]].forEach(([x, z, ry]) => {
      const b = new THREE.Group(); b.position.set(x, 0, z); b.rotation.y = ry; g.add(b);
      part(b, new THREE.BoxGeometry(1.8, 0.45, 0.7), CONCRETE, 0, 0.3, 0);
      part(b, new THREE.CylinderGeometry(1.2, 1.2, 0.5, 16, 1, true, -0.75, 1.5).scale(1, 1, 0.35), CONCRETE, 0, 0.8, -0.05);
      for (const s of [-0.45, 0.45]) {
        part(b, new THREE.CylinderGeometry(0.02, 0.02, 1.4, 6), STEEL, s, 1.25, 0.25);
        part(b, new THREE.TorusGeometry(0.22, 0.05, 8, 20), halo, s, 2.0, 0.25, -0.5, 0, 0);
      }
    });
    return 2.2;
  },
  // Byst över Gustav Rosén: ljus granit på rödaktigt granitpostament med inskriftstavla
  'Gustav Rosén': (g) => {
    part(g, new THREE.BoxGeometry(0.75, 1.5, 0.7), M('#a07a72'), 0, 0.75, 0);
    part(g, new THREE.BoxGeometry(0.6, 0.35, 0.03), M('#4a4a48'), 0, 1.15, -0.36);
    part(g, new THREE.BoxGeometry(0.72, 0.45, 0.45), M('#a8a49c'), 0, 1.72, 0);
    part(g, new THREE.CylinderGeometry(0.12, 0.15, 0.2, 10), M('#a8a49c'), 0, 2.02, 0);
    part(g, new THREE.SphereGeometry(0.2, 14, 12).scale(0.85, 1.1, 0.95), M('#a8a49c'), 0, 2.28, 0);
    return 2.5;
  },
  // Najad (1946): liggande kvinnofigur, rödbrun, på stenpostament ute i en damm
  Najad: (g) => {
    const br = M('#8b6a52');
    part(g, new THREE.BoxGeometry(1.0, 0.9, 0.8), M('#7d746a'), 0, 0.45, 0);
    part(g, new THREE.BoxGeometry(0.7, 0.3, 0.5), M('#7d746a'), 0, 1.05, 0);
    const f = new THREE.Group(); f.position.y = 1.2; g.add(f);
    part(f, new THREE.CylinderGeometry(0.15, 0.18, 0.55, 10), br, 0.25, 0.3, 0, 0, 0, 0.35);      // bål, lutad
    part(f, new THREE.SphereGeometry(0.11, 10, 8), br, 0.38, 0.65, 0);
    part(f, new THREE.CylinderGeometry(0.03, 0.04, 0.4, 6), br, 0.32, 0.8, 0, 0, 0, -0.6);          // armen över huvudet
    for (const z of [-0.08, 0.08]) part(f, new THREE.CylinderGeometry(0.07, 0.05, 1.0, 8), br, -0.35, 0.08, z, 0, 0, 1.45);
    return 2;
  },
  // Eris i Sweden Solar System: liten grå betongkula med ett ringspår och en djup krater, på en vit cylinder
  '(136199) Eris': (g) => {
    part(g, new THREE.CylinderGeometry(0.2, 0.2, 0.9, 16), M('#efefef'), 0, 0.45, 0);
    part(g, new THREE.SphereGeometry(0.35, 20, 14), M('#7c7e78'), 0, 1.2, 0);
    part(g, new THREE.TorusGeometry(0.352, 0.012, 4, 32), M('#2b2b2b'), 0, 1.2, 0, 0.5, 0.8, 0);
    part(g, new THREE.CylinderGeometry(0.12, 0.12, 0.05, 16).rotateX(Math.PI / 2), M('#1e1e1e'), -0.12, 1.28, -0.31);
    return 1.6;
  },
});


// ---- Mer detaljerade allmänna former för verk utan egen modell ----
// (efter typ, material och namn – stiliserade, inte kopior av verken)
const hashStr = (t) => { let h = 2166136261; for (const ch of t || '') h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const cap = (r, l, mat) => new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 4, 10), mat);
// Profilerad sockel: fot, skaft och täckplatta (h = total höjd)
function plinth(g, w, h, mat = GRANITE) {
  part(g, new THREE.BoxGeometry(w + 0.3, 0.18, w + 0.3), mat, 0, 0.09, 0);
  part(g, new THREE.BoxGeometry(w + 0.14, 0.1, w + 0.14), mat, 0, 0.23, 0);
  part(g, new THREE.BoxGeometry(w, h - 0.48, w), mat, 0, 0.28 + (h - 0.48) / 2, 0);
  part(g, new THREE.BoxGeometry(w + 0.16, 0.08, w + 0.16), mat, 0, h - 0.16, 0);
  part(g, new THREE.BoxGeometry(w + 0.24, 0.12, w + 0.24), mat, 0, h - 0.06, 0);
  return h;
}
// Figur av rundade volymer. pose: 'stand' | 'stride' | 'arms' (armarna uppåt) | 'lean' (mot vinden)
function body(g, h, mat, y0 = 0, pose = 'stand', x = 0, z = 0, ry = 0) {
  const f = new THREE.Group(); f.position.set(x, y0, z); f.rotation.y = ry; g.add(f);
  const k = h / 1.8, add = (m, px, py, pz, rx = 0, rz = 0) => { m.position.set(px * k, py * k, pz * k); m.rotation.set(rx, 0, rz); m.scale.setScalar(k); f.add(m); return m; };
  const st = pose === 'stride' ? 0.25 : 0;
  for (const sd of [-1, 1]) {
    add(cap(0.075, 0.36, mat), sd * 0.1, 0.72, sd * st * 0.12, sd * st);        // lår
    add(cap(0.06, 0.36, mat), sd * 0.1, 0.3, sd * st * 0.2, sd * st * 0.6);     // underben
    add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.24), mat), sd * 0.1, 0.04, 0.05 + sd * st * 0.25);
    const up = pose === 'arms';
    add(cap(0.05, 0.27, mat), sd * (up ? 0.27 : 0.25), up ? 1.58 : 1.28, 0, 0, sd * (up ? 2.6 : 0.12));
    add(cap(0.045, 0.25, mat), sd * (up ? 0.36 : 0.28), up ? 1.86 : 1.0, up ? 0 : 0.03, up ? 0 : -0.15, sd * (up ? 2.9 : 0.05));
  }
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.62, 12), mat), 0, 1.2, 0);   // bål
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.18, 12), mat), 0, 0.88, 0);  // höft
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), mat), 0, 1.55, 0);  // hals
  add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), mat), 0, 1.68, 0.01).scale.set(0.9 * k, 1.12 * k, k);
  if (pose === 'lean') f.rotation.x = -0.22;
  return f;
}
function bust(g, mat, y0) {
  const f = new THREE.Group(); f.position.y = y0; g.add(f);
  part(f, new THREE.CylinderGeometry(0.16, 0.2, 0.14, 14), GRANITE, 0, 0.07, 0);
  const sh = part(f, new THREE.SphereGeometry(0.34, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat, 0, 0.16, 0); sh.scale.set(1.15, 0.75, 0.6);
  part(f, new THREE.CylinderGeometry(0.33, 0.3, 0.16, 18), mat, 0, 0.18, 0).scale.set(1.15, 1, 0.6);
  part(f, new THREE.CylinderGeometry(0.075, 0.09, 0.16, 10), mat, 0, 0.42, 0);
  part(f, new THREE.SphereGeometry(0.15, 20, 16), mat, 0, 0.6, 0.01).scale.set(0.86, 1.15, 0.98);
  part(f, new THREE.ConeGeometry(0.03, 0.07, 6), mat, 0, 0.6, 0.16, Math.PI / 2);          // näsa
  part(f, new THREE.SphereGeometry(0.155, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2.2), mat, 0, 0.63, -0.01).scale.set(0.9, 0.8, 1.02); // hår
  return y0 + 0.78;
}
// Plakett med namn och konstnär (canvas), på ett lågt stativ framför verket
function plaque(a) {
  const cv = Object.assign(document.createElement('canvas'), { width: 512, height: 256 }), c = cv.getContext('2d');
  c.fillStyle = '#2b2a27'; c.fillRect(0, 0, 512, 256);
  c.strokeStyle = '#a8946a'; c.lineWidth = 6; c.strokeRect(10, 10, 492, 236);
  c.fillStyle = '#efe6cf'; c.textAlign = 'center';
  let fs = 54; c.font = `700 ${fs}px Georgia, serif`;
  while (c.measureText(a.n).width > 460 && fs > 22) { fs -= 2; c.font = `700 ${fs}px Georgia, serif`; }
  c.fillText(a.n, 256, 110);
  c.font = '400 34px Georgia, serif'; c.fillStyle = '#cbbd9a';
  c.fillText([a.a, a.y].filter(Boolean).join(', ').slice(0, 40), 256, 175);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const p = new THREE.Group();
  part(p, new THREE.CylinderGeometry(0.03, 0.03, 0.75, 6), M('#2b2d2f'), 0, 0.37, 0);
  part(p, new THREE.PlaneGeometry(0.6, 0.3), new THREE.MeshLambertMaterial({ map: t }), 0, 0.82, 0.01, -0.6);
  part(p, new THREE.BoxGeometry(0.64, 0.34, 0.02), M('#2b2d2f'), 0, 0.82, -0.005, -0.6);
  return p;
}
// Väggverk: procedurell bild efter typ (mosaik, kakel, väggmålning, relief i brons)
function wallArt(a) {
  const W = 512, H = 352, cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), c = cv.getContext('2d');
  const r0 = hashStr(a.n), pal = [['#d9a441', '#2f6f8f', '#c8452f', '#e9e2cf', '#3b8a5a'], ['#e7c04a', '#1f4e79', '#8f3b6b', '#f2efe6', '#4aa39a'], ['#b84a2e', '#e8d7b0', '#3b5f3f', '#2b3d5c', '#d98a3a']][Math.floor(r0 * 3)];
  let rs = r0 * 1000; const R = () => { rs = (rs * 9301 + 49297) % 233280; return rs / 233280; };
  if (/relief/.test(a.t)) {
    c.fillStyle = '#6b4a2e'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) { const x = R() * W, y = R() * H, w = 20 + R() * 90, h = 20 + R() * 90; c.fillStyle = 'rgba(255,220,170,0.18)'; c.fillRect(x, y, w, 4); c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x, y + h, w, 5); c.fillStyle = 'rgba(140,100,60,0.5)'; c.fillRect(x, y + 4, w, h - 4); }
  } else if (/mosaik|kakel/.test(a.t)) {
    const n = /kakel/.test(a.t) ? 16 : 6;
    for (let y = 0; y < H; y += n) for (let x = 0; x < W; x += n) {
      const fx = x / W, fy = y / H, band = Math.floor((Math.sin(fx * 6 + r0 * 9) + Math.cos(fy * 5 + fx * 3)) * 1.3 + 2.6);
      c.fillStyle = pal[Math.abs(band + (R() < 0.12 ? 1 : 0)) % pal.length]; c.fillRect(x, y, n - 1, n - 1);
    }
  } else {
    c.fillStyle = pal[3]; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 14; i++) { c.fillStyle = pal[i % 5]; c.globalAlpha = 0.85; c.beginPath(); c.ellipse(R() * W, R() * H, 30 + R() * 140, 20 + R() * 90, R() * 3, 0, 7); c.fill(); }
    c.globalAlpha = 1; c.strokeStyle = '#1d1d1d'; c.lineWidth = 6;
    for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(R() * W, R() * H); c.bezierCurveTo(R() * W, R() * H, R() * W, R() * H, R() * W, R() * H); c.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const g = new THREE.Group();
  part(g, new THREE.BoxGeometry(3.6, 2.6, 0.3), M('#b9b3a8'), 0, 1.6, -0.12);
  part(g, new THREE.PlaneGeometry(3.3, 2.27), new THREE.MeshLambertMaterial({ map: t }), 0, 1.6, 0.035);
  part(g, new THREE.BoxGeometry(3.7, 0.12, 0.4), M('#8f8a80'), 0, 2.96, -0.1);
  return g;
}
const MATS = { bronze: M('#6b4a2e'), patina: M('#5f8a76'), steel: M('#c9ced3'), alu: M('#d7dadd'), iron: M('#4b4643'), stone: M('#8d8a84'), wood: M('#9a7148'), glass: M('#8fc9b8', { transparent: true, opacity: 0.55 }), concrete: M('#b3afa6'), white: M('#ecebe6') };
function matFor(m) {
  m = m || '';
  if (/koppar/.test(m)) return MATS.patina;
  if (/brons/.test(m)) return MATS.bronze;
  if (/aluminium/.test(m)) return MATS.alu;
  if (/rostfritt|stål/.test(m)) return MATS.steel;
  if (/järn/.test(m)) return MATS.iron;
  if (/granit|sten/.test(m)) return MATS.stone;
  if (/trä/.test(m)) return MATS.wood;
  if (/glas/.test(m)) return MATS.glass;
  if (/betong/.test(m)) return MATS.concrete;
  return MATS.white;
}
// Abstrakt skulptur efter material: brons/sten = mjuka former, metall = geometri, glas = skivor
function abstract(g, a, mat, y0, h) {
  const v = hashStr(a.n);
  if (mat === MATS.glass) {
    for (let i = 0; i < 7; i++) part(g, new THREE.BoxGeometry(0.9 - i * 0.06, h * (0.5 + 0.5 * Math.sin(i * 0.9 + v * 6) ** 2), 0.05), mat, 0, y0 + h * 0.35, (i - 3) * 0.18, 0, (i - 3) * 0.1, 0);
  } else if (mat === MATS.steel || mat === MATS.alu || mat === MATS.iron) {
    if (v < 0.5) { for (let i = 0; i < 3; i++) part(g, new THREE.TorusGeometry(h * 0.3, 0.05 * h / 2.6 + 0.03, 10, 48), mat, 0, y0 + h * 0.45, 0, i * 1.05, i * 0.7, 0); }
    else { const n = 9; for (let i = 0; i < n; i++) part(g, new THREE.BoxGeometry(0.16, h / n * 1.05, 1.0), mat, 0, y0 + (i + 0.5) * h / n, 0, 0, i * 0.2, 0); }
  } else if (mat === MATS.stone || mat === MATS.concrete) {
    const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector2(0.05 + 0.55 * Math.sin(Math.PI * t) * (0.75 + 0.25 * Math.sin(t * 7 + v * 9)), t * h)); }
    part(g, new THREE.LatheGeometry(pts, 24), mat, 0, y0, 0).scale.set(1, 1, 0.7);
    part(g, new THREE.TorusGeometry(0.18, 0.06, 8, 20), M('#3f3d3a'), 0, y0 + h * 0.6, 0.38 * 0.7, 0, 0, 0);
  } else {
    const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(new THREE.Vector2(0.06 + 0.4 * Math.sin(Math.PI * t * 0.9 + 0.2) * (1 + 0.35 * Math.sin(t * 11 + v * 7)), t * h)); }
    const m = part(g, new THREE.LatheGeometry(pts, 28), mat, 0, y0, 0); m.rotation.z = 0.08; m.scale.set(1, 1, 0.6);
  }
  return y0 + h;
}
// Namngivna verk som saknar egen modell men där motivet är känt till typen
const NAMED = {
  'Tellus': (g) => { plinth(g, 1.1, 0.9); part(g, new THREE.SphereGeometry(0.85, 32, 24), MATS.stone, 0, 1.75, 0); part(g, new THREE.TorusGeometry(0.86, 0.04, 8, 48), MATS.patina, 0, 1.75, 0, Math.PI / 2 - 0.4, 0, 0.2); return 2.6; },
  'Ask och Embla': (g) => { plinth(g, 1.6, 0.4); body(g, 2.0, MATS.wood, 0.4, 'stand', -0.3, 0, 0.3); body(g, 1.9, MATS.wood, 0.4, 'arms', 0.3, 0, -0.3); return 2.6; },
  'Man- häst- vagn': (g) => {
    const m = MATS.bronze, horse = new THREE.Group(); horse.position.set(0, 0, 0.6); g.add(horse);
    part(horse, new THREE.CapsuleGeometry(0.32, 1.1, 4, 12), m, 0, 1.2, 0, Math.PI / 2);
    part(horse, new THREE.CapsuleGeometry(0.14, 0.55, 4, 10), m, 0, 1.6, 0.75, -0.7);
    part(horse, new THREE.CapsuleGeometry(0.12, 0.38, 4, 10), m, 0, 1.75, 1.05, 0.9);
    for (const x of [-0.18, 0.18]) for (const z of [-0.5, 0.5]) part(horse, new THREE.CapsuleGeometry(0.06, 0.8, 4, 8), m, x, 0.5, z);
    part(g, new THREE.BoxGeometry(1.1, 0.4, 1.3), m, 0, 0.75, -1.1); for (const x of [-0.6, 0.6]) part(g, new THREE.TorusGeometry(0.4, 0.05, 6, 20), m, x, 0.45, -1.1, 0, Math.PI / 2, 0);
    body(g, 1.75, m, 0, 'stride', 0.75, 0.9, 0); return 2.2;
  },
  'Flower': (g) => { part(g, new THREE.CylinderGeometry(0.12, 0.2, 1.2, 10), MATS.stone, 0, 0.6, 0); for (let i = 0; i < 6; i++) part(g, new THREE.SphereGeometry(0.45, 14, 10), MATS.stone, Math.sin(i) * 0.4, 1.35, Math.cos(i) * 0.4, 0, i, 0).scale.set(0.5, 0.18, 1); part(g, new THREE.SphereGeometry(0.2, 14, 10), M('#a59f93'), 0, 1.4, 0); return 1.6; },
  '3D π': (g) => { const pts = []; for (let i = 0; i < 120; i++) { const t = i / 119; pts.push(new THREE.Vector3(Math.cos(t * 18) * (0.9 - t * 0.5), t * 3, Math.sin(t * 18) * (0.9 - t * 0.5))); } part(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 240, 0.07, 8), MATS.alu, 0, 0.3, 0); plinth(g, 0.9, 0.3); return 3.3; },
  'Measurement of Time': (g) => { plinth(g, 1.4, 0.35); for (let i = 0; i < 9; i++) part(g, new THREE.BoxGeometry(1.1, 0.4 + i * 0.22, 0.04), MATS.glass, 0, 0.35 + (0.4 + i * 0.22) / 2, -0.6 + i * 0.15); return 2.6; },
  'Karyatid': (g) => { plinth(g, 0.8, 0.4); body(g, 2.1, MATS.wood, 0.4); part(g, new THREE.BoxGeometry(0.8, 0.25, 0.8), MATS.wood, 0, 2.6, 0); return 2.85; },
  'Gestalt i storm': (g) => { plinth(g, 0.9, 1.0); body(g, 1.9, MATS.bronze, 1.0, 'lean'); return 2.9; },
  'Solglädje': (g) => { plinth(g, 0.8, 0.7); body(g, 1.5, MATS.bronze, 0.7, 'arms'); return 2.4; },
  'Jägmästaren': (g) => { plinth(g, 1.2, 0.8); body(g, 1.85, MATS.bronze, 0.8, 'stride', -0.15, 0); const d = new THREE.Group(); d.position.set(0.45, 0.8, 0.1); g.add(d); part(d, new THREE.CapsuleGeometry(0.12, 0.45, 4, 10), MATS.bronze, 0, 0.35, 0, Math.PI / 2); part(d, new THREE.SphereGeometry(0.11, 12, 10), MATS.bronze, 0, 0.55, 0.35); for (const z of [-0.2, 0.2]) part(d, new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), MATS.bronze, 0, 0.15, z); return 2.7; },
  'Goja': (g) => { plinth(g, 0.9, 0.6); body(g, 1.7, MATS.bronze, 0.6, 'stand'); return 2.3; },
  'Julia': (g) => { plinth(g, 1.0, 0.3); const h = part(g, new THREE.SphereGeometry(0.9, 28, 22), MATS.iron, 0, 2.0, 0); h.scale.set(0.75, 1.5, 0.9); return 3.4; },
  'I want to be heard, I want to be found': (g) => { plinth(g, 0.9, 0.5); body(g, 1.75, MATS.bronze, 0.5, 'arms'); return 2.4; },
  'Odelman': (g) => { plinth(g, 1.0, 0.5); body(g, 1.9, MATS.stone, 0.5); return 2.4; },
};

function marker(a) {
  const g = new THREE.Group();
  const special = MODELS[a.n];
  if (special) {
    a.mh = special(g) || 3;
    const b = new THREE.Box3().setFromObject(g); // verkets utbredning, så att drönaren inte ställer sig i det
    a.mr = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z);
    const p = plaque(a); p.position.set(Math.min(a.mr + 0.6, 6), 0, Math.min(a.mr * 0.5 + 0.8, 4)); g.add(p);
    g.position.set(a.x, gy(a.x, a.z), a.z); return g;
  }
  if (NAMED[a.n]) {
    a.mh = NAMED[a.n](g);
  } else if (/väggmålning|mosaik|kakelverk|relief/.test(a.t)) {
    g.add(wallArt(a)); a.mh = 2.8;
  } else if (a.k === 'bust' || /byst/.test(a.t)) {
    plinth(g, 0.75, 1.6); a.mh = bust(g, matFor(a.m || 'brons'), 1.6);
  } else if (/staty/.test(a.t)) {
    plinth(g, 1.0, 1.2); body(g, Math.min(3, a.h || 2.1), matFor(a.m || 'brons'), 1.2, hashStr(a.n) < 0.5 ? 'stand' : 'stride'); a.mh = 1.2 + Math.min(3, a.h || 2.1);
  } else if (/minnes|monument/.test(a.t)) {
    const st = matFor(/brons/.test(a.m) ? 'granit' : a.m || 'granit');
    part(g, new THREE.BoxGeometry(2.2, 0.25, 1.4), GRANITE, 0, 0.12, 0);
    part(g, new THREE.BoxGeometry(1.3, 1.8, 0.4), st, 0, 1.15, 0);
    part(g, new THREE.CylinderGeometry(0.65, 0.65, 0.4, 24), st, 0, 2.05, 0, Math.PI / 2);
    part(g, new THREE.BoxGeometry(0.8, 0.5, 0.03), MATS.bronze, 0, 1.3, 0.215);
    a.mh = 2.5;
  } else {
    const h0 = Math.min(5, a.h || 2.4), base = h0 > 3 ? 0.3 : 0.6;
    part(g, new THREE.CylinderGeometry(0.75, 0.8, base, 24), GRANITE, 0, base / 2, 0);
    a.mh = abstract(g, a, matFor(a.m), base, h0);
  }
  { const b = new THREE.Box3().setFromObject(g); a.mr = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z); }
  if (!(/väggmålning|mosaik|kakelverk/.test(a.t))) { const p = plaque(a); p.position.set(Math.min(a.mr + 0.5, 4), 0, Math.min(a.mr * 0.5 + 0.8, 3)); g.add(p); }
  g.position.set(a.x, gy(a.x, a.z), a.z);
  return g;
}

// Vyn i varje foto, avläst ur bilden och kartan:
//   b    kompassriktning från verket till fotografen (skuggor, hus och älv i bakgrunden, ev. GPS)
//   fov  fotots lodräta bildvinkel (ur brännvidden i EXIF)
//   t, f verkets över- och underkant i bilden (0 = överst, 1 = nederst), u = mitten i sidled
//   h    horisontens höjd i bilden
//   d    avstånd i meter när det inte kan räknas ur storleken; r = extra vridning av modellen
//   wall = sitter på husväggen (b räknas ur väggen); y0, hh = verkets höjd över marken och storlek
const PHOTO_VIEW = {
  'Standing man': { b: 20, fov: 57, t: 0.085, f: 0.91, u: 0.48, h: 0.33 },
  'TIllvarons former': { wall: true, y0: 5.4, hh: 1.3, fov: 53, t: 0.36, f: 0.47, u: 0.5, h: 0.98 },
  'Fontänskulptur': { b: 215, fov: 27.7, t: 0.08, f: 0.8, u: 0.52, h: 0.74 },
  'Apollon 350': { b: 110, fov: 63.4, t: 0.19, f: 0.97, u: 0.53, h: 0.3 },
  'Gustav Rosén': { b: 200, fov: 11.2, t: 0.06, f: 2.15, u: 0.4, h: 0.6 },
  'Grön eld': { b: 50, fov: 48.9, t: 0.08, f: 0.93, u: 0.5, h: 0.83 },
  'Lev!': { b: 10, fov: 55, t: 0.22, f: 0.8, u: 0.6, h: 0.48 },
  'Najad': { b: 265, fov: 15.3, t: 0.29, f: 0.73, u: 0.54, h: 0.4 },
  'Laddningsplats för ljushuvuden': { b: 140, fov: 53, t: 0.22, f: 0.8, u: 0.5, h: 0.33, d: 5.5 },
  'Väsen': { wall: true, y0: 0.4, hh: 3, fov: 63.4, t: 0.17, f: 0.92, u: 0.55, h: 0.6 },
  'Döbelnmonumentet': { b: 90, fov: 37.8, t: 0.42, f: 0.655, u: 0.33, h: 0.64 },
  'Wilhelm Peterson-Berger': { b: 215, fov: 63, t: 0.115, f: 1.25, u: 0.5, h: 0.62 },
  '(136199) Eris': { wall: true, off: 1.8, y0: 0.7, hh: 0.85, fov: 40, t: 0.07, f: 0.97, u: 0.5, h: 0.25 }, // står inomhus: visas utanför entrén
  'Skin 4': { b: 280, fov: 27, t: 0.1, f: 0.73, u: 0.545, h: 0.68 },
  '2 x 3² Cube': { b: 25, fov: 45, t: 0.38, f: 0.62, u: 0.5, h: 0.27, r: -58 },
  'Heart of trees': { b: 20, fov: 50, t: 0.42, f: 0.85, u: 0.6, h: 0.55, d: 7.5 },
  'Delad kontinuitet': { b: 95, fov: 36, t: 0.04, f: 0.97, u: 0.5, h: 0.12 },
  'Delarna och helheten': { b: 120, fov: 17.3, t: 0.375, f: 0.69, u: 0.5, h: 0.65 },
  'Norra skenet': { b: 90, fov: 48, t: 0.085, f: 0.93, u: 0.42, h: 0.78 },
};
const RAD = Math.PI / 180;

// Närmaste husvägg: punkt på väggen och utåtriktning
function nearestWall(x, z, buildings) {
  let best = null;
  const near = buildings.filter((b) => Math.abs(b.r[0][0] - x) < 200 && Math.abs(b.r[0][1] - z) < 200);
  const inside = (X, Z) => near.some((b) => { let c = false; for (let i = 0, j = b.r.length - 1; i < b.r.length; j = i++) { const p = b.r[i], q = b.r[j]; if ((p[1] > Z) !== (q[1] > Z) && X < ((q[0] - p[0]) * (Z - p[1])) / (q[1] - p[1]) + p[0]) c = !c; } return c; });
  for (const b of near) {
    if (b.b || Math.abs(b.r[0][0] - x) > 200 || Math.abs(b.r[0][1] - z) > 200) continue;
    let A = 0; b.r.forEach((p, i) => { const q = b.r[(i + 1) % b.r.length]; A += p[0] * q[1] - q[0] * p[1]; });
    b.r.forEach((p, i) => {
      const q = b.r[(i + 1) % b.r.length], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz); if (L < 3) return;
      const s = Math.max(0.05, Math.min(0.95, ((x - p[0]) * dx + (z - p[1]) * dz) / (L * L))), X = p[0] + dx * s, Z = p[1] + dz * s, d = Math.hypot(X - x, Z - z), k = A > 0 ? 1 : -1;
      const nx = (k * dz) / L, nz = (-k * dx) / L;
      if ((!best || d < best.d) && ![0.5, 3, 6].some((o) => inside(X + nx * o, Z + nz * o))) best = { d, x: X, z: Z, nx, nz }; // bara väggar med fri plats utanför
    });
  }
  return best && best.d < 45 ? best : null;
}

// Fris längs en fasad: mörka tecken på ett ljust band
function relief(a) {
  const g = new THREE.Group(), h = a.pv.hh * 0.62, w = 15, y = a.pv.y0 + a.pv.hh / 2, band = new THREE.MeshLambertMaterial({ color: '#cfccc4' }), dark = new THREE.MeshLambertMaterial({ color: '#1d2438' });
  const add = (geo, mat, x, z, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rz; g.add(m); };
  add(new THREE.BoxGeometry(w, h * 1.25, 0.08), band, 0, 0);
  for (let k = 0, x = -w / 2 + 0.5; x < w / 2 - 0.4; k++, x += 0.62) {
    if (k % 8 === 7) continue; // mellanrum vid pelarna
    const t = (k * 5) % 4;
    if (t === 0) add(new THREE.TorusGeometry(h * 0.33, h * 0.11, 5, 14), dark, x, 0.07);
    else if (t === 1) add(new THREE.BoxGeometry(h * 0.2, h * 0.9, 0.08), dark, x, 0.07);
    else if (t === 2) { add(new THREE.BoxGeometry(h * 0.16, h * 0.95, 0.08), dark, x, 0.07, 0.6); add(new THREE.BoxGeometry(h * 0.16, h * 0.95, 0.08), dark, x, 0.07, -0.6); }
    else add(new THREE.TorusGeometry(h * 0.36, h * 0.13, 5, 12, Math.PI), dark, x, 0.07, Math.PI / 2);
  }
  g.position.set(a.x, gy(a.x, a.z), a.z);
  return g;
}

export function buildArt(list = [], buildings = []) {
  const group = new THREE.Group();
  for (const a of list) {
    const v = a.ph && PHOTO_VIEW[a.n]; let ang = null;
    if (v) {
      a.pv = { ...v };
      if (v.wall) { const w = nearestWall(a.x, a.z, buildings); if (w) { const o = v.off || 0.2; a.x = w.x + w.nx * o; a.z = w.z + w.nz * o; a.pv.b = Math.atan2(w.nx, -w.nz) / RAD; } else delete a.pv; }
      if (a.pv) ang = Math.atan2(Math.sin(a.pv.b * RAD), -Math.cos(a.pv.b * RAD)) + (v.r || 0) * RAD; // framsidan mot fotografen
    }
    if (a.pv?.y0 > 3) { a.mh = a.pv.y0 + a.pv.hh; a.mr = 1; const g = relief(a); g.rotation.y = ang; group.add(g); continue; } // högt på en fasad
    const g = marker(a); if (ang != null) g.rotation.y = ang;
    group.add(g);
  }
  return { group, count: list.length };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Styr drönaren mot en punkt med given fart (mjuk acceleration)
function steer(drone, tx, ty, tz, speed, dt) {
  const p = drone.pos, dx = tx - p.x, dy = ty - p.y, dz = tz - p.z, d = Math.hypot(dx, dy, dz);
  const v = Math.min(speed, d * 0.9);
  const k = Math.min(1, dt * 1.6);
  const s = d > 0.01 ? v / d : 0;
  drone.vel.x += (dx * s - drone.vel.x) * k;
  drone.vel.y += (dy * s - drone.vel.y) * k;
  drone.vel.z += (dz * s - drone.vel.z) * k;
  p.addScaledVector(drone.vel, dt);
  return d;
}

export class ArtTour {
  constructor(list, grid) {
    this.list = list; this.grid = grid;
    this.on = false; this.i = 0; this.phase = 'climb'; this.t = 0;
    this.panel = document.getElementById('art');
    this.photoEl = document.getElementById('artphoto');
    this.photoAlpha = 0; this.shownAlpha = 0;
    this.loader = new THREE.TextureLoader(); this.loader.setCrossOrigin('anonymous');
  }

  // Fotot visas som ett plan framför kameran (syns även i VR) och, på skärm, även
  // som en HTML-bild med fotograf och licens.
  attach(camera) {
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.plane.renderOrder = 999; this.plane.visible = false; this.plane.position.set(0, 0, -1.2);
    (camera.parent || camera).add(this.plane); // i riggen: står still när man vrider på huvudet i VR
  }
  // Bildvinkel för kameran så att fotot på skärmen täcker exakt det modellen visar (grader), annars null
  fov() {
    const v = this.on && this.phase === 'view' && this.view; if (!v?.fov) return null;
    const a = this.list[this.i], ar = a.ph.ar || 1.33, H = Math.min(innerHeight * 0.78, (innerWidth * 0.86) / ar);
    return (2 * Math.atan(Math.tan((v.fov * RAD) / 2) / (H / innerHeight))) / RAD;
  }
  _loadPhoto(a) {
    if (!a?.ph || !this.plane) return;
    if (this.photoFor === a) return;
    this.photoFor = a;
    this.loader.load(a.ph.u, (tex) => { if (this.photoFor !== a) return; tex.colorSpace = THREE.SRGBColorSpace; const m = this.plane.material; m.map?.dispose(); m.map = tex; m.needsUpdate = true; }, undefined, () => {});
    if (this.photoEl) {
      const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      this.photoEl.style.setProperty('--ar', a.ph.ar || 1.33);
      this.photoEl.innerHTML = `<img src="${esc(a.ph.u)}" alt="" crossorigin="anonymous"><div>Foto: ${esc(a.ph.by || 'okänd')} · ${esc(a.ph.lic)} · Wikimedia Commons</div>`;
    }
  }
  _photo(dt) {
    const a = this.on ? this.list[this.i] : null;
    const want = this.photoAlpha || 0;
    this.shownAlpha = want;
    const ok = !!(a?.ph && this.plane?.material.map);
    if (ok && this.xr) {
      const v = this.view, ar = a.ph.ar || 1.33, D = 3, H = v?.fov ? 2 * D * Math.tan((v.fov * RAD) / 2) : 2.2, e = v?.pitch ?? 0;
      this.plane.scale.set(H * ar, H, 1); this.plane.position.set(0, Math.sin(e) * D, -Math.cos(e) * D); this.plane.rotation.set(e, 0, 0);
    }
    if (this.plane) { this.plane.visible = ok && want > 0.01 && !!this.xr; this.plane.material.opacity = want; }
    if (this.photoEl) { this.photoEl.style.opacity = a?.ph && !this.xr ? want : 0; this.photoEl.hidden = !(a?.ph) || want <= 0.01; }
  }

  start(fromPos) {
    if (!this.list.length) return;
    // Börja vid verket närmast drönaren
    let best = Infinity;
    this.list.forEach((a, k) => { const d = Math.hypot(a.x - fromPos.x, a.z - fromPos.z); if (d < best) { best = d; this.i = k; } });
    this.on = true; this.phase = 'climb'; this.view = null;
    this._show();
  }
  stop() { this.on = false; this.photoAlpha = 0; this._photo(0); if (this.panel) this.panel.hidden = true; }
  next(step = 1) { if (!this.on) return; this.i = (this.i + step + this.list.length) % this.list.length; this.phase = 'climb'; this.view = null; this.photoAlpha = 0; this._show(); }

  get current() { return this.on ? this.list[this.i] : null; }

  // Utsiktspunkt: där fotografen stod om fotot har kameraposition, annars på ett
  // avstånd och en höjd som ger hela verket i bild (som ett vanligt foto), helst
  // från hållet vi kommer ifrån. Punkten och siktlinjen ska vara fria från hus.
  // Samma kameraläge som i fotot: avståndet ur verkets storlek i bilden, ögonhöjden ur horisonten
  _photoView(a) {
    const v = a.pv; if (!v) return null;
    const T = Math.tan((v.fov * RAD) / 2), ar = a.ph.ar || 1.33, tilt = Math.atan((v.h - 0.5) * 2 * T), el = (y) => tilt + Math.atan((0.5 - y) * 2 * T);
    const base = gy(a.x, a.z) + (v.y0 || 0), h = v.hh || a.mh || 3, d = v.d || Math.max(1.1, Math.min(90, h / Math.max(0.02, Math.tan(el(v.t)) - Math.tan(el(v.f)))));
    const ux = Math.sin(v.b * RAD), uz = -Math.cos(v.b * RAD);
    // Står något i vägen flyttas kameran lite åt sidan eller närmare
    for (const k of [1, 0.88, 0.76, 0.62, 0.5]) for (const s of [0, 8, -8, 16, -16, 26, -26]) {
      const c = Math.cos(s * RAD), q = Math.sin(s * RAD), dx = ux * c - uz * q, dz = ux * q + uz * c, r = d * k, x = a.x + dx * r, z = a.z + dz * r;
      const y = Math.max(gy(x, z) + 0.8, base - d * Math.tan(el(v.f)) * k);
      let free = !this.grid.hit(x, y, z, 0.4);
      for (let i = 0.1; i < 0.9 && free; i += 0.1) if (this.grid.hit(x + (a.x - x) * i, y + (base + h * 0.5 - y) * i, z + (a.z - z) * i, 0.1)) free = false;
      if (!free) continue;
      const pitch = v.d ? tilt : Math.atan2(base + h - y, r) - Math.atan((0.5 - v.t) * 2 * T); // överkanten på samma höjd som i fotot
      const yaw = Math.atan2(-(a.x - x), -(a.z - z)) + Math.atan((v.u - 0.5) * 2 * T * ar);
      return { x, y: y - 0.15, z, ang: Math.atan2(dx, dz), r, pitch, yaw, fov: v.fov };
    }
    return null;
  }

  _viewpoint(a, from) {
    const pv = this._photoView(a); if (pv) return pv;
    const g = gy(a.x, a.z), h = a.mh || 3;
    // som ett foto: verket fyller ungefär två tredjedelar av bildhöjden, ögonhöjd 1,7 m
    let r = Math.min(20, Math.max(3.5, h * 1.15 + 1.5));
    const eye = h > 6 ? 2.2 : 1.7;
    let pref = Math.atan2(from.x - a.x, from.z - a.z);
    r = Math.max(r, (a.mr || 1) + 2.5);
    const cam = a.ph?.cam;
    if (cam) { pref = Math.atan2(cam[0] - a.x, cam[1] - a.z); r = Math.min(r * 1.6, Math.max(r * 0.8, Math.hypot(cam[0] - a.x, cam[1] - a.z))); }
    for (const rr of [r, r * 1.3, r * 1.7]) for (let k = 0; k < 16; k++) {
      const ang = pref + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
      const x = a.x + Math.sin(ang) * rr, z = a.z + Math.cos(ang) * rr, y = gy(x, z) + eye;
      let free = !this.grid.hit(x, y, z, 0.8);
      for (let s = 0.15; s < 0.9 && free; s += 0.15) if (this.grid.hit(x + (a.x - x) * s, y + (g + h * 0.5 - y) * s, z + (a.z - z) * s, 0.4)) free = false;
      if (free) return { x, y, z, ang, r: rr };
    }
    return { x: a.x + Math.sin(pref) * r, y: g + h + 12, z: a.z + Math.cos(pref) * r, ang: pref, r };
  }

  _cruise(x0, z0, x1, z1) {
    let g = 0;
    for (let s = 0; s <= 1; s += 0.05) g = Math.max(g, gy(x0 + (x1 - x0) * s, z0 + (z1 - z0) * s));
    return g + 62;
  }

  // Returnerar önskad kameralutning (radianer) eller null
  fly(dt, drone) {
    const a = this.list[this.i], p = drone.pos;
    if (!this.view) this.view = this._viewpoint(a, p);
    const v = this.view;
    let lookAt = null;
    if (this.phase === 'climb') {
      const cy = this._cruise(p.x, p.z, v.x, v.z);
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (d < 40) this.phase = 'descend';
      else if (steer(drone, p.x, cy, p.z, 8, dt) < 2) this.phase = 'travel';
    } else if (this.phase === 'travel') {
      const cy = this._cruise(p.x, p.z, v.x, v.z);
      if (steer(drone, v.x, cy, v.z, 20, dt) < 6) this.phase = 'descend';
    } else if (this.phase === 'descend') {
      if (steer(drone, v.x, v.y, v.z, 7, dt) < 1) { this.phase = 'view'; this.t = 0; this.orbit = v.ang; }
      lookAt = a;
    } else if (a.ph) {
      // Står still där fotot togs; fotot glimmar till över vyn, sedan nästa verk
      this.t += dt;
      steer(drone, v.x, v.y, v.z, 2, dt);
      lookAt = a;
      const t = this.t - 2.5;
      this.photoAlpha = t < 0 ? 0 : t < 0.8 ? t / 0.8 * 0.92 : t < 4.2 ? 0.92 : t < 5.2 ? (1 - (t - 4.2)) * 0.92 : 0;
      if (this.t > 10) this.next();
    } else {
      // Inget foto: kretsa sakta runt verket i 12 s
      this.t += dt;
      this.orbit += dt * 0.12;
      const r = v.r, x = a.x + Math.sin(this.orbit) * r, z = a.z + Math.cos(this.orbit) * r, y = gy(x, z) + (v.y - gy(v.x, v.z));
      if (this.grid.hit(x, y, z, 1.5)) this.orbit -= dt * 0.12; // stanna hellre än att flyga in i ett hus
      else steer(drone, x, y, z, 4, dt);
      lookAt = a;
      if (this.t > 12) this.next();
    }
    this._photo(dt);
    // Nosen: mot verket nära, annars i färdriktningen
    let yaw;
    if (lookAt && v.fov && Math.hypot(v.x - p.x, v.z - p.z) < 25) yaw = v.yaw;
    else if (lookAt) yaw = Math.atan2(-(lookAt.x - p.x), -(lookAt.z - p.z));
    else if (Math.hypot(drone.vel.x, drone.vel.z) > 1) yaw = Math.atan2(-drone.vel.x, -drone.vel.z);
    if (yaw != null) drone.yaw += wrap(yaw - drone.yaw) * Math.min(1, dt * 2.5);
    drone.pitch += (0.05 - drone.pitch) * Math.min(1, dt * 3);
    drone.roll += (0 - drone.roll) * Math.min(1, dt * 3);
    drone.throttle = 0;
    if (lookAt && v.fov && this.phase === 'view') return v.pitch;
    if (lookAt) { const d = Math.hypot(lookAt.x - p.x, lookAt.z - p.z) || 1; return Math.atan2(gy(lookAt.x, lookAt.z) + (lookAt.mh || 3) * 0.5 - p.y, d); }
    return -0.15;
  }

  _show() {
    const a = this.list[this.i];
    this._loadPhoto(a);
    if (!this.panel || !a) return;
    const meta = [a.a, a.y].filter(Boolean).join(', ');
    const kind = [a.t, a.m].filter(Boolean).join(' i ');
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    this.panel.innerHTML = `<div class="art-n">${esc(a.n)}${a.alt ? ` <span>(${esc(a.alt)})</span>` : ''}</div>` +
      (meta ? `<div class="art-m">${esc(meta)}</div>` : '') + (kind ? `<div class="art-k">${esc(kind.charAt(0).toUpperCase() + kind.slice(1))}</div>` : '') +
      (a.d ? `<div class="art-d">${esc(a.d)}</div>` : '') +
      `<div class="art-f">Konstrundan · verk ${this.i + 1} av ${this.list.length}<span class="art-keys"> · N nästa, B förra, K avsluta</span> · Källa: OpenStreetMap${a.ph ? ' · foto: Wikimedia Commons' : ''}</div>`;
    this.panel.hidden = false;
  }

  // Kort text för HUD i VR
  hudText() {
    const a = this.current;
    if (!a) return null;
    return `KONST ${this.i + 1}/${this.list.length}: ${a.n}${a.a ? ' – ' + a.a : ''}${a.y ? ' (' + a.y + ')' : ''}`;
  }
}
