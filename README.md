# 3D-Umeå – drönare i VR (WebXR)

Flyg drönare genom centrala Umeå i VR (Meta Quest) eller på skärmen.
Byggd med three.js + WebXR, stadsmodellen genereras från OpenStreetMap.

**Spela:** https://githeadache.github.io/3d-umea/ – öppna i Quest-webbläsaren och tryck **ENTER VR**.

## Ringbanan (valfri)

Som standard flyger du fritt och tittar dig omkring. Tryck **T** (klicka vänster spak i VR, X/□ på handkontroll)
för att slå på ringbanan: 15 ringar, ca 3 km: från Rådhustorget ned till älven, under östra bron, vändning och tillbaka över bron,
västerut längs älven under västra bron och sedan upp över hustaken tillbaka till torget.
Följ den orange ringen (ljuspelaren syns på håll) och pilen framför dig. Tiden startar vid första ringen,
bästa tid sparas i headsetet. B/Y (R på tangentbordet) startar om.

## Styrning (mode 2)

| | Quest | Mus + tangentbord | Handkontroll |
|---|---|---|---|
| Gas upp/ned | vänster spak ↑↓ | Space/E / Q | vänster spak ↑↓ |
| Gir / titta åt sidan | vänster spak ←→ | musen ←→ (eller pilar ←→) | vänster spak ←→ |
| Titta upp/ned | huvudet | musen ↑↓ | – |
| Framåt/bakåt | höger spak ↑↓ | W / S | höger spak ↑↓ |
| Sidled | höger spak ←→ | A / D | höger spak ←→ |
| Sportläge | avtryckare | Shift | RT/LT |
| Byt kamera (FPV / tredje person) | A / X | C | Y / △ |
| Ringbanan på/av | vänster spak-klick | T | X / □ |
| Återställ | B / Y | R | Back |

På datorn: klicka i bilden för att låsa musen (Esc släpper), eller dra med nedtryckt musknapp.

Drönaren flyger i "angle mode" med höjdhållning: släpp spakarna så planar den ut och svävar.
I VR hålls horisonten alltid rak (kameran följer bara position och gir) för att minska åksjuka.

## Köra lokalt

Ingen byggprocess: `index.html` laddar three.js från CDN via importmap, så mappen kan serveras
som den är. Det är så GitHub Pages kör den, direkt från `main`-grenen.

```sh
npm install
npm run dev          # https på port 5173 – öppna https://<datorns-ip>:5173 i Quest
```

## Kartdata

`data/umea.json` är förgenererad. Uppdatera eller ändra området (`BBOX` i skriptet):

```sh
npm run fetch-osm
```

Data © OpenStreetMap-bidragsgivare, ODbL.

## Struktur

- `scripts/fetch-osm.mjs` – hämtar OSM via Overpass, projicerar till meter kring Rådhustorget
- `src/city.js` – byggnader (extruderade, fönstertextur), vägar, broar, älven, grönytor, träd, kollisionsrutnät
- `src/drone.js` – drönarmodell och flygfysik
- `src/course.js` – ringbanan, tidtagning och rekord
- `src/input.js` – Quest-kontroller, gamepad, tangentbord
- `src/main.js` – scen, kameror, HUD, ljud
