// Namespace 'overview' (Dutch). Same keys as ../en/overview.ts.
import type en from '../en/overview';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  widgets: {
    clock: 'Tijd en weer',
    solar: 'Zonnepanelen',
    trains: 'Treinen',
    agenda: 'Agenda',
    shopping: 'Boodschappen',
    indoor: 'Binnen',
    quick: 'Snelle acties',
    vacuum: 'Stofzuiger',
    month: 'Maand',
    rooms: 'Kamers',
  },
  notices: {
    unconfiguredTitle: 'Home Assistant is nog niet gekoppeld',
    unconfiguredBody: 'Vul de Home Assistant-gegevens in de add-on-configuratie in. Zie de installatiehandleiding.',
    authFailedTitle: 'Home Assistant weigert de verbinding',
    authFailedBody: 'Het token is ongeldig of ingetrokken. Maak een nieuw token aan en herstart de add-on.',
  },
  empty: {
    title: 'Nog geen apparaten gekoppeld',
    action: 'Apparaten koppelen',
    local: 'Kies in Instellingen welke Home Assistant-apparaten Thuis mag tonen en bedienen, en in welke kamer ze staan.',
    remote: 'Koppel thuis eerst je apparaten (Instellingen → Apparaten). Daarna kun je ze ook hier op afstand bedienen.',
  },
  demo: '<b>Demomodus.</b> Alle apparaten en waarden zijn gesimuleerd; er wordt niets in je woning bediend.',
  outside: 'Buiten {temp}. Weerbericht openen',
  indoor: {
    label: 'Gemiddeld binnen',
    source: { one: 'gemiddelde van {count} kamer', other: 'gemiddelde van {count} kamers' },
    heating: { one: '{count} verwarmt', other: '{count} verwarmen' },
    atTemperature: 'Op temperatuur',
    heatingOff: 'Verwarming uit',
    aria: 'Binnentemperatuur {temp}, {source}. {heating}. Naar klimaat',
  },
  quick: {
    title: 'Snelle acties',
    allLights: 'Alle lampen',
    lightsOn: '{count} aan',
    heating: 'Verwarming',
    music: 'Muziek',
    playing: 'Speelt',
    paused: 'Gepauzeerd',
    scenes: 'Scènes',
    sceneCount: { one: '{count} scène', other: '{count} scènes' },
  },
  month: {
    label: 'Kalender {month}',
    events: { one: '{count} afspraak', other: '{count} afspraken' },
  },
  roomAria: {
    tempFromThermostat: '{temp} gemeten door de thermostaat',
    humidity: 'luchtvochtigheid {value}',
    lightsOn: { one: '{count} lamp aan', other: '{count} lampen aan' },
    heating: 'verwarmt',
    playing: 'muziek speelt',
  },
  backupView: 'Bekijken',
  arrange: {
    dragHint: 'Sleep om te verplaatsen',
    reset: 'Standaard',
    nothingNow: 'Nu niets te tonen',
    hide: '{name} verbergen',
    wider: '{name} breder maken',
    narrower: '{name} smaller maken',
  },
};

export default nl;
