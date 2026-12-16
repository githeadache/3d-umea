import * as THREE from 'three';

// Minikarta: rund, halvgenomskinlig, roterar med färdriktningen (framåt = uppåt).
// Grundkartan (mark, vatten, gator, hus) ritas en gång till en stor canvas;
// varje uppdatering klipper ut en cirkel runt drönaren och lägger busslinjerna ovanpå.
const MPP = 2.5; // meter per pixel i grundkartan
const S = 320, C = S / 2, R = 150; // minikartans canvas, mitt och radie (px)

function baseMap(data) {
  const B = data.bounds;
  const x0 = B.x0, z0 = B.z0;
  const W = Math.ceil((B.x1 - x0) / MPP), H = Math.ceil((B.z1 - z0) / MPP);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const X = (x) => (x - x0) / MPP, Z = (z) => (z - z0) / MPP;
  const poly = (r) => {
    g.beginPath();
    r.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
    g.closePath();
  };
  const line = (p) => {
    g.beginPath();
    p.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
  };
  g.fillStyle = '#d9d5c8'; g.fillRect(0, 0, W, H);
  for (const a of data.green || []) {
    g.fillStyle = a.k === 'forest' || a.k === 'wood' ? '#9dbb86' : '#b5d09a';
    poly(a.r); g.fill();
  }
  g.fillStyle = '#cdc8bd';
  for (const a of data.paved || []) { poly(a.r); g.fill(); }
  g.fillStyle = '#78aad2';
  for (const a of data.water || []) { poly(a.r); g.fill('evenodd'); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  // Gator: först kant, sedan fyllning (större vägar ovanpå)
  const minor = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'steps', 'track', 'bridleway']);
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  for (const r of data.roads) if (minor.has(r.k)) { g.lineWidth = 0.8; line(r.p); g.stroke(); }
  const major = data.roads.filter((r) => !minor.has(r.k)).sort((a, b) => a.w - b.w);
  g.strokeStyle = '#a49e92';
  for (const r of major) { g.lineWidth = Math.max(1.5, r.w / MPP) + 1.2; line(r.p); g.stroke(); }
  for (const r of major) {
    g.strokeStyle = r.w >= 9 ? '#fff3cf' : '#ffffff';
    g.lineWidth = Math.max(1.2, r.w / MPP); line(r.p); g.stroke();
  }
  g.strokeStyle = '#7c7c7c'; g.lineWidth = 1;
  for (const r of data.rail || []) { line(r.p); g.stroke(); }
  g.fillStyle = '#a89c90';
  for (const b of data.buildings) { poly(b.r); g.fill(); }
  return { cv, x0, z0, W, H };
}

export function createMinimap(data, bus) {
  const base = baseMap(data);
  // Linjernas geometri ur datan (samma ref som i bussystemet)
  const byRef = Object.fromEntries((data.bus || []).map((l) => [l.ref, l]));
  const lines = (bus?.lines || []).map((ln) => {
    const src = byRef[ln.ref];
    const paths = (src?.d || []).map((d) => {
      const pts = [];
      for (let i = 0; i < d.p.length; i += 2) pts.push([d.p[i], d.p[i + 1]]);
      return pts;
    });
    const stops = (data.busStops || []).filter((s) => s[2].includes(ln.ref)).map((s) => [s[0], s[1]]);
    return { ref: ln.ref, col: ln.col, paths, stops };
  });

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }),
  );
  mesh.renderOrder = 999;

  let range = 400, timer = 0;
  function stroke(pts) {
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.stroke();
  }

  function draw(px, pz, yaw, riding, linesVisible) {
    const k = R / range; // px per meter
    const px1 = 1 / k; // en pixel i meter
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(C, C, R, 0, Math.PI * 2); ctx.clip();
    ctx.translate(C, C); ctx.rotate(yaw); ctx.scale(k, k); ctx.translate(-px, -pz);
    ctx.globalAlpha = 0.72;
    const half = range * 1.45;
    ctx.fillStyle = '#c9c4b6';
    ctx.fillRect(px - half, pz - half, half * 2, half * 2);
    // Utsnitt av grundkartan runt drönaren
    const sx = Math.max(0, Math.floor((px - half - base.x0) / MPP)), sy = Math.max(0, Math.floor((pz - half - base.z0) / MPP));
    const ex = Math.min(base.W, Math.ceil((px + half - base.x0) / MPP)), ey = Math.min(base.H, Math.ceil((pz + half - base.z0) / MPP));
    if (ex > sx && ey > sy) ctx.drawImage(base.cv, sx, sy, ex - sx, ey - sy, base.x0 + sx * MPP, base.z0 + sy * MPP, (ex - sx) * MPP, (ey - sy) * MPP);
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const li = riding ? riding.li : -1;
    // Övriga linjer tunt (om linjerna visas), linjen man åker tjockt
    if (linesVisible || li >= 0) {
      lines.forEach((ln, i) => {
        if (i === li) return;
        if (!linesVisible) return;
        ctx.strokeStyle = ln.col; ctx.globalAlpha = li >= 0 ? 0.35 : 0.8;
        ctx.lineWidth = (li >= 0 ? 2 : 3) * px1;
        for (const p of ln.paths) stroke(p);
      });
      ctx.globalAlpha = 1;
    }
    if (li >= 0) {
      const ln = lines[li];
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 10 * px1;
      for (const p of ln.paths) stroke(p);
      ctx.strokeStyle = ln.col; ctx.lineWidth = 6.5 * px1;
      for (const p of ln.paths) stroke(p);
      // Hållplatser
      ctx.fillStyle = '#fff'; ctx.strokeStyle = ln.col; ctx.lineWidth = 2 * px1;
      for (const [x, z] of ln.stops) { ctx.beginPath(); ctx.arc(x, z, 4.5 * px1, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
    // Bussar på linjen (eller alla bussar när man flyger)
    for (const b of bus?.buses || []) {
      if (b === riding) continue;
      if (li >= 0 ? b.li !== li : !linesVisible) continue;
      ctx.fillStyle = lines[b.li].col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * px1;
      ctx.beginPath(); ctx.arc(b.pos.x, b.pos.z, 4 * px1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();

    // Ring, norrpil och egen position
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(15,25,35,0.75)';
    ctx.beginPath(); ctx.arc(C, C, R, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.arc(C, C, R - 2.5, 0, Math.PI * 2); ctx.stroke();
    const nx = C + Math.sin(yaw) * (R - 2), ny = C - Math.cos(yaw) * (R - 2);
    ctx.fillStyle = 'rgba(15,25,35,0.85)'; ctx.beginPath(); ctx.arc(nx, ny, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff6b5a'; ctx.font = '700 17px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 1);
    const col = li >= 0 ? lines[li].col : '#ffffff';
    ctx.fillStyle = col; ctx.strokeStyle = li >= 0 ? '#fff' : '#1a2430'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(C, C - 13); ctx.lineTo(C + 9, C + 9); ctx.lineTo(C, C + 4); ctx.lineTo(C - 9, C + 9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    if (li >= 0) {
      // Linjenummer nere på ringen
      ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(C - 26, S - 30, 52, 26, 8); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '700 18px system-ui, sans-serif'; ctx.fillText(lines[li].ref, C, S - 16);
    }
    // Skala: meter för en fjärdedels radie
    const m = range / 2 > 400 ? Math.round(range / 2 / 100) * 100 : Math.round(range / 2 / 50) * 50;
    const w = m * k;
    ctx.fillStyle = 'rgba(15,25,35,0.7)'; ctx.beginPath(); ctx.roundRect(C - w / 2 - 8, 22, w + 16, 22, 6); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(C - w / 2, 38); ctx.lineTo(C + w / 2, 38); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, C, 29);
    tex.needsUpdate = true;
  }

  return {
    mesh,
    visible: true,
    // h = höjd över marken. Åker man buss visas ~1,6 km tvärs över, annars beror skalan på höjden.
    update(dt, pos, yaw, h, riding, linesVisible) {
      mesh.visible = this.visible && !this.hidden;
      if (!mesh.visible) return;
      const want = riding ? 800 : THREE.MathUtils.clamp(250 + h * 1.6, 250, 1600);
      range += (want - range) * Math.min(1, dt * 2);
      timer -= dt;
      if (timer > 0) return;
      timer = 1 / 20;
      draw(pos.x, pos.z, yaw, riding, linesVisible);
    },
  };
}
