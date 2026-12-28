# Gangscherm: wie is er thuis

Een pagina voor een klein aanraakscherm bij de deur: de tijd, een grote tegel per
persoon (**Thuis** of **Weg**) en de knop **Iedereen weg**. Een tik op een tegel
wisselt de status.

## Wie staan erop

*Instellingen → Gangscherm* in Thuis Open:

- **Alleen met de hand** (standaard): de status wisselt alleen door op het scherm te
  tikken. Er is geen telefoon bij nodig.
- **Volgt een persoon uit Home Assistant** (naar keuze): de status wisselt vanzelf,
  bijvoorbeeld op basis van de Home Assistant-app. Een andere zone, zoals werk, telt
  als weg. Een tik gaat voor, tot Home Assistant meldt dat diegene thuiskomt of
  weggaat.

De status staat in Thuis Open zelf (`presence.json` in de datamap). Home Assistant
ziet een tik op het scherm dus niet, en automatiseringen kunnen er nog niet op
reageren. Locaties gaan nooit naar het scherm, alleen thuis of weg.

## Raspberry Pi instellen

Voor een Raspberry Pi die alleen dit scherm toont, met
[TouchKio](https://github.com/leukipp/touchkio). Niet op echte hardware getest.

1. Zet **Raspberry Pi OS (64-bit) met desktop** op de SD-kaart met Raspberry Pi
   Imager. Vul daar ook wifi in en zet SSH aan.
2. Start de Pi. Staat het beeld verkeerd om, draai het dan met *Screen
   Configuration* in het menu van de Pi.
3. Sluit voor deze stap een toetsenbord aan. Open de Terminal en installeer TouchKio
   met de opdracht uit
   [hun handleiding](https://github.com/leukipp/touchkio#installation), als gewone
   gebruiker (zonder `sudo`).
4. Vul in de vragenlijst bij de webpagina het adres in dat in *Instellingen →
   Gangscherm* staat, bijvoorbeeld `http://homeassistant.local:8099/?view=hallway`.
   Kies zoom `1.0`. MQTT mag je overslaan.
5. Voer op het scherm één keer je toegangscode in. Daarna start alles vanzelf op.

Opent het adres niet, gebruik dan het IP-adres van Home Assistant in plaats van
`homeassistant.local`.

Met MQTT kan Home Assistant het scherm ook dimmen of aan- en uitzetten, bijvoorbeeld
met een bewegingssensor.
