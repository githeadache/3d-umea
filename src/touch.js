// Pekskärmsstyrning för mobilen (visas direkt på mobil, annars vid första beröring):
//   vänster spak: upp/ned + sväng   höger spak: framåt/bakåt + sidled
//   dra med fingret i bilden: titta/sikta   (knapparna finns i menu.js)
import { DEVICE } from './settings.js';

export class TouchControls {
  constructor(input) {
    this.input = input;
    this.left = { x: 0, y: 0 }; this.right = { x: 0, y: 0 };
    this.sport = false; this.shown = false;
    this.last = performance.now();
    if (DEVICE === 'mobil') this.show(); else addEventListener('touchstart', () => this.show(), { once: true, passive: true });
  }

  show() {
    if (this.shown) return;
    this.shown = true;
    const css = document.createElement('style');
    css.textContent = `
      .tc-stick { position: fixed; bottom: 28px; width: 132px; height: 132px; border-radius: 50%; touch-action: none;
        background: rgba(10,18,28,.28); border: 2px solid rgba(233,242,248,.35); z-index: 20; }
      .tc-stick.l { left: 24px; } .tc-stick.r { right: 24px; }
      .tc-knob { position: absolute; left: 50%; top: 50%; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%;
        background: rgba(233,242,248,.55); pointer-events: none; }
      .tc-lbl { position: absolute; width: 100%; top: -22px; text-align: center; font: 600 11px system-ui; color: rgba(233,242,248,.8); pointer-events: none; }
      @media (max-height: 480px) { .tc-stick { width: 116px; height: 116px; bottom: 24px; } }`;
    document.head.appendChild(css);
    this.lEl = this._stick('l', 'UPP / SVÄNG', this.left);
    this.rEl = this._stick('r', 'FRAM / SIDLED', this.right);
    document.body.classList.add('touch');

    // Titta: dra med ett finger någon annanstans i bilden
    const canvas = this.input.renderer.domElement;
    const looks = new Map();
    canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') looks.set(e.pointerId, [e.clientX, e.clientY]); });
    canvas.addEventListener('pointermove', (e) => {
      const p = looks.get(e.pointerId);
      if (!p) return;
      this.input.turn((e.clientX - p[0]) * 1.6, (e.clientY - p[1]) * 1.6);
      looks.set(e.pointerId, [e.clientX, e.clientY]);
    });
    const end = (e) => looks.delete(e.pointerId);
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }

  _stick(side, label, v) {
    const el = document.createElement('div');
    el.className = 'tc-stick ' + side;
    el.innerHTML = `<div class="tc-lbl">${label}</div><div class="tc-knob"></div>`;
    document.body.appendChild(el);
    const knob = el.querySelector('.tc-knob');
    let id = null;
    const set = (e) => {
      const r = el.getBoundingClientRect(), R = r.width / 2;
      let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R;
      const L = Math.hypot(x, y);
      if (L > 1) { x /= L; y /= L; }
      v.x = x; v.y = y;
      knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
    };
    el.addEventListener('pointerdown', (e) => { id = e.pointerId; try { el.setPointerCapture(id); } catch { /* t.ex. syntetiska tryck */ } set(e); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    const up = (e) => { if (e.pointerId !== id) return; id = null; v.x = v.y = 0; knob.style.transform = ''; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return el;
  }

  // Bidrag till fri flygning; svängen läggs som musrörelse (samma väg som musen)
  apply(kb) {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.shown) return kb;
    const c = (v) => (Math.abs(v) < 0.08 ? 0 : v);
    this.input.mouse.dx += c(this.left.x) * Math.abs(this.left.x) * 800 * dt;
    return {
      fwd: Math.max(-1, Math.min(1, kb.fwd - c(this.right.y))),
      strafe: Math.max(-1, Math.min(1, kb.strafe + c(this.right.x))),
      up: Math.max(-1, Math.min(1, kb.up - c(this.left.y))),
    };
  }
}
