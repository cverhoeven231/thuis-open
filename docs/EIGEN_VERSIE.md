# Je eigen versie van Thuis Open

Deze repository is een eigen versie (fork) van
[Thuis Open](https://github.com/ThomasGertenbach/thuis-open). Je past hier dingen
aan, en Home Assistant biedt ze daarna als gewone update aan.

## Hoe een wijziging in huis komt

1. Je wijzigt een bestand op de branch `main`.
2. GitHub test en bouwt de app (tabblad **Actions**, *Eigen versie*). Gaat er
   iets mis, dan wordt er niets gepubliceerd en blijft je huidige versie werken.
3. Het resultaat komt met een nieuw versienummer op de branch `ha-app`.
4. Home Assistant toont een update. Zie je hem nog niet: **Instellingen → Apps →
   App store → ⋮ → Controleren op updates**.

## Je instellingen blijven bewaard

Je plattegrond, gekozen apparaten, gekoppelde tablets en telefoons en de
geschiedenis staan in de datamap van de app, niet in deze repository. Een update
vervangt alleen het programma.

Je raakt ze wel kwijt als je de app **verwijdert** en daarbij de gegevens wist,
of als je de app uit een andere repository installeert: voor Home Assistant is
dat een andere app. Wijzig dus ook de naam van deze repository niet. De gegevens
zitten in de back-ups van Home Assistant.

## Eenmalig installeren

1. Zet op GitHub onder **Actions** de workflows aan (bij een fork staan ze uit),
   en start *Eigen versie* met **Run workflow**.
2. Home Assistant: **Instellingen → Apps → App store → ⋮ → Repositories**, voeg
   toe: `https://github.com/<jouw-naam>/thuis-open#ha-app`
3. Installeer **Thuis Open (eigen versie)**, kies een toegangscode en start de
   app. Draait de originele Thuis Open al, stop die dan eerst: ze gebruiken
   dezelfde poort (8099).

De repository moet openbaar zijn, anders kan Home Assistant hem niet ophalen.
Zet er daarom nooit wachtwoorden, tokens of je plattegrond in.

## Zelf iets aanpassen

Op GitHub: open het bestand, klik op het potlood en sla op met *Commit changes*.

| Wat | Waar |
| --- | --- |
| Nederlandse teksten | `apps/web/src/i18n/locales/nl/` |
| Kleuren, licht en donker | `apps/web/src/styles/tokens.css` |
| Standaardvolgorde van het startscherm | `apps/web/src/features/overview/layout.ts` |
| Plattegrond en apparaten als bestand | `apps/web/src/features/settings/transfer.ts` |
| Tab Energie | `apps/web/src/features/energy/` |
| Gangscherm (wie is er thuis) | `apps/web/src/features/hallway/`, uitleg in [GANGSCHERM.md](GANGSCHERM.md) |
| Zonnepanelen | `apps/web/src/features/solar/` |
| Uiterlijk van de widgets | `apps/web/src/styles/widgets.css` |

Veel kan zonder code: houd op het startscherm een widget ingedrukt om hem te
verplaatsen, smaller te maken of te verbergen. Plattegrond, apparaten, taal en
thema staan in *Instellingen*.

Eerst bekijken op je computer (Node.js 22 of 24): `npm install`, dan
`npm run demo` en open <http://localhost:5173>.

## Nieuwe versies van de maker overnemen

Klik op GitHub op **Sync fork → Update branch**. Meldt GitHub een conflict, dan
hebben jij en de maker dezelfde regels gewijzigd; kies dan niet voor *Discard
commits*, want daarmee gooi je je eigen wijzigingen weg.

## Terug naar een vorige versie

Draai de wijziging op `main` terug (op GitHub: open de commit of pull request en
kies *Revert*). Dat geeft een nieuwe update met de oude inhoud.
