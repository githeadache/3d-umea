// Geotorget-inloggning för Lantmäteriets data, i den här ordningen:
//  1. miljövariablerna LM_USER/LM_PASS
//  2. filen .env i projektroten (LM_USER=... och LM_PASS=..., ignoreras av git)
//  3. fråga i terminalen, om Lantmäteriets data inte redan finns i cachen
// Lösenordet skrivs aldrig ut och sparas inte av skripten.
import { readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';

const envFile = new URL('../.env', import.meta.url);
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
