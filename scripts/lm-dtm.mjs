// Lantmäteriets Markhöjdmodell Nedladdning, grid 1+ (laserskannad kal mark, 1 m, CC BY 4.0).
// Filerna (COG, 10×10 km, SWEREF99 TM + RH2000) hämtas via Lantmäteriets STAC-katalog.
// Nedladdningen kräver ett Geotorget-konto med produkten beställd: sätt miljövariablerna
// LM_USER och LM_PASS. Bara de delar av filerna som behövs läses (HTTP range), i en
// lägre upplösningsnivå om filen har sådana. Resultatet sparas i cachen, så att senare
// körningar inte behöver inloggning.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fromUrl } from 'geotiff';

const STAC = 'https://api.lantmateriet.se/stac-hojd/v1';

export { toSweref } from '../src/geo.js';
import { toSweref } from '../src/geo.js';

// Returnerar ett lokalt raster { x0, z0, res, w, h, d: Float32Array } (NaN där data saknas),
// eller null om varken cache eller inloggning finns.
export async function loadDTM({ ORIGIN, LIM, margin = 400, res = 2, cacheDir }) {
  await mkdir(cacheDir, { recursive: true });
  const x0 = Math.floor((LIM.x0 - margin) / res) * res, z0 = Math.floor((LIM.z0 - margin) / res) * res;
  const w = Math.ceil((LIM.x1 + margin - x0) / res) + 1, h = Math.ceil((LIM.z1 + margin - z0) / res) + 1;
  const key = `dtm_${x0}_${z0}_${w}x${h}_${res}m`;
  const file = new URL(key + '.f32', cacheDir);
  try {
    const buf = await readFile(file);
    console.log(`Markhöjdmodell (Lantmäteriet) ur cache: ${w}×${h} à ${res} m`);
    return { x0, z0, res, w, h, d: new Float32Array(buf.buffer, buf.byteOffset, w * h) };
  } catch {}
  const user = process.env.LM_USER, pass = process.env.LM_PASS;
  if (!user || !pass) {
    console.log('Markhöjdmodell: ingen cache och ingen inloggning (LM_USER/LM_PASS) – använder AWS Terrain Tiles');
    return null;
  }
  const R = 6378137;
  const kx = (Math.PI / 180) * R * Math.cos((ORIGIN.lat * Math.PI) / 180), kz = (Math.PI / 180) * R;
  const ll = (x, z) => [ORIGIN.lat - z / kz, ORIGIN.lon + x / kx];
  // Lokala koordinater → SWEREF för varje pixel, och områdets gränser i SWEREF
  const E = new Float64Array(w * h), N = new Float64Array(w * h);
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [lat, lon] = ll(x0 + i * res, z0 + j * res), [e, n] = toSweref(lat, lon), k = j * w + i;
    E[k] = e; N[k] = n;
    e0 = Math.min(e0, e); e1 = Math.max(e1, e); n0 = Math.min(n0, n); n1 = Math.max(n1, n);
  }
  const [la0, lo0] = ll(x0, z0 + h * res), [la1, lo1] = ll(x0 + w * res, z0);
  const items = [];
  let url = `${STAC}/collections/dtm-cog/items?bbox=${lo0},${la0},${lo1},${la1}&limit=100`;
  while (url) {
    const j = await (await fetch(url)).json();
    items.push(...j.features);
    url = j.links?.find((l) => l.rel === 'next')?.href;
  }
  console.log(`Markhöjdmodell: ${items.length} rutor från Lantmäteriet`);
  const headers = { Authorization: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64') };
  const d = new Float32Array(w * h).fill(NaN);
  for (const it of items) {
    const [bx0, by0, bx1, by1] = it.assets.data['proj:bbox'];
    const ex0 = Math.max(bx0, Math.floor(e0) - 4), ex1 = Math.min(bx1, Math.ceil(e1) + 4);
    const ny0 = Math.max(by0, Math.floor(n0) - 4), ny1 = Math.min(by1, Math.ceil(n1) + 4);
    if (ex1 <= ex0 || ny1 <= ny0) continue;
    const auth = await fetch(it.assets.data.href, { headers: { ...headers, Range: 'bytes=0-15' } });
    if (auth.status === 401 || auth.status === 403)
      throw new Error(`Lantmäteriet svarade ${auth.status}: kontrollera LM_USER/LM_PASS och att Markhöjdmodell Nedladdning, grid 1+ är beställd på Geotorget`);
    const tiff = await fromUrl(it.assets.data.href, { headers, allowFullFile: false });
    const W = Math.round((ex1 - ex0) / res), H = Math.round((ny1 - ny0) / res);
    const img = await tiff.getImage();
    const nod = img.getGDALNoData();
    const [r] = await tiff.readRasters({ bbox: [ex0, ny0, ex1, ny1], width: W, height: H, resampleMethod: 'bilinear' });
    // Bilinjär sampling i den lästa rutan (rad 0 = norr)
    let n = 0;
    for (let k = 0; k < w * h; k++) {
      const fx = (E[k] - ex0) / res - 0.5, fy = (ny1 - N[k]) / res - 0.5;
      if (fx < 0 || fy < 0 || fx > W - 1.001 || fy > H - 1.001) continue;
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, q = j * W + i;
      const a = r[q], b = r[q + 1], c = r[q + W], e = r[q + W + 1];
      if ([a, b, c, e].some((z) => z === nod || z < -100 || !Number.isFinite(z))) continue;
      d[k] = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v; n++;
    }
    console.log(`  ${it.id}: ${W}×${H} lästa, ${n} punkter`);
  }
  await writeFile(file, Buffer.from(d.buffer));
  return { x0, z0, res, w, h, d };
}
