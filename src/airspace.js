import { groundAt } from './terrain.js';
import { profiles } from './bridges.js';

// Luftrummet: brobanor, vägbankar och tunnelmynningar som fasta kroppar, och färdvägar som håller sig i fri luft.
// Används av fysiken (man kan flyga under en bro men inte igenom den), konstrundan och busskameran.
const CELL = 24, key = (i, j) => i * 100003 + j, gy = (x, z) => Math.max(0, groundAt(x, z));
const THICK = 1.2; // brobanans tjocklek, som den ritas i city.js

export class Decks {
  constructor(data) {
    this.map = new Map();
    const put = (o, x0, x1, z0, z1) => { for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = key(i, j); if (!this.map.has(k)) this.map.set(k, []); this.map.get(k).push(o); } };
    for (const p of profiles(data).list) for (let q = 1; q < p.x.length; q++) {
      const br = !!(p.br[q] && p.br[q - 1]);
      if (Math.max(p.y[q] - p.g[q], p.y[q - 1] - p.g[q - 1]) < 0.5) continue; // i marknivå
      const w = (p.rail ? (br ? 5 : 3.5) : p.w + (br ? 1 : 0)) / 2, ax = p.x[q - 1], az = p.z[q - 1], bx = p.x[q], bz = p.z[q], m = w + 2;
      put({ ax, az, dx: bx - ax, dz: bz - az, L2: (bx - ax) ** 2 + (bz - az) ** 2 || 1, y0: p.y[q - 1], y1: p.y[q], w, br }, Math.min(ax, bx) - m, Math.max(ax, bx) + m, Math.min(az, bz) - m, Math.max(az, bz) + m);
    }
    // Tunnelmynningarna är bara ritade, det finns ingen gång bakom: fast vägg
    for (const [x, z, a, w] of data.portals || []) {
      const W = Math.min(14, w / 10 + 1.2) / 2 + 0.3, c = Math.cos(a / 100), s = Math.sin(a / 100), y = gy(x, z);
      const ax = x + s * 0.3, az = z + c * 0.3, dx = s * 4, dz = c * 4;
      put({ ax, az, dx, dz, L2: 16, y0: y + 3.5, y1: y + 3.5, w: W, box: true }, x - W - 6, x + W + 6, z - W - 6, z + W + 6);
    }
  }
  _near(x, z, r, cb) {
    const l = this.map.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return;
    for (const o of l) {
      let t = ((x - o.ax) * o.dx + (z - o.az) * o.dz) / o.L2; if (o.box && (t < -r / 4 || t > 1 + r / 4)) continue; t = Math.max(0, Math.min(1, t));
      const d = o.box ? Math.abs((x - o.ax) * o.dz - (z - o.az) * o.dx) / 4 : Math.hypot(o.ax + o.dx * t - x, o.az + o.dz * t - z);
      if (d <= o.w + r) { const top = o.y0 + (o.y1 - o.y0) * t; cb(top, o.br ? top - THICK : gy(x, z) - 1, o); }
    }
  }
  hit(x, y, z, r = 0.4) {
    let h = null;
    this._near(x, z, r, (top, base, o) => { if (y > base - r && y <= top + r && (!h || top > h.top)) h = { top, base, deck: !!o.br }; });
    return h;
  }
  // Brobanans undersida ovanför punkten, annars Infinity
  ceiling(x, y, z) { let c = Infinity; this._near(x, z, 1, (top, base, o) => { if (o.br && base > y && base < c) c = base; }); return c; }
}

// Fri rät linje mellan två punkter (inga hus, broar eller mark)
export function clear(grid, a, b, r = 0.9) {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), n = Math.max(1, Math.ceil(d / 0.6));
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
    if (grid.hit(x, y, z, r) || y < gy(x, z) + 0.3) return false;
  }
  return true;
}
// Fri himmel rakt ovanför?
export function openSky(grid, p, h = 70, r = 1) {
  for (let y = p.y; y < p.y + h; y += 0.8) if (grid.hit(p.x, y, p.z, r)) return false;
  return true;
}
// Vägen från p ut till närmaste plats med öppen himmel: [p, ..., utgång]. Söker i 1,5 m-rutor på samma höjd över marken.
// null = ingen väg hittades (p är instängd)
export function wayOut(grid, p, h = 70, R = 45) {
  if (openSky(grid, p, h)) return [{ x: p.x, y: p.y, z: p.z }];
  const st = 1.5, up = Math.max(0.9, p.y - gy(p.x, p.z)), N = Math.ceil(R / st), id = (i, j) => (i + N) * (2 * N + 1) + j + N;
  const at = (i, j) => { const x = p.x + i * st, z = p.z + j * st; return { x, y: Math.max(gy(x, z) + up, Math.min(p.y, gy(x, z) + up + 2)), z }; };
  const prev = new Map([[id(0, 0), null]]), q = [[0, 0]], D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let k = 0; k < q.length; k++) {
    const [i, j] = q[k], a = k ? at(i, j) : p;
    if (k && openSky(grid, a, h, 1.6)) {
      let path = [], c = [i, j];
      while (c) { path.push(c[0] || c[1] ? at(c[0], c[1]) : { x: p.x, y: p.y, z: p.z }); c = prev.get(id(c[0], c[1])); }
      path.reverse();
      // Räta ut: hoppa över mellanpunkter med fri sikt
      const out = [path[0]];
      for (let s = 0; s < path.length - 1;) { let e = path.length - 1; while (e > s + 1 && !clear(grid, path[s], path[e], 0.7)) e--; out.push(path[e]); s = e; }
      return out;
    }
    for (const [di, dj] of D) {
      const u = i + di, v = j + dj; if (Math.abs(u) > N || Math.abs(v) > N || prev.has(id(u, v))) continue;
      if (clear(grid, a, at(u, v), 0.7)) { prev.set(id(u, v), [i, j]); q.push([u, v]); }
    }
  }
  return null;
}
