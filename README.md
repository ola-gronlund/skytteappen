# Skytteappen

Prototyp för att skanna pistoltavlor med mobilkameran och räkna poäng.

Serietyper:

- **Precision, 5 skott:** poäng per skott enligt SPSF:s 25-meterstavla (ringar à 25 mm, innertia 25 mm). Kantträff räknas till den högre ringen, och skott utanför ettan räknas som miss.
- **Snabbserie C30, 6 skott:** träff eller miss mot en C30-figur (cirkel med 300 mm diameter, avskuren nedtill till 270 mm höjd), centrerad på tavlans mitt.
- **15-skottsserie (3 × 5 skott):** tavlan skannas efter varje femskottsserie. Tavlan lagas inte mellan serierna, så appen jämför med de sparade serierna och räknar bara nya hål. Poängen summeras per bana.

- Skjutlag 1 och 2, banorna 1–8, flera kalibrar.
- Träffarna kan läggas till, flyttas och tas bort, och sparade resultat kan öppnas och rättas.

All bildanalys körs i webbläsaren i ren JavaScript, utan bibliotek och utan server. Resultaten sparas bara i webbläsarens lokala lagring på telefonen.

## Använda på iPhone

Öppna sidan i Safari, tryck på Dela och välj **Lägg till på hemskärmen**. Då startar appen som en egen app.

## Filer

- `index.html` – hela appen, inklusive bildanalysen
- `manifest.webmanifest`, `icon-*.png` – för hemskärmen
