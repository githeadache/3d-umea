// Geotorget-inloggning för Lantmäteriets data, i den här ordningen:
//  1. miljövariablerna LM_USER/LM_PASS
//  2. filen .env i projektroten (LM_USER=... och LM_PASS=..., ignoreras av git)
//  3. fråga i terminalen, om Lantmäteriets data inte redan finns i cachen
// Lösenordet skrivs aldrig ut och sparas inte av skripten.
import { readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';

// Lantmäteriets nedladdningsserver stänger anslutningar (ECONNRESET) om geotiff/copc skickar
// många förfrågningar samtidigt: högst 4 åt gången mot *.lantmateriet.se, med omförsök.
{
  const raw = globalThis.fetch, LIMIT = 4, queue = [];
  let active = 0;
  const slot = () => new Promise((go) => { if (active < LIMIT) { active++; go(); } else queue.push(go); });
  const done = () => { const next = queue.shift(); if (next) next(); else active--; };
  globalThis.fetch = async (url, opts) => {
    const host = (() => { try { return new URL(url instanceof Request ? url.url : url).host; } catch { return ''; } })();
    if (!host.endsWith('lantmateriet.se')) return raw(url, opts);
    for (let tries = 0; ; tries++) {
      await slot();
      try {
        const r = await raw(url, opts);
        if ((r.status === 429 || r.status >= 500) && tries < 5) { await r.arrayBuffer().catch(() => {}); throw Object.assign(new Error(`HTTP ${r.status}`), { retry: true }); }
        // Läs hela svaret innan platsen släpps, så att antalet öppna anslutningar verkligen begränsas
        const body = await r.arrayBuffer();
        return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
      } catch (e) {
        if (tries >= 5 || e.name === 'AbortError') throw e;
        await new Promise((s) => setTimeout(s, 1000 * 2 ** tries));
      } finally { done(); }
    }
  };
}

const envFile =new URL('../.env', import.meta.url);
if (!(process.env.LM_USER && process.env.LM_PASS) && existsSync(envFile)) {
  try { process.loadEnvFile(envFile); } catch (e) { console.log('Kunde inte läsa .env:', e.message); }
}

const cached = await readdir(new URL('./.cache/lm/', import.meta.url)).then((f) => f.length > 0, () => false);

function ask(q, hidden = false) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.startsWith(q)) process.stdout.write(q); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); done(a.trim()); });
  });
}

if (process.env.LM_USER && process.env.LM_PASS) {
  console.log('Lantmäteriet: inloggning hittad');
} else if (!cached && process.stdin.isTTY) {
  console.log('Lantmäteriet: logga in med ditt Geotorget-konto (tryck Enter för att hoppa över).');
  const user = await ask('Användarnamn: ');
  if (user) {
    const pass = await ask('Lösenord: ', true);
    if (pass) { process.env.LM_USER = user; process.env.LM_PASS = pass; }
  }
}
