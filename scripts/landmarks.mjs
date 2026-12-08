// Umeås ~50 mest kända byggnader (Wikidata-kopplade i OSM + Visit Umeås
// arkitekturguide) med handjusterad form och färg. Det som inte står i OSM
// (höjder, tak- och fasadfärger) är uppskattningar.
//
// match: OSM-namn eller 'w<id>'/'r<id>'.
// Fält: h = total höjd (m), e = takfotshöjd, s = takform, rh = takhöjd,
//       wc / rc = fasad- / takfärg, wt = fönstertyp (0 inga, 1 vanliga, 2 glas,
//       3 villa, 4 lärkpanel), pitch = taklutning i grader,
//       tower = { at: 'west'|'east'|'north'|'south'|'center', w, h, spire, wc, rc }

export const LANDMARKS = [
  // Kyrkor
  { match: 'Umeå stads kyrka', e: 14, s: 'gabled', rh: 11, wc: '#9a4430', rc: '#3f4f4a', wt: 1,
    tower: { at: 'west', w: 8, h: 30, spire: 20, wc: '#9a4430', rc: '#4a6b5c' } },
  { match: 'Tegs kyrka', s: 'gabled', pitch: 40, e: 9, wc: '#e9e4d8', rc: '#3a3a3c', tower: { at: 'west', w: 5, h: 18, spire: 10, wc: '#e9e4d8', rc: '#3a3a3c' } },
  { match: 'Ålidhemskyrkan', s: 'gabled', pitch: 35, wc: '#a65a40', rc: '#3a3a3c' },
  { match: 'Mariehemskyrkan', s: 'gabled', pitch: 35, wc: '#b5704f', rc: '#3a3a3c' },
  { match: 'Grisbackakyrkan', s: 'gabled', pitch: 35, wc: '#c9c2b4', rc: '#3a3a3c' },
  { match: 'Hedlundakyrkan', s: 'gabled', pitch: 38, wc: '#9e4b36', rc: '#3a3a3c' },
  { match: 'Helena Elisabeths kyrka', s: 'gabled', pitch: 40, wc: '#efe9dc', rc: '#3a3a3c' },
  { match: 'Västerslättskyrkan', wc: '#9e4b36', rc: '#4a4a4c' },
  { match: 'Katolska kyrkan Umeå', s: 'gabled', pitch: 40, wc: '#e9e4d8', rc: '#3a3a3c' },

  // Centrum kring Rådhustorget och älven
  { match: 'Rådhuset', e: 14, s: 'pyramidal', rh: 9, wc: '#9e4632', rc: '#2b2b2e', wt: 1,
    tower: { at: 'north', w: 5, h: 22, spire: 9, wc: '#9e4632', rc: '#2b2b2e' } },
  { match: 'Väven', wc: '#e4eaee', wt: 2 },
  { match: 'Tullkammaren', s: 'gabled', pitch: 40, wc: '#a34b36', rc: '#5a5d61' },
  { match: 'Hamnmagasinet', s: 'gabled', pitch: 35, wc: '#a34b36', rc: '#5a5d61' },
  { match: 'Umeå Folkets Hus', s: 'flat', wc: '#bdb8ae', wt: 2 },
  { match: 'Smörasken', s: 'hipped', pitch: 30, wc: '#e2c76a', rc: '#9a3b2b' },
  { match: 'von Ahnska magasinet', s: 'gabled', pitch: 35, wc: '#8f2e23', rc: '#3a3a3c', wt: 3 },
  { match: 'Hovrätten för övre Norrland', s: 'hipped', pitch: 30, wc: '#e6d6ad', rc: '#3a3a3c' },
  { match: 'Elite Hotel Mimer', s: 'hipped', pitch: 32, wc: '#dcc58f', rc: '#3a3a3c' },
  { match: 'Umeå stadshus', s: 'gabled', pitch: 35, wc: '#e6dcc6', rc: '#3a3a3c' },
  { match: 'Åhlénshuset', s: 'flat', wc: '#c9c1b2' },
  { match: 'w120303285', h: 47, s: 'flat', wc: '#b8bec4', wt: 2 }, // Scandic Plaza, 14 våningar
  { match: 'Länsresidenset i Umeå', s: 'hipped', pitch: 30, wc: '#e6cf8c', rc: '#3a3a3c' },
  { match: 'Länsstyrelsen Västerbotten', s: 'flat', wc: '#c4bfb3' },
  { match: 'Landstingshuset', s: 'flat', wc: '#c7c2b8' },
  { match: 'Umeå västra brandstation', s: 'gabled', pitch: 35, wc: '#a34b36', rc: '#3a3a3c' },
  { match: 'Gamla lasarettet', s: 'hipped', pitch: 30, wc: '#e8dcc0', rc: '#3a3a3c' },
  { match: 'Moritzska gården', s: 'gabled', pitch: 35, wc: '#e0c97c', rc: '#3a3a3c', wt: 3 },
  { match: 'Färgare Höglanders gård', s: 'gabled', pitch: 35, wc: '#d8c07a', rc: '#3a3a3c', wt: 3 },
  { match: 'Umeå cellfängelse', s: 'hipped', pitch: 28, wc: '#e2d8c4', rc: '#3a3a3c' },

  // Villor av Ragnar Östberg m.fl. längs Västra Strandgatan
  { match: 'Aschanska villan', s: 'mansard', wc: '#8f2e23', rc: '#2f2f31', wt: 3 },
  { match: 'Scharinska villan', s: 'mansard', wc: '#d9a7a0', rc: '#3c4a50', wt: 3 },
  { match: 'Ringstrandska villan', s: 'gabled', pitch: 40, wc: '#ece2c8', rc: '#3a3a3c', wt: 3 },
  { match: 'Borgmästarvillan', s: 'hipped', pitch: 32, wc: '#ece2c8', rc: '#3a3a3c', wt: 3 },

  // Stationer och kommunikation
  { match: 'Umeå centralstation', s: 'gabled', pitch: 40, wc: '#a34b36', rc: '#3a3a3c',
    tower: { at: 'center', w: 5, h: 17, spire: 6, wc: '#a34b36', rc: '#3a3a3c' } },
  { match: 'Umeå Östra', wc: '#cfe0e8', wt: 2 },
  { match: 'Umeå Busstation', s: 'flat', wc: '#a78558', wt: 2 },
  { match: 'Lokstallarna', s: 'gabled', pitch: 25, wc: '#a34b36', rc: '#3a3a3c' },

  // Konstnärligt campus vid älven (Henning Larsen + White) – lärkfasader
  { match: 'Bildmuseet', h: 37, s: 'flat', wc: '#a8896b', wt: 4 },
  { match: 'Konsthögskolan', h: 15, s: 'flat', wc: '#a8896b', wt: 4 },
  { match: 'Arkitekthögskolan', h: 16, s: 'flat', wc: '#a8896b', wt: 4 },
  { match: 'Designhögskolan', s: 'gabled', pitch: 30, wc: '#d5cfc2', rc: '#4a4a4c' },

  // Universitetet och sjukhuset
  { match: 'Universum', s: 'flat', wc: '#c8c4bb' },
  { match: 'Umeå universitetsbibliotek', s: 'flat', wc: '#b9a58c', wt: 2 },
  { match: 'Aula Nordica', s: 'flat', wc: '#c9ced2', wt: 2 },
  { match: 'Kårhuset Origo', s: 'gabled', pitch: 25, wc: '#a34b36', rc: '#3a3a3c' },
  { match: 'Naturvetarhuset', s: 'flat', wc: '#b8735a' },
  { match: 'KBC-huset', s: 'flat', wc: '#c4c8cc', wt: 2 },
  { match: 'Umevatoriet', s: 'gabled', pitch: 35, wc: '#8f2e23', rc: '#3a3a3c', wt: 3 },
  { match: 'IKSU sport', s: 'flat', wc: '#a9b0b5' },
  { match: 'Visionite Arena', s: 'flat', wc: '#9aa3aa' },

  // Gammlia och äldre gårdar
  { match: 'Sävargården', s: 'hipped', pitch: 32, wc: '#e2cf8a', rc: '#3a3a3c', wt: 3 },
  { match: 'Böle boställe', s: 'gabled', pitch: 35, wc: '#8f2e23', rc: '#3a3a3c', wt: 3 },
  { match: 'Hotell Björken', s: 'gabled', pitch: 30, wc: '#ece2c8', rc: '#3a3a3c' },
];
