// Umeås ~50 mest kända byggnader (Wikidata-kopplade i OSM + Visit Umeås
// arkitekturguide) med handjusterad form och färg. Det som inte står i OSM
// (höjder, tak- och fasadfärger) är uppskattningar.
//
// match: OSM-namn eller 'w<id>'/'r<id>'.
// fm: fasadmaterial – 1 tegel, 2 puts, 3 sten, 5 plåt/lameller, 6 betong
// Fält: h = total höjd (m), e = takfotshöjd, s = takform, rh = takhöjd,
//       wc / rc = fasad- / takfärg, wt = fönstertyp (0 inga, 1 vanliga, 2 glas,
//       3 villa, 4 lärkpanel), pitch = taklutning i grader,
//       tower = { at: 'west'|'east'|'north'|'south'|'center', w, h, spire, wc, rc }
//       det = 1: profilerad takfotslist + sockel, trim = listens färg
//       orn = 1: ornamenterad fasad (omfattningar, hörnkedjor, portal) – officiella/historiska hus
//       sign = { t: text, d: fasadriktning, bg, fg }, flags = { n, d } (flaggstänger framför fasaden)

export const LANDMARKS = [
  // Kyrkor
  { match: 'Umeå stads kyrka', fm: 1, e: 14, s: 'gabled', rh: 11, wc: '#9a4430', rc: '#3f4f4a', wt: 1,
    tower: { pos: [236, 235], w: 8, h: 30, spire: 20, wc: '#9a4430', rc: '#4a6b5c' } },
  { match: 'Tegs kyrka', s: 'gabled', pitch: 40, e: 9, wc: '#e9e4d8', rc: '#3a3a3c', tower: { at: 'west', w: 5, h: 18, spire: 1, wc: '#e9e4d8', rc: '#3a3a3c' } },
  { match: 'Ålidhemskyrkan', fm: 1, s: 'gabled', pitch: 35, wc: '#a65a40', rc: '#3a3a3c' },
  { match: 'Mariehemskyrkan', fm: 1, s: 'gabled', pitch: 35, wc: '#b5704f', rc: '#3a3a3c' },
  { match: 'Grisbackakyrkan', s: 'gabled', pitch: 35, wc: '#c9c2b4', rc: '#3a3a3c' },
  { match: 'Hedlundakyrkan', fm: 1, s: 'gabled', pitch: 38, wc: '#9e4b36', rc: '#3a3a3c' },
  { match: 'Helena Elisabeths kyrka', s: 'gabled', pitch: 40, wc: '#efe9dc', rc: '#3a3a3c' },
  { match: 'Västerslättskyrkan', fm: 1, wc: '#9e4b36', rc: '#4a4a4c' },
  { match: 'Katolska kyrkan Umeå', s: 'gabled', pitch: 40, wc: '#e9e4d8', rc: '#3a3a3c' },

  // Centrum kring Rådhustorget och älven
  { match: 'Rådhuset', orn: 1, det: 1, trim: '#e6dcc6', fm: 1, e: 14, s: 'pyramidal', rh: 9, wc: '#9e4632', rc: '#2b2b2e', wt: 1,
    tower: { pos: [-10.7, 59.5], w: 6, h: 22, spire: 7, wc: '#9e4632', rc: '#2b2b2e' } },
  { match: 'Väven', wc: '#e4eaee', wt: 2 },
  { match: 'Tullkammaren', orn: 1, det: 1, trim: '#e6dcc6', fm: 1, s: 'gabled', pitch: 40, wc: '#a34b36', rc: '#5a5d61' },
  { match: 'Hamnmagasinet', orn: 1, det: 1, trim: '#e6dcc6', fm: 1, s: 'gabled', pitch: 35, wc: '#a34b36', rc: '#5a5d61' },
  { match: 'Umeå Folkets Hus', fm: 6, s: 'flat', wc: '#bdb8ae', wt: 2 },
  { match: 'Smörasken', orn: 1, fm: 2, s: 'hipped', pitch: 30, e: 9.5, wc: '#e2c76a', rc: '#9a3b2b', det: 1, trim: '#f1ead6' },
  { match: 'von Ahnska magasinet', s: 'gabled', pitch: 35, wc: '#8f2e23', rc: '#3a3a3c', wt: 3 },
  { match: 'Hovrätten för övre Norrland', orn: 1, det: 1, trim: '#f4efe2', fm: 2, s: 'hipped', pitch: 30, wc: '#e6d6ad', rc: '#3a3a3c' },
  { match: 'Elite Hotel Mimer', orn: 1, det: 1, trim: '#f4efe2', fm: 2, s: 'hipped', pitch: 32, wc: '#dcc58f', rc: '#3a3a3c' },
  { match: 'Umeå stadshus', orn: 1, fm: 2, s: 'hipped', pitch: 30, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4' },
  { match: 'Åhlénshuset', fm: 6, s: 'flat', wc: '#c9c1b2' },
  { match: 'w120303285', h: 47, s: 'flat', wc: '#b8bec4', wt: 2 }, // Scandic Plaza, 14 våningar
  { match: 'Länsresidenset i Umeå', orn: 1, det: 1, trim: '#f4efe2', fm: 2, s: 'hipped', pitch: 30, wc: '#e6cf8c', rc: '#3a3a3c' },
  { match: 'Länsstyrelsen Västerbotten', fm: 6, s: 'flat', wc: '#c4bfb3' },
  { match: 'Landstingshuset', fm: 6, s: 'flat', wc: '#c7c2b8' },
  { match: 'Umeå västra brandstation', orn: 1, det: 1, trim: '#e6dcc6', fm: 1, s: 'gabled', pitch: 35, wc: '#a34b36', rc: '#3a3a3c' },
  { match: 'Gamla lasarettet', orn: 1, det: 1, trim: '#f4efe2', fm: 2, s: 'hipped', pitch: 30, wc: '#e8dcc0', rc: '#3a3a3c' },
  { match: 'Moritzska gården', s: 'gabled', pitch: 35, wc: '#e0c97c', rc: '#3a3a3c', wt: 3 },
  { match: 'Färgare Höglanders gård', s: 'gabled', pitch: 35, wc: '#d8c07a', rc: '#3a3a3c', wt: 3 },
  { match: 'Umeå cellfängelse', orn: 1, det: 1, trim: '#f4efe2', fm: 2, s: 'hipped', pitch: 28, wc: '#e2d8c4', rc: '#3a3a3c' },

  // Villor av Ragnar Östberg m.fl. längs Västra Strandgatan
  { match: 'Aschanska villan', s: 'mansard', wc: '#8f2e23', rc: '#2f2f31', wt: 3 },
  { match: 'Scharinska villan', s: 'mansard', wc: '#d9a7a0', rc: '#3c4a50', wt: 3 },
  { match: 'Ringstrandska villan', s: 'gabled', pitch: 40, wc: '#ece2c8', rc: '#3a3a3c', wt: 3 },
  { match: 'Borgmästarvillan', s: 'hipped', pitch: 32, wc: '#ece2c8', rc: '#3a3a3c', wt: 3 },

  // Stationer och kommunikation
  { match: 'Umeå centralstation', orn: 1, det: 1, trim: '#e6dcc6', fm: 1, s: 'gabled', pitch: 40, wc: '#a34b36', rc: '#3a3a3c',
    tower: { at: 'center', w: 5, h: 17, spire: 6, wc: '#a34b36', rc: '#3a3a3c' } },
  { match: 'Umeå Östra', wc: '#cfe0e8', wt: 2 },
  { match: 'Umeå Busstation', s: 'flat', wc: '#a78558', wt: 2 },
  { match: 'Lokstallarna', fm: 1, s: 'gabled', pitch: 25, wc: '#a34b36', rc: '#3a3a3c' },

  // Konstnärligt campus vid älven (Henning Larsen + White) – lärkfasader
  { match: 'Bildmuseet', h: 37, s: 'flat', wc: '#a8896b', wt: 4 },
  { match: 'Konsthögskolan', h: 15, s: 'flat', wc: '#a8896b', wt: 4 },
  { match: 'Arkitekthögskolan', h: 16, s: 'flat', wc: '#a8896b', wt: 4 },
  { match: 'Designhögskolan', s: 'gabled', pitch: 30, wc: '#d5cfc2', rc: '#4a4a4c' },

  // Universitetet och sjukhuset
  { match: 'Universum', fm: 6, s: 'flat', wc: '#c8c4bb' },
  { match: 'Umeå universitetsbibliotek', s: 'flat', wc: '#b9a58c', wt: 2 },
  { match: 'Aula Nordica', s: 'flat', wc: '#c9ced2', wt: 2 },
  { match: 'Kårhuset Origo', fm: 1, s: 'gabled', pitch: 25, wc: '#a34b36', rc: '#3a3a3c' },
  { match: 'Naturvetarhuset', fm: 1, s: 'flat', wc: '#b8735a' },
  { match: 'KBC-huset', s: 'flat', wc: '#c4c8cc', wt: 2 },
  { match: 'Umevatoriet', s: 'gabled', pitch: 35, wc: '#8f2e23', rc: '#3a3a3c', wt: 3 },
  { match: 'IKSU sport', fm: 5, s: 'flat', wc: '#a9b0b5' },
  { match: 'Visionite Arena', fm: 5, s: 'flat', wc: '#9aa3aa' },

  // Umeå stadshus (f.d. K4-regementets byggnader + modern länkbyggnad)
  { match: 'w467942858', orn: 1, fm: 2, s: 'hipped', pitch: 30, e: 13, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4', flags: { n: 3, d: 'north' } },
  { match: 'Östra flygeln', orn: 1, fm: 2, s: 'hipped', pitch: 30, e: 11, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4' },
  { match: 'Västra flygeln', orn: 1, fm: 2, s: 'hipped', pitch: 30, e: 11, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4' },
  { match: 'Södra flygeln', orn: 1, fm: 2, s: 'hipped', pitch: 30, e: 11, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4' },
  { match: 'Restaurangen', fm: 2, s: 'hipped', pitch: 28, e: 6, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4' },
  { match: 'Länken', s: 'flat', e: 9, wc: '#b7c8d3', wt: 2 },
  { match: 'Brohuset', orn: 1, fm: 2, e: 9, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4' },
  { match: 'Ryttmästaren', orn: 1, fm: 2, s: 'hipped', pitch: 30, e: 8, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4' },
  { match: 'Västra grindstugan', s: 'hipped', pitch: 32, e: 3.6, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4', wt: 3 },
  { match: 'Östra grindstugan', s: 'hipped', pitch: 32, e: 3.6, wc: '#e9dcae', rc: '#3e4247', det: 1, trim: '#f3efe4', wt: 3 },

  // Umeå Energi: kontoret vid Storgatan/älven och Smörasken (Gamla bankhuset, 1877)
  { match: 'w120735302', fm: 2, s: 'flat', e: 13, wc: '#d8d1c2', wt: 5, det: 1, trim: '#efece4', sign: { t: 'UMEÅ ENERGI', d: 'south', bg: '#0b4a7a', fg: '#ffffff' } },

  // Vakin, Öns reningsverk (Övägen 37)
  { match: 'w249688818', s: 'flat', e: 11, wc: '#cfd5d8', wt: 2, det: 1, trim: '#2f6f9f', sign: { t: 'VAKIN', d: 'north', bg: '#00539b', fg: '#ffffff' }, flags: { n: 3, d: 'north' } },
  { match: 'w120807097', s: 'flat', e: 9, wc: '#b5bcc0', rc: '#6b7074', wt: 0, det: 1, trim: '#2f6f9f' },
  { match: 'w412920465', s: 'flat', e: 10, wc: '#a9b1b5', rc: '#6b7074', wt: 0, det: 1, trim: '#2f6f9f' },
  { match: 'w412920463', s: 'dome', e: 15, rh: 3.5, wc: '#7d868c', rc: '#8f989e', wt: 0 },
  { match: 'w412920464', s: 'dome', e: 15, rh: 3.5, wc: '#7d868c', rc: '#8f989e', wt: 0 },
  { match: 'w612069164', s: 'gabled', pitch: 12, e: 8, wc: '#b5bcc0', rc: '#6b7074', wt: 0 },
  { match: 'w612069163', s: 'flat', e: 11, wc: '#9aa3a8', wt: 0 },

  // Universitetet: ledningshuset med skylt, nyare glashus
  { match: 'Universitetsledningshuset', orn: 1, fm: 1, s: 'flat', e: 13, wc: '#7d3a2c', det: 1, trim: '#e8e2d2', sign: { t: 'UMEÅ UNIVERSITET', d: 'west', bg: '#1e3a5f', fg: '#ffffff' }, flags: { n: 3, d: 'west' } },
  { match: 'Aurora', s: 'flat', wc: '#b9c7cf', wt: 2 },
  { match: 'MIT-huset', s: 'flat', wc: '#9b4a36', det: 1, trim: '#e8e2d2' },
  { match: 'Lindellhallen', s: 'flat', wc: '#a65a40', det: 1 },
  { match: 'Förvaltningshuset', s: 'flat', wc: '#8c3f2f', det: 1 },
  { match: 'Polisutbildningshuset', s: 'gabled', pitch: 20, wc: '#c9c3b5', rc: '#3e4247', det: 1 },

  // Västerbottens museum på Gammlia (rött tegel) och väderkvarnen (egen modell)
  { match: 'w123973040', orn: 1, s: 'hipped', pitch: 28, e: 11, wc: '#8e3b2c', rc: '#3e4247', det: 1, trim: '#efe9d8', sign: { t: 'VÄSTERBOTTENS MUSEUM', d: 'west', bg: '#3b2a22', fg: '#f2e6c8' } },
  { match: 'Rundlogen', s: 'pyramidal', pitch: 40, wc: '#6b4a35', rc: '#4b3a2c', wt: 0 },

  // Gammlia och äldre gårdar
  { match: 'Sävargården', s: 'hipped', pitch: 32, wc: '#e2cf8a', rc: '#3a3a3c', wt: 3 },
  { match: 'Böle boställe', s: 'gabled', pitch: 35, wc: '#8f2e23', rc: '#3a3a3c', wt: 3 },
  { match: 'Hotell Björken', s: 'gabled', pitch: 30, wc: '#ece2c8', rc: '#3a3a3c' },
];

// Områden där alla hus utan egna färgtaggar får en gemensam stil.
// area: OSM-id för områdets polygon. Fält som LANDMARKS, plus wcs/rcs (paletter),
// maxA (bara hus upp till denna yta), big = { minA, ...fält } för stora hallar.
export const AREAS = [
  // Gammlia friluftsmuseum: gamla timmerhus, faluröda och gråbruna, branta sadeltak
  { area: 'r6769139', name: 'Gammlia', maxA: 700, s: 'gabled', pitch: 42, e: 3.4, wt: 3,
    wcs: ['#7a2f24', '#6b4a35', '#5d4636', '#8a3a2a', '#7a2f24'], rcs: ['#4b3a2c', '#56663a', '#3e3a36', '#5f4b36'] },
  // Volvo Lastvagnar (hyttfabriken): ljusgrå plåthallar med blått band
  { area: 'w24288602', name: 'Volvo', s: 'flat', e: 9, wt: 0, det: 1, trim: '#1f3f75', wcs: ['#c9d0d6', '#bec6cd', '#d3d7da'], rcs: ['#7d848a'],
    big: { minA: 6000, e: 14 } },
  // Norrlands universitetssjukhus: gulaktig betong/tegel, mörka tak
  { area: 'w202665362', name: 'NUS', det: 1, trim: '#efe9d8', wcs: ['#d9c48f', '#d4bf8a', '#c9b98f', '#e0cfa0'], rcs: ['#4a4d52'] },
  // Umeå universitet: rött och brunt tegel, kopparfärgade detaljer
  { area: 'w96455906', name: 'Universitetet', det: 1, trim: '#e8e2d2', wcs: ['#9b4a36', '#8c3f2f', '#a65a40', '#7d3a2c', '#b0644a'], rcs: ['#3e4247', '#4a4d52'] },
];
