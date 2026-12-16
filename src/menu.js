// Startmeny, inställningar och instrumentrad (vanlig webbsida ovanpå 3D-bilden; syns inte i VR)
import { S, set, onChange, DEVICE, level } from './settings.js';

const MODES = [
  ['fly', 'Flyg själv', 'Fri flygning över staden'],
  ['tour', 'Stadsrundtur', 'Luta dig tillbaka, drönaren flyger'],
  ['art', 'Konstrundan', '60 konstverk med fakta, 19 med foto'],
  ['bus', 'Åk buss', 'Följ med på stadsbussarnas linjer'],
  ['course', 'Ringbanan', '15 ringar på tid, under broarna'],
];
const VR_HELP = [['Vänster spak', 'upp / ned och sväng'], ['Höger spak', 'framåt / bakåt och sidled'], ['Avtryckare', 'snabbare'], ['A eller X', 'byt kamera'], ['B', 'årstid'], ['Y', 'börja om vid torget'],
  ['Höger spak-klick', 'konstrundan (höger grepp: nästa)'], ['Vänster grepp', 'åk buss / nästa linje'], ['Vänster spak-klick', 'ringbanan']];
const HELP = {
  dator: [['Sikta', 'musen (klicka i bilden, Esc släpper)'], ['Framåt / bakåt', 'W / S eller pil upp / ned'], ['Sidled', 'A / D'], ['Upp / ned', 'Mellanslag / Q'], ['Snabbare', 'Shift'], ['Byt kamera', 'C'], ['Börja om vid torget', 'R'],
    ['Nästa / förra', 'N / B i konstrundan och bussen'], ['Snabbval', 'K konst · J buss · T ringbana · L busslinjer · V sikt · Y årstid · G trafik · M karta'],
    ['Handkontroll', 'vänster spak höjd och sväng, höger spak framåt och sidled, avtryckare snabbare, Start öppnar menyn']],
  mobil: [['Vänster spak', 'upp / ned och sväng'], ['Höger spak', 'framåt / bakåt och sidled'], ['Titta', 'dra med fingret i bilden'], ['Tips', 'håll telefonen liggande']],
  vr: VR_HELP,
};
const SETTINGS = [
  ['quality', 'Grafik', [['auto', 'Auto'], ['lag', 'Låg'], ['medel', 'Medel'], ['hog', 'Hög']]],
  ['view', 'Sikt', [[0, 'Auto'], [600, '600 m'], [900, '900 m'], [1300, '1,3 km'], [2000, '2 km'], [3000, '3 km']]],
  ['cam', 'Kamera', [['chase', 'Bakom drönaren'], ['fpv', 'Från drönaren']]],
  ['season', 'Årstid', [[0, 'Vår'], [1, 'Sommar'], [2, 'Höst'], [3, 'Vinter']]],
  ['traffic', 'Trafik', [[false, 'Av'], [true, 'På']]],
  ['map', 'Minikarta', [[false, 'Av'], [true, 'På']]],
  ['idle', 'Rundtur efter 30 s stilla', [[false, 'Av'], [true, 'På']]],
  ['invert', 'Titta upp / ned', [[false, 'Vanlig'], [true, 'Omvänd']]],
  ['fps', 'Visa bilder per sekund', [[false, 'Av'], [true, 'På']]],
];
const CREDITS = 'Karta © OpenStreetMap · Markhöjd, ortofoto och laserdata © Lantmäteriet (CC BY 4.0 / CC0) · 3D-stadsmodell och flygfoton för fasadmått: Umeå kommun, 2019 (CC0) · Satellitbild: Sentinel-2 cloudless 2016 by EOX (Copernicus Sentinel data 2016), CC BY 4.0';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
const section = (title) => { const d = el('details', 'm-sec'); d.append(el('summary', null, title)); return d; };
const list = (rows) => { const dl = el('dl'); for (const [k, v] of rows) dl.append(el('dt', null, k), el('dd', null, v)); return dl; };

export class Menu {
  // on: { start(läge), vr(), exportNear(), exportAll(), action(namn), opened(öppen) }
  constructor(on) {
    Object.assign(this, { on, open: true, started: false, ready: false, pending: null });
    const body = document.body; body.classList.add('menu');
    const box = el('div', 'm-box'), head = el('header');
    this.resume = button('m-main', 'Fortsätt', () => this.hide()); this.resume.hidden = true;
    head.append(el('h1', null, 'Drönare över Umeå'), this.resume);
    this.status = el('p', 'm-status', 'Laddar Umeå …'); this.status.setAttribute('role', 'status');

    const modes = el('div', 'm-modes'); this.cards = {};
    for (const [id, name, text] of MODES) {
      const b = button('m-card', null, () => this.choose(id));
      b.append(el('strong', null, name), el('span', null, text)); modes.append(b); this.cards[id] = b;
    }
    this.vr = button('m-main m-vr', 'Starta i VR', () => on.vr()); this.vr.hidden = true;
    navigator.xr?.isSessionSupported?.('immersive-vr').then((ok) => { this.vr.hidden = !ok; }).catch(() => {});

    const prefs = section('Inställningar'); this.rows = {};
    for (const [key, name, opts] of SETTINGS) {
      const row = el('div', 'm-row'), seg = el('div', 'm-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', name);
      this.rows[key] = opts.map(([v, t]) => { const b = button(null, t, () => set(key, v)); seg.append(b); return [v, b]; });
      row.append(el('span', null, name), seg); prefs.append(row);
      if (key === 'quality') { this.note = el('p', 'm-note'); prefs.append(this.note); }
    }
    const sens = el('label', 'm-row'), sl = el('input'); Object.assign(sl, { type: 'range', min: 0.4, max: 2, step: 0.1 }); sl.value = S.sens;
    sl.addEventListener('input', () => set('sens', +sl.value)); sens.append(el('span', null, 'Känslighet när du tittar'), sl); prefs.append(sens);

    const help = section('Styrning'); help.append(list(HELP[DEVICE]));
    const about = section('Export och källor'), exp = el('div', 'm-exp'); this.exp = el('p', 'm-note');
    exp.append(button(null, 'Området runt mig (1,6 × 1,6 km)', on.exportNear), button(null, 'Hela staden', on.exportAll));
    about.append(el('p', 'm-note', 'Spara 3D-kartan som glTF för Blender, Unity, Unreal eller Godot.'), exp, this.exp, el('p', 'm-note', CREDITS));
    box.append(head, this.status, this.vr, modes, prefs, help);
    if (DEVICE === 'dator') { const v = section('Styrning i VR'); v.append(list(VR_HELP)); box.append(v); }
    box.append(about); document.getElementById('menu').append(box);

    // Instrumentrad och knappar i bild
    this.hud = document.getElementById('hud').children;
    const sport = button('b-touch b-fast', 'Snabb', () => { sport.classList.toggle('on'); on.action('sport'); });
    document.getElementById('bar').append(button('b-touch', 'Kamera', () => on.action('camera')), sport, button(null, 'Meny', () => this.show()));
    document.getElementById('guide').append(button('g-step', 'Förra', () => on.action('prev')), button('g-step', 'Nästa', () => on.action('next')), button(null, 'Flyg själv', () => on.action('free')));
    onChange(() => this.sync()); this.sync();
  }

  sync() {
    for (const [key, opts] of Object.entries(this.rows)) for (const [v, b] of opts) b.setAttribute('aria-pressed', String(S[key] === v));
    const L = level(DEVICE === 'dator' ? 'dator' : 'mobil');
    this.note.textContent = `${S.quality === 'auto' ? 'Auto sänker grafiken om det går trögt. ' : ''}Nu: ${S.view || L.view} m sikt, ${L.shadow ? 'med' : 'utan'} skuggor.`;
  }

  choose(id) {
    if (this.ready) { this.hide(); this.on.start(id); return; }
    this.pending = id;
    for (const [k, b] of Object.entries(this.cards)) b.classList.toggle('wait', k === id);
    this.status.textContent = 'Laddar Umeå … startar så fort staden är klar';
  }

  loaded() {
    this.ready = true; this.status.hidden = true;
    const p = this.pending; this.pending = null;
    if (p) { this.cards[p].classList.remove('wait'); this.choose(p); }
  }

  error(text) { this.status.hidden = false; this.status.textContent = text; this.status.classList.add('err'); }

  show() {
    if (this.open) return;
    this.open = true; this.resume.hidden = !this.started; document.body.classList.add('menu');
    if (document.pointerLockElement) document.exitPointerLock();
    this.on.opened(true); this.resume.focus({ preventScroll: true });
  }

  hide() {
    if (!this.open || !this.ready) return;
    this.open = false; this.started = true; document.body.classList.remove('menu');
    document.activeElement?.blur?.(); this.on.opened(false);
  }

  // main: höjd, fart och riktning; text: läge eller meddelande
  drawHud(main, text) {
    const [a, b] = this.hud;
    if (a.textContent !== main) a.textContent = main;
    if (b.textContent !== text) { b.textContent = text; b.hidden = !text; }
  }
}
