// Inställningar (sparas i webbläsaren) och grafiknivåer per typ av enhet
const ua = navigator.userAgent, q = new URLSearchParams(location.search);
export const DEVICE = /OculusBrowser|Quest|Pico/i.test(ua) ? 'vr' : matchMedia('(pointer: coarse)').matches ? 'mobil' : 'dator';

// Nivåerna går från finast till snabbast. pr = högsta pixeltäthet, view = sikt i meter,
// shadow = skuggkartans storlek (0 = inga skuggor; bara dator), trees = detaljerade träd inom så många meter
export const LADDER = {
  dator: [{ pr: 2, view: 2000, shadow: 4096, trees: 230 }, { pr: 1.5, view: 2000, shadow: 2048, trees: 230 }, { pr: 1.25, view: 1300, shadow: 2048, trees: 180 }, { pr: 1, view: 1300, shadow: 0, trees: 150 }, { pr: 1, view: 900, shadow: 0, trees: 110 }, { pr: 0.75, view: 600, shadow: 0, trees: 80 }],
  mobil: [{ pr: 2, view: 1300, shadow: 0, trees: 180 }, { pr: 1.5, view: 900, shadow: 0, trees: 120 }, { pr: 1.25, view: 900, shadow: 0, trees: 100 }, { pr: 1, view: 600, shadow: 0, trees: 80 }, { pr: 0.75, view: 600, shadow: 0, trees: 60 }],
  vr: [{ view: 1300, shadow: 0, trees: 130 }, { view: 900, shadow: 0, trees: 90 }, { view: 600, shadow: 0, trees: 60 }],
};
const START = { dator: 0, mobil: 1, vr: 1 }; // där Auto börjar
const FIXED = {
  hog: { dator: 0, mobil: 0, vr: 0 },
  medel: { dator: 2, mobil: 1, vr: 1 },
  lag: { dator: 4, mobil: 3, vr: 2 },
};
const MIN_FPS = { dator: 29, mobil: 28, vr: 60 }; // under 30, där strömsparlägen ofta sätter taket

const DEFAULTS = { quality: 'auto', view: 0, cam: 'chase', season: 1, traffic: false, map: true, sens: 1, invert: false, idle: true, fps: false, auto: {} };
const KEY = 'umea-drone';
export const S = { ...DEFAULTS, auto: {} };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === typeof DEFAULTS[k] && saved[k] !== null) S[k] = saved[k];
  if (S.quality !== 'auto' && !FIXED[S.quality]) S.quality = 'auto';
} catch { /* lagring avstängd */ }
// Adressen går före det sparade
if (+q.get('sikt')) S.view = +q.get('sikt');
if (q.get('trafik')) S.traffic = q.get('trafik') === '1';

const subs = [];
export const onChange = (fn) => subs.push(fn);
export function set(key, value) {
  S[key] = value;
  if (key === 'quality') S.auto = {}; // mät om från början
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* lagring avstängd */ }
  for (const fn of subs) fn(key, value);
}

export const levelIndex = (kind) => (S.quality === 'auto' ? Math.min(S.auto[kind] ?? START[kind], LADDER[kind].length - 1) : FIXED[S.quality][kind]);
export const level = (kind) => LADDER[kind][levelIndex(kind)];

// Auto: går det trögt i två mätningar i rad sänks grafiken (aldrig uppåt, så att
// bilden inte pendlar). Välj Auto igen i menyn för att mäta om.
export class AutoQuality {
  constructor() { this.restart(); }
  restart(wait = 6) { this.wait = wait; this.t = 0; this.n = 0; this.bad = 0; }
  tick(dt, kind) {
    if (dt > 3) return; // fliken var dold
    if (this.wait > 0) { this.wait -= dt; return; }
    this.t += dt; this.n++;
    if (this.t < 2.5) return;
    this.fps = this.n / this.t; this.t = this.n = 0;
    this.bad = this.fps < MIN_FPS[kind] ? this.bad + 1 : 0;
    if (this.bad < 2 || S.quality !== 'auto') return;
    const i = levelIndex(kind);
    const to = Math.min(LADDER[kind].length - 1, i + (this.fps < MIN_FPS[kind] / 2 ? 2 : 1)); // mycket trögt: två steg
    if (to > i) set('auto', { ...S.auto, [kind]: to });
    this.restart(3);
  }
}
