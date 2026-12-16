// Samlar styrning från Quest-kontroller (WebXR), gamepad och tangentbord
// till en gemensam drönarinput i mode 2:
//   vänster spak: gas (upp/ned) + gir (vänster/höger)
//   höger spak:   tippning framåt/bakåt + rollning vänster/höger

import { TouchControls } from './touch.js';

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
    this.blocked = false; this.sens = 1; this.invert = false; // menyn öppen / inställningar
    addEventListener('keydown', (e) => {
      if (this.blocked || e.ctrlKey || e.metaKey || e.altKey) return;
      this.keys.add(e.code);
      if (!e.repeat && e.code === 'KeyC') this._queued.add('camera');
      if (!e.repeat && e.code === 'KeyR') this._queued.add('reset');
      if (!e.repeat && e.code === 'KeyT') this._queued.add('course');
      if (!e.repeat && e.code === 'KeyK') this._queued.add('art');
      if (!e.repeat && e.code === 'KeyV') this._queued.add('view');
      if (!e.repeat && e.code === 'KeyN') this._queued.add('next');
      if (!e.repeat && e.code === 'KeyB') this._queued.add('prev');
      if (!e.repeat && e.code === 'KeyJ') this._queued.add('bus');
      if (!e.repeat && e.code === 'KeyL') this._queued.add('lines');
      if (!e.repeat && e.code === 'KeyY') this._queued.add('season');
      if (!e.repeat && e.code === 'KeyG') this._queued.add('traffic');
      if (!e.repeat && e.code === 'KeyM') this._queued.add('map');
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));

    // Musen: klicka i bilden för att låsa pekaren (Esc släpper). Dra med
    // nedtryckt musknapp fungerar också utan lås.
    this.mouse = { dx: 0, dy: 0 };
    const canvas = renderer.domElement;
    canvas.addEventListener('click', (e) => { if (e.pointerType !== 'touch' && !this.blocked && !renderer.xr.isPresenting) Promise.resolve(canvas.requestPointerLock?.()).catch(() => {}); });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas || e.buttons) this.turn(e.movementX, e.movementY);
    });
    addEventListener('blur', () => this.keys.clear());
    this.touch = new TouchControls(this);
  }

  // Titta med mus eller finger
  turn(dx, dy) { this.mouse.dx += dx * this.sens; this.mouse.dy += dy * this.sens * (this.invert ? -1 : 1); }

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
    // Fri flygning: musen siktar, pil upp/W gasar åt siktet, pil ned/S backar,
    // ←→/A D i sidled, Space/E upp, Q ned
    let kb = {
      fwd: (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0),
      strafe: (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
      up: (k.has('Space') || k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0),
    };
    kb = this.touch.apply(kb);
    s.sport ||= this.touch.sport;
    this.look = { dx: this.mouse.dx, dy: this.mouse.dy };
    this.mouse.dx = this.mouse.dy = 0;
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
          this._edge('course', gp.buttons[3]?.pressed, now); // spak-klick
          this._edge('bus', gp.buttons[1]?.pressed, now); // grepp: åk buss / nästa linje
        } else if (src.handedness === 'right') {
          s.pitch += expo(-y);
          s.roll += expo(x);
          s.sport ||= trigger;
          this._edge('camera', gp.buttons[4]?.pressed, now); // A
          this._edge('season', gp.buttons[5]?.pressed, now); // B: årstid
          this._edge('art', gp.buttons[3]?.pressed, now); // höger spak-klick: konstrundan
          this._edge('next', gp.buttons[1]?.pressed, now); // grepp: nästa verk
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
        this._edge('course', gp.buttons[2]?.pressed, now); // X/□
        this._edge('art', gp.buttons[1]?.pressed, now); // B/○: konstrundan
        this._edge('next', gp.buttons[5]?.pressed, now); // RB: nästa verk
        this._edge('bus', gp.buttons[4]?.pressed, now); // LB: åk buss / nästa linje
        this._edge('season', gp.buttons[0]?.pressed, now); // A/✕: årstid (i menyn: välj)
        this._edge('menu', gp.buttons[9]?.pressed, now); // Start: menyn
        if (gp.vibrationActuator) this.haptics.push(gp.vibrationActuator);
      }
    }

    // Menyn är öppen: bara handkontrollens A och Start räknas
    if (this.blocked && !session) {
      const go = this.pressed.has('season') || this.pressed.has('menu');
      this.pressed.clear(); if (go) this.pressed.add('menu');
      s.throttle = s.yaw = s.pitch = s.roll = 0; s.sport = false;
      kb = { fwd: 0, strafe: 0, up: 0 }; this.look.dx = this.look.dy = 0; this.keys.clear();
    }
    for (const key of ['throttle', 'yaw', 'pitch', 'roll']) s[key] = Math.max(-1, Math.min(1, s[key]));
    // Utan VR och utan att spakarna används styr mus + tangentbord fritt
    const sticks = Math.abs(s.throttle) + Math.abs(s.yaw) + Math.abs(s.pitch) + Math.abs(s.roll);
    if (!session && sticks < 0.05) s.free = { ...kb, aim: this.aim ?? 0 };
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
