// Autopilot: när ingen styr på en stund flyger drönaren en åtta – en ögla runt
// centrum och en runt Universitetet – med korsning ungefär vid Ålidhem/Haga.
// Åttan är en Gerono-lemniskata: P(t) = C + u·A·sin t + v·B·sin t·cos t.
const E1 = [-350, 20], E2 = [2350, 700]; // ytterändar: väster om centrum, öster om Universitetet
const C = [(E1[0] + E2[0]) / 2, (E1[1] + E2[1]) / 2];
const A = Math.hypot(E2[0] - E1[0], E2[1] - E1[1]) / 2;
const U = [(E2[0] - E1[0]) / (2 * A), (E2[1] - E1[1]) / (2 * A)], V = [-U[1], U[0]];
const B = 1000; // öglornas bredd ≈ B/2 åt vardera håll
const SPEED = 16, ALT = 85, IDLE = 10;

export function routePoint(t) {
  const a = A * Math.sin(t), b = B * Math.sin(t) * Math.cos(t);
  return [C[0] + U[0] * a + V[0] * b, C[1] + U[1] * a + V[1] * b];
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Autopilot {
  constructor() { this.idle = 0; this.on = false; this.t = 0; }

  // active = någon styr just nu. Returnerar true när autopiloten flyger.
  tick(dt, active, blocked) {
    if (active || blocked) { this.idle = 0; this.on = false; return false; }
    this.idle += dt;
    return this.idle > IDLE;
  }

  fly(dt, drone, gy) {
    const p = drone.pos;
    if (!this.on) {
      // Börja vid närmaste punkt på åttan
      let best = Infinity;
      for (let i = 0; i < 720; i++) {
        const t = (i / 720) * Math.PI * 2, q = routePoint(t), d = Math.hypot(q[0] - p.x, q[1] - p.z);
        if (d < best) { best = d; this.t = t; }
      }
      this.on = true;
    }
    // Flytta fram parametern med farten längs kurvan (bara när vi är nära)
    const q0 = routePoint(this.t), q1 = routePoint(this.t + 0.001);
    const dl = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) / 0.001;
    if (Math.hypot(q0[0] - p.x, q0[1] - p.z) < 90) this.t = (this.t + (dt * SPEED) / dl) % (Math.PI * 2);
    let tl = this.t + (60 / dl);
    const tgt = routePoint(tl);
    // Höjd: ALT över den högsta marken strax framför
    let g = 0;
    for (let k = 0; k <= 4; k++) { const s = routePoint(this.t + (k * 40) / dl); g = Math.max(g, gy(s[0], s[1])); }
    const ty = g + ALT;
    let dx = tgt[0] - p.x, dz = tgt[1] - p.z;
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    const k = Math.min(1, dt * 1.2);
    drone.vel.x += (dx * SPEED - drone.vel.x) * k;
    drone.vel.z += (dz * SPEED - drone.vel.z) * k;
    drone.vel.y += (Math.max(-3, Math.min(4, (ty - p.y) * 0.4)) - drone.vel.y) * k;
    p.addScaledVector(drone.vel, dt);
    // Nosen i färdriktningen, lätt framåtlutning och krängning i svängar
    const yaw = Math.atan2(-drone.vel.x, -drone.vel.z);
    const dy = wrap(yaw - drone.yaw);
    drone.yaw += dy * Math.min(1, dt * 2);
    drone.pitch += (0.12 - drone.pitch) * Math.min(1, dt * 3);
    drone.roll += (Math.max(-0.35, Math.min(0.35, -dy * 1.5)) - drone.roll) * Math.min(1, dt * 3);
    drone.throttle = 0;
  }
}
