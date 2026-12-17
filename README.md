# 3D-Umeå – drönare i VR (WebXR)

Flyg drönare genom centrala Umeå i VR (Meta Quest) eller på skärmen.
Byggd med three.js + WebXR, stadsmodellen genereras från OpenStreetMap.

**Spela:** https://githeadache.github.io/3d-umea/ – öppna i Quest-webbläsaren och tryck **ENTER VR**.

## Staden

- **Tak:** sadeltak, valmat, pyramid, mansard, brutet tak, pulpet och kupol. Formen tas från OSM:s `roof:shape`
  där den finns, annars väljs en rimlig form efter byggnadstyp (villor sadeltak, lamellhus låga sadeltak,
  kontor/industri platta tak). Taken är också kollisionsytor – drönaren kan landa på nocken.
- **Färger:** OSM-taggar (`building:colour`, `roof:colour`, material som tegel/trä/glas/koppar), annars
  typiska Umeå-färger (falurött, gult, vitt, tegel; tak i svart, tegelrött, plåt).
- **Fasader:** fönster ritas i en shader – vanliga fönster per våning, glasfasader, villafönster med vit karm
  och lärkpanel – och tonas ut på avstånd så att de inte flimrar i VR.
- **3D-delar:** `building:part` från OSM (t.ex. Väven) ersätter grundkonturen.
- **50 landmärken** i `scripts/landmarks.mjs` (Wikidata-kopplade i OSM + Visit Umeås arkitekturguide), t.ex.
  Stadskyrkan med torn och spira, Rådhuset med pyramidtak och torn, Väven, Bildmuseet och konsthögskolan i lärk,
  Scandic Plaza (14 våningar), Östbergs villor längs Västra Strandgatan och Umeå Östras glaskub.
  Höjder och färger som inte står i OSM är uppskattningar.
- **Träd:** ~27 900, drygt hälften björkar – Umeå är *Björkarnas stad*. Alla karterade enskilda träd (art
  och höjd från OSM där det finns), trädrader, esplanaderna (björkar på mittremsan där gatan har två körbanor,
  annars längs trottoarerna), rader längs parkernas gångvägar i ~60 m långa sträckor, trädgrupper i parkerna
  (öppna gräsmattor lämnas kvar), björkar – ofta flerstammiga – i villaträdgårdar och på gårdar i bostadsområdena,
  och skog i utkanten. Sju typer: gran, tall, björk, flerstammig trädgårdsbjörk, lövträd, poppel och små träd (rönn/apel).
  Två detaljnivåer: alla träd ritas enkelt per ruta, och träden inom 230 m från kameran byts mot
  detaljerade modeller med grenar, björknäver och ett lövskal med genomsläppande lövtextur. De enkla
  träden inom samma radie göms i vertexshadern.

### Centrumkärnan

Inom centrumfyrkanten kring Rådhustorget finns extra detaljer: ~580 gatlyktor, ~1 900 parkerade bilar längs
gatorna och på parkeringsplatser, streckade mittlinjer, torg och gågator i sten, skyltfönster i
bottenvåningarna, takbrädd och ventilationsaggregat på platta tak samt skorstenar på sadeltak.

### Terräng

Marken följer öppna höjddata (AWS Terrain Tiles / Terrarium, ~4 m upplösning, filtrerat till ett 20 m-rutnät
relativt älvens yta). Centrum ligger ~10 m över älven, Stadshuset ~18 m och Gammlia ~50 m. Hus, träd, vägar,
lyktor och bilar står på marken.

**Broar och tunnlar** (`src/bridges.js`): brodelar som möts ände mot ände slås ihop till en bro. Brobanan går
rakt mellan landfästena med en svag överhöjning. Det som korsar under bron kräver fri höjd (bilväg ~4,6 m,
gång-/cykelväg ~2,6 m, järnväg ~5,9 m, plus ~1 m konstruktion; över älven 9 m för breda broar, annars 6 m).
Räcker inte höjden höjs vägen före bron på en bank (högst 5 % för bilvägar, 7 % för gångvägar, 3 % för
järnväg), fram till närmaste korsning. Ligger korsningen för nära bron blir påfarten brantare (högst 10/12/5 %),
och då blir den fria höjden lägre än önskat (24 av 170 passager under broar, oftast 1–2 m för lite). Pelare
står inte mitt i vägar och järnvägar. Bilar i tunnlar kör ned till minst 6,5 m under markytan. Höjderna är
modellerade: OSM saknar höjder och markmodellen är för grov för att visa bankar.
Höjddatan är en ytmodell (med träd och hus), därför används lägsta värdet i varje 20 m-ruta.

### Båtar och gästhamnar

Båtarna ligger bara vid bryggor som finns i OSM: gästbryggan vid Kajen, Öbacka småbåtshamn, Lundåkern och några
mindre bryggor (~250 båtar, 17 bryggor). Motorbåtar och segelbåtar ligger med fören mot flytbryggorna, längs med
kajbryggorna. Restaurangbåten **Sjöbris** (ångbåt från 1915) ligger vid sin brygga med den inglasade paviljongen.

### Detaljerade byggnader

- **Umeå stadshus** (f.d. K4-området): huvudbyggnaden, flyglarna, Brohuset, grindstugorna och Ryttmästaren med
  valmade tak, takfotslister, sockel och våningsband, glasade Länken och tre flaggstänger.
- **Umeå Energi**: kontoret vid Storgatan/älven med skylt mot älven, och Smörasken (Gamla bankhuset, 1877).
- **Vakin** på Ön (Öns reningsverk, Övägen 37): kontoret med skylt och flaggor, processhallarna och rötkamrarna.

Färger och höjder som inte står i OSM är uppskattningar.

### Universitetet, NUS, Volvo och Gammlia

Alla hus inom respektive område (OSM-polygoner) får en gemensam stil när de saknar egna färgtaggar:
tegelcampus med listverk och skylt på Universitetsledningshuset, NUS i gul betong med helikopterplatta och skylt
på det högsta huset, Volvos hyttfabrik på Böleäng med ljusgrå plåthallar, VOLVO-skylt och ~180 färdiga hytter
på uppställningsytorna, samt Gammlia friluftsmuseum med timmerhus, Västerbottens museum och en väderkvarn
med snurrande vingar.

### Marken

Marken är en satellitbild: Sentinel-2 cloudless 2016 av EOX (s2maps.eu), CC BY 4.0, *Contains modified Copernicus
Sentinel data 2016*. Upplösningen är ~10 m, så vägar, vatten, torg och idrottsplaner ritas skarpt ovanpå.
Parker har bänkar, papperskorgar, picknickbord, fontäner, dricksfontäner och lekredskap (gungor,
rutschkanor, lekstugor, sandlådor, gungdjur) från OSM, plus häckar och rabatter. Där OSM saknar bänkar
läggs en bänk ungefär var 45:e meter längs parkens gångvägar, vänd mot vägen.

Officiella och historiska hus (`orn: 1` i `scripts/landmarks.mjs`, t.ex. Rådhuset, stadshuset,
Hovrätten, Tullkammaren, Smörasken) får höga spröjsade fönster med stenomfattning, fönsterbänk och
överstycke, våningsband, hörnkedjor och en entréportal (trappa, pardörr, pilastrar, fronton och lyktor)
mot närmaste gata.

Knappt 40 av verken är ritade efter foton i `src/art-models.js` (kroppar och djur som mjuka former längs en bana, plåt och reliefer
avritade punkt för punkt); `bake()` slår ihop varje verk till en eller två meshar. Karyatid och Ask och Embla är tolkade efter titeln.
Konstverk utan egen modell får en stiliserad form efter typ och material: figurer på profilerad sockel,
byster, minnesstenar med plakett, väggverk med procedurell mosaik/målning/relief och abstrakta former
(brons och sten mjuka, metall geometrisk, glas i skivor). Ett tiotal verk har egna former efter motivet
(t.ex. Tellus, Man- häst- vagn, Jägmästaren). Alla fristående verk har en namnplakett.

Satellitbilden färgkorrigeras i shadern (den beige stadstonen dras mot grått, allt lite mattare) och
används mest på avstånd. Nära ritas marken med egna texturer efter OSM:s marktäcke (`src/ground.js`):
skogsbotten, åker med fåror, villaområden med gräsmattor, grus i industriområden och myr. Klasserna
ritas som mjuka masker i satellitbildens upplösning; texturerna läses i två skalor för att dölja
rutmönstret och tar ljushet och lite ton från satellitbilden. Övrig mark får en fin detaljtextur.
Husen står på markens medelhöjd i sitt fotavtryck, med sockel ned till lägsta punkten i sluttningar.

## Mark, torg och fasader

**Markhöjd.** Höjddatan (AWS Terrain Tiles) är norr om 60° en ytmodell där hus och trädkronor ingår.
`scripts/terrain.mjs` tar fram kal mark: husen maskas bort, en morfologisk öppning (≈ 45 m) tar bort
allt mindre än så, i skog används lägsta punkten inom ≈ 70 m, och resultatet jämnas ut. Ojämnheten i
centrum mer än halverades jämfört med tidigare. Husens golv läggs över den högsta markpunkten i
fotavtrycket; i slänter syns en sockel eller suterrängvåningar. Där det står många hus jämnas marken
ut kraftigt (≈ 120 m) till platåer – medianlutningen i centrum är ca 1 % – medan strandbankarna mot
älven behåller sin form.

**Lantmäteriets markhöjdmodell.** `scripts/lm-dtm.mjs` kan i stället läsa Lantmäteriets
Markhöjdmodell Nedladdning, grid 1+ (laserskannad kal mark, 1 m, CC BY 4.0). Filerna hämtas via
Lantmäteriets STAC-katalog, och bara de delar som behövs läses, i 2 m upplösning. Nedladdningen kräver
ett Geotorget-konto där produkten är beställd (gratis):

    LM_USER=... LM_PASS=... npm run fetch-osm

Resultatet sparas i `scripts/.cache/lm/`, så senare körningar behöver ingen inloggning. Med
markhöjdmodellen hoppas filtreringen, platåutjämningen och strandsänkningen över.

**Takfärger och hushöjder från Lantmäteriet.** `scripts/lm-buildings.mjs` hämtar med samma inloggning:

- *Ortofoto* (nyaste färgortofotot, 2024, 0,16 m, CC BY 4.0): takets färg mäts i takytans inre del
  (minst 1 m från kanten, skuggor och blänk bortsorterade) och ersätter OSM:s gissade takfärg.
  Byggnader med färg taggad i OSM behåller den.
- *Laserdata Skog* (punktmoln, COPC, nyaste skanningen, CC0): takfot och nockhöjd mäts ur punkterna
  på taket mot marken runt huset, och takformen (platt eller sadeltak) avgörs av hur höjden faller
  från nocken (gränserna är prövade mot de cirka 1 200 hus som har takformen taggad i OSM: rätt i
  ungefär 8 av 10 sadeltak och 2 av 3 platta tak). Takform taggad i OSM vinner. Kräver paketet `copc` (`npm install --save-dev copc`).

Produkterna ska vara beställda (gratis, öppna data) på Geotorget, och nedladdningen kräver ett
systemkonto (API-användare) på Geotorget, inte det personliga kontot. Inloggningen läses ur `.env`
(se `.env.example`, ignoreras av git) eller frågas efter i terminalen. Resultatet per byggnad sparas i
`scripts/.cache/lm/`. Fasadfärger går inte att se i ortofoto; de kommer fortfarande från OSM.

**Takytor ur laserpunkterna.** `scripts/lm-points.mjs` samlar laserpunkterna per hus ur båda skanningarna
(2020 och 2026; den äldre används bara där huset är oförändrat). `scripts/lm-roofs.mjs` delar fotavtrycket där
punkterna kräver det (vinkelhus, trappade höjder) och anpassar platt, pulpet, sadel-, valmat eller brutet tak till
varje del. Medianfelet mot punkterna är ca 0,04 m per hus, mot 0,45 m med de enkla takformerna; andelen hus med mer
än 1 m fel gick från 22 % till 0,1 %. Omkring 840 hus saknar säker mätning och behåller en enkel form.

**Huskroppar ur kommunens 3D-modell.** `scripts/kommun-3d.mjs` läser Umeå kommuns
[3D-stadsmodell](https://opendata.umea.se/explore/dataset/3d-stadsmodell/) (CC0, DWG, ritad efter bygghandlingar t.o.m. 2019).
Varje takyta blir en del i samma format som lasertaken (`b.rp`, huset märks `b.km`). Modellen används bara där den stämmer
minst ungefär lika bra med laserpunkterna; delar som rivits eller byggts om sorteras bort. Det modellen inte täcker
behåller lasertaket, eller delas upp i plana block ur laserpunkterna. Hela stan är genomgången: 1 276 hus bytta.
Utanför centrum byts ett hus bara när felet minskar, så villor med bra lasertak lämnas orörda. Körs skriptet fristående ska `lm-roofs.mjs` köras före och `facades.mjs` efter.

**Marken ur ortofoto.** `scripts/lm-ortho.mjs` gör 16 × 12 rutor à 2048 px (≈ 0,21 m/pixel, `data/ortho/`, ca 47 MB)
som laddas runt kameran, och en grundbild för resten. Solen i scenen står som i fotot, så skuggorna stämmer.

**Husens läge.** `scripts/lm-align.mjs` mäter i laserpunkterna var taket slutar för varje väggsida. Väggarnas
fel mot laserdatan gick från 0,79 till 0,03 m i median; hus som sitter ihop flyttas tillsammans och felritade sidor justeras.

**Fasader efter mått ur snedbilder.** Fasaderna är ritade, inte fotograferade: foton tagna snett uppifrån får med träd,
skuggor och tak. `npm run facades` (kräver `npm run fetch-osm` först) mäter i stället i Umeå kommuns
[flygfoton från 2019](https://opendata.umea.se/explore/dataset/flygfoton-over-umea/) (CC0, ~8 GB i cachen):
1. `oblique-cam.mjs` räknar fram kameralägena, `oblique-refine.mjs` riktar in varje foto mot takkanterna.
2. `facades.mjs` klipper ut varje vägg ur fotot med bäst vinkel och fri sikt (`scripts/.cache/strips/`, visas inte).
3. `facade-measure.mjs` läser av väggfärg (och en andra färg), våningshöjd, fönstrens mått och avstånd samt fönsterlösa
   väggar. Värden som är osäkra används inte; då gäller hustypens standard. Fönstren delas jämnt på varje vägg.

**Balkonger och entréer.** `building-use.mjs` (körs sist i `npm run fetch-osm`) hämtar hustypen ur OSM och väljer väggar:
entréer mot närmaste väg, balkonger på motsatt sida av flerbostadshus, inget tätt mot ett grannhus. Läget är en gissning,
inte uppmätt. `src/details.js` ritar dem som instanser efter fönsterfacken och bara inom ca 500 m.

**Järnvägstorget.** Stationshuset (`src/umea-c.js`) och de två svängda husen med butikslänga (`src/torget.js`) är ritade för hand
efter laserdata, kommunens snedbilder från 2019 och foton på Wikimedia Commons; måtten ligger i `src/torget-plan.js`.
`scripts/torget.mjs` ger husen rätt fotavtryck och kollision i `data/umea.json` (`b.own` = ritas för hand), bryter ut huset
mot torget ur hotellkvarteret och gör träden på Rådhusesplanaden till björkar. Körs sist i `npm run fetch-osm`.

Bostadshuset vid torget, bussterminalen, stationshallen, plattformstaken, kontaktledningarna, bullerskärmen och cykeltaken mot
Haga ritas i `src/resecentrum.js`.

**Rådhustorget.** Rådhuset, Stora Hotellet, tegelhusen väster om torget och husen på torgets norra sida (`src/centrum.js`) samt
kvarteret Utopia med Comfort Hotel Winn (`src/utopia.js`) är ritade för hand efter samma slags underlag. `prepCentrum` körs när
datan läses in: den märker husen som egna, lägger till det gula huset på torgets norra sida, som saknas i kartdatan, och ger
Utopia samma volymer i kollisionen som i bilden. Utopias östra del var inte färdigbyggd på snedbilderna och är därför mer ungefärlig.

**Broar och tunnlar för drönaren.** `src/airspace.js` gör brobanor, brofästen och tunnelmynningar till fasta hinder: man kan flyga
under och landa på broarna, men inte igenom dem. Bara stationstunneln har ett riktigt rum att flyga i; övriga tunnelmynningar är
väggar. Konstrundan räknar ut en fri väg till varje verk och går in under bron när verket står där. Verk som enligt kartan står
inomhus visas utanför huset, med en rad om det i rutan.

**Stationstunneln.** `station-tunnel.mjs` läser golv, ramper och trappor för Sara Lidmans tunnel vid Umeå C ur markhöjdmodellen
och lägger dem i `data.dig`. `src/dig.js` har konturerna och kollisionen under jord, `src/station.js` skär hål i marken och
ritar tunnelrummet och glasväggen *Lev!* (mönstret är en fri tolkning). Skriptet körs sist i `npm run fetch-osm`.

**Träd ur laserdata.** `scripts/lm-trees.mjs` hittar trädtoppar i krontaket (2026) och ger ca 90 000 träd rätt plats
och höjd; barr eller löv gissas ur färgen i ortofotot. I skog ritas ungefär 40 % av träden.

Stegen körs av `npm run fetch-osm`, eller var för sig (`node scripts/lm-roofs.mjs` osv., en i taget: alla skriver
`data/umea.json`).

**Trafik av/på.** Bilar (även parkerade), bussar och gående är av från början. **G** eller menyn
växlar, `?trafik=1` slår på direkt. Skuggor ritas på dator men inte i VR och mobil; `?skugga=0` stänger av.

**Torg och trottoarer.** Parkeringar har asfalt med uppmålade platser längs ytans längsta kant, torg
gatsten. Rådhustorget finns bara som gångvägar i OSM och läggs därför som den öppna ytan inom 75 m från
torgets mitt. Runt husen i stadskärnan ligger trottoarer av betongplattor (≤ 6 m från fasaden) och hårdgjord
stadsmark ut till 30 m. Gräsytor och parker ritas med grästextur (satellitbilden är för suddig i staden).
Stadsmarken ritas med en mjuk mask (2 m-rutnät, suddat och bilinjärt läst i shadern) så att kanterna
blir jämna. Tunnlar (OSM `tunnel=yes`, t.ex. gångtunnlarna under spåren vid stationen) ritas inte på
marken; där de går ned står en mynning av betong. Alla mönster ritas i canvas – inga bildfiler.

**Fasader.** Väggshadern ritar fasadmaterial: tegel (förband och fogar), puts (med kvaderrustik i
bottenvåningen), huggen sten, plåtfalsar, betongelement och liggande träpanel. Materialet tas från
OSM `building:material` eller landmärkena (`fm` i `landmarks.mjs`: Rådhuset, Stads kyrka,
Stadshuset, Hovrätten, Centralstationen, Folkets hus m.fl.), annars tegel för röda/bruna hus, puts i
centrum och betong på höga hus utanför. Mönstren tonas ut på avstånd så att de inte flimrar.
Hotellen (OSM `tourism=hotel`, 16 st) har namnskylt på fasaden mot närmaste gata.

## Siktavstånd och prestanda

Staden är uppdelad i rutor (800 m för hus, träd, lyktor och bilar, 1600 m för vägar och andra marklager).
Bara rutor inom siktavståndet ritas och dimman slutar precis där. **V** (eller knappen *Sikt* på mobilen)
växlar mellan 600, 900, 1300, 2000 och 3000 m; `?sikt=800` i adressen väljer direkt. I VR och på mobil
börjar sikten på 900 m. Mätt över centrum: 900 m sikt ger ca 385 000 trianglar och 58 ritanrop,
mot ca 1 miljon trianglar när hela staden ritas.

## Meny, inställningar och grafik

Sidan börjar i en meny där man väljer läge: *Flyg själv*, *Stadsrundtur*, *Konstrundan*, *Åk buss* eller *Ringbanan*, och
*Starta i VR* om webbläsaren har stöd. Esc eller knappen *Meny* öppnar den igen. Inställningarna sparas i webbläsaren
(`src/settings.js`, `src/menu.js`).

Grafiken står på *Auto*: den börjar på en nivå som passar dator, mobil eller VR, mäter bilder per sekund och sänker
upplösning, sikt, skuggor och antalet detaljerade träd om det går trögt. Låg, Medel och Hög låser nivån.

## Konstrundan (Art lovers flight)

Vid verk med foto ställer sig drönaren där fotografen stod och zoomar till samma bildvinkel, så att fotot lägger sig över
modellen när det visas. Vyerna står i `PHOTO_VIEW` i `src/art.js` (avlästa ur bilderna, EXIF och kartan; riktningen är en
uppskattning där bakgrunden inte avslöjar den).

Tryck **K** (höger spak-klick i VR, B/○ på handkontroll, knappen *Konst* på mobilen). Drönaren flyger mellan
Umeås 60 namngivna offentliga konstverk och minnesmärken i OSM (Standing Man, Listen, Plensas Julia och
Heart of trees, Tony Craggs Line of thoughts, Gormleys Rhysome II, campusets skulpturer …), går ned, kretsar runt
varje verk och visar namn, konstnär, år, material och beskrivning. **N**/**B** = nästa/förra, valfri styrning pausar.
Ett 30-tal kända verk har egna modeller. 19 av dem är formade och färgsatta efter foton på
Wikimedia Commons (t.ex. Standing Man i mörkgrå jacka, Grön eld som två vridna glaslågor, Skin 4 på sin
gräskulle, Norra skenet som ett moln av stålrör på fyra ben, Heart of trees med tre sittande figurer vid
var sitt träd, 2 x 3² Cube i cortenstål, Döbelnmonumentet, Fontänskulpturen, Delarna och helheten …).
Övriga visas som enkla markörer efter typ och material. Modellerna är förenklade, inte exakta kopior.

Vid varje verk med foto ställer sig drönaren i ögonhöjd så att verket fyller bilden ungefär som på fotot
(där fotot har kameraposition står drönaren där fotografen stod). Efter en stund glimmar fotot till över
vyn – med fotograf och licens – och sedan flyger drönaren vidare. Bilderna laddas direkt från Wikimedia
Commons (de lagras inte i repot); `scripts/art-photos.mjs` hämtar uppgifterna via OSM-taggarna
`wikimedia_commons`/`wikidata` och tar bara med fritt licensierade foton (CC/public domain).
Hela rundan är ~15 km och tar ~40 min.

## Årstider

**Y** (B på höger Quest-kontroll, A på handkontroll) bläddrar mellan vår, sommar, höst och vinter
(`src/season.js`):

- **Vår** – grönt gräs, kala lövträd (glest grenverk, i den enkla modellen brunaktiga kronor)
- **Sommar** – grönt och lummigt
- **Höst** – björkarna gula, en del lövträd orange och röda
- **Vinter** – snö på mark, tak, parker och biltak, plogade gator, isbelagd älv, rimfrost på
  lövträden och snö ovanpå granar och tallar

Ljuset följer årstiden: på vintern står solen lågt i söder (~7°) med varmt sken och glöd på himlen,
himlen är grå och diset tätare; på hösten står solen lägre och ljuset är mjukare.

Träden färgas i sin egen shader (varje hörn är märkt som stam, lövkrona eller barr). Övriga material
får ett snölager som lägger snö på uppåtvända ytor.

## Exportera 3D-kartan (glTF)

I menyn under *Export och källor* finns två knappar: **Området runt mig** (1,6 × 1,6 km, cirka 40 MB) och **Hela staden**
(cirka 230 MB). Filen är glTF 2.0 binär (.glb) och öppnas i Blender, Unity, Unreal, Godot, three.js med flera.
Upprepade objekt (träd, lyktor, bilar, bussar) exporteras som instanser (EXT_mesh_gpu_instancing).

- Meter, x = öster, y = upp, z = söder. y = 0 är Umeälvens vattenyta.
- Rotnoden *Umea* har `extras` med origo (lat/lon och SWEREF 99 TM), höjdnivå och en affin omräkning
  från filens koordinater till SWEREF 99 TM (EPSG:3006), med största felet över området.
- Källhänvisningen ligger i `asset.copyright` och ska följa med när kartan används vidare:
  OpenStreetMap (ODbL), och Lantmäteriet och Sentinel-2/EOX (CC BY 4.0) där de använts.
- Effekter som appen ritar i shadern följer inte med: stadsmarkskiktet (gårdar och trottoarer i centrum),
  årstider och snö. Busslinjerna exporteras som band i linjefärg.

## Minikarta

En rund, halvgenomskinlig karta (`src/minimap.js`) sitter nere till höger på skärmen; i VR ligger den nere till
vänster (titta ned). Framåt är uppåt och N på ringen visar norr. Skalan följer höjden (250 m–1,6 km radie). När du
åker buss visas din linje tjock i linjefärgen med hållplatser och linjens övriga bussar, och skalan blir ~800 m.
Grundkartan (mark, vatten, gator, hus) ritas en gång ur stadsdatan. **M** visar/döljer.

## Bussarna (Ultra)

Ultras stadslinjer 1, 2, 3, 5, 7, 8, 9 och 80 kommer från OSM:s busslinjer (route=bus) med hållplatserna
i ordning. Varje linje ritas som ett färgat band på gatan; där flera linjer delar gata ligger banden
bredvid varandra, och på avstånd breddas de så att de syns som en linjekarta från luften. Linjerna 1, 5,
8 och 9 har sina färger från OSM, övriga färger är egna val. Vid hållplatserna står skyltar med
linjenumren och väderskydd. Två bussar per linje kör i högerfilen, saktar in i kurvor och stannar vid
varje hållplats; där linjen lämnar kartan vänder bussen och kör tillbaka. Bussar åt samma håll köar
bakom varandra med ~4 m lucka.

**J** (vänster grepp i VR, LB på handkontroll) – åk med närmaste buss på nästa linje. J eller N/B byter
linje, **C** växlar mellan vyn snett bakom och ovanför bussen och förarplatsen, musen tittar runt och styrning kliver av. **L** visar/döljer linjebanden.

## Biltrafik

`src/traffic.js` låter 325 bilar köra på OSM:s bilvägar (190 i VR), mest som inslag i stadsbilden. Gång- och cykelvägar och servicevägar
(parkeringsgångar) ingår inte.

- **Vägnätet:** vägarna byggs ihop till ett nät med korsningar där vägarna delar punkter. Broar har inga
  sådana punkter, så korsande broar blir inga korsningar. Tunnlar (t.ex. Ålidhemstunneln) ingår, men ritas inte.
- **Körning:** bilarna håller höger och följer enkelriktning och rondeller. De håller avstånd till bilar
  och bussar framför och saktar in i svängar.
- **Korsningar:** en riktning i taget kör in, och bara om det finns plats på andra sidan. Företräde:
  1. trafiken i en rondell före infarterna
  2. större väg före mindre (huvudled)
  3. mellan likvärdiga vägar högerregeln: den som kommer från höger kör först
- **Dödläge:** om alla väntar på någon till höger vinkar en av dem fram de andra efter några sekunder.
- **Trafikljus:** korsningar med OSM-taggen `highway=traffic_signals` (inom 30 m) eller ett övergångsställe
  med signal (inom 14 m) får trafikljus; 24 styrningar över 38 korsningar. Korsningar närmare än 35 m
  varandra (esplanaderna) delar styrning. Två faser: huvudvägens riktning 20 s grönt och den korsande 14 s,
  med 3 s gult och 2 s allrött emellan. Bilar stannar på rött, och på gult om de hinner. Mötande som kör rakt
  fram eller svänger höger kör samtidigt; den som svänger vänster väjer för mötande. Bussarna stannar också
  på rött. Varje infart har en stolpe med signal vid stopplinjen. Övergångsställen med signal mitt på en
  sträcka har egen signal (bilarna 24 s grönt, de gående 8 s).
- **Gångtrafikanter:** 327 av OSM:s 340 övergångsställen på bilvägar har gående (zebra ritas på alla).
- **Markeringar:** kritvita zebrarandor (0,5 m breda, 3 m långa). Signalreglerade övergångsställen har
  stopplinje på båda sidor och gångsignal på var sida: en stolpe med röd stående och grön gående gubbe
  som vetter mot andra sidan, plus en gul tryckknappslåda. Obevakade har skylten "Övergångsställe"
  (blå med vit triangel) på båda sidor av gatan.
  De går längs trottoaren fram till kantstenen, väntar och går över. Vid obevakade övergångsställen
  väntar bilarna för den som står och ska gå (om bilen hinner stanna mjukt), och den gående kliver
  bara ut när ingen bil står på övergångsstället eller inte hinner stanna. Vid signal går de på grönt:
  i en ljuskorsning när vägen de korsar har rött. På esplanaderna går de över båda körbanorna i följd.
  Upp till 140 gående vid övergångsställena inom 450 m från kameran (70 i VR). Bilarna kör inte ut på ett övergångsställe
  om kön på andra sidan inte räcker fram. Bussarna stannar också för gående och rött.
- **Gående på trottoarer:** upp till 60 gående (30 i VR) inom ~350 m från kameran promenerar på OSM:s
  gång- och cykelvägar och på trottoarer längs gator som saknar inritad gångväg bredvid. Där en gångväg
  korsar en bilväg vänder de (gatan korsas bara vid övergångsställena). De försvinner först när de är
  längre bort än 70 m.
- **Gående väjer för varandra:** mötande kliver åt sidan (helst åt höger), den som kommer ifatt någon
  saktar in bakom, korsande väntar in den som kommer från höger, och två som ändå hamnar för nära knuffas isär.
- **Inga stockningar:** en bil eller buss som stått still mer än 10 s utan rött, gående eller väntan
  vid en korsning kryper sakta fram i kön. En buss som stått still länge väntar inte heller på bilar
  som själva står stilla i en korsning.
- **Bussarna:** bilarna lämnar företräde åt bussar som är på väg in i en korsning. Bussarna bromsar för
  bilar framför sig och för bilar som är på väg genom en korsning.
- **Fördelning:** trafiken följer med dit du är. Bilar långt bort flyttas till en ring 250–1000 m runt dig,
  utom synhåll. En bil som stått still länge flyttas på samma sätt (sista utväg vid låsning).

Testkörning, 300 s med 650 bilar: inga bilar längre än en minut stilla, och några enstaka korta överlapp
där OSM-vägar korsar varandra utan gemensam punkt.

## Autopilot

Styr du inte på 30 sekunder (går att stänga av i menyn), eller väljer *Stadsrundtur*, tar autopiloten över och flyger en åtta på ~85 m höjd: en ögla över centrum och
en runt Universitetet (~7,4 km, ~8 min per varv). Rör valfri kontroll för att ta över igen.

### Flimmer

Markskikten (mark, gräs, vatten, torg, vägar) ligger bara centimeter ovanför varandra, vilket ger
z-fighting (flimmer) på avstånd eftersom djupbufferten inte kan skilja dem åt. De ritas därför utan
djupskrivning i fast ordning. Fönstermönstret tonas ut innan fönstren blir mindre än en pixel (mot moaré),
och byggnadsdelar som sammanfaller med sin grundkontur tas bort.

## Ringbanan (valfri)

Som standard flyger du fritt och tittar dig omkring. Tryck **T** (klicka vänster spak i VR, X/□ på handkontroll)
för att slå på ringbanan: 15 ringar, ca 3 km: från Rådhustorget ned till älven, under östra bron, vändning och tillbaka över bron,
västerut längs älven under västra bron och sedan upp över hustaken tillbaka till torget.
Följ den orange ringen (ljuspelaren syns på håll) och pilen framför dig. Tiden startar vid första ringen,
bästa tid sparas i headsetet. Y (R på tangentbordet) startar om.

## Styrning (mode 2)

| | Quest | Mus + tangentbord | Handkontroll |
|---|---|---|---|
| Gasa framåt (dit du siktar) | höger spak ↑ | **pil upp** / W | höger spak ↑ |
| Backa / bromsa | höger spak ↓ | pil ned / S | höger spak ↓ |
| Sikta / sväng | vänster spak ←→ | musen | vänster spak ←→ |
| Sikta upp/ned | huvudet | musen ↑↓ | – |
| Sidled | höger spak ←→ | ← / → eller A / D | höger spak ←→ |
| Upp/ned | vänster spak ↑↓ | Space/E / Q | vänster spak ↑↓ |

**Mobil:** öppna sidan i mobilens webbläsare (gärna liggande). Vänster spak = upp/ned och sväng, höger spak =
framåt/bakåt och sidled, dra med fingret i bilden för att titta/sikta. Knappar uppe till höger: Kamera, Sport,
Bana, Återställ.
| Sportläge / snabbt | avtryckare | Shift | RT/LT |
| Byt kamera (FPV / tredje person) | A / X | C | Y / △ |
| Ringbanan på/av | vänster spak-klick | T | X / □ |
| Återställ | Y | R | Back |
| Årstid (vår/sommar/höst/vinter) | B | Y | A / ✕ |
| Åk buss / nästa linje | vänster grepp | J | LB |
| Busslinjer på/av | – | L | – |
| Minikarta på/av | – | M | – |

På datorn flyger du fritt: klicka i bilden för att låsa musen (Esc släpper), sikta med musen och gasa med pil upp –
drönaren flyger dit siktet pekar, även uppåt och nedåt. Släpper du tangenterna bromsar den in och svävar.
I FPV visas ett sikte mitt i bilden. Quest och handkontroll använder drönarstyrning (mode 2).

Med spakar flyger drönaren i "angle mode" med höjdhållning: släpp spakarna så planar den ut och svävar.
I VR hålls horisonten alltid rak (kameran följer bara position och gir) för att minska åksjuka.

## Köra lokalt

Ingen byggprocess: `index.html` laddar three.js från CDN via importmap, så mappen kan serveras
som den är. Det är så GitHub Pages kör den, direkt från `main`-grenen.

```sh
npm install
npm run dev          # https på port 5173 – öppna https://<datorns-ip>:5173 i Quest
```

## Kartdata

`data/umea.json` är förgenererad. Bygg om (rådata cachas i `scripts/.cache`) eller hämta nytt:

```sh
npm run fetch-osm              # bearbeta om från cache
npm run fetch-osm -- --refresh # hämta ny data från Overpass
```

Data © OpenStreetMap-bidragsgivare, ODbL. Markhöjdmodell (grid 1+), ortofoto 2024 och Laserdata Skog © Lantmäteriet,
CC BY 4.0 (laserdata CC0). Höjddata utanför Lantmäteriets data: AWS Terrain Tiles (Mapzen/Terrarium).
Satellitbild: Sentinel-2 cloudless 2016 by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016), CC BY 4.0.

## Struktur

- `scripts/art-photos.mjs` – fria foton av konstverken från Wikimedia Commons (kan köras ensamt)
- `scripts/torget.mjs` – fotavtryck, kollision och träd runt Järnvägstorget
- `scripts/fetch-osm.mjs` – hämtar OSM via Overpass, projicerar till meter kring Rådhustorget
- `scripts/landmarks.mjs` – de 50 landmärkena med form och färg
- `src/city.js` – mark, vägar, broar, älven, grönytor
- `src/buildings.js` – hus, takformer, fönster-shader, kollision
- `src/trees.js` – instansierade träd
- `src/bus.js` – busslinjer, hållplatser, bussar och bussåkning
- `src/traffic.js` – biltrafik (vägnät, högerregeln, köer)
- `src/minimap.js` – rund minikarta
- `src/export.js` – export av 3D-kartan som glTF
- `src/geo.js` – koordinater (lokala ↔ lat/lon ↔ SWEREF 99 TM)
- `src/season.js` – årstider (delad uniform och snölager)
- `src/props.js` – gatlyktor och bilar
- `src/boats.js` – båtar, bryggor och Sjöbris
- `scripts/terrain.mjs` / `src/terrain.js` – höjddata och terräng
- `src/autopilot.js` – automatisk åtta-rutt
- `src/art.js` – konstverk och konstrundan
- `src/art-models.js` – modellerna av konstverken, efter foto
- `src/centrum.js`, `src/centrum-delar.js`, `src/utopia.js` – husen runt Rådhustorget och byggklossarna till dem
- `src/airspace.js` – broar och tunnelmynningar som hinder, fri väg för konstrundan
- `src/torget.js`, `src/umea-c.js`, `src/resecentrum.js`, `src/torget-plan.js` – husen runt Järnvägstorget och Umeå C
- `scripts/ortho.mjs` – satellitbild som marktextur
- `src/touch.js` – pekskärmsstyrning för mobil
- `src/drone.js` – drönarmodell och flygfysik
- `src/course.js` – ringbanan, tidtagning och rekord
- `src/input.js` – Quest-kontroller, gamepad, tangentbord
- `src/main.js` – scen, kameror, HUD, ljud
