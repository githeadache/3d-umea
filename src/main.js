import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { loadCity } from './city.js';
import { groundAt } from './terrain.js';
import { Autopilot } from './autopilot.js';
import { ArtTour } from './art.js';
import { seasonU, SEASONS } from './season.js';
import { exportCity, download } from './export.js';
let tour = null;
const autopilot = new Autopilot();
const gy = (x, z) => Math.max(0, groundAt(x, z));
import { Drone, createDroneModel } from './drone.js';
import { Input } from './input.js';
import { Course } from './course.js';

const SPAWN = { x: 0, y: 35, z: 0, yaw: Math.PI }; // över Rådhustorget, nosen mot älven

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
// Tonmappning som bara trycker ihop högdagrarna (behåller färgerna)
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
// Skuggor på dator (inte VR/mobil). Solen står stilla, så skuggkartan ritas om bara när man flyttat sig.
const SHADOWS = !matchMedia('(pointer: coarse)').matches && new URLSearchParams(location.search).get('skugga') !== '0';
renderer.shadowMap.enabled = SHADOWS;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
renderer.xr.setFoveation?.(1);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
const SKY = new THREE.Color('#b9d3e6');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 400, 2600);
// Siktavstånd: bara stadsrutor inom avståndet ritas, dimman slutar där.
// V växlar; ?sikt=800 i adressen väljer. VR och mobil börjar kortare.
const VIEW_STEPS = [600, 900, 1300, 2000, 3000];
const viewParam = +new URLSearchParams(location.search).get('sikt');
let viewDist = viewParam || (matchMedia('(pointer: coarse)').matches ? 900 : 2000);
let viewChosen = !!viewParam;
let haze = 1; // vinter: tätare dis
function applyView() {
  scene.fog.near = Math.min(400, viewDist * 0.35) * haze;
  scene.fog.far = viewDist * (haze < 1 ? 0.85 : 1);
}
applyView();

const hemi = new THREE.HemisphereLight('#dfeeff', '#6b6a55', 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
scene.add(sun, sun.target);
const SH_R = 420; // skuggor inom så många meter
if (SHADOWS) {
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -SH_R, right: SH_R, top: SH_R, bottom: -SH_R, near: 100, far: 2400 });
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.25;
}
const sunDir = new THREE.Vector3(0.55, 0.515, 0.657), shAt = new THREE.Vector3(1e9, 0, 0);
let shAge = 0;
function updateShadow(pos, dt) {
  if (!SHADOWS) return;
  const on = !renderer.xr.isPresenting;
  if (sun.castShadow !== on) sun.castShadow = on;
  shAge += dt;
  if (!on || (shAt.distanceTo(pos) < 60 && shAge < 4)) return;
  shAge = 0; shAt.copy(pos);
  // Centrera framför kameran, på marknivå
  const x = pos.x - Math.sin(rig.rotation.y) * SH_R * 0.55, z = pos.z - Math.cos(rig.rotation.y) * SH_R * 0.55, y = gy(x, z);
  sun.target.position.set(x, y, z); sun.target.updateMatrixWorld();
  sun.position.set(x, y, z).addScaledVector(sunDir, 1200);
  renderer.shadowMap.needsUpdate = true;
}

// Himmelskupol med gradient (följer kameran)
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(3000, 24, 12),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#4f86c6') }, horizon: { value: SKY }, sunDir: { value: new THREE.Vector3(-0.5, 0.8, 0.6).normalize() }, sunCol: { value: new THREE.Color('#fff4e0') }, glow: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    // Solskenet (glow) syns bara när solen står lågt (vinter)
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunCol; uniform float glow; varying vec3 vP; void main(){ vec3 d = normalize(vP); float h = clamp(d.y * 2.2, 0.0, 1.0); vec3 c = mix(horizon, top, h); float s = max(dot(d, sunDir), 0.0); c += sunCol * glow * (pow(s, 900.0) * 1.6 + pow(s, 40.0) * 0.35 + pow(s, 6.0) * 0.18); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
  }),
);
skyDome.renderOrder = -10;
scene.add(skyDome);

// Ljus per årstid. Vinter: låg sol i söder (~7° över horisonten), varmt ljus, grå himmel och dis.
const LIGHT = {
  summer: { sky: '#b9d3e6', top: '#4f86c6', hemiSky: '#dfeeff', hemiGround: '#6b6a55', hemi: 1.35, sun: '#fff0d8', sunI: 3.1, dir: [0.55, 0.515, 0.657], glow: 0, haze: 1 },
  autumn: { sky: '#c4d2dc', top: '#5f88b8', hemiSky: '#e6ebf0', hemiGround: '#6b6250', hemi: 1.5, sun: '#ffe7c4', sunI: 2.6, dir: [0.6, 0.4, 0.72], glow: 0.3, haze: 0.85 },
  winter: { sky: '#c3c8cd', top: '#8a97a6', hemiSky: '#d3d9e0', hemiGround: '#8c929a', hemi: 1.35, sun: '#ffc896', sunI: 1.5, dir: [0.35, 0.13, 1], glow: 1, haze: 0.55 },
};
function applySeasonLight(season) {
  const L = season === 3 ? LIGHT.winter : season === 2 ? LIGHT.autumn : LIGHT.summer;
  SKY.set(L.sky);
  scene.fog.color.copy(SKY);
  skyDome.material.uniforms.top.value.set(L.top);
  skyDome.material.uniforms.sunCol.value.set(L.sun);
  skyDome.material.uniforms.glow.value = L.glow;
  hemi.color.set(L.hemiSky); hemi.groundColor.set(L.hemiGround); hemi.intensity = L.hemi;
  sun.color.set(L.sun); sun.intensity = L.sunI;
  sunDir.set(...L.dir).normalize(); shAge = 99;
  sun.target.position.set(0, 0, 0); sun.position.copy(sunDir);
  skyDome.material.uniforms.sunDir.value.copy(sunDir);
  haze = L.haze; applyView();
}

// Spelarens rigg: följer drönaren. Kameran är barn så att VR-huvudet rör sig fritt i riggen.
const rig = new THREE.Group();
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.2, 4000);
const crosshair = document.getElementById('crosshair');
rig.add(camera);
scene.add(rig);

const drone = new Drone();
const model = createDroneModel();
scene.add(model);
const input = new Input(renderer);

// HUD: kroppslåst panel nedanför synfältet
const hudCanvas = document.createElement('canvas');
hudCanvas.width = 512; hudCanvas.height = 230;
const hudCtx = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas);
hudTex.colorSpace = THREE.SRGBColorSpace;
const hud = new THREE.Mesh(
  new THREE.PlaneGeometry(0.64, 0.2875),
  new THREE.MeshBasicMaterial({ map: hudTex, toneMapped: false, transparent: true, depthTest: false, fog: false }),
);
hud.renderOrder = 999;
hud.position.set(0, -0.42, -1.0);
hud.rotation.x = -0.45;
rig.add(hud);

// Pil som pekar mot nästa ring
const arrow = new THREE.Group();
const arrowMat = new THREE.MeshBasicMaterial({ color: '#ffb347', depthTest: false, fog: false, transparent: true, opacity: 0.9 });
const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 10).rotateX(Math.PI / 2).translate(0, 0, 0.05), arrowMat);
const arrowTail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 6).rotateX(Math.PI / 2).translate(0, 0, -0.04), arrowMat);
arrowHead.renderOrder = arrowTail.renderOrder = 998;
arrow.add(arrowHead, arrowTail);
arrow.position.set(0, -0.12, -0.7);
rig.add(arrow);
const course = new Course(scene);

const CAM_MODES = ['fpv', 'chase'];
let camMode = 'chase';
let lookPitch = 0; // musens upp/ned-blick (radianer, + = uppåt)
const chaseYaw = { v: SPAWN.yaw };

let city = null;
// Trafik (bilar, bussar, gående): av från början. G växlar, ?trafik=1 i adressen slår på.
let trafficOn = new URLSearchParams(location.search).get('trafik') === '1', trafficShown = null;
const statusEl = document.getElementById('status');

// Versionsnummer mot webbläsarens cache (gammal data + ny kod får inte blandas)
const DATA_VERSION = '?v=36';
loadCity(renderer, new URL('../data/umea.json', import.meta.url), DATA_VERSION).then((c) => {
  city = c;
  scene.add(c.group);
  if (SHADOWS) c.group.traverse((o) => {
    if (!o.isMesh || o.userData.flat) return;
    o.castShadow = !o.userData.noCast; o.receiveShadow = true;
  });
  applySeasonLight(seasonU.value);
  course.setGround(gy);
  tour = new ArtTour(c.art, c.grid);
  tour.attach(camera);
  statusEl.textContent = `Umeå laddat – ${c.stats.buildings} byggnader, ${c.stats.trees} träd`;
  console.log("city stats", JSON.stringify(c.stats));
  setTimeout(() => statusEl.remove(), 2500);
  resetDrone();
}).catch((e) => {
  statusEl.textContent = 'Kunde inte ladda kartan: ' + e.message;
  console.error(e);
});

function resetDrone() {
  drone.reset(SPAWN.x, SPAWN.y + gy(SPAWN.x, SPAWN.z), SPAWN.z, SPAWN.yaw);
  chaseYaw.v = SPAWN.yaw;
  lookPitch = 0;
  course.reset();
}

// Ljud: bara signalen vid ringbanans ringar (inget motorljud). Startar vid första
// interaktion, vilket webbläsaren kräver.
let audio = null;
function startAudio() {
  if (audio) return;
  audio = { ctx: new AudioContext() };
}
function chime(final) {
  if (!audio) return;
  const { ctx } = audio;
  const notes = final ? [660, 880, 1320] : [880, 1320];
  notes.forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    const t = ctx.currentTime + i * 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (final ? 0.6 : 0.3));
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.7);
  });
}
const closeHelp = () => document.getElementById('help')?.removeAttribute('open');
addEventListener('keydown', closeHelp, { once: true });
renderer.domElement.addEventListener('pointerdown', closeHelp, { once: true });
addEventListener('pointerdown', startAudio);
addEventListener('keydown', startAudio);
renderer.xr.addEventListener('sessionstart', () => { startAudio(); audio?.ctx.resume(); if (!viewChosen) { viewDist = 900; applyView(); } });

function updateCamera(dt) {
  const inVR = renderer.xr.isPresenting;
  const k = 1 - Math.exp(-dt * 4);
  // Vid ett konstverk ser man genom drönarens kamera, som på fotot
  const mode = (tour?.on && tour.phase === 'view') || city?.bus?.riding ? 'fpv' : camMode;
  // Smidig gir för kameran så att svängar inte rycker
  let d = drone.yaw - chaseYaw.v;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  chaseYaw.v += d * (mode === 'fpv' ? 1 - Math.exp(-dt * 12) : k);

  if (mode === 'fpv') {
    // Stabiliserad FPV: horisonten hålls rak i VR (mot åksjuka)
    rig.position.copy(drone.pos);
    rig.position.y += 0.15;
    rig.rotation.set(0, chaseYaw.v, 0);
    model.visible = false;
    if (!inVR) camera.rotation.set(lookPitch, 0, 0);
  } else {
    // Kameran kretsar runt drönaren när man tittar upp/ned med musen
    const a = inVR ? 0.32 : THREE.MathUtils.clamp(0.32 - lookPitch, -0.35, 1.3);
    const dist = 6;
    const target = new THREE.Vector3(
      drone.pos.x + Math.sin(chaseYaw.v) * Math.cos(a) * dist,
      drone.pos.y + Math.sin(a) * dist,
      drone.pos.z + Math.cos(chaseYaw.v) * Math.cos(a) * dist,
    );
    rig.position.lerp(target, 1 - Math.exp(-dt * 8));
    rig.position.y = Math.max(rig.position.y, gy(rig.position.x, rig.position.z) + 0.8);
    rig.rotation.set(0, chaseYaw.v, 0);
    model.visible = true;
    if (!inVR) camera.rotation.set(-a + 0.1, 0, 0);
  }
  // Konstrundan zoomar till samma bildvinkel som fotot
  if (!inVR) { const f = tour?.fov() ?? 80; if (Math.abs(camera.fov - f) > 0.02) { camera.fov += (f - camera.fov) * (1 - Math.exp(-dt * 2.5)); camera.updateProjectionMatrix(); } }
  skyDome.position.copy(rig.position);
  city?.setView(rig.position, viewDist + 100);
}

const _tmp = new THREE.Vector3();
function updateArrow() {
  arrow.visible = course.active && course.finished == null;
  if (!arrow.visible) return;
  // Pilen sitter i riggen; räkna om ringens läge till riggens koordinater
  rig.updateMatrixWorld();
  arrow.lookAt(course.current.center);
  const d = _tmp.copy(course.current.center).sub(drone.pos).length();
  arrowMat.opacity = d < 25 ? 0.25 : 0.9;
}

// Minikartan: i VR nere till vänster i riggen (titta ned åt vänster), på skärmen fast i nedre högra hörnet
function placeMinimap(dt) {
  const mm = city?.minimap;
  if (!mm) return;
  const m = mm.mesh, vr = renderer.xr.isPresenting;
  const parent = vr ? rig : camera;
  if (m.parent !== parent) parent.add(m);
  if (vr) {
    m.position.set(-0.34, -0.36, -0.82); m.rotation.set(-0.5, 0.35, 0); m.scale.setScalar(0.24);
  } else {
    const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), hw = hh * camera.aspect;
    const s = Math.min(hh * 0.8, hw * 0.45);
    m.position.set(hw - s / 2 - 0.03, -hh + s / 2 + 0.03, -1); m.rotation.set(0, 0, 0); m.scale.setScalar(s);
  }
  const ride = city.bus?.riding;
  const p = ride ? ride.pos : drone.pos;
  mm.update(dt, p, rig.rotation.y, drone.pos.y - gy(drone.pos.x, drone.pos.z), ride, city.bus?.linesVisible);
}

// Export av 3D-kartan (glTF)
async function exportGLB(all) {
  if (!city) return null;
  const el = document.getElementById('exp-status');
  if (el) el.textContent = 'Exporterar …';
  await new Promise((r) => setTimeout(r, 30));
  try {
    const blob = await exportCity(city, city.meta, all ? {} : { center: drone.pos, radius: 800 });
    const name = all ? 'umea-3d.glb' : `umea-3d_${Math.round(drone.pos.x)}_${Math.round(drone.pos.z)}.glb`;
    if (el) el.textContent = `Klart: ${name} (${(blob.size / 1e6).toFixed(1)} MB)`;
    return { blob, name };
  } catch (e) {
    console.error(e);
    if (el) el.textContent = 'Exporten misslyckades: ' + e.message;
    return null;
  }
}
document.getElementById('exp-near')?.addEventListener('click', async () => { const r = await exportGLB(false); if (r) download(r.blob, r.name); });
document.getElementById('exp-all')?.addEventListener('click', async () => { const r = await exportGLB(true); if (r) download(r.blob, r.name); });

document.getElementById('traffic-btn')?.addEventListener('click', () => input._queued.add('traffic'));

let hudTimer = 0;
function drawHud() {
  const g = hudCtx;
  g.clearRect(0, 0, 512, 230);
  g.fillStyle = 'rgba(10,18,28,0.55)';
  g.beginPath(); g.roundRect(4, 4, 504, 222, 22); g.fill();
  g.fillStyle = '#e9f2f8';
  g.font = '600 44px system-ui, sans-serif';
  g.textBaseline = 'middle';
  const kmh = Math.round(drone.speed * 3.6);
  g.fillText(`${kmh} km/h`, 26, 58);
  g.fillText(`${Math.round(drone.pos.y - gy(drone.pos.x, drone.pos.z))} m`, 280, 58);
  g.font = '500 26px system-ui, sans-serif';
  g.fillStyle = input.state.sport ? '#ffb347' : '#9fc4dd';
  g.fillText(input.state.sport ? 'SPORT' : 'NORMAL', 26, 118);
  g.fillStyle = '#9fc4dd';
  g.fillText(camMode === 'fpv' ? 'FPV' : 'TREDJE PERSON', 160, 118);
  const heading = ((-drone.yaw * 180) / Math.PI) % 360;
  const dirs = ['N', 'NO', 'O', 'SO', 'S', 'SV', 'V', 'NV'];
  g.fillText(dirs[Math.round(((heading + 360) % 360) / 45) % 8], 420, 118);
  g.fillStyle = 'rgba(255,255,255,0.15)';
  g.fillRect(26, 148, 460, 2);
  const msg = course.message;
  g.font = msg ? '700 28px system-ui, sans-serif' : '500 22px system-ui, sans-serif';
  g.fillStyle = msg ? '#ffd27a' : '#e9f2f8';
  g.fillText(msg ? msg.text : city?.bus?.riding ? city.bus.rideText() : tour?.on ? tour.hudText() : autopilot.on ? 'AUTOPILOT · åtta över centrum och Universitetet' : course.status(), 26, 188, 460);
  hudTex.needsUpdate = true;
}

window.__renderer = renderer; window.__scene = scene;
window.__sim = { drone, course, autopilot, get tour() { return tour; }, get city() { return city; }, setLook: (p) => { lookPitch = p; }, exportGLB, setSeason: (v) => { seasonU.value = v; applySeasonLight(v); }, setCam: (m) => { camMode = m; }, get camMode() { return camMode; } };

const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);
  hud.position.y = renderer.xr.isPresenting ? -0.42 : -0.6;
  const inp = input.poll();
  if (input.pressed.has('view')) {
    const i = VIEW_STEPS.findIndex((v) => v >= viewDist);
    viewDist = VIEW_STEPS[(i + 1) % VIEW_STEPS.length]; viewChosen = true; applyView();
    course.message = { text: `Sikt ${viewDist} m`, ttl: 2 }; hudTimer = 0;
  }
  if (input.pressed.has('camera') && !city?.bus?.riding) camMode = CAM_MODES[(CAM_MODES.indexOf(camMode) + 1) % CAM_MODES.length];
  if (input.pressed.has('reset')) resetDrone();
  if (input.pressed.has('course')) { course.setActive(!course.active); hudTimer = 0; }
  // Musen siktar: sidled svänger drönaren, upp/ned är siktets lutning (flygriktning)
  if (input.look && !renderer.xr.isPresenting) {
    drone.yaw -= input.look.dx * 0.0025;
    chaseYaw.v -= input.look.dx * 0.0025;
    lookPitch = THREE.MathUtils.clamp(lookPitch - input.look.dy * 0.0025, -1.3, 1.1);
  }
  input.aim = lookPitch;
  // Vid ett fotograferat konstverk göms instrumenten, så att vyn blir ren som fotot
  const clean = !renderer.xr.isPresenting && tour?.fov() != null; hud.visible = !clean; if (city) city.minimap.hidden = clean;
  crosshair.style.display = !renderer.xr.isPresenting && camMode === 'fpv' && !clean ? 'block' : 'none';

  // Konstrundan: K startar/avslutar, N/B nästa/förra verk
  if (tour && input.pressed.has('art')) {
    if (tour.on) { tour.stop(); course.message = { text: 'Konstrundan avslutad', ttl: 2 }; }
    else { if (course.active) course.setActive(false); closeHelp(); tour.start(drone.pos); course.message = { text: 'Konstrundan – luta dig tillbaka', ttl: 3 }; }
    hudTimer = 0;
  }
  // Bussar: J (Quest: vänster grepp) åker med / byter linje, L visar/döljer linjerna
  const bus = city?.bus;
  if (bus?.lines.length && input.pressed.has('bus')) {
    if (tour?.on) tour.stop();
    if (course.active) course.setActive(false);
    closeHelp();
    const cur = bus.riding ? bus.riding.li : -1;
    const ln = bus.ride((cur + 1) % bus.lines.length, drone.pos);
    bus.lookYaw = 0; lookPitch = bus.view === 'chase' ? -0.32 : -0.08;
    course.message = { text: `Buss ${ln.ref} – luta dig tillbaka (J byter linje)`, ttl: 3 }; hudTimer = 0;
  }
  if (bus?.riding && (input.pressed.has('next') || input.pressed.has('prev'))) {
    const n = bus.lines.length, li = (bus.riding.li + (input.pressed.has('next') ? 1 : n - 1)) % n;
    const ln = bus.ride(li, drone.pos);
    bus.lookYaw = 0;
    course.message = { text: `Buss ${ln.ref}`, ttl: 2 }; hudTimer = 0;
  }
  // C i bussen: växla mellan vy bakom bussen och förarplatsen
  if (bus?.riding && input.pressed.has('camera')) {
    const v = bus.toggleView();
    lookPitch = v === 'chase' ? -0.32 : -0.08; bus.lookYaw = 0;
    course.message = { text: v === 'chase' ? 'Vy: bakom bussen' : 'Vy: förarplatsen', ttl: 2 }; hudTimer = 0;
  }
  // Årstid: Y (B på höger Quest-kontroll, A på handkontroll) – vår, sommar, höst, vinter
  if (city?.minimap && input.pressed.has('map')) {
    city.minimap.visible = !city.minimap.visible;
    course.message = { text: city.minimap.visible ? 'Karta visas' : 'Karta dold', ttl: 2 }; hudTimer = 0;
  }
  if (input.pressed.has('season')) {
    seasonU.value = (seasonU.value + 1) % 4;
    applySeasonLight(seasonU.value);
    course.message = { text: SEASONS[seasonU.value].text, ttl: 2.5 }; hudTimer = 0;
  }
  if (city && input.pressed.has('traffic')) {
    trafficOn = !trafficOn;
    course.message = { text: trafficOn ? 'Trafik på' : 'Trafik av', ttl: 2 }; hudTimer = 0;
  }
  if (bus && input.pressed.has('lines')) {
    bus.setLinesVisible(!bus.linesVisible);
    course.message = { text: bus.linesVisible ? 'Busslinjer visas' : 'Busslinjer dolda', ttl: 2 }; hudTimer = 0;
  }
  if (tour?.on && input.pressed.has('next')) { tour.next(1); hudTimer = 0; }
  if (tour?.on && input.pressed.has('prev')) { tour.next(-1); hudTimer = 0; }
  // Autopilot när ingen styr på 10 s (inte under ringbanan)
  const f = inp.free;
  const menuKeys = ['art', 'next', 'prev', 'bus', 'lines', 'view', 'season', 'map', 'traffic'];
  const steering = [...input.pressed].some((k) => !menuKeys.includes(k) && !(k === 'camera' && bus?.riding)) ||
    Math.abs(inp.throttle) + Math.abs(inp.yaw) + Math.abs(inp.pitch) + Math.abs(inp.roll) > 0.05 ||
    (f && (f.fwd || f.strafe || f.up));
  const active = steering || (input.look && (input.look.dx || input.look.dy));
  // I bussen får man titta runt med musen; styrning (spakar, tangenter) kliver av
  if (bus?.riding && steering) {
    bus.stopRide(); drone.pos.y += 2; drone.vel.set(0, 0, 0);
    course.message = { text: 'Du klev av bussen – J för att åka igen', ttl: 3 }; hudTimer = 0;
  }
  if (tour?.on && active) { tour.stop(); course.message = { text: 'Konstrundan pausad – K för att fortsätta', ttl: 3 }; hudTimer = 0; }
  const auto = city && autopilot.tick(dt, active, course.active || tour?.on || !!bus?.riding);
  const riding = !!bus?.riding, shown = trafficOn + '|' + riding;
  if (city && trafficShown !== shown) {
    if (trafficShown === null) city.traffic?.update(dt, bus?.buses, drone.pos); // tänder trafikljusen
    trafficShown = shown; city.setTraffic(trafficOn, riding);
    const tb = document.getElementById('traffic-btn'); if (tb) tb.textContent = trafficOn ? 'Slå av' : 'Slå på';
  }
  if (trafficOn || riding) bus?.update(dt);
  // Färre bilar i VR (Quest-processorn)
  if (trafficOn && city?.traffic) { const want = renderer.xr.isPresenting ? 190 : city.traffic.cars.length; if (city.traffic.active !== want) city.traffic.setActive(want); }
  if (trafficOn) city?.traffic?.update(dt, bus?.buses, drone.pos);
  for (const name of bus?.events || []) { course.message = { text: name, ttl: 4 }; hudTimer = 0; }
  if (bus?.riding) {
    if (input.look && !renderer.xr.isPresenting) bus.lookYaw = THREE.MathUtils.clamp((bus.lookYaw || 0) - input.look.dx * 0.0025, -2.6, 2.6);
    bus.seat(drone, dt);
    drone.yaw += bus.lookYaw || 0;
  } else if (tour?.on) {
    tour.xr = renderer.xr.isPresenting;
    const want = tour.fly(dt, drone);
    lookPitch += (THREE.MathUtils.clamp(want, -1.2, 0.6) - lookPitch) * Math.min(1, dt * 2);
  } else if (auto) {
    autopilot.fly(dt, drone, gy);
    if (Math.abs(lookPitch) > 0.01) lookPitch *= 1 - Math.min(1, dt * 1.5);
  } else if (city) {
    // Fysiken i delsteg så att snabba flygningar inte går igenom väggar
    const steps = Math.ceil(dt / (1 / 120));
    let impact = 0;
    const prev = new THREE.Vector3();
    for (let i = 0; i < steps; i++) {
      prev.copy(drone.pos);
      impact = Math.max(impact, drone.update(dt / steps, inp, city.grid));
      const res = course.check(prev, drone.pos);
      if (res) { chime(res === 'finish'); input.rumble(res === 'finish' ? 1 : 0.4); hudTimer = 0; }
    }
    if (impact > 0.15) input.rumble(Math.min(1, impact));
  }
  drone.applyToModel(model, dt);
  city?.update?.(time / 1000);
  course.update(dt);
  updateCamera(dt);
  updateArrow();
  if (city) updateShadow(rig.position, dt);

  placeMinimap(dt);
  hudTimer -= dt;
  if (hudTimer <= 0) { drawHud(); hudTimer = 0.15; }
  renderer.render(scene, camera);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
