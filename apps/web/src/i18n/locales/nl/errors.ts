// Namespace 'errors' (Dutch). Same keys as ../en/errors.ts.
import type en from '../en/errors';
import type { Messages } from '../../index';

const nl: Messages<typeof en> = {
  command: {
    not_connected: 'Geen verbinding met Home Assistant. Er is niets gewijzigd.',
    unknown_entity: 'Dit apparaat bestaat niet meer in Home Assistant.',
    not_allowed: 'Dit apparaat is niet vrijgegeven voor deze app.',
    unsupported: 'Dit apparaat ondersteunt dat niet.',
    invalid_params: 'Dat is geen geldige waarde voor dit apparaat.',
    unavailable: 'Het apparaat is niet bereikbaar.',
    ha_error: 'Home Assistant kon dit niet uitvoeren.',
    timeout: 'Geen bevestiging ontvangen. Controleer het apparaat.',
    rate_limited: 'Te veel opdrachten tegelijk. Probeer het zo opnieuw.',
    bad_request: 'De server begreep dit verzoek niet.',
  },
  socket: {
    closed: 'Verbinding met de server verbroken',
    notConnected: 'Geen verbinding met de server',
    noAnswer: 'Geen antwoord van de server',
  },
  http: {
    offline: 'Dit apparaat is offline.',
    unreachable: 'De Thuis-server is niet bereikbaar.',
    unauthorized: 'Niet ingelogd. Koppel dit apparaat opnieuw.',
    homeOnly: 'Dit kan alleen thuis, niet op afstand.',
    unknown: 'Onbekende fout',
  },
};

export default nl;
