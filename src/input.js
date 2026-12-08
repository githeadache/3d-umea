// Samlar styrning från Quest-kontroller (WebXR), gamepad och tangentbord
// till en gemensam drönarinput i mode 2:
//   vänster spak: gas (upp/ned) + gir (vänster/höger)
//   höger spak:   tippning framåt/bakåt + rollning vänster/höger

const DEAD = 0.12;
const dz = (v) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));
const expo = (v) => Math.sign(v) * (0.35 * Math.abs(v) + 0.65 * v * v);

export class Input {
  constructor(renderer) {
    this.renderer = renderer;
    this.keys = new Set();
    this.state = { throttle: 0, yaw: 0, pitch: 0, roll: 0, sport: false };
    this.pressed = new Set(); // knappar nedtryckta denna bildruta (kanter)
    this._held = new Set();
    this.haptics = [];
    // Knapptryck köas så att även korta tryck mellan två bildrutor registreras
    this._queued = new Set();
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (!e.repeat && e.code === 'KeyC') this._queued.add('camera');
      if (!e.repeat && e.code === 'KeyR') this._queued.add('reset');
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  _edge(name, down, now) {
    if (down) { now.add(name); if (!this._held.has(name)) this.pressed.add(name); }
  }

  poll() {
    const s = { throttle: 0, yaw: 0, pitch: 0, roll: 0, sport: false };
    const now = new Set();
    this.pressed.clear();
    this.haptics = [];

    // Tangentbord
    const k = this.keys;
    s.throttle += (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    s.yaw += (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    s.pitch += (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
    s.roll += (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    s.sport ||= k.has('ShiftLeft') || k.has('ShiftRight');
    for (const q of this._queued) this.pressed.add(q);
    this._queued.clear();

    // WebXR-kontroller (Quest)
    const session = this.renderer.xr.getSession();
    if (session) {
      for (const src of session.inputSources) {
        const gp = src.gamepad;
        if (!gp) continue;
        const x = dz(gp.axes[2] ?? 0), y = dz(gp.axes[3] ?? 0);
        const trigger = gp.buttons[0]?.value > 0.5;
        if (src.handedness === 'left') {
          s.throttle += expo(-y);
          s.yaw += expo(x);
          s.sport ||= trigger;
          this._edge('reset', gp.buttons[5]?.pressed, now); // Y
          this._edge('camera', gp.buttons[4]?.pressed, now); // X
        } else if (src.handedness === 'right') {
          s.pitch += expo(-y);
          s.roll += expo(x);
          s.sport ||= trigger;
          this._edge('camera', gp.buttons[4]?.pressed, now); // A
          this._edge('reset', gp.buttons[5]?.pressed, now); // B
        }
        if (gp.hapticActuators?.length) this.haptics.push(gp.hapticActuators[0]);
      }
    }

    // Vanlig gamepad (Xbox/PS) på datorn, standard-mappning
    if (!session) {
      for (const gp of navigator.getGamepads?.() ?? []) {
        if (!gp || gp.mapping !== 'standard') continue;
        s.throttle += expo(-dz(gp.axes[1]));
        s.yaw += expo(dz(gp.axes[0]));
        s.pitch += expo(-dz(gp.axes[3]));
        s.roll += expo(dz(gp.axes[2]));
        s.sport ||= gp.buttons[7]?.value > 0.5 || gp.buttons[6]?.value > 0.5;
        this._edge('camera', gp.buttons[3]?.pressed, now); // Y/△
        this._edge('reset', gp.buttons[8]?.pressed, now); // Back/Share
        if (gp.vibrationActuator) this.haptics.push(gp.vibrationActuator);
      }
    }

    for (const key of ['throttle', 'yaw', 'pitch', 'roll']) s[key] = Math.max(-1, Math.min(1, s[key]));
    this._held = now;
    this.state = s;
    return s;
  }

  rumble(strength) {
    for (const h of this.haptics) {
      try {
        if (h.pulse) h.pulse(strength, 120);
        else if (h.playEffect) h.playEffect('dual-rumble', { duration: 150, strongMagnitude: strength, weakMagnitude: strength });
      } catch { /* ignoreras */ }
    }
  }
}
