// Foton av konstverken från Wikimedia Commons (via OSM-taggarna wikimedia_commons
// eller Wikidata P18). Bilderna lagras inte i repot: klienten laddar Commons
// miniatyr direkt och visar fotograf och licens. Kamerapositionen (om fotot har
// en) används för att ställa drönaren där fotografen stod.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const UA = { 'User-Agent': 'umea-drone-vr/1.0 (open-source WebXR city model)' };
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

async function json(url) {
  for (let k = 0; k < 3; k++) {
    try { const r = await fetch(url, { headers: UA }); if (r.ok) return await r.json(); } catch {}
    await new Promise((s) => setTimeout(s, 1500));
  }
  return null;
}

export async function artPhotos(list, { cacheDir, proj }) {
  await mkdir(cacheDir, { recursive: true });
  const cf = new URL('photos.json', cacheDir);
  let cache = {};
  try { cache = JSON.parse(await readFile(cf, 'utf8')); } catch {}
  let n = 0;
  for (const a of list) {
    const key = a._wc || a._wd;
    if (!key) continue;
    if (!(key in cache)) {
      let file = a._wc ? a._wc.replace(/^File:/, '') : null;
      if (!file && a._wd) {
        const d = await json(`https://www.wikidata.org/wiki/Special:EntityData/${a._wd}.json`);
        file = d?.entities?.[a._wd]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value || null;
      }
      let info = null;
      if (file) {
        const q = await json(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=1280&titles=${encodeURIComponent('File:' + file)}`);
        const ii = q && Object.values(q.query.pages)[0]?.imageinfo?.[0];
        if (ii) {
          const m = ii.extmetadata || {};
          info = { u: ii.thumburl || ii.url, w: ii.thumbwidth || ii.width, h: ii.thumbheight || ii.height, page: ii.descriptionurl,
            by: strip(m.Artist?.value), lic: strip(m.LicenseShortName?.value),
            lat: m.GPSLatitude ? +m.GPSLatitude.value : null, lon: m.GPSLongitude ? +m.GPSLongitude.value : null };
        }
      }
      cache[key] = info;
      await new Promise((s) => setTimeout(s, 300));
    }
    const info = cache[key];
    // Bara fritt licensierade bilder (CC / public domain)
    // Foton av andra exemplar av verket (t.ex. i Borås) hoppas över
    if (info && /CC|Public domain|PD/i.test(info.lic) && !/Bor%C3%A5s|Borås|Stockholm|G%C3%B6teborg/i.test(info.u)) {
      a.ph = { u: info.u, ar: +(info.w / info.h).toFixed(3), by: info.by, lic: info.lic, page: info.page };
      if (info.lat && info.lon) {
        const [x, z] = proj({ lat: info.lat, lon: info.lon });
        const d = Math.hypot(x - a.x, z - a.z);
        if (d > 2 && d < 80) a.ph.cam = [Math.round(x * 10) / 10, Math.round(z * 10) / 10];
      }
      n++;
    }
  }
  await writeFile(cf, JSON.stringify(cache, null, 1));
  for (const a of list) { delete a._wc; delete a._wd; }
  return n;
}
