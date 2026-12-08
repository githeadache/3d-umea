import * as THREE from 'three';

// Ringbana: från Rådhustorget ned till älven, under östra bron, vändning,
// västerut längs älven under västra bron och sedan upp över hustaken tillbaka.
// [x, y, z, radie] i meter (x = öster, z = söder, origo = Rådhustorget).
export const RINGS = [
  [0, 30, 80, 6],
  [60, 18, 260, 6],
  [110, 8, 450, 5],
  [195, 4, 531, 3], // under östra bron
  [330, 9, 610, 5],
  [380, 14, 500, 6],
  [200, 12, 420, 5],
  [0, 8, 395, 5],
  [-200, 6, 270, 5],
  [-428, 4, 171, 3], // under västra bron
  [-620, 12, 110, 6],
  [-560, 35, -120, 6],
  [-300, 45, -260, 6],
  [-80, 35, -120, 6],
  [0, 30, -20, 7], // mål
];

const BEST_KEY = 'umea-drone-best';
const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
export const formatTime = fmt;

export class Course {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.rings = RINGS.map(([x, y, z, r], i) => {
      const next = RINGS[Math.min(i + 1, RINGS.length - 1)];
      const prev = RINGS[Math.max(i - 1, 0)];
      // Ringens normal pekar längs banan (medel av riktning in och ut)
      const dir = new THREE.Vector3(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
      dir.y *= 0.3;
      dir.normalize();
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, fog: false });
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, Math.max(0.18, r * 0.05), 8, 40), mat);
      mesh.position.set(x, y, z);
      mesh.lookAt(x + dir.x, y + dir.y, z + dir.z);
      this.group.add(mesh);
      return { center: mesh.position.clone(), normal: dir, radius: r, mesh, mat };
    });

    // Ljuspelare ovanför aktuell ring så att den syns på håll
    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 0.6, 300, 8, 1, true).translate(0, 150, 0),
      new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.25, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    this.group.add(this.beacon);

    this.best = parseFloat(localStorage.getItem(BEST_KEY)) || null;
    this.active = false; // fri flygning som standard
    this.group.visible = false;
    this.reset();
  }

  // Ringarna ligger på angiven höjd över marken (över vattnet: över ytan)
  setGround(gy) {
    RINGS.forEach(([x, y, z], i) => {
      const r = this.rings[i];
      r.mesh.position.y = y + gy(x, z);
      r.center.copy(r.mesh.position);
    });
    this._style?.();
  }

  reset() {
    this.index = 0;
    this.time = 0;
    this.running = false;
    this.finished = null;
    this.message = null;
    this._style();
  }

  setActive(on) {
    this.active = on;
    this.group.visible = on;
    this.reset();
    if (on) this.message = { text: 'Ringbanan på – flyg till den orange ringen', ttl: 3 };
  }

  get current() { return this.rings[this.index]; }
  get count() { return this.rings.length; }

  _style() {
    this.rings.forEach((r, i) => {
      if (i < this.index && !this.finished) { r.mesh.visible = false; return; }
      r.mesh.visible = true;
      if (this.finished) { r.mat.color.set('#7fd17f'); r.mat.opacity = 0.35; return; }
      const d = i - this.index;
      r.mat.color.set(d === 0 ? (i === this.count - 1 ? '#7dff7d' : '#ffb347') : d === 1 ? '#ffe2b8' : '#ffffff');
      r.mat.opacity = d === 0 ? 1 : d === 1 ? 0.6 : 0.25;
    });
    const cur = this.finished ? null : this.current;
    this.beacon.visible = !!cur;
    if (cur) this.beacon.position.set(cur.center.x, cur.center.y + cur.radius, cur.center.z);
  }

  // Kontrollerar om linjen prev→pos passerar genom aktuell ring.
  // Returnerar 'ring', 'finish' eller null.
  check(prev, pos) {
    if (!this.active || this.finished) return null;
    const r = this.current;
    const a = prev.clone().sub(r.center).dot(r.normal);
    const b = pos.clone().sub(r.center).dot(r.normal);
    if ((a < 0) === (b < 0)) return null;
    const t = a / (a - b);
    const hit = prev.clone().lerp(pos, t);
    if (hit.distanceTo(r.center) > r.radius) return null;

    if (this.index === 0) { this.running = true; this.time = 0; }
    this.index++;
    if (this.index >= this.count) {
      this.running = false;
      this.finished = this.time;
      const record = !this.best || this.time < this.best;
      if (record) { this.best = this.time; localStorage.setItem(BEST_KEY, String(this.time)); }
      this.message = { text: record ? `MÅL! ${fmt(this.time)} – nytt rekord!` : `MÅL! ${fmt(this.time)}`, ttl: 6 };
      this._style();
      return 'finish';
    }
    this.message = { text: this.index === 1 ? 'Kör! Tiden går' : `Ring ${this.index}/${this.count}`, ttl: 1.5 };
    this._style();
    return 'ring';
  }

  update(dt) {
    if (this.running) this.time += dt;
    if (this.message && (this.message.ttl -= dt) <= 0) this.message = null;
    // Pulsera aktuell ring
    if (this.active && !this.finished) this.current.mesh.scale.setScalar(1 + Math.sin(performance.now() / 180) * 0.04);
  }

  status() {
    if (!this.active) return 'Fri flygning  ·  T / vänster spak-klick = ringbanan';
    if (this.finished != null) return `Tid ${fmt(this.finished)}${this.best ? `  ·  bästa ${fmt(this.best)}` : ''}  ·  B/Y/R = ny runda`;
    const t = this.running ? fmt(this.time) : 'flyg genom första ringen';
    return `Ring ${this.index + 1}/${this.count}  ·  ${t}${this.best ? `  ·  bästa ${fmt(this.best)}` : ''}`;
  }
}
