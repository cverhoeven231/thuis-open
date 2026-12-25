// Namespace 'app' (Dutch). Same keys as ../en/app.ts.
import type en from '../en/app';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  name: 'Thuis Open',
  tagline: 'Een rustig bedieningspaneel voor je huis, bovenop Home Assistant: voor een tablet aan de muur, je telefoon en je computer.',
  boot: {
    noConnection: 'Geen verbinding met Thuis',
    loadFailed: 'Laden mislukt.',
    note: 'Bediening werkt alleen met verbinding; opdrachten worden niet bewaard voor later. Thuis probeert het automatisch opnieuw.',
  },
  login: {
    lead: 'Voer de toegangscode in om dit apparaat te koppelen. Je blijft daarna ingelogd.',
    code: 'Toegangscode',
    deviceName: 'Naam van dit apparaat',
    browser: 'Browser',
    submit: 'Koppelen',
    checking: 'Controleren…',
    tooMany: { one: 'Te veel pogingen. Probeer het over {count} min opnieuw.', other: 'Te veel pogingen. Probeer het over {count} min opnieuw.' },
    wrongCode: 'Onjuiste toegangscode.',
    hint: 'De code staat in de configuratie van de Thuis-add-on in Home Assistant.',
  },
  update: {
    available: 'Er is een nieuwe versie van Thuis.',
    update: 'Bijwerken',
    later: 'Later',
  },
  connection: {
    noConnection: 'Geen verbinding',
    serverUnreachable: 'Server niet bereikbaar',
    connecting: 'Verbinden…',
    demoDetail: 'Gesimuleerde apparaten',
    connected: 'Verbonden',
    haVersion: 'Home Assistant {version}',
    haConnecting: 'Home Assistant verbinden…',
    demoFault: 'Demo: storing',
    haUnreachable: 'Home Assistant niet bereikbaar',
    authFailed: 'Toegang geweigerd',
    authFailedDetail: 'Home Assistant accepteert het token niet',
    unconfigured: 'Niet ingesteld',
    unconfiguredDetail: 'Home Assistant is nog niet gekoppeld',
    pillLabel: 'Verbinding: {status}. Open instellingen.',
    remote: 'Op afstand',
    remoteLabel: 'Op afstand: je bedient je huis van buitenaf. Meer informatie.',
    stale: 'Laatst bekende waarden ({since}). Bediening is uitgeschakeld tot de verbinding terug is.',
  },
  nav: {
    main: 'Hoofdmenu',
    overview: 'Overzicht',
    lights: 'Licht',
    climate: 'Klimaat',
    music: 'Muziek',
    vacuum: 'Stofzuiger',
    energy: 'Energie',
    insights: 'Inzicht',
    settings: 'Instellingen',
  },
  controls: 'Bediening',
  sheet: {
    weather: 'Weer',
  },
  sync: {
    pending: 'Wordt doorgevoerd',
    confirmed: 'Bevestigd',
  },
  battery: 'Batterij {level}%',
  command: {
    notChanged: '{label}: niet gewijzigd',
    failed: '{label}: niet gelukt',
    notConfirmed: '{labels}: niet bevestigd',
    notConfirmedDetail: 'Home Assistant meldt een andere waarde. De werkelijke stand wordt weer getoond.',
  },
};

export default nl;
