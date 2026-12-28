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
   Kies zoom `1.0`. MQTT is alleen nodig voor [scherm aan bij beweging](#scherm-aan-bij-beweging)
   en kan ook later.
5. Voer op het scherm één keer je toegangscode in. Daarna start alles vanzelf op.

Opent het adres niet, gebruik dan het IP-adres van Home Assistant in plaats van
`homeassistant.local`.

## Scherm aan bij beweging

Een bewegingssensor in Home Assistant zet het scherm aan als er iemand aankomt. Na
ongeveer een minuut zonder beweging gaat het op zwart. Uitgewerkt voor een Sonoff
SNZB-03P, maar elke bewegingssensor in Home Assistant werkt zo. Niet op echte
hardware getest.

**1. Kijk eerst of je scherm uit kan.** Typ in de Terminal op de Pi zelf:

```bash
wlopm --off '*'; sleep 5; wlopm --on '*'
```

Het scherm hoort vijf seconden zwart te zijn, zonder licht erachter. Gaat het meteen
weer aan, kijk dan bij de
[vragen over schermen van TouchKio](https://github.com/leukipp/touchkio/blob/main/HARDWARE.md#faq).
Dat komt bij sommige HDMI-schermen voor.

**2. Koppel de sensor.** De SNZB-03P werkt met Zigbee. Home Assistant heeft daar een
Zigbee-stick voor nodig, met Zigbee Home Assistant (ZHA) of Zigbee2MQTT. Hang de
sensor zo dat hij je ziet aankomen, niet pas als je voor het scherm staat.

**3. Zet MQTT aan.** Installeer in Home Assistant de app **Mosquitto broker** en voeg
de integratie **MQTT** toe
([handleiding](https://www.home-assistant.io/integrations/mqtt)). Maak in de
configuratie van Mosquitto een aparte login voor het gangscherm.

**4. Verbind het scherm.** Typ op de Pi:

```bash
systemctl --user stop touchkio.service
touchkio --setup
systemctl --user start touchkio.service
```

Vul bij MQTT `mqtt://homeassistant.local:1883` in, met de login van stap 3. In Home
Assistant verschijnt dan onder MQTT een apparaat *TouchKio …* met een lamp *Display*:
dat is het scherm. Zet hem daar een keer uit en aan.

**5. Maak de automatisering.** *Instellingen → Automatiseringen → Automatisering maken →
⋮ → Bewerken in YAML*. Vervang alles door dit, met de namen van je eigen sensor en
scherm (elk staat er meer dan één keer in):

```yaml
alias: Gangscherm aan bij beweging
mode: queued
triggers:
  - trigger: state
    entity_id: binary_sensor.gang_beweging
    to: "on"
    id: beweging
  - trigger: state
    entity_id: binary_sensor.gang_beweging
    to: "off"
    for: "00:01:00"
    id: rust
  # Ook als het scherm vanzelf aanging, bijvoorbeeld nadat de Pi is gestart.
  - trigger: state
    entity_id: light.touchkio_display
    to: "on"
    for: "00:02:00"
    id: rust
actions:
  - choose:
      - conditions:
          - condition: trigger
            id: beweging
        sequence:
          - action: light.turn_on
            target:
              entity_id: light.touchkio_display
      - conditions:
          - condition: trigger
            id: rust
          - condition: state
            entity_id: binary_sensor.gang_beweging
            state: "off"
            for: "00:01:00"
        sequence:
          - action: light.turn_off
            target:
              entity_id: light.touchkio_display
```

De sensor wacht zelf ook even voordat hij "geen beweging" meldt; die tijd komt bij de
minuut op. Langer of korter aan: wijzig beide keren `00:01:00`.

**6. Zet de eigen schermbeveiliging van de Pi uit**, anders werken ze elkaar tegen:
`sudo raspi-config` → *Display Options* → *Screen Blanking* → *No*.

Met een lege batterij in de sensor of zonder Home Assistant gaat het scherm niet meer
vanzelf aan. Een tik op het scherm hoort het dan nog te wekken.
