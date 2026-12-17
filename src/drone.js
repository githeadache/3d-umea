import * as THREE from 'three';
import { digMove } from './dig.js';

// Drönarmodell + flygfysik i "angle mode" med höjdhållning:
// släppta spakar = drönaren planar ut och svävar, som en DJI-drönare.

const G = 9.81;
const RAD = Math.PI / 180;

export const FLIGHT = {
  normal: { tilt: 25 * RAD, climb: 6, yaw: 120 * RAD, drag: 0.3 },
  sport: { tilt: 42 * RAD, climb: 11, yaw: 160 * RAD, drag: 0.27 },
};
export const RADIUS = 0.45;
// Fri flygning (mus + tangentbord): fart i m/s och max acceleration
export const FREE = { normal: { speed: 16, accel: 14 }, sport: { speed: 38, accel: 24 } };

export function createDroneModel() {
  const g = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: '#2a2d31' });
  const accent = new THREE.MeshLambertMaterial({ color: '#e8562a' });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.34), dark);
  g.add(body);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.06), accent);
  nose.position.set(0, 0, -0.18);
  g.add(nose);
  const rotors = [];
  const rotorGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.005, 16);
  const rotorMat = new THREE.MeshBasicMaterial({ color: '#cfd6dc', transparent: true, opacity: 0.35, depthWrite: false });
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.3), dark);
    arm.position.set(x * 0.1, 0, z * 0.1);
    arm.rotation.y = Math.atan2(x, z);
    g.add(arm);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 8), dark);
    motor.position.set(x * 0.2, 0.02, z * 0.2);
    g.add(motor);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.set(x * 0.2, 0.045, z * 0.2);
    g.add(rotor);
    rotors.push(rotor);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), new THREE.MeshBasicMaterial({ color: z < 0 ? '#ffffff' : '#ff2a2a' }));
    led.position.set(x * 0.2, -0.015, z * 0.2);
    g.add(led);
  }
  g.userData.rotors = rotors;
  g.scale.setScalar(1.6);
  return g;
}

export class Drone {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0; // + = nosen ned (framåt)
    this.roll = 0; // + = höger sida ned
    this.throttle = 0;
    this.crashCooldown = 0;
  }

  reset(x, y, z, yaw) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = this.roll = 0;
  }

  // input: { throttle, yaw, pitch, roll } i [-1,1], sport: bool
  // grid: byggnadskollision. Returnerar kollisionsstyrka (0 = ingen).
  update(dt, input, grid) {
    if (input.free) this._free(dt, input);
    else this._angle(dt, input);
    return this._move(dt, grid);
  }

  // Fri flygning: flyg dit du siktar (aim = siktets lutning i radianer)
  _free(dt, input) {
    const f = input.sport ? FREE.sport : FREE.normal;
    const { fwd, strafe, up, aim } = input.free;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), cp = Math.cos(aim), sp = Math.sin(aim);
    const want = new THREE.Vector3(
      -sy * cp * fwd + cy * strafe * 0.75,
      sp * fwd + up * 0.7,
      -cy * cp * fwd - sy * strafe * 0.75,
    );
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(f.speed);
    const acc = want.sub(this.vel).multiplyScalar(fwd || strafe || up ? 2.4 : 1.8);
    if (acc.length() > f.accel) acc.setLength(f.accel);
    this.vel.addScaledVector(acc, dt);
    // Lutning för syns skull: tippa i accelerationens riktning
    const aF = -sy * acc.x - cy * acc.z, aR = cy * acc.x - sy * acc.z;
    const k = Math.min(1, dt * 6);
    this.pitch += (THREE.MathUtils.clamp(Math.atan(aF / G) + this.speed * 0.006, -0.6, 0.6) - this.pitch) * k;
    this.roll += (THREE.MathUtils.clamp(Math.atan(aR / G), -0.6, 0.6) - this.roll) * k;
    this.throttle = THREE.MathUtils.clamp(fwd * 0.6 + up, -1, 1);
  }

  _angle(dt, input) {
    const f = input.sport ? FLIGHT.sport : FLIGHT.normal;
    const k = Math.min(1, dt * 7);
    this.pitch += (input.pitch * f.tilt - this.pitch) * k;
    this.roll += (input.roll * f.tilt - this.roll) * k;
    this.yaw -= input.yaw * f.yaw * dt;
    this.throttle = input.throttle;

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const aF = G * Math.tan(this.pitch), aR = G * Math.tan(this.roll);
    const ax = -sy * aF + cy * aR;
    const az = -cy * aF - sy * aR;
    this.vel.x += (ax - this.vel.x * f.drag) * dt;
    this.vel.z += (az - this.vel.z * f.drag) * dt;
    const targetVy = input.throttle * f.climb;
    this.vel.y += (targetVy - this.vel.y) * Math.min(1, dt * 3);
  }

  _move(dt, grid) {
    const prev = this.pos.clone();
    this.pos.addScaledVector(this.vel, dt);

    let impact = 0;
    if (grid.surface && digMove(prev, this.pos, RADIUS, grid.surface)) { impact = this.speed / 8; this.vel.multiplyScalar(-0.2); }
    const floor = (grid.ground ? grid.ground(this.pos.x, this.pos.z, prev.y) : 0) + RADIUS;
    if (this.pos.y < floor) {
      impact = Math.max(0, -this.vel.y) / 6;
      this.pos.y = floor;
      if (this.vel.y < 0) this.vel.y = 0;
      this.vel.x *= 1 - Math.min(1, dt * 4);
      this.vel.z *= 1 - Math.min(1, dt * 4);
    }
    if (this.pos.y > 600) { this.pos.y = 600; this.vel.y = Math.min(0, this.vel.y); }

    const hit = grid.hit(this.pos.x, this.pos.y, this.pos.z, RADIUS);
    if (hit) {
      const speed = this.vel.length();
      if (prev.y >= hit.top + RADIUS - 0.05) {
        // Landade på taket
        this.pos.y = hit.top + RADIUS;
        if (this.vel.y < 0) this.vel.y = 0;
        this.vel.x *= 0.9; this.vel.z *= 0.9;
        impact = Math.max(impact, speed / 10);
      } else {
        // Studs mot vägg: tillbaka till förra positionen, tappa fart
        this.pos.copy(prev);
        if (grid.hit(this.pos.x, this.pos.y, this.pos.z, RADIUS)) this.pos.y = hit.deck && this.pos.y < (hit.top + hit.base) / 2 ? hit.base - RADIUS - 0.1 : hit.top + RADIUS + 0.1;
        this.vel.multiplyScalar(-0.25);
        impact = Math.max(impact, speed / 8);
      }
    }
    return Math.min(1, impact);
  }

  applyToModel(model, dt) {
    model.position.copy(this.pos);
    model.rotation.set(-this.pitch, this.yaw, -this.roll, 'YXZ');
    const spin = (12 + this.throttle * 6) * dt * 6;
    model.userData.rotors.forEach((r, i) => (r.rotation.y += i % 2 ? spin : -spin));
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
}
