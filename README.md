# Skytteappen

Prototyp för att skanna pistoltavlor med mobilkameran och räkna poäng.

Träningspass:

- Varje skjutlag har en egen serieräknare. Skjutledaren startar en ny serie och väljer serietyp; tavlorna lagas efter varje serie.
- Resultatlistan visar ett skjutlag i taget, en rad per bana med alla passets serier. Guldserier markeras: .22 minst 46 poäng, övriga kalibrar minst 43 poäng, C30 6 av 6.
- Varje bana kan få skyttens namn. Detaljvyn visar alla serier, poäng per skott och träffbild (centrum till centrum mellan de två skott som ligger längst ifrån varandra).

Serietyper:

- **Precision, 5 skott:** poäng per skott enligt SPSF:s 25-meterstavla (ringar à 25 mm, innertia 25 mm). Skott som bryter en linje räknas till den högre ringen, och skott utanför ettan räknas som miss.
- **Snabbserie C30, 6 skott:** träff eller miss mot en C30-figur (cirkel med 300 mm diameter, avskuren nedtill till 270 mm höjd), centrerad på tavlans mitt.
- **15-skottsserie (3 × 5 skott):** tavlan skannas efter varje del. Tavlan lagas inte mellan delarna, så appen räknar bara nya hål. Poängen summeras.

Kalibern bedöms automatiskt (.22 eller 9 mm) utifrån hålens storlek, eller väljs för hand.

All bildanalys körs i webbläsaren i ren JavaScript, utan bibliotek och utan server. Resultaten sparas bara i webbläsaren på telefonen (localStorage för resultat, IndexedDB för bilderna).

## Använda på iPhone

Öppna sidan i Safari, tryck på Dela och välj **Lägg till på hemskärmen**. Då startar appen som en egen app.

## Filer

- `index.html` – hela appen, inklusive bildanalysen
- `manifest.webmanifest`, `icon-*.png` – för hemskärmen
- `sw.js` – service worker som sparar appen i telefonen så att den startar även utan nät
